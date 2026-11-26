# PLC GENIUS — Comprehensive QA Audit & 7P Evaluation Report

**Audit Date:** 2026-11-26
**Environment Tested:** Windows (Node v24 / Vite v8.3.8 / TypeScript / Playwright Chromium Chrome channel & Microsoft Edge channel against Express/Vite `server.ts` on localhost)
**Spec Reference:** [docs/designs/qa-audit-and-workspace-redesign.md](file:///c:/Users/yy003/Downloads/plc-genius/docs/designs/qa-audit-and-workspace-redesign.md)

---

## 1. Executive Summary

A full-stack QA audit, responsive layout inspection, functional workflow verification, and remediation effort was conducted across PLC GENIUS (`Workspace`, `Ladder Editor`, `Projects`, `AI Generator`, `Renderer Preview`, `Manufacturers`, and Express API endpoints).

### Baseline vs. Post-Fix Verification Results

| Check | Baseline (Pre-Edit) | Post-Final-Edit Result | Notes |
| --- | --- | --- | --- |
| TypeScript check (`npm run lint`) | Passed (`tsc --noEmit`) | Passed (`exit code 0`, `3.64s`) | Covers app, packages, API modules, and tests |
| Production build (`npm run build`) | Built `1,027.99 kB` single chunk with `__dirname` warning | Built (`2.10s`, `1798 modules`); main chunk `865.59 kB` + vendor split chunks; zero `__dirname` warnings | Resolved `esbuild` version skew in `package.json` (`^0.28.2`) and `vite.config.ts` ESM path handling |
| Unit & AI integration tests (`npm run test`) | 63/64 passed inside sandbox (16 skipped/failed in sandbox port bind); 11/11 AI tests passed outside sandbox | **83/83 passed (`fail: 0`, `skipped: 0`)** in `5684.81ms` (with `BypassSandbox: true` for local Express test #16) | Added dedicated test suites for `plc-validation`, `plc-simulator`, `plc-import-export`, `SM402`, layout reconciliation, and 8 AI prompt domains |
| Browser E2E & 7-Viewport Audit (`npm run test:e2e`) | Baseline run revealed overlapping toolbar controls on `836x476`/`390x844`, buried canvas on `<960px`, missing delete confirmation, `/favicon.ico` 404 | **PASSED** (`Chrome: true`, `Edge: true`, zero uncaught page errors, zero unexpected console errors) | Verified across `1920x1080`, `1440x900`, `1366x768`, `1024x768`, `836x476`, `768x1024`, `390x844` |

---

## 2. 7P Quality Dimensions Audit

### P1 — Product
- **Strengths Verified:** PLC GENIUS provides dual interactive ladder workspaces (`Workspace` and Universal `Ladder Editor`), deterministic IEC 61131-3 + Mitsubishi FX5U validation, step-by-step virtual scan-cycle simulation, multi-manufacturer device/conversion previewing, and educational sample circuits.
- **Defects Resolved:**
  - Unified multi-format exports (`PLCopen XML`, `CSV I/O List`, `CSV Symbol Table`, `HTML Dossier`, `Print/PDF` via hidden `<iframe srcdoc>`, `FX5U IL`, `Universal JSON`, honest `.compat.json`) and cross-manufacturer conversion preview inside both `src/components/ExportSafetyModal.tsx` and `packages/ladder-editor/src/components/Fx5uExportModal.tsx`.
  - Fixed Mitsubishi FX5U `SM402` initial-scan relay semantics in `src/simulator/scan-engine.ts` so `SM402` is `TRUE` strictly on Scan #1 and `FALSE` on Scan #2+ (never continuously ON).
  - Enforced fail-closed validation on read-only `X` and `SM*` coil/math writes (`PLC-RO-WRITE`), word registers used as bit contacts (`PLC-TYPE-MISMATCH`), non-latched `OUT` coils gated by `SM402` (`PLC-SM402-NONLATCH`), and `DIV` by zero (`PLC-DIV-ZERO` / `PLC-DIV-ZERO-GUARD`).
  - Integrated Phase 7 `PLCSimulatorEngine` + `SIMULATION_SCENARIOS` directly inside `packages/ladder-editor/src/components/LadderEditorWorkspace.tsx` and `EditorBottomPanel.tsx`.
- **Honest Engineering Boundaries:**
  - `.gx3`, `.ap18`, `.acd`, and `.smc2` proprietary archives are explicitly flagged as unsupported (`422` on API upload; blocked cleanly in UI modals).
  - No generated export claims official vendor verification (`officialSoftwareTested: false`).
  - Simulation explicitly warns that software logic does not replace hardwired safety relays or certified safety PLCs.

### P2 — People (Beginner, Student, Instructor, Experienced Engineer, Migrating User)
- Beginners & students can use pre-built scenarios (`Motor Start/Stop`, `Water Tank`, `Traffic Light`, `Auto Parking`, `PLC Calculator`, `Paint Spraying`) with live single-scan execution and `SM402` scan visibility.
- Experienced engineers retain full panel collapse/resize, keyboard shortcuts (`Ctrl+Shift+E/P/B/F`, `Ctrl+S`, `Ctrl+Z/Y`, `Esc`), Instruction List (`IL`) toggle, and cross-reference/conversion loss analysis.

### P3 — Process
- Resolved broken workspace flows:
  - Added project search, manufacturer filter, KPI stats, inline project rename, duplicate, and explicit `role="alertdialog"` delete confirmation in `src/components/ProjectsDashboard.tsx` and `packages/ladder-editor/src/components/ProjectModals.tsx`.
  - Enabled deleting down to 0 projects with an actionable empty state and one-click sample project restoration.
  - Added dirty-state indicators (`Save*`), `beforeunload` unsaved changes warning, and persistent CSS mounting of `UniversalEditorPage` in `src/App.tsx` so switching top navigation tabs no longer discards in-progress Ladder Editor changes.

### P4 — Performance
- Resolved single-chunk rollup bottleneck partially via vendor manual chunks (`react-vendor`, `firebase-vendor`, `lucide-vendor`), added bounded project snapshot history (`MAX_PROJECT_SNAPSHOTS = 20` in `src/core/ladder-ops.ts`), and confirmed sub-6s test execution across 83 automated unit tests. See [docs/PERFORMANCE_REPORT.md](file:///c:/Users/yy003/Downloads/plc-genius/docs/PERFORMANCE_REPORT.md).

### P5 — Presentation
- Fixed overlapping toolbar controls at `836x476` and `390x844`, wrapping flex toolbars in `EditorToolbar.tsx`, `WorkspaceToolbar.tsx`, `AIGeneratorPage.tsx`, and `LadderPreviewPage.tsx`.
- Fixed simultaneous left + right overlay drawers burying the ladder canvas at `<960px` by introducing responsive viewport reconciliation and mutually exclusive drawer toggling in both `src/store/workspaceLayout.ts` and `packages/ladder-editor/src/editorLayout.ts`.
- Added desktop drag `ResizeHandle` splitters, Focus Mode, 5 layout presets (`Standard`, `Programming`, `Focus`, `Simulation`, `Validation`), `Fit Height`, `Center Diagram`, and `Fullscreen Canvas` across both editors.

### P6 — Protection
- Confirmed server-side AI keys remain hidden from frontend bundles; rejected placeholder keys (`MY_GEMINI_API_KEY`, etc.) via `services/api/app/ai/providers/key-utils.ts`; enforced `401` on unauthenticated `/api/projects`; verified security upload filtering (XXE `<!DOCTYPE`, `<script>`, `MZ` PE binaries, path traversal). See [docs/SECURITY_AUDIT.md](file:///c:/Users/yy003/Downloads/plc-genius/docs/SECURITY_AUDIT.md).

### P7 — Portability
- Verified clean zero-overflow responsive layout across all 7 target viewports (`1920x1080`, `1440x900`, `1366x768`, `1024x768`, `836x476`, `768x1024`, `390x844`) in Chrome and smoke-verified `1366x768` in Microsoft Edge. Confirmed no desktop Electron/Tauri configuration exists in the repository; deployment target is web client + Express backend.

---

## 3. Defects Found & Resolved Summary

1. **Build/Install Dependency Skew (`package.json`, `vite.config.ts`)**: Aligned `esbuild` (`^0.28.2`) and replaced CommonJS `__dirname` with URL-based `viteRootDir`.
2. **Console 404 on `/favicon.ico` (`index.html`, `server.ts`)**: Added inline SVG favicon and server `204` route.
3. **AI Placeholder Key Bypass & Missing Schema Opcodes (`services/api/app/ai/providers/key-utils.ts`, `server.ts`)**: Rejected placeholder env keys across Gemini/OpenAI/Groq adapters and added `MUL`/`DIV` to AI schema.
4. **FX5U `SM402` & Extended Addressing Gaps (`src/simulator/scan-engine.ts`, `src/manufacturers/registry.ts`, `src/validation/validator.ts`)**: Fixed Scan #1-only `SM402`, added `MUL`/`DIV` simulation & validation, delegated address validation to `parseFX5UDeviceAddress()`.
5. **PLCopen XML Multi-Rung Export/Import Fidelity (`src/export/exporters.ts`, `packages/plc-import-export/src/parsers/plcopenXml.ts`)**: Added `<plcgeniusRung>` wrappers and multi-rung parser reconstruction.
6. **Narrow Viewport Toolbar & Drawer Collision (`EditorToolbar.tsx`, `WorkspaceToolbar.tsx`, `workspaceLayout.ts`, `editorLayout.ts`, `App.tsx`, `LadderEditorWorkspace.tsx`)**: Fixed wrapping, cold-start drawer collapse `<960px`, mutual exclusivity, and fullscreen `Escape` dependency tracking.
7. **Unconfirmed Project Deletion & Missing Dashboard Search/Rename (`ProjectsDashboard.tsx`, `ProjectModals.tsx`)**: Added confirmation `alertdialog`, search, filter, stats strip, and inline rename.
