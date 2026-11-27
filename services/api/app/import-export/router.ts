import express from 'express';
import type { ManufacturerIdentifier, PLCProject } from '../../../../packages/shared-types/src/index.ts';
import {
  defaultExportManager,
  detectProjectFormat,
  generateConversionLossReport,
  importProjectFile,
  listSupportedFormats,
  resolveDefaultTargetSelection,
  validateUploadedFileSecurity,
  type ProjectFormatId,
  type TargetExportSelection,
} from '../../../../packages/plc-import-export/src/index.ts';

export function createPhase9ImportExportRouter(): express.Router {
  const router = express.Router();

  router.get('/formats', (_req, res) => {
    res.json({
      formats: listSupportedFormats(),
      honestyNotice:
        'PLC GENIUS distinguishes native vendor formats from generic exchange formats and never claims official vendor software verification without real verification records.',
    });
  });

  router.post('/detect', (req, res) => {
    const { fileName, content } = (req.body ?? {}) as { fileName?: string; content?: string };
    if (!fileName || typeof fileName !== 'string' || typeof content !== 'string') {
      res.status(400).json({ error: 'Provide fileName and string content.' });
      return;
    }
    const security = validateUploadedFileSecurity({ fileName, content });
    if (!security.safe) {
      res.status(400).json({ error: 'File rejected by security checks.', security });
      return;
    }
    const detection = detectProjectFormat({ fileName, content });
    res.json({ security, detection });
  });

  router.post('/import', (req, res) => {
    const { fileName, content, overrideManufacturer } = (req.body ?? {}) as {
      fileName?: string;
      content?: string;
      overrideManufacturer?: ManufacturerIdentifier;
    };
    if (!fileName || typeof fileName !== 'string' || typeof content !== 'string') {
      res.status(400).json({ error: 'Provide fileName and string content.' });
      return;
    }
    const report = importProjectFile({ fileName, content, overrideManufacturer });
    res.status(report.ok ? 200 : 422).json({ report });
  });

  router.post('/preview', (req, res) => {
    const { project, format, targetSelection } = (req.body ?? {}) as {
      project?: PLCProject;
      format?: ProjectFormatId;
      targetSelection?: TargetExportSelection;
    };
    if (!project || !Array.isArray(project.programs)) {
      res.status(400).json({ error: 'Provide a valid universal PLCProject for export preview.' });
      return;
    }
    const selection = targetSelection ?? resolveDefaultTargetSelection(project);
    const resolvedFormat: ProjectFormatId =
      format ?? (selection.manufacturer === 'mitsubishi' ? 'gx3_iec61131_xml' : 'plcopen_xml');
    const result = defaultExportManager.previewExport(project, selection, resolvedFormat);
    res.status(200).json(result);
  });

  router.post('/report', (req, res) => {
    const { project, format, targetSelection } = (req.body ?? {}) as {
      project?: PLCProject;
      format?: ProjectFormatId;
      targetSelection?: TargetExportSelection;
    };
    if (!project || !Array.isArray(project.programs)) {
      res.status(400).json({ error: 'Provide a valid universal PLCProject for export report.' });
      return;
    }
    const selection = targetSelection ?? resolveDefaultTargetSelection(project);
    const resolvedFormat: ProjectFormatId =
      format ?? (selection.manufacturer === 'mitsubishi' ? 'gx3_iec61131_xml' : 'plcopen_xml');
    const report = defaultExportManager.buildReport({
      project,
      format: resolvedFormat,
      targetSelection: selection,
    });
    const textReport = defaultExportManager.reporter.formatTextReport(
      project,
      report.compatibility,
      report
    );
    res.status(200).json({ report, textReport });
  });

  router.post('/export', (req, res) => {
    const { project, format, targetSelection, svgMarkup } = (req.body ?? {}) as {
      project?: PLCProject;
      format?: ProjectFormatId;
      targetSelection?: TargetExportSelection;
      svgMarkup?: string;
    };
    if (!project || !Array.isArray(project.programs) || !format) {
      res.status(400).json({ error: 'Provide a valid universal PLCProject and target format.' });
      return;
    }
    const report = defaultExportManager.exportProject({
      project,
      format,
      targetSelection,
      svgMarkup,
    });
    const binaryBase64 = report.artifact?.binaryBytes
      ? Buffer.from(report.artifact.binaryBytes).toString('base64')
      : undefined;
    const responseReport =
      report.artifact && binaryBase64
        ? {
            ...report,
            artifact: {
              ...report.artifact,
              binaryBase64,
            },
          }
        : report;
    res.status(report.ok ? 200 : 422).json({ report: responseReport });
  });

  router.post('/conversion-report', (req, res) => {
    const { project, targetManufacturer, targetCpuModel } = (req.body ?? {}) as {
      project?: PLCProject;
      targetManufacturer?: ManufacturerIdentifier;
      targetCpuModel?: string;
    };
    if (!project || !Array.isArray(project.programs) || !targetManufacturer) {
      res.status(400).json({ error: 'Provide a valid universal PLCProject and targetManufacturer.' });
      return;
    }
    const result = generateConversionLossReport(project, targetManufacturer, targetCpuModel);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ report: result.report });
  });

  return router;
}
