import type {
  LadderNetwork,
  LadderRung,
  LogicalExpression,
  OutputActivationLogic,
  PLCProject,
  UniversalInstructionElement,
} from '../../../../packages/shared-types/src/index.ts';
import { convertRungToLogicalExpressions } from '../../../../packages/ladder-core/src/index.ts';
import type {
  FX5UCpuModel,
  MitsubishiILStep,
  MitsubishiProgramIR,
  MitsubishiRungIR,
} from '../../shared/types.ts';
import { getSpecialRelayDefinition } from '../devices/index.ts';
import { findFX5UInstruction } from '../instructions/index.ts';

function normalizeCompareOp(opcode: string): string {
  const up = opcode.trim().toUpperCase();
  if (up === 'CMP_EQ' || up === 'EQ' || up === '=') return '=';
  if (up === 'CMP_NE' || up === 'NE' || up === '<>' || up === '!=') return '<>';
  if (up === 'CMP_GT' || up === 'GT' || up === '>') return '>';
  if (up === 'CMP_LT' || up === 'LT' || up === '<') return '<';
  if (up === 'CMP_GE' || up === 'GE' || up === '>=') return '>=';
  if (up === 'CMP_LE' || up === 'LE' || up === '<=') return '<=';
  for (const prefix of ['LD', 'AND', 'OR']) {
    if (up.startsWith(prefix)) {
      const rest = up.slice(prefix.length);
      if (['=', '<>', '>', '<', '>=', '<='].includes(rest)) return rest;
    }
  }
  return up;
}

function estimateStepSize(mnemonic: string, operands: string[]): number {
  const up = mnemonic.toUpperCase();
  if (['LD', 'LDI', 'AND', 'ANI', 'OR', 'ORI', 'OUT', 'SET', 'RST', 'INV', 'ORB', 'ANB', 'MPS', 'MRD', 'MPP', 'END'].includes(up)) {
    return up === 'OUT' && operands.length === 2 ? 3 : 1;
  }
  if (['LDP', 'LDF', 'ANDP', 'ANDF', 'ORP', 'ORF'].includes(up)) return 2;
  if (up.startsWith('LD') || up.startsWith('AND') || up.startsWith('OR')) return 5;
  if (['MOV', 'INC', 'DEC', 'XCH'].includes(up)) return 5;
  if (['DMOV', 'FMOV', 'BMOV', 'ADD', 'SUB', 'MUL', 'DIV', 'SFTL', 'SFTR'].includes(up)) return 7;
  return 3;
}

function describeContact(mnemonic: string, address: string, symbol?: string): string {
  const special = getSpecialRelayDefinition(address);
  const symNote = symbol ? ` (${symbol})` : '';
  if (special) {
    return `${mnemonic} ${address}${symNote} — ${special.name}`;
  }
  const spec = findFX5UInstruction(mnemonic);
  return `${spec?.description ?? mnemonic} [${address}${symNote}]`;
}

function isSimpleLeaf(expr: LogicalExpression): boolean {
  return (
    expr.type === 'CONTACT' ||
    (expr.type === 'NOT' && expr.operand.type === 'CONTACT') ||
    expr.type === 'EDGE' ||
    expr.type === 'INSTRUCTION_CONDITION' ||
    expr.type === 'LITERAL'
  );
}

interface EmitContext {
  rung: LadderRung;
  steps: MitsubishiILStep[];
  warnings: string[];
  currentStep: number;
}

function pushStep(
  ctx: EmitContext,
  instruction: string,
  operands: string[],
  description: string,
  sourceElementId?: string,
  comment?: string,
  unsupported?: boolean
): void {
  const stepSize = estimateStepSize(instruction, operands);
  ctx.steps.push({
    stepNumber: ctx.currentStep,
    stepSize,
    instruction,
    operands,
    operandText: operands.join(' '),
    description,
    sourceRungId: ctx.rung.id,
    sourceRungNumber: ctx.rung.rungNumber,
    sourceElementId,
    comment,
    unsupported,
  });
  ctx.currentStep += stepSize;
}

function emitLeaf(
  ctx: EmitContext,
  expr: LogicalExpression,
  combiner: 'LD' | 'AND' | 'OR'
): void {
  if (expr.type === 'LITERAL') {
    const addr = expr.value ? 'SM400' : 'SM401';
    pushStep(
      ctx,
      combiner,
      [addr],
      expr.value
        ? `${combiner} SM400 — Always ON rail connection`
        : `${combiner} SM401 — Always OFF rail connection`
    );
    return;
  }

  if (expr.type === 'NOT' && expr.operand.type === 'CONTACT') {
    const contact = expr.operand;
    const mnemonic = combiner === 'LD' ? 'LDI' : combiner === 'AND' ? 'ANI' : 'ORI';
    const addr = contact.device.address.trim().toUpperCase();
    const el = ctx.rung.elements.find((e) => e.id === contact.elementId);
    pushStep(
      ctx,
      mnemonic,
      [addr],
      describeContact(mnemonic, addr, el?.symbol ?? contact.device.symbol),
      contact.elementId,
      el?.comment
    );
    return;
  }

  if (expr.type === 'CONTACT') {
    const mnemonic =
      combiner === 'LD'
        ? expr.inverted
          ? 'LDI'
          : 'LD'
        : combiner === 'AND'
          ? expr.inverted
            ? 'ANI'
            : 'AND'
          : expr.inverted
            ? 'ORI'
            : 'OR';
    const addr = expr.device.address.trim().toUpperCase();
    const el = ctx.rung.elements.find((e) => e.id === expr.elementId);
    pushStep(
      ctx,
      mnemonic,
      [addr],
      describeContact(mnemonic, addr, el?.symbol ?? expr.device.symbol),
      expr.elementId,
      el?.comment
    );
    return;
  }

  if (expr.type === 'EDGE') {
    const isRising = expr.edge === 'RISING';
    const mnemonic =
      combiner === 'LD'
        ? isRising
          ? 'LDP'
          : 'LDF'
        : combiner === 'AND'
          ? isRising
            ? 'ANDP'
            : 'ANDF'
          : isRising
            ? 'ORP'
            : 'ORF';
    const addr = expr.device.address.trim().toUpperCase();
    const el = ctx.rung.elements.find((e) => e.id === expr.elementId);
    pushStep(
      ctx,
      mnemonic,
      [addr],
      describeContact(mnemonic, addr, el?.symbol ?? expr.device.symbol),
      expr.elementId,
      el?.comment
    );
    return;
  }

  if (expr.type === 'INSTRUCTION_CONDITION') {
    const cmpOp = normalizeCompareOp(expr.opcode);
    const fullMnemonic = `${combiner}${cmpOp}`;
    const operands = expr.operands.map((o) => o.reference.address.trim().toUpperCase());
    const el = ctx.rung.elements.find((e) => e.id === expr.elementId);
    const spec = findFX5UInstruction(fullMnemonic) ?? findFX5UInstruction(expr.opcode);
    pushStep(
      ctx,
      fullMnemonic,
      operands,
      spec
        ? `${spec.description} (${operands.join(' ')})`
        : `Comparison condition ${fullMnemonic} ${operands.join(' ')}`,
      expr.elementId,
      el?.comment,
      !spec
    );
    return;
  }
}

function emitExpression(ctx: EmitContext, expr: LogicalExpression): void {
  if (isSimpleLeaf(expr)) {
    emitLeaf(ctx, expr, 'LD');
    return;
  }

  if (expr.type === 'NOT') {
    emitExpression(ctx, expr.operand);
    pushStep(ctx, 'INV', [], 'Invert active rung logic result');
    return;
  }

  if (expr.type === 'AND') {
    if (expr.operands.length === 0) {
      pushStep(ctx, 'LD', ['SM400'], 'LD SM400 — Unconditional power rail');
      return;
    }
    emitExpression(ctx, expr.operands[0]);
    for (let i = 1; i < expr.operands.length; i++) {
      const op = expr.operands[i];
      if (isSimpleLeaf(op)) {
        emitLeaf(ctx, op, 'AND');
      } else {
        emitExpression(ctx, op);
        pushStep(ctx, 'ANB', [], 'Series-connect logic block (AND Block)');
      }
    }
    return;
  }

  if (expr.type === 'OR') {
    if (expr.operands.length === 0) {
      pushStep(ctx, 'LD', ['SM401'], 'LD SM401 — Empty OR block');
      return;
    }
    emitExpression(ctx, expr.operands[0]);
    for (let i = 1; i < expr.operands.length; i++) {
      const op = expr.operands[i];
      if (isSimpleLeaf(op)) {
        emitLeaf(ctx, op, 'OR');
      } else {
        emitExpression(ctx, op);
        pushStep(ctx, 'ORB', [], 'Parallel-connect logic block (OR Block)');
      }
    }
    return;
  }
}

function emitOutput(ctx: EmitContext, outLogic: OutputActivationLogic): void {
  const el = ctx.rung.outputInstructions.find((o) => o.id === outLogic.elementId);
  if (!el) return;

  if (el.kind === 'coil') {
    const addr = el.device.address.trim().toUpperCase();
    const sym = el.symbol ?? el.device.symbol;
    const symLabel = sym ? ` (${sym})` : '';
    if (el.coilType === 'SET') {
      pushStep(ctx, 'SET', [addr], `Latch bit device ${addr}${symLabel} ON`, el.id, el.comment);
    } else if (el.coilType === 'RESET') {
      pushStep(ctx, 'RST', [addr], `Reset device ${addr}${symLabel}`, el.id, el.comment);
    } else if (el.coilType === 'NEGATED') {
      pushStep(ctx, 'INV', [], `Invert logic before driving ${addr}${symLabel}`, el.id);
      pushStep(ctx, 'OUT', [addr], `Drive negated coil ${addr}${symLabel}`, el.id, el.comment);
    } else {
      pushStep(ctx, 'OUT', [addr], `Drive output coil ${addr}${symLabel}`, el.id, el.comment);
    }
    return;
  }

  const inst = el as UniversalInstructionElement;
  const spec = findFX5UInstruction(inst.opcode);
  const upOpcode = inst.opcode.trim().toUpperCase();

  if (spec?.group === 'TIMER' || inst.category === 'TIMER') {
    const timerAddr = inst.device.address.trim().toUpperCase();
    const pt = inst.operands.find((o) => o.name === 'PT') ?? inst.operands[0];
    const presetAddr = pt ? pt.reference.address.trim().toUpperCase() : 'K0';
    pushStep(
      ctx,
      'OUT',
      [timerAddr, presetAddr],
      `Timer ${timerAddr} preset ${presetAddr}${inst.symbol ? ` (${inst.symbol})` : ''}`,
      inst.id,
      inst.comment
    );
    return;
  }

  if (spec?.group === 'COUNTER' || inst.category === 'COUNTER') {
    const counterAddr = inst.device.address.trim().toUpperCase();
    const pv = inst.operands.find((o) => o.name === 'PV') ?? inst.operands[0];
    const presetAddr = pv ? pv.reference.address.trim().toUpperCase() : 'K1';
    pushStep(
      ctx,
      'OUT',
      [counterAddr, presetAddr],
      `16-bit Counter ${counterAddr} preset ${presetAddr}${inst.symbol ? ` (${inst.symbol})` : ''}`,
      inst.id,
      inst.comment
    );
    return;
  }

  let opList: string[] = [];
  if (inst.operands.length > 0) {
    opList = inst.operands.map((o) => o.reference.address.trim().toUpperCase());
    if (
      spec &&
      opList.length < spec.operandCount &&
      inst.device?.address?.trim()
    ) {
      opList.push(inst.device.address.trim().toUpperCase());
    }
  } else {
    opList = [inst.device.address.trim().toUpperCase()];
  }

  if (!spec) {
    ctx.warnings.push(
      `Rung ${ctx.rung.rungNumber}: Unsupported FX5U instruction "${inst.opcode}" emitted as raw placeholder.`
    );
    pushStep(
      ctx,
      `[UNSUPPORTED:${upOpcode}]`,
      opList,
      `Unsupported universal instruction "${inst.opcode}" — manual GX Works3 conversion required`,
      inst.id,
      inst.comment,
      true
    );
    return;
  }

  pushStep(
    ctx,
    spec.mnemonic,
    opList,
    `${spec.description}`,
    inst.id,
    inst.comment
  );
}

/**
 * Compiles a structured universal PLCProject (or specific LadderNetwork) into a deterministic
 * Mitsubishi FX5U Intermediate Representation and Instruction List (IL).
 *
 * Always derived directly from the structured PLCProject document — never a separate logic model.
 */
export function compileProjectToMitsubishiIR(
  project: PLCProject,
  targetNetwork?: LadderNetwork,
  cpuModel: FX5UCpuModel = 'FX5U-32MR/ES'
): MitsubishiProgramIR {
  const firstProgram = project.programs?.[0];
  const targets: Array<{ programId: string; programName: string; network: LadderNetwork }> = [];

  if (targetNetwork) {
    targets.push({
      programId: firstProgram?.id ?? 'prog_main',
      programName: firstProgram?.name ?? 'MAIN',
      network: targetNetwork,
    });
  } else if (Array.isArray(project.programs)) {
    const sortedPrograms = [...project.programs].sort(
      (a, b) => (a.executionOrder ?? 0) - (b.executionOrder ?? 0)
    );
    for (const prog of sortedPrograms) {
      const sortedNets = [...(prog.networks ?? [])].sort(
        (a, b) => (a.executionOrder ?? 0) - (b.executionOrder ?? 0)
      );
      for (const net of sortedNets) {
        targets.push({ programId: prog.id, programName: prog.name, network: net });
      }
    }
  }

  const rungIRs: MitsubishiRungIR[] = [];
  const allSteps: MitsubishiILStep[] = [];
  const warnings: string[] = [];
  const networkMeta: Array<{
    programId: string;
    programName: string;
    networkId: string;
    networkName: string;
    rungCount: number;
  }> = [];
  let stepCounter = 0;

  for (const entry of targets) {
    const { network, programId, programName } = entry;
    const netRungs = Array.isArray(network.rungs) ? network.rungs : [];
    networkMeta.push({
      programId,
      programName,
      networkId: network.id,
      networkName: network.name,
      rungCount: netRungs.length,
    });

    for (const rung of netRungs) {
      const startStep = stepCounter;
      const rungSteps: MitsubishiILStep[] = [];
      const rungWarnings: string[] = [];

      if (!rung.enabled) {
        rungWarnings.push(`Rung ${rung.rungNumber} (${rung.label}) is disabled and skipped from active IL.`);
        rungIRs.push({
          rungId: rung.id,
          rungNumber: rung.rungNumber,
          label: rung.label,
          comment: rung.comment,
          enabled: false,
          programName,
          networkId: network.id,
          networkName: network.name,
          startStep,
          steps: [],
          warnings: rungWarnings,
        });
        continue;
      }

      const logicRes = convertRungToLogicalExpressions(rung);
      if (!logicRes.ok) {
        const msg = `Rung ${rung.rungNumber}: Cannot compile due to connectivity error (${logicRes.errorCode}): ${logicRes.message}`;
        rungWarnings.push(msg);
        warnings.push(msg);
        rungIRs.push({
          rungId: rung.id,
          rungNumber: rung.rungNumber,
          label: rung.label,
          comment: rung.comment,
          enabled: true,
          programName,
          networkId: network.id,
          networkName: network.name,
          startStep,
          steps: [],
          warnings: rungWarnings,
        });
        continue;
      }

      const ctx: EmitContext = {
        rung,
        steps: rungSteps,
        warnings: rungWarnings,
        currentStep: stepCounter,
      };

      emitExpression(ctx, logicRes.driveCondition);

      const outputs = logicRes.outputs;
      if (outputs.length === 1) {
        emitOutput(ctx, outputs[0]);
      } else if (outputs.length > 1) {
        // Mitsubishi FX5U multi-output branch stack: MPS ... MRD ... MPP
        outputs.forEach((outLogic, idx) => {
          if (idx === 0) {
            pushStep(ctx, 'MPS', [], 'Push rung power-flow result onto branch stack');
          } else if (idx < outputs.length - 1) {
            pushStep(ctx, 'MRD', [], 'Read top of branch stack for parallel output');
          } else {
            pushStep(ctx, 'MPP', [], 'Pop top of branch stack for final parallel output');
          }
          emitOutput(ctx, outLogic);
        });
      }

      stepCounter = ctx.currentStep;
      warnings.push(...rungWarnings);
      allSteps.push(...rungSteps);
      rungIRs.push({
        rungId: rung.id,
        rungNumber: rung.rungNumber,
        label: rung.label,
        comment: rung.comment,
        enabled: true,
        programName,
        networkId: network.id,
        networkName: network.name,
        startStep,
        steps: rungSteps,
        warnings: rungWarnings,
      });
    }
  }

  // Standard Mitsubishi FX5U program terminator: END
  const endStep: MitsubishiILStep = {
    stepNumber: stepCounter,
    stepSize: 1,
    instruction: 'END',
    operands: [],
    operandText: '',
    description: 'End of main scan cycle — returns control to FX5U I/O refresh',
    sourceRungId: 'end',
    sourceRungNumber: rungIRs.length + 1,
  };
  allSteps.push(endStep);
  stepCounter += 1;

  const firstNet = targets[0]?.network;
  return {
    manufacturer: 'mitsubishi',
    cpuModel,
    projectId: project.id,
    projectName: project.name,
    programName: firstProgram?.name ?? 'MAIN',
    networkName: firstNet?.name ?? 'Main_Network',
    networkCount: Math.max(1, networkMeta.length),
    networks: networkMeta,
    generatedAt: new Date().toISOString(),
    totalSteps: stepCounter,
    rungs: rungIRs,
    steps: allSteps,
    warnings,
  };
}

/**
 * Formats a MitsubishiProgramIR into an engineering-grade textual Instruction List (IL).
 */
export function formatMitsubishiInstructionList(ir: MitsubishiProgramIR): string {
  const lines: string[] = [
    `; =========================================================================`,
    `; PLC GENIUS — Mitsubishi MELSEC iQ-F FX5U Instruction List (Reference IL)`,
    `; Project : ${ir.projectName}`,
    `; CPU     : ${ir.cpuModel}  |  Program: ${ir.programName} / ${ir.networkName}${(ir.networkCount ?? 1) > 1 ? ` (+${(ir.networkCount ?? 1) - 1} more networks)` : ''}`,
    `; Notice  : Generated from structured Universal PLC Ladder Model.`,
    `;           NOT a native .gx3 file and NOT verified in official GX Works3.`,
    `; =========================================================================`,
    ``,
    `STEP  | MNEMONIC     | OPERANDS             | RUNG | DESCRIPTION`,
    `------+--------------+----------------------+------+--------------------------------------------`,
  ];

  const multiNetwork = (ir.networks?.length ?? 0) > 1;
  if (multiNetwork && ir.rungs.length > 0) {
    const emittedNetworks = new Set<string>();
    for (const r of ir.rungs) {
      const key = `${r.programName ?? ir.programName}:${r.networkId ?? r.networkName ?? ''}`;
      if (!emittedNetworks.has(key)) {
        emittedNetworks.add(key);
        lines.push(`; --- Program: ${r.programName ?? ir.programName} | Network: ${r.networkName ?? ir.networkName} ---`);
      }
      for (const step of r.steps) {
        const stepCol = String(step.stepNumber).padStart(5, ' ');
        const mnemCol = step.instruction.padEnd(12, ' ');
        const opCol = step.operandText.padEnd(20, ' ');
        const rungCol = `R${String(step.sourceRungNumber).padEnd(3, ' ')}`;
        lines.push(`${stepCol} | ${mnemCol} | ${opCol} | ${rungCol} | ${step.description}`);
      }
    }
    const endStep = ir.steps[ir.steps.length - 1];
    if (endStep && endStep.sourceRungId === 'end') {
      lines.push(
        `${String(endStep.stepNumber).padStart(5, ' ')} | ${endStep.instruction.padEnd(12, ' ')} | ${endStep.operandText.padEnd(20, ' ')} | END  | ${endStep.description}`
      );
    }
    return lines.join('\n');
  }

  for (const step of ir.steps) {
    const stepCol = String(step.stepNumber).padStart(5, ' ');
    const mnemCol = step.instruction.padEnd(12, ' ');
    const opCol = step.operandText.padEnd(20, ' ');
    const rungCol = step.sourceRungId === 'end' ? 'END ' : `R${String(step.sourceRungNumber).padEnd(3, ' ')}`;
    lines.push(`${stepCol} | ${mnemCol} | ${opCol} | ${rungCol} | ${step.description}`);
  }

  return lines.join('\n');
}
