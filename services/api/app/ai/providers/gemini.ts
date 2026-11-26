import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { isValidConfiguredApiKey, redactSecrets } from './key-utils.ts';
import type { ProviderDescriptor } from '../schemas/index.ts';
import {
  AIProviderError,
  type AIJsonGenerationRequest,
  type AIJsonGenerationResult,
  type AIProviderAdapter,
} from './types.ts';

export const DEFAULT_GEMINI_TEXT_MODEL = 'gemini-4-hydrogen';

const NON_TEXT_MODEL_SUFFIXES = [
  '-image',
  '-tts',
  '-live',
  '-transcribe',
  '-translate',
  '-embedding',
  '-decision',
];

const ACTIVE_GEMINI_TEXT_MODEL_RE = /^gemini-(?:2\.5|3(?:\.[0-9]+)?|4)-[a-z0-9-]+$/i;

/**
 * Strictly validates an optional GEMINI_MODEL override so malformed values,
 * deprecated models, or accidentally pasted API keys/tokens are never sent
 * to the Gemini API or echoed back to the browser.
 */
export function resolveGeminiModel(rawModel?: string): string {
  if (!rawModel || typeof rawModel !== 'string') {
    return DEFAULT_GEMINI_TEXT_MODEL;
  }
  const normalized = rawModel.trim().replace(/^models\//i, '');
  if (!normalized || normalized.length > 64) {
    return DEFAULT_GEMINI_TEXT_MODEL;
  }
  const lower = normalized.toLowerCase();
  if (!ACTIVE_GEMINI_TEXT_MODEL_RE.test(lower)) {
    return DEFAULT_GEMINI_TEXT_MODEL;
  }
  if (NON_TEXT_MODEL_SUFFIXES.some((suffix) => lower.includes(suffix))) {
    return DEFAULT_GEMINI_TEXT_MODEL;
  }
  return lower;
}

/**
 * Google Gemini Provider Adapter using the official @google/genai SDK.
 * Strictly server-side: reads process.env.GEMINI_API_KEY and never exposes secrets.
 */
export class GeminiProviderAdapter implements AIProviderAdapter {
  public readonly id = 'gemini' as const;
  public readonly name = 'Google Gemini';
  public readonly defaultModel = resolveGeminiModel(process.env.GEMINI_MODEL);
  public readonly envVarName = 'GEMINI_API_KEY';

  private getApiKey(): string | undefined {
    const key = process.env.GEMINI_API_KEY?.trim();
    return isValidConfiguredApiKey(key) ? key : undefined;
  }

  public isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  public describe(): ProviderDescriptor {
    const configured = this.isConfigured();
    return {
      id: this.id,
      name: this.name,
      defaultModel: this.defaultModel,
      configured,
      envVarName: this.envVarName,
      supportsStructuredJson: true,
      supportsVoiceTranscription: true,
      statusMessage: configured
        ? `Ready (${this.defaultModel})`
        : 'Server GEMINI_API_KEY is not configured.',
    };
  }

  public async generateStructuredJson(
    request: AIJsonGenerationRequest
  ): Promise<AIJsonGenerationResult> {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new AIProviderError(
        this.id,
        'PROVIDER_NOT_CONFIGURED',
        'Google Gemini provider is not configured on the server (missing GEMINI_API_KEY).',
        503,
        false
      );
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const timeoutMs = request.timeoutMs ?? 45_000;
    const started = Date.now();
    const candidateModels =
      this.defaultModel === 'gemini-3.1-flash-lite'
        ? ['gemini-3.1-flash-lite', DEFAULT_GEMINI_TEXT_MODEL, 'gemini-3.1-flash-lite']
        : [this.defaultModel, 'gemini-3.1-flash-lite', this.defaultModel, 'gemini-3.1-flash-lite'];
    const retryDelaysMs = [1000, 2000, 3500];

    const extractReadableError = (err: unknown): { status: number; message: string } => {
      const e = err as Error & { status?: number };
      let status =
        typeof e?.status === 'number' && e.status >= 400 && e.status < 600 ? e.status : 502;
      let message = e?.message || 'Google Gemini upstream request failed.';
      try {
        const parsed = JSON.parse(message) as {
          error?: { code?: number; message?: string; status?: string };
        };
        if (parsed?.error?.message) {
          message = parsed.error.message;
        }
        if (typeof parsed?.error?.code === 'number') {
          status = parsed.error.code;
        }
      } catch {
        // Not a JSON-wrapped error string
      }
      return { status, message: redactSecrets(message) };
    };

    for (let attempt = 0; attempt < candidateModels.length; attempt++) {
      const activeModel = candidateModels[attempt];
      const isLast = attempt === candidateModels.length - 1;
      const delayMs = retryDelaysMs[Math.min(attempt, retryDelaysMs.length - 1)];
      try {
        const supportsThinkingLevel =
          activeModel.startsWith('gemini-4-') || activeModel.startsWith('gemini-3');
        const callPromise = ai.models.generateContent({
          model: activeModel,
          contents: request.userPrompt,
          config: {
            systemInstruction: request.systemInstruction,
            responseMimeType: 'application/json',
            ...(supportsThinkingLevel
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
          },
        });

        const timeoutPromise = new Promise<never>((_, reject) => {
          const timer = setTimeout(() => {
            clearTimeout(timer);
            reject(
              new AIProviderError(
                this.id,
                'PROVIDER_TIMEOUT',
                `Gemini request timed out after ${timeoutMs} ms.`,
                504,
                true
              )
            );
          }, timeoutMs);
        });

        const response = await Promise.race([callPromise, timeoutPromise]);
        const text = (response.text ?? '').trim();
        if (!text) {
          throw new AIProviderError(
            this.id,
            'EMPTY_RESPONSE',
            'Google Gemini returned an empty structured response.',
            502,
            true
          );
        }

        return {
          text,
          providerId: this.id,
          model: activeModel,
          latencyMs: Date.now() - started,
        };
      } catch (err) {
        if (err instanceof AIProviderError) {
          if (err.retryable && !isLast) {
            await new Promise((r) => setTimeout(r, delayMs));
            continue;
          }
          throw err;
        }
        const { status, message } = extractReadableError(err);
        const retryable = status === 429 || status === 503 || status === 500 || status === 502 || status === 504;
        if (retryable && !isLast) {
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
        const code =
          status === 429
            ? 'RATE_LIMITED'
            : status === 401 || status === 403
              ? 'AUTH_FAILED'
              : 'UPSTREAM_ERROR';
        throw new AIProviderError(
          this.id,
          code,
          `Google Gemini (${status}): ${message}`,
          status,
          retryable
        );
      }
    }

    throw new AIProviderError(
      this.id,
      'UPSTREAM_ERROR',
      'Google Gemini request failed after retries.',
      502,
      true
    );
  }
}
