import type {
  LadderRung,
  LogicalExpression,
  OutputActivationLogic,
  RungLogicConversionResult,
  UniversalLadderElement,
} from '../../shared-types/src/index.ts';
import { validateRungConnectivity } from './connectivity.ts';

function simplifyAnd(operands: LogicalExpression[]): LogicalExpression {
  const flat: LogicalExpression[] = [];
  for (const op of operands) {
    if (op.type === 'LITERAL') {
      if (!op.value) return { type: 'LITERAL', value: false };
      continue;
    }
    if (op.type === 'AND') flat.push(...op.operands);
    else flat.push(op);
  }
  if (flat.length === 0) return { type: 'LITERAL', value: true };
  if (flat.length === 1) return flat[0];
  return { type: 'AND', operands: flat };
}

function simplifyOr(operands: LogicalExpression[]): LogicalExpression {
  const flat: LogicalExpression[] = [];
  for (const op of operands) {
    if (op.type === 'LITERAL') {
      if (op.value) return { type: 'LITERAL', value: true };
      continue;
    }
    if (op.type === 'OR') flat.push(...op.operands);
    else flat.push(op);
  }
  if (flat.length === 0) return { type: 'LITERAL', value: false };
  if (flat.length === 1) return flat[0];
  return { type: 'OR', operands: flat };
}

function elementToCondition(el: UniversalLadderElement): LogicalExpression {
  if (el.kind === 'contact') {
    if (el.contactType === 'POSITIVE_EDGE') {
      return { type: 'EDGE', elementId: el.id, device: el.device, edge: 'RISING' };
    }
    if (el.contactType === 'NEGATIVE_EDGE') {
      return { type: 'EDGE', elementId: el.id, device: el.device, edge: 'FALLING' };
    }
    if (el.contactType === 'NC') {
      return {
        type: 'NOT',
        operand: { type: 'CONTACT', elementId: el.id, device: el.device, inverted: true },
      };
    }
    return { type: 'CONTACT', elementId: el.id, device: el.device, inverted: false };
  }

  if (el.kind === 'instruction') {
    return {
      type: 'INSTRUCTION_CONDITION',
      elementId: el.id,
      opcode: el.opcode,
      operands: el.operands,
    };
  }

  return { type: 'LITERAL', value: true };
}

/**
 * Safely converts an explicit rung electrical connectivity DAG into Logical Expressions.
 * - Series paths become AND.
 * - Parallel / nested branch merges become OR.
 * - NC contacts become NOT(CONTACT).
 * - Edge contacts become RISING / FALLING EDGE nodes.
 * Returns a structured error if the connectivity graph is invalid or cyclic rather than guessing.
 */
export function convertRungToLogicalExpressions(rung: LadderRung): RungLogicConversionResult {
  const connIssues = validateRungConnectivity(rung).filter((i) => i.severity === 'error');
  if (connIssues.length > 0) {
    return {
      ok: false,
      rungId: rung.id,
      errorCode: connIssues[0].errorCode,
      message: `Cannot safely derive logical expression for rung ${rung.rungNumber}: ${connIssues[0].message}`,
    };
  }

  if (rung.outputInstructions.length === 0) {
    return {
      ok: false,
      rungId: rung.id,
      errorCode: 'LOGIC_NO_OUTPUTS',
      message: `Rung ${rung.rungNumber} has no output coil or instruction to activate.`,
    };
  }

  const elementMap = new Map(rung.elements.map((e) => [e.id, e]));
  const nodeMap = new Map(rung.connectivity.nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, string[]>();

  for (const conn of rung.connectivity.connections) {
    const arr = incoming.get(conn.toNodeId) ?? [];
    arr.push(conn.fromNodeId);
    incoming.set(conn.toNodeId, arr);
  }

  const memo = new Map<string, LogicalExpression>();
  const visiting = new Set<string>();

  const exprAtNodeOutput = (nodeId: string, includeElementCondition: boolean): LogicalExpression => {
    const cacheKey = `${nodeId}:${includeElementCondition ? '1' : '0'}`;
    const cached = memo.get(cacheKey);
    if (cached) return cached;

    if (nodeId === rung.connectivity.leftRailNodeId) {
      return { type: 'LITERAL', value: true };
    }
    if (visiting.has(nodeId)) {
      throw new Error(`Cycle encountered while converting node "${nodeId}".`);
    }
    visiting.add(nodeId);

    const preds = incoming.get(nodeId) ?? [];
    const upstreamExprs = preds.map((p) => exprAtNodeOutput(p, true));
    const combinedIn =
      upstreamExprs.length === 0
        ? ({ type: 'LITERAL', value: false } as LogicalExpression)
        : simplifyOr(upstreamExprs);

    const node = nodeMap.get(nodeId);
    let result = combinedIn;
    if (includeElementCondition && node?.nodeKind === 'ELEMENT' && node.elementId) {
      const el = elementMap.get(node.elementId);
      if (el && el.kind !== 'coil') {
        result = simplifyAnd([combinedIn, elementToCondition(el)]);
      }
    }

    visiting.delete(nodeId);
    memo.set(cacheKey, result);
    return result;
  };

  try {
    const outputs: OutputActivationLogic[] = rung.outputInstructions.map((outEl) => {
      const outNodeId = `node_${outEl.id}`;
      const cond = exprAtNodeOutput(outNodeId, false);
      return {
        elementId: outEl.id,
        kind: outEl.kind,
        targetDevice: outEl.device,
        coilType: outEl.kind === 'coil' ? outEl.coilType : undefined,
        opcode: outEl.kind === 'instruction' ? outEl.opcode : undefined,
        condition: cond,
      };
    });

    return {
      ok: true,
      rungId: rung.id,
      rungNumber: rung.rungNumber,
      driveCondition: outputs[0].condition,
      outputs,
    };
  } catch (err) {
    return {
      ok: false,
      rungId: rung.id,
      errorCode: 'LOGIC_CONVERSION_FAILED',
      message: (err as Error).message,
    };
  }
}

export function formatLogicalExpression(expr: LogicalExpression): string {
  switch (expr.type) {
    case 'LITERAL':
      return expr.value ? 'TRUE' : 'FALSE';
    case 'CONTACT':
      return expr.device.symbol || expr.device.address;
    case 'EDGE':
      return `${expr.edge === 'RISING' ? 'R_TRIG' : 'F_TRIG'}(${expr.device.symbol || expr.device.address})`;
    case 'INSTRUCTION_CONDITION':
      return `${expr.opcode}(${expr.operands.map((o) => o.reference.symbol || o.reference.address).join(', ')})`;
    case 'NOT':
      return `NOT(${formatLogicalExpression(expr.operand)})`;
    case 'AND':
      return `(${expr.operands.map(formatLogicalExpression).join(' AND ')})`;
    case 'OR':
      return `(${expr.operands.map(formatLogicalExpression).join(' OR ')})`;
  }
}

export interface LogicEvaluationContext {
  currentBits: Record<string, boolean>;
  previousBits?: Record<string, boolean>;
  instructionEvaluator?: (opcode: string, elementId: string) => boolean;
}

/**
 * Pure logical evaluation completely independent of visual rendering geometry.
 */
export function evaluateLogicalExpression(
  expr: LogicalExpression,
  ctx: LogicEvaluationContext
): boolean {
  const readKey = (device: { symbol?: string; address: string }, map?: Record<string, boolean>): boolean => {
    if (!map) return false;
    if (device.address in map) return Boolean(map[device.address]);
    if (device.symbol && device.symbol in map) return Boolean(map[device.symbol]);
    return false;
  };

  switch (expr.type) {
    case 'LITERAL':
      return expr.value;
    case 'CONTACT':
      return readKey(expr.device, ctx.currentBits);
    case 'EDGE': {
      const curr = readKey(expr.device, ctx.currentBits);
      const prev = readKey(expr.device, ctx.previousBits);
      return expr.edge === 'RISING' ? curr && !prev : !curr && prev;
    }
    case 'INSTRUCTION_CONDITION':
      return ctx.instructionEvaluator ? ctx.instructionEvaluator(expr.opcode, expr.elementId) : false;
    case 'NOT':
      return !evaluateLogicalExpression(expr.operand, ctx);
    case 'AND':
      return expr.operands.every((op) => evaluateLogicalExpression(op, ctx));
    case 'OR':
      return expr.operands.some((op) => evaluateLogicalExpression(op, ctx));
  }
}
