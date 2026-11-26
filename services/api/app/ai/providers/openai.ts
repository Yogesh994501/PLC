import { isValidConfiguredApiKey, redactSecrets } from './key-utils.ts';
import type { ProviderDescriptor } from '../schemas/index.ts';
import {
  AIProviderError,
  type AIJsonGenerationRequest,
  type AIJsonGenerationResult,
  type AIProviderAdapter,
} from './types.ts';

/**
 * OpenAI Provider Adapter (server-side only via OPENAI_API_KEY).
 * Uses standard HTTPS fetch with strict timeout and JSON mode.
 */
export class OpenAIProviderAdapter implements AIProviderAdapter {
  public readonly id = 'openai' as const;
  public readonly name = 'OpenAI';
  public readonly defaultModel = process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';
  public readonly envVarName = 'OPENAI_API_KEY';

  private getApiKey(): string | undefined {
    const key = process.env.OPENAI_API_KEY?.trim();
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
      supportsVoiceTranscription: false,
      statusMessage: configured
        ? `Ready (${this.defaultModel})`
        : 'Not configured (set OPENAI_API_KEY in server environment to enable).',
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
        'OpenAI provider is not configured on the server (missing OPENAI_API_KEY).',
        503,
        false
      );
    }

    const timeoutMs = request.timeoutMs ?? 45_000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const started = Date.now();

    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: this.defaultModel,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: request.systemInstruction },
            { role: 'user', content: request.userPrompt },
          ],
        }),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        const safeSnippet = redactSecrets(errBody).slice(0, 240);
        throw new AIProviderError(
          this.id,
          response.status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_ERROR',
          `OpenAI API error (${response.status}): ${safeSnippet || response.statusText}`,
          response.status,
          response.status === 429 || response.status >= 500
        );
      }

      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = (payload.choices?.[0]?.message?.content ?? '').trim();
      if (!text) {
        throw new AIProviderError(
          this.id,
          'EMPTY_RESPONSE',
          'OpenAI returned an empty structured response.',
          502,
          true
        );
      }

      return {
        text,
        providerId: this.id,
        model: this.defaultModel,
        latencyMs: Date.now() - started,
      };
    } catch (err) {
      if (err instanceof AIProviderError) throw err;
      const e = err as Error;
      if (e.name === 'AbortError') {
        throw new AIProviderError(
          this.id,
          'PROVIDER_TIMEOUT',
          `OpenAI request timed out after ${timeoutMs} ms.`,
          504,
          true
        );
      }
      throw new AIProviderError(
        this.id,
        'NETWORK_ERROR',
        redactSecrets(e.message || 'Failed to communicate with OpenAI.'),
        502,
        true
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
