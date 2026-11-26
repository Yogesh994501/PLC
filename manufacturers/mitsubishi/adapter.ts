import type { PLCProject } from '../../packages/shared-types/src/index.ts';
import type {
  ManufacturerDeviceRule,
  ManufacturerInstructionSpec,
  ManufacturerValidationResult,
  ParsedManufacturerAddress,
  UniversalManufacturerAdapter,
} from '../core/types.ts';
import {
  compileProjectToMitsubishiIR,
  FX5U_DEVICE_CATALOGUE,
  FX5U_INSTRUCTION_CATALOGUE,
  parseFX5UDeviceAddress,
  validateFX5UProject,
} from './fx5u/index.ts';
import type { FX5UCpuModel } from './shared/types.ts';

const FX5U_DEVICE_RULES: ManufacturerDeviceRule[] = Object.values(FX5U_DEVICE_CATALOGUE).map(
  (spec) => ({
    code: spec.code,
    name: spec.name,
    universalFamily: spec.universalFamily,
    syntaxExample: spec.exampleAddresses.slice(0, 4).join(', '),
    addressPattern: spec.addressPattern,
    radix: spec.radix === 'octal' ? 'octal' : spec.radix === 'hexadecimal' ? 'hex' : 'decimal',
    defaultDataType: spec.defaultDataType,
    accessMode:
      spec.accessMode === 'READ_ONLY'
        ? 'READ_ONLY'
        : spec.accessMode === 'SYSTEM_MOSTLY_RO'
          ? 'SYSTEM_RO'
          : 'READ_WRITE',
    notes: spec.genericRuleNotes,
    documentationRef: spec.documentationRef,
  })
);

function mapFx5uGroupToCategory(group: string): 'TIMER' | 'COUNTER' | 'COMPARE' | 'ARITHMETIC' | 'MOVE' | 'FUNCTION_BLOCK' {
  switch (group) {
    case 'TIMER':
      return 'TIMER';
    case 'COUNTER':
      return 'COUNTER';
    case 'COMPARISON':
      return 'COMPARE';
    case 'ARITHMETIC':
      return 'ARITHMETIC';
    case 'DATA_OPERATION':
      return 'MOVE';
    default:
      return 'FUNCTION_BLOCK';
  }
}

const FX5U_INSTRUCTIONS: ManufacturerInstructionSpec[] = Object.values(
  FX5U_INSTRUCTION_CATALOGUE
).map((inst) => ({
  universalOpcode: inst.universalMapping?.universalOpcode ?? inst.mnemonic,
  vendorMnemonic: inst.mnemonic,
  category: inst.universalMapping?.instructionCategory ?? mapFx5uGroupToCategory(inst.group),
  name: `${inst.mnemonic} — ${inst.group.replace('_', ' ')}`,
  description: inst.description,
  supported: true,
  semanticDifferenceNote: inst.universalMapping?.mappingNotes ?? inst.executionBehavior,
  supportedFamilies: ['melsec-iq-f-fx5u'],
  documentationRef: inst.documentationRef,
}));

/**
 * Reference Manufacturer Implementation (Phase 5 wrapped into Phase 8 Universal Adapter Interface).
 */
export const mitsubishiAdapter: UniversalManufacturerAdapter = {
  id: 'mitsubishi',
  name: 'Mitsubishi Electric',
  shortName: 'Mitsubishi',
  engineeringSoftware: 'GX Works3',
  status: 'TESTED',
  priorityTier: 1,
  summary:
    'Reference implementation for MELSEC iQ-F FX5U with octal X/Y addressing, GX Works3 IL compilation, validation, simulator semantics, and structured export.',
  families: [
    {
      id: 'melsec-iq-f-fx5u',
      name: 'MELSEC iQ-F (FX5U / FX5UC)',
      description: 'Compact high-speed PLC series engineered in Mitsubishi GX Works3.',
      engineeringSoftware: 'GX Works3',
      programmingStyle: 'DEVICE_BASED',
      status: 'TESTED',
      models: [
        {
          id: 'FX5U-32MR/ES',
          familyId: 'melsec-iq-f-fx5u',
          name: 'FX5U-32MR/ES',
          description: '32-point CPU (16 DI X0–X17 octal, 16 DO relay Y0–Y17 octal, 64K steps).',
          builtInInputs: 16,
          builtInOutputs: 16,
          maxIO: 256,
          defaultFirmware: 'V1.280',
          firmwareVersions: [
            {
              version: 'V1.280',
              releaseNotes: 'Current MELSEC iQ-F FX5U firmware supporting standard ladder & ST.',
              supportedFeatures: ['LD/LDI/LDP/LDF', 'OUT/SET/RST', 'TON/ST/CTU', 'CMP/MOV/ADD/SUB/MUL/DIV'],
              limitations: ['No native basic TOF coil instruction', 'Native binary .gx3 files not emitted directly'],
            },
          ],
          status: 'TESTED',
          limitations: ['Built-in terminals cover X0–X17 and Y0–Y17; higher addresses require expansion modules.'],
        },
        {
          id: 'FX5U-32MT/ES',
          familyId: 'melsec-iq-f-fx5u',
          name: 'FX5U-32MT/ES',
          description: '32-point CPU (16 DI X0–X17 octal, 16 DO transistor sink Y0–Y17 octal, 64K steps).',
          builtInInputs: 16,
          builtInOutputs: 16,
          maxIO: 256,
          defaultFirmware: 'V1.280',
          firmwareVersions: [
            {
              version: 'V1.280',
              releaseNotes: 'MELSEC iQ-F FX5U transistor-output 32-point firmware.',
              supportedFeatures: ['LD/LDI/LDP/LDF', 'OUT/SET/RST', 'TON/ST/CTU', 'CMP/MOV/ADD/SUB/MUL/DIV'],
              limitations: ['No native basic TOF coil instruction', 'Native binary .gx3 files not emitted directly'],
            },
          ],
          status: 'TESTED',
          limitations: ['Built-in terminals cover X0–X17 and Y0–Y17; higher addresses require expansion modules.'],
        },
        {
          id: 'FX5UC-32MT/D',
          familyId: 'melsec-iq-f-fx5u',
          name: 'FX5UC-32MT/D',
          description: '32-point compact FX5UC CPU (16 DI X0–X17 octal, 16 DO transistor sink Y0–Y17 octal, 24V DC).',
          builtInInputs: 16,
          builtInOutputs: 16,
          maxIO: 256,
          defaultFirmware: 'V1.280',
          firmwareVersions: [
            {
              version: 'V1.280',
              releaseNotes: 'MELSEC iQ-F FX5UC compact series firmware.',
              supportedFeatures: ['LD/LDI/LDP/LDF', 'OUT/SET/RST', 'TON/ST/CTU', 'CMP/MOV/ADD/SUB/MUL/DIV'],
              limitations: ['No native basic TOF coil instruction', 'Uses connector-type I/O wiring (FX5UC)'],
            },
          ],
          status: 'TESTED',
          limitations: ['Built-in terminals cover X0–X17 and Y0–Y17; higher addresses require FX5UC extension modules.'],
        },
        {
          id: 'FX5U-64MR/ES',
          familyId: 'melsec-iq-f-fx5u',
          name: 'FX5U-64MR/ES',
          description: '64-point CPU (32 DI X0–X37 octal, 32 DO relay Y0–Y37 octal).',
          builtInInputs: 32,
          builtInOutputs: 32,
          maxIO: 256,
          defaultFirmware: 'V1.280',
          firmwareVersions: [
            {
              version: 'V1.280',
              releaseNotes: 'MELSEC iQ-F FX5U 64-point model.',
              supportedFeatures: ['LD/LDI/LDP/LDF', 'OUT/SET/RST', 'TON/ST/CTU', 'CMP/MOV/ADD/SUB/MUL/DIV'],
              limitations: ['No native basic TOF coil instruction'],
            },
          ],
          status: 'TESTED',
          limitations: ['Verify expansion module I/O allocation in GX Works3 Module Configuration.'],
        },
        {
          id: 'FX5U-80MR/ES',
          familyId: 'melsec-iq-f-fx5u',
          name: 'FX5U-80MR/ES',
          description: '80-point CPU (40 DI X0–X47 octal, 40 DO relay Y0–Y47 octal).',
          builtInInputs: 40,
          builtInOutputs: 40,
          maxIO: 256,
          defaultFirmware: 'V1.280',
          firmwareVersions: [
            {
              version: 'V1.280',
              releaseNotes: 'MELSEC iQ-F FX5U 80-point model.',
              supportedFeatures: ['LD/LDI/LDP/LDF', 'OUT/SET/RST', 'TON/ST/CTU', 'CMP/MOV/ADD/SUB/MUL/DIV'],
              limitations: ['No native basic TOF coil instruction'],
            },
          ],
          status: 'TESTED',
          limitations: ['Native binary .gx3 archives are not generated directly.'],
        },
      ],
    },
  ],
  capabilities: {
    addressParsing: 'FULL',
    validation: 'FULL',
    instructionMapping: 'FULL',
    compilationPreview: 'FULL',
    rendererConvention: 'FULL',
    simulation: 'FULL',
    importSupport: 'PARTIAL',
    exportSupport: 'PARTIAL',
    aiPromptConstraints: 'FULL',
    conversionSupport: 'FULL',
  },
  deviceCatalogue: FX5U_DEVICE_RULES,
  instructionCatalogue: FX5U_INSTRUCTIONS,
  rendererConfig: {
    modeId: 'mitsubishi',
    implemented: true,
    displayName: 'Mitsubishi GX Works3',
    railAccentColor: '#1E40AF',
    coilNotation: 'PARENTHESES',
    addressPlacement: 'ABOVE_SYMBOL',
    timerBoxLabel: 'OUT T<n> K<val>',
    counterBoxLabel: 'OUT C<n> K<val>',
    notes: 'GX Works3-inspired engineering diagram with octal X/Y device notation and 100 ms K-preset timers.',
  },
  simulatorSemantics: {
    capabilityLevel: 'FULL',
    defaultTimerBaseMs: 100,
    supportsNativeTON: true,
    supportsNativeTOF: false,
    supportsNativeRTO: true,
    supportsEdgeSensitiveCTU: true,
    addressingModel: 'FX5U_OCTAL',
    notes:
      'Executes FX5U octal X/Y, M/L/F relays, SM400–SM412 special relays, 100 ms T timers, ST retentive timers, edge-sensitive C counters, D/R registers, and arithmetic/comparison instructions.',
    unsupportedNotes: [
      'FX5U has no native basic TOF coil; TOF emits a diagnostic instead of faking FX5U behavior.',
      'Link/index devices (Z, B, W, SB, SW) and high-speed interrupt counters are not simulated.',
    ],
  },
  unsupportedFeatureWarnings: [
    'Binary GX Works3 .gx3 archives cannot be emitted directly; use structured IL + CSV + JSON export.',
    'Not verified inside official Mitsubishi GX Works3 hardware compiler — review before commissioning.',
  ],
  documentationLinks: [
    {
      title: 'MELSEC iQ-F FX5 User\'s Manual (Application)',
      documentCode: 'JY997D55401',
      scope: 'FX5U device memory allocation, octal X/Y, SM special relays',
    },
    {
      title: 'MELSEC iQ-F FX5 Programming Manual (Instructions)',
      documentCode: 'JY997D55701',
      scope: 'FX5U ladder instructions, timers, counters, and operand rules',
    },
  ],
  aiAddressingPrompt:
    'Mitsubishi Electric MELSEC iQ-F FX5U (GX Works3): Inputs X0..X7, X10..X17 (STRICTLY OCTAL — NEVER X8/X9!), Outputs Y0..Y7, Y10..Y17 (STRICTLY OCTAL — NEVER Y8/Y9!), Internal Relays M0..M7679, Latch L0..L7679, Special Relays SM400 (Always ON), SM402 (First Scan), SM412 (1s Clock), Timers T0..T511 (100ms K-presets, e.g., K50 = 5.0s), Retentive ST0..ST15, Counters C0..C255, Data Registers D0..D7999, Constants K (dec) / H (hex).',

  parseAddress(address: string): ParsedManufacturerAddress {
    const res = parseFX5UDeviceAddress(address);
    return {
      valid: res.valid,
      raw: res.raw,
      normalized: res.normalized,
      deviceCode: res.code,
      universalFamily: res.spec?.universalFamily,
      dataType: res.spec?.defaultDataType,
      numericIndex: res.numericValue,
      isReadOnly:
        res.code === 'X' || res.code === 'SM' || res.code === 'K' || res.code === 'H',
      errorCode: res.errorCode,
      errorMessage: res.errorMessage,
      suggestion: res.suggestion,
    };
  },

  validateProject(project: PLCProject, options?: { cpuModel?: string }): ManufacturerValidationResult {
    const cpuModel = (options?.cpuModel || project.plcModel || 'FX5U-32MR/ES') as FX5UCpuModel;
    const fx5u = validateFX5UProject(project, cpuModel);
    return {
      valid: fx5u.valid,
      manufacturer: 'mitsubishi',
      cpuModel,
      checkedAt: fx5u.checkedAt,
      errorCount: fx5u.errorCount,
      warningCount: fx5u.warningCount,
      infoCount: fx5u.infoCount,
      issues: fx5u.diagnostics.map((d) => ({
        errorCode: d.errorCode,
        severity: d.severity,
        definiteFailure: d.severity === 'error',
        message: d.message,
        rungId: d.rungId,
        elementId: d.elementId,
        deviceAddress: d.deviceAddress,
        suggestion: d.suggestedCorrection,
        documentationRef: d.documentationRef,
      })),
    };
  },

  compilePreview(project: PLCProject, options?: { cpuModel?: string }) {
    const cpuModel = (options?.cpuModel || project.plcModel || 'FX5U-32MR/ES') as FX5UCpuModel;
    const ir = compileProjectToMitsubishiIR(project, undefined, cpuModel);
    const ilText = ir.steps
      .map(
        (s) =>
          `${String(s.stepNumber).padStart(4, '0')}  ${s.instruction.padEnd(7, ' ')} ${s.operandText}${
            s.comment ? `  ; ${s.comment}` : ''
          }`
      )
      .join('\n');
    return {
      format: 'Mitsubishi FX5U Instruction List (IL)',
      text: ilText,
      warnings: ir.warnings,
    };
  },
};
