import express from 'express';
import crypto from 'node:crypto';
import type { PLCProject } from '../../../../packages/shared-types/src/index.ts';
import { validatePLCProject } from '../../../../packages/plc-validation/src/index.ts';
import {
  PLCSimulatorEngine,
  SIMULATION_SCENARIOS,
  SIMULATION_SAFETY_NOTICE,
} from '../../../../packages/plc-simulator/src/index.ts';

interface ManagedSession {
  id: string;
  createdAt: string;
  lastTouchedAt: number;
  engine: PLCSimulatorEngine;
}

const MAX_ACTIVE_SESSIONS = 50;

export function createPhase7SimulationRouter(): express.Router {
  const router = express.Router();
  const sessions = new Map<string, ManagedSession>();

  const pruneSessions = () => {
    if (sessions.size < MAX_ACTIVE_SESSIONS) return;
    const oldest = Array.from(sessions.values()).sort((a, b) => a.lastTouchedAt - b.lastTouchedAt);
    while (sessions.size >= MAX_ACTIVE_SESSIONS && oldest.length > 0) {
      const victim = oldest.shift();
      if (victim) sessions.delete(victim.id);
    }
  };

  const getSession = (id: string): ManagedSession | undefined => {
    const s = sessions.get(id);
    if (s) s.lastTouchedAt = Date.now();
    return s;
  };

  // Validate any universal PLCProject deterministically
  router.post('/validation/project', (req, res) => {
    const project = req.body?.project as PLCProject | undefined;
    if (!project || typeof project !== 'object' || !Array.isArray(project.programs)) {
      res.status(400).json({ error: 'Invalid PLCProject payload: missing programs array.' });
      return;
    }
    const report = validatePLCProject(project);
    res.json({ report });
  });

  // List repeatable educational simulation scenarios
  router.get('/simulation/scenarios', (_req, res) => {
    res.json({
      safetyNotice: SIMULATION_SAFETY_NOTICE,
      scenarios: SIMULATION_SCENARIOS.map((s) => ({
        id: s.id,
        code: s.code,
        title: s.title,
        subtitle: s.subtitle,
        suggestedSteps: s.suggestedSteps,
      })),
    });
  });

  // Create a new isolated simulation session
  router.post('/simulation/sessions', (req, res) => {
    const { project, scenarioId, config } = (req.body ?? {}) as {
      project?: PLCProject;
      scenarioId?: string;
      config?: { scanIntervalMs?: number; defaultTimerBaseMs?: number };
    };

    let targetProject = project;
    if (!targetProject && typeof scenarioId === 'string') {
      const scenario = SIMULATION_SCENARIOS.find((s) => s.id === scenarioId);
      if (!scenario) {
        res.status(404).json({ error: `Unknown simulation scenario "${scenarioId}".` });
        return;
      }
      targetProject = scenario.buildProject();
    }

    if (!targetProject || !Array.isArray(targetProject.programs)) {
      res.status(400).json({ error: 'Provide a valid universal PLCProject or scenarioId.' });
      return;
    }

    pruneSessions();
    const id = `sim_${crypto.randomBytes(6).toString('hex')}`;
    const engine = new PLCSimulatorEngine(targetProject, {
      scanIntervalMs:
        typeof config?.scanIntervalMs === 'number'
          ? Math.max(10, Math.min(2000, Math.trunc(config.scanIntervalMs)))
          : undefined,
      defaultTimerBaseMs:
        typeof config?.defaultTimerBaseMs === 'number'
          ? Math.max(1, Math.min(1000, Math.trunc(config.defaultTimerBaseMs)))
          : undefined,
    });

    sessions.set(id, {
      id,
      createdAt: new Date().toISOString(),
      lastTouchedAt: Date.now(),
      engine,
    });

    res.status(201).json({
      sessionId: id,
      snapshot: engine.getSnapshot(),
    });
  });

  router.get('/simulation/sessions/:sessionId', (req, res) => {
    const s = getSession(req.params.sessionId);
    if (!s) {
      res.status(404).json({ error: 'Simulation session not found.' });
      return;
    }
    res.json({ sessionId: s.id, snapshot: s.engine.getSnapshot() });
  });

  router.post('/simulation/sessions/:sessionId/start', (req, res) => {
    const s = getSession(req.params.sessionId);
    if (!s) {
      res.status(404).json({ error: 'Simulation session not found.' });
      return;
    }
    res.json({ sessionId: s.id, snapshot: s.engine.start() });
  });

  router.post('/simulation/sessions/:sessionId/pause', (req, res) => {
    const s = getSession(req.params.sessionId);
    if (!s) {
      res.status(404).json({ error: 'Simulation session not found.' });
      return;
    }
    res.json({ sessionId: s.id, snapshot: s.engine.pause() });
  });

  router.post('/simulation/sessions/:sessionId/resume', (req, res) => {
    const s = getSession(req.params.sessionId);
    if (!s) {
      res.status(404).json({ error: 'Simulation session not found.' });
      return;
    }
    res.json({ sessionId: s.id, snapshot: s.engine.resume() });
  });

  router.post('/simulation/sessions/:sessionId/stop', (req, res) => {
    const s = getSession(req.params.sessionId);
    if (!s) {
      res.status(404).json({ error: 'Simulation session not found.' });
      return;
    }
    res.json({ sessionId: s.id, snapshot: s.engine.stop() });
  });

  router.post('/simulation/sessions/:sessionId/reset', (req, res) => {
    const s = getSession(req.params.sessionId);
    if (!s) {
      res.status(404).json({ error: 'Simulation session not found.' });
      return;
    }
    res.json({ sessionId: s.id, snapshot: s.engine.reset() });
  });

  router.post('/simulation/sessions/:sessionId/step', (req, res) => {
    const s = getSession(req.params.sessionId);
    if (!s) {
      res.status(404).json({ error: 'Simulation session not found.' });
      return;
    }
    const rawDt = req.body?.dtMs;
    const dtMs =
      typeof rawDt === 'number' && Number.isFinite(rawDt)
        ? Math.max(1, Math.min(60000, Math.trunc(rawDt)))
        : undefined;
    res.json({ sessionId: s.id, snapshot: s.engine.stepScan(dtMs) });
  });

  router.post('/simulation/sessions/:sessionId/inputs', (req, res) => {
    const s = getSession(req.params.sessionId);
    if (!s) {
      res.status(404).json({ error: 'Simulation session not found.' });
      return;
    }
    const { address, value, pulseScans } = (req.body ?? {}) as {
      address?: string;
      value?: boolean;
      pulseScans?: number;
    };
    if (!address || typeof address !== 'string') {
      res.status(400).json({ error: 'Missing input address.' });
      return;
    }
    const snapshot =
      typeof pulseScans === 'number'
        ? s.engine.pulsePhysicalInput(address, pulseScans)
        : typeof value === 'boolean'
          ? s.engine.setPhysicalInput(address, value)
          : s.engine.togglePhysicalInput(address);
    res.json({ sessionId: s.id, snapshot });
  });

  router.post('/simulation/sessions/:sessionId/registers', (req, res) => {
    const s = getSession(req.params.sessionId);
    if (!s) {
      res.status(404).json({ error: 'Simulation session not found.' });
      return;
    }
    const { address, value } = (req.body ?? {}) as { address?: string; value?: number };
    if (!address || typeof address !== 'string' || typeof value !== 'number' || !Number.isFinite(value)) {
      res.status(400).json({ error: 'Provide a valid register address and numeric value.' });
      return;
    }
    res.json({ sessionId: s.id, snapshot: s.engine.setRegisterValue(address, value) });
  });

  router.delete('/simulation/sessions/:sessionId', (req, res) => {
    const existed = sessions.delete(req.params.sessionId);
    res.json({ deleted: existed });
  });

  return router;
}
