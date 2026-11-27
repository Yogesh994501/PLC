import type { PLCProject } from '../../shared-types/src/index.ts';
import type {
  ExportClassification,
  ExportFormatOption,
  ProjectFormatId,
  TargetExportSelection,
  UnifiedExportCompatibilityReport,
} from './types/index.ts';
import {
  buildVendorImportInstructions,
  defaultExportCompatibilityChecker,
  resolveDefaultTargetSelection,
} from './architecture/ExportCompatibilityChecker.ts';
import { defaultExportFormatRegistry } from './architecture/ExportFormatRegistry.ts';
import { defaultExportReportGenerator } from './architecture/ExportReportGenerator.ts';

export function classifyExportFormat(formatId: ProjectFormatId): ExportClassification {
  return defaultExportFormatRegistry.classifyFormat(formatId);
}

export { buildVendorImportInstructions, resolveDefaultTargetSelection };

export function listExportFormatsForTarget(
  selection: TargetExportSelection
): ExportFormatOption[] {
  return defaultExportFormatRegistry.listForTarget(selection);
}

export function evaluateExportCompatibility(
  project: PLCProject,
  selection: TargetExportSelection,
  formatId: ProjectFormatId = 'plcopen_xml'
): UnifiedExportCompatibilityReport {
  return defaultExportCompatibilityChecker.check(project, selection, formatId);
}

export function formatUnifiedEngineeringReport(
  project: PLCProject,
  report: UnifiedExportCompatibilityReport
): string {
  return defaultExportReportGenerator.formatTextReport(project, report);
}
