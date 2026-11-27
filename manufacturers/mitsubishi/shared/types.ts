import type {
  DeviceFamily,
  LadderNetwork,
  LadderRung,
  PLCProject,
  StructuralSeverity,
  UniversalCoilVariant,
  UniversalContactVariant,
  UniversalDataType,
  UniversalInstructionCategory,
} from '../../../packages/shared-types/src/index.ts';

export type FX5UDeviceCode =
  | 'X'
  | 'Y'
  | 'M'
  | 'L'
  | 'F'
  | 'SM'
  | 'T'
  | 'C'
  | 'D'
  | 'Z'
  | 'B'
  | 'W'
  | 'SB'
  | 'SW'
  | 'R'
  | 'K'
  | 'H';

export type DeviceRadix = 'octal' | 'decimal' | 'hexadecimal';

export type DeviceBitWordClass = 'BIT' | 'WORD' | 'BIT_AND_WORD' | 'CONSTANT';

export type DeviceAccessMode = 'READ_ONLY' | 'READ_WRITE' | 'SYSTEM_MOSTLY_RO';

export type FX5UCpuModel =
  | 'FX5U-32MR/ES'
  | 'FX5U-32MT/ES'
  | 'FX5U-64MR/ES'
  | 'FX5U-80MR/ES'
  | 'FX5UC-32MT/D'
  | 'FX5U_SERIES';

export interface FX5UDeviceSpec {
  code: FX5UDeviceCode;
  name: string;
  universalFamily: DeviceFamily;
  radix: DeviceRadix;
  addressPattern: string;
  exampleAddresses: string[];
  /** Default FX5U CPU parameter range (JY997D55401) */
  defaultMin: number;
  defaultMax: number;
  /** Maximum configurable range via GX Works3 CPU parameters, if parameter-expandable */
  configurableMax?: number;
  /** Whether the range can be customized in GX Works3 CPU Parameters */
  parameterConfigurable: boolean;
  /** Whether negative values are permitted (signed K constants) */
  allowNegative?: boolean;
  bitWordClass: DeviceBitWordClass;
  defaultDataType: UniversalDataType;
  accessMode: DeviceAccessMode;
  supportedCpuModels: FX5UCpuModel[];
  /** Generic FX5U architecture rule vs CPU/firmware-dependent limitation */
  genericRuleNotes: string;
  cpuFirmwareNotes: string;
  specialRestrictions: string[];
  documentationRef: string;
}

export interface SpecialRelayDefinition {
  address: string;
  deviceCode: 'SM';
  number: number;
  name: string;
  category: 'INITIALIZATION' | 'SYSTEM_STATUS' | 'CLOCK' | 'ERROR';
  accessMode: 'READ_ONLY' | 'READ_WRITE';
  initialScanOnly: boolean;
  remainsContinuouslyOn: boolean;
  fx3uLegacyEquivalent?: string;
  behaviorSummary: string;
  differenceFromOrdinaryRelays: string;
  recommendedUsage: string[];
  prohibitedUsage: string[];
  documentationRef: string;
}

export interface ParsedFX5UDevice {
  valid: boolean;
  raw: string;
  normalized: string;
  code?: FX5UDeviceCode;
  numericText?: string;
  numericValue?: number;
  radix?: DeviceRadix;
  indexRegister?: string;
  spec?: FX5UDeviceSpec;
  specialRelay?: SpecialRelayDefinition;
  withinDefaultRange: boolean;
  withinConfigurableRange: boolean;
  errorCode?: string;
  errorMessage?: string;
  suggestion?: string;
}

export type FX5UInstructionGroup =
  | 'BASIC_LOGIC'
  | 'TIMER'
  | 'COUNTER'
  | 'DATA_OPERATION'
  | 'ARITHMETIC'
  | 'COMPARISON'
  | 'BIT_OPERATION';

export type FX5UOperandRole = 'BIT_READ' | 'BIT_WRITE' | 'WORD_READ' | 'WORD_WRITE' | 'TIMER_DEVICE' | 'COUNTER_DEVICE' | 'CONSTANT_OR_WORD' | 'BIT_OR_WORD_RESET';

export interface FX5UOperandRule {
  name: string;
  description: string;
  role: FX5UOperandRole;
  allowedDevices: FX5UDeviceCode[];
  /** Number of consecutive 16-bit registers occupied (e.g. 2 for 32-bit DMOV, MUL product, DIV quotient+remainder) */
  registerFootprint?: 1 | 2;
  minConstant?: number;
  maxConstant?: number;
}

export interface FX5UInstructionSpec {
  mnemonic: string;
  aliases?: string[];
  group: FX5UInstructionGroup;
  description: string;
  operandCount: number;
  minOperands?: number;
  maxOperands?: number;
  operands: FX5UOperandRule[];
  dataWidth: 'BIT' | '16-BIT' | '32-BIT' | 'MIXED';
  supportedCpuFamily: string;
  executionBehavior: string;
  deviceRestrictions: string[];
  /** Mapping to Phase 2 universal ladder model where a clean mapping exists */
  universalMapping?: {
    elementKind: 'contact' | 'coil' | 'instruction';
    contactType?: UniversalContactVariant;
    coilType?: UniversalCoilVariant;
    instructionCategory?: UniversalInstructionCategory;
    universalOpcode?: string;
    mappingNotes: string;
  };
  documentationRef: string;
}

export interface FX5UValidationDiagnostic {
  errorCode: string;
  severity: StructuralSeverity;
  message: string;
  elementId?: string;
  rungId?: string;
  rungNumber?: number;
  deviceAddress?: string;
  instructionMnemonic?: string;
  suggestedCorrection: string;
  documentationRef?: string;
}

export interface FX5UValidationResult {
  valid: boolean;
  cpuModel: FX5UCpuModel;
  checkedAt: string;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  diagnostics: FX5UValidationDiagnostic[];
  unsupportedInstructions: Array<{
    rungId: string;
    rungNumber: number;
    elementId: string;
    opcode: string;
    reason: string;
  }>;
}

export interface MitsubishiILStep {
  stepNumber: number;
  stepSize: number;
  instruction: string;
  operands: string[];
  operandText: string;
  description: string;
  sourceRungId: string;
  sourceRungNumber: number;
  sourceElementId?: string;
  comment?: string;
  unsupported?: boolean;
}

export interface MitsubishiRungIR {
  rungId: string;
  rungNumber: number;
  label: string;
  comment: string;
  enabled: boolean;
  programName?: string;
  networkId?: string;
  networkName?: string;
  startStep: number;
  steps: MitsubishiILStep[];
  warnings: string[];
}

export interface MitsubishiProgramIR {
  manufacturer: 'mitsubishi';
  cpuModel: FX5UCpuModel;
  projectId: string;
  projectName: string;
  programName: string;
  networkName: string;
  networkCount?: number;
  networks?: Array<{
    programId: string;
    programName: string;
    networkId: string;
    networkName: string;
    rungCount: number;
  }>;
  generatedAt: string;
  totalSteps: number;
  rungs: MitsubishiRungIR[];
  steps: MitsubishiILStep[];
  warnings: string[];
}

export type GXWorks3SupportLevel =
  | 'SUPPORTED'
  | 'PARTIAL_REFERENCE_ONLY'
  | 'UNSUPPORTED_PROPRIETARY';

export interface GXWorks3FormatCapability {
  formatId: string;
  formatName: string;
  fileExtension: string;
  supportLevel: GXWorks3SupportLevel;
  canExportHere: boolean;
  verifiedInOfficialGXWorks3: boolean;
  summary: string;
  limitations: string[];
}

export interface GXWorks3CompatibilityReport {
  generatedAt: string;
  projectName: string;
  targetCpuModel: FX5UCpuModel;
  targetSoftware: 'GX Works3';
  nativeGx3ExportSupported: false;
  verifiedInOfficialSoftware: false;
  overallCompatibility: 'READY_FOR_MANUAL_ENTRY' | 'REQUIRES_REVIEW' | 'HAS_ERRORS';
  validationSummary: {
    errorCount: number;
    warningCount: number;
    infoCount: number;
    unsupportedInstructionCount: number;
  };
  supportedInstructionMnemonicsUsed: string[];
  unsupportedInstructions: FX5UValidationResult['unsupportedInstructions'];
  deviceFamiliesUsed: FX5UDeviceCode[];
  specialRelaysUsed: string[];
  formatCapabilities: GXWorks3FormatCapability[];
  engineeringNotices: string[];
}

export interface MitsubishiExportBundle {
  ir: MitsubishiProgramIR;
  instructionListText: string;
  humanReadableReport: string;
  jsonExport: string;
  compatibilityReport: GXWorks3CompatibilityReport;
}

export type DetectedMitsubishiFileFormat =
  | 'PLC_GENIUS_JSON'
  | 'MITSUBISHI_IL_TEXT'
  | 'PLCOPEN_XML'
  | 'GX_WORKS3_NATIVE_BINARY'
  | 'GX_WORKS3_CSV'
  | 'UNKNOWN';

export interface MitsubishiImportDiagnostic {
  severity: StructuralSeverity;
  code: string;
  message: string;
  lineNumber?: number;
  rawToken?: string;
  suggestion: string;
}

export interface MitsubishiImportResult {
  ok: boolean;
  detectedFormat: DetectedMitsubishiFileFormat;
  detectedVersion?: string;
  project?: PLCProject;
  preservedUnknownElements: Array<{
    rungNumber: number;
    rawInstruction: string;
    operands: string[];
    reason: string;
  }>;
  diagnostics: MitsubishiImportDiagnostic[];
  summary: string;
}

export interface FX5UDemoProjectDescriptor {
  id: string;
  code: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  title: string;
  shortTitle: string;
  summary: string;
  educationalNote: string;
  highlights: string[];
  buildProject: () => PLCProject;
}

export interface MitsubishiDisplayConventions {
  mode: 'mitsubishi-engineering' | 'universal-modern';
  showStepNumbers: boolean;
  showDeviceComments: boolean;
  highlightSpecialRelays: boolean;
  formatDeviceLabel: (address: string) => string;
  getSpecialRelayTooltip: (address: string) => string | null;
}

export interface MitsubishiFX5UAdapterInterface {
  readonly manufacturer: 'mitsubishi';
  readonly cpuFamily: 'MELSEC iQ-F FX5U';
  readonly defaultCpuModel: FX5UCpuModel;
  readonly engineeringSoftware: 'GX Works3';
  parseDevice(address: string): ParsedFX5UDevice;
  validateProject(project: PLCProject, cpuModel?: FX5UCpuModel): FX5UValidationResult;
  validateRung(rung: LadderRung, cpuModel?: FX5UCpuModel): FX5UValidationDiagnostic[];
  compileNetworkToIR(project: PLCProject, network?: LadderNetwork): MitsubishiProgramIR;
  exportProjectBundle(project: PLCProject): MitsubishiExportBundle;
  buildCompatibilityReport(project: PLCProject): GXWorks3CompatibilityReport;
  inspectImportFile(fileName: string, content: string): MitsubishiImportResult;
}
