# PLC GENIUS — Performance & Build Measurement Report

**Measurement Date:** 2026-11-26 (Post-UI & Micro-Interactions Overhaul)
**Toolchain:** Vite `v8.3.8` (Rolldown), TypeScript (`tsc --noEmit` with `"strict": true`), Node `tsx --test`, Playwright (`Chrome` + `Edge`)

---

## 1. Observed Build Metrics (`vite build`)

| Metric | Prior Baseline | Post-Remediation (`npm run build`) | Notes |
| --- | --- | --- | --- |
| Build Duration | `2.10s` | **`2.35s`** | Clean production build with 0 chunks > 500 kB |
| Modules Transformed | `1798` | `2205` | Full strict TypeScript + ESM transform (incl. Motion UI primitives) |
| `dist/index.html` | `2.18 kB` (`gzip: 1.01 kB`) | `2.43 kB` (`gzip: 1.06 kB`) | App HTML entrypoint |
| `dist/assets/index-*.css` | `55.53 kB` (`gzip: 10.67 kB`) | `78.22 kB` (`gzip: 13.02 kB`) | Tailwind CSS v4 bundle + specular border masks |
| **Entry Chunk (`dist/assets/index-*.js`)** | `865.59 kB` (`gzip: 208.70 kB`) | **`181.44 kB` (`gzip: 47.14 kB`)** | **-79.0% reduction** via `React.lazy()` routes/modals + `manualChunks` |
| `plc-engines` chunk | Included in entry | `342.81 kB` (`gzip: 87.02 kB`) | Unified non-circular engine/manufacturer core chunk |
| `react-vendor` chunk | `210.91 kB` | `210.54 kB` (`gzip: 65.70 kB`) | React / ReactDOM |
| `UniversalEditorPage` lazy chunk | Included in entry | `200.76 kB` (`gzip: 45.89 kB`) | Loaded on first visit to `Ladder Editor` |
| `motion-vendor` chunk | N/A | `121.15 kB` (`gzip: 39.28 kB`) | Isolated `motion` / `framer-motion` / `motion-dom` / `motion-utils` chunk |
| `firebase-vendor` chunk | `98.52 kB` | `98.52 kB` (`gzip: 29.87 kB`) | Firebase Auth SDK |
| `ladder-renderer` chunk | Included in entry | `60.75 kB` (`gzip: 18.06 kB`) | SVG ladder canvas renderer |
| `AIGeneratorPage` lazy chunk | Included in entry | `47.58 kB` (`gzip: 12.61 kB`) | Lazy AI generator route |
| `lucide-vendor` chunk | Included in entry | `18.08 kB` (`gzip: 5.87 kB`) | Lucide engineering icon set |
| `AIAssistantDrawer` / `ProjectsDashboard` / `LadderPreviewPage` / `ExportSafetyModal` / `ManufacturersMatrix` | Included in entry | `6.62 kB` – `17.54 kB` each | On-demand lazy route/modal chunks |

---

## 2. Observed Verification Results (`lint`, `test`, `build`, `test:e2e`)

| Command | Measured Result | Scope Verified |
| --- | --- | --- |
| `npm run lint` (`tsc --noEmit`) | **PASS (0 errors)** | Full strict (`"strict": true`) typecheck across `src/`, `packages/`, `manufacturers/`, `services/`, `tests/` |
| `npm run test` | **PASS (`93 / 93` tests in `6.14s`)** | Core engine, DB repository isolation, AI pipeline & redaction, FX5U validation/simulation, binary PDF 1.4 export, 13-vendor matrix & `compilePreview`, SSR & ARIA tests for `MicroButtons` |
| `npm run build` | **PASS (`2.35s`, all chunks `< 343 kB`)** | Production Vite bundle verified strictly below 500 kB chunk budget (`motion-vendor` split at `121.15 kB`) |
| `npm run test:e2e` | **PASS (`Chrome: true, Edge: true`)** | Live `server.ts` API security headers/limits/rate limits (`413`, `503`, `429`), Desktop CRUD + `Open in Ladder Editor` save sync + Escape modal focus trap + 13 manufacturers + 7-viewport geometry/screenshot sweep |

---

## 3. Runtime Memory & Scaling Safeguards Verified

- **Lazy PostgreSQL Pool (`src/db/index.ts`):** `pg.Pool` is not allocated at startup when database credentials are absent; `closeDbPool()` drains cleanly on `SIGINT`/`SIGTERM`.
- **Bounded Rate-Limiter Map (`services/api/app/ai/orchestration/rate-limit.ts`):** Evicts expired IP/user timestamps when `hits.size > 500`.
- **Bounded Project & Simulator History:** `MAX_PROJECT_SNAPSHOTS = 20`, `maxHistory: 200`, `maxEvents: 500`, and automatic simulation timer pause when `Ladder Editor` tab is hidden.
