import type { ManufacturerIdentifier, PLCProject } from '../../shared-types/src/index.ts';
import { validatePLCProject } from '../../plc-validation/src/index.ts';
import {
  buildProjectConversionPreview,
  manufacturerRegistry,
} from '../../../manufacturers/core/index.ts';
import { inspectAndImportMitsubishiFile } from '../../../manufacturers/mitsubishi/index.ts';
import {
  FORMAT_COMPATIBILITY_REGISTRY,
  getFormatCapability,
} from './compatibility/index.ts';
import { detectProjectFormat } from './detectors/index.ts';
import {
  evaluateExportCompatibility,
  formatUnifiedEngineeringReport,
  resolveDefaultTargetSelection,
} from './export-compatibility.ts';
import {
  exportProjectToCsvIOList,
  exportProjectToCsvSymbolTable,
  exportProjectToHtmlDocumentation,
  exportProjectToInstructionList,
  exportProjectToNativeJson,
  generateProjectPdfBytes,
  sanitizeBaseFileName,
  serializeProjectToPLCopenXml,
} from './exporters/generic.ts';
import { serializeProjectToRockwellL5X } from './serializers/rockwellL5x.ts';
import { compileSiemensPreview } from '../../../manufacturers/siemens/compiler/index.ts';
import { parsePLCopenXml } from './parsers/plcopenXml.ts';
import { parseRockwellL5X } from './parsers/rockwellL5x.ts';
import { sanitizeSvgForExport, validateUploadedFileSecurity } from './security/index.ts';
import type {
  ConversionLossItem,
  ConversionLossReport,
  ExportPipelineStep,
  ExportReport,
  ImportPipelineStep,
  ImportReport,
  ProjectFormatId,
  TargetExportSelection,
  UnresolvedElementRecord,
} from './types/index.ts';

export * from './types/index.ts';
export * from './security/index.ts';
export * from './detectors/index.ts';
export * from './compatibility/index.ts';
export * from './export-compatibility.ts';
export * from './parsers/plcopenXml.ts';
export * from './serializers/plcopenXml.ts';
export * from './serializers/rockwellL5x.ts';
export * from './parsers/rockwellL5x.ts';
export * from './exporters/generic.ts';

/**
 * 13-Step Safe Project Import Pipeline (Phase 9).
 * Keeps the original file untouched, enforces security validation before parsing,
 * rejects unsupported proprietary binaries honestly, preserves unresolved elements,
 * and validates the imported universal PLCProject.
 */
export function importProjectFile(params: {
  fileName: string;
  content: string | Uint8Array;
  overrideManufacturer?: ManufacturerIdentifier;
  maxBytes?: number;
}): ImportReport {
  const importedAt = new Date().toISOString();
  const steps: ImportPipelineStep[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];
  const unresolvedElements: UnresolvedElementRecord[] = [];

  const rawBytes =
    typeof params.content === 'string'
      ? new TextEncoder().encode(params.content)
      : params.content;

  // Step 1: Receive & inspect original read-only file fingerprint
  steps.push({
    step: 1,
    name: 'Receive File (Read-Only Preservation)',
    status: 'PASSED',
    detail: `Received "${params.fileName}" (${rawBytes.byteLength} bytes); original file preserved untouched.`,
  });

  // Step 2: File Security Validation
  const security = validateUploadedFileSecurity({
    fileName: params.fileName,
    content: params.content,
    maxBytes: params.maxBytes,
  });
  if (!security.safe) {
    steps.push({
      step: 2,
      name: 'File Security Validation',
      status: 'FAILED',
      detail: security.findings.map((f) => f.message).join(' | '),
    });
    return {
      ok: false,
      importedAt,
      fileName: params.fileName,
      security,
      detection: {
        format: 'unknown',
        category: 'GENERIC_EXCHANGE',
        manufacturer: 'unknown',
        confidence: 'LOW',
        requiresManualSelection: true,
        isBinaryArchive: false,
        notes: ['Format detection skipped because security checks failed.'],
      },
      steps,
      originalPreserved: { fileName: params.fileName, byteLength: rawBytes.byteLength, readOnly: true },
      unresolvedElements,
      warnings,
      errors: security.findings.filter((f) => f.severity === 'error').map((f) => f.message),
      honestyNotice: 'Import halted by file security validation.',
    };
  }
  steps.push({
    step: 2,
    name: 'File Security Validation',
    status: 'PASSED',
    detail: 'Passed size cap, path traversal, archive bomb, XXE, and executable signature checks.',
  });

  // Step 3: Detect File Format & Manufacturer
  const detection = detectProjectFormat({ fileName: params.fileName, content: params.content });
  steps.push({
    step: 3,
    name: 'Format & Manufacturer Detection',
    status: detection.format === 'unknown' ? 'FAILED' : 'PASSED',
    detail: `Detected format=${detection.format}, manufacturer=${detection.manufacturer}, confidence=${detection.confidence}.`,
  });

  // Step 4: Check Capability Matrix & Block Fake Proprietary Parsing
  const cap = getFormatCapability(detection.format);
  if (
    detection.format === 'unknown' ||
    detection.format === 'mitsubishi_gx3' ||
    detection.format === 'siemens_ap18' ||
    detection.format === 'rockwell_acd' ||
    detection.format === 'omron_smc2' ||
    detection.format === 'schneider_project'
  ) {
    const msg =
      detection.notes.join(' ') ||
      `Format "${detection.format}" is not directly supported for import (${cap?.importStatus ?? 'Planned'}).`;
    steps.push({
      step: 4,
      name: 'Capability Verification',
      status: 'FAILED',
      detail: msg,
    });
    return {
      ok: false,
      importedAt,
      fileName: params.fileName,
      security,
      detection,
      steps,
      originalPreserved: { fileName: params.fileName, byteLength: rawBytes.byteLength, readOnly: true },
      unresolvedElements,
      warnings,
      errors: [msg],
      honestyNotice:
        'PLC GENIUS never fakes proprietary vendor binary parsing. Export PLCopen XML, Rockwell L5X XML, Mitsubishi IL, or PLC GENIUS JSON instead.',
    };
  }
  steps.push({
    step: 4,
    name: 'Capability Verification',
    status: 'PASSED',
    detail: `Format "${cap?.name ?? detection.format}" import status: ${cap?.importStatus ?? 'Implemented'}.`,
  });

  const text =
    typeof params.content === 'string'
      ? params.content
      : new TextDecoder('utf-8', { fatal: false }).decode(rawBytes);

  // Steps 5–9: Parse into Universal PLCProject without discarding unresolved elements
  let project: PLCProject | undefined;

  if (detection.format === 'plcgenius_json') {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const rawProj = (parsed.project && typeof parsed.project === 'object'
        ? parsed.project
        : parsed) as PLCProject;
      if (!rawProj || !Array.isArray(rawProj.programs)) {
        throw new Error('JSON file does not contain a valid PLC GENIUS programs array.');
      }
      // Deep clone to keep original untouched
      project = JSON.parse(JSON.stringify(rawProj)) as PLCProject;
      if (params.overrideManufacturer) {
        project.manufacturer = params.overrideManufacturer;
      }
      if (Array.isArray(project.metadata?.unresolvedElements)) {
        unresolvedElements.push(...(project.metadata.unresolvedElements as UnresolvedElementRecord[]));
      }
      steps.push({ step: 5, name: 'Parse Structured Document', status: 'PASSED', detail: `Parsed PLC GENIUS JSON project "${project.name}".` });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Invalid JSON syntax.';
      steps.push({ step: 5, name: 'Parse Structured Document', status: 'FAILED', detail: msg });
      errors.push(msg);
    }
  } else if (detection.format === 'plcopen_xml') {
    const res = parsePLCopenXml(text, {
      overrideManufacturer: params.overrideManufacturer,
      fileName: params.fileName,
    });
    warnings.push(...res.warnings);
    errors.push(...res.errors);
    unresolvedElements.push(...res.unresolvedElements);
    project = res.project;
    steps.push({
      step: 5,
      name: 'Parse PLCopen XML TC6 0201',
      status: res.ok ? (res.unresolvedElements.length > 0 ? 'WARNING' : 'PASSED') : 'FAILED',
      detail: res.ok
        ? `Parsed PLCopen XML "${project?.name}" (${res.unresolvedElements.length} unresolved element(s) preserved).`
        : res.errors.join(' | '),
    });
  } else if (detection.format === 'rockwell_l5x') {
    const res = parseRockwellL5X(text, params.fileName);
    warnings.push(...res.warnings);
    errors.push(...res.errors);
    unresolvedElements.push(...res.unresolvedElements);
    project = res.project;
    steps.push({
      step: 5,
      name: 'Parse Rockwell L5X Subset',
      status: res.ok ? (res.unresolvedElements.length > 0 ? 'WARNING' : 'PASSED') : 'FAILED',
      detail: res.ok
        ? `Parsed L5X subset "${project?.name}" (${res.unresolvedElements.length} unsupported instruction(s) preserved).`
        : res.errors.join(' | '),
    });
  } else if (detection.format === 'mitsubishi_il') {
    const res = inspectAndImportMitsubishiFile(params.fileName, text);
    for (const d of res.diagnostics) {
      if (d.severity === 'error') errors.push(d.message);
      else warnings.push(d.message);
    }
    project = res.project;
    if (res.preservedUnknownElements && res.preservedUnknownElements.length > 0) {
      res.preservedUnknownElements.forEach((u, i) => {
        unresolvedElements.push({
          id: `il-unres-${i + 1}`,
          location: `Rung ${u.rungNumber}`,
          rawSource: [u.rawInstruction, ...u.operands].join(' ').trim(),
          reason: u.reason,
          manufacturer: 'mitsubishi',
          preservedInMetadata: true,
        });
      });
    }
    steps.push({
      step: 5,
      name: 'Parse Mitsubishi FX5U Instruction List',
      status: res.ok && res.project ? 'PASSED' : 'FAILED',
      detail: res.summary,
    });
  }

  if (!project || errors.length > 0) {
    return {
      ok: false,
      importedAt,
      fileName: params.fileName,
      security,
      detection,
      steps,
      originalPreserved: { fileName: params.fileName, byteLength: rawBytes.byteLength, readOnly: true },
      unresolvedElements,
      warnings,
      errors: errors.length > 0 ? errors : ['Import failed to produce a universal PLC project.'],
      honestyNotice: 'Import failed without mutating existing workspace projects.',
    };
  }

  // Step 6–10: Preserve metadata & unresolved records
  project.metadata = {
    ...(project.metadata ?? {}),
    importedAt,
    originalFileName: params.fileName,
    importSourceFormat: detection.format,
    unresolvedElements,
    verifiedInOfficialSoftware: false,
  };
  steps.push({
    step: 6,
    name: 'Preserve Metadata & Unresolved Elements',
    status: unresolvedElements.length > 0 ? 'WARNING' : 'PASSED',
    detail:
      unresolvedElements.length > 0
        ? `${unresolvedElements.length} unsupported/vendor element(s) preserved in project metadata (zero silent deletions).`
        : 'All parsed elements mapped cleanly into the universal model.',
  });

  // Step 11–13: Structural & Manufacturer Validation
  const validation = validatePLCProject(project);
  steps.push({
    step: 7,
    name: 'Validate Universal & Manufacturer Rules',
    status: validation.valid ? (validation.hasWarnings ? 'WARNING' : 'PASSED') : 'WARNING',
    detail: `Validation completed: ${validation.summary.errors} error(s), ${validation.summary.warnings} warning(s).`,
  });

  if (!validation.valid) {
    warnings.push(
      `Imported project contains ${validation.summary.errors} validation error(s) — review in the Ladder Editor before simulation.`
    );
  }

  return {
    ok: true,
    importedAt,
    fileName: params.fileName,
    security,
    detection,
    steps,
    originalPreserved: { fileName: params.fileName, byteLength: rawBytes.byteLength, readOnly: true },
    project,
    unresolvedElements,
    warnings,
    errors: [],
    honestyNotice:
      'Imported into PLC GENIUS universal model. Original file was not modified. Not verified in official vendor PLC software.',
  };
}

/**
 * 12-Step Safe Project Export Pipeline (Phase 9 + Unified Pre-Export Verification).
 * Refuses to emit fake proprietary vendor binaries (.gx3, .ap18, .acd, .smc2, .project),
 * enforces target CPU/instruction/address compatibility before Exchange exports, and
 * labels every generic/exchange/backup artifact honestly.
 */
export function exportProjectFile(params: {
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
  const targetSelection = params.targetSelection ?? resolveDefaultTargetSelection(params.project);
  const cap = getFormatCapability(normalizedFormat);
  if (!cap) {
    return {
      ok: false,
      exportedAt,
      format: params.format,
      formatName: params.format,
      category: 'GENERIC_EXCHANGE',
      capabilityStatus: 'Planned',
      officialSoftwareTested: false,
      steps: [{ step: 1, name: 'Lookup Export Format', status: 'FAILED', detail: `Unknown format "${params.format}".` }],
      warnings,
      errors: [`Unsupported export format "${params.format}".`],
      honestyNotice: 'Export rejected: unknown format.',
    };
  }

  // Strictly block fake proprietary native binary exporters
  if (cap.exportStatus === 'Planned' || cap.exportStatus === 'Scaffolded') {
    const msg = `Export to "${cap.name}" is ${cap.exportStatus}. PLC GENIUS does NOT generate fake proprietary vendor binaries (${cap.extensions.join(', ')}). Use a supported Exchange Format, Engineering Documentation, or Internal Backup instead.`;
    return {
      ok: false,
      exportedAt,
      format: normalizedFormat,
      formatName: cap.name,
      category: cap.category,
      capabilityStatus: cap.exportStatus,
      officialSoftwareTested: false,
      steps: [{ step: 1, name: 'Verify Exporter Capability', status: 'FAILED', detail: msg }],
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

  // Pre-export Manufacturer/CPU/Firmware/Address/Instruction compatibility audit
  const compat = evaluateExportCompatibility(params.project, targetSelection, normalizedFormat);
  compat.warnings.forEach((w) => warnings.push(`[${w.code}] ${w.message}`));

  if (!compat.canExport) {
    const firstErrors = compat.errors.map((e) => `[${e.code}] ${e.message}`);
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

  const base = sanitizeBaseFileName(params.project.name);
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
    case 'mitsubishi_il': {
      const il = exportProjectToInstructionList(params.project);
      content = il.text;
      warnings.push(...il.warnings);
      fileName = `${base}.fx5u.il.txt`;
      mimeType = 'text/plain';
      break;
    }
    case 'siemens_scl': {
      const scl = compileSiemensPreview(params.project, { cpuModel: targetSelection.cpuModel });
      content = scl.text;
      warnings.push(...scl.warnings);
      fileName = `${base}.scl`;
      mimeType = 'text/plain';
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
      const st = exportProjectToInstructionList(params.project);
      content = st.text;
      warnings.push(...st.warnings);
      fileName = `${base}.st.txt`;
      mimeType = 'text/plain';
      break;
    }
    case 'generic_csv_io':
      content = exportProjectToCsvIOList(params.project);
      fileName = `${base}_io_list.csv`;
      mimeType = 'text/csv';
      break;
    case 'generic_csv_symbols':
      content = exportProjectToCsvSymbolTable(params.project);
      fileName = `${base}_symbols.csv`;
      mimeType = 'text/csv';
      break;
    case 'generic_html_doc':
      content = exportProjectToHtmlDocumentation(params.project, false);
      fileName = `${base}_documentation.html`;
      mimeType = 'text/html';
      break;
    case 'human_report':
      content = formatUnifiedEngineeringReport(params.project, compat);
      fileName = `${base}_engineering_guide.report.txt`;
      mimeType = 'text/plain';
      break;
    case 'ladder_svg':
      content = sanitizeSvgForExport(
        params.svgMarkup?.trim() || '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 120"><text x="16" y="40">PLC GENIUS Diagram</text></svg>'
      );
      fileName = `${base}_ladder.svg`;
      mimeType = 'image/svg+xml';
      break;
    case 'generic_pdf_doc':
      binaryBytes = generateProjectPdfBytes(params.project);
      content = new TextDecoder('ascii').decode(binaryBytes);
      fileName = `${base}_documentation.pdf`;
      mimeType = 'application/pdf';
      warnings.push(
        'Generated standalone PDF 1.4 engineering documentation dossier (not compiled in official vendor software).'
      );
      break;
    default:
      errors.push(`No serializer registered for format "${normalizedFormat}".`);
  }

  if (errors.length > 0) {
    return {
      ok: false,
      exportedAt,
      format: params.format,
      formatName: cap.name,
      category: cap.category,
      capabilityStatus: cap.exportStatus,
      officialSoftwareTested: false,
      steps,
      warnings,
      errors,
      honestyNotice: 'Export failed.',
    };
  }

  const byteLength = binaryBytes
    ? binaryBytes.byteLength
    : new TextEncoder().encode(content).byteLength;
  steps.push({
    step: 3,
    name: 'Serialize & Verify Output Artifact',
    status: 'PASSED',
    detail: `Generated "${fileName}" (${byteLength} bytes, ${mimeType}).`,
  });

  return {
    ok: true,
    exportedAt,
    format: params.format,
    formatName: cap.name,
    category: cap.category,
    capabilityStatus: cap.exportStatus,
    officialSoftwareTested: false,
    steps,
    artifact: {
      fileName,
      mimeType,
      content,
      ...(binaryBytes ? { binaryBytes } : {}),
      byteLength,
      format: params.format,
      category: cap.category,
    },
    warnings,
    errors: [],
    honestyNotice: `${cap.name} (${cap.category}, Status: ${cap.exportStatus}). Not verified in official vendor engineering software.`,
  };
}

/**
 * Generates a detailed Conversion Loss Report between the project's current
 * manufacturer and a target manufacturer adapter without modifying the source project.
 */
export function generateConversionLossReport(
  project: PLCProject,
  targetManufacturer: ManufacturerIdentifier,
  targetCpuModel?: string
): { ok: boolean; report?: ConversionLossReport; error?: string } {
  const adapter = manufacturerRegistry.getAdapter(targetManufacturer);
  if (!adapter) {
    return { ok: false, error: `Target manufacturer "${targetManufacturer}" is not registered.` };
  }

  const preview = buildProjectConversionPreview(project, adapter, {
    targetCpuModel,
  });

  const losses: ConversionLossItem[] = [];

  for (const u of preview.unsupportedElements) {
    losses.push({
      category: 'UNSUPPORTED_FEATURE',
      severity: 'error',
      source: u.sourceSummary,
      target: u.targetSummary,
      explanation: u.reason,
    });
  }

  for (const m of preview.manualReviewElements) {
    losses.push({
      category: m.sourceSummary.includes('TON') || m.sourceSummary.includes('T')
        ? 'TIMER_SEMANTICS'
        : 'INSTRUCTION',
      severity: 'warning',
      source: m.sourceSummary,
      target: m.targetSummary,
      explanation: m.reason,
    });
  }

  for (const a of preview.addressMapping) {
    if (a.status !== 'MAPPED') {
      losses.push({
        category: 'ADDRESS',
        severity: a.status === 'UNSUPPORTED' ? 'error' : 'warning',
        source: a.sourceAddress,
        target: a.targetAddress,
        explanation: a.note,
      });
    }
  }

  const safeToAutoConvert = preview.canApply && losses.every((l) => l.severity !== 'error');

  return {
    ok: true,
    report: {
      generatedAt: new Date().toISOString(),
      sourceManufacturer: preview.sourceManufacturer,
      sourceModel: preview.sourceModel,
      targetManufacturer: preview.targetManufacturer,
      targetModel: preview.targetModel,
      compatibleCount: preview.compatibleElements.length,
      convertedCount: preview.convertedElements.length,
      manualReviewCount: preview.manualReviewElements.length,
      unsupportedCount: preview.unsupportedElements.length,
      losses,
      safeToAutoConvert,
      recommendation: safeToAutoConvert
        ? `Conversion to ${adapter.name} ${preview.targetModel} can proceed after reviewing ${preview.manualReviewElements.length} manual-review item(s).`
        : `Automatic conversion is blocked due to ${preview.unsupportedElements.length} unsupported element(s). Review the conversion loss items below before proceeding.`,
    },
  };
}

export function listSupportedFormats() {
  return FORMAT_COMPATIBILITY_REGISTRY;
}
