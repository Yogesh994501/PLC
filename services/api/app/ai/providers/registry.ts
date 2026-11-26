import type { AIProviderId, ProviderDescriptor } from '../schemas/index.ts';
import { GeminiProviderAdapter } from './gemini.ts';
import { AIProviderError, type AIProviderAdapter } from './types.ts';

export class AIProviderRegistry {
  private readonly providers = new Map<AIProviderId, AIProviderAdapter>();

  constructor(adapters?: AIProviderAdapter[]) {
    const initial = adapters ?? [new GeminiProviderAdapter()];
    for (const adapter of initial) {
      this.providers.set(adapter.id, adapter);
    }
  }

  public register(adapter: AIProviderAdapter): void {
    this.providers.set(adapter.id, adapter);
  }

  public listProviders(): ProviderDescriptor[] {
    return Array.from(this.providers.values()).map((p) => p.describe());
  }

  public getDefaultProviderId(): AIProviderId {
    if (this.providers.get('gemini')?.isConfigured()) {
      return 'gemini';
    }
    const first = Array.from(this.providers.values()).find((p) => p.isConfigured());
    return first?.id ?? 'gemini';
  }

  public resolve(requestedId?: AIProviderId): AIProviderAdapter {
    const id = requestedId ?? this.getDefaultProviderId();
    const adapter = this.providers.get(id);
    if (!adapter) {
      throw new AIProviderError(
        id,
        'PROVIDER_UNKNOWN',
        `Unsupported AI provider "${id}". Available providers: gemini, openai, groq.`,
        400,
        false
      );
    }
    if (!adapter.isConfigured()) {
      throw new AIProviderError(
        id,
        'PROVIDER_NOT_CONFIGURED',
        `${adapter.name} is not configured on the server (set ${adapter.envVarName}).`,
        503,
        false
      );
    }
    return adapter;
  }
}

export const defaultProviderRegistry = new AIProviderRegistry();
