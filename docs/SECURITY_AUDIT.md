# PLC GENIUS — Security Audit Report

**Audit Date:** 2026-11-26 (Post-Remediation Pass)
**Scope:** API Authentication, Environment Secrets, Rate Limiting, Payload Bounds, HTTP Security Headers, PostgreSQL Tenant Isolation, File Upload & PDF Safety

---

## 1. Secrets & AI Provider Isolation

| Control Checked | Observed Result | Location / Verification |
| --- | --- | --- |
| Client-side secret leak audit | **PASS — Zero private secrets in client/dist** | Verified `GEMINI_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`, `SQL_PASSWORD` never appear in client source or `dist/`; only standard public Firebase Web app config exists |
| Placeholder key rejection (`MY_GEMINI_API_KEY`, etc.) | **PASS** | Enforced by `isValidConfiguredApiKey()` in [key-utils.ts](file:///c:/Users/yy003/Downloads/plc-genius/services/api/app/ai/providers/key-utils.ts) (`ai-pipeline.test.tsx` test #19) |
| Upstream error & log secret redaction | **PASS (Added & Verified)** | Anchored `redactSecrets()` in [key-utils.ts](file:///c:/Users/yy003/Downloads/plc-genius/services/api/app/ai/providers/key-utils.ts) strips `Bearer`, `AIza`, `sk-`, `gsk_`, `AQ.`, and `?key=` tokens without corrupting normal identifiers (`task-...`, `disk-...`) across Gemini, OpenAI, Groq, router logs, and Express handlers (`ai-pipeline.test.tsx` test #21) |
| Legacy + v1 AI rate limiting & anti-spoofing | **PASS (Added & Verified)** | Both `/api/v1/ai/*` and legacy `/api/ai/ladder`, `/api/ai/chat`, `/api/audio/transcribe` enforce `SlidingWindowRateLimiter` with `Retry-After` & `X-RateLimit-Remaining`, keyed on validated `req.user?.uid` or `req.ip` (`TRUST_PROXY` gated, never raw spoofed headers) and bounded by >500 bucket pruning (`test:e2e` verified HTTP `429`) |
| Request size limits & parser DoS guard | **PASS (Added & Verified)** | Global JSON cap lowered to `2 MB` (`15 MB` scoped strictly to `/api/audio/transcribe`, `/api/v1/import-export/import`, and `/api/v1/import-export/detect`, with `legacyAiRateLimit` running **before** audio 15 MB parsing); JSON `413`/`400` error middleware verified (`test:e2e` verified `413 PAYLOAD_TOO_LARGE`) |
| Audio codec normalization & base64 guard | **PASS (Added)** | `POST /api/audio/transcribe` checks encoded/decoded size <= `10 MB` and strips `;codecs=...` parameters before enforcing allowed `audio/*` MIME types |
| Deterministic validation on AI ladder output | **PASS (Added)** | `POST /api/ai/ladder` runs `validateProject()` on normalized generated rungs and attaches deterministic validation diagnostics |

---

## 2. Authentication, PostgreSQL User Isolation & Server Security Headers

- **Composite User-Scoped Primary Key (`plc_projects`):** Updated [schema.ts](file:///c:/Users/yy003/Downloads/plc-genius/src/db/schema.ts), [repository.ts](file:///c:/Users/yy003/Downloads/plc-genius/src/db/repository.ts), [0000_initial_schema.sql](file:///c:/Users/yy003/Downloads/plc-genius/drizzle/0000_initial_schema.sql), and idempotent [0001_user_scoped_project_pk.sql](file:///c:/Users/yy003/Downloads/plc-genius/drizzle/0001_user_scoped_project_pk.sql) to key projects by `(user_id, id)` with `.returning()` zero-row write assertion (`repository.test.ts`). Also added composite index `chat_messages_user_proj_idx (user_id, project_id, id)`.
- **Fail-Closed Lazy DB Handling (`503`):** When SQL credentials are unset, [src/db/index.ts](file:///c:/Users/yy003/Downloads/plc-genius/src/db/index.ts) avoids pool allocation and throws `DatabaseNotConfiguredError`, mapped to HTTP `503` across `/api/projects*` and `/api/chat*` in [server.ts](file:///c:/Users/yy003/Downloads/plc-genius/server.ts).
- **HTTP Security Headers & Production CSP:** [server.ts](file:///c:/Users/yy003/Downloads/plc-genius/server.ts) sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), geolocation=()`, production `X-Frame-Options: SAMEORIGIN` (configurable via `ALLOW_IFRAME_EMBEDDING`), and production `Content-Security-Policy` permitting `'self'`, Google Fonts, Firebase Auth popup/iframe origins, and local `<iframe srcdoc>` printing (`verified via live E2E /api/health header probe`).
- **Graceful Shutdown:** `SIGINT`/`SIGTERM` idempotently closes Vite dev middleware, HTTP connections, and `pg.Pool`.

---

## 3. File Upload, Import & Documentation Security

- **Upload Policy (`validateUploadedFileSecurity`):** Enforces `10 MB` cap, archive entry/ratio checks, blocked executable extensions (`.exe`, `.dll`, `.bat`, `.sh`, etc.), PE binary (`MZ`) header rejection, XXE (`<!DOCTYPE`, `<!ENTITY`) blocking, inline `<script>` blocking, and path traversal checks (`plc-import-export.test.ts` & live HTTP `422` probes).
- **ASCII-Folded Binary PDF 1.4 Writer (`pdf.ts`):** Pure `TextEncoder` implementation folds untrusted project comments to printable ASCII and escapes `(`, `)`, `\` cleanly without Node `Buffer` or dynamic execution.

---

## 4. Operator Advisory (Out-of-Band Cloud Configuration)

- Confirm Google Cloud Console API key restrictions (HTTP referrers + Firebase Auth-only API allowlist) on project `ethereal-sunup-64cnq` for the public client config in [firebase-applet-config.json](file:///c:/Users/yy003/Downloads/plc-genius/firebase-applet-config.json).
