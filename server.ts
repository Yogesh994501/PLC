import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';
import type { ViteDevServer } from 'vite';
import { optionalAuth, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  DatabaseNotConfiguredError,
  closeDbPool,
  isDatabaseConfigured,
} from './src/db/index.ts';
import {
  appendChatMessages,
  clearChatHistory,
  deleteUserProject,
  listChatHistory,
  listUserProjects,
  upsertUserProject,
} from './src/db/repository.ts';
import type {
  DeviceSymbolEntry,
  LadderElement,
  LadderRung,
  LadderSeriesNode,
  ManufacturerId,
  PLCProject,
} from './src/core/types.ts';
import { validateProject } from './src/validation/validator.ts';
import { createPhase6AIRouter } from './services/api/app/ai/index.ts';
import { resolveGeminiModel } from './services/api/app/ai/providers/gemini.ts';
import { isValidConfiguredApiKey, redactSecrets } from './services/api/app/ai/providers/key-utils.ts';
import { SlidingWindowRateLimiter } from './services/api/app/ai/orchestration/rate-limit.ts';
import { extractRateLimitClientKey } from './services/api/app/ai/orchestration/router.ts';
import { createPhase7SimulationRouter } from './services/api/app/simulation/router.ts';
import { createPhase8ManufacturersRouter } from './services/api/app/manufacturers/router.ts';
import { createPhase9ImportExportRouter } from './services/api/app/import-export/router.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
]);
const MAX_AUDIO_DECODED_BYTES = 10 * 1024 * 1024;
const MAX_AUDIO_BASE64_CHARS = Math.ceil((MAX_AUDIO_DECODED_BYTES * 4) / 3) + 16;
const SUPPORTED_WORKSPACE_MFGS = new Set<ManufacturerId>([
  'mitsubishi',
  'siemens',
  'rockwell',
  'omron',
  'schneider',
]);

function normalizeElementForValidation(raw: unknown, fallbackId: string): LadderElement | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === 'string' && item.id.trim() ? item.id : fallbackId;
  const address = typeof item.address === 'string' ? item.address : 'M0';
  const symbol = typeof item.symbol === 'string' ? item.symbol : undefined;
  const comment = typeof item.comment === 'string' ? item.comment : undefined;
  if (item.kind === 'coil') {
    const coilType =
      item.coilType === 'SET' || item.coilType === 'RST' || item.coilType === 'NEG'
        ? item.coilType
        : 'OUT';
    return { id, kind: 'coil', coilType, address, symbol, comment };
  }
  if (item.kind === 'instruction') {
    const p =
      item.params && typeof item.params === 'object'
        ? (item.params as Record<string, unknown>)
        : {};
    return {
      id,
      kind: 'instruction',
      op: (typeof item.op === 'string' ? item.op : 'TON') as LadderElement & { kind: 'instruction' } extends { op: infer O } ? O : never,
      address,
      symbol,
      comment,
      params: {
        target: typeof p.target === 'string' ? p.target : address,
        presetOrSrcA: typeof p.presetOrSrcA === 'string' ? p.presetOrSrcA : '',
        ...(typeof p.srcB === 'string' ? { srcB: p.srcB } : {}),
        ...(typeof p.timebaseMs === 'number' ? { timebaseMs: p.timebaseMs } : {}),
      },
    };
  }
  const contactType =
    item.contactType === 'NC' ||
    item.contactType === 'POS_EDGE' ||
    item.contactType === 'NEG_EDGE'
      ? item.contactType
      : 'NO';
  return { id, kind: 'contact', contactType, address, symbol, comment };
}

function normalizeSeriesNodesForValidation(rawNodes: unknown, prefix: string): LadderSeriesNode[] {
  if (!Array.isArray(rawNodes)) return [];
  const out: LadderSeriesNode[] = [];
  rawNodes.forEach((node, idx) => {
    if (!node || typeof node !== 'object') return;
    const obj = node as Record<string, unknown>;
    const nodeId = typeof obj.id === 'string' && obj.id.trim() ? obj.id : `${prefix}-n${idx}`;
    if (obj.nodeType === 'parallel' && Array.isArray(obj.branches)) {
      out.push({
        id: nodeId,
        nodeType: 'parallel',
        branches: obj.branches.map((branch, bIdx) =>
          normalizeSeriesNodesForValidation(branch, `${nodeId}-b${bIdx}`)
        ),
      });
      return;
    }
    const element = normalizeElementForValidation(obj.element, `${nodeId}-el`);
    if (element) {
      out.push({ id: nodeId, nodeType: 'element', element });
    }
  });
  return out;
}

function buildGeneratedLadderValidationProject(
  parsed: Record<string, unknown>,
  targetMfg: string,
  targetModel: string
): PLCProject {
  const manufacturer: ManufacturerId = SUPPORTED_WORKSPACE_MFGS.has(targetMfg as ManufacturerId)
    ? (targetMfg as ManufacturerId)
    : 'mitsubishi';
  const rawRungs = Array.isArray(parsed.rungs) ? parsed.rungs : [];
  const rungs: LadderRung[] = rawRungs.map((raw, idx) => {
    const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const rungId = typeof r.id === 'string' && r.id.trim() ? r.id : `ai-rung-${idx + 1}`;
    const rawOutputs = Array.isArray(r.outputs) ? r.outputs : [];
    const outputs = rawOutputs
      .map((el, oIdx) => normalizeElementForValidation(el, `${rungId}-out-${oIdx}`))
      .filter((el): el is LadderElement => el !== null);
    return {
      id: rungId,
      number: typeof r.number === 'number' ? r.number : idx + 1,
      title: typeof r.title === 'string' ? r.title : `Rung ${idx + 1}`,
      comment: typeof r.comment === 'string' ? r.comment : '',
      inputNodes: normalizeSeriesNodesForValidation(r.inputNodes, rungId),
      outputs,
    };
  });

  const rawIO = Array.isArray(parsed.proposedIO) ? parsed.proposedIO : [];
  const symbols: DeviceSymbolEntry[] = rawIO
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) => ({
      address: typeof entry.address === 'string' ? entry.address : 'M0',
      symbol: typeof entry.symbol === 'string' ? entry.symbol : 'SYM',
      category:
        entry.category === 'INPUT' ||
        entry.category === 'OUTPUT' ||
        entry.category === 'INTERNAL' ||
        entry.category === 'TIMER' ||
        entry.category === 'COUNTER' ||
        entry.category === 'DATA'
          ? entry.category
          : 'INTERNAL',
      dataType: 'BOOL',
      comment: typeof entry.comment === 'string' ? entry.comment : '',
    }));

  const nowIso = new Date().toISOString();
  return {
    id: 'ai-generated-preview',
    name: typeof parsed.programName === 'string' ? parsed.programName : 'AI Generated Ladder',
    description: typeof parsed.summary === 'string' ? parsed.summary : '',
    manufacturer,
    plcModel: targetModel,
    firmware: '1.0',
    version: '1.0.0',
    createdAt: nowIso,
    updatedAt: nowIso,
    programs: [
      {
        id: 'prog-main',
        name: 'MAIN',
        programType: 'MAIN',
        networks: [{ id: 'net-1', name: 'Main Network', description: '', rungs }],
      },
    ],
    symbols,
    history: [],
  };
}

function sendDatabaseRouteError(res: express.Response, error: unknown, fallbackMessage: string): void {
  if (error instanceof DatabaseNotConfiguredError) {
    res.status(503).json({ error: error.message, code: 'DATABASE_NOT_CONFIGURED' });
    return;
  }
  res.status(500).json({ error: fallbackMessage });
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!isValidConfiguredApiKey(apiKey)) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in Settings > Secrets to enable AI features.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const LADDER_ELEMENT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    id: { type: Type.STRING },
    kind: { type: Type.STRING, description: 'Must be "contact", "coil", or "instruction"' },
    contactType: { type: Type.STRING, description: 'For contacts: "NO", "NC", "POS_EDGE", or "NEG_EDGE"' },
    coilType: { type: Type.STRING, description: 'For coils: "OUT", "SET", "RST", or "NEG"' },
    op: {
      type: Type.STRING,
      description: 'For instructions: "TON", "TOF", "CTU", "CTD", "CMP_EQ", "CMP_GT", "CMP_LT", "MOV", "ADD", "SUB", "MUL", or "DIV"',
    },
    address: { type: Type.STRING, description: 'Manufacturer-valid PLC device address' },
    symbol: { type: Type.STRING, description: 'Concise uppercase industrial tag name (max 14 chars)' },
    comment: { type: Type.STRING },
    params: {
      type: Type.OBJECT,
      properties: {
        target: { type: Type.STRING },
        presetOrSrcA: { type: Type.STRING },
        srcB: { type: Type.STRING },
        timebaseMs: { type: Type.NUMBER },
      },
    },
  },
  required: ['id', 'kind', 'address'],
};

const SERIES_LEAF_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    id: { type: Type.STRING },
    nodeType: { type: Type.STRING, description: 'Must be "element"' },
    element: LADDER_ELEMENT_SCHEMA,
  },
  required: ['id', 'nodeType', 'element'],
};

const SERIES_NODE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    id: { type: Type.STRING },
    nodeType: { type: Type.STRING, description: '"element" or "parallel"' },
    element: LADDER_ELEMENT_SCHEMA,
    branches: {
      type: Type.ARRAY,
      description: 'When nodeType is "parallel", array of 2+ branches (each branch is an array of element nodes)',
      items: {
        type: Type.ARRAY,
        items: SERIES_LEAF_SCHEMA,
      },
    },
  },
  required: ['id', 'nodeType'],
};

const AI_LADDER_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING, description: 'Brief engineering summary of the generated/modified control logic.' },
    clarifications: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Specific engineering questions about missing wiring polarity, sensor types, physical I/O mapping, or interlocks.',
    },
    safetyNotes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Industrial safety warnings (e.g., hardwired E-stop safety relay requirement).',
    },
    proposedIO: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          address: { type: Type.STRING },
          symbol: { type: Type.STRING },
          category: { type: Type.STRING, description: '"INPUT", "OUTPUT", "INTERNAL", "TIMER", "COUNTER", or "DATA"' },
          comment: { type: Type.STRING },
        },
        required: ['address', 'symbol', 'category', 'comment'],
      },
    },
    rungs: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          number: { type: Type.INTEGER },
          title: { type: Type.STRING },
          comment: { type: Type.STRING },
          inputNodes: {
            type: Type.ARRAY,
            items: SERIES_NODE_SCHEMA,
          },
          outputs: {
            type: Type.ARRAY,
            items: LADDER_ELEMENT_SCHEMA,
          },
        },
        required: ['id', 'number', 'title', 'comment', 'inputNodes', 'outputs'],
      },
    },
    rungExplanations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          rungNumber: { type: Type.INTEGER },
          explanation: { type: Type.STRING },
        },
        required: ['rungNumber', 'explanation'],
      },
    },
  },
  required: ['summary', 'clarifications', 'safetyNotes', 'proposedIO', 'rungs', 'rungExplanations'],
};

async function startServer() {
  const app = express();
  if (process.env.TRUST_PROXY === 'true') {
    app.set('trust proxy', 1);
  }

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=()');
    if (process.env.NODE_ENV === 'production') {
      if (process.env.ALLOW_IFRAME_EMBEDDING !== 'true') {
        res.setHeader('X-Frame-Options', 'SAMEORIGIN');
      }
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self' https://apis.google.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://accounts.google.com https://*.googleapis.com https://*.firebaseapp.com; frame-src 'self' blob: https://*.firebaseapp.com https://accounts.google.com;"
      );
    }
    next();
  });

  const legacyAiLimiter = new SlidingWindowRateLimiter({
    windowMs: 60_000,
    maxRequests: Number(process.env.AI_RATE_LIMIT_MAX) || 30,
  });

  const legacyAiRateLimit = (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    const check = legacyAiLimiter.check(extractRateLimitClientKey(req));
    res.setHeader('X-RateLimit-Remaining', String(check.remaining));
    if (!check.allowed) {
      res.setHeader('Retry-After', String(check.retryAfterSeconds));
      res.status(429).json({
        error: `AI request rate limit exceeded. Please retry in ${check.retryAfterSeconds} seconds.`,
        code: 'RATE_LIMIT_EXCEEDED',
        retryAfterSeconds: check.retryAfterSeconds,
      });
      return;
    }
    next();
  };

  const largeJsonParser = express.json({ limit: '15mb' });
  const defaultJsonParser = express.json({ limit: '2mb' });

  // Rate-limit /api/audio/transcribe BEFORE 15 MB JSON parsing to block unauthenticated payload DoS.
  app.post('/api/audio/transcribe', legacyAiRateLimit, largeJsonParser);
  app.use('/api/v1/import-export/import', largeJsonParser);
  app.use('/api/v1/import-export/detect', largeJsonParser);
  app.use('/api/v1/import-export/export', largeJsonParser);
  app.use('/api/v1/import-export/preview', largeJsonParser);
  app.use('/api/v1/import-export/report', largeJsonParser);
  app.use('/api/v1/import-export/conversion-report', largeJsonParser);
  app.use((req, res, next) => {
    if (
      (req.method === 'POST' && req.path === '/api/audio/transcribe') ||
      req.path === '/api/v1/import-export/import' ||
      req.path === '/api/v1/import-export/detect' ||
      req.path === '/api/v1/import-export/export' ||
      req.path === '/api/v1/import-export/preview' ||
      req.path === '/api/v1/import-export/report' ||
      req.path === '/api/v1/import-export/conversion-report'
    ) {
      next();
      return;
    }
    defaultJsonParser(req, res, next);
  });

  app.use(
    (
      err: Error & { type?: string; status?: number },
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err?.type === 'entity.too.large' || err?.status === 413) {
        res.status(413).json({
          error: 'Request JSON payload exceeds the maximum allowed size for this endpoint.',
          code: 'PAYLOAD_TOO_LARGE',
        });
        return;
      }
      if (err?.type === 'entity.parse.failed' || err?.status === 400) {
        res.status(400).json({
          error: 'Malformed JSON request body.',
          code: 'INVALID_JSON',
        });
        return;
      }
      next(err);
    }
  );

  app.get('/favicon.ico', (_req, res) => {
    res.status(204).end();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'plc-genius-api',
      timestamp: new Date().toISOString(),
      aiProvider: 'gemini',
      aiConfigured: isValidConfiguredApiKey(process.env.GEMINI_API_KEY),
      dbConfigured: isDatabaseConfigured(),
    });
  });

  // Phase 6: Provider-Independent AI Ladder Generation & Engineering Assistant API (Gemini-default)
  app.use('/api/v1/ai', createPhase6AIRouter());

  // Phase 7: Deterministic PLC Validation & Scan-Cycle Simulator API
  app.use('/api/v1', createPhase7SimulationRouter());

  // Phase 8: Multi-Manufacturer PLC Ecosystem API
  app.use('/api/v1/manufacturers', createPhase8ManufacturersRouter());

  // Phase 9: Safe Project Import/Export & Compatibility API
  app.use('/api/v1/import-export', createPhase9ImportExportRouter());

  // Protected Cloud SQL Project Routes
  app.get('/api/projects', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projects = await listUserProjects(req.user!.uid);
      res.json({ projects });
    } catch (error) {
      sendDatabaseRouteError(res, error, 'Unable to load saved projects right now.');
    }
  });

  app.put('/api/projects/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const project = req.body as PLCProject;
      if (!project || typeof project !== 'object' || !project.name || !project.manufacturer) {
        res.status(400).json({ error: 'Invalid PLC project payload.' });
        return;
      }
      const normalized: PLCProject = { ...project, id: req.params.id };
      const saved = await upsertUserProject(
        req.user!.uid,
        req.user!.email || '',
        req.user!.name || '',
        normalized
      );
      res.json({ project: saved });
    } catch (error) {
      sendDatabaseRouteError(res, error, 'Unable to save project right now.');
    }
  });

  app.delete('/api/projects/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const deleted = await deleteUserProject(req.user!.uid, req.params.id);
      res.json({ deleted });
    } catch (error) {
      sendDatabaseRouteError(res, error, 'Unable to delete project right now.');
    }
  });

  // Protected Cloud SQL Chat History Routes
  app.get('/api/chat/:projectId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const messages = await listChatHistory(req.user!.uid, req.params.projectId);
      res.json({ messages });
    } catch (error) {
      sendDatabaseRouteError(res, error, 'Unable to load conversation history.');
    }
  });

  app.delete('/api/chat/:projectId', requireAuth, async (req: AuthRequest, res) => {
    try {
      await clearChatHistory(req.user!.uid, req.params.projectId);
      res.json({ cleared: true });
    } catch (error) {
      sendDatabaseRouteError(res, error, 'Unable to clear conversation history.');
    }
  });

  // Microphone Audio Transcription using gemini-3.5-transcribe
  app.post('/api/audio/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType } = req.body as {
        audioBase64?: string;
        mimeType?: string;
      };

      if (!audioBase64 || typeof audioBase64 !== 'string') {
        res.status(400).json({ error: 'Missing recorded audio data.' });
        return;
      }

      if (audioBase64.length > MAX_AUDIO_BASE64_CHARS) {
        res.status(413).json({ error: 'Audio recording exceeds the 10 MB maximum size.' });
        return;
      }

      const decodedBytes = Buffer.from(audioBase64, 'base64').byteLength;
      if (decodedBytes === 0 || decodedBytes > MAX_AUDIO_DECODED_BYTES) {
        res.status(decodedBytes === 0 ? 400 : 413).json({
          error:
            decodedBytes === 0
              ? 'Recorded audio payload is empty or invalid.'
              : 'Audio recording exceeds the 10 MB maximum size.',
        });
        return;
      }

      const rawMime = typeof mimeType === 'string' && mimeType.trim() ? mimeType : 'audio/webm';
      const safeMime = rawMime.split(';')[0].trim().toLowerCase();
      if (!ALLOWED_AUDIO_MIME_TYPES.has(safeMime)) {
        res.status(400).json({
          error: `Unsupported audio format "${safeMime}". Supported MIME types: audio/webm, audio/mp4, audio/ogg, audio/wav, audio/mpeg.`,
        });
        return;
      }

      const ai = createGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: safeMime,
                data: audioBase64,
              },
            },
            {
              text: 'Transcribe this audio clearly and accurately, preserving industrial PLC addresses (such as X0, Y0, M0, T0, C0, %I0.0, %Q0.0) and automation engineering terms.',
            },
          ],
        },
      });

      const text = (response.text || '').trim();
      if (!text) {
        res.status(422).json({ error: 'No speech was detected in the recording.' });
        return;
      }

      res.json({ text });
    } catch (error) {
      const err = error as Error & { status?: number };
      const message = redactSecrets(err.message || 'Audio transcription failed.');
      const status =
        message.includes('GEMINI_API_KEY')
          ? 503
          : err.status && err.status >= 400 && err.status < 600
            ? err.status
            : 500;
      res.status(status).json({ error: message });
    }
  });

  // Multi-Turn PLC Engineering Chat using resolved Gemini text model
  app.post('/api/ai/chat', optionalAuth, legacyAiRateLimit, async (req: AuthRequest, res) => {
    try {
      const { message, history, projectId, projectContext } = req.body as {
        message?: string;
        history?: Array<{ role: 'user' | 'model'; content: string }>;
        projectId?: string;
        projectContext?: {
          name?: string;
          manufacturer?: string;
          plcModel?: string;
          rungCount?: number;
          symbols?: Array<{ address: string; symbol: string; comment?: string }>;
        };
      };

      if (!message || typeof message !== 'string' || !message.trim()) {
        res.status(400).json({ error: 'Please enter an engineering question.' });
        return;
      }

      const ai = createGeminiClient();
      const ctxSummary = projectContext
        ? `Active PLC Project: "${projectContext.name || 'Untitled'}" | Target: ${projectContext.plcModel || 'Generic PLC'} (${projectContext.manufacturer || 'universal'}) | Rungs: ${projectContext.rungCount ?? 0} | Key Symbols: ${(projectContext.symbols || [])
            .slice(0, 16)
            .map((s) => `${s.address}=${s.symbol}`)
            .join(', ')}`
        : 'No specific project metadata attached.';

      const systemInstruction = `You are a principal industrial automation and PLC ladder logic engineer assisting inside PLC GENIUS.
${ctxSummary}

Guidelines:
- Give concise, practical, standards-accurate answers covering IEC 61131-3 Ladder Logic, Mitsubishi MELSEC FX5U (octal X/Y addressing), Siemens S7-1200, Rockwell CompactLogix, timers, counters, interlocks, and scan cycle behavior.
- Never claim that generated diagrams were compiled inside vendor engineering software unless the user explicitly runs it there.
- Always remind engineers that standard PLC ladder logic must never replace certified hardwired safety relays or safety PLCs for emergency stops and safety-critical interlocks.
- Keep responses focused and scannable.`;

      const formattedHistory = Array.isArray(history)
        ? history
            .filter(
              (h) =>
                (h.role === 'user' || h.role === 'model') &&
                typeof h.content === 'string' &&
                h.content.trim().length > 0
            )
            .slice(-20)
            .map((h) => ({
              role: h.role,
              parts: [{ text: h.content }],
            }))
        : [];

      const chat = ai.chats.create({
        model: resolveGeminiModel(process.env.GEMINI_MODEL),
        history: formattedHistory,
        config: {
          systemInstruction,
        },
      });

      const response = await chat.sendMessage({ message: message.trim() });
      const reply = (response.text || '').trim();
      if (!reply) {
        res.status(502).json({ error: 'The AI assistant returned an empty response.' });
        return;
      }

      if (req.user && projectId) {
        try {
          await appendChatMessages(
            req.user.uid,
            req.user.email || '',
            req.user.name || '',
            projectId,
            [
              { role: 'user', content: message.trim() },
              { role: 'model', content: reply },
            ]
          );
        } catch (dbErr) {
          console.error('Failed to persist chat turn:', dbErr);
        }
      }

      res.json({ reply });
    } catch (error) {
      const err = error as Error & { status?: number };
      const message = redactSecrets(err.message || 'Engineering chat request failed.');
      const status =
        message.includes('GEMINI_API_KEY')
          ? 503
          : err.status && err.status >= 400 && err.status < 600
            ? err.status
            : 500;
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/ai/ladder', optionalAuth, legacyAiRateLimit, async (req, res) => {
    try {
      const { prompt, mode, manufacturer, plcModel, currentProject } = req.body as {
        prompt?: string;
        mode?: 'generate' | 'modify';
        manufacturer?: string;
        plcModel?: string;
        currentProject?: unknown;
      };

      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Please enter a machine control description or modification request.' });
        return;
      }

      const ai = createGeminiClient();
      const targetMfg = manufacturer || 'mitsubishi';
      const targetModel = plcModel || 'MELSEC iQ-F FX5U-32MR/ES';

      const addressingRules =
        targetMfg === 'mitsubishi'
          ? 'Mitsubishi FX5U addressing: X0..X7, X10..X17 (OCTAL ONLY - NEVER use digits 8 or 9 in X or Y!), Y0..Y7, Y10..Y17 (OCTAL), M0..M7679 (internal relays), T0..T511 (100ms timers with K-presets like K50 for 5.0 seconds, timebaseMs: 100), C0..C255 (counters with K-presets), D0..D7999 (data registers).'
          : targetMfg === 'siemens'
            ? 'Siemens S7-1200 addressing: %I0.0..%I0.7 (inputs), %Q0.0..%Q0.7 (outputs), %M0.0..%M10.7 (memory bits), T0..T255 (timers with T#5000ms presets, timebaseMs: 1), C0..C255 (counters), %MW0..%MW100 (words).'
            : targetMfg === 'rockwell'
              ? 'Rockwell CompactLogix tag addressing: Local:1:I.Data.0..15, Local:2:O.Data.0..15, descriptive controller tags like Sys_Run, Tmr_Spray (preset in ms, timebaseMs: 1).'
              : 'Use clean IEC 61131-3 addressing compatible with the target PLC model.';

      const systemInstruction = `You are a principal industrial automation and PLC ladder logic engineer working inside PLC GENIUS.
Your job is to produce a genuine, electrically valid, structured PLC Ladder Diagram AST JSON for target controller: ${targetModel} (${targetMfg}).

CRITICAL ENGINEERING RULES:
1. ${addressingRules}
2. NEVER assign the same output address to multiple standard OUT coils (avoid double-coil syndrome). Combine driving logic with parallel branches or use SET/RST pairs.
3. NEVER use physical input addresses (e.g. X0, %I0.0) as output coils.
4. Use realistic seal-in latching (parallel OR branch with start contact + output/relay seal contact) where latching is required.
5. Always list concrete clarifying engineering questions (e.g., physical sensor polarity NPN/PNP, NC vs NO pushbutton wiring, motor starter feedback, safety relay wiring) in "clarifications" without fabricating unstated physical hardware assumptions.
6. Always include a mandatory industrial safety note in "safetyNotes" clarifying that standard PLC ladder logic must never replace a certified hardwired E-Stop safety relay or safety PLC.
7. Every element ID and node ID must be unique (e.g. "ai-r0-n1", "ai-r0-e1").
8. For TON/TOF/CTU/CTD instructions, always populate params: { target, presetOrSrcA, timebaseMs } AND set element.address = target.
9. Keep symbols concise uppercase industrial identifiers (e.g. START_PB, CONVEYOR_MTR, SPRAY_VALVE).`;

      const userContent =
        mode === 'modify' && currentProject
          ? `Modify the existing PLC ladder project according to this engineering request while preserving unaffected rungs, addresses, and structure as much as possible.

Existing Project JSON:
${JSON.stringify(currentProject, null, 2)}

Modification Request:
${prompt.trim()}`
          : `Design a complete, structured PLC ladder diagram for the following industrial machine description:

${prompt.trim()}`;

      const response = await ai.models.generateContent({
        model: resolveGeminiModel(process.env.GEMINI_MODEL),
        contents: userContent,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: AI_LADDER_RESPONSE_SCHEMA,
        },
      });

      const text = response.text;
      if (!text) {
        res.status(502).json({ error: 'The AI model returned an empty response. Please try again.' });
        return;
      }

      const parsed = JSON.parse(text) as Record<string, unknown>;
      const validationProject = buildGeneratedLadderValidationProject(parsed, targetMfg, targetModel);
      const report = validateProject(validationProject);
      res.json({
        ...parsed,
        deterministicValidation: {
          valid: report.errors === 0,
          errors: report.errors,
          warnings: report.warnings,
          issues: report.issues,
        },
      });
    } catch (error) {
      const err = error as Error & { status?: number };
      const message = redactSecrets(err.message || 'AI ladder generation failed.');
      const status =
        message.includes('GEMINI_API_KEY')
          ? 503
          : err.status && err.status >= 400 && err.status < 600
            ? err.status
            : 500;
      res.status(status).json({ error: message });
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found', code: 'NOT_FOUND' });
  });

  let vite: ViteDevServer | undefined;
  if (process.env.NODE_ENV === 'production') {
    const distDir = fs.existsSync(path.resolve(__dirname, 'index.html'))
      ? __dirname
      : path.resolve(__dirname, 'dist');
    const indexPath = path.join(distDir, 'index.html');
    if (!fs.existsSync(indexPath)) {
      throw new Error(`Production build missing: ${indexPath}. Run "npm run build" first.`);
    }

    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (normalized.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexPath);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      try {
        const url = req.originalUrl;
        let template = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf-8');
        template = await vite!.transformIndexHtml(url, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e) {
        vite?.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`PLC GENIUS server listening on http://0.0.0.0:${PORT}`);
  });

  let shuttingDown = false;
  const handleShutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; shutting down PLC GENIUS server cleanly...`);
    const forceExitTimer = setTimeout(() => process.exit(0), 5000);
    forceExitTimer.unref();
    try {
      if (vite) {
        await vite.close();
      }
      httpServer.closeIdleConnections?.();
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
      });
      await closeDbPool();
    } catch (err) {
      console.error('Error during server shutdown:', err);
    } finally {
      clearTimeout(forceExitTimer);
      process.exit(0);
    }
  };

  process.once('SIGINT', () => void handleShutdown('SIGINT'));
  process.once('SIGTERM', () => void handleShutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('Failed to start PLC GENIUS server:', err);
  process.exit(1);
});
