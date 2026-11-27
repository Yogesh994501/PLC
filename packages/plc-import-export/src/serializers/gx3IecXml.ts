import type {
  LadderRung,
  PLCProject,
  UniversalDataType,
  UniversalInstructionElement,
  UniversalLadderElement,
} from '../../../shared-types/src/index.ts';

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeXmlComment(raw: string): string {
  return raw.replace(/--/g, '- -').replace(/>$/g, ']');
}

function toSafeIecIdentifier(raw: string, fallback = 'VAR_0'): string {
  const clean = (raw || fallback).trim().replace(/[^A-Za-z0-9_]/g, '_');
  const prefixed = /^[A-Za-z_]/.test(clean) ? clean : `V_${clean}`;
  return prefixed.replace(/_+/g, '_') || fallback;
}

function renderIecTypeXml(dataType: UniversalDataType | string): string {
  switch (dataType) {
    case 'BOOL':
      return '<BOOL />';
    case 'INT':
      return '<INT />';
    case 'DINT':
      return '<DINT />';
    case 'REAL':
      return '<REAL />';
    case 'WORD':
      return '<WORD />';
    case 'DWORD':
      return '<DWORD />';
    case 'TIME':
      return '<TIME />';
    case 'STRING':
      return '<string length="32" />';
    default:
      return '<WORD />';
  }
}

function isConstantAddress(addr: string): boolean {
  const norm = addr.trim().toUpperCase();
  return (
    !norm ||
    /^K-?\d+$/.test(norm) ||
    /^H[0-9A-F]+$/.test(norm) ||
    /^-?\d+(\.\d+)?$/.test(norm) ||
    /^T#\d+(MS|S)$/i.test(norm)
  );
}

function isSystemSpecialRelay(addr: string): boolean {
  return /^SM\d+$/i.test(addr.trim());
}

interface HarvestedVar {
  address: string;
  identifier: string;
  dataType: UniversalDataType | string;
  comment: string;
}

function harvestProjectVars(project: PLCProject): Map<string, HarvestedVar> {
  const byAddr = new Map<string, HarvestedVar>();
  const usedIds = new Set<string>();

  const registerAddr = (
    rawAddr: string | undefined,
    preferredSymbol: string | undefined,
    dataType: UniversalDataType | string,
    comment: string
  ) => {
    const addr = (rawAddr ?? '').trim().toUpperCase();
    if (!addr || isConstantAddress(addr) || isSystemSpecialRelay(addr)) return;
    if (byAddr.has(addr)) return;

    const baseId = toSafeIecIdentifier(preferredSymbol || addr, `V_${addr}`);
    let uniqueId = baseId;
    let suffix = 1;
    while (usedIds.has(uniqueId.toUpperCase())) {
      uniqueId = `${baseId}_${suffix++}`;
    }
    usedIds.add(uniqueId.toUpperCase());

    // Timers/Counters referenced as global bit/word status use BOOL/INT; TON/CTU instances use distinct TON_*/CTU_* names
    const safeType = dataType === 'STRUCT' ? 'WORD' : dataType || 'BOOL';
    byAddr.set(addr, {
      address: addr,
      identifier: uniqueId,
      dataType: safeType,
      comment,
    });
  };

  for (const prog of project.programs ?? []) {
    for (const net of prog?.networks ?? []) {
      for (const rung of net?.rungs ?? []) {
        for (const el of rung?.elements ?? []) {
          if (!el?.device) continue;
          const devDataType =
            el.kind === 'instruction' && (el.category === 'TIMER' || el.category === 'COUNTER')
              ? 'BOOL'
              : el.device.dataType || 'BOOL';
          registerAddr(
            el.device.address,
            el.symbol || el.device.symbol,
            devDataType,
            el.comment || el.device.description || ''
          );
          if (el.kind === 'instruction') {
            for (const op of el.operands ?? []) {
              registerAddr(
                op?.reference?.address,
                op?.reference?.symbol,
                op?.reference?.dataType || 'INT',
                op?.reference?.description || ''
              );
            }
          }
        }
      }
    }
  }

  return byAddr;
}

function collectNetworkVarAddrs(elements: UniversalLadderElement[]): string[] {
  const addrs = new Set<string>();
  for (const el of elements) {
    if (!el?.device) continue;
    const dAddr = el.device.address.trim().toUpperCase();
    if (dAddr && !isConstantAddress(dAddr) && !isSystemSpecialRelay(dAddr)) {
      addrs.add(dAddr);
    }
    if (el.kind === 'instruction') {
      for (const op of el.operands ?? []) {
        const oAddr = (op?.reference?.address ?? '').trim().toUpperCase();
        if (oAddr && !isConstantAddress(oAddr) && !isSystemSpecialRelay(oAddr)) {
          addrs.add(oAddr);
        }
      }
    }
  }
  return Array.from(addrs);
}

function formatIecLiteral(raw: string, varLookup: Map<string, HarvestedVar>): string {
  const trimmed = raw.trim().toUpperCase();
  if (/^K-?\d+$/.test(trimmed)) return trimmed.slice(1);
  if (/^H[0-9A-F]+$/.test(trimmed)) return `16#${trimmed.slice(1)}`;
  const found = varLookup.get(trimmed);
  return found ? found.identifier : trimmed;
}

function emitBlockNode(
  lines: string[],
  allocId: () => number,
  inst: UniversalInstructionElement,
  upstreamIds: number[],
  xPos: number,
  yPos: number,
  varLookup: Map<string, HarvestedVar>
): number {
  const blockId = allocId();
  const upOpcode = inst.opcode.trim().toUpperCase();
  const isTimer = inst.category === 'TIMER' || upOpcode === 'TON' || upOpcode === 'RTO' || upOpcode === 'ST';
  const isCounter = inst.category === 'COUNTER' || upOpcode === 'CTU' || upOpcode === 'CTD';
  const typeName = isTimer ? 'TON' : isCounter ? 'CTU' : upOpcode;

  const addrUpper = inst.device.address.trim().toUpperCase();
  // Distinct FB instance name so Timer/Counter instance never collides with T0/C0 BOOL global var
  const instanceName = isTimer
    ? `TON_${toSafeIecIdentifier(addrUpper)}`
    : isCounter
      ? `CTU_${toSafeIecIdentifier(addrUpper)}`
      : `${toSafeIecIdentifier(typeName)}_${blockId}`;

  // Emit external <inVariable> nodes required by strict IEC 61131-10 TC6 0201
  const dataConnections: Array<{ formal: string; refId: number }> = [];
  const baseOps = inst.operands ?? [];
  baseOps.forEach((op, idx) => {
    const valText =
      isTimer && (op.name === 'PT' || idx === 0) && /^K\d+$/i.test(op.reference.address.trim())
        ? `T#${Number.parseInt(op.reference.address.trim().slice(1), 10) * 100}ms`
        : formatIecLiteral(op.reference.address, varLookup);
    const inVarId = allocId();
    lines.push(
      `              <inVariable localId="${inVarId}"><position x="${xPos - 40}" y="${yPos + 20 + idx * 18}" /><connectionPointOut /><expression>${escapeXml(valText)}</expression></inVariable>`
    );
    dataConnections.push({ formal: op.name || `IN${idx + 1}`, refId: inVarId });
  });

  const connXml = upstreamIds.map((uid) => `<connection refLocalId="${uid}" />`).join('');
  lines.push(
    `              <block localId="${blockId}" typeName="${escapeXml(typeName)}" instanceName="${escapeXml(instanceName)}">`
  );
  lines.push(`                <position x="${xPos}" y="${yPos}" />`);
  lines.push('                <inputVariables>');
  lines.push(
    `                  <variable formalParameter="${isTimer ? 'IN' : isCounter ? 'CU' : 'EN'}"><connectionPointIn>${connXml}</connectionPointIn></variable>`
  );
  for (const dc of dataConnections) {
    lines.push(
      `                  <variable formalParameter="${escapeXml(dc.formal)}"><connectionPointIn><connection refLocalId="${dc.refId}" /></connectionPointIn></variable>`
    );
  }
  lines.push('                </inputVariables>');
  lines.push('                <outputVariables>');
  lines.push(
    `                  <variable formalParameter="${isTimer || isCounter ? 'Q' : 'ENO'}"><connectionPointOut /></variable>`
  );
  lines.push('                </outputVariables>');
  lines.push('              </block>');
  return blockId;
}

/**
 * Generates strict IEC 61131-10 (PLCopen TC6 0201) XML formatted cleanly for
 * Mitsubishi GX Works3 `[Project] -> [Import File] -> [IEC61131-10 XML Format]`.
 *
 * Key strict compliance guarantees:
 * - Zero non-standard `<plcgeniusRung>` wrappers directly inside `<LD>`.
 * - Global variables declared under `<instances><configurations><configuration><resource><globalVars>`
 *   with external bindings in each POU `<interface><externalVars>`.
 * - Valid `<contact>` and `<coil>` element ordering (`position -> connectionPointIn -> connectionPointOut -> variable`).
 * - `<block>` uses separate `<inVariable>` nodes connected via `refLocalId`, and Timer/Counter FB instances
 *   use distinct `TON_T0` / `CTU_C0` identifiers so global bits `T0` / `C0` never collide.
 */
export function serializeProjectToGx3IecXml(
  project: PLCProject,
  cpuModel?: string
): { xml: string; warnings: string[] } {
  const nowIso = new Date().toISOString();
  const safeCpu = cpuModel || project.plcModel || 'FX5U-32MR/ES';
  const varLookup = harvestProjectVars(project);
  const warnings: string[] = [
    'EXPERIMENTAL: Structured per Mitsubishi GX Works3 Operating Manual (SH-081215ENG) Section 3 IEC61131-10 XML import rules — NOT verified inside live GX Works3.',
    'GX Works3 IEC 61131-10 XML import does not assign CPU module hardware trees or device memory area parameters; configure CPU parameters inside GX Works3 before rebuild.',
  ];

  const usedPouNames = new Set<string>();
  const allocUniquePouName = (raw: string): string => {
    const base = toSafeIecIdentifier(raw, 'POU_Main');
    let name = base;
    let idx = 1;
    while (usedPouNames.has(name.toUpperCase())) {
      name = `${base}_${idx++}`;
    }
    usedPouNames.add(name.toUpperCase());
    return name;
  };

  const pouEntries: Array<{ pouName: string; pouXml: string }> = [];

  for (const prog of project.programs ?? []) {
    for (const net of prog?.networks ?? []) {
      const pouName = allocUniquePouName(`${prog.name}_${net.name}`);
      const allNetEls: UniversalLadderElement[] = [];
      for (const r of net?.rungs ?? []) {
        allNetEls.push(...(r?.elements ?? []));
      }
      const extAddrs = collectNetworkVarAddrs(allNetEls);

      const pouLines: string[] = [];
      pouLines.push(`      <pou name="${escapeXml(pouName)}" pouType="program">`);
      pouLines.push('        <interface>');
      if (extAddrs.length > 0) {
        pouLines.push('          <externalVars>');
        for (const addr of extAddrs) {
          const v = varLookup.get(addr);
          if (!v) continue;
          pouLines.push(
            `            <variable name="${escapeXml(v.identifier)}" address="${escapeXml(v.address)}"><type>${renderIecTypeXml(v.dataType)}</type></variable>`
          );
        }
        pouLines.push('          </externalVars>');
      }
      // Declare local FB instances for timers & counters used in this network
      const fbInstances: Array<{ instanceName: string; fbType: 'TON' | 'CTU' }> = [];
      const seenFb = new Set<string>();
      for (const el of allNetEls) {
        if (el?.kind !== 'instruction') continue;
        const op = el.opcode.trim().toUpperCase();
        if (el.category === 'TIMER' || op === 'TON' || op === 'RTO' || op === 'ST') {
          const idName = `TON_${toSafeIecIdentifier(el.device.address.toUpperCase())}`;
          if (!seenFb.has(idName)) {
            seenFb.add(idName);
            fbInstances.push({ instanceName: idName, fbType: 'TON' });
          }
        } else if (el.category === 'COUNTER' || op === 'CTU' || op === 'CTD') {
          const idName = `CTU_${toSafeIecIdentifier(el.device.address.toUpperCase())}`;
          if (!seenFb.has(idName)) {
            seenFb.add(idName);
            fbInstances.push({ instanceName: idName, fbType: 'CTU' });
          }
        }
      }
      if (fbInstances.length > 0) {
        pouLines.push('          <localVars>');
        for (const fb of fbInstances) {
          pouLines.push(
            `            <variable name="${escapeXml(fb.instanceName)}"><type><derived name="${fb.fbType}" /></type></variable>`
          );
        }
        pouLines.push('          </localVars>');
      }
      pouLines.push('        </interface>');
      pouLines.push('        <body>');
      pouLines.push('          <LD>');

      let nextId = 2;
      const allocId = () => nextId++;
      const totalHeight = Math.max(240, (net.rungs?.length ?? 1) * 140 + 80);
      pouLines.push(
        `            <leftPowerRail localId="1" width="10" height="${totalHeight}"><position x="0" y="0" /><connectionPointOut formalParameter="none" /></leftPowerRail>`
      );

      const finalRailRefs: number[] = [];

      for (const rung of net?.rungs ?? []) {
        const yBase = 40 + (Math.max(1, rung.rungNumber) - 1) * 130;
        const commentId = allocId();
        const rungTitle = `Rung ${rung.rungNumber}: ${rung.label || `Rung ${rung.rungNumber}`}${rung.comment ? ` — ${rung.comment}` : ''}`;
        pouLines.push(`            <!-- Rung ${rung.rungNumber}: ${escapeXmlComment(rung.label || `Rung ${rung.rungNumber}`)} -->`);
        pouLines.push(
          `            <comment localId="${commentId}" width="680" height="24"><position x="40" y="${yBase - 30}" /><content><xhtml xmlns="http://www.w3.org/1999/xhtml">${escapeXml(rungTitle)}</xhtml></content></comment>`
        );

        if (!rung.enabled) {
          const disId = allocId();
          pouLines.push(
            `            <comment localId="${disId}" width="500" height="20"><position x="40" y="${yBase}" /><content><xhtml xmlns="http://www.w3.org/1999/xhtml">[DISABLED IN PLC GENIUS] Skipped from active scan</xhtml></content></comment>`
          );
          warnings.push(`Rung ${rung.rungNumber} (${rung.label}) is disabled and exported as an IEC comment only.`);
          continue;
        }

        const emittedIdByElId = new Map<string, number>();
        const branchById = new Map<string, LadderRung['branches'][number]>();
        for (const br of rung.branches ?? []) branchById.set(br.id, br);

        const elById = new Map<string, UniversalLadderElement>();
        for (const el of rung.elements ?? []) elById.set(el.id, el);

        const outIdSet = new Set((rung.outputInstructions ?? []).map((o) => o.id));
        const mainInputIds = (rung.mainPath?.elementIds ?? []).filter((id) => !outIdSet.has(id));

        const emitConditionEl = (
          el: UniversalLadderElement,
          upstreamIds: number[],
          xPos: number,
          yPos: number
        ): number => {
          if (el.kind === 'contact') {
            const id = allocId();
            const negated = el.contactType === 'NC' ? 'true' : 'false';
            const edgeAttr =
              el.contactType === 'POSITIVE_EDGE'
                ? ' edge="rising"'
                : el.contactType === 'NEGATIVE_EDGE'
                  ? ' edge="falling"'
                  : '';
            const addr = el.device.address.trim().toUpperCase();
            const vName = formatIecLiteral(addr, varLookup);
            const connXml = upstreamIds.map((u) => `<connection refLocalId="${u}" />`).join('');
            pouLines.push(
              `            <contact localId="${id}" negated="${negated}"${edgeAttr}><position x="${xPos}" y="${yPos}" /><connectionPointIn>${connXml}</connectionPointIn><connectionPointOut /><variable>${escapeXml(vName)}</variable></contact>`
            );
            emittedIdByElId.set(el.id, id);
            return id;
          }
          if (el.kind === 'instruction') {
            const bid = emitBlockNode(pouLines, allocId, el, upstreamIds, xPos, yPos, varLookup);
            emittedIdByElId.set(el.id, bid);
            return bid;
          }
          return upstreamIds[0] ?? 1;
        };

        // Track tail XML localIds feeding into downstream main elements (and outputs)
        let cursorUpstream: number[] = [1];
        let xCursor = 60;
        const mergeTailsByMainElId = new Map<string, number[]>();

        // Index branches keyed by their merge destination (`node_<elId>`) and split origin (`node_<elId>` or leftRail)
        const branchesMergingIntoEl = new Map<string, Array<LadderRung['branches'][number]>>();
        const branchTailByBranchId = new Map<string, number>();

        for (const br of rung.branches ?? []) {
          const targetId = br.mergeToNodeId.replace(/^node_/, '');
          const list = branchesMergingIntoEl.get(targetId) ?? [];
          list.push(br);
          branchesMergingIntoEl.set(targetId, list);
        }

        const mainLocalIds: number[] = [];
        for (let idx = 0; idx < mainInputIds.length; idx++) {
          const elId = mainInputIds[idx];
          const el = elById.get(elId);
          if (!el) continue;

          // Emit any parallel branches merging right BEFORE this element
          const incomingBranches = branchesMergingIntoEl.get(elId) ?? [];
          const mergedUpstream = [...cursorUpstream];
          for (let bIdx = 0; bIdx < incomingBranches.length; bIdx++) {
            const br = incomingBranches[bIdx];
            const splitElId = br.splitFromNodeId.replace(/^node_/, '');
            const splitRef =
              br.splitFromNodeId === rung.connectivity.leftRailNodeId
                ? 1
                : emittedIdByElId.get(splitElId) ?? 1;
            let brPrev = [splitRef];
            let brX = Math.max(60, xCursor - 90 * (br.elementIds?.length || 1));
            const brY = yBase + 52 * (bIdx + 1);
            for (const bElId of br.elementIds ?? []) {
              const bEl = elById.get(bElId);
              if (!bEl) continue;
              const nid = emitConditionEl(bEl, brPrev, brX, brY);
              brPrev = [nid];
              brX += 90;
            }
            if (brPrev.length > 0 && brPrev[0] !== splitRef) {
              mergedUpstream.push(brPrev[0]);
              branchTailByBranchId.set(br.id, brPrev[0]);
            }
          }

          const nodeId = emitConditionEl(el, mergedUpstream, xCursor, yBase);
          mainLocalIds.push(nodeId);
          cursorUpstream = [nodeId];
          xCursor += 95;
        }

        // Handle branches that merge directly into an output element or rightRail
        const outputFeeders = [...cursorUpstream];
        for (const br of rung.branches ?? []) {
          if (branchTailByBranchId.has(br.id)) continue;
          const splitElId = br.splitFromNodeId.replace(/^node_/, '');
          const splitRef =
            br.splitFromNodeId === rung.connectivity.leftRailNodeId
              ? 1
              : emittedIdByElId.get(splitElId) ?? 1;
          let brPrev = [splitRef];
          let brX = 60;
          const brY = yBase + 56;
          for (const bElId of br.elementIds ?? []) {
            const bEl = elById.get(bElId);
            if (!bEl) continue;
            const nid = emitConditionEl(bEl, brPrev, brX, brY);
            brPrev = [nid];
            brX += 90;
          }
          if (brPrev[0] !== splitRef) {
            outputFeeders.push(brPrev[0]);
          }
        }
        void mergeTailsByMainElId;

        // Emit output coils & instructions
        const outputs = rung.outputInstructions ?? [];
        for (let oIdx = 0; oIdx < outputs.length; oIdx++) {
          const out = outputs[oIdx];
          const outY = yBase + oIdx * 48;
          if (out.kind === 'coil') {
            const oid = allocId();
            const negated = out.coilType === 'NEGATED' ? 'true' : 'false';
            const storageAttr =
              out.coilType === 'SET'
                ? ' storage="set"'
                : out.coilType === 'RESET'
                  ? ' storage="reset"'
                  : '';
            const vName = formatIecLiteral(out.device.address.toUpperCase(), varLookup);
            const connXml = outputFeeders.map((u) => `<connection refLocalId="${u}" />`).join('');
            pouLines.push(
              `            <coil localId="${oid}" negated="${negated}"${storageAttr}><position x="760" y="${outY}" /><connectionPointIn>${connXml}</connectionPointIn><connectionPointOut /><variable>${escapeXml(vName)}</variable></coil>`
            );
            finalRailRefs.push(oid);
          } else if (out.kind === 'instruction') {
            const bid = emitBlockNode(pouLines, allocId, out, outputFeeders, 620, outY - 8, varLookup);
            finalRailRefs.push(bid);
          }
        }
      }

      const rightId = 99999;
      const rightConns = (finalRailRefs.length > 0 ? finalRailRefs : [1])
        .map((id) => `<connection refLocalId="${id}" />`)
        .join('');
      pouLines.push(
        `            <rightPowerRail localId="${rightId}" width="10" height="${totalHeight}"><position x="880" y="0" /><connectionPointIn>${rightConns}</connectionPointIn></rightPowerRail>`
      );
      pouLines.push('          </LD>');
      pouLines.push('        </body>');
      pouLines.push('      </pou>');

      pouEntries.push({ pouName, pouXml: pouLines.join('\n') });
    }
  }

  const lines: string[] = [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<!-- Generated by PLC GENIUS — Mitsubishi GX Works3 IEC 61131-10 (TC6 0201) XML (${escapeXmlComment(safeCpu)}) -->`,
    '<!-- HONESTY NOTICE: EXPERIMENTAL exchange artifact — NOT compiled or verified inside official Mitsubishi GX Works3. -->',
    '<project xmlns="http://www.plcopen.org/xml/tc6_0201">',
    `  <fileHeader companyName="Mitsubishi Electric (Target)" productName="${escapeXml(safeCpu)}" productVersion="1.0" creationDateTime="${nowIso}" />`,
    `  <contentHeader name="${escapeXml(toSafeIecIdentifier(project.name, 'FX5U_Project'))}" modificationDateTime="${nowIso}">`,
    '    <coordinateInfo>',
    '      <fbd><scaling x="1" y="1" /></fbd>',
    '      <ld><scaling x="1" y="1" /></ld>',
    '      <sfc><scaling x="1" y="1" /></sfc>',
    '    </coordinateInfo>',
    '  </contentHeader>',
    '  <types>',
    '    <dataTypes />',
    '    <pous>',
    ...pouEntries.map((p) => p.pouXml),
    '    </pous>',
    '  </types>',
    '  <instances>',
    '    <configurations>',
    `      <configuration name="FX5U_Configuration">`,
    `        <resource name="${escapeXml(toSafeIecIdentifier(safeCpu, 'FX5U_CPU'))}">`,
    `          <task name="MAIN_SCAN" priority="0" interval="T#20ms">`,
    ...pouEntries.map(
      (p) =>
        `            <pouInstance name="Inst_${escapeXml(p.pouName)}" typeName="${escapeXml(p.pouName)}" />`
    ),
    '          </task>',
    '          <globalVars>',
    ...Array.from(varLookup.values()).map(
      (v) =>
        `            <variable name="${escapeXml(v.identifier)}" address="${escapeXml(v.address)}"><type>${renderIecTypeXml(v.dataType)}</type>${v.comment ? `<documentation><xhtml xmlns="http://www.w3.org/1999/xhtml">${escapeXml(v.comment)}</xhtml></documentation>` : ''}</variable>`
    ),
    '          </globalVars>',
    '        </resource>',
    '      </configuration>',
    '    </configurations>',
    '  </instances>',
    '</project>',
  ];

  return { xml: lines.join('\n'), warnings };
}
