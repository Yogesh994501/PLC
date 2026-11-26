# PLC GENIUS — Universal Ladder Diagram Renderer Architecture (Phase 3)

## 1. Design Principles

The `@plc-genius/ladder-renderer` package (`packages/ladder-renderer/`) is a framework-agnostic React + TypeScript + SVG rendering engine built directly on top of the Phase 2 Universal PLC Ladder Data Model (`packages/shared-types/` and `packages/ladder-core/`).

Core architectural invariants:
1. **Connectivity First, Geometry Second**: Visual SVG coordinates are strictly derived from the rung's explicit connectivity graph (`RungConnectivityGraph`, `mainPath`, `branches`, `outputInstructions`). Screen coordinates are never written back into the PLC document as the source of truth.
2. **Manufacturer Independence**: No Mitsubishi, Siemens, Rockwell, Omron, or Schneider addressing rules or vendor semantics are hardcoded inside `packages/ladder-renderer/`. All symbols render generic `DeviceReference` metadata.
3. **Zero Internal Simulation**: Power-flow visualization is strictly opt-in via the external `ExternalPowerFlowState` prop. The renderer never executes PLC scan logic internally.
4. **Desktop & Web Portability**: Uses only React, TypeScript, and standard SVG primitives—zero Next.js or DOM-only hard dependencies inside `LadderDiagramSvg` so the exact same renderer runs in web browsers, Electron/Tauri desktop shells, and server-side SVG export (`renderToStaticMarkup`).
5. **Fail-Safe Diagnostics**: If a rung fails deterministic connectivity validation (`validateRungConnectivity` from `ladder-core`), the renderer refuses to fabricate or silently alter electrical paths and instead displays an explicit SVG error banner listing each violated rule.

## 2. Module Structure

```text
packages/ladder-renderer/
├── package.json
└── src/
    ├── index.ts                     # Public package exports
    ├── types.ts                     # Theme, layout, selection & external power-flow types
    ├── themes.ts                    # Engineering Mode (GX Works3) & Modern Mode tokens
    ├── layout.ts                    # Deterministic topological layout & fit-to-content math
    ├── LadderDiagramSvg.tsx         # Pure memoized SVG diagram renderer + rung virtualization
    ├── LadderRenderer.tsx           # Interactive zoom/pan/fit viewport wrapper
    ├── demos.ts                     # Motor Control (Phase 2) & Multi-Branch/Timer/Counter demos
    ├── ladder-renderer.test.tsx     # Automated SVG & deterministic layout test suite
    └── symbols/
        ├── ContactSymbol.tsx        # NO, NC, Positive-Edge, Negative-Edge SVG symbols
        ├── CoilSymbol.tsx           # Normal, Set, Reset, Negated coil SVG symbols
        └── InstructionSymbol.tsx    # Timer, Counter, Compare, Arithmetic, Move, Shift, Conv, FB
```

## 3. Layer Separation

| Layer | Responsibility | State Ownership |
| :--- | :--- | :--- |
| **Document Layer (`ladder-core`)** | Structured `PLCProject` / `LadderNetwork` / `LadderRung` & connectivity DAG | Immutable engineering data |
| **Layout Engine (`layout.ts`)** | Deterministic mapping from connectivity DAG → `NetworkLayout` coordinates, wires, junctions | Pure function (no side effects) |
| **Pure SVG Layer (`LadderDiagramSvg.tsx`)** | Stateless memoized SVG rendering (`<svg>`, rails, wires, symbols, themes, error cards) | Read-only props |
| **Viewport Layer (`LadderRenderer.tsx`)** | Pan, zoom, wheel gestures, hover tracking, resize-aware virtualization | Ephemeral UI state only |

## 4. Display Themes

- **Engineering Mode (`engineering`)**: GX Works3-inspired `#FFFFFF` canvas, thin `#111827` wires, high-contrast `#0F172A` electrical symbols, monospace labels, dashed selection frame, and subtle `#F1F5F9` grid.
- **Modern Mode (`modern`)**: Clean `#FAFBFD` light surface, blue address hierarchy (`#1D4ED8`), rounded selection/hover states, and high-visibility emerald (`#16A34A`) energized-path highlighting.

Both themes render the exact same `NetworkLayout` geometry.

## 5. Performance Strategy

- **Memoized Rungs & Symbols**: `LadderDiagramSvg`, `RungSvgGroup`, `ContactSymbol`, `CoilSymbol`, and `InstructionSymbol` are all wrapped in `React.memo` with stable element/rung IDs as React keys.
- **Memoized Layout Computation**: `computeNetworkLayout` runs only when `network` or `minCanvasWidth` changes—pan, zoom, hover, and selection updates never recompute layout geometry.
- **Rung Window Virtualization**: When a network exceeds `virtualizeThreshold` (default `40` rungs), `LadderRenderer` passes a `visibleRange` (`startY`..`endY` plus a `280px` overscan buffer) so only rungs intersecting the viewport are mounted in the SVG DOM.
