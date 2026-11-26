import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { redactSecrets } from '../providers/key-utils.ts';
import { AIProviderError } from '../providers/types.ts';
import {
  parseAnalyzeRequirementRequest,
  parseExplainRungRequest,
  parseGenerateLadderRequest,
  parseSuggestEditRequest,
  parseValidateGenerationRequest,
} from '../schemas/index.ts';
import { defaultAIOrchestrator, type PLCAIGenerationOrchestrator } from './pipeline.ts';
import { SlidingWindowRateLimiter, type RateLimitConfig } from './rate-limit.ts';

export interface CreateAIRouterOptions {
  orchestrator?: PLCAIGenerationOrchestrator;
  rateLimit?: RateLimitConfig;
}

export function extractRateLimitClientKey(req: Request): string {
  const authUser = (req as Request & { user?: { uid?: string } }).user;
  if (authUser?.uid) {
    return `uid:${authUser.uid}`;
  }
  return `ip:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
}

function sendStructuredError(res: Response, err: unknown, endpoint: string): void {
  if (err instanceof AIProviderError) {
    const safeMessage = redactSecrets(err.message);
    console.warn(`[PLC-GENIUS AI] ${endpoint} failed (${err.providerId}/${err.code}): ${safeMessage}`);
    res.status(err.statusCode).json({
      error: safeMessage,
      code: err.code,
      provider: err.providerId,
      retryable: err.retryable,
    });
    return;
  }

  const e = err as Error;
  console.error(`[PLC-GENIUS AI] Unexpected error in ${endpoint}:`, redactSecrets(e?.message ?? 'Unknown error'));
  res.status(500).json({
    error: 'Internal AI orchestration error. Please try again.',
    code: 'INTERNAL_ERROR',
    retryable: true,
  });
}

/**
 * Modular Express Router exposing Phase 6 AI endpoints under /api/v1/ai.
 * Never leaks provider API keys or credentials.
 */
export function createPhase6AIRouter(options: CreateAIRouterOptions = {}): Router {
  const router = express.Router();
  const orchestrator = options.orchestrator ?? defaultAIOrchestrator;
  const limiter = new SlidingWindowRateLimiter(
    options.rateLimit ?? { windowMs: 60_000, maxRequests: 30 }
  );

  // Rate limit middleware for mutating AI generation endpoints
  const rateLimitMiddleware = (req: Request, res: Response, next: NextFunction) => {
    const check = limiter.check(extractRateLimitClientKey(req));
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

  router.get('/providers', (_req, res) => {
    res.json(orchestrator.listProviders());
  });

  router.post('/analyze-requirement', rateLimitMiddleware, async (req, res) => {
    const parsed = parseAnalyzeRequirementRequest(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: 'Invalid requirement analysis payload.', validationErrors: parsed.errors });
      return;
    }
    try {
      const result = await orchestrator.analyzeRequirement(parsed.data);
      res.json(result);
    } catch (err) {
      sendStructuredError(res, err, 'POST /api/v1/ai/analyze-requirement');
    }
  });

  router.post('/extract-io', rateLimitMiddleware, async (req, res) => {
    const parsed = parseAnalyzeRequirementRequest(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: 'Invalid I/O extraction payload.', validationErrors: parsed.errors });
      return;
    }
    try {
      const result = await orchestrator.extractIO(parsed.data);
      res.json(result);
    } catch (err) {
      sendStructuredError(res, err, 'POST /api/v1/ai/extract-io');
    }
  });

  router.post('/clarify', rateLimitMiddleware, async (req, res) => {
    const parsed = parseAnalyzeRequirementRequest(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: 'Invalid clarification payload.', validationErrors: parsed.errors });
      return;
    }
    try {
      const result = await orchestrator.clarifyRequirement(parsed.data);
      res.json(result);
    } catch (err) {
      sendStructuredError(res, err, 'POST /api/v1/ai/clarify');
    }
  });

  router.post('/generate-ladder', rateLimitMiddleware, async (req, res) => {
    const parsed = parseGenerateLadderRequest(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: 'Invalid ladder generation request.', validationErrors: parsed.errors });
      return;
    }
    try {
      const result = await orchestrator.generateLadder(parsed.data);
      res.json(result);
    } catch (err) {
      sendStructuredError(res, err, 'POST /api/v1/ai/generate-ladder');
    }
  });

  router.post('/explain-rung', rateLimitMiddleware, async (req, res) => {
    const parsed = parseExplainRungRequest(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: 'Invalid rung explanation request.', validationErrors: parsed.errors });
      return;
    }
    try {
      const result = await orchestrator.explainRung(parsed.data);
      res.json(result);
    } catch (err) {
      sendStructuredError(res, err, 'POST /api/v1/ai/explain-rung');
    }
  });

  router.post('/suggest-edit', rateLimitMiddleware, async (req, res) => {
    const parsed = parseSuggestEditRequest(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: 'Invalid edit suggestion request.', validationErrors: parsed.errors });
      return;
    }
    try {
      const result = await orchestrator.suggestEdit(parsed.data);
      res.json(result);
    } catch (err) {
      sendStructuredError(res, err, 'POST /api/v1/ai/suggest-edit');
    }
  });

  router.post('/validate-generation', (req, res) => {
    const parsed = parseValidateGenerationRequest(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: 'Invalid validation payload.', validationErrors: parsed.errors });
      return;
    }
    try {
      const result = orchestrator.validateGeneration(parsed.data);
      res.json(result);
    } catch (err) {
      sendStructuredError(res, err, 'POST /api/v1/ai/validate-generation');
    }
  });

  return router;
}
