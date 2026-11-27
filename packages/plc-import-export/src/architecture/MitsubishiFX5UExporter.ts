import type { PLCProject } from '../../../shared-types/src/index.ts';
import {
  compileProjectToMitsubishiIR,
  formatMitsubishiInstructionList,
  type FX5UCpuModel,
} from '../../../../manufacturers/mitsubishi/index.ts';
import { sanitizeBaseFileName } from '../exporters/generic.ts';
import { compileProjectToStructuredText } from '../serializers/fx5uStructuredText.ts';
import { serializeProjectToGx3IecXml } from '../serializers/gx3IecXml.ts';
import { serializeToGx3GlobalLabelCsv } from '../serializers/gx3LabelCsv.ts';
import type {
  ExportPipelineStep,
  ExportPreviewSummary,
  ExportReport,
  ProjectFormatId,
  TargetExportSelection,
  UnifiedExportCompatibilityReport,
} from '../types/index.ts';
import {
  ExportCompatibilityChecker,
  defaultExportCompatibilityChecker,
} from './ExportCompatibilityChecker.ts';
import { ExportFormatRegistry, defaultExportFormatRegistry } from './ExportFormatRegistry.ts';
import { ExportReportGenerator, defaultExportReportGenerator } from './ExportReportGenerator.ts';
import type { ManufacturerExportAdapter } from './ManufacturerExportAdapter.ts';

const MITSUBISHI_SPECIFIC_FORMATS = new Set<ProjectFormatId>([
  'mitsubishi_gx3',
  'gx3_iec61131_xml',
  'gx3_label_csv',
  'mitsubishi_il',
  'mitsubishi_st',
]);

export class MitsubishiFX5UExporter implements ManufacturerExportAdapter {
  public readonly manufacturerId = 'mitsubishi' as const;
  private readonly registry: ExportFormatRegistry;
  private readonly checker: ExportCompatibilityChecker;
  private readonly reporter: ExportReportGenerator;

  constructor(
    registry: ExportFormatRegistry = defaultExportFormatRegistry,
    checker: ExportCompatibilityChecker = defaultExportCompatibilityChecker,
    reporter: ExportReportGenerator = defaultExportReportGenerator
  ) {
    this.registry = registry;
    this.checker = checker;
    this.reporter = reporter;
  }

  public supportsFormat(formatId: ProjectFormatId, selection: TargetExportSelection): boolean {
    return selection.manufacturer === 'mitsubishi' && MITSUBISHI_SPECIFIC_FORMATS.has(formatId);
  }

  public validateTarget(
    project: PLCProject,
    selection: TargetExportSelection,
    formatId: ProjectFormatId
  ): UnifiedExportCompatibilityReport {
    return this.checker.check(project, selection, formatId);
  }

  public buildPreview(
    project: PLCProject,
    selection: TargetExportSelection,
    formatId: ProjectFormatId
  ): ExportPreviewSummary {
    return this.checker.summarize(project, selection, formatId);
  }

  public serializeToGx3IecXml(
    project: PLCProject,
    selection: TargetExportSelection
  ): { xml: string; warnings: string[] } {
    return serializeProjectToGx3IecXml(project, selection.cpuModel);
  }

  public serializeToGx3GlobalLabelCsv(project: PLCProject): {
    utf8Preview: string;
    utf16leBytes: Uint8Array;
    warnings: string[];
  } {
    return serializeToGx3GlobalLabelCsv(project);
  }

  public serializeToFx5uStructuredText(
    project: PLCProject,
    selection: TargetExportSelection
  ): { text: string; warnings: string[] } {
    return compileProjectToStructuredText(project, {
      mitsubishiMode: true,
      cpuModel: selection.cpuModel,
    });
  }

  public serializeToFx5uInstructionList(
    project: PLCProject,
    selection: TargetExportSelection
  ): { text: string; warnings: string[] } {
    const cpuModel = (selection.cpuModel || 'FX5U-32MR/ES') as FX5UCpuModel;
    const ir = compileProjectToMitsubishiIR(project, undefined, cpuModel);
    const lines: string[] = [
      `; =========================================================================`,
      `; PLC GENIUS — Mitsubishi MELSEC iQ-F ${cpuModel} Instruction List (Reference IL)`,
      `; Project : ${project.name}`,
      `; Notice  : Generated from structured Universal PLC Ladder Model.`,
      `;           NOT a native .gx3 file and NOT verified in official GX Works3.`,
      `; =========================================================================`,
      '',
    ];

    let lastNetwork = '';
    for (const rungIR of ir.rungs) {
      const netLabel = rungIR.networkName || ir.networkName;
      if (netLabel && netLabel !== lastNetwork) {
        if (lastNetwork !== '') lines.push('');
        lines.push(`; --- Network: ${netLabel} ---`);
        lastNetwork = netLabel;
      }
      lines.push(`; Rung ${rungIR.rungNumber}${rungIR.label ? `: ${rungIR.label}` : ''}`);
      for (const step of rungIR.steps) {
        const stmt = step.operandText
          ? `${step.instruction} ${step.operandText}`
          : step.operands.length > 0
            ? `${step.instruction} ${step.operands.join(' ')}`
            : step.instruction;
        lines.push(stmt);
      }
    }
    const lastStep = ir.steps[ir.steps.length - 1];
    if (lastStep?.instruction === 'END' && lines[lines.length - 1] !== 'END') {
      lines.push('END');
    }

    const stepTable = formatMitsubishiInstructionList(ir)
      .split('\n')
      .map((line) => (line.startsWith(';') ? line : `; ${line}`))
      .join('\n');
    lines.push('', '; --- Step Trace Table (Reference) ---', stepTable);

    return {
      text: lines.join('\n'),
      warnings: [...ir.warnings],
    };
  }

  public exportArtifact(params: {
    project: PLCProject;
    selection: TargetExportSelection;
    formatId: ProjectFormatId;
    svgMarkup?: string;
    compat: UnifiedExportCompatibilityReport;
    preview: ExportPreviewSummary;
    steps: ExportPipelineStep[];
    warnings: string[];
  }): ExportReport {
    const exportedAt = new Date().toISOString();
    const cap = this.registry.getFormat(params.formatId)!;
    const base = sanitizeBaseFileName(params.project.name);

    if (params.formatId === 'mitsubishi_gx3') {
      const msg =
        'Native .gx3 generation is UNSUPPORTED. Proprietary binary format cannot be synthesized or fabricated offline; export .gx3.xml, .gx3.labels.csv, .fx5u.il.txt, or .fx5u.st.txt instead.';
      return {
        ok: false,
        exportedAt,
        format: params.formatId,
        formatName: cap.name,
        category: cap.category,
        capabilityStatus: cap.exportStatus,
        officialSoftwareTested: false,
        steps: params.steps,
        preview: params.preview,
        warnings: params.warnings,
        errors: [msg],
        honestyNotice: msg,
      };
    }

    let content = '';
    let binaryBytes: Uint8Array | undefined;
    let fileName = `${base}.fx5u.il.txt`;
    let mimeType = 'text/plain;charset=utf-8';

    switch (params.formatId) {
      case 'gx3_iec61131_xml': {
        const res = this.serializeToGx3IecXml(params.project, params.selection);
        content = res.xml;
        params.warnings.push(...res.warnings);
        fileName = `${base}.gx3.xml`;
        mimeType = 'application/xml';
        break;
      }
      case 'gx3_label_csv': {
        const res = this.serializeToGx3GlobalLabelCsv(params.project);
        content = res.utf8Preview;
        binaryBytes = res.utf16leBytes;
        params.warnings.push(...res.warnings);
        fileName = `${base}.gx3.labels.csv`;
        mimeType = 'text/csv;charset=utf-16le';
        break;
      }
      case 'mitsubishi_st': {
        const res = this.serializeToFx5uStructuredText(params.project, params.selection);
        content = res.text;
        params.warnings.push(...res.warnings);
        fileName = `${base}.fx5u.st.txt`;
        mimeType = 'text/plain;charset=utf-8';
        break;
      }
      case 'mitsubishi_il': {
        const res = this.serializeToFx5uInstructionList(params.project, params.selection);
        content = res.text;
        params.warnings.push(...res.warnings);
        fileName = `${base}.fx5u.il.txt`;
        mimeType = 'text/plain;charset=utf-8';
        break;
      }
      default:
        return {
          ok: false,
          exportedAt,
          format: params.formatId,
          formatName: cap.name,
          category: cap.category,
          capabilityStatus: cap.exportStatus,
          officialSoftwareTested: false,
          steps: params.steps,
          preview: params.preview,
          warnings: params.warnings,
          errors: [`Format "${params.formatId}" is not handled directly by MitsubishiFX5UExporter.`],
          honestyNotice: 'Export failed.',
        };
    }

    const byteLength = binaryBytes
      ? binaryBytes.byteLength
      : new TextEncoder().encode(content).byteLength;

    const artifact = {
      fileName,
      mimeType,
      content,
      binaryBytes,
      byteLength,
      format: params.formatId,
      category: cap.category,
    };

    const structuredReport = this.reporter.generateStructuredReport({
      project: params.project,
      selection: params.selection,
      formatId: params.formatId,
      compatibility: params.compat,
      preview: params.preview,
      artifact,
      warnings: params.warnings,
    });

    const nextSteps: ExportPipelineStep[] = [
      ...params.steps,
      {
        step: 3,
        name: 'Serialize & Package GX Works3 Export Artifact',
        status: 'PASSED',
        detail: `Generated "${fileName}" (${byteLength} bytes, ${mimeType}). Official GX Works3 Tested: NO.`,
      },
    ];

    return {
      ok: true,
      exportedAt,
      format: params.formatId,
      formatName: cap.name,
      category: cap.category,
      capabilityStatus: cap.exportStatus,
      officialSoftwareTested: false,
      steps: nextSteps,
      artifact,
      preview: params.preview,
      structuredReport,
      warnings: params.warnings,
      errors: [],
      honestyNotice: structuredReport.honestyNotice,
    };
  }
}
