# Design Specification: PLC GENIUS Full-App QA Remediation & Workspace IDE Redesign

- **Feature / Initiative**: `qa-audit-and-workspace-redesign`
- **Status**: `Approved — Triaged & Ready for Implementation`
- **Created**: `2026-11-26`
- **Goldfish Review**: Completed (`c73ce50f-9f6f-4883-b17d-1581244f6b83` — 6 Blockers, 6 Warnings, 4 Nits resolved below)
- **Target Branch / Workspace**: `c:\Users\yy003\Downloads\plc-genius`

---

## 1. Context & Evidence from Baseline QA

Runtime testing against `server.ts` (`http://127.0.0.1:3199`), Vite production build (`npm run build`), TypeScript check (`npm run lint`), automated suite (`npm run test`), and Playwright Chromium inspection across 7 viewports (`1920x1080`, `1440x900`, `1366x768`, `1024x768`, `836x476`, `768x1024`, `390x844`) established the following verified baseline facts and defects:

### 1.1 Verified Baseline Defects (Reproduced)

| Severity | Area | Observed Defect | Evidence / Root Cause |
| :--- | :--- | :--- | :--- |
| **P0** | Dependency Resolution | Clean `npm install` fails with `ERESOLVE` without `--legacy-peer-deps`. | `package.json` pins `esbuild: "^0.25.0"` while `vite@8.3.8` declares `peerOptional esbuild: "^0.27.0 || ^0.28.0"`. |
| **P0** | Responsive Canvas & Overlays (`Workspace`) | At `836x476` and `390x844`, Left Explorer and Right Properties Inspector both remain open simultaneously as overlays, stacking on top of each other and completely burying the ladder canvas (`before_workspace_390x844.png`, `before_workspace_836x476.png`). | Opening `<960px` after visiting desktop retains persisted `leftOpen/rightOpen/bottomOpen: true`; `toggleLeftPanel`/`toggleRightPanel` do not dismiss opposite horizontal overlay on `<960px`. |
| **P0** | Responsive Toolbar Clipping (`WorkspaceToolbar`, `LadderPreviewPage`, `EditorToolbar`) | `WorkspaceToolbar` clips horizontally (`clippedPx`: 3 at `1366x768`, 345 at `1024x768`, 533 at `836x476`, 601 at `768x1024`, 979 at `390x844`). `EditorToolbar` buttons physically overlap (`Save` covered by `0E/0W` and `FX5U` badges) at `836x476` and `390x844` (`before_ladder-editor_836x476.png`, `before_ladder-editor_390x844.png`). `LadderPreviewPage` toolbar clips up to `629px`. | Missing `shrink-0` / responsive two-row or wrapped compact toolbar behavior below desktop widths (`<1280px`). |
| **P0** | `Ladder Editor` IDE Panel Architecture | `LadderEditorWorkspace` uses fixed non-resizable sidebars (`ProjectExplorerSidebar`, `PropertiesInspector`, `EditorBottomPanel`), zero resize handles (`role="separator": 0`), no Focus Mode, no Layout Presets, no persisted panel layout, and no narrow drawer overlay — squeezing central ladder canvas to `0px` at `390x844` and `~160px` at `836x476`. | `packages/ladder-editor` was never upgraded to the dockable/collapsible/resizable workspace architecture used in `Workspace`. |
| **P0** | `AIGeneratorPage` Mobile Layout | At `390x844`, the 3-column layout and sub-header clip horizontally off the right edge (`before_ai-generator_390x844.png`). | Fixed side-by-side layout lacks `<lg` vertical stacking (`flex-col lg:...`). |
| **P1** | Mitsubishi FX5U `SM402` & Simulator Parity (`Workspace`) | `src/simulator/scan-engine.ts` only sets `SM400 = true`; `SM402` (1-scan initial pulse), `SM401`, `SM403`, `SM412` are missing, and Watch Table does not allow interactive register (`D*`/`T*`/`C*`) editing in UI. | `scan-engine.ts` omits `SM402 = (scanCount === 1)` and clock/diagnostic special relays despite `SM402` prompt requirement. |
| **P1** | `Workspace` FX5U Validator Gaps | `src/validation/validator.ts` caps `X`/`Y` at `0o377` instead of `0o1777`, lacks `SM402` non-latched coil check and read-only write check (`SM400..SM412`), and lacks word-as-bit / constant `DIV` by zero checks. | Divergence between `src/validation/validator.ts` and `manufacturers/mitsubishi/fx5u/validation/validator.ts`. |
| **P1** | Unwired Phase 7 Simulator in `Ladder Editor` | `LadderEditorWorkspace` / `EditorBottomPanel` displays design-time static watch rows and lacks live simulation controls (`Run`, `Pause`, `Stop`, `Single Scan`, `Reset`, `Scenario Loader`, input toggling, `D` register editing, scan-stage trace, `SM402`, energized power-flow overlay on SVG canvas). | `packages/plc-simulator` (`PLCSimulatorEngine`) and `/api/v1/simulation/*` exist and pass backend logic, but are not mounted into `LadderEditorWorkspace`. |
| **P1** | Unwired Phase 8 Conversion Preview & Phase 9 Multi-Format Export/Import | UI has no Cross-Manufacturer Conversion Preview panel (`Mitsubishi <-> Siemens <-> Rockwell <-> Omron <-> Schneider`), no CSV I/O / HTML / Print-PDF documentation export in UI modals, and no L5X / FX5U IL / multi-rung PLCopen XML import flow in `Open` modals; `src/export/exporters.ts` `importProjectFromText` collapses imported XML to 1 rung (`import_placeholder`). | Phase 8 (`/api/v1/manufacturers/conversion/preview`) and Phase 9 (`packages/plc-import-export`) were not wired to React UI modals, and `src/export/exporters.ts` XML parser was skeletal. |
| **P1** | `ProjectsDashboard` Missing Controls & Destructive 1-Click Delete | Missing dashboard stats summary, search bar, manufacturer filter, inline project rename, meaningful empty projects state, unsaved-change recovery prompt (`beforeunload` + draft indicator), and confirmation modal on Delete (`immediateDeleteWithoutConfirm: true` verified via Playwright). | Incomplete CRUD controls in `src/components/ProjectsDashboard.tsx` and `usePlcStore.ts`. |
| **P1** | Canvas Viewport Controls Incomplete | `Workspace` (`LadderCanvas.tsx`) and `Ladder Editor` (`EditorCanvas.tsx`) have Zoom + Fit-to-Width/Screen only; missing explicit **Fit Height**, **Center Diagram**, and **Fullscreen Canvas** toggle buttons. | Missing action signals and toolbar controls. |
| **P2** | Console `404` & Legacy AI Placeholder Key Check & Build Hygiene | Initial load emits `404 (Not Found)` (`/favicon.ico`). `vite.config.ts` uses `__dirname` emitting Vite 8 native config warning and a single `1,027.99 kB` JS bundle. Legacy `/api/ai/ladder` & `/api/ai/chat` in `server.ts` do not reject placeholder `MY_GEMINI_API_KEY`. No unit test scripts exist for `packages/plc-validation`, `packages/plc-simulator`, `packages/plc-import-export`, or Playwright E2E regression. | Missing favicon link/handler, missing `manualChunks`, unshared placeholder guard. |

---

## 2. Critical User Journeys & Engineering Requirements

All 6 target user personas (Beginner student, EE student, Training instructor, Automation engineer, Experienced PLC programmer, Migrating engineer) must complete end-to-end tasks without horizontal clipping, overlapping panels, lost unsaved edits, or misleading safety/GX Works3 compatibility claims.

### Non-Negotiable Engineering Honesty & Safety Invariants
1. **Safety Disclaimer**: Both simulators (`Workspace` and `Ladder Editor`) and documentation exports must prominently state that software simulation does **not** prove physical machine safety and cannot replace hardwired safety relays or safety PLCs.
2. **GX Works3 Honesty**: Export/compatibility UI and reports must never claim native `.gx3` compilation or verification inside official GX Works3 software; `.gx3`, `.ap18`, `.acd`, `.smc2` uploads must be detected and rejected honestly with supported alternatives (`.plc.json`, `.xml`, `.il.txt`, `.csv`, `.l5x`).
3. **SM402 Accuracy**: Both simulators (`src/simulator/scan-engine.ts` and `packages/plc-simulator/src/memory.ts`) MUST treat `SM402` strictly as a read-only **1-scan initial pulse** (`true` ONLY on scan 1, `false` on scans `>= 2`), `SM401` always `false`, `SM403` `true` for scan `>= 2`.
4. **AI Fail-Closed & Transparency**: When `GEMINI_API_KEY` is missing or placeholder (`"MY_GEMINI_API_KEY"`), AI endpoints return structured HTTP `503` without exposing env secrets, and frontend surfaces a clear actionable alert never pretending generation succeeded. AI never mutates active diagrams silently without confirmation and undo history.

---

## 3. Detailed Technical Design

### 3.1 Build, Config & Server Fixes
- **`package.json`**:
  - Update `"esbuild"` devDependency from `"^0.25.0"` to `"^0.28.2"` (compatible with `vite@8.3.8`).
  - Keep `"playwright"` in `devDependencies`.
  - Update `"test"` script to include new unit test files (`packages/plc-validation/src/plc-validation.test.ts`, `packages/plc-simulator/src/plc-simulator.test.ts`, `packages/plc-import-export/src/plc-import-export.test.ts`) and add `"test:e2e": "tsx tests/e2e/plc-genius-e2e.ts"`.
- **`vite.config.ts`**:
  - Replace `__dirname` with browser/ESM-safe `decodeURIComponent(new URL('.', import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1')` (zero `@types/node` dependency required in `tsconfig.json`, eliminates Vite 8 native config warning).
  - Configure `build.rolldownOptions.output.manualChunks` strictly for leaf vendor libraries (`react-vendor`, `firebase-vendor`, `lucide-vendor`) without splitting interdependent workspace packages into cyclic chunks.
- **`index.html` & `server.ts`**:
  - Add inline SVG `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,...">` in `index.html` AND handle `GET /favicon.ico` in `server.ts` with `204` so zero `404` errors occur in Chrome DevTools console on page load.
  - Extract server-only helper `isValidConfiguredApiKey(raw?: string): boolean` in `services/api/app/ai/providers/key-utils.ts` (rejecting undefined, empty/whitespace, and `"MY_*"` / `"YOUR_*"` placeholders) and apply it consistently across `services/api/app/ai/providers/{gemini,openai,groq}.ts` and `server.ts` (`/api/ai/ladder`, `/api/ai/chat`, `/api/audio/transcribe`, `/api/health`). Never import this or any server/Node module into client React code.
  - Add `dbConfigured: Boolean(process.env.SQL_HOST && process.env.SQL_USER && process.env.SQL_DB_NAME)` to `/api/health` response cleanly without crashing when PostgreSQL env vars are unset.

### 3.2 Shared Workspace Panel Layout & Compact Breakpoint Architecture

Applies consistently to BOTH `Workspace` (`src/store/workspaceLayout.ts` + `src/App.tsx`) and `Ladder Editor` (`packages/ladder-editor/src/editorLayout.ts` + `store.ts` + `LadderEditorWorkspace.tsx`):

1. **Dockable / Collapsible / Resizable Panel State**:
   - Dimensions clamped strictly in `PANEL_BOUNDS` (`workspaceLayout.ts` & `editorLayout.ts`): Left `[180..420]` (default `248`), Right `[220..460]` (default `276` in Workspace / `280` in Editor), Bottom `[120..420]` (default `216` in Workspace / `208` in Editor). `minCanvasWidth: 360` guarantees minimum central canvas width when computing docked panel widths on desktop (`>=960px`).
   - 5 Presets:
     - `standard`: Left open (`explorer`), Right open, Bottom open (`validation`).
     - `programming`: Left open (`library`/`catalogue`), Right closed, Bottom closed — gives maximum width to ladder editing while keeping quick element palette handy.
     - `focus`: All 3 panels hidden (`mode: 'focus'`), preserving `previousPanels` snapshot so exiting Focus Mode (`Escape` or `Ctrl+Shift+F` or top banner CTA) restores exact prior panels and custom sizes cleanly.
     - `simulation`: Left collapsed, Right open (I/O or element forcing), Bottom open (`simulation`/`watch`).
     - `validation`: Left open (`explorer`), Right collapsed, Bottom open (`validation`).
   - `Ladder Editor` integration contract: add `editorLayout.ts` and store `layout` inside `editorReducer` (`packages/ladder-editor/src/store.ts`) with actions `SET_EDITOR_LAYOUT`, `TOGGLE_EDITOR_PANEL`, `SET_EDITOR_PANEL_SIZE`, `APPLY_EDITOR_PRESET`, `TOGGLE_EDITOR_FOCUS_MODE`, `RESET_EDITOR_LAYOUT`, persisted under `'plc_genius_universal_editor_layout_v1'`.
   - **Tab-Switch State Preservation (`src/App.tsx`)**: Keep `<UniversalEditorPage />` mounted cleanly in `src/App.tsx` using visibility toggling (`className={activeTab === 'editor' ? 'flex flex-1 min-h-0 overflow-hidden' : 'hidden'}`) so switching nav tabs never loses `state.dirty` edits, Undo/Redo history, or simulator state.

2. **Compact & Mobile Overlay Guard (`< 960px`) & Cold-Start Hydration**:
   - Fix `sanitizeWorkspaceLayout()` & `loadWorkspaceLayout()` in BOTH `workspaceLayout.ts` and `editorLayout.ts` for cold-start `< 960px`: whenever `viewportWidth < 960` at load time OR when resizing across `960px` downward via `reconcileLayoutForViewport(layout, prevWidth, nextWidth)`, auto-collapse horizontal/bottom overlays (`leftOpen = false`, `rightOpen = false`, `bottomOpen = false`) so the ladder canvas always takes 100% of the initial screen on tablet/mobile (`836x476`, `768x1024`, `390x844`) instead of burying the canvas under persisted desktop panels!
   - When viewport is `< 960px`: opening Left closes Right (mutually exclusive horizontal drawers); opening Right closes Left; drawer width clamps cleanly to `Math.min(panelWidth, Math.floor(viewportWidth * 0.85))`; bottom dock height caps to `Math.min(bottomHeight, Math.floor(viewportHeight * 0.42))` (`max-h-[42vh]`) so `836x476` retains vertical canvas space; backdrop scrim closes active drawer on click or `Escape`.
   - Below `< 960px`, also provide a crisp **Mobile/Compact Quick Bar** inside the editor/workspace shell (`Explorer | Canvas | Inspector | Bottom Dock`) or integrated toggle pills in the compact toolbar so switching panels on `836x476` / `390x844` takes 1 tap.

3. **Zero-Overlap Responsive Toolbars & Canvas Controls**:
   - **`WorkspaceToolbar.tsx`** & **`EditorToolbar.tsx`** & **`LadderPreviewPage.tsx`**:
     - Every control button/badge/group carries `shrink-0` so items NEVER compress or collide visually (resolving `Save` / `0E/0W` / `FX5U` collision on `EditorToolbar`).
     - Replace single non-wrapping `overflow-x-auto` bar that clips critical actions by organizing primary/secondary groups in `flex flex-wrap items-center gap-1.5` below `2xl`/`xl` so `scrollWidth <= clientWidth` across `1920`, `1440`, `1366`, `1024`, `836`, `768`, `390`.
     - Remove conflicting Tailwind fixed width/height classes (`w-68`, `w-76`, `h-52`, `w-[264px]`, `w-64`) on dynamically resized or responsive panels.
     - Both `WorkspaceToolbar` + `LadderCanvas` and `EditorToolbar` + `EditorCanvas` expose:
       - Zoom `-`, numeric `%`, Zoom `+`
       - **Fit Width** (fits longest rung width cleanly)
       - **Fit Height** (fits vertical rung stack into current canvas height)
       - **Center Diagram** (resets pan `{0,0}` & centers active network horizontally/vertically)
       - **Toggle Grid**
       - **Fullscreen Canvas** (`requestFullscreen` with CSS fixed fullscreen overlay fallback `z-50` + `Escape` exit + exit button)
   - **`LadderEditorWorkspace.tsx`**:
     - Wire vertical `ResizeHandle` (reusing accessible ARIA `role="separator"` drag/arrow/double-click component) on Left and Right panels + horizontal `ResizeHandle` on Bottom Dock.
     - Add explicit header Collapse buttons (`aria-label="Collapse Project Explorer"`, `aria-label="Collapse Properties Inspector"`, `aria-label="Collapse Bottom Dock"`) in `ProjectExplorerSidebar`, `PropertiesInspector`, `EditorBottomPanel`.
     - Add `Ctrl+Shift+E` (Explorer), `Ctrl+Shift+P` (Inspector), `Ctrl+Shift+B` (Bottom Dock), `Ctrl+Shift+F` (Focus Mode), `Escape` (exits Focus Mode or fullscreen or active branch preview) in `LadderEditorWorkspace.tsx` scoped cleanly so editable form inputs are never hijacked.

4. **`AIGeneratorPage.tsx` & `LadderPreviewPage.tsx` Mobile/Tablet Fixes**:
   - `AIGeneratorPage`: convert outer main workspace container from horizontal overflow-hidden flex row to `flex-col lg:flex-row overflow-y-auto lg:overflow-hidden`; wrap top mode/step header cleanly (`flex-wrap`) so `390x844` and `836x476` stack cleanly with full vertical scrollability and zero horizontal cutoff.
   - `LadderPreviewPage`: add responsive toolbar wrapping (`flex-wrap`), collapse/drawer toggles for Document Explorer & Properties Preview on `<1024px` (`lg:`) so `836x476`, `768x1024`, and `390x844` show the full white ladder canvas with zero toolbar clipping.

### 3.3 Mitsubishi FX5U Validation & Simulator Completion

1. **`Workspace` Simulator (`src/simulator/scan-engine.ts`)**:
   - Implement FX5U Special Relays cleanly in BOTH `createInitialSimulationState()` and `executeScanCycle()` (mutually consistent with `packages/plc-simulator/src/memory.ts`):
     - Before rung execution on scan `nextScanCount = state.scanCount + 1`:
       - If `project.manufacturer === 'mitsubishi'`:
         - `SM400 = true` (Always ON)
         - `SM401 = false` (Always OFF)
         - `SM402 = nextScanCount === 1` (Initial Scan Only — ON scan 1, OFF scan >= 2)
         - `SM403 = nextScanCount > 1` (Initial-OFF — OFF scan 1, ON scan >= 2)
         - `SM412 = Math.floor(elapsedMs / 500) % 2 === 1` (1-second clock)
   - **`BottomEngineeringDock.tsx` (`Workspace` Simulation & Watch Table)**:
     - Add explicit Register (`D*`) & Timer/Counter current override controls using existing `setSimRegister` store action, show Scan Cycle Stage indicator (`1. Input Latch -> 2. Scan Logic & SM -> 3. Timers/Counters -> 4. Output Commit`), display `SM400 / SM402` badge clearly when target is Mitsubishi FX5U, and keep safety notice visible.
2. **`Workspace` Validator (`src/validation/validator.ts`)**:
   - Support FX5U full address catalogue rules matching `manufacturers/mitsubishi/fx5u`:
     - `X` & `Y`: octal `0o0..0o1777` (reject `8`/`9` digits and out-of-range).
     - Bit families: `M` (0..7679), `L` (0..7679), `F` (0..2047), `B` (`H0..H7FF`), `SB` (`H0..H1FF`), `SM` (0..9999).
     - Word families: `D` (0..7999), `W` (`H0..H1FF`), `SW` (`H0..H1FF`), `SD` (0..9999), `R` (0..32767), `Z` (0..19).
     - Timer/Counter: `T` (`0..511`), `ST` (`0..15`), `C` (`0..255`).
     - Reject writing coils/instructions to read-only devices (`X*`, `SM400..SM403`, `SM412`) with `error` (`PLC-RO-WRITE`).
     - Warn (`PLC-SM402-NONLATCH`) if `SM402` appears as condition in a rung whose only outputs are non-latched `OUT` coils (suggesting `SET`/`MOV`).
     - Reject word register (`D`, `W`, `R`, `Z`, `SD`, `SW`) used directly as a bit contact (`PLC-TYPE-MISMATCH`).
     - Flag `DIV` by constant `K0` as `error` (`PLC-DIV-ZERO`) and unguarded register divisor as `warning`.
3. **`Ladder Editor` Live Simulation Integration (`packages/ladder-editor`)**:
   - Integrate `PLCSimulatorEngine` from `packages/plc-simulator` inside `LadderEditorWorkspace`:
     - Add Simulation state & controls to `EditorToolbar` & `EditorBottomPanel` (Simulate tab & upgraded live Device Watch tab):
       - Start / Pause / Stop / Single Scan / Reset / Speed (`0.5x`, `1x`, `2x`).
       - Scenario quick-loader dropdown (`Motor Start/Stop`, `Water Tank`, `Traffic Light`, `Auto Parking`, `PLC Calculator` from `packages/plc-simulator/src/scenarios.ts`) + **"Simulate Active Project"** toggle.
       - Toggle physical input bits (`X*` / `SYM_*`), edit `D*` integer registers (`setRegisterValue`), view `T*` timers (`accMs / presetMs`, `DN`), `C*` counters (`CV / PV`, `DN`), `SM400..SM403` / `SM402` initial-scan indicator, scan cycle count, and scan trace event log.
       - Feed live `ExternalPowerFlowState` into `<EditorCanvas>` / `<LadderRenderer>` so energized rails, contacts, branches, and coils highlight in real time during active simulation!

### 3.4 Projects Dashboard CRUD, Safety & Recovery (`src/components/ProjectsDashboard.tsx`, `src/store/usePlcStore.ts`, `packages/ladder-editor`)

1. **Dashboard Summary Stats, Filter/Search & Safe Empty State (`ProjectsDashboard.tsx`)**:
   - Stats cards at top: **Total Projects**, **Total Ladder Rungs**, **Mitsubishi FX5U Targets**, **Active Project / Revision**.
   - Search input (`aria-label="Search projects"`) matching project name, description, CPU model + Manufacturer filter pills (`All`, `Mitsubishi`, `Siemens`, `Rockwell`, `Omron`, `Schneider`).
   - Empty filtered state ("No projects match ...") with Clear Filters button; empty workspace state when user deletes all projects (`projects: []`, `activeProjectId: null`, making `getActiveProject()` nullable with explicit UI empty-state guards across `App.tsx`, `WorkspaceToolbar.tsx`, `LeftExplorerPanel.tsx`, `RightInspectorPanel.tsx`, `BottomEngineeringDock.tsx`, `LadderCanvas.tsx`, `ExportSafetyModal.tsx`, and `ProjectsDashboard.tsx` offering "Create Blank Project" & "Load Paint Spraying FX5U Demo").
2. **Rename, Delete Confirmation, Quota Cap & Unsaved Changes Recovery**:
   - Add **Rename** button (`aria-label="Rename <name>"`) per project card opening an inline input with Save/Cancel.
   - Replace immediate 1-click delete with a clean **Confirmation Modal** (`role="alertdialog"`, explicitly naming the deleted project and rung count, with Confirm Delete & Cancel / `Escape`). Also update `OpenProjectModal` in `packages/ladder-editor` with a delete confirmation step so destructive deletes never bypass confirmation anywhere.
   - Cap `project.history` in `saveProjectVersionSnapshot()` (`src/core/ladder-ops.ts`) to max `20` revisions and capture `localStorage` `QuotaExceededError` into a visible `storageWarning` banner in `usePlcStore`.
   - Unsaved changes tracking:
     - Track `hasUnsavedChanges` in BOTH `usePlcStore` (set from structural fingerprint diff against `lastSavedFingerprint` so `undo()`/`redo()` stay accurate, cleared via `saveActiveProject()` -> `saveVersionSnapshot()` / export) and `editorReducer` (`state.dirty` in `packages/ladder-editor/src/store.ts`). Wire `window.beforeunload` in `src/App.tsx` whenever either `hasUnsavedChanges` or `dirty` is true.

### 3.5 Import / Export & Cross-Manufacturer Conversion Wiring

1. **Universal AST Adapter (`src/core/universal-bridge.ts`) & PLCopen XML Multi-Rung Fidelity (`src/export/exporters.ts`)**:
   - Add `workspaceProjectToUniversalProject()` and `universalProjectToWorkspaceProject()` mapping `src/core/types.ts` <-> `packages/shared-types/src/index.ts` cleanly.
   - Standardize `exportPLCopenXML` in `src/export/exporters.ts` to emit `<plcgeniusRung number="..." label="..." comment="...">` (including all `instruction` nodes) and update BOTH `importProjectFromText` and `parsePLCopenXml` (`packages/plc-import-export/src/parsers/plcopenXml.ts`) to support `<plcgeniusRung>`, `<rung>`, and `<!-- Rung N: ... -->` / trailing-coil fallback across multi-rung PLCopen XML files. Keep explicit warnings if vendor metadata is partial.
2. **Multi-Format Export & Conversion Preview UI (`Workspace` `ExportSafetyModal.tsx` & `Ladder Editor` `Fx5uExportModal.tsx`)**:
   - Add download/preview actions powered by `packages/plc-import-export` & `manufacturers/core` (using `universal-bridge.ts` in `Workspace`):
     - `.plc.json` / `.plcgenius.json`, `.xml` (PLCopen XML TC6 0201), `.il.txt` (Mitsubishi FX5U IL), `.st` (Structured Text), `.csv` (**CSV I/O & Symbol List** via `exportProjectToCsvIOList` / `exportProjectToCsvSymbolTable`), `.html` (**HTML Engineering Documentation Package** via `exportProjectToHtmlDocumentation`), **Print / Save PDF** via hidden printable `<iframe srcDoc={html}>` (`contentWindow?.print()`) with `.html` download fallback, plus `.report.txt` & `.compat.json` explicitly stating `officialSoftwareTested: false` and `nativeGx3Supported: false`.
   - Add **Cross-Manufacturer Conversion Preview** tab inside both export/conversion modals (plus quick link from `ManufacturersMatrix.tsx`) calling `buildProjectConversionPreview()` (`manufacturers/core/conversion.ts`), `manufacturerRegistry.get()` (`manufacturers/core/registry.ts`), and `generateConversionLossReport()` (`packages/plc-import-export/src/index.ts`).
3. **Unified Safe Import (`ProjectsDashboard.tsx` & `OpenProjectModal.tsx`)**:
   - Always execute `validateUploadedFileSecurity({ fileName, content })` (`packages/plc-import-export/src/security/index.ts`) **before** any JSON/XML/text parsing (supporting explicit filename on paste as well as upload).
   - Detect formats with `detectProjectFormat` (`packages/plc-import-export/src/detectors/index.ts`), import `.json`, `.xml`, `.il`/`.txt`, `.l5x` cleanly via `importProjectPackage` / `universalProjectToWorkspaceProject`, and show explicit structured error banners for `.gx3`, `.ap18`, `.acd`, `.smc2`, `.exe`, XXE/script payloads, and malformed JSON without mutating active projects.

### 3.6 Accessibility & Testing Plan

- **Accessibility**: Add `aria-label` on every icon button (`Zoom In`, `Zoom Out`, `Fit Width`, `Fit Height`, `Center Diagram`, `Fullscreen Canvas`, `Toggle Grid`, collapse icons, edit/delete/rename icons), `focus-visible` ring styles, `aria-modal="true"` + `Escape` handling on all dialogs/drawers, `<label>` / `aria-label` on search/form inputs, and text status pills (`ERR`/`WARN`/`PASS`/`RUN`/`STOP`) so status never relies on color alone.
- **Automated Unit/Integration Tests**:
  - `packages/plc-validation/src/plc-validation.test.ts`: Test series/branch connectivity diagnostics, contradictory NO/NC, `SM400`/`SM401`/`SM402`, `DIV` by zero / unguarded divisor, reachable/unreachable rungs after `END`.
  - `packages/plc-simulator/src/plc-simulator.test.ts`: Test scan-cycle 5-stage image latching, `SM402` (`scan 1 = true`, `scan 2 = false`), `SM400/SM401/SM403/SM412`, timers (`TON`/`RTO`/`TOF`), counters (`CTU`/`CTD`), arithmetic (`ADD/SUB/MUL/DIV`), fault handling (`DIV` by 0 runtime fault), scenarios A–E.
  - `packages/plc-import-export/src/plc-import-export.test.ts`: Test format detection (`.gx3`, `.ap18`, `.acd`, `.smc2`, `.json`, `.xml`, `.l5x`), security checks (`XXE`, `<script>`, `MZ` executable, path traversal `../`), CSV/HTML/PLCopen XML exports, conversion loss report & `officialSoftwareTested: false`.
  - Extend `src/core/engine.test.ts` & `src/store/workspaceLayout.test.ts`: Test `Workspace` `SM402` scan 1 vs scan 2 behavior, FX5U extended addressing (`X400`, `L0`, `R0`, `SM402` coil error, `SM402` non-latched warning), multi-rung PLCopen XML round-trip, and `<960px` mutually-exclusive overlay drawer reconciliation.
  - Extend `services/api/app/ai/tests/ai-pipeline.test.tsx`: Test all 8 industrial generation prompts deterministically (mocked structured blueprint responses + validation + FX5U compilation + incomplete requirement safety clarifications: Motor Start/Stop, Forward/Reverse, Water Tank, Traffic Light, Auto Parking, Conveyor Belt, Paint Spraying, PLC Calculator).
- **Playwright E2E & Responsive Verification (`tests/e2e/plc-genius-e2e.mjs`)**:
  - Starts real `server.ts`, tests API health & fail-closed AI/auth/import-export endpoints, runs all 4 User Journeys in browser (`Workspace` + `Ladder Editor` + `Projects` + `AI Generator` + `Manufacturers` + `Preview`), tests panel resize/collapse/Focus Mode/`Ctrl+Shift+E/P/B/F`/`Escape`/presets/persistence across reloads, verifies `SM402` 1-scan pulse, verifies Delete Confirmation & Rename & Search, tests CSV/XML/JSON/IL export & invalid `.gx3`/JSON import rejection, asserts **zero horizontal viewport overflow and zero clipped/overlapping toolbar controls** across all 7 viewports (`1920x1080`, `1440x900`, `1366x768`, `1024x768`, `836x476`, `768x1024`, `390x844`), and captures `after_*` screenshots for visual inspection.

---

## 4. Target Files & Impact Matrix

- **`package.json`, `vite.config.ts`, `index.html`, `server.ts`**
- **`src/core/types.ts`, `src/core/universal-bridge.ts` (new), `src/core/ladder-ops.ts`, `src/core/engine.test.ts`**
- **`src/store/workspaceLayout.ts`, `src/store/workspaceLayout.test.ts`, `src/store/usePlcStore.ts`, `src/App.tsx`**
- **`src/components/WorkspaceToolbar.tsx`, `src/components/RightInspectorPanel.tsx`, `src/components/BottomEngineeringDock.tsx`, `src/components/ProjectsDashboard.tsx`, `src/components/ExportSafetyModal.tsx`, `src/components/AIGeneratorPage.tsx`, `src/components/LadderPreviewPage.tsx`**
- **`src/renderer/LadderCanvas.tsx`, `src/simulator/scan-engine.ts`, `src/validation/validator.ts`, `src/export/exporters.ts`**
- **`services/api/app/ai/providers/key-utils.ts` (new), `services/api/app/ai/providers/{gemini,openai,groq}.ts`, `services/api/app/ai/tests/ai-pipeline.test.tsx`**
- **`packages/ladder-editor/src/editorLayout.ts` (new), `packages/ladder-editor/src/types.ts`, `packages/ladder-editor/src/store.ts`, `packages/ladder-editor/src/shortcuts.ts`**
- **`packages/ladder-editor/src/components/LadderEditorWorkspace.tsx`, `EditorToolbar.tsx`, `ProjectExplorerSidebar.tsx`, `PropertiesInspector.tsx`, `EditorBottomPanel.tsx`, `EditorCanvas.tsx`, `Fx5uExportModal.tsx`, `ProjectModals.tsx`**
- **`packages/plc-import-export/src/parsers/plcopenXml.ts`**
- **`packages/plc-validation/src/plc-validation.test.ts`, `packages/plc-simulator/src/plc-simulator.test.ts`, `packages/plc-import-export/src/plc-import-export.test.ts`, `tests/e2e/plc-genius-e2e.ts`**

---

## 5. Goldfish Review Triage Log (All Findings Resolved)

| Finding | Classification | Resolution Applied in Spec & Implementation |
| :--- | :--- | :--- |
| **B1** | Blocker — Dual `PLCProject` models & wrong export names (`exportGenericCsvIo`, `previewCrossManufacturerConversion`) | Added `src/core/universal-bridge.ts` bidirectional AST converter and updated spec to real exports: `exportProjectToCsvIOList`, `exportProjectToCsvSymbolTable`, `exportProjectToHtmlDocumentation`, `buildProjectConversionPreview`, `generateConversionLossReport`. |
| **B2** | Blocker — FX5U range divergence (`F`, `B`, `W`, `SB`, `SW`, `SD/ST`) & missing `DIV`/`MUL` in `InstructionOp` | Delegated FX5U device parsing in `src/validation/validator.ts` to `parseFX5UDeviceAddress`, removed fabricated `SD/ST`, and extended `InstructionOp` + `scan-engine.ts` + `exporters.ts` with `MUL`/`DIV`. |
| **B3** | Blocker — Non-existent `useLadderEditorStore`/`isDirty`, unmounted `UniversalEditorPage` losing edits across nav tabs | Integrated `editorLayout.ts` into `editorReducer` (`state.dirty`, `state.layout`) and switched `src/App.tsx` to keep `UniversalEditorPage` mounted (hidden class when inactive) so edits/undo/sim survive tab changes. |
| **B4** | Blocker — `PLCSimulatorEngine` constructor immutability & scenario powerFlow ID mismatch | Specified re-instantiation on project change/reset and explicit "Load & Simulate Scenario" action so canvas elements & `ExternalPowerFlowState` share exact IDs plus validation-blocked alert surfacing. |
| **B5** | Blocker — PLCopen XML tag mismatch (`<rung>` vs `<plcgeniusRung>` vs flat `<!-- Rung -->`) | Standardized `<plcgeniusRung>` output in `exportPLCopenXML` (including instruction nodes) and added multi-rung support for `<plcgeniusRung>`, `<rung>`, and `<!-- Rung N: ... -->` fallback in both XML parsers. |
| **B6** | Blocker — `usePlcStore` empty-project crash, wrong snapshot name (`createVersionSnapshot`), silent `localStorage` quota swallow | Allowed nullable `getActiveProject()` with explicit UI empty-state guards across all workspace consumers, aligned on `saveVersionSnapshot` + `saveActiveProject` dirty tracking across undo/redo, capped snapshots at 20, surfaced `storageWarning`. |
| **W1** | Warning — Missing `elapsedMs` on `SimulationState` (`SM412`) & `SM*` parity | Added `elapsedMs` to `SimulationState` and `executeScanCycle()`. |
| **W2** | Warning — `PANEL_BOUNDS` assertion conflict & cold-start `<960px` hydration | Kept existing desktop `PANEL_BOUNDS` defaults (`360` minCanvasWidth, `276` right, `216` bottom in Workspace) and fixed `<960px` cold-start hydration inside `sanitizeWorkspaceLayout()` & `loadWorkspaceLayout()`. |
| **W3** | Warning — Shared placeholder API key helper risk leaking into browser bundle | Isolated `isValidConfiguredApiKey` strictly inside server-only `services/api/app/ai/providers/key-utils.ts`. |
| **W4** | Warning — `vite.config.ts` `@types/node` (`__dirname`) & circular `manualChunks` risk | Used ESM `new URL('.', import.meta.url)` path resolution and split only leaf vendor chunks (`react`, `firebase`, `lucide-react`). |
| **W5** | Warning — Tailwind fixed classes (`w-68`/`w-76`/`h-52`/`w-[264px]`/`w-64`), `836x476` height squeeze, Print popup block, upload security order | Removed conflicting fixed width/height utility classes, capped bottom dock to `42vh`, used hidden printable `<iframe>`, ran `validateUploadedFileSecurity` before JSON/XML parsing. |
| **W6** | Warning — E2E runner `node` vs `.ts` imports & process/screenshot hygiene | Standardized on `tsx tests/e2e/plc-genius-e2e.ts` with ephemeral port, `GEMINI_API_KEY=""`, guaranteed cleanup, and `.aistudio/artifacts/verification/` screenshot output. |
| **N1–N4** | Nits — `EditorToolbar` `shrink-0`, `setSimRegister` prop wiring, 20-snapshot cap, uniform placeholder detection | Incorporated directly into §3.1, §3.2, §3.3, and §3.4. |
