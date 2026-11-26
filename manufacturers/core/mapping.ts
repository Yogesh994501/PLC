import type {
  InstructionMappingClassification,
  InstructionMappingResult,
  UniversalManufacturerAdapter,
} from './types.ts';

/**
 * Universal Instruction Mapping Engine (Phase 8 & Phase 9).
 * Distinguishes:
 * - DIRECT: identical semantics and operands
 * - REQUIRES_CONVERSION: supported but needs parameter/format conversion (e.g., FX5U K50 -> Siemens T#5000ms)
 * - REQUIRES_OPERANDS: target instruction needs additional explicit operands (e.g., Siemens P_TRIG M-bit or CTU R-pin)
 * - SEMANTIC_DIFFERENCE: equivalent mnemonic exists, but execution semantics differ meaningfully
 * - UNSUPPORTED: instruction cannot be represented faithfully (NEVER silently replaced!)
 */
export function mapInstructionToTarget(
  universalOpcode: string,
  sourceMnemonic: string,
  targetAdapter: UniversalManufacturerAdapter,
  targetFamilyId?: string
): InstructionMappingResult {
  const normOp = universalOpcode.trim().toUpperCase();

  if (targetAdapter.status === 'PLANNED' || targetAdapter.status === 'SCAFFOLDED') {
    return {
      universalOpcode: normOp,
      sourceMnemonic,
      targetManufacturer: targetAdapter.id,
      classification: 'UNSUPPORTED',
      compatible: false,
      explanation: `${targetAdapter.name} adapter is currently ${targetAdapter.status}; instruction mapping is not yet implemented.`,
      conversionError: `Cannot map "${sourceMnemonic}" to ${targetAdapter.name} (${targetAdapter.status}).`,
    };
  }

  const targetSpec = targetAdapter.instructionCatalogue.find(
    (inst) => inst.universalOpcode.toUpperCase() === normOp
  );

  if (!targetSpec || !targetSpec.supported) {
    return {
      universalOpcode: normOp,
      sourceMnemonic,
      targetManufacturer: targetAdapter.id,
      classification: 'UNSUPPORTED',
      compatible: false,
      explanation: `Instruction "${sourceMnemonic}" (${normOp}) has no verified equivalent in ${targetAdapter.name}.`,
      conversionError: `Unsupported instruction "${sourceMnemonic}" on target ${targetAdapter.name}; manual redesign is required.`,
    };
  }

  if (
    targetFamilyId &&
    targetSpec.supportedFamilies.length > 0 &&
    !targetSpec.supportedFamilies.includes(targetFamilyId)
  ) {
    return {
      universalOpcode: normOp,
      sourceMnemonic,
      targetManufacturer: targetAdapter.id,
      targetMnemonic: targetSpec.vendorMnemonic,
      classification: 'UNSUPPORTED',
      compatible: false,
      explanation: `Instruction "${targetSpec.vendorMnemonic}" is not supported on target family "${targetFamilyId}".`,
      conversionError: `Family "${targetFamilyId}" does not support "${normOp}".`,
    };
  }

  let classification: InstructionMappingClassification = 'DIRECT';
  if (targetSpec.requiresAdditionalOperands && targetSpec.requiresAdditionalOperands.length > 0) {
    classification = 'REQUIRES_OPERANDS';
  } else if (targetSpec.requiresConversion) {
    classification = 'REQUIRES_CONVERSION';
  } else if (targetSpec.semanticDifferenceNote) {
    classification = 'SEMANTIC_DIFFERENCE';
  }

  const explanation =
    classification === 'DIRECT'
      ? `Direct mapping: ${sourceMnemonic} -> ${targetSpec.vendorMnemonic} (${targetSpec.name}).`
      : classification === 'REQUIRES_OPERANDS'
        ? `${sourceMnemonic} -> ${targetSpec.vendorMnemonic} requires additional operand(s): ${targetSpec.requiresAdditionalOperands?.join(', ')}.`
        : classification === 'REQUIRES_CONVERSION'
          ? `${sourceMnemonic} -> ${targetSpec.vendorMnemonic} requires parameter/timebase conversion.`
          : `${sourceMnemonic} -> ${targetSpec.vendorMnemonic} has documented semantic differences.`;

  return {
    universalOpcode: normOp,
    sourceMnemonic,
    targetManufacturer: targetAdapter.id,
    targetMnemonic: targetSpec.vendorMnemonic,
    classification,
    compatible: true,
    explanation,
    requiredOperands: targetSpec.requiresAdditionalOperands,
    semanticNotes: targetSpec.semanticDifferenceNote,
  };
}
