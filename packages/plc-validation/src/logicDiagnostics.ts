import type {
  LadderRung,
  PLCProject,
  UniversalCoilElement,
  UniversalContactElement,
  UniversalInstructionElement,
  UniversalLadderElement,
} from '../../shared-types/src/index.ts';
import type { ValidationCategory, ValidationDiagnostic, ValidationSeverity } from './types.ts';

const SUPPORTED_SIMULATOR_OPCODES = new Set([
  'TON',
  'RTO',
  'ST',
  'TOF',
  'CTU',
  'CTD',
  'RST',
  'CMP_EQ',
  'CMP_NE',
  'CMP_GT',
  'CMP_GE',
  'CMP_LT',
  'CMP_LE',
  'EQ',
  'NE',
  'GT',
  'GE',
  'LT',
  'LE',
  'LD=',
  'LD<>',
  'LD>',
  'LD>=',
  'LD<',
  'LD<=',
  'AND=',
  'AND<>',
  'AND>',
  'AND>=',
  'AND<',
  'AND<=',
  'OR=',
  'OR<>',
  'OR>',
  'OR>=',
  'OR<',
  'OR<=',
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
  'BIT_AND',
  'WAND',
  'BIT_OR',
  'WOR',
  'BIT_XOR',
  'WXOR',
  'SHL',
  'SFTL',
  'SHR',
  'SFTR',
  'END',
]);

function normalizeAddr(raw: string | undefined): string {
  return (raw ?? '').trim().toUpperCase();
}

function parseConstantNumeric(address: string): number | null {
  const norm = normalizeAddr(address);
  if (/^K-?\d+$/.test(norm)) {
    return Number.parseInt(norm.slice(1), 10);
  }
  if (/^H[0-9A-F]+$/.test(norm)) {
    return Number.parseInt(norm.slice(1), 16);
  }
  if (/^-?\d+(\.\d+)?$/.test(norm)) {
    return Number(norm);
  }
  if (/^T#\d+(MS|S)$/i.test(norm)) {
    const m = /^T#(\d+)(MS|S)$/i.exec(norm);
    if (!m) return null;
    const val = Number.parseInt(m[1], 10);
    return m[2].toUpperCase() === 'S' ? val * 1000 : val;
  }
  return null;
}

function isDataRegisterAddress(address: string, family?: string): boolean {
  const norm = normalizeAddr(address);
  if (family === 'DATA_REGISTER') return true;
  return /^(D|R|W|SW|SD|%MW|%MD)\d+$/i.test(norm);
}

function isConstantAddress(address: string, family?: string): boolean {
  const norm = normalizeAddr(address);
  if (family === 'CONSTANT') return true;
  return parseConstantNumeric(norm) !== null;
}

function createDiag(
  seq: number,
  code: string,
  category: ValidationCategory,
  severity: ValidationSeverity,
  definiteFailure: boolean,
  message: string,
  extra: Partial<Omit<ValidationDiagnostic, 'id' | 'code' | 'category' | 'severity' | 'definiteFailure' | 'message'>> = {}
): ValidationDiagnostic {
  return {
    id: `val-${seq}-${code}`,
    code,
    category,
    severity,
    definiteFailure,
    message,
    suggestions: extra.suggestions ?? [],
    rungId: extra.rungId,
    rungNumber: extra.rungNumber,
    elementId: extra.elementId,
    deviceAddress: extra.deviceAddress,
    documentationRef: extra.documentationRef,
  };
}

/**
 * Evaluates deterministic logic, timer/counter, and runtime-safety diagnostics
 * on a universal PLCProject without mutating the document.
 * Strictly distinguishes definite errors from potential warnings.
 */
export function runLogicDiagnostics(project: PLCProject): ValidationDiagnostic[] {
  const diagnostics: ValidationDiagnostic[] = [];
  let seq = 1;
  const push = (
    code: string,
    category: ValidationCategory,
    severity: ValidationSeverity,
    definiteFailure: boolean,
    message: string,
    extra?: Partial<Omit<ValidationDiagnostic, 'id' | 'code' | 'category' | 'severity' | 'definiteFailure' | 'message'>>
  ) => {
    diagnostics.push(createDiag(seq++, code, category, severity, definiteFailure, message, extra));
  };

  // Tracking maps across execution order
  const normalCoilWrites = new Map<string, Array<{ rungId: string; rungNumber: number; elementId: string }>>();
  const setWrites = new Map<string, Array<{ rungId: string; rungNumber: number; elementId: string }>>();
  const resetWrites = new Map<string, Array<{ rungId: string; rungNumber: number; elementId: string }>>();
  const registerWrites = new Set<string>();
  const registerFirstReads = new Map<string, { rungId: string; rungNumber: number; elementId: string }>();
  const timerOwners = new Map<string, Array<{ rungId: string; rungNumber: number; elementId: string; opcode: string }>>();
  const counterOwners = new Map<string, Array<{ rungId: string; rungNumber: number; elementId: string; opcode: string }>>();
  const readDevices = new Set<string>();
  const writtenOutputs = new Map<string, { rungId: string; rungNumber: number; elementId: string }>();
  const declaredInputs = new Map<string, { rungId: string; rungNumber: number; elementId: string; usedInEnabledRung: boolean }>();

  const sortedPrograms = [...(Array.isArray(project?.programs) ? project.programs : [])].sort(
    (a, b) => (a.executionOrder ?? 0) - (b.executionOrder ?? 0)
  );

  for (const program of sortedPrograms) {
    const sortedNetworks = [...(Array.isArray(program?.networks) ? program.networks : [])].sort(
      (a, b) => (a.executionOrder ?? 0) - (b.executionOrder ?? 0)
    );
    for (const network of sortedNetworks) {
      const sortedRungs = [...(Array.isArray(network?.rungs) ? network.rungs : [])].sort(
        (a, b) => (a.rungNumber ?? 0) - (b.rungNumber ?? 0)
      );
      let seenUnconditionalEnd = false;

      for (const rung of sortedRungs) {
        if (!rung || !Array.isArray(rung.elements)) continue;
        if (seenUnconditionalEnd) {
          push(
            'VAL-LOGIC-UNREACHABLE-AFTER-END',
            'logic',
            'warning',
            false,
            `Rung ${rung.rungNumber} ("${rung.label}") appears after an END instruction and will not execute during normal scan.`,
            {
              rungId: rung.id,
              rungNumber: rung.rungNumber,
              suggestions: ['Move this rung above the END instruction or remove the premature END.'],
            }
          );
        }

        if (!rung.enabled) {
          push(
            'VAL-LOGIC-DISABLED-RUNG',
            'logic',
            'info',
            false,
            `Rung ${rung.rungNumber} ("${rung.label}") is disabled and will be skipped during simulation.`,
            {
              rungId: rung.id,
              rungNumber: rung.rungNumber,
              suggestions: ['Enable the rung if it should execute in the active scan cycle.'],
            }
          );
        }

        const elMap = new Map<string, UniversalLadderElement>(rung.elements.map((e) => [e.id, e]));

        // Check contradictory contacts in series along main path and each parallel branch
        const checkSeriesPath = (elementIds: string[], pathLabel: string) => {
          const seenNO = new Map<string, UniversalContactElement>();
          const seenNC = new Map<string, UniversalContactElement>();
          let hasAlwaysOff = false;

          for (const id of elementIds) {
            const el = elMap.get(id);
            if (!el || el.kind !== 'contact') continue;
            const addr = normalizeAddr(el.device.address);
            if (!addr) continue;

            if (addr === 'SM401' && el.contactType === 'NO') {
              hasAlwaysOff = true;
            }
            if (addr === 'SM400' && el.contactType === 'NC') {
              hasAlwaysOff = true;
            }

            if (el.contactType === 'NO') {
              if (seenNC.has(addr)) {
                push(
                  'VAL-LOGIC-CONTRADICTORY-SERIES',
                  'logic',
                  'warning',
                  false,
                  `Contradictory series contacts on "${addr}" in Rung ${rung.rungNumber} (${pathLabel}): both NO and NC contacts of the same device appear in series, so this path can never conduct.`,
                  {
                    rungId: rung.id,
                    rungNumber: rung.rungNumber,
                    elementId: el.id,
                    deviceAddress: addr,
                    suggestions: [
                      `Verify whether one of the "${addr}" contacts should reference a different device or sit in a parallel OR branch.`,
                    ],
                  }
                );
              }
              seenNO.set(addr, el);
            } else if (el.contactType === 'NC') {
              if (seenNO.has(addr)) {
                push(
                  'VAL-LOGIC-CONTRADICTORY-SERIES',
                  'logic',
                  'warning',
                  false,
                  `Contradictory series contacts on "${addr}" in Rung ${rung.rungNumber} (${pathLabel}): both NO and NC contacts of the same device appear in series, so this path can never conduct.`,
                  {
                    rungId: rung.id,
                    rungNumber: rung.rungNumber,
                    elementId: el.id,
                    deviceAddress: addr,
                    suggestions: [
                      `Remove the conflicting "${addr}" contact or separate conditions into parallel branches.`,
                    ],
                  }
                );
              }
              seenNC.set(addr, el);
            }
          }

          if (hasAlwaysOff) {
            push(
              'VAL-LOGIC-UNREACHABLE-BRANCH',
              'logic',
              'warning',
              false,
              `Rung ${rung.rungNumber} (${pathLabel}) contains an always-OFF series condition (NO SM401 or NC SM400) and cannot energize.`,
              {
                rungId: rung.id,
                rungNumber: rung.rungNumber,
                suggestions: ['Remove the always-OFF contact unless intentionally suppressing this branch.'],
              }
            );
          }
        };

        checkSeriesPath(rung.mainPath.elementIds, 'main path');
        for (const branch of rung.branches) {
          checkSeriesPath(branch.elementIds, `branch ${branch.id}`);
        }

        // Track guard comparators in this rung (e.g., CMP_NE D1 K0 before DIV)
        const nonzeroGuardedDivisors = new Set<string>();
        for (const el of rung.elements) {
          if (el.kind === 'instruction') {
            const op = el.opcode.toUpperCase();
            if (
              op === 'CMP_NE' ||
              op === 'NE' ||
              op === 'LD<>' ||
              op === 'AND<>' ||
              op === 'OR<>' ||
              op === 'CMP_GT' ||
              op === 'GT' ||
              op === 'LD>' ||
              op === 'AND>' ||
              op === 'OR>'
            ) {
              const opA = normalizeAddr(el.operands[0]?.reference.address);
              const opB = normalizeAddr(el.operands[1]?.reference.address);
              const valA = parseConstantNumeric(opA);
              const valB = parseConstantNumeric(opB);
              if (valB === 0 && opA) nonzeroGuardedDivisors.add(opA);
              if (valA === 0 && opB) nonzeroGuardedDivisors.add(opB);
            }
          }
        }

        // Inspect every element
        for (const el of rung.elements) {
          const addr = normalizeAddr(el.device.address);

          if (el.kind === 'contact') {
            if (addr) {
              readDevices.add(addr);
              if (el.device.deviceFamily === 'INPUT') {
                const prev = declaredInputs.get(addr);
                declaredInputs.set(addr, {
                  rungId: rung.id,
                  rungNumber: rung.rungNumber,
                  elementId: el.id,
                  usedInEnabledRung: Boolean(prev?.usedInEnabledRung || rung.enabled),
                });
              }
            }
          } else if (el.kind === 'coil') {
            analyzeCoil(el, rung);
          } else if (el.kind === 'instruction') {
            analyzeInstruction(el, rung, nonzeroGuardedDivisors);
            if (el.opcode.toUpperCase() === 'END' && rung.mainPath.elementIds.length === 0) {
              seenUnconditionalEnd = true;
            }
          }
        }
      }
    }
  }

  function analyzeCoil(el: UniversalCoilElement, rung: LadderRung) {
    const addr = normalizeAddr(el.device.address);
    if (!addr) return;

    if (el.device.deviceFamily === 'OUTPUT') {
      writtenOutputs.set(addr, { rungId: rung.id, rungNumber: rung.rungNumber, elementId: el.id });
    }

    if (el.coilType === 'NORMAL' || el.coilType === 'NEGATED') {
      const list = normalCoilWrites.get(addr) ?? [];
      list.push({ rungId: rung.id, rungNumber: rung.rungNumber, elementId: el.id });
      normalCoilWrites.set(addr, list);
    } else if (el.coilType === 'SET') {
      const list = setWrites.get(addr) ?? [];
      list.push({ rungId: rung.id, rungNumber: rung.rungNumber, elementId: el.id });
      setWrites.set(addr, list);
    } else if (el.coilType === 'RESET') {
      const list = resetWrites.get(addr) ?? [];
      list.push({ rungId: rung.id, rungNumber: rung.rungNumber, elementId: el.id });
      resetWrites.set(addr, list);
    }
  }

  function analyzeInstruction(
    el: UniversalInstructionElement,
    rung: LadderRung,
    nonzeroGuardedDivisors: Set<string>
  ) {
    const op = el.opcode.toUpperCase();

    if (!SUPPORTED_SIMULATOR_OPCODES.has(op)) {
      push(
        'VAL-SIM-UNSUPPORTED-OPCODE',
        'manufacturer',
        'error',
        true,
        `Instruction "${el.opcode}" in Rung ${rung.rungNumber} is not supported by the deterministic simulator engine.`,
        {
          rungId: rung.id,
          rungNumber: rung.rungNumber,
          elementId: el.id,
          deviceAddress: normalizeAddr(el.device.address),
          suggestions: [
            'Replace with a supported IEC / FX5U instruction (TON, RTO/ST, CTU, RST, CMP_*, MOV, ADD, SUB, MUL, DIV, BIT_AND/OR/XOR, SHL/SHR) before running simulation.',
          ],
        }
      );
    }

    // Mitsubishi FX5U native TOF honesty check
    if (op === 'TOF' && project.manufacturer === 'mitsubishi') {
      push(
        'VAL-TIMER-FX5U-NO-NATIVE-TOF',
        'timer_counter',
        'warning',
        false,
        `Mitsubishi FX5U does not provide a native basic ladder TOF coil instruction (Rung ${rung.rungNumber}). In GX Works3, off-delay timing requires an IEC FB or custom TON latch pattern.`,
        {
          rungId: rung.id,
          rungNumber: rung.rungNumber,
          elementId: el.id,
          deviceAddress: normalizeAddr(el.device.address),
          documentationRef: 'JY997D55701 — Timer Instructions',
          suggestions: [
            'Use TON with an inverted contact / latch relay for FX5U portability, or switch manufacturer to universal IEC 61131-3.',
          ],
        }
      );
    }

    // Inspect operands for register read/write tracking
    for (const operand of el.operands) {
      const opAddr = normalizeAddr(operand.reference.address);
      if (!opAddr) {
        push(
          'VAL-LOGIC-MISSING-OPERAND',
          'structural',
          'error',
          true,
          `Instruction "${el.opcode}" in Rung ${rung.rungNumber} has an empty "${operand.name}" operand.`,
          {
            rungId: rung.id,
            rungNumber: rung.rungNumber,
            elementId: el.id,
            suggestions: [`Assign a valid device or constant to operand "${operand.name}".`],
          }
        );
        continue;
      }

      if (operand.direction === 'IN' || operand.direction === 'IN_OUT') {
        readDevices.add(opAddr);
        if (
          isDataRegisterAddress(opAddr, operand.reference.deviceFamily) &&
          !registerWrites.has(opAddr) &&
          !registerFirstReads.has(opAddr)
        ) {
          registerFirstReads.set(opAddr, {
            rungId: rung.id,
            rungNumber: rung.rungNumber,
            elementId: el.id,
          });
        }
      }
      if (operand.direction === 'OUT' || operand.direction === 'IN_OUT') {
        if (isDataRegisterAddress(opAddr, operand.reference.deviceFamily)) {
          registerWrites.add(opAddr);
        }
        if (isConstantAddress(opAddr, operand.reference.deviceFamily)) {
          push(
            'VAL-LOGIC-WRITE-TO-CONSTANT',
            'manufacturer',
            'error',
            true,
            `Instruction "${el.opcode}" in Rung ${rung.rungNumber} attempts to write output operand "${operand.name}" to constant "${opAddr}".`,
            {
              rungId: rung.id,
              rungNumber: rung.rungNumber,
              elementId: el.id,
              deviceAddress: opAddr,
              suggestions: ['Change the destination operand to a writable data register (e.g., D10).'],
            }
          );
        }
      }
    }

    // Timer-specific checks
    if (op === 'TON' || op === 'RTO' || op === 'ST' || op === 'TOF') {
      const targetAddr =
        normalizeAddr(el.operands.find((o) => o.name === 'T' || o.name === 'TARGET')?.reference.address) ||
        normalizeAddr(el.device.address);
      const presetOperand =
        el.operands.find((o) => o.name === 'PT' || o.name === 'K' || o.name === 'PRESET') ?? el.operands[1];
      const presetAddr = normalizeAddr(presetOperand?.reference.address);
      const presetNum = presetAddr ? parseConstantNumeric(presetAddr) : null;

      if (targetAddr) {
        const list = timerOwners.get(targetAddr) ?? [];
        list.push({ rungId: rung.id, rungNumber: rung.rungNumber, elementId: el.id, opcode: op });
        timerOwners.set(targetAddr, list);
      }

      if (presetNum !== null && presetNum <= 0) {
        push(
          'VAL-TIMER-INVALID-PRESET',
          'timer_counter',
          'warning',
          false,
          `Timer "${targetAddr || el.id}" in Rung ${rung.rungNumber} has non-positive preset "${presetAddr}" (${presetNum}). Timer will complete immediately or fail to time.`,
          {
            rungId: rung.id,
            rungNumber: rung.rungNumber,
            elementId: el.id,
            deviceAddress: targetAddr,
            suggestions: ['Set a positive preset constant (e.g., K50 for 5.0 s on a 100 ms FX5U timer).'],
          }
        );
      }
    }

    // Counter-specific checks
    if (op === 'CTU' || op === 'CTD') {
      const targetAddr =
        normalizeAddr(el.operands.find((o) => o.name === 'C' || o.name === 'TARGET')?.reference.address) ||
        normalizeAddr(el.device.address);
      const presetOperand =
        el.operands.find((o) => o.name === 'PV' || o.name === 'K' || o.name === 'PRESET') ?? el.operands[1];
      const presetAddr = normalizeAddr(presetOperand?.reference.address);
      const presetNum = presetAddr ? parseConstantNumeric(presetAddr) : null;

      if (targetAddr) {
        const list = counterOwners.get(targetAddr) ?? [];
        list.push({ rungId: rung.id, rungNumber: rung.rungNumber, elementId: el.id, opcode: op });
        counterOwners.set(targetAddr, list);
      }

      if (presetNum !== null && presetNum <= 0) {
        push(
          'VAL-COUNTER-INVALID-PRESET',
          'timer_counter',
          'warning',
          false,
          `Counter "${targetAddr || el.id}" in Rung ${rung.rungNumber} has non-positive preset "${presetAddr}" (${presetNum}).`,
          {
            rungId: rung.id,
            rungNumber: rung.rungNumber,
            elementId: el.id,
            deviceAddress: targetAddr,
            suggestions: ['Set a positive counter preset (e.g., K5).'],
          }
        );
      }
    }

    // RST instruction tracks resets for coils, retentive timers, and counters
    if (op === 'RST') {
      const targetAddr = normalizeAddr(el.operands[0]?.reference.address || el.device.address);
      if (targetAddr) {
        const list = resetWrites.get(targetAddr) ?? [];
        list.push({ rungId: rung.id, rungNumber: rung.rungNumber, elementId: el.id });
        resetWrites.set(targetAddr, list);
      }
    }

    // Division by zero static checks
    if (op === 'DIV') {
      const divisorOp = el.operands[1];
      const divisorAddr = normalizeAddr(divisorOp?.reference.address);
      const constVal = divisorAddr ? parseConstantNumeric(divisorAddr) : null;
      if (constVal === 0) {
        push(
          'VAL-LOGIC-DIV-ZERO-CONST',
          'runtime_safety',
          'error',
          true,
          `Definite division by zero in Rung ${rung.rungNumber}: DIV instruction uses constant divisor "${divisorAddr}".`,
          {
            rungId: rung.id,
            rungNumber: rung.rungNumber,
            elementId: el.id,
            deviceAddress: divisorAddr,
            suggestions: ['Change the divisor to a non-zero constant or a validated data register.'],
          }
        );
      } else if (divisorAddr && !isConstantAddress(divisorAddr, divisorOp?.reference.deviceFamily)) {
        if (!nonzeroGuardedDivisors.has(divisorAddr)) {
          push(
            'VAL-LOGIC-DIV-ZERO-GUARD',
            'runtime_safety',
            'warning',
            false,
            `Potential division by zero in Rung ${rung.rungNumber}: DIV divisor "${divisorAddr}" has no preceding non-zero comparison (e.g., CMP_NE ${divisorAddr} K0) in the same rung.`,
            {
              rungId: rung.id,
              rungNumber: rung.rungNumber,
              elementId: el.id,
              deviceAddress: divisorAddr,
              suggestions: [
                `Insert a series comparison (CMP_NE ${divisorAddr} K0) ahead of DIV to protect against runtime divide-by-zero faults.`,
              ],
            }
          );
        }
      }
    }
  }

  // Post-pass 1: Duplicate NORMAL coil writes (Double-Coil)
  for (const [addr, writes] of normalCoilWrites.entries()) {
    if (writes.length > 1) {
      const rungList = writes.map((w) => `R${w.rungNumber}`).join(', ');
      push(
        'VAL-LOGIC-DOUBLE-COIL',
        'logic',
        'warning',
        false,
        `Duplicate output coil assignment on "${addr}" across rungs ${rungList}. Last-executed rung overwrites earlier rungs in the scan cycle.`,
        {
          rungId: writes[writes.length - 1].rungId,
          rungNumber: writes[writes.length - 1].rungNumber,
          elementId: writes[writes.length - 1].elementId,
          deviceAddress: addr,
          suggestions: [
            `Combine driving conditions into parallel branches feeding a single OUT "${addr}" coil, or use explicit SET/RST pairs.`,
          ],
        }
      );
    }
  }

  // Post-pass 2: Missing reset on SET coils, retentive timers (RTO/ST), and counters (CTU/CTD)
  for (const [addr, sets] of setWrites.entries()) {
    if (!resetWrites.has(addr)) {
      push(
        'VAL-LOGIC-MISSING-RESET',
        'logic',
        'warning',
        false,
        `Potential permanent latch on "${addr}" (SET in Rung ${sets[0].rungNumber}): no matching RST "${addr}" instruction or reset coil was found in the project.`,
        {
          rungId: sets[0].rungId,
          rungNumber: sets[0].rungNumber,
          elementId: sets[0].elementId,
          deviceAddress: addr,
          suggestions: [`Add a reset condition with a RESET coil or RST instruction for "${addr}".`],
        }
      );
    }
  }

  for (const [addr, owners] of timerOwners.entries()) {
    if (owners.length > 1) {
      push(
        'VAL-TIMER-DUPLICATE-DEVICE',
        'timer_counter',
        'error',
        true,
        `Timer device "${addr}" is driven by multiple timer instructions (${owners.map((o) => `R${o.rungNumber}`).join(', ')}).`,
        {
          rungId: owners[1].rungId,
          rungNumber: owners[1].rungNumber,
          elementId: owners[1].elementId,
          deviceAddress: addr,
          suggestions: ['Assign a unique timer address (e.g., T0, T1, T2) to each timer instruction.'],
        }
      );
    }
    const retentiveOwner = owners.find((o) => o.opcode === 'RTO' || o.opcode === 'ST' || addr.startsWith('ST'));
    if (retentiveOwner && !resetWrites.has(addr)) {
      push(
        'VAL-TIMER-RETENTIVE-NO-RESET',
        'timer_counter',
        'warning',
        false,
        `Retentive timer "${addr}" (Rung ${retentiveOwner.rungNumber}) has no matching RST "${addr}" instruction; once completed it will remain latched until manual reset.`,
        {
          rungId: retentiveOwner.rungId,
          rungNumber: retentiveOwner.rungNumber,
          elementId: retentiveOwner.elementId,
          deviceAddress: addr,
          suggestions: [`Add an explicit RST ${addr} instruction to clear accumulated elapsed time.`],
        }
      );
    }
  }

  for (const [addr, owners] of counterOwners.entries()) {
    if (owners.length > 1) {
      push(
        'VAL-COUNTER-DUPLICATE-DEVICE',
        'timer_counter',
        'error',
        true,
        `Counter device "${addr}" is driven by multiple counter instructions (${owners.map((o) => `R${o.rungNumber}`).join(', ')}).`,
        {
          rungId: owners[1].rungId,
          rungNumber: owners[1].rungNumber,
          elementId: owners[1].elementId,
          deviceAddress: addr,
          suggestions: ['Assign a unique counter address (e.g., C0, C1) to each counter instruction.'],
        }
      );
    }
    if (!resetWrites.has(addr)) {
      push(
        'VAL-COUNTER-NO-RESET',
        'timer_counter',
        'warning',
        false,
        `Counter "${addr}" (Rung ${owners[0].rungNumber}) has no matching RST "${addr}" instruction; count cannot be cleared by ladder logic.`,
        {
          rungId: owners[0].rungId,
          rungNumber: owners[0].rungNumber,
          elementId: owners[0].elementId,
          deviceAddress: addr,
          suggestions: [`Add an explicit RST ${addr} rung to reset the counter when a cycle completes.`],
        }
      );
    }
  }

  // Post-pass 3: Uninitialized registers (potential warning — HMI / operator may set externally)
  for (const [reg, loc] of registerFirstReads.entries()) {
    if (!registerWrites.has(reg)) {
      push(
        'VAL-LOGIC-UNINIT-REGISTER',
        'logic',
        'warning',
        false,
        `Potential uninitialized register "${reg}" read in Rung ${loc.rungNumber}: no MOV or arithmetic instruction writes to "${reg}" inside this program (defaults to 0 unless set via simulator/HMI).`,
        {
          rungId: loc.rungId,
          rungNumber: loc.rungNumber,
          elementId: loc.elementId,
          deviceAddress: reg,
          suggestions: [
            `Initialize "${reg}" with a MOV instruction on startup (e.g. SM402) or verify it is intentionally operator-supplied.`,
          ],
        }
      );
    }
  }

  // Post-pass 4: Unused inputs (only referenced in disabled rungs)
  for (const [addr, info] of declaredInputs.entries()) {
    if (!info.usedInEnabledRung) {
      push(
        'VAL-LOGIC-UNUSED-INPUT',
        'logic',
        'info',
        false,
        `Input "${addr}" only appears in disabled rung(s) and does not influence active scan logic.`,
        {
          rungId: info.rungId,
          rungNumber: info.rungNumber,
          elementId: info.elementId,
          deviceAddress: addr,
          suggestions: ['Enable the referencing rung or remove the unused input reference.'],
        }
      );
    }
  }

  // Post-pass 5: Internal relay coils written but never read anywhere
  for (const [addr, writes] of normalCoilWrites.entries()) {
    const isInternal = /^(M|L|F|%M)\d+$/i.test(addr);
    if (isInternal && !readDevices.has(addr)) {
      push(
        'VAL-LOGIC-UNUSED-INTERNAL',
        'logic',
        'info',
        false,
        `Internal relay "${addr}" is energized in Rung ${writes[0].rungNumber} but never referenced by any contact.`,
        {
          rungId: writes[0].rungId,
          rungNumber: writes[0].rungNumber,
          elementId: writes[0].elementId,
          deviceAddress: addr,
          suggestions: [`Use "${addr}" in downstream logic or remove it if obsolete.`],
        }
      );
    }
  }

  // Ensure writtenOutputs map is referenced cleanly (physical outputs are terminal actuators; report if zero outputs in entire project)
  if (writtenOutputs.size === 0 && project.programs.some((p) => p.networks.some((n) => n.rungs.length > 0))) {
    push(
      'VAL-LOGIC-NO-PHYSICAL-OUTPUT',
      'logic',
      'info',
      false,
      'Project contains no physical output coils (Y / %Q). Outputs may be internal-only or register-only.',
      {
        suggestions: ['Add an output coil if this program is expected to drive a field actuator.'],
      }
    );
  }

  return diagnostics;
}
