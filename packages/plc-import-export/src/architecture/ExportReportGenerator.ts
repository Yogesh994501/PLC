import type { PLCProject } from '../../../shared-types/src/index.ts';
import type {
  ExportArtifact,
  ExportPreviewSummary,
  ProjectFormatId,
  StructuredExportReport,
  TargetExportSelection,
  UnifiedExportCompatibilityReport,
} from '../types/index.ts';
import { ExportFormatRegistry, defaultExportFormatRegistry } from './ExportFormatRegistry.ts';

export class ExportReportGenerator {
  private readonly registry: ExportFormatRegistry;

  constructor(registry: ExportFormatRegistry = defaultExportFormatRegistry) {
    this.registry = registry;
  }

  public generateStructuredReport(params: {
    project: PLCProject;
    selection: TargetExportSelection;
    formatId: ProjectFormatId;
    compatibility: UnifiedExportCompatibilityReport;
    preview: ExportPreviewSummary;
    artifact?: ExportArtifact;
    warnings?: string[];
    errors?: string[];
  }): StructuredExportReport {
    const cap = this.registry.getFormat(params.formatId);
    const classification = this.registry.classifyFormat(params.formatId);
    const formatName = cap?.name ?? params.formatId;

    return {
      generatedAt: new Date().toISOString(),
      projectName: params.project?.name || 'Untitled_PLC_Project',
      formatId: params.formatId,
      formatName,
      classification,
      officialSoftwareTested: false,
      targetSelection: params.selection,
      preview: params.preview,
      compatibility: params.compatibility,
      artifactSummary: params.artifact
        ? {
            fileName: params.artifact.fileName,
            mimeType: params.artifact.mimeType,
            byteLength: params.artifact.byteLength,
          }
        : undefined,
      warnings: params.warnings ?? [],
      errors: params.errors ?? [],
      honestyNotice:
        classification === 'NATIVE_PROJECT'
          ? `Native binary export (${formatName}) is UNSUPPORTED. PLC GENIUS never generates fake vendor binaries or claims official IDE verification.`
          : `${formatName} generated from the universal ladder model with officialSoftwareTested: false. Test and compile inside ${params.selection.engineeringSoftware} before commissioning.`,
    };
  }

  public formatTextReport(
    project: PLCProject,
    report: UnifiedExportCompatibilityReport,
    structured?: StructuredExportReport
  ): string {
    const lines: string[] = [
      '================================================================================',
      'PLC GENIUS — UNIFIED PLC PROJECT EXPORT & COMPATIBILITY REPORT',
      '================================================================================',
      `Project Name        : ${report.projectName}`,
      `Source Manufacturer : ${report.sourceManufacturer.toUpperCase()}`,
      `Target Manufacturer : ${report.targetSelection.manufacturer.toUpperCase()} (${report.targetSelection.familyId})`,
      `Target CPU Model    : ${report.targetSelection.cpuModel} (FW: ${report.targetSelection.firmwareVersion})`,
      `Engineering IDE     : ${report.targetSelection.engineeringSoftware}`,
      `Export Format       : ${report.formatLabel} [${report.formatClassification}]`,
      `Verification Status : ${report.verificationStatus} (Can Export: ${report.canExport ? 'YES' : 'NO'})`,
      `Official IDE Tested : NO (NOT VERIFIED IN OFFICIAL VENDOR SOFTWARE)`,
      `Generated At        : ${report.generatedAt}`,
    ];

    if (structured) {
      lines.push(
        `Project Metrics     : Networks=${structured.preview.networkCount}, Rungs=${structured.preview.rungCount}, Instructions=${structured.preview.instructionCount}, Devices=${structured.preview.deviceCount}`
      );
    }

    lines.push(
      '--------------------------------------------------------------------------------',
      `SUPPORTED INSTRUCTIONS (${report.supportedInstructions.length})`,
      `  ${report.supportedInstructions.join(', ') || 'None'}`,
      `UNSUPPORTED INSTRUCTIONS (${report.unsupportedInstructions.length})`
    );

    if (report.unsupportedInstructions.length === 0) {
      lines.push('  None detected.');
    } else {
      for (const u of report.unsupportedInstructions) {
        lines.push(`  - Rung ${u.rungNumber}: ${u.opcode} — ${u.reason}`);
      }
    }

    lines.push(
      '--------------------------------------------------------------------------------',
      `ERRORS (${report.errorCount}) & WARNINGS (${report.warningCount})`
    );
    if (report.errors.length === 0 && report.warnings.length === 0) {
      lines.push('  No structural, addressing, or instruction diagnostics raised.');
    }
    for (const e of report.errors) {
      lines.push(`  [ERROR ${e.code}] ${e.message}`);
    }
    for (const w of report.warnings) {
      lines.push(`  [WARN  ${w.code}] ${w.message}`);
    }

    lines.push('--------------------------------------------------------------------------------');
    lines.push('PROGRAM NETWORKS & RUNGS');
    for (const p of Array.isArray(project?.programs) ? project.programs : []) {
      for (const n of Array.isArray(p?.networks) ? p.networks : []) {
        lines.push(`  Network: ${p.name} :: ${n.name}`);
        for (const r of Array.isArray(n?.rungs) ? n.rungs : []) {
          lines.push(`    Rung ${r.rungNumber}: ${r.label}${r.comment ? ` — ${r.comment}` : ''}`);
          const summary = (Array.isArray(r.elements) ? r.elements : [])
            .map((el) =>
              el.kind === 'contact'
                ? `[${el.contactType} ${el.device.address}${el.device.symbol ? `(${el.device.symbol})` : ''}]`
                : el.kind === 'coil'
                  ? `(${el.coilType} ${el.device.address}${el.device.symbol ? `(${el.device.symbol})` : ''})`
                  : `{${el.opcode} ${el.device.address} ${(el.operands ?? []).map((o) => o.reference.address).join(',')}}`
            )
            .join(' -> ');
          lines.push(`      ${summary}`);
        }
      }
    }

    lines.push('--------------------------------------------------------------------------------');
    lines.push(`MANUAL CHANGES & ${report.targetSelection.engineeringSoftware.toUpperCase()} IMPORT STEPS`);
    report.vendorImportSteps.forEach((step, idx) => {
      lines.push(`  ${idx + 1}. ${step}`);
    });
    report.manualChangesRequired.forEach((req) => {
      lines.push(`  * Manual Review: ${req}`);
    });
    lines.push('================================================================================');
    return lines.join('\n');
  }
}

export const defaultExportReportGenerator = new ExportReportGenerator();
