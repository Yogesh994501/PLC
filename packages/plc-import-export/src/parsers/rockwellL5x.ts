import type {
  LadderRung,
  PLCProject,
  UniversalCoilElement,
  UniversalInstructionElement,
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

export interface L5XParseResult {
  ok: boolean;
  project?: PLCProject;
  unresolvedElements: UnresolvedElementRecord[];
  warnings: string[];
  errors: string[];
}

function extractCdataOrText(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = re.exec(block);
  if (!m) return '';
  let inner = m[1].trim();
  if (inner.includes('<![CDATA[')) {
    // Reassemble adjacent CDATA segments including escaped ]]]]><![CDATA[>
    const segments: string[] = [];
    const cdataRe = /<!\[CDATA\[([\s\S]*?)\]\]>/g;
    for (const seg of inner.matchAll(cdataRe)) {
      segments.push(seg[1]);
    }
    if (segments.length > 0) {
      inner = segments.join('');
    }
  }
  return inner.trim();
}

type RllAstNode =
  | { kind: 'call'; op: string; args: string[]; raw: string }
  | { kind: 'branch'; paths: RllAstNode[][] };

function tokenizeRllNeutralText(input: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  const s = input.trim().replace(/;+$/, '');
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '[' || ch === ']' || ch === ',') {
      tokens.push(ch);
      i += 1;
      continue;
    }
    // Instruction call: OP(arg1,arg2,...)
    const rem = s.slice(i);
    const m = /^([A-Za-z_][A-Za-z0-9_]*)\(([^)]*)\)/.exec(rem);
    if (m) {
      tokens.push(m[0]);
      i += m[0].length;
      continue;
    }
    i += 1;
  }
  return tokens;
}

function parseRllSequence(tokens: string[], posRef: { i: number }, stopOnBranchEnd: boolean): RllAstNode[] {
  const list: RllAstNode[] = [];
  while (posRef.i < tokens.length) {
    const tok = tokens[posRef.i];
    if (stopOnBranchEnd && (tok === ',' || tok === ']')) {
      break;
    }
    if (tok === '[') {
      posRef.i += 1;
      const paths: RllAstNode[][] = [];
      while (posRef.i < tokens.length) {
        paths.push(parseRllSequence(tokens, posRef, true));
        if (tokens[posRef.i] === ',') {
          posRef.i += 1;
          continue;
        }
        if (tokens[posRef.i] === ']') {
          posRef.i += 1;
        }
        break;
      }
      list.push({ kind: 'branch', paths });
      continue;
    }
    const callMatch = /^([A-Za-z_][A-Za-z0-9_]*)\(([^)]*)\)$/.exec(tok);
    if (callMatch) {
      const op = callMatch[1].toUpperCase();
      const args = callMatch[2]
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
      list.push({ kind: 'call', op, args, raw: tok });
    }
    posRef.i += 1;
  }
  return list;
}

const COMPARE_OP_MAP: Record<string, string> = {
  EQU: 'CMP_EQ',
  NEQ: 'CMP_NE',
  GRT: 'CMP_GT',
  GEQ: 'CMP_GE',
  LES: 'CMP_LT',
  LEQ: 'CMP_LE',
};

/**
 * Documented Subset Parser for Rockwell Studio 5000 L5X XML.
 * Supports multi-segment CDATA, [ , ] parallel branches, contacts, coils,
 * timers, counters, comparisons, move, and arithmetic instructions.
 */
export function parseRockwellL5X(xmlText: string, fileName = 'project.L5X'): L5XParseResult {
  const warnings: string[] = [];
  const errors: string[] = [];
  const unresolvedElements: UnresolvedElementRecord[] = [];

  if (!/<RSLogix5000Content\b/i.test(xmlText)) {
    return {
      ok: false,
      unresolvedElements,
      warnings,
      errors: ['Invalid L5X XML: missing <RSLogix5000Content> root element.'],
    };
  }

  const ctrlMatch = /<Controller\b([^>]*)>/i.exec(xmlText);
  const ctrlAttrs = ctrlMatch?.[1] ?? '';
  const nameMatch = /\bName="([^"]+)"/i.exec(ctrlAttrs);
  const cpuMatch = /\bProcessorType="([^"]+)"/i.exec(ctrlAttrs);
  const projectName = nameMatch?.[1] || fileName.replace(/\.l5x$/i, '');
  const cpuModel = cpuMatch?.[1] || '5069-L306ER';

  const rungMatches = Array.from(xmlText.matchAll(/<Rung\b([^>]*)>([\s\S]*?)<\/Rung>/gi));
  const rungs: LadderRung[] = [];

  rungMatches.forEach((m, idx) => {
    const body = m[2];
    const comment = extractCdataOrText(body, 'Comment');
    const rawText = extractCdataOrText(body, 'Text');
    const tokens = tokenizeRllNeutralText(rawText);
    const ast = parseRllSequence(tokens, { i: 0 }, false);

    const mainElements: UniversalLadderElement[] = [];
    const outputInstructions: Array<UniversalCoilElement | UniversalInstructionElement> = [];
    const pendingBranches: Array<{ splitAnchorIdx: number; mergeAnchorIdx: number; elements: UniversalLadderElement[] }> = [];
    let tokIdx = 0;

    const convertInputCall = (
      call: Extract<RllAstNode, { kind: 'call' }>
    ): UniversalLadderElement | null => {
      const { op, args, raw } = call;
      const id = `l5x_r${idx}_e${tokIdx++}`;
      if (op === 'XIC' || op === 'XIO') {
        const tag = args[0] || 'Input_Tag';
        return createContact({
          id,
          contactType: op === 'XIO' ? 'NC' : 'NO',
          device: createDeviceReference({
            manufacturer: 'rockwell',
            deviceFamily: tag.includes(':I.') ? 'INPUT' : 'INTERNAL_RELAY',
            address: tag,
            symbol: tag,
          }),
        });
      }
      if (op in COMPARE_OP_MAP) {
        const srcA = args[0] || 'Val_A';
        const srcB = args[1] || '0';
        return createInstruction({
          id,
          category: 'COMPARE',
          opcode: COMPARE_OP_MAP[op],
          device: createDeviceReference({
            manufacturer: 'rockwell',
            deviceFamily: 'DATA_REGISTER',
            dataType: 'DINT',
            address: srcA,
            symbol: srcA,
          }),
          operands: [
            {
              name: 's1',
              direction: 'IN',
              reference: createDeviceReference({ manufacturer: 'rockwell', deviceFamily: 'DATA_REGISTER', address: srcA }),
            },
            {
              name: 's2',
              direction: 'IN',
              reference: createDeviceReference({
                manufacturer: 'rockwell',
                deviceFamily: /^-?\d+$/.test(srcB) ? 'CONSTANT' : 'DATA_REGISTER',
                address: srcB,
              }),
            },
          ],
        });
      }
      unresolvedElements.push({
        id: `l5x-unres-${idx}-${tokIdx}`,
        location: `L5X Rung ${idx}`,
        rawSource: raw,
        reason: `Rockwell instruction "${op}" preserved in metadata.`,
        manufacturer: 'rockwell',
        preservedInMetadata: true,
      });
      warnings.push(`Rung ${idx}: preserved unsupported L5X instruction "${op}".`);
      return null;
    };

    const handleOutputOrInput = (node: RllAstNode) => {
      if (node.kind === 'branch') {
        // Check if branch contains outputs (right side) or inputs (left side)
        const flatCalls = node.paths.flat().filter((n): n is Extract<RllAstNode, { kind: 'call' }> => n.kind === 'call');
        const looksLikeOutputs = flatCalls.every((c) =>
          ['OTE', 'OTL', 'OTU', 'TON', 'TOF', 'RTO', 'CTU', 'CTD', 'MOV', 'ADD', 'SUB', 'MUL', 'DIV'].includes(c.op)
        );
        if (looksLikeOutputs) {
          flatCalls.forEach((c) => handleOutputOrInput(c));
          return;
        }
        const splitAnchorIdx = mainElements.length - 1;
        const path0 = node.paths[0] ?? [];
        for (const n of path0) {
          if (n.kind === 'call') {
            if (n.op === 'ONS') continue;
            const el = convertInputCall(n);
            if (el) mainElements.push(el);
          }
        }
        const mergeAnchorIdx = mainElements.length;
        for (let b = 1; b < node.paths.length; b += 1) {
          const brEls: UniversalLadderElement[] = [];
          for (const n of node.paths[b]) {
            if (n.kind === 'call') {
              if (n.op === 'ONS') continue;
              const el = convertInputCall(n);
              if (el) brEls.push(el);
            }
          }
          if (brEls.length > 0) {
            pendingBranches.push({ splitAnchorIdx, mergeAnchorIdx, elements: brEls });
          }
        }
        return;
      }

      const { op, args, raw } = node;
      const id = `l5x_r${idx}_e${tokIdx++}`;
      if (op === 'ONS') {
        // Promote immediately preceding contact to POSITIVE_EDGE
        const prev = mainElements[mainElements.length - 1];
        if (prev && prev.kind === 'contact') {
          prev.contactType = 'POSITIVE_EDGE';
        }
        return;
      }
      if (op === 'OTE' || op === 'OTL' || op === 'OTU') {
        const tag = args[0] || 'Output_Tag';
        outputInstructions.push(
          createCoil({
            id,
            coilType: op === 'OTL' ? 'SET' : op === 'OTU' ? 'RESET' : 'NORMAL',
            device: createDeviceReference({
              manufacturer: 'rockwell',
              deviceFamily: tag.includes(':O.') ? 'OUTPUT' : 'INTERNAL_RELAY',
              address: tag,
              symbol: tag,
            }),
          })
        );
        return;
      }
      if (op === 'TON' || op === 'TOF' || op === 'RTO' || op === 'CTU' || op === 'CTD') {
        const isTimer = op === 'TON' || op === 'TOF' || op === 'RTO';
        const tag = args[0] || (isTimer ? 'Timer_0' : 'Counter_0');
        const preset = args[1] || (isTimer ? '1000' : '10');
        outputInstructions.push(
          createInstruction({
            id,
            category: isTimer ? 'TIMER' : 'COUNTER',
            opcode: op,
            device: createDeviceReference({
              manufacturer: 'rockwell',
              deviceFamily: isTimer ? 'TIMER' : 'COUNTER',
              address: tag,
              symbol: tag,
            }),
            operands: [
              {
                name: isTimer ? 'PT' : 'PV',
                direction: 'IN',
                reference: createDeviceReference({
                  manufacturer: 'rockwell',
                  deviceFamily: 'CONSTANT',
                  address: preset,
                }),
              },
            ],
          })
        );
        return;
      }
      if (op === 'MOV') {
        const src = args[0] || '0';
        const dst = args[1] || 'Dest_Tag';
        outputInstructions.push(
          createInstruction({
            id,
            category: 'MOVE',
            opcode: 'MOV',
            device: createDeviceReference({
              manufacturer: 'rockwell',
              deviceFamily: 'DATA_REGISTER',
              dataType: 'DINT',
              address: dst,
              symbol: dst,
            }),
            operands: [
              {
                name: 'IN',
                direction: 'IN',
                reference: createDeviceReference({
                  manufacturer: 'rockwell',
                  deviceFamily: /^-?\d+$/.test(src) ? 'CONSTANT' : 'DATA_REGISTER',
                  address: src,
                }),
              },
              {
                name: 'OUT',
                direction: 'OUT',
                reference: createDeviceReference({
                  manufacturer: 'rockwell',
                  deviceFamily: 'DATA_REGISTER',
                  address: dst,
                }),
              },
            ],
          })
        );
        return;
      }
      if (op === 'ADD' || op === 'SUB' || op === 'MUL' || op === 'DIV') {
        const a = args[0] || '0';
        const b = args[1] || '1';
        const dst = args[2] || 'Math_Dest';
        outputInstructions.push(
          createInstruction({
            id,
            category: 'ARITHMETIC',
            opcode: op,
            device: createDeviceReference({
              manufacturer: 'rockwell',
              deviceFamily: 'DATA_REGISTER',
              dataType: 'DINT',
              address: dst,
              symbol: dst,
            }),
            operands: [
              {
                name: 'IN1',
                direction: 'IN',
                reference: createDeviceReference({
                  manufacturer: 'rockwell',
                  deviceFamily: /^-?\d+$/.test(a) ? 'CONSTANT' : 'DATA_REGISTER',
                  address: a,
                }),
              },
              {
                name: 'IN2',
                direction: 'IN',
                reference: createDeviceReference({
                  manufacturer: 'rockwell',
                  deviceFamily: /^-?\d+$/.test(b) ? 'CONSTANT' : 'DATA_REGISTER',
                  address: b,
                }),
              },
              {
                name: 'OUT',
                direction: 'OUT',
                reference: createDeviceReference({
                  manufacturer: 'rockwell',
                  deviceFamily: 'DATA_REGISTER',
                  address: dst,
                }),
              },
            ],
          })
        );
        return;
      }
      if (op === 'NOP') return;

      const inputEl = convertInputCall(node);
      if (inputEl) mainElements.push(inputEl);
      else if (!['XIC', 'XIO'].includes(op) && !(op in COMPARE_OP_MAP)) {
        // already logged inside convertInputCall
        void raw;
      }
    };

    ast.forEach((n) => handleOutputOrInput(n));

    if (mainElements.length > 0 || outputInstructions.length > 0) {
      let rung = createRung({
        id: `l5x_rung_${idx}`,
        rungNumber: idx + 1,
        label: `L5X Rung ${idx}`,
        comment: comment || rawText,
        mainElements,
        outputInstructions,
      });

      for (const pb of pendingBranches) {
        const splitFromNodeId =
          pb.splitAnchorIdx < 0
            ? rung.connectivity.leftRailNodeId
            : `node_${mainElements[pb.splitAnchorIdx]?.id}`;
        const mergeToNodeId =
          pb.mergeAnchorIdx < mainElements.length
            ? `node_${mainElements[pb.mergeAnchorIdx].id}`
            : outputInstructions[0]
              ? `node_${outputInstructions[0].id}`
              : rung.connectivity.rightRailNodeId;
        rung = addParallelBranchToRung(rung, {
          splitFromNodeId,
          mergeToNodeId,
          branchElements: pb.elements,
          comment: 'L5X Parallel Branch',
        }).rung;
      }

      rungs.push(rung);
    }
  });

  if (rungs.length === 0) {
    warnings.push('No supported ladder rungs were extracted from the L5X file; project shell created.');
  }

  const project = createProject({
    id: `imp_l5x_${Date.now()}`,
    name: projectName,
    description: `Imported Rockwell Studio 5000 L5X subset (${fileName}).`,
    manufacturer: 'rockwell',
    plcModel: cpuModel,
    programs: [
      createProgram({
        id: 'l5x_prog_main',
        name: 'MainProgram',
        description: 'Imported from Rockwell L5X',
        executionOrder: 0,
        networks: [
          createNetwork({
            id: 'l5x_net_main',
            name: 'MainRoutine',
            description: 'Imported L5X rungs',
            executionOrder: 0,
            rungs,
          }),
        ],
      }),
    ],
    metadata: {
      importSourceFormat: 'rockwell_l5x',
      originalFileName: fileName,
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
