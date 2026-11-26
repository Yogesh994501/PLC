import type {
  ExtractedIOItem,
  IOValidationIssue,
  RequirementAnalysis,
  StructuredLadderBlueprint,
} from '../schemas/index.ts';
import type { ManufacturerIdentifier as ManufacturerId } from '../../../../../packages/shared-types/src/index.ts';
import {
  findFX5UInstruction,
  isWritableFX5UDevice,
  parseFX5UDeviceAddress,
} from '../../../../../manufacturers/mitsubishi/index.ts';
import { manufacturerRegistry } from '../../../../../manufacturers/core/index.ts';

export const MANDATORY_AI_SAFETY_DISCLAIMER =
  'AI-GENERATED EDUCATIONAL LADDER LOGIC — NOT A CERTIFIED SAFETY FUNCTION. Standard PLC logic must never replace hardwired safety relays or safety PLCs (ISO 13849 / IEC 62061). Qualified engineering review, I/O verification, and official vendor testing are mandatory before commissioning physical equipment.';

export const MANDATORY_GX3_HONESTY_NOTICE =
  'Generated Mitsubishi FX5U logic follows documented GX Works3 conventions (JY997D55401 / JY997D55701) and has NOT been compiled or verified inside official Mitsubishi Electric GX Works3 software.';

/**
 * Validates user-edited or AI-extracted I/O assignments for duplicate addresses,
 * invalid Mitsubishi FX5U octal/radix syntax, read-only output collisions, and bit/word mismatches.
 */
export function validateIOAssignments(
  ioTable: ExtractedIOItem[],
  manufacturer: ManufacturerId
): IOValidationIssue[] {
  const issues: IOValidationIssue[] = [];
  const addressSeen = new Map<string, ExtractedIOItem[]>();
  const symbolSeen = new Map<string, ExtractedIOItem[]>();

  for (const item of ioTable) {
    const normAddr = item.suggestedAddress.trim().toUpperCase();
    const normSym = item.symbol.trim().toUpperCase();

    if (!normAddr) {
      issues.push({
        itemId: item.id,
        symbol: item.symbol,
        severity: 'error',
        code: 'AI-IO-MISSING-ADDRESS',
        message: `I/O entry "${item.symbol}" is missing a device address.`,
        suggestion: 'Assign a valid device address before confirming I/O mapping.',
      });
      continue;
    }

    const addrList = addressSeen.get(normAddr) ?? [];
    addrList.push(item);
    addressSeen.set(normAddr, addrList);

    const symList = symbolSeen.get(normSym) ?? [];
    symList.push(item);
    symbolSeen.set(normSym, symList);

    if (manufacturer === 'mitsubishi') {
      const parsed = parseFX5UDeviceAddress(normAddr);
      if (!parsed.valid || !parsed.spec || !parsed.code) {
        issues.push({
          itemId: item.id,
          symbol: item.symbol,
          address: normAddr,
          severity: 'error',
          code: parsed.errorCode ?? 'AI-IO-INVALID-FX5U-ADDR',
          message: `Invalid Mitsubishi FX5U address "${normAddr}" for ${item.symbol}: ${parsed.errorMessage ?? 'Syntax error.'}`,
          suggestion:
            parsed.suggestion ?? 'Use documented FX5U addressing (e.g., X0–X1777 octal, Y0–Y1777 octal, M0, T0, C0, D0).',
        });
        continue;
      }

      // Check device type matches assigned I/O role
      if (item.ioType === 'OUTPUT' && !isWritableFX5UDevice(parsed)) {
        issues.push({
          itemId: item.id,
          symbol: item.symbol,
          address: normAddr,
          severity: 'error',
          code: 'AI-IO-READONLY-OUTPUT',
          message: `Output "${item.symbol}" cannot be assigned to read-only FX5U device "${normAddr}" (${parsed.spec.name}).`,
          suggestion: 'Assign physical outputs to writable Y devices (e.g., Y0, Y1) or internal relays (M0).',
        });
      }

      if (item.ioType === 'INPUT' && parsed.code !== 'X' && parsed.code !== 'SM' && parsed.code !== 'M') {
        issues.push({
          itemId: item.id,
          symbol: item.symbol,
          address: normAddr,
          severity: 'warning',
          code: 'AI-IO-UNUSUAL-INPUT-FAMILY',
          message: `Input "${item.symbol}" is mapped to ${parsed.code} (${parsed.spec.name}) rather than an FX5U input (X) or relay (M/SM).`,
          suggestion: 'Confirm whether this signal comes from a physical X input or an HMI/internal bit.',
        });
      }

      if (item.ioType === 'TIMER' && parsed.code !== 'T') {
        issues.push({
          itemId: item.id,
          symbol: item.symbol,
          address: normAddr,
          severity: 'error',
          code: 'AI-IO-TIMER-FAMILY-MISMATCH',
          message: `Timer "${item.symbol}" must use an FX5U T device (e.g. T0), not "${normAddr}".`,
          suggestion: 'Change address to T0–T511.',
        });
      }

      if (item.ioType === 'COUNTER' && parsed.code !== 'C') {
        issues.push({
          itemId: item.id,
          symbol: item.symbol,
          address: normAddr,
          severity: 'error',
          code: 'AI-IO-COUNTER-FAMILY-MISMATCH',
          message: `Counter "${item.symbol}" must use an FX5U C device (e.g. C0), not "${normAddr}".`,
          suggestion: 'Change address to C0–C255.',
        });
      }

      if (
        item.ioType === 'DATA_REGISTER' &&
        !['D', 'W', 'R', 'Z'].includes(parsed.code)
      ) {
        issues.push({
          itemId: item.id,
          symbol: item.symbol,
          address: normAddr,
          severity: 'error',
          code: 'AI-IO-REGISTER-FAMILY-MISMATCH',
          message: `Data register "${item.symbol}" must use a word register (D, W, R, or Z), not "${normAddr}".`,
          suggestion: 'Assign a data register such as D0–D7999.',
        });
      }
    } else if (manufacturer !== 'universal') {
      const adapter = manufacturerRegistry.getAdapter(manufacturer);
      if (adapter && adapter.capabilities.addressParsing !== 'UNSUPPORTED') {
        const parsed = adapter.parseAddress(item.suggestedAddress);
        if (!parsed.valid) {
          issues.push({
            itemId: item.id,
            symbol: item.symbol,
            address: item.suggestedAddress,
            severity: 'error',
            code: parsed.errorCode ?? 'AI-IO-INVALID-MFG-ADDR',
            message: `Invalid ${adapter.name} address "${item.suggestedAddress}" for ${item.symbol}: ${parsed.errorMessage ?? 'Syntax error.'}`,
            suggestion: parsed.suggestion ?? `Use documented ${adapter.name} addressing.`,
          });
        } else if (item.ioType === 'OUTPUT' && parsed.isReadOnly) {
          issues.push({
            itemId: item.id,
            symbol: item.symbol,
            address: item.suggestedAddress,
            severity: 'error',
            code: 'AI-IO-READONLY-OUTPUT',
            message: `Output "${item.symbol}" cannot be assigned to read-only ${adapter.name} address "${item.suggestedAddress}".`,
            suggestion: `Assign a writable output or memory address for ${adapter.name}.`,
          });
        }
      }
    }
  }

  // Flag duplicate device addresses
  for (const [addr, items] of addressSeen.entries()) {
    if (items.length > 1) {
      for (const item of items) {
        issues.push({
          itemId: item.id,
          symbol: item.symbol,
          address: addr,
          severity: 'error',
          code: 'AI-IO-DUPLICATE-ADDRESS',
          message: `Duplicate device address "${addr}" is assigned to multiple symbols (${items.map((x) => x.symbol).join(', ')}).`,
          suggestion: `Assign a unique address to "${item.symbol}" so no two signals collide.`,
        });
      }
    }
  }

  // Flag duplicate symbols
  for (const [sym, items] of symbolSeen.entries()) {
    if (items.length > 1) {
      for (const item of items) {
        issues.push({
          itemId: item.id,
          symbol: item.symbol,
          address: item.suggestedAddress,
          severity: 'warning',
          code: 'AI-IO-DUPLICATE-SYMBOL',
          message: `Duplicate symbol name "${sym}" appears on multiple I/O rows.`,
          suggestion: 'Give each I/O signal a distinct engineering tag name.',
        });
      }
    }
  }

  return issues;
}

/**
 * Deterministic safety/ambiguity detector that ensures critical engineering clarification questions
 * are never skipped even if an LLM omits them.
 */
export function enforceClarificationSafetyChecks(
  requirementText: string,
  analysis: RequirementAnalysis,
  answeredIds: Set<string>
): RequirementAnalysis {
  const lower = requirementText.toLowerCase();
  const existingQuestions = [...analysis.clarificationQuestions];
  const existingCategories = new Set(existingQuestions.map((q) => q.category));

  const mentionsStop =
    lower.includes('stop') ||
    lower.includes('e-stop') ||
    lower.includes('emergency') ||
    lower.includes('pump') ||
    lower.includes('motor');
  const specifiesStopWiring =
    lower.includes('normally closed') ||
    lower.includes('normally open') ||
    lower.includes('nc stop') ||
    lower.includes('no stop') ||
    lower.includes('fail-safe nc');

  if (mentionsStop && !specifiesStopWiring && !existingCategories.has('WIRING_POLARITY')) {
    existingQuestions.unshift({
      id: 'clarify_stop_polarity',
      category: 'WIRING_POLARITY',
      question: 'Is the physical Stop pushbutton wired as Normally Closed (NC, fail-safe) or Normally Open (NO)?',
      whyItMatters:
        'Physical NC vs NO wiring determines whether the ladder stop contact must be NO (for fail-safe NC wired field button) or NC (for NO field button). Never assume stop-button wiring.',
      required: true,
      suggestedOptions: [
        'Wired NC (fail-safe — PLC uses NO contact for stop)',
        'Wired NO (PLC uses NC contact for stop)',
      ],
    });
  }

  const mentionsSensors =
    lower.includes('sensor') ||
    lower.includes('level') ||
    lower.includes('low') ||
    lower.includes('high') ||
    lower.includes('full') ||
    lower.includes('switch');
  const specifiesSensorPolarity =
    lower.includes('active-high') ||
    lower.includes('active high') ||
    lower.includes('active-low') ||
    lower.includes('active low') ||
    lower.includes('npn') ||
    lower.includes('pnp');

  if (mentionsSensors && !specifiesSensorPolarity && !existingCategories.has('SENSOR_CONFLICT')) {
    existingQuestions.push({
      id: 'clarify_sensor_polarity',
      category: 'SENSOR_CONFLICT',
      question: 'Are the level/process sensors active-high (ON when triggered) or active-low (OFF when triggered), and what should happen if contradictory sensors activate simultaneously?',
      whyItMatters:
        'Sensor polarity cannot be guessed without risking inverted control logic or pump dry-run/overflow faults.',
      required: true,
      suggestedOptions: [
        'Active-high (ON when triggered); fault & stop output if conflicting sensors are both ON',
        'Active-low (fail-safe OFF when triggered); fault & stop output on conflict',
      ],
    });
  }

  const mentionsMotorOrPump = lower.includes('motor') || lower.includes('pump') || lower.includes('conveyor');
  const specifiesPowerRecovery =
    lower.includes('power failure') ||
    lower.includes('power loss') ||
    lower.includes('auto restart') ||
    lower.includes('manual restart');

  if (mentionsMotorOrPump && !specifiesPowerRecovery && !existingCategories.has('POWER_RECOVERY')) {
    existingQuestions.push({
      id: 'clarify_power_recovery',
      category: 'POWER_RECOVERY',
      question: 'After a PLC power failure or STOP-to-RUN transition, should the equipment remain stopped until manual Start is pressed?',
      whyItMatters:
        'Automatic restart after power restoration can create unexpected machinery movement hazards.',
      required: false,
      suggestedOptions: [
        'Require manual Start after power recovery (safer default)',
        'Resume automatic mode after SM402 initialization check',
      ],
    });
  }

  // Mark answered status
  const mergedQuestions = existingQuestions.map((q) => ({
    ...q,
    required: q.required,
  }));

  const unansweredRequired = mergedQuestions.filter(
    (q) => q.required && !answeredIds.has(q.id) && !(q.answer && q.answer.trim())
  );

  const safetySet = new Set(analysis.safetyConsiderations);
  safetySet.add(
    'Hardwired emergency stops, motor overload protection, and safety interlocks must be implemented outside ordinary PLC ladder logic.'
  );
  safetySet.add(
    'Suggested I/O addresses are illustrative placeholders only — verify physical terminal wiring before downloading to any PLC.'
  );

  return {
    ...analysis,
    clarificationQuestions: mergedQuestions,
    safetyConsiderations: Array.from(safetySet),
    readyForGeneration: unansweredRequired.length === 0,
    educationalDisclaimer: MANDATORY_AI_SAFETY_DISCLAIMER,
  };
}

/**
 * Inspects a StructuredLadderBlueprint for any instructions not supported by the target manufacturer adapter.
 */
export function detectUnsupportedBlueprintInstructions(
  blueprint: StructuredLadderBlueprint
): string[] {
  const unsupported = new Set<string>(blueprint.unsupportedRequestedFeatures ?? []);

  if (blueprint.manufacturer === 'mitsubishi') {
    for (const rung of Array.isArray(blueprint.rungs) ? blueprint.rungs : []) {
      for (const step of Array.isArray(rung?.inputSteps) ? rung.inputSteps : []) {
        if (!step || typeof step !== 'object') continue;
        if (step.kind === 'compare') {
          const opcode = typeof step.opcode === 'string' ? step.opcode.trim() : '';
          if (opcode && !findFX5UInstruction(opcode)) {
            unsupported.add(`Rung ${rung.rungNumber}: unsupported FX5U compare instruction "${opcode}"`);
          }
        } else if (step.kind === 'parallel' && Array.isArray(step.branches)) {
          for (const br of step.branches) {
            for (const leaf of Array.isArray(br) ? br : []) {
              if (leaf?.kind === 'compare') {
                const opcode = typeof leaf.opcode === 'string' ? leaf.opcode.trim() : '';
                if (opcode && !findFX5UInstruction(opcode)) {
                  unsupported.add(`Rung ${rung.rungNumber}: unsupported FX5U compare instruction "${opcode}"`);
                }
              }
            }
          }
        }
      }
      for (const out of Array.isArray(rung?.outputs) ? rung.outputs : []) {
        if (out?.kind === 'instruction') {
          const opcode = typeof out.opcode === 'string' ? out.opcode.trim() : '';
          if (opcode && !findFX5UInstruction(opcode)) {
            unsupported.add(
              `Rung ${rung.rungNumber}: unsupported FX5U instruction "${opcode}" (${out.category ?? 'INSTRUCTION'})`
            );
          }
        }
      }
    }
  }

  return Array.from(unsupported);
}
