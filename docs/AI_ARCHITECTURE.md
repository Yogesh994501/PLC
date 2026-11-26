# PLC GENIUS — Phase 6 AI Architecture

## Overview

Phase 6 introduces a provider-independent, server-side AI engineering orchestration layer under `services/api/app/ai/`. The AI engine never outputs static images or unvalidated text alone: it produces strict structured JSON blueprints that compile directly into the **Phase 2 Universal PLC Ladder Data Model** (`packages/ladder-core/`), undergo deterministic structural and manufacturer validation (**Phase 5 Mitsubishi FX5U**), render via the **Phase 3 SVG Ladder Renderer** (`packages/ladder-renderer/`), and import directly into the **Phase 4 Interactive Ladder Editor** (`packages/ladder-editor/`).

## Directory Structure

```text
services/api/app/ai/
├── providers/
│   ├── types.ts          # AIProviderAdapter interface & AIProviderError
│   ├── gemini.ts         # Google Gemini adapter (@google/genai, gemini-4-hydrogen)
│   ├── openai.ts         # OpenAI adapter (configurable via OPENAI_API_KEY)
│   ├── groq.ts           # Groq adapter (configurable via GROQ_API_KEY)
│   ├── registry.ts       # Provider resolution & status reporting
│   └── index.ts
├── prompts/
│   └── index.ts          # Engineering system/user prompts (manufacturer-aware)
├── schemas/
│   └── index.ts          # Strict TypeScript interfaces & runtime request parsers
├── safety/
│   └── index.ts          # I/O validation, mandatory safety clarifications, unsupported opcodes
├── agents/
│   ├── requirement-agent.ts   # Requirement analysis & I/O extraction agent
│   ├── ladder-generator.ts    # Blueprint -> Phase 2 PLCProject compiler & validator
│   ├── editor-assistant.ts    # Rung explanation & approval-first edit proposals
│   └── index.ts
├── orchestration/
│   ├── rate-limit.ts     # Sliding-window per-client API rate limiter
│   ├── pipeline.ts       # PLCAIGenerationOrchestrator facade
│   ├── router.ts         # Express /api/v1/ai/* router
│   └── index.ts
├── tests/
│   └── ai-pipeline.test.tsx   # Deterministic mocked-provider unit & HTTP tests
└── index.ts
```

## API Endpoints (`/api/v1/ai`)

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/ai/providers` | Lists provider descriptors and configuration readiness (never exposes keys). |
| `POST` | `/api/v1/ai/analyze-requirement` | Extracts operating sequence, I/O, missing info, and safety clarifications. |
| `POST` | `/api/v1/ai/extract-io` | Returns extracted illustrative I/O table and validation issues. |
| `POST` | `/api/v1/ai/clarify` | Returns missing information and clarification questions. |
| `POST` | `/api/v1/ai/generate-ladder` | Compiles confirmed I/O + clarifications into a validated `PLCProject` preview. |
| `POST` | `/api/v1/ai/explain-rung` | Generates plain-English scan logic explanation for a selected rung. |
| `POST` | `/api/v1/ai/suggest-edit` | Proposes structured edits on a cloned project without mutating the active project. |
| `POST` | `/api/v1/ai/validate-generation` | Runs deterministic Phase 2 structural + Phase 5 FX5U validation on a project. |

## Strict Separation of Concerns

- **`packages/ladder-core/`** remains 100% manufacturer-independent and AI-agnostic.
- **Manufacturer rules** (FX5U octal `X`/`Y` addressing, read-only special relays like `SM402`, verified FX5U instruction catalogue, IL compiler, GX Works3 compatibility report) live strictly in `manufacturers/mitsubishi/`.
- **AI provider adapters** live exclusively on the server (`services/api/app/ai/providers/`). No API keys or provider credentials are ever shipped to the frontend bundle.
