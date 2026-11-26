import type {
  LogicalExpression,
  PLCProject,
  UniversalInstructionElement,
} from '../../../packages/shared-types/src/index.ts';
import { convertRungToLogicalExpressions } from '../../../packages/ladder-core/src/index.ts';

function isDirectS7Address(raw: string): boolean {
  const clean = raw.trim().toUpperCase();
  return /^(%[IQM][XWD]?\d+(?:\.\d+)?|DB\d+\.DB[XWD]\d+(?:\.\d+)?|T#\d+(?:MS|S|M|H)|-?\d+(?:\.\d+)?|TRUE|FALSE)$/i.test(
    clean
  );
}

function formatS7Identifier(address: string, symbol?: string): string {
  const addr = address.trim();
  if (!addr) return '"UNASSIGNED"';
  if (isDirectS7Address(addr)) return addr.toUpperCase();
  const safeName = (symbol || addr).trim().replace(/[^A-Za-z0-9_]/g, '_');
  return `"${safeName || 'VAR_0'}"`;
}

function formatS7InstanceName(prefix: string, address: string): string {
  const safe = address.trim().replace(/[^A-Za-z0-9_]/g, '_');
  return `#${prefix}_${safe || 'INST'}`;
}

function sanitizeEdgeVarName(raw: string, suffix: string): string {
  const clean = raw.trim().replace(/[^A-Za-z0-9_]/g, '_');
  return `${clean || 'Edge'}_${suffix}`;
}

function collectS7EdgeCall(
  expr: LogicalExpression,
  edgeDecls: Map<string, { varName: string; fbType: 'R_TRIG' | 'F_TRIG'; clkExpr: string }>
): void {
  if (expr.type === 'EDGE') {
    const varName = sanitizeEdgeVarName(expr.device.symbol || expr.device.address, expr.edge === 'RISING' ? 'RTrig' : 'FTrig');
    if (!edgeDecls.has(varName)) {
      edgeDecls.set(varName, {
        varName,
        fbType: expr.edge === 'RISING' ? 'R_TRIG' : 'F_TRIG',
        clkExpr: formatS7Identifier(expr.device.address, expr.device.symbol),
      });
    }
    return;
  }
  if (expr.type === 'NOT') collectS7EdgeCall(expr.operand, edgeDecls);
  if (expr.type === 'AND' || expr.type === 'OR') {
    expr.operands.forEach((op) => collectS7EdgeCall(op, edgeDecls));
  }
}

function renderSclCondition(
  expr: LogicalExpression,
  edgeDecls: Map<string, { varName: string; fbType: 'R_TRIG' | 'F_TRIG'; clkExpr: string }>
): string {
  switch (expr.type) {
    case 'LITERAL':
      return expr.value ? 'TRUE' : 'FALSE';
    case 'CONTACT':
      return formatS7Identifier(expr.device.address, expr.device.symbol);
    case 'EDGE': {
      const varName = sanitizeEdgeVarName(expr.device.symbol || expr.device.address, expr.edge === 'RISING' ? 'RTrig' : 'FTrig');
      return `#${varName}.Q`;
    }
    case 'INSTRUCTION_CONDITION': {
      const a = expr.operands[0]
        ? formatS7Identifier(expr.operands[0].reference.address, expr.operands[0].reference.symbol)
        : '0';
      const b = expr.operands[1]
        ? formatS7Identifier(expr.operands[1].reference.address, expr.operands[1].reference.symbol)
        : '0';
      const up = expr.opcode.toUpperCase();
      const op =
        up === 'CMP_NE' ? '<>' : up === 'CMP_GT' ? '>' : up === 'CMP_GE' ? '>=' : up === 'CMP_LT' ? '<' : up === 'CMP_LE' ? '<=' : '=';
      return `(${a} ${op} ${b})`;
    }
    case 'NOT':
      return `NOT (${renderSclCondition(expr.operand, edgeDecls)})`;
    case 'AND':
      return `(${expr.operands.map((o) => renderSclCondition(o, edgeDecls)).join(' AND ')})`;
    case 'OR':
      return `(${expr.operands.map((o) => renderSclCondition(o, edgeDecls)).join(' OR ')})`;
  }
}

function resolveS7TimePreset(raw?: string): string {
  const clean = (raw || '').trim().toUpperCase();
  if (/^T#\d+(MS|S|M|H)$/.test(clean)) return clean;
  if (/^K(\d+)$/.test(clean)) {
    const ms = Number(clean.slice(1)) * 100;
    return `T#${ms}ms`;
  }
  if (/^\d+$/.test(clean)) {
    return `T#${clean}ms`;
  }
  return 'T#1000ms';
}

/**
 * Generates an External Source `.scl` Function Block structured for Siemens TIA Portal
 * (S7-1200 / S7-1500: External sources -> Generate blocks from source).
 * Never claims compilation or verification inside official TIA Portal software.
 */
export function compileSiemensPreview(
  project: PLCProject,
  options?: { cpuModel?: string }
): { format: string; text: string; warnings: string[] } {
  const cpuModel = options?.cpuModel || project.plcModel || 'CPU 1214C DC/DC/RLY';
  const warnings: string[] = [
    'TIA Portal External SCL Source (.scl) — NOT compiled or verified in official Siemens TIA Portal software.',
  ];

  const varDecls = new Map<string, string>();
  const edgeDecls = new Map<string, { varName: string; fbType: 'R_TRIG' | 'F_TRIG'; clkExpr: string }>();
  const bodyLines: string[] = [];

  for (const program of project.programs) {
    for (const network of program.networks) {
      bodyLines.push(`  // Network: ${network.name}`);
      for (const rung of network.rungs) {
        bodyLines.push(`  // Rung ${rung.rungNumber}: ${rung.label}`);
        if (!rung.enabled) {
          bodyLines.push(`  // [DISABLED]`);
          continue;
        }
        const logic = convertRungToLogicalExpressions(rung);
        if (!logic.ok) {
          bodyLines.push(`  // [DIAGNOSTIC] ${logic.message}`);
          warnings.push(`Rung ${rung.rungNumber}: ${logic.message}`);
          continue;
        }

        // Pre-declare and invoke edge detection instances for any rising/falling contacts
        const rungEdgeCalls = new Map<string, { varName: string; fbType: 'R_TRIG' | 'F_TRIG'; clkExpr: string }>();
        for (const out of logic.outputs) {
          collectS7EdgeCall(out.condition, rungEdgeCalls);
        }
        for (const [k, edge] of rungEdgeCalls.entries()) {
          edgeDecls.set(k, edge);
          varDecls.set(edge.varName, edge.fbType);
          bodyLines.push(`  #${edge.varName}(CLK := ${edge.clkExpr});`);
        }

        for (const out of logic.outputs) {
          const cond = renderSclCondition(out.condition, edgeDecls);
          const targetExpr = formatS7Identifier(out.targetDevice.address, out.targetDevice.symbol);

          if (out.kind === 'coil') {
            if (out.coilType === 'SET') {
              bodyLines.push(`  IF ${cond} THEN ${targetExpr} := TRUE; END_IF;`);
            } else if (out.coilType === 'RESET') {
              bodyLines.push(`  IF ${cond} THEN ${targetExpr} := FALSE; END_IF;`);
            } else if (out.coilType === 'NEGATED') {
              bodyLines.push(`  ${targetExpr} := NOT (${cond});`);
            } else {
              bodyLines.push(`  ${targetExpr} := ${cond};`);
            }
            continue;
          }

          const instEl = rung.elements.find((e) => e.id === out.elementId) as UniversalInstructionElement | undefined;
          const opUpper = (out.opcode ?? 'INST').toUpperCase();
          if (opUpper === 'TON' || opUpper === 'TOF' || opUpper === 'RTO') {
            const fbType = opUpper === 'TOF' ? 'TOF_TIME' : opUpper === 'RTO' ? 'TONR_TIME' : 'TON_TIME';
            const instName = formatS7InstanceName('IEC_TMR', out.targetDevice.address).slice(1);
            const pt = resolveS7TimePreset(instEl?.operands[0]?.reference.address);
            varDecls.set(instName, fbType);
            bodyLines.push(`  #${instName}(IN := ${cond}, PT := ${pt});`);
          } else if (opUpper === 'CTU' || opUpper === 'CTD') {
            const fbType = opUpper === 'CTD' ? 'CTD_INT' : 'CTU_INT';
            const instName = formatS7InstanceName('IEC_CNT', out.targetDevice.address).slice(1);
            const pv = instEl?.operands[0]?.reference.address?.replace(/^K/i, '') || '10';
            varDecls.set(instName, fbType);
            const pin = opUpper === 'CTD' ? 'CD' : 'CU';
            bodyLines.push(`  #${instName}(${pin} := ${cond}, PV := ${pv});`);
          } else if (opUpper === 'MOV') {
            const srcOp = instEl?.operands[0]?.reference;
            const dstOp = instEl?.operands[1]?.reference ?? out.targetDevice;
            const src = srcOp ? formatS7Identifier(srcOp.address.replace(/^K/i, ''), srcOp.symbol) : '0';
            const dst = formatS7Identifier(dstOp.address, dstOp.symbol);
            bodyLines.push(`  IF ${cond} THEN ${dst} := ${src}; END_IF;`);
          } else if (opUpper === 'ADD' || opUpper === 'SUB' || opUpper === 'MUL' || opUpper === 'DIV') {
            const aOp = instEl?.operands[0]?.reference;
            const bOp = instEl?.operands[1]?.reference;
            const dstOp = instEl?.operands[2]?.reference ?? out.targetDevice;
            const a = aOp ? formatS7Identifier(aOp.address.replace(/^K/i, ''), aOp.symbol) : '0';
            const b = bOp ? formatS7Identifier(bOp.address.replace(/^K/i, ''), bOp.symbol) : '1';
            const dst = formatS7Identifier(dstOp.address, dstOp.symbol);
            const symOp = opUpper === 'ADD' ? '+' : opUpper === 'SUB' ? '-' : opUpper === 'MUL' ? '*' : '/';
            bodyLines.push(`  IF ${cond} THEN ${dst} := ${a} ${symOp} ${b}; END_IF;`);
          } else {
            warnings.push(`Rung ${rung.rungNumber}: instruction "${opUpper}" requires manual adaptation in TIA Portal.`);
            bodyLines.push(`  // Review instruction ${opUpper}(${out.targetDevice.address}) triggered by (${cond})`);
          }
        }
      }
    }
  }

  const fbName = (project.name || 'PLC_Genius_Logic').replace(/[^A-Za-z0-9_]/g, '_') || 'PLC_Genius_Logic';
  const varLines = Array.from(varDecls.entries()).map(([name, dt]) => `    ${name} : ${dt};`);
  if (varLines.length === 0) {
    varLines.push(`    Cycle_OK : Bool;`);
  }

  const header: string[] = [
    `// PLC GENIUS — Siemens ${cpuModel} TIA Portal External SCL Source`,
    `// HONESTY NOTICE: Reference External Source only — NOT compiled or verified in official TIA Portal.`,
    `FUNCTION_BLOCK "${fbName}"`,
    `{ S7_Optimized_Access := 'TRUE' }`,
    `VERSION : 0.1`,
    `  VAR`,
    ...varLines,
    `  END_VAR`,
    `BEGIN`,
    ...bodyLines,
    `END_FUNCTION_BLOCK`,
  ];

  return { format: 'Siemens TIA Portal External SCL Source (.scl)', text: header.join('\n'), warnings };
}
