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
  | 'mitsubishi_gx3'
  | 'mitsubishi_il'
  | 'mitsubishi_csv_io'
  | 'siemens_ap18'
  | 'siemens_scl_awl'
  | 'rockwell_l5x'
  | 'rockwell_acd'
  | 'omron_smc2'
  | 'schneider_project'
  | 'generic_csv_io'
  | 'generic_csv_symbols'
  | 'generic_html_doc'
  | 'generic_pdf_doc'
  | 'unknown';

export type FormatCategory = 'NATIVE_VENDOR' | 'GENERIC_EXCHANGE' | 'DOCUMENTATION';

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
