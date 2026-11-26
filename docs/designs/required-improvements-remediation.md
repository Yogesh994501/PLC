# PLC GENIUS — Technical Specification: Security, Architecture, Ecosystem & Product Improvements

## Metadata
- **Title:** PLC GENIUS Required Improvements Remediation (P0–P3)
- **Author:** Antigravity Engineering (Elephant Role)
- **Date:** 2026-11-26
- **Status:** Approved — Triaged & Ready for Implementation
- **Target Release:** v1.2.0 (Post-QA Hardening & Ecosystem Release)
- **Source Audit:** [docs/REQUIRED_IMPROVEMENTS.md](file:///c:/Users/yy003/Downloads/plc-genius/docs/REQUIRED_IMPROVEMENTS.md)
- **Goldfish Review Agent:** `3ca0d103-7d43-49f4-98ea-c9133375a2ff` (`7 Blockers`, `5 Warnings`, `1 Nit` — all resolved below)

---

## 1. Summary & Motivation

Following the 2026-11-26 QA remediation pass, PLC GENIUS passes core linting, 83 unit/integration tests, and 7-viewport browser verification, yet retains structural, security, and maintainability risks documented in `docs/REQUIRED_IMPROVEMENTS.md`. Specifically: (1) `plc_projects.id` uses a single global primary key rather than `(user_id, id)` and silently returns `200 OK` on conflict skips, (2) legacy `/api/ai/*` and `/api/audio/transcribe` routes lack rate limiting, route-specific payload limits, and secret redaction, (3) `Workspace` and `Ladder Editor` operate siloed project storage and `ManufacturersMatrix` renders stale Tier-1-only lists, (4) eager DB pooling, disabled TypeScript `strict` checking, oversized synchronous client bundle (`865.59 kB`), missing modal focus traps, and lack of direct binary `.pdf` generation and CI automation limit production readiness.

This specification establishes exact contracts, schemas, file modifications, security guards, and verification gates before writing implementation code under EGM Spec-Driven Development rules.

---

## 2. Goals & Non-Goals

### Goals
1. **P0-1 Database User Isolation & Collision Safety:** Scope `plc_projects` primary key by `(user_id, id)` with Drizzle migration SQL, verify `.returning()` row writes on `upsertUserProject`, and add `chat_messages` composite indexing.
2. **P0-2 Legacy AI & Express API Hardening:** Apply sliding-window rate limiting to `/api/ai/ladder`, `/api/ai/chat`, and `/api/audio/transcribe`; enforce a `2 MB` global JSON cap (`15 MB` scoped strictly to audio/import routes); enforce `resolveGeminiModel()`; add secret redaction on upstream provider error messages; and attach deterministic validation diagnostics on `/api/ai/ladder` responses.
3. **P1-1 Cross-Workspace Storage Sync & Navigation Bridge:** Allow opening any dashboard project directly into `Ladder Editor` (`Open in Ladder Editor`) and synchronizing saved `Ladder Editor` projects back into `usePlcStore` + PostgreSQL cloud sync when authenticated.
4. **P1-2 Strict TypeScript:** Enable `"strict": true` in `tsconfig.json`.
5. **P1-3 Lazy DB Pool, HTTP Security Headers, Graceful Shutdown & Env-Configured Firebase:** Defer PostgreSQL `Pool` instantiation until SQL env vars exist (`getDb()` / `closeDbPool()`), set security headers (`nosniff`, `SAMEORIGIN`, `Referrer-Policy`, production CSP compatible with hidden `<iframe srcdoc>` print), handle `SIGINT`/`SIGTERM`, and support `VITE_FIREBASE_*` / `FIREBASE_PROJECT_ID` overrides.
6. **P1-4 Code Splitting (< 500 kB Entry Chunk):** Lazy-load secondary routes (`AIGeneratorPage`, `ManufacturersMatrix`, `LadderPreviewPage`, `ProjectsDashboard`) and heavy export modals via `React.lazy()` + `<Suspense>` and vendor/catalog chunking so `dist/assets/index-*.js` stays below Vite's `500 kB` threshold.
7. **P2-1 Manufacturer Matrix & Tier-2/Tier-3 Ecosystem Depth:** Drive `ManufacturersMatrix.tsx` directly from Phase 8 `manufacturerRegistry` (all 13 vendors), implement `compilePreview()` + richer diagnostics for Omron and Schneider (and verify Rockwell), while preserving honest `SCAFFOLDED`/`PLANNED` status on Tier 3.
8. **P2-2 / P2-3 UI Accessibility & Mobile Polish:** Add shared `useModalFocusTrap` hook (`Tab` cycling, initial focus, focus restoration on close, `Escape` closing) across all dialogs, plus compact collapsed bottom dock labels (`Val`, `Sim`, `I/O`, `Code`) on `< 640px`.
9. **P2-4 Safe Repo Hygiene:** Update `.env.example` with all active env vars, ignore `.aistudio/` in `.gitignore` without deleting local user files, and add Drizzle npm scripts.
10. **P3 Direct PDF Export & CI Workflow:** Implement a zero-dependency pure-TypeScript PDF 1.4 binary writer for `generic_pdf_doc` (real `.pdf` file downloads alongside HTML print), and add `.github/workflows/ci.yml`.

### Explicit Non-Goals (Out of Scope)
1. **Official Proprietary IDE Verification:** Compiling `.il.txt`/`.plcopen.xml`/`.l5x` inside physical installations of Mitsubishi GX Works3, Siemens TIA Portal, or Rockwell Studio 5000 (`officialSoftwareTested` MUST remain `false`).
2. **External GCP Console Changes:** Altering API/referrer restrictions on the Google Cloud Console project `ethereal-sunup-64cnq` (must be flagged in security docs/checklist as operator action).
3. **Destructive Filesystem Deletion:** Deleting `bun.lock` or existing `.aistudio/` local files (user actively opened `bun.lock`; preserve existing lockfiles safely).
4. **Desktop App Binary Packaging (Electron/Tauri) & Live Fieldbus Hardware Integration (Modbus/OPC-UA).**

---

## 3. System Architecture & Component Boundaries

```mermaid
flowchart LR
  UI["React SPA (App.tsx, Lazy Routes + Modal Focus Trap)"] -->|"2MB default JSON /Auth Bearer"| API["Express Server (Security Headers, Graceful Shutdown)"]
  UI -->|"Audio / Import <=15MB"| API
  API -->|"/api/v1/ai/* & /api/ai/* + RateLimiter"| ORCH["AI Providers + Redaction + Deterministic Validation"]
  API -->|"/api/projects/:id (Composite PK userId+id)"| DB["Lazy Postgres Pool (db.ts + repository.ts)"]
  Store["usePlcStore (Workspace) <-> universal-bridge <-> LadderEditorWorkspace"] -->|"Synced LocalStorage + Cloud PUT"| UI
  MfgUI["ManufacturersMatrix"] -->|"All 13 Vendors"| Reg["manufacturers/core/registry.ts"]
  PDF["Pure TS PDF 1.4 Writer"] --> Export["ExportSafetyModal & Fx5uExportModal"]
```

### Files to Create / Modify
- **Modify:**
  - `tsconfig.json` (enable `"strict": true`)
  - `package.json` (add `"db:generate"` and `"db:push"` scripts with `--config=src/db/drizzle.config.ts`)
  - `.env.example`, `.gitignore`
  - `vite.config.ts` (chunk splitting merging `manufacturers` + core/sim/val/import-export into `'plc-engines'` + lazy `'ladder-renderer'` cleanly below `500 kB`)
  - `src/db/schema.ts`, `src/db/drizzle.config.ts`, `src/db/index.ts`, `src/db/repository.ts`
  - `src/lib/firebase.ts`, `src/lib/firebase-admin.ts`
  - `server.ts`
  - `services/api/app/ai/providers/key-utils.ts`, `gemini.ts`, `openai.ts`, `groq.ts`, `services/api/app/ai/orchestration/router.ts`, `rate-limit.ts`
  - `src/App.tsx`, `src/core/universal-bridge.ts`, `src/components/ProjectsDashboard.tsx`, `src/components/ManufacturersMatrix.tsx`, `src/components/BottomEngineeringDock.tsx`, `src/components/ExportSafetyModal.tsx`, `src/store/usePlcStore.ts`
  - `packages/ladder-editor/src/components/LadderEditorWorkspace.tsx`, `UniversalEditorPage.tsx`, `EditorBottomPanel.tsx`, `Fx5uExportModal.tsx`, `ProjectModals.tsx`
  - `manufacturers/omron/index.ts`, `manufacturers/schneider/index.ts`, `manufacturers/rockwell/index.ts`
  - `packages/plc-import-export/src/compatibility/index.ts`, `packages/plc-import-export/src/exporters/generic.ts`, `packages/plc-import-export/src/index.ts`, `packages/plc-import-export/src/types/index.ts`
  - Existing tests: `packages/plc-import-export/src/plc-import-export.test.ts`, `services/api/app/ai/tests/ai-pipeline.test.tsx`, `src/core/engine.test.ts`, `tests/e2e/plc-genius-e2e.ts`
  - Audit docs updates: `docs/KNOWN_ISSUES.md`, `docs/PERFORMANCE_REPORT.md`, `docs/SECURITY_AUDIT.md`, `docs/REQUIRED_IMPROVEMENTS.md`
- **Create:**
  - `drizzle/0000_initial_schema.sql` (baseline DDL with `IF NOT EXISTS` guards)
  - `drizzle/0001_user_scoped_project_pk.sql` (idempotent `DO $$` `pg_constraint` migration to composite `(user_id, id)` PK + indexes)
  - `src/utils/useModalFocusTrap.ts`
  - `packages/plc-import-export/src/exporters/pdf.ts`
  - `src/db/repository.test.ts`
  - `.github/workflows/ci.yml`

---

## 4. Detailed API & Data Contracts

### 4.1 Database Schema, Migrations, Config & Lazy Pool (`src/db/*`, `drizzle/*`)
- **Schema (`src/db/schema.ts`):**
  ```ts
  import { index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp } from 'drizzle-orm/pg-core';

  export const plcProjects = pgTable(
    'plc_projects',
    {
      id: text('id').notNull(),
      userId: integer('user_id')
        .references(() => users.id, { onDelete: 'cascade' })
        .notNull(),
      // ... existing columns unchanged ...
    },
    (table) => [
      primaryKey({ name: 'plc_projects_user_id_id_pk', columns: [table.userId, table.id] }),
      index('plc_projects_updated_idx').on(table.userId, table.updatedAt),
    ]
  );

  export const chatMessages = pgTable(
    'chat_messages',
    {
      id: serial('id').primaryKey(),
      userId: integer('user_id')
        .references(() => users.id, { onDelete: 'cascade' })
        .notNull(),
      projectId: text('project_id').notNull(),
      role: text('role').notNull(),
      content: text('content').notNull(),
      createdAt: timestamp('created_at').defaultNow().notNull(),
    },
    (table) => [
      index('chat_messages_user_proj_idx').on(table.userId, table.projectId, table.id),
    ]
  );
  ```
  *Note: `chat_messages` intentionally does NOT declare a foreign key to `plc_projects` so users can chat about an unsaved draft project before cloud sync (`PUT /api/projects/:id`).*
- **SQL Migrations (`drizzle/0000_initial_schema.sql` & `drizzle/0001_user_scoped_project_pk.sql`):**
  - `0000_initial_schema.sql`: idempotent baseline `CREATE TABLE IF NOT EXISTS` for `users`, `plc_projects`, `chat_messages` plus `CREATE INDEX IF NOT EXISTS "chat_messages_user_proj_idx"`.
  - `0001_user_scoped_project_pk.sql`: idempotent `DO $$` `pg_constraint` migration dropping legacy `plc_projects_pkey` when present and adding `CONSTRAINT "plc_projects_user_id_id_pk" PRIMARY KEY ("user_id", "id")`, plus `CREATE INDEX IF NOT EXISTS` for `"plc_projects_updated_idx"` and `"chat_messages_user_proj_idx"`.
- **Non-Throwing Drizzle Config (`src/db/drizzle.config.ts`) & Scripts (`package.json`):**
  - `package.json`: `"db:generate": "drizzle-kit generate --config=src/db/drizzle.config.ts"` and `"db:push": "drizzle-kit push --config=src/db/drizzle.config.ts"`.
  - `drizzle.config.ts`: fall back cleanly to safe placeholder connection strings during offline `drizzle-kit generate` when `SQL_*` env vars are absent.
- **Lazy Pool (`src/db/index.ts`):**
  - Export `class DatabaseNotConfiguredError extends Error`.
  - Export `isDatabaseConfigured(): boolean` checking non-empty `SQL_HOST`, `SQL_USER`, `SQL_DB_NAME`.
  - Export `export type DbInstance = NodePgDatabase<typeof schema>;` and `getDb(): DbInstance` instantiating the `Pool` lazily on first call when configured, throwing `DatabaseNotConfiguredError('PostgreSQL is not configured (set SQL_HOST, SQL_USER, SQL_DB_NAME).')` otherwise.
  - Export `closeDbPool(): Promise<void>` draining `global._postgresPool?.end()` and clearing `global._postgresPool`.
- **Repository Dependency Injection & Conflict Guard (`src/db/repository.ts`):**
  - Thread optional `options?: { database?: DbInstance }` across ALL 7 repository exports (`getOrCreateUser`, `listUserProjects`, `upsertUserProject`, `deleteUserProject`, `listChatHistory`, `appendChatMessages`, `clearChatHistory`), defaulting to `getDb()` — including internal calls from `upsertUserProject`/`appendChatMessages` to `getOrCreateUser(..., options)`.
  - `upsertUserProject`: uses `.onConflictDoUpdate({ target: [plcProjects.userId, plcProjects.id], set: { ... } }).returning({ id: plcProjects.id })` and throws `Error('Project persistence affected 0 rows.')` if no row is returned.
- **Firebase Config Overrides (`src/lib/firebase.ts`, `src/lib/firebase-admin.ts`):**
  - `src/lib/firebase.ts`: read `import.meta.env?.VITE_FIREBASE_API_KEY` (plus `AUTH_DOMAIN`, `PROJECT_ID`, `STORAGE_BUCKET`, `MESSAGING_SENDER_ID`, `APP_ID`) safely with fallback to `firebase-applet-config.json`.
  - `src/lib/firebase-admin.ts`: resolve project ID from `process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || firebaseConfig.projectId`.

### 4.2 Express Server, Rate Limiting & AI Hardening (`server.ts`, `services/api/app/ai/*`)
- **Secret Redaction (`services/api/app/ai/providers/key-utils.ts`):**
  - `redactSecrets(raw: string): string` replaces anchored secret patterns without corrupting ordinary hyphenated identifiers:
    - `/(Bearer\s+)[A-Za-z0-9._-]{8,}/gi` -> `$1[REDACTED]`
    - `/AIza[0-9A-Za-z_-]{8,}/g` -> `[REDACTED]`
    - `/(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{16,}/g` -> `[REDACTED]`
    - `/gsk_[A-Za-z0-9_-]{8,}/g` -> `[REDACTED]`
    - `/(?<![A-Za-z0-9])AQ\.[A-Za-z0-9._-]{16,}/g` -> `[REDACTED]`
    - `/([?&]key=)[^&\s"']+/gi` -> `$1[REDACTED]`
  - Applied inside `openai.ts`, `groq.ts`, `gemini.ts`, `sendStructuredError` (`services/api/app/ai/orchestration/router.ts`), and `server.ts`.
- **Trusted Proxy & Rate Limiting (`services/api/app/ai/orchestration/{router.ts,rate-limit.ts}`, `server.ts`):**
  - In `server.ts`, enable `app.set('trust proxy', 1)` ONLY when `process.env.TRUST_PROXY === 'true'`.
  - `clientKey(req)` uses authenticated `req.user?.uid` when present, otherwise Express-resolved `req.ip || req.socket?.remoteAddress || 'unknown'` — NEVER raw unvalidated `x-forwarded-for`.
  - Inside `SlidingWindowRateLimiter.check()`, lazily prune expired buckets when `this.hits.size > 500` to keep memory bounded.
  - Instantiate `legacyAiLimiter = new SlidingWindowRateLimiter({ windowMs: 60_000, maxRequests: 30 })` protecting `POST /api/ai/ladder`, `POST /api/ai/chat`, and `POST /api/audio/transcribe` (returning `429` + `Retry-After` and `X-RateLimit-*` headers).
- **Middleware Ordering, Body Limits & Security Headers (`server.ts`):**
  - Security headers middleware: sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), geolocation=()` (leaving microphone unrestricted for Voice Input), sets `X-Frame-Options: SAMEORIGIN` only when `process.env.ALLOW_IFRAME_EMBEDDING !== 'true' && process.env.NODE_ENV === 'production'`, and in `NODE_ENV === 'production'` sets:
    `Content-Security-Policy: default-src 'self'; script-src 'self' https://apis.google.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://accounts.google.com https://*.googleapis.com https://*.firebaseapp.com; frame-src 'self' blob: https://*.firebaseapp.com https://accounts.google.com;`.
  - Route order & body limits:
    1. Apply `legacyAiLimiter` (or Express middleware) BEFORE route-level `15mb` JSON parser on `/api/audio/transcribe` so rate-limited unauthenticated callers cannot force 15 MB JSON parsing.
    2. Mount `express.json({ limit: '15mb' })` specifically on `/api/audio/transcribe`, `/api/v1/import-export/import`, and `/api/v1/import-export/detect`.
    3. Mount fallback `express.json({ limit: '2mb' })` globally.
    4. Mount JSON error handler `(err, _req, res, next)` returning clean JSON `{ error }` for `entity.too.large` (`413`) and `entity.parse.failed` (`400`) instead of Express HTML error pages.
- **Model, Audio, Validation & DB Error Mapping (`server.ts`):**
  - `POST /api/audio/transcribe`: check encoded `audioBase64.length <= Math.ceil(10 * 1024 * 1024 * 4 / 3) + 16` before decoding, normalize `const normalizedMime = mimeType.split(';')[0].trim().toLowerCase()`, accept whitelist `audio/webm`, `audio/mp4`, `audio/ogg`, `audio/wav`, `audio/mpeg`, and use `resolveAudioModel(...)` or documented default.
  - `POST /api/ai/chat` & `/api/ai/ladder`: resolve text model via `resolveGeminiModel(process.env.GEMINI_MODEL)`.
  - `POST /api/ai/ladder`: hydrate safe defaults (`programName`, `rungs` with normalized `elements[]` / `params: {}`, `proposedIO` with default `dataType: 'BOOL'`) into a temporary valid `PLCProject` and run `validateProject()`, returning `{ ...parsed, deterministicValidation: { valid: val.errors === 0, errors: val.errors, warnings: val.warnings, issues: val.issues } }`.
  - `/api/projects*` & `/api/chat*`: catch `DatabaseNotConfiguredError` and respond with HTTP `503`.
- **Graceful Shutdown (`server.ts`):**
  - Keep `let vite: ViteDevServer | undefined` and `const httpServer = app.listen(...)`; handle `SIGINT` and `SIGTERM` with an idempotent shutdown guard that closes `vite?.close()`, `httpServer.close(...)`, and `await closeDbPool()`.

### 4.3 Dual-Stack Synchronization (`App.tsx`, `ProjectsDashboard.tsx`, `usePlcStore.ts`, `universal-bridge.ts`, `LadderEditorWorkspace.tsx`)
- Add `"Open in Ladder Editor"` button (`aria-label={`Open ${p.name} in Ladder Editor`}`) on each project row in `ProjectsDashboard.tsx`, invoking `onOpenInEditor(project.id)` in `App.tsx`, which converts via `workspaceProjectToUniversalProject`, passes `{ project, sourceLabel: 'Workspace Project' }` into `pendingEditorImport`, marks `hasVisitedEditor = true`, and switches to `activeTab = 'editor'`.
- Add `onProjectSaved?: (project: UniversalPLCProject) => void` on `LadderEditorWorkspaceProps` and `UniversalEditorPageProps`.
- Add `upsertSyncedWorkspaceProject(project: PLCProject, options?: { switchTab?: boolean })` to `usePlcStore.ts`: merges `createdAt`, `version`, `history`, and matching non-element `symbols` when updating an existing `id` without changing `activeTab` unless `options?.switchTab` is true, and triggers cloud sync (`syncProjectToCloud`) + updates `lastSavedFingerprints`.
- Preserve original project metadata (`version`, non-default symbols, `programType`) gracefully during round-trip conversion in `src/core/universal-bridge.ts` and support optional `sourceLabel` in `LadderEditorWorkspace.tsx`.

### 4.4 Code Splitting & Chunk Optimization (`src/App.tsx`, `vite.config.ts`, `LadderEditorWorkspace.tsx`)
- In `src/App.tsx`, lazy-load `AIGeneratorPage`, `ManufacturersMatrix`, `LadderPreviewPage`, `ProjectsDashboard`, `ExportSafetyModal`, and `UniversalEditorPage` via `React.lazy()`, gating `<UniversalEditorPage />` on `hasVisitedEditor` (`activeTab === 'editor' || hasVisitedEditor`) inside `<Suspense>` so cold boot never loads the editor/simulator/import-export bundles. Also lazy-load `Fx5uExportModal` & `EditorAIAssistantPanel` inside `LadderEditorWorkspace.tsx`.
- In `vite.config.ts` (`build.rolldownOptions.output.manualChunks`), define Windows/POSIX-safe non-circular chunks:
  - `react-vendor`: `/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/`
  - `firebase-vendor`: `/[\\/]node_modules[\\/](firebase|@firebase)[\\/]/`
  - `lucide-vendor`: `/[\\/]node_modules[\\/]lucide-react[\\/]/`
  - `plc-engines`: `/[\\/](manufacturers|packages[\\/](ladder-core|plc-validation|plc-simulator|plc-import-export|shared-types))[\\/]/` (combined to avoid circular chunk warnings between `manufacturers` and `ladder-core`!)
  - `ladder-renderer`: `/[\\/]packages[\\/]ladder-renderer[\\/]/`
- Gate target: entry chunk `dist/assets/index-*.js` strictly `< 500 kB`.

### 4.5 Manufacturers Alignment & Tier-2 Compiler Previews (`ManufacturersMatrix.tsx`, `omron`, `schneider`, `rockwell`)
- Update `ManufacturersMatrix.tsx` to iterate `manufacturerRegistry.listManufacturers()` (all 13 Phase 8 `UniversalManufacturerAdapter` records), reading exact properties (`families`, `deviceCatalogue`, `capabilities`, `unsupportedFeatureWarnings`, `priorityTier`, `status`).
- Keep `ManufacturersMatrixProps.onSelectManufacturer?: (mfg: ManufacturerId) => void` strongly typed under `"strict": true`: map Tier-1/2 Workspace-supported vendors (`mitsubishi`, `siemens`, `rockwell`, `omron`, `schneider`) cleanly to `"Select in Workspace"`, while `'universal'` and Tier-3 `SCAFFOLDED`/`PLANNED` vendors display clear honest capability limits and a safe `"Open Ladder Editor"` / non-Workspace guidance button rather than casting invalid `ManufacturerId`s.
- Implement `compileOmronPreview` (`manufacturers/omron/index.ts`), `compileSchneiderPreview` (`manufacturers/schneider/index.ts`), and `compileRockwellPreview` (`manufacturers/rockwell/index.ts`) updating `capabilities.compilationPreview: 'PARTIAL'`, and use syntax-appropriate comment prefixes (`(* *)`, `//`, `;`) in `exportProjectToInstructionList` (`packages/plc-import-export/src/exporters/generic.ts`).

### 4.6 Modal Accessibility Hook & Compact Mobile Tabs (`useModalFocusTrap.ts`, `BottomEngineeringDock.tsx`, `EditorBottomPanel.tsx`)
- `src/utils/useModalFocusTrap.ts`:
  ```ts
  export function useModalFocusTrap(
    containerRef: React.RefObject<HTMLElement | null>,
    isOpen: boolean,
    onClose: () => void
  ): void
  ```
  Stores `onClose` in a ref (`useEffect` depends strictly on `[isOpen]`), saves `previousFocusRef.current` on open, focuses `[data-autofocus]` or first visible enabled non-hidden focusable element (`button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])` filtered by `getClientRects().length > 0`), wraps `Tab`/`Shift+Tab`, calls `e.stopPropagation()` + `onClose()` on `Escape`, and restores previous focus safely on unmount/close.
- Applied in `ExportSafetyModal.tsx`, `Fx5uExportModal.tsx`, `ProjectModals.tsx` (`NewProjectModal`, `OpenProjectModal`), and `ProjectsDashboard.tsx` Delete `alertdialog`.
- Compact collapsed tab labels (`Val`, `Sim`, `I/O`, `Code`) AND collapsed status banner (`0E · 1W · STOP` vs full text) on `< 640px` in `BottomEngineeringDock.tsx` & `EditorBottomPanel.tsx`.

### 4.7 Pure-TypeScript Binary PDF Generator (`packages/plc-import-export/src/exporters/pdf.ts`)
- Export `generateProjectPdfBytes(project: PLCProject): Uint8Array` with ZERO Node `Buffer` usage (`new TextEncoder()`):
  - Folds all PDF text strings strictly to 7-bit printable ASCII (`0x20..0x7E`, stripping `\r`/`\n` and escaping `\`, `(`, `)`) BEFORE computing stream `/Length` and 20-byte `xref` offsets.
  - Builds Catalog, Pages, multi-page Content streams (`/Helvetica`, `/Courier`), exact `xref`, `trailer`, `startxref`, `%PDF-1.4` .. `%%EOF`.
  - Extracts Device & I/O Table directly from `rung.elements` (`device.address`, `device.family`, `device.dataType`, `device.symbol`/`device.comment`) across all programs/networks/rungs, plus Safety & Vendor Verification Disclaimer.
- Add `binaryBytes?: Uint8Array` to `ExportArtifact` (`packages/plc-import-export/src/types/index.ts`).
- Update `FORMAT_COMPATIBILITY_REGISTRY` (`compatibility/index.ts`): `generic_pdf_doc` uses `extensions: ['.pdf']`, `mimeType: 'application/pdf'`.
- Wire `exportProjectFile({ format: 'generic_pdf_doc' })` (`exporters/generic.ts` / `index.ts`) to emit genuine PDF 1.4 (`binaryBytes` + `mimeType: 'application/pdf'` + `.pdf` extension), update download helper to accept `Uint8Array | string` with delayed `setTimeout(..., 1000)` URL revocation, and add `"Download PDF (.pdf)"` alongside existing HTML print button in `ExportSafetyModal.tsx` & `Fx5uExportModal.tsx`.

### 4.8 CI Workflow (`.github/workflows/ci.yml`) & E2E Reliability
- Add `.github/workflows/ci.yml` running `npm ci --legacy-peer-deps || npm ci`, `npm run lint`, `npm run test`, `npm run build`, PostgreSQL 16 service verification (`npx drizzle-kit push --config=src/db/drizzle.config.ts`), Playwright Chromium installation (`npx playwright install chromium`), and `npm run test:e2e`.
- In `tests/e2e/plc-genius-e2e.ts`: launch browser with `channel: process.env.CI ? undefined : 'chrome'`, verify security headers, `413` payload guard, modal focus trap, 13-vendor Matrix, `"Open in Ladder Editor"` -> save sync, binary `.pdf` download, and run the `/api/ai/ladder` `429` exhaustion test at the END of the E2E suite so IP-scoped limiter state does not pollute earlier tests.

---

## 5. Error Handling & Edge Cases
1. **Unconfigured Database in Local / CI Mode:** Calling any DB endpoint (`/api/projects`, `/api/chat`) when `SQL_HOST`/`SQL_USER`/`SQL_DB_NAME` are unset throws `DatabaseNotConfiguredError` mapped cleanly to HTTP `503` in `server.ts`.
2. **Oversized Express Body Order & JSON Errors:** Rate limiters run BEFORE `express.json({ limit: '15mb' })` on `/api/audio/transcribe`; route-specific `15mb` JSON parsers run BEFORE fallback `2mb` JSON parser; custom Express error middleware returns JSON `{ error }` on `413`/`400`.
3. **MediaRecorder Codec MIME Strings:** Browser audio MIME headers such as `audio/webm;codecs=opus` normalize cleanly to `audio/webm` before whitelist checking.
4. **PDF ASCII & Byte-Offset Exactness:** Pure `TextEncoder` 7-bit ASCII folding prior to stream `/Length` calculation prevents browser `Buffer` crashes and ensures zero corrupt `xref` offsets.
5. **Backwards Compatibility of `sync` IDs:** `upsertSyncedWorkspaceProject` updates matching `id` cleanly in place, merges preserved metadata (`history`, `version`, `createdAt`, `symbols`), and keeps user inside `Ladder Editor` until navigating manually.

---

## 6. Security & Privacy Considerations
- Zero API keys or private credentials in frontend code or build artifacts.
- Rate limiting uniformly protects both `/api/v1/ai/*` and legacy `/api/ai/*` + `/api/audio/transcribe`, keyed by validated `uid`/`req.ip` without raw unvalidated `X-Forwarded-For` spoofing and bounded by stale-key eviction.
- Upstream error text redaction strips anchored `Bearer`, `AIza`, `sk-`, `gsk_`, `AQ.`, and `?key=` tokens before HTTP error emission or server logs.
- Database write conflicts (`userId, id`) cannot overwrite another user's row or return silent false success.
- Security headers & production CSP allow Google Fonts, Firebase Auth popups/iframes, and hidden `<iframe srcdoc>` printing while enforcing `'self'` boundaries.

---

## 7. Testing & Verification Plan
1. **TypeScript Strict Gate:** `npm run lint` (`tsc --noEmit` with `"strict": true` enabled in `tsconfig.json`) -> `0` errors.
2. **Bundle Verification:** `npm run build` -> all output JS chunks `< 500 kB`, zero circular chunk warnings.
3. **Automated Unit / Integration Tests (`npm run test`):**
   - Existing 83 tests remain 100% passing.
   - Add [src/db/repository.test.ts](file:///c:/Users/yy003/Downloads/plc-genius/src/db/repository.test.ts): mock Drizzle client tests verifying composite PK `(userId, id)` conflict config, zero-row `.returning()` failure guard, `getOrCreateUser` DI threading, and `getDb()` lazy unconfigured error.
   - Extend [packages/plc-import-export/src/plc-import-export.test.ts](file:///c:/Users/yy003/Downloads/plc-genius/packages/plc-import-export/src/plc-import-export.test.ts): validate `generateProjectPdfBytes()` starts with `%PDF-1.4`, ends with `%%EOF`, contains valid `xref`/`startxref`, includes safety disclaimer + ASCII folding, and test `compileOmronPreview` / `compileSchneiderPreview` / `compileRockwellPreview`.
   - Extend [services/api/app/ai/tests/ai-pipeline.test.tsx](file:///c:/Users/yy003/Downloads/plc-genius/services/api/app/ai/tests/ai-pipeline.test.tsx): test `redactSecrets()` anchored token stripping without word corruption, `SlidingWindowRateLimiter` pruning + `429`, and deterministic payload limits.
4. **Playwright E2E (`npm run test:e2e`):**
   - Verify legacy `/api/ai/ladder` / `/api/ai/chat` / `/api/audio/transcribe` return `503` (key unset), `413` on >2MB `/api/ai/ladder`, security headers, and `429` at suite end.
   - Verify `Open in Ladder Editor` from `ProjectsDashboard`, saving in `Ladder Editor` syncs cleanly back to `ProjectsDashboard` without kicking user out of editor.
   - Verify `Manufacturers` tab displays all 13 manufacturers (`Beckhoff`, `Keyence`, `Omron`, `Schneider`, etc.).
   - Verify Modal `Tab` focus trapping + `Escape` focus return + `srcdoc` HTML/PDF export actions.
   - Verify 7-viewport sweep passes with `0` horizontal overflow, `0` overlapping controls, and zero console/page errors.

---

## 8. Rollout & Backwards Compatibility
1. Provide both baseline `0000_initial_schema.sql` and idempotent `DO $$` `0001_user_scoped_project_pk.sql` so clean containers and existing deployments migrate cleanly without manual teardown.
2. Keep REST API routes (`/api/projects/:id`, `/api/ai/ladder`, `/api/ai/chat`) contract-compatible for existing clients while enforcing security middleware.
3. Update `docs/KNOWN_ISSUES.md`, `docs/PERFORMANCE_REPORT.md`, `docs/SECURITY_AUDIT.md`, and `docs/REQUIRED_IMPROVEMENTS.md` after final verification metrics are measured.

---

## 9. Goldfish Review Triage Record (`3ca0d103-7d43-49f4-98ea-c9133375a2ff`)

| Severity | Finding | Disposition | Spec Resolution Applied |
| --- | --- | --- | --- |
| **Blocker 1** | Production CSP breaks Google Fonts & Firebase Auth popup/iframes; `SAMEORIGIN` risks iframe hosting | **Resolved** | Added Google Fonts, Firebase Auth (`*.firebaseapp.com`, `accounts.google.com`, `apis.google.com`) to Section 4.2 CSP; gated `X-Frame-Options` cleanly |
| **Blocker 2** | `clientKey` raw `X-Forwarded-For` IP spoofing, unbounded `hits` Map, audio parser before rate limiter | **Resolved** | Keyed on `uid`/`req.ip` (`TRUST_PROXY` gated), added >500 bucket eviction, placed `legacyAiLimiter` BEFORE 15 MB parser |
| **Blocker 3** | Missing `drizzle/0000` baseline SQL, non-idempotent `ADD CONSTRAINT`, omitted `chat_messages` index | **Resolved** | Specified `0000_initial_schema.sql` + idempotent `DO $$` `0001_user_scoped_project_pk.sql` + `chat_messages_user_proj_idx` (no blocking FK) |
| **Blocker 4** | `usePlcStore.importProject` kicks user to Workspace & duplicates IDs; `universal-bridge` wipes metadata | **Resolved** | Added `upsertSyncedWorkspaceProject` with `switchTab?: boolean` + ID dedup & metadata merge in Section 4.3 |
| **Blocker 5** | `ManufacturerId` lacks `'universal'` / Tier-3; `ManufacturersMatrix` property mismatch under `strict` | **Resolved** | Mapped exact `UniversalManufacturerAdapter` properties; typed Tier-1/2 selection vs Tier-3/Universal editor guidance |
| **Blocker 6** | Splitting `manufacturers` & `packages` creates circular chunking; hidden `UniversalEditorPage` defeats lazy loading | **Resolved** | Merged into single `'plc-engines'` chunk + lazy-gated `hasVisitedEditor` on `UniversalEditorPage` + `Fx5uExportModal` |
| **Blocker 7** | `Buffer` unavailable in browser PDF export; UTF-8 vs Latin-1 corrupts `xref`; missing `.pdf` registry & button | **Resolved** | Pure `TextEncoder` 7-bit ASCII folding prior to offsets, `binaryBytes?: Uint8Array`, `.pdf` registry + UI download buttons |
| **Warning 1** | Repository DI missing on `getOrCreateUser` & sibling fns; `503` mapping missing; `drizzle.config.ts` throws offline | **Resolved** | Threaded `{ database }` across all 7 fns, mapped `DatabaseNotConfiguredError` to `503`, added `--config=...` & offline defaults |
| **Warning 2** | `/detect` omitted from 15 MB limit; HTML `413`; `audio/webm;codecs=opus` rejected; AI validation unguarded | **Resolved** | Added `/detect` 15 MB route, JSON `413`/`400` middleware, MIME param stripping, hydrated safe AI rung/IO defaults |
| **Warning 3** | Unanchored `sk-` corrupts words; `AQ.` / `?key=` missed; Vite dev server omitted on shutdown | **Resolved** | Anchored secret regexes, added log redaction in `router.ts`, added idempotent `vite?.close()` on shutdown |
| **Warning 4** | Inline `onClose` resets focus trap; matches hidden `<input type="file">`; `Escape` leaks; `<640px` status banner overflows | **Resolved** | Ref-stabilized `onClose`, `:not([disabled]):not([type="hidden"])` + rects filter, `stopPropagation()`, compact status text |
| **Warning 5** | Firebase env overrides & CI workflow unspecified; E2E `channel: 'chrome'` & `429` test poisoning | **Resolved** | Specified Sections 4.1 (`VITE_FIREBASE_*`/`FIREBASE_PROJECT_ID`) & 4.8 (`.github/workflows/ci.yml`, CI browser fallback, isolated/trailing `429`) |
| **Nit 1** | Hardcoded `sourceLabel` on editor load; IL `;` comments on ST/Rockwell exports | **Resolved** | Added optional `sourceLabel` on `pendingEditorImport` & syntax-aware comments in `exportProjectToInstructionList` |
