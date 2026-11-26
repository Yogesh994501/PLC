import type { AIProviderId, ProviderDescriptor } from '../schemas/index.ts';

export interface AIJsonGenerationRequest {
  systemInstruction: string;
  userPrompt: string;
  /** Optional provider-specific JSON schema hint (used by Gemini responseSchema) */
  jsonSchemaHint?: Record<string, unknown>;
  timeoutMs?: number;
}

export interface AIJsonGenerationResult {
  text: string;
  providerId: AIProviderId;
  model: string;
  latencyMs: number;
}

export class AIProviderError extends Error {
  public readonly providerId: AIProviderId;
  public readonly statusCode: number;
  public readonly code: string;
  public readonly retryable: boolean;

  constructor(
    providerId: AIProviderId,
    code: string,
    message: string,
    statusCode = 502,
    retryable = false
  ) {
    super(message);
    this.name = 'AIProviderError';
    this.providerId = providerId;
    this.code = code;
    this.statusCode = statusCode;
    this.retryable = retryable;
  }
}

export interface AIProviderAdapter {
  readonly id: AIProviderId;
  readonly name: string;
  readonly defaultModel: string;
  readonly envVarName: string;
  isConfigured(): boolean;
  describe(): ProviderDescriptor;
  generateStructuredJson(request: AIJsonGenerationRequest): Promise<AIJsonGenerationResult>;
}
