import type { ManufacturerIdentifier, PLCProject } from '../../../shared-types/src/index.ts';
import type {
  ExportPipelineStep,
  ExportPreviewSummary,
  ExportReport,
  ProjectFormatId,
  TargetExportSelection,
  UnifiedExportCompatibilityReport,
} from '../types/index.ts';

export interface ManufacturerExportAdapter {
  readonly manufacturerId: ManufacturerIdentifier | 'generic';
  supportsFormat(formatId: ProjectFormatId, selection: TargetExportSelection): boolean;
  validateTarget(
    project: PLCProject,
    selection: TargetExportSelection,
    formatId: ProjectFormatId
  ): UnifiedExportCompatibilityReport;
  buildPreview(
    project: PLCProject,
    selection: TargetExportSelection,
    formatId: ProjectFormatId
  ): ExportPreviewSummary;
  exportArtifact(params: {
    project: PLCProject;
    selection: TargetExportSelection;
    formatId: ProjectFormatId;
    svgMarkup?: string;
    compat: UnifiedExportCompatibilityReport;
    preview: ExportPreviewSummary;
    steps: ExportPipelineStep[];
    warnings: string[];
  }): ExportReport;
}
