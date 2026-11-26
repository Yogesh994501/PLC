# PLC GENIUS — User Acceptance Testing (UAT) Report

**Test Execution Date:** 2026-11-26
**Automated Browser Harness:** [tests/e2e/plc-genius-e2e.ts](file:///c:/Users/yy003/Downloads/plc-genius/tests/e2e/plc-genius-e2e.ts)
**Browsers Verified:** Google Chrome (via Playwright `channel: 'chrome'`) & Microsoft Edge (`channel: 'msedge'`)

---

## 1. End-to-End Persona Journeys Executed

### Journey 1 — Beginner PLC Student (Workspace + FX5U Simulation + Focus Controls)
- **Steps Executed in Browser (`1440x900`):**
  1. Opened PLC GENIUS landing workspace; verified SVG ladder canvas renders with visible power rails and starter rung (`>= 200x120` bounds).
  2. Toggled left Explorer panel off/on via toolbar (`toolbar-toggle-left`).
  3. Activated `Focus Mode` (`toolbar-focus-mode` -> `"Exit Focus"`) and exited cleanly with `Escape` and `Ctrl+Shift+F`.
  4. Switched layout preset to `Simulation` (`workspace-preset-select`), confirming bottom dock expanded (`data-state="expanded"`), then returned to `Standard`.
  5. Dragged vertical splitter handle (`resize-handle-left`) by +50px and verified left explorer panel width expanded dynamically.
  6. Opened `Simulation & Watch Table`, clicked `Reset`, then `Step (+100ms)` once and observed `SM402:1(Scan1)`; stepped a second scan and observed `SM402:0`.
  7. Executed `Fit Height` (`toolbar-fit-height`), `Center` (`toolbar-center-diagram`), and `Fullscreen` (`toolbar-fullscreen-canvas`) + `Escape` exit.
- **Outcome:** **PASS**

### Journey 2 — Project Management, Search, Persistence & Export Modal (`Projects` + `Workspace`)
- **Steps Executed in Browser (`1440x900`):**
  1. Navigated to `Projects`, filled new project name `E2E_Conveyor_FX5U`, selected Mitsubishi FX5U, and clicked `Create & Open Workspace`.
  2. Switched back to `Projects`, searched `"E2E_Conveyor_FX5U"`, duplicated to `E2E_Conveyor_FX5U_Copy`.
  3. Triggered delete on copy; verified confirmation dialog (`role="alertdialog"`) appeared; clicked `Cancel` to confirm deletion aborted cleanly; re-triggered and clicked `Confirm Delete` (`confirm-delete-project-btn`).
  4. Performed inline rename to `E2E_Conveyor_FX5U_Renamed` and saved.
  5. Reloaded browser (`page.reload({ waitUntil: 'networkidle' })`) and verified `E2E_Conveyor_FX5U_Renamed` persisted in `localStorage`.
  6. Returned to `Workspace`, opened Export & Conversion modal, switched to Conversion tab, selected target manufacturer `Siemens`, verified address mapping and honest unverified notice rendered cleanly.
- **Outcome:** **PASS**

### Journey 3 & 4 — Experienced Engineer / Instructor in Universal `Ladder Editor`
- **Steps Executed in Browser (`1440x900`):**
  1. Switched to `Ladder Editor` (`ladder-editor-workspace`); verified zero overlapping toolbar buttons and visible diagram.
  2. Selected `Focus` layout preset -> verified `Exit Focus` -> pressed `Escape` -> verified return to `Focus`.
  3. Selected `Simulation` layout preset -> opened `editor-live-simulation-panel` (`Device Watch`) -> stepped Scan 1 (`SM402: 1(Scan1)`) and Scan 2 (`SM402: 0`).
  4. Opened FX5U Export & Compatibility modal (`Import File` tab), entered `machine.gx3`, clicked `Inspect & Parse`, and confirmed `.gx3` proprietary binary archive was rejected honestly with clear user explanation.
- **Outcome:** **PASS**

### AI-Assisted Engineer Fail-Closed & Secondary Route Smoke (`AI Generator`, `Renderer Preview`, `Manufacturers`)
- **Steps Executed:**
  1. Navigated to `AI Generator`, entered `"Motor start stop pushbutton with overload"`, clicked `Analyze Requirement & Extract I/O` while `GEMINI_API_KEY` was unset.
  2. Verified server returned `503` and frontend rendered an explicit error `[role="alert"]` without generating fake ladder logic.
  3. Navigated through `Renderer Preview` and `Manufacturers` tabs; verified `Mitsubishi Electric` adapter documentation rendered with zero uncaught exceptions.
- **Automated Unit Coverage Across 8 Realistic Prompts (`MockAIProviderAdapter`):**
  Verified requirement analysis, clarifying safety question injection, I/O validation, and deterministic ladder validation across Motor Start/Stop, Forward/Reverse, Water Tank, Traffic Light, Auto Parking, Conveyor Belt, Paint Spraying, and PLC Calculator in [ai-pipeline.test.tsx](file:///c:/Users/yy003/Downloads/plc-genius/services/api/app/ai/tests/ai-pipeline.test.tsx).
- **Outcome:** **PASS**

---

## 2. Responsive & Multi-Browser Matrix

| Viewport | Chrome Workspace | Chrome Editor | Chrome Overflow / Overlap | Edge Smoke |
| --- | --- | --- | --- | --- |
| `1920x1080` Desktop | Pass | Pass | 0 overflow / 0 overlap | — |
| `1440x900` Laptop | Pass | Pass | 0 overflow / 0 overlap | — |
| `1366x768` Laptop | Pass | Pass | 0 overflow / 0 overlap | **Pass** |
| `1024x768` Tablet Landscape | Pass | Pass | 0 overflow / 0 overlap | — |
| `836x476` Split Pane (`<960px`) | Pass (Drawers start collapsed; mutual exclusivity verified) | Pass | 0 overflow / 0 overlap | — |
| `768x1024` Tablet Portrait (`<960px`) | Pass (Drawers start collapsed; mutual exclusivity verified) | Pass | 0 overflow / 0 overlap | — |
| `390x844` Mobile Portrait (`<960px`) | Pass (Drawers start collapsed; mutual exclusivity verified; Projects/AI/Preview verified) | Pass | 0 overflow / 0 overlap | — |
