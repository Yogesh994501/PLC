import express from 'express';
import type { ManufacturerIdentifier, PLCProject } from '../../../../packages/shared-types/src/index.ts';
import {
  detectProjectFormat,
  exportProjectFile,
  generateConversionLossReport,
  importProjectFile,
  listSupportedFormats,
  validateUploadedFileSecurity,
  type ProjectFormatId,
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

  router.post('/export', (req, res) => {
    const { project, format, targetSelection } = (req.body ?? {}) as {
      project?: PLCProject;
      format?: ProjectFormatId;
      targetSelection?: import('../../../../packages/plc-import-export/src/index.ts').TargetExportSelection;
    };
    if (!project || !Array.isArray(project.programs) || !format) {
      res.status(400).json({ error: 'Provide a valid universal PLCProject and target format.' });
      return;
    }
    const report = exportProjectFile({ project, format, targetSelection });
    res.status(report.ok ? 200 : 422).json({ report });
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
