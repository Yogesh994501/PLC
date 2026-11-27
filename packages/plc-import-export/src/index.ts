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
import { defaultExportManager } from './architecture/ExportManager.ts';
import { parsePLCopenXml } from './parsers/plcopenXml.ts';
import { parseRockwellL5X } from './parsers/rockwellL5x.ts';
import { validateUploadedFileSecurity } from './security/index.ts';
import type {
  ConversionLossItem,
  ConversionLossReport,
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
export * from './serializers/gx3IecXml.ts';
export * from './serializers/gx3LabelCsv.ts';
export * from './serializers/fx5uStructuredText.ts';
export * from './serializers/ladderSvg.ts';
export * from './architecture/ExportFormatRegistry.ts';
export * from './architecture/ExportCompatibilityChecker.ts';
export * from './architecture/ExportReportGenerator.ts';
export * from './architecture/ManufacturerExportAdapter.ts';
export * from './architecture/MitsubishiFX5UExporter.ts';
export * from './architecture/ExportManager.ts';
export { createFx5uExportVerificationProject } from '../../../manufacturers/mitsubishi/fx5u/project/examples.ts';

function decodeUploadedText(rawBytes: Uint8Array): string {
  if (rawBytes.byteLength >= 2) {
    if (rawBytes[0] === 0xff && rawBytes[1] === 0xfe) {
      return new TextDecoder('utf-16le', { fatal: false }).decode(rawBytes.subarray(2));
    }
    if (rawBytes[0] === 0xfe && rawBytes[1] === 0xff) {
      const swapped = new Uint8Array(Math.max(0, rawBytes.byteLength - 2));
      for (let i = 2; i + 1 < rawBytes.byteLength; i += 2) {
        swapped[i - 2] = rawBytes[i + 1];
        swapped[i - 1] = rawBytes[i];
      }
      return new TextDecoder('utf-16le', { fatal: false }).decode(swapped);
    }
  }
  if (
    rawBytes.byteLength >= 3 &&
    rawBytes[0] === 0xef &&
    rawBytes[1] === 0xbb &&
    rawBytes[2] === 0xbf
  ) {
    return new TextDecoder('utf-8', { fatal: false }).decode(rawBytes.subarray(3));
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(rawBytes);
}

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
      : decodeUploadedText(rawBytes);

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
  } else if (detection.format === 'plcopen_xml' || detection.format === 'gx3_iec61131_xml') {
    const res = parsePLCopenXml(text, {
      overrideManufacturer:
        params.overrideManufacturer ??
        (detection.format === 'gx3_iec61131_xml' ? 'mitsubishi' : undefined),
      fileName: params.fileName,
    });
    warnings.push(...res.warnings);
    errors.push(...res.errors);
    unresolvedElements.push(...res.unresolvedElements);
    project = res.project;
    steps.push({
      step: 5,
      name:
        detection.format === 'gx3_iec61131_xml'
          ? 'Parse GX Works3 IEC 61131-10 / PLCopen XML'
          : 'Parse PLCopen XML TC6 0201',
      status: res.ok ? (res.unresolvedElements.length > 0 ? 'WARNING' : 'PASSED') : 'FAILED',
      detail: res.ok
        ? `Parsed XML project "${project?.name}" (${res.unresolvedElements.length} unresolved element(s) preserved).`
        : res.errors.join(' | '),
    });
  } else if (detection.format === 'gx3_label_csv') {
    const msg =
      'GX Works3 Global Label CSV (.gx3.labels.csv) stores device tags and comments only (no ladder rungs). Import a .gx3.xml, .fx5u.il.txt, or .plc.json file to load ladder logic.';
    errors.push(msg);
    steps.push({
      step: 5,
      name: 'Inspect GX Works3 Global Label CSV',
      status: 'FAILED',
      detail: msg,
    });
  } else if (detection.format === 'mitsubishi_st') {
    const msg =
      'FX5U Structured Text (.fx5u.st.txt) is an experimental generated ST reference output; structured ST-to-ladder reverse compilation is not enabled. Import .fx5u.il.txt, .gx3.xml, or .plc.json instead.';
    errors.push(msg);
    steps.push({
      step: 5,
      name: 'Inspect FX5U Structured Text',
      status: 'FAILED',
      detail: msg,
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
  return defaultExportManager.exportProject(params);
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
