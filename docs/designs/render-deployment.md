# PLC GENIUS — Render Production Deployment Specification

**Status:** Draft — Pending Goldfish Review  
**Date:** 2026-11-26  
**Target Platform:** Render Web Service (`runtime: node`, `plan: free`)  
**Source Repository:** `https://github.com/Yogesh994501/PLC` (branch `main`)

---

## 1. Architectural Context & Confirmed User Decisions

- **Deployment Model:** Single Render **Web Service only** (`plan: free`). No Render PostgreSQL database is provisioned in `render.yaml`, avoiding Render's 30-day free database expiration while keeping PLC GENIUS fully functional via browser `localStorage` project persistence, deterministic ladder validation, scan-cycle simulation, import/export, and server-side AI orchestration.
- **Database Behavior:** `src/db/index.ts` retains lazy pool allocation; without SQL environment variables, `isDatabaseConfigured()` returns `false` and `/api/health` reports `{ status: "ok", dbConfigured: false }`. If the user later attaches PostgreSQL env vars (`SQL_HOST`, `SQL_USER`, `SQL_DB_NAME`, `SQL_PASSWORD`), cloud persistence activates automatically without code changes.
- **Deploy Execution Path:** Neither Render CLI nor a Render Marketplace plugin is installed locally, so after committing and pushing `render.yaml` and production runtime fixes to `https://github.com/Yogesh994501/PLC`, live provisioning will run in Chrome via Render Dashboard Blueprints (`https://dashboard.render.com`), pausing cleanly for the user if Render/GitHub authentication is needed.

---

## 2. Production Blockers Identified During Audit

1. **Broken Start Script (`package.json`):**
   - Current script: `"start": "node server.ts"`.
   - Observed failure on Node `v24.18.1`: `TypeError [ERR_IMPORT_ATTRIBUTE_MISSING]: Module "file:///.../firebase-applet-config.json" needs an import attribute of "type: json"`.
   - Relying on uncompiled `.ts` execution in production also fails on Render's default LTS Node versions (`v20`/`v22`) unless `tsx` runs every request dependency in memory.
2. **Static Vite Import in Production (`server.ts:7`):**
   - Top-level `import { createServer as createViteServer, type ViteDevServer } from 'vite';` eagerly loads Vite/Rolldown in `NODE_ENV=production`, consuming significant RAM against Render Free tier's 512 MB limit even though `dist/` static assets are already pre-built.
3. **Portable `distDir` Resolution (`server.ts:789`):**
   - `path.resolve(__dirname, 'dist')` works only when `server.ts` executes from repo root. When bundled to `dist/server.mjs`, `__dirname` resolves to `<repo>/dist`, making `path.resolve(__dirname, 'dist')` point to `<repo>/dist/dist`.
4. **Static Caching & `/api/*` Fallback (`server.ts:790-793`):**
   - `express.static(distDir)` lacks asset vs. `index.html` cache-control separation.
   - `app.get('*', ...)` intercepts unknown `/api/*` GET routes and returns `index.html` (`200 OK`) instead of a JSON `404` error.
5. **Render Build `devDependencies` Pruning & Reverse Proxy Headers:**
   - Render exposes service `envVars` (`NODE_ENV=production`) during the build phase, causing `npm install` / `npm ci` to skip `devDependencies` (`esbuild`, etc.) unless `--include=dev` is specified in `buildCommand`.
   - Render terminates TLS at its edge proxy and sets `X-Forwarded-For`; `TRUST_PROXY=true` must be configured so `SlidingWindowRateLimiter` identifies real client IPs instead of throttling all traffic onto a single proxy IP.

---

## 3. Exact Design Changes

### 3.1 Build & Start Scripts (`package.json`)
- Add `"engines": { "node": ">=20.0.0" }`.
- Update build and start scripts:
  - `"build": "vite build && esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=dist/server.mjs"`
  - `"start": "node dist/server.mjs"`
  - Keep `"dev": "tsx server.ts"` unchanged for local development and Playwright E2E (`startTestServer`).
- Verify zero external server runtime dependency on Vite or `tsx` in `NODE_ENV=production`: `esbuild` compiles all first-party TS (`server.ts`, `src/`, `packages/`, `manufacturers/`, `services/`) into `dist/server.mjs` with `--packages=external` keeping `node_modules` external (`express`, `@google/genai`, `firebase-admin`, `pg`, `drizzle-orm`, `dotenv`).

### 3.2 Safe Firebase Config Loading (`src/lib/firebase-admin.ts`)
- Replace `import firebaseConfig from '../../firebase-applet-config.json';` with a small helper reading `path.resolve(process.cwd(), 'firebase-applet-config.json')` using `fs.readFileSync(..., 'utf-8')` wrapped in `try/catch`.
- Precedence stays identical: `process.env.FIREBASE_PROJECT_ID?.trim() || process.env.GOOGLE_CLOUD_PROJECT?.trim() || fileConfig?.projectId`.
- Works cleanly across `esbuild` bundle, `tsx` dev server, unit tests, and raw Node without ESM JSON import attribute errors or boot crashes if the JSON file is absent when env vars are set.

### 3.3 Production Server Hardening (`server.ts`)
- Replace top-level static runtime import from `'vite'` with:
  - Type-only import: `import type { ViteDevServer } from 'vite';`
  - Lazy dev import inside the `NODE_ENV !== 'production'` branch: `const { createServer: createViteServer } = await import('vite');`
- Resolve `distDir` deterministically across both root `server.ts` and bundled `dist/server.mjs`:
  ```ts
  const distDir = fs.existsSync(path.resolve(__dirname, 'index.html'))
    ? __dirname
    : path.resolve(__dirname, 'dist');
  ```
- Guard missing build directory cleanly in production (throw a clear startup error if `dist/index.html` does not exist so Render health checks fail loudly instead of silently serving 404s).
- Serve static files & SPA fallback safely:
  - `express.static(distDir, { index: false, setHeaders })`: set `Cache-Control: public, max-age=31536000, immutable` on `/assets/` hashed bundles, and `Cache-Control: no-cache` on `.html`.
  - Unknown API routes handler before SPA catch-all: `app.all('/api/*', (_req, res) => res.status(404).json({ error: 'API endpoint not found', code: 'NOT_FOUND' }));`
  - SPA fallback `app.get('*', (_req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(distDir, 'index.html')); });`.
- Update `Content-Security-Policy` check if needed only if runtime browser verification finds any blocked asset (currently Vite `dist/index.html` emits external module `<script src="/assets/...">` and Google Fonts stylesheets already whitelisted in line 357).

### 3.4 Render Blueprint (`render.yaml`)
Create `render.yaml` at repository root:
```yaml
services:
  - type: web
    name: plc-genius
    runtime: node
    plan: free
    region: oregon
    branch: main
    buildCommand: npm ci --include=dev && npm run build
    startCommand: npm start
    healthCheckPath: /api/health
    autoDeploy: true
    envVars:
      - key: NODE_ENV
        value: production
      - key: NODE_VERSION
        value: 22.14.0
      - key: TRUST_PROXY
        value: "true"
      - key: AI_DEFAULT_PROVIDER
        value: gemini
      - key: GEMINI_MODEL
        value: gemini-4-hydrogen
      - key: GEMINI_API_KEY
        sync: false
```

---

## 4. Verification Plan (Local Production Parity + Live Render Check)

1. Run `npm run lint` (`tsc --noEmit`) -> `0` errors.
2. Run `npm run build` -> verifies `vite build` (all frontend JS chunks `< 500 kB`) and `esbuild` generates `dist/server.mjs`.
3. Run `npm run test` -> all `>= 93` unit/integration tests pass.
4. Start production server directly via `NODE_ENV=production TRUST_PROXY=true node dist/server.mjs` and verify with HTTP + Chromium:
   - `GET /api/health` -> HTTP `200`, `{ status: "ok", service: "plc-genius-api", dbConfigured: false }`
   - `GET /api/nonexistent` -> HTTP `404` JSON (not `index.html`)
   - `GET /` and `/assets/*.js` -> HTTP `200` with appropriate `Cache-Control` and security headers
   - Chromium headless visit confirms `0` console errors, `0` CSP blocks, `0` page errors, and full interactive ladder workspace load.
5. Run full `npm run test:e2e` (`Chrome: true, Edge: true`) after edits to confirm zero dev/E2E regressions.
6. Commit & push updated repository to `https://github.com/Yogesh994501/PLC` (`main`).
7. Launch Chrome `browser` subagent to open Render Dashboard Blueprint deploy flow (`https://dashboard.render.com/blueprints` / `https://render.com/deploy?repo=https://github.com/Yogesh994501/PLC`), pause if the user must sign in, complete deployment, and verify the live `.onrender.com/api/health` and UI render cleanly.
