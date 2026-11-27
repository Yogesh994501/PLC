import type { ManufacturerIdentifier, PLCProject } from '../../../shared-types/src/index.ts';

export type FormatCapabilityStatus =
  | 'Planned'
  | 'Scaffolded'
  | 'In Development'
  | 'Implemented'
  | 'Tested'
  | 'Verified in Official Software';

export type ProjectFormatId =
  | 'plcgenius_json'
  | 'plcopen_xml'
  | 'gx3_iec61131_xml'
  | 'gx3_label_csv'
  | 'mitsubishi_gx3'
  | 'mitsubishi_il'
  | 'mitsubishi_st'
  | 'siemens_ap18'
  | 'siemens_scl'
  | 'siemens_scl_awl'
  | 'rockwell_l5x'
  | 'rockwell_acd'
  | 'omron_smc2'
  | 'schneider_project'
  | 'iec_st'
  | 'generic_csv_io'
  | 'generic_csv_symbols'
  | 'generic_html_doc'
  | 'generic_pdf_doc'
  | 'ladder_svg'
  | 'human_report'
  | 'compat_json'
  | 'unknown';

export type FormatCategory = 'NATIVE_VENDOR' | 'GENERIC_EXCHANGE' | 'DOCUMENTATION';

export type ExportClassification =
  | 'NATIVE_PROJECT'
  | 'EXCHANGE_FORMAT'
  | 'DOCUMENTATION'
  | 'INTERNAL_BACKUP';

export interface TargetExportSelection {
  manufacturer: ManufacturerIdentifier;
  familyId: string;
  cpuModel: string;
  firmwareVersion: string;
  engineeringSoftware: string;
}

export interface ExportFormatOption {
  formatId: ProjectFormatId;
  classification: ExportClassification;
  label: string;
  fileExtension: string;
  supported: boolean;
  experimental?: boolean;
  officialSoftwareTested: false;
  description: string;
  limitations: string[];
}

export interface UnifiedExportCompatibilityReport {
  generatedAt: string;
  projectName: string;
  sourceManufacturer: ManufacturerIdentifier;
  targetSelection: TargetExportSelection;
  exportFormat: ProjectFormatId;
  formatLabel: string;
  formatClassification: ExportClassification;
  verificationStatus:
    | 'READY_FOR_EXCHANGE_EXPORT'
    | 'WARNINGS_REQUIRE_REVIEW'
    | 'BLOCKED_ERRORS'
    | 'UNSUPPORTED_NATIVE_FORMAT';
  canExport: boolean;
  requiresConversionFirst: boolean;
  officialSoftwareTested: false;
  errorCount: number;
  warningCount: number;
  supportedInstructions: string[];
  unsupportedInstructions: Array<{ rungNumber: number; opcode: string; reason: string }>;
  errors: Array<{ code: string; message: string; rungNumber?: number; suggestion?: string }>;
  warnings: Array<{ code: string; message: string; rungNumber?: number; suggestion?: string }>;
  manualChangesRequired: string[];
  vendorImportSteps: string[];
  limitations: string[];
}

export interface FormatCapabilityDescriptor {
  id: ProjectFormatId;
  name: string;
  manufacturer: ManufacturerIdentifier | 'generic';
  category: FormatCategory;
  extensions: string[];
  importStatus: FormatCapabilityStatus;
  exportStatus: FormatCapabilityStatus;
  officialSoftwareTested: false; // Strictly false until actually tested in vendor software with verification record
  notes: string;
  limitations: string[];
}

export interface FileSecurityFinding {
  code: string;
  severity: 'error' | 'warning';
  message: string;
  detail?: string;
}

export interface FileSecurityReport {
  safe: boolean;
  fileName: string;
  byteLength: number;
  sha256Prefix?: string;
  findings: FileSecurityFinding[];
}

export interface FormatDetectionResult {
  format: ProjectFormatId;
  category: FormatCategory;
  manufacturer: ManufacturerIdentifier | 'unknown';
  family?: string;
  cpuModel?: string;
  projectVersion?: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  requiresManualSelection: boolean;
  isBinaryArchive: boolean;
  notes: string[];
}

export interface UnresolvedElementRecord {
  id: string;
  location: string;
  rawSource: string;
  reason: string;
  manufacturer?: string;
  preservedInMetadata: true;
}

export interface ImportPipelineStep {
  step: number;
  name: string;
  status: 'PASSED' | 'WARNING' | 'FAILED' | 'SKIPPED';
  detail: string;
}

export interface ImportReport {
  ok: boolean;
  importedAt: string;
  fileName: string;
  security: FileSecurityReport;
  detection: FormatDetectionResult;
  steps: ImportPipelineStep[];
  /** Preserved original raw file text/fingerprint — never mutated */
  originalPreserved: {
    fileName: string;
    byteLength: number;
    readOnly: true;
  };
  project?: PLCProject;
  unresolvedElements: UnresolvedElementRecord[];
  warnings: string[];
  errors: string[];
  honestyNotice: string;
}

export interface ExportPipelineStep {
  step: number;
  name: string;
  status: 'PASSED' | 'WARNING' | 'FAILED';
  detail: string;
}

export interface ExportPreviewSummary {
  plcModel: string;
  cpuType: string;
  engineeringSoftware: string;
  softwareVersion: string;
  networkCount: number;
  rungCount: number;
  instructionCount: number;
  deviceCount: number;
  supportedInstructions: string[];
  unsupportedInstructions: Array<{ rungNumber: number; opcode: string; reason: string }>;
  compatibilityWarnings: Array<{ code: string; message: string; rungNumber?: number }>;
  blockingErrors: Array<{ code: string; message: string; rungNumber?: number }>;
  readyForExport: boolean;
}

export interface StructuredExportReport {
  generatedAt: string;
  projectName: string;
  formatId: ProjectFormatId;
  formatName: string;
  classification: ExportClassification;
  officialSoftwareTested: false;
  targetSelection: TargetExportSelection;
  preview: ExportPreviewSummary;
  compatibility: UnifiedExportCompatibilityReport;
  artifactSummary?: {
    fileName: string;
    mimeType: string;
    byteLength: number;
  };
  warnings: string[];
  errors: string[];
  honestyNotice: string;
}

export interface ExportArtifact {
  fileName: string;
  mimeType: string;
  content: string;
  binaryBytes?: Uint8Array;
  byteLength: number;
  format: ProjectFormatId;
  category: FormatCategory;
}

export interface ExportReport {
  ok: boolean;
  exportedAt: string;
  format: ProjectFormatId;
  formatName: string;
  category: FormatCategory;
  capabilityStatus: FormatCapabilityStatus;
  officialSoftwareTested: false;
  steps: ExportPipelineStep[];
  artifact?: ExportArtifact;
  preview?: ExportPreviewSummary;
  structuredReport?: StructuredExportReport;
  warnings: string[];
  errors: string[];
  honestyNotice: string;
}

export interface ConversionLossItem {
  category: 'INSTRUCTION' | 'ADDRESS' | 'TIMER_SEMANTICS' | 'METADATA' | 'UNSUPPORTED_FEATURE';
  severity: 'error' | 'warning' | 'info';
  source: string;
  target: string;
  explanation: string;
}

export interface ConversionLossReport {
  generatedAt: string;
  sourceManufacturer: ManufacturerIdentifier;
  sourceModel: string;
  targetManufacturer: ManufacturerIdentifier;
  targetModel: string;
  compatibleCount: number;
  convertedCount: number;
  manualReviewCount: number;
  unsupportedCount: number;
  losses: ConversionLossItem[];
  safeToAutoConvert: boolean;
  recommendation: string;
}

export interface OfficialVerificationRecord {
  formatId: ProjectFormatId;
  vendorSoftwareName: string;
  vendorSoftwareVersion: string;
  testedBy: string;
  testedDateIso: string;
  testProjectHash: string;
  importSucceeded: boolean;
  compileSucceeded: boolean;
  notes: string;
}
