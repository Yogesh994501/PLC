import type {
  DeviceFamily,
  ManufacturerIdentifier,
  PLCProject,
  UniversalDataType,
  UniversalInstructionCategory,
} from '../../packages/shared-types/src/index.ts';

export type ImplementationStatus =
  | 'PLANNED'
  | 'SCAFFOLDED'
  | 'IN_DEVELOPMENT'
  | 'IMPLEMENTED'
  | 'TESTED'
  | 'VERIFIED_IN_OFFICIAL_SOFTWARE';

export type CapabilitySupportLevel = 'FULL' | 'PARTIAL' | 'DIAGNOSTIC_ONLY' | 'UNSUPPORTED';

export interface DocumentationReference {
  title: string;
  documentCode?: string;
  url?: string;
  scope: string;
}

export interface PLCFirmwareSpec {
  version: string;
  releaseNotes: string;
  supportedFeatures: string[];
  limitations: string[];
}

export interface PLCCpuModelSpec {
  id: string;
  familyId: string;
  name: string;
  description: string;
  builtInInputs?: number;
  builtInOutputs?: number;
  maxIO?: number;
  workMemoryKb?: number;
  firmwareVersions: PLCFirmwareSpec[];
  defaultFirmware: string;
  status: ImplementationStatus;
  limitations: string[];
}

export interface PLCFamilySpec {
  id: string;
  name: string;
  description: string;
  engineeringSoftware: string;
  programmingStyle: 'DEVICE_BASED' | 'HYBRID_IEC_ADDRESS_TAG' | 'TAG_BASED' | 'IEC_VARIABLE';
  status: ImplementationStatus;
  models: PLCCpuModelSpec[];
}

export interface ManufacturerDeviceRule {
  code: string;
  name: string;
  universalFamily: DeviceFamily;
  syntaxExample: string;
  addressPattern: string;
  radix: 'decimal' | 'octal' | 'byte-bit' | 'symbolic-tag' | 'hex';
  defaultDataType: UniversalDataType;
  accessMode: 'READ_ONLY' | 'READ_WRITE' | 'SYSTEM_RO';
  notes: string;
  documentationRef?: string;
}

export interface ManufacturerInstructionSpec {
  universalOpcode: string;
  vendorMnemonic: string;
  category: UniversalInstructionCategory;
  name: string;
  description: string;
  supported: boolean;
  requiresConversion?: boolean;
  requiresAdditionalOperands?: string[];
  semanticDifferenceNote?: string;
  supportedFamilies: string[];
  documentationRef?: string;
}

export interface ParsedManufacturerAddress {
  valid: boolean;
  raw: string;
  normalized: string;
  deviceCode?: string;
  universalFamily?: DeviceFamily;
  dataType?: UniversalDataType;
  numericIndex?: number;
  bitOffset?: number;
  isSymbolicTag?: boolean;
  isReadOnly?: boolean;
  errorCode?: string;
  errorMessage?: string;
  suggestion?: string;
}

export interface ManufacturerValidationIssue {
  errorCode: string;
  severity: 'error' | 'warning' | 'info';
  definiteFailure: boolean;
  message: string;
  rungId?: string;
  rungNumber?: number;
  elementId?: string;
  deviceAddress?: string;
  suggestion?: string;
  documentationRef?: string;
}

export interface ManufacturerValidationResult {
  valid: boolean;
  manufacturer: ManufacturerIdentifier;
  cpuModel: string;
  firmwareVersion?: string;
  checkedAt: string;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  issues: ManufacturerValidationIssue[];
}

export interface ManufacturerRendererConfig {
  modeId: 'universal' | 'mitsubishi' | 'siemens' | 'rockwell' | 'omron' | 'schneider';
  implemented: boolean;
  displayName: string;
  railAccentColor: string;
  coilNotation: 'PARENTHESES' | 'IEC_BOX' | 'ROCKWELL_OTE';
  addressPlacement: 'ABOVE_SYMBOL' | 'TAG_HEADER';
  timerBoxLabel: string;
  counterBoxLabel: string;
  notes: string;
}

export interface ManufacturerSimulatorSemantics {
  capabilityLevel: CapabilitySupportLevel;
  defaultTimerBaseMs: number;
  supportsNativeTON: boolean;
  supportsNativeTOF: boolean;
  supportsNativeRTO: boolean;
  supportsEdgeSensitiveCTU: boolean;
  addressingModel: 'FX5U_OCTAL' | 'SIEMENS_BYTE_BIT' | 'ROCKWELL_TAG' | 'IEC_GENERIC';
  notes: string;
  unsupportedNotes: string[];
}

export interface AdapterCapabilities {
  addressParsing: CapabilitySupportLevel;
  validation: CapabilitySupportLevel;
  instructionMapping: CapabilitySupportLevel;
  compilationPreview: CapabilitySupportLevel;
  rendererConvention: CapabilitySupportLevel;
  simulation: CapabilitySupportLevel;
  importSupport: CapabilitySupportLevel;
  exportSupport: CapabilitySupportLevel;
  aiPromptConstraints: CapabilitySupportLevel;
  conversionSupport: CapabilitySupportLevel;
}

export interface UniversalManufacturerAdapter {
  readonly id: ManufacturerIdentifier;
  readonly name: string;
  readonly shortName: string;
  readonly engineeringSoftware: string;
  readonly status: ImplementationStatus;
  readonly priorityTier: 1 | 2 | 3;
  readonly summary: string;
  readonly families: PLCFamilySpec[];
  readonly capabilities: AdapterCapabilities;
  readonly deviceCatalogue: ManufacturerDeviceRule[];
  readonly instructionCatalogue: ManufacturerInstructionSpec[];
  readonly rendererConfig: ManufacturerRendererConfig;
  readonly simulatorSemantics: ManufacturerSimulatorSemantics;
  readonly unsupportedFeatureWarnings: string[];
  readonly documentationLinks: DocumentationReference[];
  readonly aiAddressingPrompt: string;

  parseAddress(address: string, cpuModel?: string): ParsedManufacturerAddress;
  validateProject(
    project: PLCProject,
    options?: { cpuModel?: string; firmwareVersion?: string }
  ): ManufacturerValidationResult;
  compilePreview?(
    project: PLCProject,
    options?: { cpuModel?: string }
  ): { format: string; text: string; warnings: string[] };
}

// ---------------- Instruction Mapping & Project Conversion Types ----------------

export type InstructionMappingClassification =
  | 'DIRECT'
  | 'REQUIRES_CONVERSION'
  | 'REQUIRES_OPERANDS'
  | 'SEMANTIC_DIFFERENCE'
  | 'UNSUPPORTED';

export interface InstructionMappingResult {
  universalOpcode: string;
  sourceMnemonic: string;
  targetManufacturer: ManufacturerIdentifier;
  targetMnemonic?: string;
  classification: InstructionMappingClassification;
  compatible: boolean;
  explanation: string;
  requiredOperands?: string[];
  semanticNotes?: string;
  conversionError?: string;
}

export interface AddressConversionEntry {
  sourceAddress: string;
  targetAddress: string;
  symbol?: string;
  deviceFamily: DeviceFamily;
  status: 'MAPPED' | 'MANUAL_REVIEW' | 'UNSUPPORTED';
  note: string;
}

export interface ElementConversionEntry {
  rungId: string;
  rungNumber: number;
  elementId: string;
  elementKind: 'contact' | 'coil' | 'instruction';
  sourceSummary: string;
  targetSummary: string;
  classification: 'COMPATIBLE' | 'CONVERTED' | 'MANUAL_REVIEW' | 'UNSUPPORTED';
  reason: string;
}

export interface ProjectConversionPreview {
  conversionId: string;
  createdAt: string;
  sourceManufacturer: ManufacturerIdentifier;
  sourceModel: string;
  targetManufacturer: ManufacturerIdentifier;
  targetFamily: string;
  targetModel: string;
  targetFirmware?: string;
  compatibleElements: ElementConversionEntry[];
  convertedElements: ElementConversionEntry[];
  manualReviewElements: ElementConversionEntry[];
  unsupportedElements: ElementConversionEntry[];
  addressMapping: AddressConversionEntry[];
  instructionMapping: InstructionMappingResult[];
  targetValidation: ManufacturerValidationResult;
  canApply: boolean;
  blockingReasons: string[];
  warnings: string[];
  /** Non-mutated preview clone — original project is NEVER modified until explicit approval */
  previewProject: PLCProject;
}
