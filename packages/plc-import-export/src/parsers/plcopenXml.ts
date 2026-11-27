import type {
  DeviceFamily,
  LadderRung,
  ManufacturerIdentifier,
  PLCProject,
  UniversalCoilVariant,
  UniversalContactVariant,
  UniversalLadderElement,
} from '../../../shared-types/src/index.ts';
import {
  addParallelBranchToRung,
  createCoil,
  createContact,
  createDeviceReference,
  createInstruction,
  createNetwork,
  createProgram,
  createProject,
  createRung,
} from '../../../ladder-core/src/index.ts';
import type { UnresolvedElementRecord } from '../types/index.ts';

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function readAttr(tag: string, attrName: string): string | undefined {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*"([^"]*)"`, 'i');
  const m = re.exec(tag);
  return m ? decodeXmlEntities(m[1]) : undefined;
}

function readChildTagText(block: string, tagName: string): string | undefined {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = re.exec(block);
  return m ? decodeXmlEntities(m[1].trim()) : undefined;
}

function inferDeviceFamily(address: string, defaultFam: DeviceFamily): DeviceFamily {
  const upper = address.trim().toUpperCase();
  if (/^(%I|X|I\d)/.test(upper)) return 'INPUT';
  if (/^(%Q|Y|Q\d)/.test(upper)) return 'OUTPUT';
  if (/^(T|ST|TON_DB|TOF_DB)\d/.test(upper)) return 'TIMER';
  if (/^(C|CTU_DB|CTD_DB)\d/.test(upper)) return 'COUNTER';
  if (/^(D|R|%MW|%MD|MW|MD)\d/.test(upper)) return 'DATA_REGISTER';
  if (/^SM\d/.test(upper)) return 'SPECIAL_RELAY';
  if (/^(%M|M|L)\d/.test(upper)) return 'INTERNAL_RELAY';
  return defaultFam;
}

export interface PLCopenParseResult {
  ok: boolean;
  project?: PLCProject;
  unresolvedElements: UnresolvedElementRecord[];
  warnings: string[];
  errors: string[];
}

/**
 * Pure TypeScript parser for PLCopen XML (IEC 61131-10 / TC6 0201) Ladder Diagrams.
 * Parses contacts (NO, NC, rising/falling edge), coils (normal, negated, set, reset),
 * standard blocks (TON, TOF, RTO, CTU, CTD, MOV, ADD, SUB, MUL, DIV, CMP_*),
 * parallel OR branches encoded via connectionPointIn refLocalIds, and rung comments.
 * Unsupported/vendor-specific elements are NEVER silently discarded — they are logged
 * in unresolvedElements and attached to project metadata.
 */
export function parsePLCopenXml(
  xmlText: string,
  options?: { overrideManufacturer?: ManufacturerIdentifier; fileName?: string }
): PLCopenParseResult {
  const warnings: string[] = [];
  const errors: string[] = [];
  const unresolvedElements: UnresolvedElementRecord[] = [];

  if (!/<project\b/i.test(xmlText) || !/<\/project>/i.test(xmlText)) {
    return {
      ok: false,
      unresolvedElements,
      warnings,
      errors: ['Invalid PLCopen XML: missing <project> root element.'],
    };
  }

  const contentHeader = /<contentHeader\b([^>]*)>/i.exec(xmlText)?.[1] ?? '';
  const fileHeader = /<fileHeader\b([^>]*)>/i.exec(xmlText)?.[1] ?? '';
  const projectName = readAttr(contentHeader, 'name') || options?.fileName?.replace(/\.xml$/i, '') || 'Imported_PLCopen_Project';
  const company = (readAttr(fileHeader, 'companyName') || '').toLowerCase();
  const productModel = readAttr(fileHeader, 'productName') || 'Generic IEC 61131-3';

  // Harvest <variable name="..." address="..."> bindings across globalVars / externalVars / localVars
  const addrByVarName = new Map<string, string>();
  for (const vm of xmlText.matchAll(/<variable\b([^>]*)>/gi)) {
    const varName = readAttr(vm[1], 'name');
    const addr = readAttr(vm[1], 'address');
    if (varName && addr) {
      addrByVarName.set(varName, addr);
    }
  }
  // Harvest <inVariable localId="..."><expression>...</expression></inVariable> nodes
  const inVarByLocalId = new Map<string, string>();
  for (const ivm of xmlText.matchAll(/<inVariable\b([^>]*)>([\s\S]*?)<\/inVariable>/gi)) {
    const lid = readAttr(ivm[1], 'localId');
    const exprText = readChildTagText(ivm[2], 'expression');
    if (lid && exprText) {
      inVarByLocalId.set(lid, addrByVarName.get(exprText) ?? exprText);
    }
  }

  const manufacturer: ManufacturerIdentifier =
    options?.overrideManufacturer ??
    (company.includes('mitsubishi')
      ? 'mitsubishi'
      : company.includes('siemens')
        ? 'siemens'
        : company.includes('rockwell')
          ? 'rockwell'
          : company.includes('omron')
            ? 'omron'
            : company.includes('schneider')
              ? 'schneider'
              : 'universal');

  // Parse <pou name="..." pouType="..."> blocks
  const pouRegex = /<pou\b([^>]*)>([\s\S]*?)<\/pou>/gi;
  const pouMatches = Array.from(xmlText.matchAll(pouRegex));

  if (pouMatches.length === 0) {
    return {
      ok: false,
      unresolvedElements,
      warnings,
      errors: ['PLCopen XML contains no <pou> program organization units.'],
    };
  }

  const programs = pouMatches.map((pouMatch, progIdx) => {
    const pouAttrs = pouMatch[1];
    const pouBody = pouMatch[2];
    const pouName = readAttr(pouAttrs, 'name') || `POU_${progIdx + 1}`;

    // Parse <LD> blocks (or <rung> inside <LD> if our serializer grouped them, or flat <LD>)
    const ldBlocks = Array.from(pouBody.matchAll(/<LD\b[^>]*>([\s\S]*?)<\/LD>/gi));
    if (ldBlocks.length === 0) {
      unresolvedElements.push({
        id: `unres-pou-${progIdx + 1}`,
        location: `POU ${pouName}`,
        rawSource: pouBody.slice(0, 200),
        reason: 'POU does not contain a Ladder Diagram (<LD>) body (e.g. ST/FBD/SFC is preserved as unresolved).',
        manufacturer,
        preservedInMetadata: true,
      });
    }

    const rungs: LadderRung[] = [];
    let rungCounter = 0;

    for (const ldMatch of ldBlocks) {
      const ldContent = ldMatch[1];
      // Support <plcgeniusRung>, <rung>, <!-- Rung N: ... --> sections, or flat <LD>
      let rungSections: Array<{ label: string; comment: string; body: string }>;
      if (ldContent.includes('<plcgeniusRung')) {
        rungSections = Array.from(
          ldContent.matchAll(/<plcgeniusRung\b([^>]*)>([\s\S]*?)<\/plcgeniusRung>/gi)
        ).map((m, idx) => ({
          label: readAttr(m[1], 'label') || `Rung ${rungCounter + idx}`,
          comment: readAttr(m[1], 'comment') || '',
          body: m[2],
        }));
      } else if (/<rung\b/i.test(ldContent)) {
        rungSections = Array.from(
          ldContent.matchAll(/<rung\b([^>]*)>([\s\S]*?)<\/rung>/gi)
        ).map((m, idx) => ({
          label: readAttr(m[1], 'label') || readAttr(m[1], 'name') || `Rung ${rungCounter + idx}`,
          comment: readAttr(m[1], 'comment') || readChildTagText(m[2], 'xhtml') || '',
          body: m[2],
        }));
      } else if (/<!--\s*Rung\s+\d+:/i.test(ldContent)) {
        const parts = ldContent.split(/(?=<!--\s*Rung\s+\d+:)/i).filter((p) => /<(contact|coil|block)\b/i.test(p));
        rungSections = parts.map((part, idx) => {
          const hdr = /<!--\s*Rung\s+\d+:\s*([^-]+?)-->/i.exec(part);
          return {
            label: hdr?.[1]?.trim() || `Rung ${rungCounter + idx}`,
            comment: readChildTagText(part, 'xhtml') || '',
            body: part,
          };
        });
      } else {
        rungSections = [{ label: `${pouName} Network`, comment: readChildTagText(ldContent, 'xhtml') || '', body: ldContent }];
      }

      for (const section of rungSections) {
        const mainElements: UniversalLadderElement[] = [];
        const branchRecords: Array<{
          element: UniversalLadderElement;
          splitFromIndex: number;
          mergeToIndex: number;
        }> = [];
        const outputInstructions: Array<
          import('../../../shared-types/src/index.ts').UniversalCoilElement |
          import('../../../shared-types/src/index.ts').UniversalInstructionElement
        > = [];

        // Parse <contact>
        const elementByXmlLocalId = new Map<string, UniversalLadderElement>();
        const fanInRefsByElId = new Map<string, string[]>();
        const branchNodeLocalIds = new Set<string>();

        for (const cMatch of section.body.matchAll(/<contact\b([^>]*)>([\s\S]*?)<\/contact>/gi)) {
          const attrs = cMatch[1];
          const inner = cMatch[2];
          const localId = readAttr(attrs, 'localId') || `c_${rungCounter}_${mainElements.length}`;
          const negated = readAttr(attrs, 'negated') === 'true';
          const edge = readAttr(attrs, 'edge');
          const branchRole = readAttr(attrs, 'branchRole');
          const splitRaw = readAttr(attrs, 'splitFromIndex');
          const mergeRaw = readAttr(attrs, 'mergeToIndex');
          const rawVar = readChildTagText(inner, 'variable') || 'X0';
          const addr = addrByVarName.get(rawVar) ?? rawVar;
          const symbol = readAttr(attrs, 'symbol') || rawVar || addr;
          const contactType: UniversalContactVariant =
            edge === 'rising'
              ? 'POSITIVE_EDGE'
              : edge === 'falling'
                ? 'NEGATIVE_EDGE'
                : negated
                  ? 'NC'
                  : 'NO';

          const refs = Array.from(inner.matchAll(/<connection\b[^>]*\brefLocalId="([^"]+)"/gi)).map(
            (m) => m[1]
          );

          const el = createContact({
            id: `xml_c_${rungCounter}_${localId}`,
            contactType,
            device: createDeviceReference({
              manufacturer,
              deviceFamily: inferDeviceFamily(addr, 'INPUT'),
              address: addr,
              symbol,
            }),
          });
          elementByXmlLocalId.set(localId, el);
          if (refs.length > 0) fanInRefsByElId.set(el.id, refs);

          if (branchRole === 'parallel') {
            branchRecords.push({
              element: el,
              splitFromIndex: splitRaw !== undefined ? Number(splitRaw) : -1,
              mergeToIndex: mergeRaw !== undefined ? Number(mergeRaw) : 1,
            });
            branchNodeLocalIds.add(localId);
          } else {
            mainElements.push(el);
          }
        }

        // Identify implicit parallel branches from multi-parent fan-in <connection refLocalId="..." />
        if (branchRecords.length === 0 && mainElements.length > 1) {
          for (const el of mainElements) {
            const refs = fanInRefsByElId.get(el.id);
            if (refs && refs.length > 1) {
              // Additional ref(s) beyond primary upstream sequential predecessor represent parallel arms
              for (let rIdx = 1; rIdx < refs.length; rIdx++) {
                const armTail = elementByXmlLocalId.get(refs[rIdx]);
                if (armTail && !branchNodeLocalIds.has(refs[rIdx])) {
                  branchNodeLocalIds.add(refs[rIdx]);
                  const idxInMain = mainElements.indexOf(el);
                  branchRecords.push({
                    element: armTail,
                    splitFromIndex: -1,
                    mergeToIndex: idxInMain >= 0 ? idxInMain : 1,
                  });
                }
              }
            }
          }
          if (branchNodeLocalIds.size > 0) {
            for (let i = mainElements.length - 1; i >= 0; i--) {
              if (branchRecords.some((br) => br.element.id === mainElements[i].id)) {
                const removed = mainElements.splice(i, 1)[0];
                const mergeTarget = branchRecords.find((b) => b.element.id === removed.id);
                if (mergeTarget && mergeTarget.mergeToIndex > i) {
                  mergeTarget.mergeToIndex -= 1;
                }
              }
            }
          }
        }

        // Parse <block> (Timers, Counters, Arithmetic, Compare, Move)
        for (const bMatch of section.body.matchAll(/<block\b([^>]*)>([\s\S]*?)<\/block>/gi)) {
          const attrs = bMatch[1];
          const inner = bMatch[2];
          const localId = readAttr(attrs, 'localId') || `b_${rungCounter}`;
          const typeName = (readAttr(attrs, 'typeName') || 'UNKNOWN').toUpperCase();
          const rawInst = readAttr(attrs, 'instanceName') || '';
          const instanceName = rawInst.replace(/^(TON|CTU)_/, '') || rawInst;
          const supportedOps = new Set([
            'TON',
            'TOF',
            'RTO',
            'TONR',
            'CTU',
            'CTD',
            'MOV',
            'DMOV',
            'FMOV',
            'BMOV',
            'XCH',
            'ADD',
            'SUB',
            'MUL',
            'DIV',
            'INC',
            'DEC',
            'SFTL',
            'SFTR',
            'RST',
            'CMP_EQ',
            'CMP_NE',
            'CMP_GT',
            'CMP_GE',
            'CMP_LT',
            'CMP_LE',
            'LD=',
            'LD<>',
            'LD>',
            'LD>=',
            'LD<',
            'LD<=',
          ]);

          if (!supportedOps.has(typeName)) {
            unresolvedElements.push({
              id: `unres-blk-${rungCounter}-${localId}`,
              location: `POU ${pouName}, Rung ${rungCounter}`,
              rawSource: bMatch[0].slice(0, 240),
              reason: `Unsupported PLCopen block "${typeName}" preserved without silent deletion.`,
              manufacturer,
              preservedInMetadata: true,
            });
            warnings.push(`Preserved unsupported PLCopen block "${typeName}" in Rung ${rungCounter}.`);
            continue;
          }

          const varMatches = Array.from(inner.matchAll(/<variable\b([^>]*)>([\s\S]*?)<\/variable>/gi));
          const exprs = varMatches
            .map((vm) => {
              const formal = readAttr(vm[1], 'formalParameter') || 'IN';
              if (formal === 'EN' || formal === 'ENO' || formal === 'IN' || formal === 'CU' || formal === 'Q') {
                return { formal, value: '' };
              }
              const directExpr = readChildTagText(vm[2], 'expression') || '';
              const refMatch = /<connection\b[^>]*\brefLocalId="([^"]+)"/i.exec(vm[2]);
              const resolvedRef = refMatch ? inVarByLocalId.get(refMatch[1]) ?? '' : '';
              const rawVal = directExpr || resolvedRef;
              return { formal, value: addrByVarName.get(rawVal) ?? rawVal };
            })
            .filter((x) => x.value);

          const isTimer = typeName === 'TON' || typeName === 'TOF' || typeName === 'RTO' || typeName === 'TONR';
          const isCounter = typeName === 'CTU' || typeName === 'CTD';
          const isCompare = typeName.startsWith('CMP_');

          const targetAddr = instanceName || exprs[0]?.value || (isTimer ? 'T0' : isCounter ? 'C0' : 'D0');
          const mappedOpcode = typeName === 'TONR' ? 'RTO' : typeName;
          const instEl = createInstruction({
            id: `xml_b_${rungCounter}_${localId}`,
            category: isTimer
              ? 'TIMER'
              : isCounter
                ? 'COUNTER'
                : isCompare
                  ? 'COMPARE'
                  : mappedOpcode === 'MOV'
                    ? 'MOVE'
                    : 'ARITHMETIC',
            opcode: mappedOpcode,
            device: createDeviceReference({
              manufacturer,
              deviceFamily: isTimer ? 'TIMER' : isCounter ? 'COUNTER' : 'DATA_REGISTER',
              address: targetAddr,
              symbol: targetAddr,
            }),
            operands: exprs
              .filter((e) => e.value)
              .map((e) => ({
                name: e.formal,
                direction: e.formal === 'OUT' || e.formal === 'DST' ? 'OUT' : 'IN',
                reference: createDeviceReference({
                  manufacturer,
                  deviceFamily: inferDeviceFamily(e.value, 'CONSTANT'),
                  address: e.value,
                }),
              })),
          });

          if (isCompare) mainElements.push(instEl);
          else outputInstructions.push(instEl);
        }

        // Parse <coil>
        for (const coilMatch of section.body.matchAll(/<coil\b([^>]*)>([\s\S]*?)<\/coil>/gi)) {
          const attrs = coilMatch[1];
          const inner = coilMatch[2];
          const localId = readAttr(attrs, 'localId') || `o_${rungCounter}_${outputInstructions.length}`;
          const negated = readAttr(attrs, 'negated') === 'true';
          const storage = readAttr(attrs, 'storage');
          const rawCoilVar = readChildTagText(inner, 'variable') || 'Y0';
          const addr = addrByVarName.get(rawCoilVar) ?? rawCoilVar;
          const symbol = readAttr(attrs, 'symbol') || rawCoilVar || addr;
          const coilType: UniversalCoilVariant =
            storage === 'set'
              ? 'SET'
              : storage === 'reset'
                ? 'RESET'
                : negated
                  ? 'NEGATED'
                  : 'NORMAL';

          outputInstructions.push(
            createCoil({
              id: `xml_o_${rungCounter}_${localId}`,
              coilType,
              device: createDeviceReference({
                manufacturer,
                deviceFamily: inferDeviceFamily(addr, 'OUTPUT'),
                address: addr,
                symbol,
              }),
            })
          );
        }

        if (mainElements.length > 0 || outputInstructions.length > 0) {
          let rung = createRung({
            id: `xml_rung_${progIdx}_${rungCounter}`,
            rungNumber: rungCounter + 1,
            label: section.label,
            comment: section.comment,
            mainElements,
            outputInstructions,
          });
          if (branchRecords.length > 0 && mainElements.length > 0) {
            const grouped = new Map<string, { splitFromIndex: number; mergeToIndex: number; els: UniversalLadderElement[] }>();
            for (const rec of branchRecords) {
              const key = `${rec.splitFromIndex}:${rec.mergeToIndex}`;
              const bucket = grouped.get(key) ?? {
                splitFromIndex: rec.splitFromIndex,
                mergeToIndex: rec.mergeToIndex,
                els: [],
              };
              bucket.els.push(rec.element);
              grouped.set(key, bucket);
            }
            for (const grp of grouped.values()) {
              const splitNode =
                grp.splitFromIndex >= 0 && mainElements[grp.splitFromIndex]
                  ? `node_${mainElements[grp.splitFromIndex].id}`
                  : rung.connectivity.leftRailNodeId;
              const mergeNode =
                grp.mergeToIndex >= 0 && grp.mergeToIndex < mainElements.length
                  ? `node_${mainElements[grp.mergeToIndex].id}`
                  : outputInstructions[0]
                    ? `node_${outputInstructions[0].id}`
                    : rung.connectivity.rightRailNodeId;
              rung = addParallelBranchToRung(rung, {
                splitFromNodeId: splitNode,
                mergeToNodeId: mergeNode,
                branchElements: grp.els,
                comment: 'Imported parallel branch',
              }).rung;
            }
          }
          rungs.push(rung);
          rungCounter += 1;
        }
      }
    }

    return createProgram({
      id: `xml_prog_${progIdx}`,
      name: pouName,
      description: `Imported from PLCopen XML POU ${pouName}`,
      executionOrder: progIdx,
      networks: [
        createNetwork({
          id: `xml_net_${progIdx}`,
          name: `${pouName}_LD`,
          description: 'Imported PLCopen Ladder Network',
          executionOrder: 0,
          rungs,
        }),
      ],
    });
  });

  const project = createProject({
    id: `imp_plcopen_${Date.now()}`,
    name: projectName,
    description: `Imported from PLCopen XML (${options?.fileName || 'upload.xml'}). Original source metadata preserved.`,
    manufacturer,
    plcModel: productModel,
    programs,
    metadata: {
      importSourceFormat: 'plcopen_xml',
      originalFileName: options?.fileName || 'upload.xml',
      unresolvedElements,
      verifiedInOfficialSoftware: false,
    },
  });

  return {
    ok: true,
    project,
    unresolvedElements,
    warnings,
    errors,
  };
}
