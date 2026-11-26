import type { ManufacturerIdentifier } from '../../shared-types/src/index.ts';

export type ValidationCategory =
  | 'structural'
  | 'manufacturer'
  | 'logic'
  | 'timer_counter'
  | 'runtime_safety';

export type ValidationSeverity = 'error' | 'warning' | 'info';

export interface ValidationDiagnostic {
  id: string;
  code: string;
  category: ValidationCategory;
  severity: ValidationSeverity;
  /**
   * True when this diagnostic represents a definite structural, addressing,
   * compilation, or runtime fault; false when it is a potential warning / engineering review item.
   */
  definiteFailure: boolean;
  message: string;
  rungId?: string;
  rungNumber?: number;
  elementId?: string;
  deviceAddress?: string;
  suggestions: string[];
  documentationRef?: string;
}

export interface PLCValidationSummary {
  total: number;
  errors: number;
  warnings: number;
  infos: number;
  definiteFailures: number;
  potentialWarnings: number;
  byCategory: Record<ValidationCategory, number>;
}

export interface PLCValidationReport {
  valid: boolean;
  hasWarnings: boolean;
  checkedAt: string;
  manufacturer: ManufacturerIdentifier;
  plcModel: string;
  summary: PLCValidationSummary;
  diagnostics: ValidationDiagnostic[];
}
