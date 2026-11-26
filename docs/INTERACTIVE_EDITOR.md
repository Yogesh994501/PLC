# Interactive Ladder Diagram Editor Architecture (Phase 4)

## Overview

The `@plc-genius/ladder-editor` package (`packages/ladder-editor/`) builds a full interactive industrial PLC engineering IDE directly on top of:

- **Phase 2 Universal Data Model** (`packages/shared-types/` & `packages/ladder-core/`)
- **Phase 3 Universal SVG Renderer** (`packages/ladder-renderer/`)

Every visual action in the editor mutates the structured `PLCProject` document first, rebuilds and validates the explicit electrical connectivity graph (`RungConnectivityGraph`), runs the deterministic Phase 2 structural validator (`validateUniversalProject`), and lets the Phase 3 renderer recompute deterministic SVG layout and wiring from the updated document. No SVG-only elements are ever created.

## Workspace Layout

The editor workspace (`LadderEditorWorkspace.tsx`) is organized into five coordinated zones:

1. **Top Toolbar (`EditorToolbar.tsx`)**: New Project, Open, Save, New Rung, Insert Contact / Coil / Instruction dropdowns, Add Branch, Delete, Undo/Redo, Validate with live error/warning count, Engineering/Modern theme switcher, Grid/Label/Comment toggles, Zoom/Fit controls, and sidebar toggles.
2. **Left Sidebar (`ProjectExplorerSidebar.tsx`)**:
   - **Project**: Hierarchical Project → Programs → Networks → Rungs tree with inline network creation and rung add/delete.
   - **Catalogue**: Click-to-insert or HTML5 drag-and-drop instruction catalogue (NO, NC, Positive Edge, Negative Edge contacts; Normal, Set, Reset, Negated coils; Timer, Counter, Compare, Arithmetic, Move, Function Block instructions).
   - **Devices**: Searchable project-wide device directory with usage count and click-to-focus.
3. **Center Canvas (`EditorCanvas.tsx`)**: Wraps `LadderRenderer` with drag-and-drop drop resolution, an SVG-space **Parallel Branch Connection Preview** overlay (`overlaySvg`), multi-selection support, right-click context menus, and educational safety banners.
4. **Right Sidebar (`PropertiesInspector.tsx`)**: Dynamic property editor adapting to Contacts, Coils, Timers, Counters, Compare/Arithmetic/Move/Function Block instructions, Parallel Branches (split/merge nodes, branch contact insertion, branch merging, deletion), Rungs (label, comment, enabled toggle), and Project metadata.
5. **Bottom Dock (`EditorBottomPanel.tsx`)**:
   - **Validation**: Live Phase 2 errors, warnings, and info notices with rung number, element ID, suggested correction, and click-to-focus on canvas.
   - **Output Console**: Timestamped chronological record of real editing, validation, and persistence actions.
   - **Operation History**: Interactive undo/redo stack with snapshot restoration.
   - **Device Watch**: Design-time device directory table prepared for future simulation binding.

## Electrical Connectivity Preservation

All structural graph mutations live in `packages/ladder-editor/src/operations.ts`:

- `rebuildRungConnectivity(rung)` deterministically reconstructs `connectivity.nodes` and `connectivity.connections` from `mainPath`, `branches`, and `outputInstructions`.
- Every insertion, deletion, reorder, branch creation, endpoint update, or branch merge runs `validateRungConnectivity(rebuilt)` before committing. If a mutation would create a cycle, dangling node, empty short-circuit branch, coil targeting `INPUT`, or remove a rung's last output, the edit is cleanly rejected and the previous valid document remains untouched.
- Parallel branches always model explicit `BRANCH_SPLIT` → elements → `BRANCH_MERGE` OR relationships and never collapse OR into AND (or vice versa).

## Educational Starter Demo

`createInteractiveFX5UMotorControlDemo()` loads an interactive Mitsubishi FX5U-inspired educational motor start/stop latch program using symbolic universal device references (`SYM_START_PB`, `SYM_STOP_PB`, `SYM_ESTOP_STATUS`, `SYM_MOTOR_CMD`, `SYM_RUN_LAMP`, `SYM_ESTOP_LAMP`) accompanied by an explicit safety banner stating it is an educational example and not a certified safety circuit.
