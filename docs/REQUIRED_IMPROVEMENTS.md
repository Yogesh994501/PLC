# PLC GENIUS — Required Improvements & Engineering Roadmap Report

**Date:** 2026-11-26
**Status:** P0–P3 Engineering Remediation Pass Completed (`npm run lint`, `88/88` unit tests, `npm run build` at `174.22 kB` entry JS, and Chrome/Edge `npm run test:e2e` verified)
**Design Specification:** [docs/designs/required-improvements-remediation.md](file:///c:/Users/yy003/Downloads/plc-genius/docs/designs/required-improvements-remediation.md)

## 0. Remediation Completion Ledger (2026-11-26)

| Priority | Item | Implementation Status | Verified Outcome |
| --- | --- | --- | --- |
| **P0-1** | Composite `(user_id, id)` DB isolation & `.returning()` check + `0000`/`0001` migrations | **Completed & Verified** | Verified via [repository.test.ts](file:///c:/Users/yy003/Downloads/plc-genius/src/db/repository.test.ts) & [drizzle/](file:///c:/Users/yy003/Downloads/plc-genius/drizzle/0001_user_scoped_project_pk.sql) |
| **P0-2** | Legacy AI rate limits (`429`), anti-spoof `clientKey`, `2 MB` default JSON cap (`413`), secret redaction, deterministic validation on `/api/ai/ladder` | **Completed & Verified** | Verified in `ai-pipeline.test.tsx` (#21) and live E2E (`413`, `503`, `429`) |
| **P1-1** | Dual-Stack sync bridge (`Open in Ladder Editor` + `upsertSyncedWorkspaceProject` Ctrl+S save sync preserving metadata & staying in Editor) | **Completed & Verified** | Verified in `engine.test.ts` and `test:e2e` Desktop Journeys |
| **P1-2** | Enable `"strict": true` in [tsconfig.json](file:///c:/Users/yy003/Downloads/plc-genius/tsconfig.json) | **Completed & Verified** | `npm run lint` (`tsc --noEmit`) exited `0` cleanly |
| **P1-3** | Lazy DB pool + `503` mapping, security headers & CSP, graceful `SIGINT`/`SIGTERM`, `VITE_FIREBASE_*` & `FIREBASE_PROJECT_ID` overrides | **Completed & Verified** | Verified via `repository.test.ts` and E2E security header probes |
| **P1-4** | `React.lazy()` routes/modals/editor + non-circular Vite `manualChunks` (`plc-engines`) | **Completed & Verified** | Main entry chunk dropped from `865.59 kB` -> **`174.22 kB`** (`1.77s` build) |
| **P2-1** | `ManufacturersMatrix` wired to all 13 Phase 8 vendors + Omron/Schneider/Rockwell `compilePreview` | **Completed & Verified** | Verified in `plc-import-export.test.ts` and `test:e2e` (`13` cards rendered) |
| **P2-2** | Accessible focus trapping & focus return (`useModalFocusTrap`) across all dialogs | **Completed & Verified** | Verified in `ExportSafetyModal`, `Fx5uExportModal`, `ProjectModals`, and Delete dialog (`Escape` close verified in E2E) |
| **P2-3** | Compact `<640px` status banner & tab labels in collapsed bottom docks | **Completed & Verified** | Verified across 7 responsive viewports (`0` horizontal overflow) |
| **P2-4** | Complete `.env.example`, ignore `.aistudio/`, add `--config` Drizzle scripts (non-destructive lockfile retention) | **Completed & Verified** | Added cleanly without deleting `bun.lock` or user screenshots |
| **P3-1** | Pure-TypeScript binary PDF 1.4 generator (`generic_pdf_doc`) | **Completed & Verified** | Valid `.pdf` download & byte-exact `xref` verified in `plc-import-export.test.ts` |
| **P3-3** | GitHub Actions CI workflow (`.github/workflows/ci.yml`) | **Completed** | Configured PostgreSQL 16 service, `db:push`, Playwright Chromium, and `test:e2e` |

### Remaining Long-Term / External Strategic Items
- **Official Vendor Software Round-Trip Testing (`officialSoftwareTested: false`):** Manual import/compile in physical GX Works3, TIA Portal, and Studio 5000 installations remains outside automated repository scope.
- **GCP Console API Restrictions:** Operator verification recommended for public client key in `firebase-applet-config.json`.
- **Tier-3 Adapter Expansion:** Tier 3 manufacturers (`Beckhoff`, `ABB`, `Delta`, `Keyence`, `Panasonic`, `WAGO`, `Phoenix Contact`, `LS Electric`) remain explicitly marked `SCAFFOLDED`/`PLANNED` until full instruction/device catalogs are implemented.
- **Optional Native Desktop Packaging (`Electron`/`Tauri`) & Read-Only Fieldbus Monitoring Bridge.**

---

## 1. Executive Priority Matrix

| Priority | Category | Issue / Gap | Affected Areas |
| --- | --- | --- | --- |
| **P0** | Data Integrity / Security | Cross-user primary-key collision silent failure in `upsertUserProject` | [src/db/repository.ts](file:///c:/Users/yy003/Downloads/plc-genius/src/db/repository.ts), [src/db/schema.ts](file:///c:/Users/yy003/Downloads/plc-genius/src/db/schema.ts) |
| **P0** | Security / API Hygiene | Legacy AI routes lack rate limiting, schema checks, multi-provider routing, and deterministic validation | [server.ts](file:///c:/Users/yy003/Downloads/plc-genius/server.ts) (`/api/ai/*`, `/api/audio/transcribe`), [AIAssistantDrawer.tsx](file:///c:/Users/yy003/Downloads/plc-genius/src/components/AIAssistantDrawer.tsx) |
| **P1** | Architecture | Dual parallel ASTs, renderers, simulators, validators, and siloed storage (`src/` vs `packages/`) | [src/core/types.ts](file:///c:/Users/yy003/Downloads/plc-genius/src/core/types.ts), [packages/shared-types/src/index.ts](file:///c:/Users/yy003/Downloads/plc-genius/packages/shared-types/src/index.ts), [storage.ts](file:///c:/Users/yy003/Downloads/plc-genius/packages/ladder-editor/src/storage.ts), [usePlcStore.ts](file:///c:/Users/yy003/Downloads/plc-genius/src/store/usePlcStore.ts) |
| **P1** | Code Quality / Safety | TypeScript `strict` mode disabled (`strict`, `strictNullChecks`, `noImplicitAny` absent) | [tsconfig.json](file:///c:/Users/yy003/Downloads/plc-genius/tsconfig.json) |
| **P1** | Server Reliability | Eager DB pool creation at module import, no security headers, no graceful shutdown, single-ENV Firebase config | [src/db/index.ts](file:///c:/Users/yy003/Downloads/plc-genius/src/db/index.ts), [server.ts](file:///c:/Users/yy003/Downloads/plc-genius/server.ts), [firebase-applet-config.json](file:///c:/Users/yy003/Downloads/plc-genius/firebase-applet-config.json) |
| **P1** | Performance | Entry JS bundle (`865.59 kB`, gzip `208.70 kB`) exceeds Vite's `500 kB` chunk threshold | [vite.config.ts](file:///c:/Users/yy003/Downloads/plc-genius/vite.config.ts), [src/App.tsx](file:///c:/Users/yy003/Downloads/plc-genius/src/App.tsx) |
| **P2** | Tooling / Repo Hygiene | Dual lockfiles (`bun.lock` + `package-lock.json`), stale `.aistudio/` artifacts tracked, incomplete `.env.example` | [package.json](file:///c:/Users/yy003/Downloads/plc-genius/package.json), [.env.example](file:///c:/Users/yy003/Downloads/plc-genius/.env.example), [.gitignore](file:///c:/Users/yy003/Downloads/plc-genius/.gitignore) |
| **P2** | Manufacturer Coverage | Registry mismatch (`ManufacturersMatrix` vs Phase 8 registry); 8 Tier-3 vendors unimplemented; Tier-2 gaps | [ManufacturersMatrix.tsx](file:///c:/Users/yy003/Downloads/plc-genius/src/components/ManufacturersMatrix.tsx), [manufacturers/other/index.ts](file:///c:/Users/yy003/Downloads/plc-genius/manufacturers/other/index.ts), [omron/index.ts](file:///c:/Users/yy003/Downloads/plc-genius/manufacturers/omron/index.ts), [schneider/index.ts](file:///c:/Users/yy003/Downloads/plc-genius/manufacturers/schneider/index.ts) |
| **P2** | Accessibility (WCAG) | Modals lack keyboard focus trapping & focus restoration; minor collapsed bottom-tab overflow at `390px` | [ExportSafetyModal.tsx](file:///c:/Users/yy003/Downloads/plc-genius/src/components/ExportSafetyModal.tsx), [Fx5uExportModal.tsx](file:///c:/Users/yy003/Downloads/plc-genius/packages/ladder-editor/src/components/Fx5uExportModal.tsx), [ProjectModals.tsx](file:///c:/Users/yy003/Downloads/plc-genius/packages/ladder-editor/src/components/ProjectModals.tsx) |
| **P3** | Product & Portability | Direct downloadable PDF generation, Desktop wrapper (if targeted), CI pipeline, official vendor IDE verification | [packages/plc-import-export/src/exporters/generic.ts](file:///c:/Users/yy003/Downloads/plc-genius/packages/plc-import-export/src/exporters/generic.ts) |

---

## 2. Critical & High-Priority Improvements (P0 – P1)

### P0-1. Fix Cross-User Project ID Collision in PostgreSQL `upsertUserProject`
- **Current Behavior:** In [src/db/schema.ts](file:///c:/Users/yy003/Downloads/plc-genius/src/db/schema.ts) (`line 20`), `plcProjects.id` is defined as a standalone global primary key (`text('id').primaryKey()`), not scoped per user. In [src/db/repository.ts](file:///c:/Users/yy003/Downloads/plc-genius/src/db/repository.ts) (`lines 62–91`), `upsertUserProject` executes `.onConflictDoUpdate({ target: plcProjects.id, ..., where: eq(plcProjects.userId, user.id) })` without checking `.returning()`. If two users save a project carrying the same ID (such as a template/sample or re-imported ID), the second user's write hits the PK conflict, fails the `WHERE` predicate, writes **0 rows**, and still returns HTTP `200` with `updatedProject`.
- **Required Fix:**
  1. Migrate `plc_projects` to use either a composite primary key `(userId, id)` or generate server-scoped composite IDs / enforce `.returning()` and throw `409 Conflict` if 0 rows are updated.
  2. Scope `chatMessages.projectId` with a foreign key or compound user ownership index so chat turns cannot orphan or collide.

### P0-2. Unify and Harden Legacy `/api/ai/*` Endpoints Under `/api/v1/ai`
- **Current Behavior:** [services/api/app/ai/orchestration/router.ts](file:///c:/Users/yy003/Downloads/plc-genius/services/api/app/ai/orchestration/router.ts) enforces `SlidingWindowRateLimiter`, strict input schema validation, multi-provider adapter selection (`gemini`, `openai`, `groq`), `resolveGeminiModel()`, and deterministic validation gates. By contrast, [server.ts](file:///c:/Users/yy003/Downloads/plc-genius/server.ts) still exposes legacy endpoints used by [AIAssistantDrawer.tsx](file:///c:/Users/yy003/Downloads/plc-genius/src/components/AIAssistantDrawer.tsx):
  - `POST /api/ai/ladder` (`line 410`): **no rate limiting**, hardcoded `'gemini-4-hydrogen'`, no `openai`/`groq` fallback, returns raw LLM JSON without deterministic validation.
  - `POST /api/ai/chat` (`line 312`): **no rate limiting**, optional auth (`optionalAuth`), hardcoded `'gemini-4-hydrogen'`.
  - `POST /api/audio/transcribe` (`line 256`): **no authentication or rate limiting**, inherits global `express.json({ limit: '15mb' })` (`line 166`) across all endpoints.
- **Required Fix:**
  1. Apply per-IP + per-user rate limiting and lower default JSON payload limits globally (e.g., `2mb`), restricting `15mb` strictly to `/api/audio/transcribe` and `/api/v1/import-export/import`.
  2. Route Workspace AI chat/ladder generation through the Phase 6 orchestrator pipeline (`createPhase6AIRouter`) or share `SlidingWindowRateLimiter`, multi-provider fallback, and mandatory deterministic post-generation validation before returning ladder proposals.

### P1-1. Consolidate the Dual Parallel Architecture (`src/*` vs `packages/*`)
- **Current Behavior:** The platform maintains two independent stacks bridged via [src/core/universal-bridge.ts](file:///c:/Users/yy003/Downloads/plc-genius/src/core/universal-bridge.ts):
  1. Legacy `Workspace` stack (`src/core/types.ts`, `src/validation/validator.ts`, `src/simulator/scan-engine.ts`, `src/renderer/LadderCanvas.tsx`, `src/manufacturers/registry.ts`, `src/store/usePlcStore.ts`).
  2. Universal `Ladder Editor` modular stack (`packages/shared-types`, `packages/ladder-core`, `packages/ladder-renderer`, `packages/ladder-editor`, `packages/plc-validation`, `packages/plc-simulator`, `packages/plc-import-export`, `manufacturers/*`).
- **Concrete User Impact Today:**
  - Projects saved in `Ladder Editor` use [packages/ladder-editor/src/storage.ts](file:///c:/Users/yy003/Downloads/plc-genius/packages/ladder-editor/src/storage.ts) (`plc_genius_universal_editor_projects_v2` in `localStorage` only) and are completely invisible in [ProjectsDashboard.tsx](file:///c:/Users/yy003/Downloads/plc-genius/src/components/ProjectsDashboard.tsx) and PostgreSQL cloud sync (`/api/projects`).
  - Fixes or new instructions added in one stack (e.g., `Workspace` vs `Ladder Editor`) require duplicate implementation and regression tests.
- **Required Fix:**
  1. Unify project storage so `LocalStorageProjectAdapter` + `usePlcStore` read/write a single canonical schema (Universal `PLCProject` v2) backed by both `localStorage` and authenticated `/api/projects` cloud sync.
  2. Gradually retire `src/validation/validator.ts`, `src/simulator/scan-engine.ts`, and `src/manufacturers/registry.ts` in favor of `@plc-genius` `packages/*` modules + `manufacturers/core`, adding `Open in Ladder Editor` directly from `ProjectsDashboard`.

### P1-2. Enable TypeScript `strict` Mode in `tsconfig.json`
- **Current Behavior:** [tsconfig.json](file:///c:/Users/yy003/Downloads/plc-genius/tsconfig.json) omits `"strict": true`, `"strictNullChecks": true`, and `"noImplicitAny": true`.
- **Required Fix:** Enable `"strict": true` incrementally (starting with `strictNullChecks: true` cleanly across `packages/`, `services/`, and `src/`), eliminating silent `undefined` property accesses at compile time.

### P1-3. Harden Server Startup, HTTP Security Headers & Environment Guards
- **Current Behavior:**
  - [src/db/index.ts](file:///c:/Users/yy003/Downloads/plc-genius/src/db/index.ts) creates `pg.Pool` eagerly at import time even when `SQL_HOST`/`SQL_DB_NAME` are unset.
  - [server.ts](file:///c:/Users/yy003/Downloads/plc-genius/server.ts) configures no security middleware headers (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options` — while allowing internal print `<iframe srcdoc>` cleanly), no CORS configuration for production multi-origin deployments, and no `SIGTERM`/`SIGINT` handler to close Express & drain `pg.Pool`.
  - [firebase-applet-config.json](file:///c:/Users/yy003/Downloads/plc-genius/firebase-applet-config.json) hardcodes Firebase project settings rather than supporting environment-specific staging/production configuration (`VITE_FIREBASE_*`).
- **Required Fix:** Lazy-initialize PostgreSQL only when `SQL_HOST && SQL_USER && SQL_DB_NAME` exist, add HTTP security headers and graceful shutdown hooks in `server.ts`, and support `VITE_FIREBASE_*` overrides in `src/lib/firebase.ts` and `src/lib/firebase-admin.ts`.

### P1-4. Code-Split Client Bundle Below `500 kB`
- **Current Behavior:** Production `npm run build` outputs `dist/assets/index-CILXSsJF.js` at `865.59 kB` (`gzip: 208.70 kB`), triggering Vite's chunk-size warning because `AIGeneratorPage`, `ManufacturersMatrix`, `LadderPreviewPage`, `ProjectsDashboard`, and all 13 manufacturer metadata tables are imported synchronously in [src/App.tsx](file:///c:/Users/yy003/Downloads/plc-genius/src/App.tsx).
- **Required Fix:** Wrap secondary views (`AIGeneratorPage`, `ManufacturersMatrix`, `LadderPreviewPage`, `ProjectsDashboard`) and heavy modals (`ExportSafetyModal`, `Fx5uExportModal`) in `React.lazy()` + `<Suspense>`, and lazy-load manufacturer catalogs on demand to reduce initial entry JS below `350 kB`.

---

## 3. Medium-Priority Product, Ecosystem & UX Improvements (P2)

### P2-1. Align `ManufacturersMatrix` with Phase 8 Registry & Expand Vendor Adapters
- **Current Behavior:**
  - [src/components/ManufacturersMatrix.tsx](file:///c:/Users/yy003/Downloads/plc-genius/src/components/ManufacturersMatrix.tsx) (`line 4`) reads `MANUFACTURER_LIST` from legacy `src/manufacturers/registry.ts` instead of `manufacturers/core/registry.ts` (which tracks all 13 manufacturers with granular capability matrices and firmware rules).
  - Across `manufacturers/`: only Mitsubishi `FX5U` and Siemens `S7-1200`/`S7-1500` have complete instruction/address validators. **8 Tier 3 vendors** (`beckhoff`, `abb`, `delta`, `keyence`, `panasonic`, `wago`, `phoenix-contact`, `ls-electric` in [manufacturers/other/index.ts](file:///c:/Users/yy003/Downloads/plc-genius/manufacturers/other/index.ts)) are placeholders (`SCAFFOLDED`/`PLANNED`) with empty catalogs; **Omron** (`omron/index.ts`) and **Schneider** (`schneider/index.ts`) are `IN_DEVELOPMENT` without compiler previews or simulator timing overrides; **Rockwell L5X** parser ([rockwellL5x.ts](file:///c:/Users/yy003/Downloads/plc-genius/packages/plc-import-export/src/parsers/rockwellL5x.ts)) handles a neutral-text subset without full nested branch ASTs or Add-On Instructions (AOIs).
- **Required Fix:**
  1. Point `ManufacturersMatrix.tsx` to `manufacturers/core/registry.ts` so displayed capabilities, firmware versions, and unsupported feature warnings match `/api/v1/manufacturers` and the conversion engine identically.
  2. Implement Tier-2 compiler previews & simulator timebase rules (`1ms` Rockwell/Siemens vs `100ms` FX5U, `TON`/`TOF`/`RTO` semantics) and prioritize Tier-3 CODESYS/EtherCAT device catalogs (Beckhoff TwinCAT 3, Keyence KV-8000, Delta AS).

### P2-2. Modal Keyboard Accessibility (Focus Trapping & Focus Return)
- **Current Behavior:** Dialogs in [ExportSafetyModal.tsx](file:///c:/Users/yy003/Downloads/plc-genius/src/components/ExportSafetyModal.tsx), [Fx5uExportModal.tsx](file:///c:/Users/yy003/Downloads/plc-genius/packages/ladder-editor/src/components/Fx5uExportModal.tsx), [ProjectModals.tsx](file:///c:/Users/yy003/Downloads/plc-genius/packages/ladder-editor/src/components/ProjectModals.tsx), and [ProjectsDashboard.tsx](file:///c:/Users/yy003/Downloads/plc-genius/src/components/ProjectsDashboard.tsx) implement `role="dialog"` / `role="alertdialog"`, yet do not trap `Tab`/`Shift+Tab` inside the active modal or restore focus to the triggering button when closed via `Escape`.
- **Required Fix:** Add a shared `useModalFocusTrap(isOpen, onClose)` hook binding `Escape` and `Tab` cycling across focusable elements for every modal.

### P2-3. Mobile `390px` Bottom Dock Tab Ergonomics & Responsive Visual Polish
- **Current Behavior:** At `390x844` in collapsed state, [BottomEngineeringDock.tsx](file:///c:/Users/yy003/Downloads/plc-genius/src/components/BottomEngineeringDock.tsx) displays full tab strings (`Simulation & Watch Table`, `I/O Cross-Reference`, `IL / Structured Text`) inside an `overflow-x-auto` container after `Validation: 0 Errors | 1 Warning`, requiring horizontal scroll inside the bar to tap rightmost tabs before expanding.
- **Required Fix:** Render compact tab labels on `< 640px` (`Val`, `Sim`, `I/O`, `Code`) when collapsed so all 4 tabs and the `Expand` control fit comfortably without inner scrolling.

### P2-4. Repository, Lockfile & Environment Documentation Hygiene
- **Current Findings:**
  1. **Dual Lockfiles:** Both `bun.lock` (`130,024` bytes) and `package-lock.json` (`263,248` bytes) coexist at repository root, while `npm install` previously required `--legacy-peer-deps` after updating `esbuild` to `^0.28.2`. Standardized lockfile policy (`npm` vs `bun`) should remove the unused lockfile and regenerate a clean single lockfile matching `package.json`.
  2. **Stale Tracked Artifacts:** `.aistudio/` contains dozens of historical media PNG screenshots directly inside the workspace tree; `.gitignore` ([.gitignore](file:///c:/Users/yy003/Downloads/plc-genius/.gitignore)) only excludes `node_modules/`, `build/`, `dist/`, `coverage/`, `*.log`, and `.env*`. Add temporary artifact folders (`/.aistudio/` or scratch images) to `.gitignore` and remove committed scratch screenshots.
  3. **Incomplete `.env.example`:** [.env.example](file:///c:/Users/yy003/Downloads/plc-genius/.env.example) omits `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, `PORT`, `NODE_ENV`, `OPENAI_API_KEY`, `GROQ_API_KEY`, and `DISABLE_HMR`. Update `.env.example` with clear comments and add a Drizzle migration check/script in `package.json`.

---

## 4. Lower-Priority & Strategic Roadmap Items (P3)

1. **Direct Binary PDF Generation (`generic_pdf_doc`)**: Replace print-dialog-only `<iframe srcdoc>` HTML printing with an optional client/server PDF renderer (e.g., `pdfmake` or `jspdf` loaded lazily) so users receive a standalone `.pdf` download alongside `.doc.html`.
2. **Official Vendor Software Round-Trip Verification Matrix**: Execute manual import/compile checks of generated `.plcopen.xml`, `.il.txt`, `.st.txt`, and `.l5x` files inside official **Mitsubishi GX Works3**, **Siemens TIA Portal**, and **Rockwell Studio 5000** installations, recording exact software versions tested and unresolved constructs. Currently `officialSoftwareTested` remains `false` for all exchange formats by design.
3. **CI/CD Automation & Automated E2E Gate**: Add a GitHub Actions (or equivalent CI) workflow executing `npm run lint`, `npm run test`, `npm run build`, and `npm run test:e2e` on pull requests against an ephemeral PostgreSQL service container so `src/db/repository.ts` queries are integration-tested against real Postgres.
4. **Optional Desktop Packaging (`Electron` / `Tauri`)**: `LadderEditorWorkspace.tsx` notes reusable Web/Desktop architecture, yet no desktop build configuration exists in `package.json`. If offline shop-floor desktop distribution is desired, configure Electron/Tauri around `dist/` + embedded Node/sidecar IPC with local file-system save/open adapters.
5. **Hardware-in-the-Loop / Read-Only PLC Monitoring Bridge (Future)**: Support optional Modbus TCP / OPC-UA read-only watch-table binding in a local desktop/edge companion agent without bypassing safety disclaimers.
