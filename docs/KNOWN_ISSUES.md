# PLC GENIUS — Known Issues & Architectural Boundaries

**Last Updated:** 2026-11-26 (Post-Remediation Pass)

---

## 1. Confirmed Limitations (By Design / External Environment)

1. **AI Generation Requires Server-Side Provider Key (`GEMINI_API_KEY`)**
   - In clean environments without a valid non-placeholder `GEMINI_API_KEY` (or optional `OPENAI_API_KEY` / `GROQ_API_KEY`), AI endpoints (`/api/ai/ladder`, `/api/ai/chat`, `/api/audio/transcribe`, `/api/v1/ai/*`) intentionally fail closed with `503 Service Unavailable`. Placeholder strings (`MY_GEMINI_API_KEY`, etc.) are rejected cleanly.

2. **PostgreSQL Cloud Persistence Unconfigured Locally (`dbConfigured: false`)**
   - When `SQL_HOST`, `SQL_USER`, and `SQL_DB_NAME` are unset, `getDb()` lazily stays uninitialized and protected `/api/projects*` / `/api/chat*` routes return HTTP `503` (`DATABASE_NOT_CONFIGURED`) instead of instantiating an unused pool or returning `500`. Local projects continue persisting cleanly in `localStorage`.

3. **Proprietary Vendor Project Archives Not Supported (`.gx3`, `.ap18`, `.acd`, `.smc2`)**
   - Native binary/encrypted archives for Mitsubishi GX Works3, Siemens TIA Portal, Rockwell Studio 5000, and Omron Sysmac Studio are explicitly rejected with HTTP `422` and UI notices. PLC GENIUS has **not** been tested inside official vendor software (`officialSoftwareTested: false` everywhere).

4. **Desktop Application Binary Packaging Not Configured**
   - No Electron or Tauri packaging scripts exist in `package.json`; Playwright (`Chrome` and `Edge`) and Vite builds verify the Web SPA + Express server platform.

---

## 2. Resolved Remediation Items & Remaining Strategic Items

### Recently Resolved (2026-11-26)
- **Bundle Size Split Below `500 kB`:** Converted routes, export modals, and `UniversalEditorPage` to `React.lazy()` and configured clean non-circular vendor/engine `manualChunks` in [vite.config.ts](file:///c:/Users/yy003/Downloads/plc-genius/vite.config.ts), cutting main entry JS (`index-*.js`) from `865.59 kB` down to `174.22 kB` (`gzip: 44.54 kB`).
- **Direct Binary PDF 1.4 Export (`generic_pdf_doc`):** Added zero-dependency pure-TypeScript PDF 1.4 writer ([pdf.ts](file:///c:/Users/yy003/Downloads/plc-genius/packages/plc-import-export/src/exporters/pdf.ts)) generating real `.pdf` downloads alongside HTML print previews in both export modals.
- **Mobile `390px` Bottom Dock Ergonomics:** Compacted collapsed status (`0E·1W · STOP`) and tab labels (`Val`, `Sim`, `I/O`, `Code`) on `<640px` in [BottomEngineeringDock.tsx](file:///c:/Users/yy003/Downloads/plc-genius/src/components/BottomEngineeringDock.tsx) and [EditorBottomPanel.tsx](file:///c:/Users/yy003/Downloads/plc-genius/packages/ladder-editor/src/components/EditorBottomPanel.tsx).
- **Strict TypeScript (`"strict": true`) & Modal Focus Traps:** Enabled strict checking cleanly with zero errors across the workspace and added [useModalFocusTrap.ts](file:///c:/Users/yy003/Downloads/plc-genius/src/utils/useModalFocusTrap.ts) to all modals.

### Remaining Long-Term / Operator Items
1. **Tier-3 Vendor Implementations (`manufacturers/other/index.ts`):** All 13 adapters now display live in [ManufacturersMatrix.tsx](file:///c:/Users/yy003/Downloads/plc-genius/src/components/ManufacturersMatrix.tsx), with Tier 3 entries (`Beckhoff`, `ABB`, `Delta`, `Keyence`, `Panasonic`, `WAGO`, `Phoenix Contact`, `LS Electric`) explicitly scoped as `SCAFFOLDED`/`PLANNED`.
2. **External GCP Console API Restrictions (`ethereal-sunup-64cnq`):** While zero server AI keys leak in client code, the public Firebase Web SDK configuration inside [firebase-applet-config.json](file:///c:/Users/yy003/Downloads/plc-genius/firebase-applet-config.json) should have HTTP referrer and Firebase-only API restrictions verified inside Google Cloud Console.
3. **Lockfile Peer Resolution Note (`esbuild` `^0.28.2`):** Because `package-lock.json` contains older Vite `esbuild` metadata alongside existing `bun.lock` (`bun.lock` preserved untouched), [ci.yml](file:///c:/Users/yy003/Downloads/plc-genius/.github/workflows/ci.yml) installs with `npm ci --legacy-peer-deps || npm ci`.
