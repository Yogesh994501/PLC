import type { PLCProject } from '../../../shared-types/src/index.ts';
import { compileSiemensPreview } from '../../../../manufacturers/siemens/compiler/index.ts';
import {
  exportProjectToCsvIOList,
  exportProjectToCsvSymbolTable,
  exportProjectToHtmlDocumentation,
  exportProjectToNativeJson,
  sanitizeBaseFileName,
} from '../exporters/generic.ts';
import { generateProjectPdfBytes } from '../exporters/pdf.ts';
import { sanitizeSvgForExport } from '../security/index.ts';
import { compileProjectToStructuredText } from '../serializers/fx5uStructuredText.ts';
import { serializeProjectToLadderSvg } from '../serializers/ladderSvg.ts';
import { serializeProjectToPLCopenXml } from '../serializers/plcopenXml.ts';
import { serializeProjectToRockwellL5X } from '../serializers/rockwellL5x.ts';
import type {
  ExportPipelineStep,
  ExportPreviewSummary,
  ExportReport,
  ProjectFormatId,
  StructuredExportReport,
  TargetExportSelection,
  UnifiedExportCompatibilityReport,
} from '../types/index.ts';
import {
  ExportCompatibilityChecker,
  defaultExportCompatibilityChecker,
  resolveDefaultTargetSelection,
} from './ExportCompatibilityChecker.ts';
import { ExportFormatRegistry, defaultExportFormatRegistry } from './ExportFormatRegistry.ts';
import { ExportReportGenerator, defaultExportReportGenerator } from './ExportReportGenerator.ts';
import type { ManufacturerExportAdapter } from './ManufacturerExportAdapter.ts';
import { MitsubishiFX5UExporter } from './MitsubishiFX5UExporter.ts';

export class ExportManager {
  public readonly registry: ExportFormatRegistry;
  public readonly checker: ExportCompatibilityChecker;
  public readonly reporter: ExportReportGenerator;
  public readonly mitsubishiExporter: MitsubishiFX5UExporter;
  private readonly adapters: ManufacturerExportAdapter[];

  constructor(options?: {
    registry?: ExportFormatRegistry;
    checker?: ExportCompatibilityChecker;
    reporter?: ExportReportGenerator;
  }) {
    this.registry = options?.registry ?? defaultExportFormatRegistry;
    this.checker = options?.checker ?? defaultExportCompatibilityChecker;
    this.reporter = options?.reporter ?? defaultExportReportGenerator;
    this.mitsubishiExporter = new MitsubishiFX5UExporter(
      this.registry,
      this.checker,
      this.reporter
    );
    this.adapters = [this.mitsubishiExporter];
  }

  public validateBeforeExport(
    project: PLCProject,
    selection: TargetExportSelection,
    formatId: ProjectFormatId
  ): UnifiedExportCompatibilityReport {
    const normalized = formatId === 'siemens_scl_awl' ? 'siemens_scl' : formatId;
    return this.checker.check(project, selection, normalized);
  }

  public previewExport(
    project: PLCProject,
    selection: TargetExportSelection,
    formatId: ProjectFormatId,
    svgMarkup?: string
  ): {
    summary: ExportPreviewSummary;
    compatibility: UnifiedExportCompatibilityReport;
    previewReport: ExportReport;
  } {
    const normalized = formatId === 'siemens_scl_awl' ? 'siemens_scl' : formatId;
    const summary = this.checker.summarize(project, selection, normalized);
    const compatibility = this.checker.check(project, selection, normalized);
    const previewReport = this.exportProject({
      project,
      format: normalized,
      targetSelection: selection,
      svgMarkup,
    });
    return { summary, compatibility, previewReport };
  }

  public buildReport(params: {
    project: PLCProject;
    format: ProjectFormatId;
    targetSelection?: TargetExportSelection;
    svgMarkup?: string;
  }): StructuredExportReport {
    const normalized = params.format === 'siemens_scl_awl' ? 'siemens_scl' : params.format;
    const selection = params.targetSelection ?? resolveDefaultTargetSelection(params.project);
    const compat = this.checker.check(params.project, selection, normalized);
    const summary = this.checker.summarize(params.project, selection, normalized);
    return this.reporter.generateStructuredReport({
      project: params.project,
      selection,
      formatId: normalized,
      compatibility: compat,
      preview: summary,
      warnings: compat.warnings.map((w) => `[${w.code}] ${w.message}`),
      errors: compat.errors.map((e) => `[${e.code}] ${e.message}`),
    });
  }

  public exportProject(params: {
    project: PLCProject;
    format: ProjectFormatId;
    targetSelection?: TargetExportSelection;
    svgMarkup?: string;
  }): ExportReport {
    const exportedAt = new Date().toISOString();
    const steps: ExportPipelineStep[] = [];
    const warnings: string[] = [];
    const errors: string[] = [];

    const normalizedFormat: ProjectFormatId =
      params.format === 'siemens_scl_awl' ? 'siemens_scl' : params.format;
    const targetSelection =
      params.targetSelection ?? resolveDefaultTargetSelection(params.project);
    const cap = this.registry.getFormat(normalizedFormat);

    if (!cap) {
      return {
        ok: false,
        exportedAt,
        format: params.format,
        formatName: params.format,
        category: 'GENERIC_EXCHANGE',
        capabilityStatus: 'Planned',
        officialSoftwareTested: false,
        steps: [
          {
            step: 1,
            name: 'Lookup Export Format',
            status: 'FAILED',
            detail: `Unknown format "${params.format}".`,
          },
        ],
        warnings,
        errors: [`Unsupported export format "${params.format}".`],
        honestyNotice: 'Export rejected: unknown format.',
      };
    }

    // Native proprietary formats NEVER pass or emit bytes
    if (cap.exportStatus === 'Planned' || cap.exportStatus === 'Scaffolded') {
      const msg = `Export to "${cap.name}" is ${cap.exportStatus}. PLC GENIUS does NOT generate fake proprietary vendor binaries (${cap.extensions.join(', ')}). Use a verified Exchange Format or Engineering Documentation instead.`;
      const compat = this.checker.check(params.project, targetSelection, normalizedFormat);
      const summary = this.checker.summarize(params.project, targetSelection, normalizedFormat);
      return {
        ok: false,
        exportedAt,
        format: normalizedFormat,
        formatName: cap.name,
        category: cap.category,
        capabilityStatus: cap.exportStatus,
        officialSoftwareTested: false,
        steps: [{ step: 1, name: 'Verify Exporter Capability', status: 'FAILED', detail: msg }],
        preview: summary,
        structuredReport: this.reporter.generateStructuredReport({
          project: params.project,
          selection: targetSelection,
          formatId: normalizedFormat,
          compatibility: compat,
          preview: summary,
          errors: [msg],
        }),
        warnings,
        errors: [msg],
        honestyNotice: msg,
      };
    }

    steps.push({
      step: 1,
      name: 'Verify Format Capability',
      status: 'PASSED',
      detail: `${cap.name} (${cap.category}) — Status: ${cap.exportStatus}.`,
    });

    const compat = this.checker.check(params.project, targetSelection, normalizedFormat);
    const summary = this.checker.summarize(params.project, targetSelection, normalizedFormat);
    compat.warnings.forEach((w) => warnings.push(`[${w.code}] ${w.message}`));

    if (!compat.canExport) {
      const firstErrors = compat.errors.map((e) => `[${e.code}] ${e.message}`);
      compat.unsupportedInstructions.forEach((u) => {
        firstErrors.push(`[UNSUPPORTED_INST Rung ${u.rungNumber}] ${u.opcode}: ${u.reason}`);
      });
      return {
        ok: false,
        exportedAt,
        format: normalizedFormat,
        formatName: cap.name,
        category: cap.category,
        capabilityStatus: cap.exportStatus,
        officialSoftwareTested: false,
        steps: [
          ...steps,
          {
            step: 2,
            name: 'Pre-Export Compatibility Verification',
            status: 'FAILED',
            detail: firstErrors.join(' | ') || 'Compatibility gate failed.',
          },
        ],
        preview: summary,
        structuredReport: this.reporter.generateStructuredReport({
          project: params.project,
          selection: targetSelection,
          formatId: normalizedFormat,
          compatibility: compat,
          preview: summary,
          warnings,
          errors: firstErrors,
        }),
        warnings,
        errors: firstErrors.length > 0 ? firstErrors : ['Compatibility check blocked exchange export.'],
        honestyNotice: `Exchange export blocked by target compatibility checks for ${targetSelection.cpuModel}.`,
      };
    }

    steps.push({
      step: 2,
      name: 'Pre-Export Validation Audit',
      status: compat.errorCount > 0 || compat.warningCount > 0 ? 'WARNING' : 'PASSED',
      detail: `Target ${targetSelection.manufacturer.toUpperCase()} ${targetSelection.cpuModel}: ${compat.errorCount} error(s), ${compat.warningCount} warning(s).`,
    });

    // Delegate vendor-specific exchange formats to registered adapters
    const matchedAdapter = this.adapters.find((a) =>
      a.supportsFormat(normalizedFormat, targetSelection)
    );
    if (matchedAdapter) {
      return matchedAdapter.exportArtifact({
        project: params.project,
        selection: targetSelection,
        formatId: normalizedFormat,
        svgMarkup: params.svgMarkup,
        compat,
        preview: summary,
        steps,
        warnings,
      });
    }

    // Shared & non-Mitsubishi formats
    const base = sanitizeBaseFileName(params.project.name || 'plc_genius_project');
    let content = '';
    let binaryBytes: Uint8Array | undefined;
    let fileName = `${base}.plc.json`;
    let mimeType = 'application/json';

    switch (normalizedFormat) {
      case 'plcgenius_json':
        content = exportProjectToNativeJson(params.project);
        fileName = `${base}.plc.json`;
        mimeType = 'application/json';
        break;
      case 'compat_json':
        content = JSON.stringify(compat, null, 2);
        fileName = `${base}.compat.json`;
        mimeType = 'application/json';
        break;
      case 'plcopen_xml':
        content = serializeProjectToPLCopenXml(params.project);
        fileName = `${base}.plcopen.xml`;
        mimeType = 'application/xml';
        warnings.push('PLCopen XML is a generic standards exchange format; not verified in official vendor software.');
        break;
      case 'gx3_iec61131_xml':
      case 'gx3_label_csv':
      case 'mitsubishi_il':
      case 'mitsubishi_st':
        return this.mitsubishiExporter.exportArtifact({
          project: params.project,
          selection: targetSelection,
          formatId: normalizedFormat,
          svgMarkup: params.svgMarkup,
          compat,
          preview: summary,
          steps,
          warnings,
        });
      case 'siemens_scl': {
        const scl = compileSiemensPreview(params.project, { cpuModel: targetSelection.cpuModel });
        content = scl.text;
        warnings.push(...scl.warnings);
        fileName = `${base}.scl`;
        mimeType = 'text/plain;charset=utf-8';
        break;
      }
      case 'rockwell_l5x': {
        const l5x = serializeProjectToRockwellL5X(params.project, {
          cpuModel: targetSelection.cpuModel,
          softwareRevision: '35.00',
        });
        content = l5x.xml;
        warnings.push(...l5x.warnings);
        fileName = `${base}.L5X`;
        mimeType = 'application/xml';
        break;
      }
      case 'iec_st': {
        const st = compileProjectToStructuredText(params.project, {
          mitsubishiMode: params.project.manufacturer === 'mitsubishi',
          cpuModel: targetSelection.cpuModel,
        });
        content = st.text;
        warnings.push(...st.warnings);
        fileName = `${base}.st.txt`;
        mimeType = 'text/plain;charset=utf-8';
        break;
      }
      case 'generic_csv_io':
        content = exportProjectToCsvIOList(params.project);
        fileName = `${base}_io_list.csv`;
        mimeType = 'text/csv;charset=utf-8';
        break;
      case 'generic_csv_symbols':
        content = exportProjectToCsvSymbolTable(params.project);
        fileName = `${base}_symbols.csv`;
        mimeType = 'text/csv;charset=utf-8';
        break;
      case 'generic_html_doc':
        content = exportProjectToHtmlDocumentation(params.project, false);
        fileName = `${base}_documentation.html`;
        mimeType = 'text/html;charset=utf-8';
        break;
      case 'human_report':
        content = this.reporter.formatTextReport(
          params.project,
          compat,
          this.reporter.generateStructuredReport({
            project: params.project,
            selection: targetSelection,
            formatId: normalizedFormat,
            compatibility: compat,
            preview: summary,
          })
        );
        fileName = `${base}.report.txt`;
        mimeType = 'text/plain;charset=utf-8';
        break;
      case 'ladder_svg': {
        const netCount = summary.networkCount;
        // Use standalone multi-network vector SVG whenever svgMarkup is omitted OR project has >1 network
        content =
          params.svgMarkup && netCount <= 1
            ? sanitizeSvgForExport(params.svgMarkup)
            : serializeProjectToLadderSvg(params.project);
        fileName = `${base}.ladder.svg`;
        mimeType = 'image/svg+xml';
        break;
      }
      case 'generic_pdf_doc':
        binaryBytes = generateProjectPdfBytes(params.project);
        content = new TextDecoder('ascii').decode(binaryBytes);
        fileName = `${base}_documentation.pdf`;
        mimeType = 'application/pdf';
        warnings.push(
          'Generated standalone PDF 1.4 engineering documentation dossier (not a compiled vendor project).'
        );
        break;
      default:
        errors.push(`No serializer registered for format "${normalizedFormat}".`);
    }

    if (errors.length > 0) {
      return {
        ok: false,
        exportedAt,
        format: normalizedFormat,
        formatName: cap.name,
        category: cap.category,
        capabilityStatus: cap.exportStatus,
        officialSoftwareTested: false,
        steps,
        preview: summary,
        warnings,
        errors,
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
      format: normalizedFormat,
      category: cap.category,
    };

    const structuredReport = this.reporter.generateStructuredReport({
      project: params.project,
      selection: targetSelection,
      formatId: normalizedFormat,
      compatibility: compat,
      preview: summary,
      artifact,
      warnings,
    });

    steps.push({
      step: 3,
      name: 'Serialize & Verify Output Artifact',
      status: 'PASSED',
      detail: `Generated "${fileName}" (${byteLength} bytes, ${mimeType}).`,
    });

    return {
      ok: true,
      exportedAt,
      format: normalizedFormat,
      formatName: cap.name,
      category: cap.category,
      capabilityStatus: cap.exportStatus,
      officialSoftwareTested: false,
      steps,
      artifact,
      preview: summary,
      structuredReport,
      warnings,
      errors: [],
      honestyNotice: structuredReport.honestyNotice,
    };
  }
}

export const defaultExportManager = new ExportManager();
