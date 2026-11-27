import type {
  LogicalExpression,
  PLCProject,
  UniversalInstructionElement,
} from '../../../shared-types/src/index.ts';
import { convertRungToLogicalExpressions } from '../../../ladder-core/src/index.ts';

function sanitizeStComment(raw: string): string {
  return (raw ?? '').replace(/\(\*/g, '( *').replace(/\*\)/g, '* )').replace(/\r?\n/g, ' ');
}

function toSafeStId(raw: string, fallback = 'Var_0'): string {
  const clean = (raw || fallback).trim().replace(/[^A-Za-z0-9_]/g, '_');
  const prefixed = /^[A-Za-z_]/.test(clean) ? clean : `V_${clean}`;
  return prefixed.replace(/_+/g, '_') || fallback;
}

function formatStLiteralOrAddr(raw: string, isMitsubishi: boolean): string {
  const trimmed = (raw ?? '').trim().toUpperCase();
  if (/^K-?\d+$/.test(trimmed)) return trimmed.slice(1);
  if (/^H[0-9A-F]+$/.test(trimmed)) return `16#${trimmed.slice(1)}`;
  if (/^T#\d+(MS|S)$/i.test(trimmed)) return trimmed;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return trimmed;
  if (isMitsubishi && /^(X|Y|M|L|F|SM|D|R)\d+$/i.test(trimmed)) {
    return trimmed;
  }
  return toSafeStId(trimmed);
}

interface EdgeDecl {
  instanceName: string;
  fbType: 'R_TRIG' | 'F_TRIG';
  clkExpr: string;
}

interface TimerFbCall {
  kind: 'TON' | 'CTU';
  instanceName: string;
  doneTarget: string;
  inExpr: string;
  presetLiteral: string;
  resetExpr?: string;
}

function exprToStBoolean(
  expr: LogicalExpression,
  edgeDecls: EdgeDecl[],
  edgeCounter: { n: number },
  timerCounterAliases: Map<string, string>,
  isMitsubishi: boolean
): string {
  switch (expr.type) {
    case 'LITERAL':
      return expr.value ? 'TRUE' : 'FALSE';
    case 'CONTACT': {
      const addr = expr.device.address.trim().toUpperCase();
      if (timerCounterAliases.has(addr)) {
        const ref = timerCounterAliases.get(addr)!;
        return expr.inverted ? `NOT (${ref})` : ref;
      }
      const lit = formatStLiteralOrAddr(addr, isMitsubishi);
      return expr.inverted ? `NOT ${lit}` : lit;
    }
    case 'NOT':
      return `NOT (${exprToStBoolean(expr.operand, edgeDecls, edgeCounter, timerCounterAliases, isMitsubishi)})`;
    case 'EDGE': {
      edgeCounter.n += 1;
      const addr = expr.device.address.trim().toUpperCase();
      const fbType = expr.edge === 'RISING' ? 'R_TRIG' : 'F_TRIG';
      const instanceName = `_Edge_${fbType}_${edgeCounter.n}_${toSafeStId(addr)}`;
      const clkExpr = timerCounterAliases.get(addr) ?? formatStLiteralOrAddr(addr, isMitsubishi);
      edgeDecls.push({ instanceName, fbType, clkExpr });
      return `${instanceName}.Q`;
    }
    case 'AND': {
      if (expr.operands.length === 0) return 'TRUE';
      const parts = expr.operands.map((o) =>
        exprToStBoolean(o, edgeDecls, edgeCounter, timerCounterAliases, isMitsubishi)
      );
      return `(${parts.join(' AND ')})`;
    }
    case 'OR': {
      if (expr.operands.length === 0) return 'FALSE';
      const parts = expr.operands.map((o) =>
        exprToStBoolean(o, edgeDecls, edgeCounter, timerCounterAliases, isMitsubishi)
      );
      return `(${parts.join(' OR ')})`;
    }
    case 'INSTRUCTION_CONDITION': {
      const up = expr.opcode.toUpperCase();
      const a = formatStLiteralOrAddr(expr.operands[0]?.reference.address ?? '0', isMitsubishi);
      const b = formatStLiteralOrAddr(expr.operands[1]?.reference.address ?? '0', isMitsubishi);
      if (up.endsWith('>=') || up.includes('GE')) return `(${a} >= ${b})`;
      if (up.endsWith('<=') || up.includes('LE')) return `(${a} <= ${b})`;
      if (up.endsWith('<>') || up.includes('NE')) return `(${a} <> ${b})`;
      if (up.endsWith('>') || up.includes('GT')) return `(${a} > ${b})`;
      if (up.endsWith('<') || up.includes('LT')) return `(${a} < ${b})`;
      return `(${a} = ${b})`;
    }
    default:
      return 'FALSE';
  }
}

/**
 * Compiles structured Universal `PLCProject` rungs across ALL programs & networks
 * into MELSEC iQ-F FX5U Structured Text (`.fx5u.st.txt`) or portable IEC 61131-3 ST (`.st.txt`).
 *
 * Guarantees:
 * - Unique `R_TRIG` / `F_TRIG` instances per edge contact occurrence, sampled unconditionally once per scan.
 * - Unconditional `TON` / `CTU` calls wired explicitly to `IN`/`CU` and any `RST T<n>` / `RST C<n>` reset rungs.
 * - Direct translation of `K` / `H` literals, `MOV` / `DMOV`, `ADD` / `SUB` / `MUL` / `DIV`, compares, and `SET` / `RST`.
 */
export function compileProjectToStructuredText(
  project: PLCProject,
  options?: { mitsubishiMode?: boolean; cpuModel?: string }
): { text: string; warnings: string[] } {
  const isMitsubishi = options?.mitsubishiMode ?? project.manufacturer === 'mitsubishi';
  const cpuModel = options?.cpuModel || project.plcModel || (isMitsubishi ? 'FX5U-32MR/ES' : 'Generic IEC 61131-3');
  const warnings: string[] = [];

  if (isMitsubishi) {
    warnings.push(
      'EXPERIMENTAL MELSEC iQ-F Structured Text listing — NOT verified inside official Mitsubishi GX Works3 F4 Convert.'
    );
  }

  const edgeDecls: EdgeDecl[] = [];
  const edgeCounter = { n: 0 };
  const fbCalls: TimerFbCall[] = [];
  const timerCounterAliases = new Map<string, string>();
  const resetCondByTarget = new Map<string, string[]>();

  // Pre-scan timer/counter declarations so done contacts resolve to TON_<T>.Q / CTU_<C>.Q
  for (const prog of project.programs ?? []) {
    for (const net of prog?.networks ?? []) {
      for (const rung of net?.rungs ?? []) {
        if (!rung?.enabled) continue;
        for (const out of rung.outputInstructions ?? []) {
          if (out.kind === 'instruction') {
            const op = out.opcode.toUpperCase();
            const dev = out.device.address.trim().toUpperCase();
            if (out.category === 'TIMER' || op === 'TON' || op === 'RTO' || op === 'ST') {
              timerCounterAliases.set(dev, `TON_${toSafeStId(dev)}.Q`);
            } else if (out.category === 'COUNTER' || op === 'CTU' || op === 'CTD') {
              timerCounterAliases.set(dev, `CTU_${toSafeStId(dev)}.Q`);
            }
          }
        }
      }
    }
  }

  const bodyStatements: string[] = [];
  const programs = [...(project.programs ?? [])].sort((a, b) => a.executionOrder - b.executionOrder);

  for (const prog of programs) {
    const networks = [...(prog?.networks ?? [])].sort((a, b) => a.executionOrder - b.executionOrder);
    for (const net of networks) {
      bodyStatements.push(
        `(* --- Program: ${sanitizeStComment(prog.name)} | Network: ${sanitizeStComment(net.name)} --- *)`
      );
      for (const rung of net?.rungs ?? []) {
        bodyStatements.push(
          `(* Rung ${rung.rungNumber}: ${sanitizeStComment(rung.label || `Rung ${rung.rungNumber}`)}${rung.comment ? ` — ${sanitizeStComment(rung.comment)}` : ''} *)`
        );
        if (!rung.enabled) {
          bodyStatements.push('(* [DISABLED RUNG] *)');
          continue;
        }
        const logic = convertRungToLogicalExpressions(rung);
        if (!logic.ok) {
          warnings.push(`Rung ${rung.rungNumber}: Skipped in ST due to connectivity error (${logic.errorCode}).`);
          bodyStatements.push(`(* ERROR ${logic.errorCode}: ${sanitizeStComment(logic.message)} *)`);
          continue;
        }

        const condExpr = exprToStBoolean(
          logic.driveCondition,
          edgeDecls,
          edgeCounter,
          timerCounterAliases,
          isMitsubishi
        );

        const nonTimerOutputs: string[] = [];
        for (const outLogic of logic.outputs) {
          const out = rung.outputInstructions.find((o) => o.id === outLogic.elementId);
          if (!out) continue;
          if (out.kind === 'coil') {
            const addr = out.device.address.trim().toUpperCase();
            if (out.coilType === 'RESET' && timerCounterAliases.has(addr)) {
              const arr = resetCondByTarget.get(addr) ?? [];
              arr.push(condExpr);
              resetCondByTarget.set(addr, arr);
              continue;
            }
            const target = formatStLiteralOrAddr(addr, isMitsubishi);
            if (out.coilType === 'NORMAL') {
              nonTimerOutputs.push(`${target} := ${condExpr};`);
            } else if (out.coilType === 'NEGATED') {
              nonTimerOutputs.push(`${target} := NOT (${condExpr});`);
            } else if (out.coilType === 'SET') {
              nonTimerOutputs.push(`IF ${condExpr} THEN ${target} := TRUE; END_IF;`);
            } else if (out.coilType === 'RESET') {
              nonTimerOutputs.push(`IF ${condExpr} THEN ${target} := FALSE; END_IF;`);
            }
            continue;
          }

          const inst = out as UniversalInstructionElement;
          const up = inst.opcode.trim().toUpperCase();
          const addr = inst.device.address.trim().toUpperCase();

          if (inst.category === 'TIMER' || up === 'TON' || up === 'RTO' || up === 'ST') {
            const ptRaw = inst.operands[0]?.reference.address ?? 'K10';
            const ptLit = /^K\d+$/i.test(ptRaw.trim())
              ? `T#${Number.parseInt(ptRaw.trim().slice(1), 10) * 100}MS`
              : formatStLiteralOrAddr(ptRaw, isMitsubishi);
            fbCalls.push({
              kind: 'TON',
              instanceName: `TON_${toSafeStId(addr)}`,
              doneTarget: addr,
              inExpr: condExpr,
              presetLiteral: ptLit,
            });
            continue;
          }

          if (inst.category === 'COUNTER' || up === 'CTU' || up === 'CTD') {
            const pvRaw = inst.operands[0]?.reference.address ?? 'K10';
            const pvLit = formatStLiteralOrAddr(pvRaw, isMitsubishi);
            fbCalls.push({
              kind: 'CTU',
              instanceName: `CTU_${toSafeStId(addr)}`,
              doneTarget: addr,
              inExpr: condExpr,
              presetLiteral: pvLit,
            });
            continue;
          }

          if (up === 'MOV' || up === 'DMOV') {
            const src = formatStLiteralOrAddr(inst.operands[0]?.reference.address ?? '0', isMitsubishi);
            const dst = formatStLiteralOrAddr(inst.operands[1]?.reference.address ?? addr, isMitsubishi);
            nonTimerOutputs.push(
              `IF ${condExpr} THEN ${dst} := ${src}; ${up === 'DMOV' ? '(* 32-bit DMOV *)' : ''} END_IF;`
            );
          } else if (up === 'ADD' || up === 'SUB' || up === 'MUL' || up === 'DIV') {
            const opSym = up === 'ADD' ? '+' : up === 'SUB' ? '-' : up === 'MUL' ? '*' : '/';
            const s1 = formatStLiteralOrAddr(inst.operands[0]?.reference.address ?? '0', isMitsubishi);
            const s2 = formatStLiteralOrAddr(inst.operands[1]?.reference.address ?? '1', isMitsubishi);
            const dst = formatStLiteralOrAddr(inst.operands[2]?.reference.address ?? addr, isMitsubishi);
            if (up === 'DIV') {
              nonTimerOutputs.push(
                `IF (${condExpr}) AND (${s2} <> 0) THEN ${dst} := ${s1} / ${s2}; (* FX5U DIV remainder stored in next register *) END_IF;`
              );
            } else {
              nonTimerOutputs.push(
                `IF ${condExpr} THEN ${dst} := ${s1} ${opSym} ${s2}; END_IF;`
              );
            }
          } else if (up === 'INC' || up === 'DEC') {
            const dst = formatStLiteralOrAddr(inst.operands[0]?.reference.address ?? addr, isMitsubishi);
            nonTimerOutputs.push(`IF ${condExpr} THEN ${dst} := ${dst} ${up === 'INC' ? '+' : '-'} 1; END_IF;`);
          } else if (up === 'SFTL' || up === 'SFTR') {
            const ops = inst.operands.map((o) => formatStLiteralOrAddr(o.reference.address, isMitsubishi)).join(', ');
            nonTimerOutputs.push(`IF ${condExpr} THEN (* ${up}(${ops}) bit-array shift requires native FX5U SFTL/SFTR instruction *) END_IF;`);
          } else {
            warnings.push(`Rung ${rung.rungNumber}: Opcode "${inst.opcode}" exported as review comment in ST.`);
            nonTimerOutputs.push(`(* UNSUPPORTED ST MAPPING: ${sanitizeStComment(inst.opcode)} *)`);
          }
        }

        if (nonTimerOutputs.length > 0) {
          bodyStatements.push(...nonTimerOutputs);
        } else {
          bodyStatements.push(`(* Unconditional Timer/Counter rung wired in FB execution block below *)`);
        }
      }
      bodyStatements.push('');
    }
  }

  const lines: string[] = [
    `(* ========================================================================= *)`,
    `(* PLC GENIUS — ${isMitsubishi ? 'Mitsubishi MELSEC iQ-F Structured Text (ST)' : 'IEC 61131-3 Structured Text (ST)'} *)`,
    `(* Project : ${sanitizeStComment(project.name)} | Target CPU: ${sanitizeStComment(cpuModel)} *)`,
    `(* HONESTY : EXPERIMENTAL reference ST — NOT verified in official vendor IDE. *)`,
    `(* ========================================================================= *)`,
    '',
    'VAR',
  ];

  for (const edge of edgeDecls) {
    lines.push(`  ${edge.instanceName} : ${edge.fbType};`);
  }
  for (const fb of fbCalls) {
    lines.push(`  ${fb.instanceName} : ${fb.kind};`);
  }
  lines.push('END_VAR');
  lines.push('');

  if (edgeDecls.length > 0) {
    lines.push('(* Unconditional edge detection sampling — once per scan *)');
    for (const edge of edgeDecls) {
      lines.push(`${edge.instanceName}(CLK := ${edge.clkExpr});`);
    }
    lines.push('');
  }

  lines.push(...bodyStatements);

  if (fbCalls.length > 0) {
    lines.push('(* Unconditional Timer/Counter Function Block calls *)');
    for (const fb of fbCalls) {
      const rstCond = resetCondByTarget.get(fb.doneTarget)?.join(' OR ') ?? 'FALSE';
      if (fb.kind === 'TON') {
        lines.push(`${fb.instanceName}(IN := (${fb.inExpr}) AND NOT (${rstCond}), PT := ${fb.presetLiteral});`);
      } else {
        lines.push(`${fb.instanceName}(CU := ${fb.inExpr}, RESET := ${rstCond}, PV := ${fb.presetLiteral});`);
      }
    }
  }

  return { text: lines.join('\n'), warnings };
}
