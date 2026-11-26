import express from 'express';
import type { PLCProject } from '../../../../packages/shared-types/src/index.ts';
import {
  manufacturerRegistry,
  type ProjectConversionPreview,
} from '../../../../manufacturers/core/index.ts';

export function createPhase8ManufacturersRouter(): express.Router {
  const router = express.Router();

  router.get('/', (_req, res) => {
    const manufacturers = manufacturerRegistry.listManufacturers().map((a) => ({
      id: a.id,
      name: a.name,
      shortName: a.shortName,
      engineeringSoftware: a.engineeringSoftware,
      status: a.status,
      priorityTier: a.priorityTier,
      summary: a.summary,
      capabilities: a.capabilities,
      familyCount: a.families.length,
      modelCount: a.families.reduce((acc, f) => acc + f.models.length, 0),
      unsupportedFeatureWarnings: a.unsupportedFeatureWarnings,
    }));
    res.json({ manufacturers });
  });

  router.get('/:id', (req, res) => {
    const adapter = manufacturerRegistry.getAdapter(req.params.id);
    if (!adapter) {
      res.status(404).json({ error: `Manufacturer "${req.params.id}" not found.` });
      return;
    }
    res.json({
      id: adapter.id,
      name: adapter.name,
      shortName: adapter.shortName,
      engineeringSoftware: adapter.engineeringSoftware,
      status: adapter.status,
      priorityTier: adapter.priorityTier,
      summary: adapter.summary,
      families: adapter.families,
      capabilities: adapter.capabilities,
      deviceCatalogue: adapter.deviceCatalogue,
      instructionCatalogue: adapter.instructionCatalogue,
      rendererConfig: adapter.rendererConfig,
      simulatorSemantics: adapter.simulatorSemantics,
      unsupportedFeatureWarnings: adapter.unsupportedFeatureWarnings,
      documentationLinks: adapter.documentationLinks,
    });
  });

  router.get('/:id/families', (req, res) => {
    const families = manufacturerRegistry.getFamilies(req.params.id);
    if (!families) {
      res.status(404).json({ error: `Manufacturer "${req.params.id}" not found.` });
      return;
    }
    res.json({ manufacturer: req.params.id, families });
  });

  router.get('/:id/models', (req, res) => {
    const familyId = typeof req.query.familyId === 'string' ? req.query.familyId : undefined;
    const models = manufacturerRegistry.getModels(req.params.id, familyId);
    if (!models) {
      res.status(404).json({ error: `Manufacturer "${req.params.id}" not found.` });
      return;
    }
    res.json({ manufacturer: req.params.id, models });
  });

  router.get('/:id/capabilities', (req, res) => {
    const capabilities = manufacturerRegistry.getCapabilities(req.params.id);
    if (!capabilities) {
      res.status(404).json({ error: `Manufacturer "${req.params.id}" not found.` });
      return;
    }
    res.json({ manufacturer: req.params.id, capabilities });
  });

  router.get('/:id/instructions', (req, res) => {
    const instructions = manufacturerRegistry.getInstructions(req.params.id);
    if (!instructions) {
      res.status(404).json({ error: `Manufacturer "${req.params.id}" not found.` });
      return;
    }
    res.json({ manufacturer: req.params.id, instructions });
  });

  router.post('/:id/validate', (req, res) => {
    const { project, cpuModel, firmwareVersion } = (req.body ?? {}) as {
      project?: PLCProject;
      cpuModel?: string;
      firmwareVersion?: string;
    };
    if (!project || !Array.isArray(project.programs)) {
      res.status(400).json({ error: 'Provide a valid universal PLCProject.' });
      return;
    }
    const result = manufacturerRegistry.validateForManufacturer(
      project,
      req.params.id,
      cpuModel,
      firmwareVersion
    );
    res.json({ validation: result });
  });

  router.post('/conversion/preview', (req, res) => {
    const { project, targetManufacturer, targetFamilyId, targetCpuModel, targetFirmware } = (req.body ?? {}) as {
      project?: PLCProject;
      targetManufacturer?: string;
      targetFamilyId?: string;
      targetCpuModel?: string;
      targetFirmware?: string;
    };
    if (!project || !Array.isArray(project.programs) || !targetManufacturer) {
      res.status(400).json({ error: 'Provide a valid PLCProject and targetManufacturer.' });
      return;
    }
    const result = manufacturerRegistry.previewConversion(project, targetManufacturer, {
      targetFamilyId,
      targetCpuModel,
      targetFirmware,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ preview: result.preview });
  });

  router.post('/conversion/apply', (req, res) => {
    const { preview, allowManualReviewWarnings } = (req.body ?? {}) as {
      preview?: ProjectConversionPreview;
      allowManualReviewWarnings?: boolean;
    };
    if (!preview || !preview.previewProject) {
      res.status(400).json({ error: 'Provide a valid ProjectConversionPreview from /conversion/preview.' });
      return;
    }
    const applied = manufacturerRegistry.applyConversion(preview, { allowManualReviewWarnings });
    if (!applied.ok) {
      res.status(422).json({ error: applied.error });
      return;
    }
    res.json({ project: applied.project });
  });

  return router;
}
