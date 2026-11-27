import type {
  LadderRung,
  PLCProject,
  UniversalInstructionElement,
  UniversalLadderElement,
} from '../../../../packages/shared-types/src/index.ts';
import type {
  FX5UCpuModel,
  FX5UInstructionSpec,
  FX5UOperandRule,
  FX5UValidationDiagnostic,
  FX5UValidationResult,
  ParsedFX5UDevice,
} from '../../shared/types.ts';
import {
  isBitCompatibleFX5UDevice,
  isWritableFX5UDevice,
  parseFX5UDeviceAddress,
} from '../devices/index.ts';
import { findFX5UInstruction } from '../instructions/index.ts';

function isSymbolicUniversalAddress(address: string): boolean {
  return address.trim().toUpperCase().startsWith('SYM_');
}

function resolveInstructionOperandsForValidation(
  el: UniversalInstructionElement,
  spec: FX5UInstructionSpec
): Array<{ label: string; address: string }> {
  // For Timer (OUT T) and Counter (OUT C), element.device is T<n>/C<n> and PT/PV is in operands
  if (spec.group === 'TIMER') {
    const pt = el.operands.find((o) => o.name === 'PT') ?? el.operands[0];
    const list: Array<{ label: string; address: string }> = [
      { label: 'T', address: el.device.address },
    ];
    if (pt) list.push({ label: pt.name || 'PT', address: pt.reference.address });
    return list;
  }

  if (spec.group === 'COUNTER') {
    const pv = el.operands.find((o) => o.name === 'PV') ?? el.operands[0];
    const list: Array<{ label: string; address: string }> = [
      { label: 'C', address: el.device.address },
    ];
    if (pv) list.push({ label: pv.name || 'PV', address: pv.reference.address });
    return list;
  }

  // For INC / DEC (1 operand): use operands[0] if present, else el.device
  if (spec.operandCount === 1) {
    if (el.operands.length > 0) {
      return el.operands.map((o) => ({ label: o.name, address: o.reference.address }));
    }
    return [{ label: 'd', address: el.device.address }];
  }

  // For multi-operand instructions (MOV, DMOV, FMOV, BMOV, XCH, ADD, SUB, MUL, DIV, COMPARE, SFTL, SFTR)
  return el.operands.map((o) => ({ label: o.name, address: o.reference.address }));
}

function validateSingleOperand(
  parsed: ParsedFX5UDevice,
  rule: FX5UOperandRule,
  spec: FX5UInstructionSpec,
  rung: LadderRung,
  el: UniversalLadderElement
): FX5UValidationDiagnostic[] {
  const out: FX5UValidationDiagnostic[] = [];

  if (!parsed.valid || !parsed.code || !parsed.spec) {
    out.push({
      errorCode: parsed.errorCode ?? 'FX5U-OP-INVALID-ADDR',
      severity: 'error',
      message: `${spec.mnemonic} operand "${rule.name}" (${parsed.raw}): ${parsed.errorMessage ?? 'Invalid FX5U device address.'}`,
      elementId: el.id,
      rungId: rung.id,
      rungNumber: rung.rungNumber,
      deviceAddress: parsed.raw,
      instructionMnemonic: spec.mnemonic,
      suggestedCorrection:
        parsed.suggestion ??
        `Use a valid FX5U device from [${rule.allowedDevices.join(', ')}] for operand ${rule.name}.`,
      documentationRef: spec.documentationRef,
    });
    return out;
  }

  // Allowed device family check
  if (!rule.allowedDevices.includes(parsed.code)) {
    out.push({
      errorCode: 'FX5U-OP-DEVICE-MISMATCH',
      severity: 'error',
      message: `${spec.mnemonic} operand "${rule.name}" does not allow ${parsed.code} device "${parsed.normalized}" (${parsed.spec.bitWordClass}).`,
      elementId: el.id,
      rungId: rung.id,
      rungNumber: rung.rungNumber,
      deviceAddress: parsed.normalized,
      instructionMnemonic: spec.mnemonic,
      suggestedCorrection: `Replace "${parsed.normalized}" with one of: ${rule.allowedDevices.join(', ')}.`,
      documentationRef: spec.documentationRef,
    });
    return out;
  }

  // Writable check for output operands
  if (
    (rule.role === 'BIT_WRITE' || rule.role === 'WORD_WRITE' || rule.role === 'BIT_OR_WORD_RESET') &&
    !isWritableFX5UDevice(parsed)
  ) {
    out.push({
      errorCode: 'FX5U-OP-READ-ONLY',
      severity: 'error',
      message: `${spec.mnemonic} cannot write to read-only device "${parsed.normalized}".`,
      elementId: el.id,
      rungId: rung.id,
      rungNumber: rung.rungNumber,
      deviceAddress: parsed.normalized,
      instructionMnemonic: spec.mnemonic,
      suggestedCorrection: `Target a writable FX5U device instead of read-only "${parsed.normalized}".`,
      documentationRef: spec.documentationRef,
    });
  }

  // Constant bounds check (e.g., Timer PT >= 0, Counter PV >= 1, SFTL n1/n2)
  if ((parsed.code === 'K' || parsed.code === 'H') && parsed.numericValue !== undefined) {
    if (rule.minConstant !== undefined && parsed.numericValue < rule.minConstant) {
      out.push({
        errorCode: 'FX5U-OP-CONST-MIN',
        severity: 'error',
        message: `${spec.mnemonic} operand "${rule.name}" constant "${parsed.normalized}" is below minimum allowed (${rule.minConstant}).`,
        elementId: el.id,
        rungId: rung.id,
        rungNumber: rung.rungNumber,
        deviceAddress: parsed.normalized,
        instructionMnemonic: spec.mnemonic,
        suggestedCorrection: `Set ${rule.name} to at least K${rule.minConstant}.`,
        documentationRef: spec.documentationRef,
      });
    }
    if (rule.maxConstant !== undefined && parsed.numericValue > rule.maxConstant) {
      out.push({
        errorCode: 'FX5U-OP-CONST-MAX',
        severity: 'error',
        message: `${spec.mnemonic} operand "${rule.name}" constant "${parsed.normalized}" exceeds maximum allowed (${rule.maxConstant}).`,
        elementId: el.id,
        rungId: rung.id,
        rungNumber: rung.rungNumber,
        deviceAddress: parsed.normalized,
        instructionMnemonic: spec.mnemonic,
        suggestedCorrection: `Keep ${rule.name} within K${rule.minConstant ?? 0}..K${rule.maxConstant}.`,
        documentationRef: spec.documentationRef,
      });
    }
  }

  // Configurable-range warning (beyond FX5U default CPU allocation)
  if (!parsed.withinDefaultRange && parsed.withinConfigurableRange && parsed.spec.parameterConfigurable) {
    out.push({
      errorCode: 'FX5U-DEV-EXTENDED-RANGE',
      severity: 'warning',
      message: `Device "${parsed.normalized}" exceeds the default FX5U allocation (${parsed.code}${parsed.spec.defaultMin}–${parsed.code}${parsed.spec.defaultMax}).`,
      elementId: el.id,
      rungId: rung.id,
      rungNumber: rung.rungNumber,
      deviceAddress: parsed.normalized,
      instructionMnemonic: spec.mnemonic,
      suggestedCorrection: `Verify GX Works3 CPU Parameters -> Device/Label Memory Area allocates ${parsed.normalized}, or use a default-range address.`,
      documentationRef: parsed.spec.documentationRef,
    });
  }

  // 32-bit / 2-word register footprint boundary check (DMOV, MUL, DIV)
  if (
    rule.registerFootprint === 2 &&
    parsed.spec.bitWordClass === 'WORD' &&
    parsed.numericValue !== undefined
  ) {
    const maxReg = parsed.spec.configurableMax ?? parsed.spec.defaultMax;
    if (parsed.numericValue + 1 > maxReg) {
      out.push({
        errorCode: 'FX5U-OP-32BIT-OVERFLOW',
        severity: 'error',
        message: `${spec.mnemonic} operand "${rule.name}" (${parsed.normalized}) occupies 2 consecutive words (${parsed.code}${parsed.numericValue} and ${parsed.code}${parsed.numericValue + 1}), exceeding the maximum ${parsed.code} address.`,
        elementId: el.id,
        rungId: rung.id,
        rungNumber: rung.rungNumber,
        deviceAddress: parsed.normalized,
        instructionMnemonic: spec.mnemonic,
        suggestedCorrection: `Choose a lower ${parsed.code} register so both d and d+1 stay in range.`,
        documentationRef: spec.documentationRef,
      });
    }
  }

  return out;
}

/**
 * Checks whether a rung includes an explicit non-zero guard on divisorAddress
 * (e.g., LD<> D1 K0, AND<> D1 K0, LD> D1 K0, AND> D1 K0, LD< D1 K0, AND< D1 K0).
 */
function rungHasNonZeroDivisorGuard(rung: LadderRung, divisorNormalized: string): boolean {
  const inputElements = rung.elements.filter((el) => {
    const isOut = rung.outputInstructions.some((o) => o.id === el.id);
    return !isOut;
  });

  for (const el of inputElements) {
    if (el.kind !== 'instruction' || el.category !== 'COMPARE') continue;
    const op = el.opcode.trim().toUpperCase();
    const isNonZeroOperator =
      op.includes('<>') ||
      op.includes('NE') ||
      op.includes('>') ||
      op.includes('GT') ||
      op.includes('<') ||
      op.includes('LT');
    if (!isNonZeroOperator || op.includes('>=') || op.includes('<=')) continue;

    const addrs = el.operands.map((o) => parseFX5UDeviceAddress(o.reference.address));
    if (addrs.length < 2) continue;
    const [a, b] = addrs;
    const comparesDivisorToZero =
      (a.normalized === divisorNormalized && b.code === 'K' && b.numericValue === 0) ||
      (b.normalized === divisorNormalized && a.code === 'K' && a.numericValue === 0);
    if (comparesDivisorToZero) return true;
  }

  return false;
}

/**
 * Validates a single rung against Mitsubishi MELSEC iQ-F FX5U rules.
 * Never mutates the rung or silently alters invalid addresses/instructions.
 */
export function validateFX5URung(
  rung: LadderRung,
  cpuModel: FX5UCpuModel = 'FX5U-32MR/ES'
): FX5UValidationDiagnostic[] {
  const diagnostics: FX5UValidationDiagnostic[] = [];
  const hasSm402Contact = rung.elements.some(
    (el) => el.kind === 'contact' && el.device.address.trim().toUpperCase() === 'SM402'
  );

  for (const el of rung.elements) {
    if (el.kind === 'contact') {
      if (isSymbolicUniversalAddress(el.device.address)) {
        diagnostics.push({
          errorCode: 'FX5U-UNMAPPED-SYMBOL',
          severity: 'warning',
          message: `Contact "${el.device.address}" uses a manufacturer-independent symbolic address not yet mapped to an FX5U device.`,
          elementId: el.id,
          rungId: rung.id,
          rungNumber: rung.rungNumber,
          deviceAddress: el.device.address,
          suggestedCorrection: 'Map symbolic address to an FX5U bit device (e.g., X0, M0, SM402, T0, C0).',
          documentationRef: 'JY997D55401 — FX5U Device Allocation',
        });
        continue;
      }

      const parsed = parseFX5UDeviceAddress(el.device.address);
      if (!parsed.valid || !parsed.spec) {
        diagnostics.push({
          errorCode: parsed.errorCode ?? 'FX5U-CONTACT-INVALID',
          severity: 'error',
          message: `Contact on Rung ${rung.rungNumber}: ${parsed.errorMessage ?? 'Invalid FX5U device address.'}`,
          elementId: el.id,
          rungId: rung.id,
          rungNumber: rung.rungNumber,
          deviceAddress: el.device.address,
          suggestedCorrection: parsed.suggestion ?? 'Enter a valid FX5U bit address (X0, M0, SM402, T0, C0).',
          documentationRef: parsed.spec?.documentationRef,
        });
        continue;
      }

      if (!isBitCompatibleFX5UDevice(parsed)) {
        diagnostics.push({
          errorCode: 'FX5U-CONTACT-NOT-BIT',
          severity: 'error',
          message: `Word/constant device "${parsed.normalized}" (${parsed.spec.name}) cannot be used directly as a ladder bit contact.`,
          elementId: el.id,
          rungId: rung.id,
          rungNumber: rung.rungNumber,
          deviceAddress: parsed.normalized,
          suggestedCorrection: 'Use a bit device (X, Y, M, L, F, SM, T, C, B, SB) or a comparison instruction (LD=, AND>, etc.).',
          documentationRef: 'JY997D55701 — Basic Logic Instructions',
        });
      }

      if (!parsed.withinDefaultRange && parsed.withinConfigurableRange && parsed.spec.parameterConfigurable) {
        diagnostics.push({
          errorCode: 'FX5U-DEV-EXTENDED-RANGE',
          severity: 'warning',
          message: `Contact "${parsed.normalized}" is outside the default FX5U allocation (${parsed.code}${parsed.spec.defaultMin}–${parsed.code}${parsed.spec.defaultMax}).`,
          elementId: el.id,
          rungId: rung.id,
          rungNumber: rung.rungNumber,
          deviceAddress: parsed.normalized,
          suggestedCorrection: `Confirm CPU parameter memory allocation in GX Works3 for ${cpuModel}.`,
          documentationRef: parsed.spec.documentationRef,
        });
      }
      continue;
    }

    if (el.kind === 'coil') {
      if (isSymbolicUniversalAddress(el.device.address)) {
        diagnostics.push({
          errorCode: 'FX5U-UNMAPPED-SYMBOL',
          severity: 'warning',
          message: `Coil "${el.device.address}" uses an unmapped universal symbolic address.`,
          elementId: el.id,
          rungId: rung.id,
          rungNumber: rung.rungNumber,
          deviceAddress: el.device.address,
          suggestedCorrection: 'Map coil to a writable FX5U output or internal relay (Y0, M0, L0, F0).',
        });
        continue;
      }

      const parsed = parseFX5UDeviceAddress(el.device.address);
      if (!parsed.valid || !parsed.spec || !parsed.code) {
        diagnostics.push({
          errorCode: parsed.errorCode ?? 'FX5U-COIL-INVALID',
          severity: 'error',
          message: `Coil on Rung ${rung.rungNumber}: ${parsed.errorMessage ?? 'Invalid FX5U coil address.'}`,
          elementId: el.id,
          rungId: rung.id,
          rungNumber: rung.rungNumber,
          deviceAddress: el.device.address,
          suggestedCorrection: parsed.suggestion ?? 'Use a valid writable FX5U output device (Y0, M0, L0).',
        });
        continue;
      }

      // SM402 / read-only SM / X input write guard
      if (!isWritableFX5UDevice(parsed)) {
        const isSm402 = parsed.normalized === 'SM402';
        diagnostics.push({
          errorCode: isSm402 ? 'FX5U-SM402-WRITE-PROHIBITED' : 'FX5U-COIL-READ-ONLY',
          severity: 'error',
          message: isSm402
            ? 'SM402 is a system-managed read-only initial-scan pulse relay and cannot be driven by OUT, SET, or RST.'
            : `Device "${parsed.normalized}" (${parsed.spec.name}) is read-only and cannot be driven by a ${el.coilType} coil.`,
          elementId: el.id,
          rungId: rung.id,
          rungNumber: rung.rungNumber,
          deviceAddress: parsed.normalized,
          instructionMnemonic: el.coilType === 'SET' ? 'SET' : el.coilType === 'RESET' ? 'RST' : 'OUT',
          suggestedCorrection: isSm402
            ? 'Use SM402 only as an input contact (LD SM402) to trigger one-scan initialization.'
            : 'Target a writable bit device such as Y0, M0, L0, or F0.',
          documentationRef: parsed.specialRelay?.documentationRef ?? parsed.spec.documentationRef,
        });
        continue;
      }

      // Word/bit compatibility check on coils (RST permits T, C, D, W, R, Z; OUT/SET require BIT)
      if (el.coilType !== 'RESET' && parsed.spec.bitWordClass !== 'BIT') {
        diagnostics.push({
          errorCode: 'FX5U-COIL-NOT-BIT',
          severity: 'error',
          message: `Coil "${el.coilType}" on "${parsed.normalized}" requires a writable bit device (Y, M, L, F, B).`,
          elementId: el.id,
          rungId: rung.id,
          rungNumber: rung.rungNumber,
          deviceAddress: parsed.normalized,
          suggestedCorrection:
            parsed.code === 'T' || parsed.code === 'C'
              ? `Use a ${parsed.code === 'T' ? 'Timer (OUT T)' : 'Counter (OUT C)'} instruction with a preset value, or RST ${parsed.normalized} to reset.`
              : 'Use a writable bit device (Y, M, L, F, B).',
          documentationRef: 'JY997D55701 — Basic Output Instructions',
        });
      }

      // Advisory warning when driving a non-latched NORMAL coil solely from SM402 (1-scan pulse)
      if (hasSm402Contact && el.coilType === 'NORMAL') {
        diagnostics.push({
          errorCode: 'FX5U-SM402-NONLATCH-COIL',
          severity: 'warning',
          message: `Rung ${rung.rungNumber} uses SM402 (ON for scan 1 only) to drive non-latched OUT coil "${parsed.normalized}". It will turn OFF automatically on scan 2.`,
          elementId: el.id,
          rungId: rung.id,
          rungNumber: rung.rungNumber,
          deviceAddress: parsed.normalized,
          suggestedCorrection:
            'Use SET/RST or MOV for first-scan initialization, or use SM400 if continuously ON behavior is intended.',
          documentationRef: 'JY997D55401 — SM402 (After RUN, ON for 1 scan only)',
        });
      }
      continue;
    }

    // ---------------- INSTRUCTION ELEMENT ----------------
    const spec = findFX5UInstruction(el.opcode);
    if (!spec) {
      diagnostics.push({
        errorCode: 'FX5U-INST-UNSUPPORTED',
        severity: 'error',
        message: `Instruction "${el.opcode}" (${el.category}) is not supported by the verified Mitsubishi FX5U adapter catalogue.`,
        elementId: el.id,
        rungId: rung.id,
        rungNumber: rung.rungNumber,
        instructionMnemonic: el.opcode,
        suggestedCorrection:
          'Replace with a verified FX5U instruction (OUT T, OUT C, MOV, DMOV, FMOV, BMOV, XCH, ADD, SUB, MUL, DIV, INC, DEC, LD=/LD>/LD<, SFTL, SFTR) or review GX Works3 manual JY997D55701.',
        documentationRef: 'JY997D55701 — Supported Instruction List',
      });
      continue;
    }

    const resolvedOperands = resolveInstructionOperandsForValidation(el, spec);
    const minOps = spec.minOperands ?? spec.operandCount;
    const maxOps = spec.maxOperands ?? spec.operandCount;

    if (resolvedOperands.length < minOps || resolvedOperands.length > maxOps) {
      diagnostics.push({
        errorCode: 'FX5U-INST-OPERAND-COUNT',
        severity: 'error',
        message: `${spec.mnemonic} expects ${minOps === maxOps ? minOps : `${minOps}–${maxOps}`} operand(s), but found ${resolvedOperands.length}.`,
        elementId: el.id,
        rungId: rung.id,
        rungNumber: rung.rungNumber,
        instructionMnemonic: spec.mnemonic,
        suggestedCorrection: `Supply operands: ${spec.operands.map((o) => o.name).join(', ')}.`,
        documentationRef: spec.documentationRef,
      });
      continue;
    }

    const parsedOps: ParsedFX5UDevice[] = [];
    for (let i = 0; i < resolvedOperands.length; i++) {
      const rule = spec.operands[Math.min(i, spec.operands.length - 1)];
      const rawAddr = resolvedOperands[i].address;
      if (isSymbolicUniversalAddress(rawAddr)) {
        diagnostics.push({
          errorCode: 'FX5U-UNMAPPED-SYMBOL',
          severity: 'warning',
          message: `${spec.mnemonic} operand "${rule.name}" uses unmapped symbolic address "${rawAddr}".`,
          elementId: el.id,
          rungId: rung.id,
          rungNumber: rung.rungNumber,
          deviceAddress: rawAddr,
          instructionMnemonic: spec.mnemonic,
          suggestedCorrection: `Map "${rawAddr}" to a valid FX5U device (${rule.allowedDevices.join(', ')}).`,
        });
        parsedOps.push(parseFX5UDeviceAddress(rawAddr));
        continue;
      }

      const parsedOp = parseFX5UDeviceAddress(rawAddr);
      parsedOps.push(parsedOp);
      diagnostics.push(...validateSingleOperand(parsedOp, rule, spec, rung, el));
    }

    // Specific instruction rules: DIV division-by-zero protection
    if (spec.mnemonic === 'DIV' && parsedOps.length >= 2) {
      const divisor = parsedOps[1];
      if (divisor.valid && (divisor.code === 'K' || divisor.code === 'H') && divisor.numericValue === 0) {
        diagnostics.push({
          errorCode: 'FX5U-DIV-BY-ZERO-CONST',
          severity: 'error',
          message: `DIV instruction on Rung ${rung.rungNumber} divides by constant zero (${divisor.normalized}), causing an FX5U CPU operation error (SM0/SD0).`,
          elementId: el.id,
          rungId: rung.id,
          rungNumber: rung.rungNumber,
          deviceAddress: divisor.normalized,
          instructionMnemonic: 'DIV',
          suggestedCorrection: 'Change divisor to a non-zero constant or a guarded data register.',
          documentationRef: 'JY997D55701 — Division (/) Operation Error Conditions',
        });
      } else if (divisor.valid && divisor.spec?.bitWordClass === 'WORD') {
        if (!rungHasNonZeroDivisorGuard(rung, divisor.normalized)) {
          diagnostics.push({
            errorCode: 'FX5U-DIV-BY-ZERO-UNGUARDED',
            severity: 'warning',
            message: `DIV instruction divides by register "${divisor.normalized}" without a non-zero comparison guard (e.g., AND<> ${divisor.normalized} K0) on Rung ${rung.rungNumber}.`,
            elementId: el.id,
            rungId: rung.id,
            rungNumber: rung.rungNumber,
            deviceAddress: divisor.normalized,
            instructionMnemonic: 'DIV',
            suggestedCorrection: `Add a comparison contact "AND<> ${divisor.normalized} K0" (or "LD<> ${divisor.normalized} K0") before DIV to prevent FX5U runtime operation error when ${divisor.normalized} = 0.`,
            documentationRef: 'JY997D55701 — Division (/) Zero-Divisor Protection',
          });
        }
      }
    }

    // Specific instruction rules: SFTL / SFTR (n2 <= n1)
    if ((spec.mnemonic === 'SFTL' || spec.mnemonic === 'SFTR') && parsedOps.length === 4) {
      const n1 = parsedOps[2];
      const n2 = parsedOps[3];
      if (
        n1.valid &&
        n2.valid &&
        n1.numericValue !== undefined &&
        n2.numericValue !== undefined &&
        n2.numericValue > n1.numericValue
      ) {
        diagnostics.push({
          errorCode: 'FX5U-SHIFT-COUNT-EXCEEDS-LEN',
          severity: 'error',
          message: `${spec.mnemonic} shift count n2 (${n2.normalized}) exceeds shift register length n1 (${n1.normalized}).`,
          elementId: el.id,
          rungId: rung.id,
          rungNumber: rung.rungNumber,
          instructionMnemonic: spec.mnemonic,
          suggestedCorrection: `Ensure shift count n2 <= n1 (currently ${n2.numericValue} > ${n1.numericValue}).`,
          documentationRef: spec.documentationRef,
        });
      }
    }
  }

  return diagnostics;
}

/**
 * Runs complete Mitsubishi FX5U manufacturer-specific validation across an entire PLCProject.
 */
export function validateFX5UProject(
  project: PLCProject,
  cpuModel: FX5UCpuModel = 'FX5U-32MR/ES'
): FX5UValidationResult {
  const diagnostics: FX5UValidationDiagnostic[] = [];
  const unsupportedInstructions: FX5UValidationResult['unsupportedInstructions'] = [];

  // Track double-coil OUT assignments across the program
  const outCoilMap = new Map<string, Array<{ rungId: string; rungNumber: number; elementId: string }>>();

  for (const program of project.programs ?? []) {
    for (const network of program?.networks ?? []) {
      for (const rung of network?.rungs ?? []) {
        if (!rung || !Array.isArray(rung.elements)) continue;
        const rungDiags = validateFX5URung(rung, cpuModel);
        diagnostics.push(...rungDiags);

        for (const d of rungDiags) {
          if (d.errorCode === 'FX5U-INST-UNSUPPORTED' && d.elementId && d.instructionMnemonic) {
            unsupportedInstructions.push({
              rungId: rung.id,
              rungNumber: rung.rungNumber,
              elementId: d.elementId,
              opcode: d.instructionMnemonic,
              reason: d.message,
            });
          }
        }

        // Collect NORMAL OUT coils for FX5U double-coil detection
        for (const out of rung.outputInstructions ?? []) {
          if (out?.kind === 'coil' && out.coilType === 'NORMAL' && out.device?.address) {
            const addr = out.device.address.trim().toUpperCase();
            if (!isSymbolicUniversalAddress(addr)) {
              const list = outCoilMap.get(addr) ?? [];
              list.push({ rungId: rung.id, rungNumber: rung.rungNumber, elementId: out.id });
              outCoilMap.set(addr, list);
            }
          }
        }
      }
    }
  }

  for (const [addr, refs] of outCoilMap.entries()) {
    if (refs.length > 1) {
      for (const ref of refs) {
        diagnostics.push({
          errorCode: 'FX5U-DOUBLE-COIL',
          severity: 'warning',
          message: `Double-coil conflict: OUT ${addr} is driven on multiple rungs (${refs.map((r) => `R${r.rungNumber}`).join(', ')}). Only the last executed rung determines the final coil state.`,
          elementId: ref.elementId,
          rungId: ref.rungId,
          rungNumber: ref.rungNumber,
          deviceAddress: addr,
          instructionMnemonic: 'OUT',
          suggestedCorrection: `Combine drive conditions into a single rung for OUT ${addr}, or use SET/RST pairs intentionally.`,
          documentationRef: 'JY997D55701 — Double Coil Programming Caution',
        });
      }
    }
  }

  // Always include honest GX Works3 compatibility notice as informational note
  diagnostics.push({
    errorCode: 'FX5U-VERIFY-NOTICE',
    severity: 'info',
    message: `PLC GENIUS FX5U adapter validation (${cpuModel}) completed. This is internal rule validation and has not been compiled in official Mitsubishi GX Works3 software.`,
    suggestedCorrection: 'Verify all parameters, I/O assignments, and safety interlocks in official GX Works3 before commissioning hardware.',
    documentationRef: 'GX Works3 Operating Manual (SH-081215ENG)',
  });

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const infoCount = diagnostics.filter((d) => d.severity === 'info').length;

  return {
    valid: errorCount === 0,
    cpuModel,
    checkedAt: new Date().toISOString(),
    errorCount,
    warningCount,
    infoCount,
    diagnostics,
    unsupportedInstructions,
  };
}
