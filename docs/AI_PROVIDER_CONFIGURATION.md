# PLC GENIUS — AI Provider Configuration

## Server-Side Credential Architecture

PLC GENIUS uses a provider-independent adapter registry (`services/api/app/ai/providers/registry.ts`). All API keys are loaded strictly from server environment variables (`process.env`). API keys are **never** hardcoded, never logged, never returned by `/api/v1/ai/providers`, and never requested in browser UI forms.

## Active Provider Adapter

| Provider ID | Adapter File | Environment Variable | Default Models | Status |
| :--- | :--- | :--- | :--- | :--- |
| `gemini` | `services/api/app/ai/providers/gemini.ts` | `GEMINI_API_KEY` | Text: `gemini-4-hydrogen` (fallback `gemini-3.1-flash-lite`), Voice: `gemini-3.5-transcribe` | Active & default via `@google/genai` |

Additional provider adapters can still be registered through `AIProviderRegistry.register(...)` without modifying agents or orchestration logic. OpenAI (`OPENAI_API_KEY`) is disabled and not used.

## Environment Variables (`.env.example`)

```dotenv
# Primary AI Provider (Google Gemini — server-side only)
GEMINI_API_KEY=""
GEMINI_MODEL=""
AI_DEFAULT_PROVIDER="gemini"
```

## Rate Limiting & Error Handling

- Mutating endpoints under `/api/v1/ai/*` are protected by `SlidingWindowRateLimiter` (default: 30 requests per 60 seconds per client IP) returning HTTP `429 RATE_LIMIT_EXCEEDED` with a `Retry-After` header.
- Unconfigured providers return HTTP `503 PROVIDER_NOT_CONFIGURED` without crashing the server.
- Malformed or non-JSON provider outputs are caught by `parseStructuredJsonSafely()` and returned as structured HTTP `502 INVALID_AI_JSON` errors.
