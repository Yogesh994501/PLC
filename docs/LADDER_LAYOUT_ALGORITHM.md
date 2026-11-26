# PLC GENIUS — Deterministic Ladder Layout Algorithm

`computeNetworkLayout()` in `packages/ladder-renderer/src/layout.ts` transforms a manufacturer-independent `LadderNetwork` into exact SVG geometry (`NetworkLayout`).

## 1. Pipeline Overview

For each `LadderRung` in `network.rungs`:

1. **Structural & Connectivity Gate**:
   - Invokes `validateRungConnectivity(rung)` from `@plc-genius/ladder-core`.
   - Verifies all element IDs referenced in `mainPath` and `branches` exist in `rung.elements`.
   - If any fatal connectivity error exists (dangling node, missing endpoint, graph cycle, invalid branch merge, empty branch, missing element reference), layout halts for that rung and emits a `RungLayout` with populated `renderErrors[]` and zero fabricated symbols.
2. **Deterministic Topological Column Assignment**:
   - Executes Kahn's topological sort on `rung.connectivity` with lexicographical queue ordering for deterministic tie-breaking.
   - `leftRailNodeId` is initialized to column `-1`.
   - Traversing an edge out of an `ELEMENT` node increments column index (`col(next) = max(col(next), col(curr) + 1)`).
   - Traversing through `LEFT_POWER_RAIL`, `BRANCH_SPLIT`, or `BRANCH_MERGE` preserves boundary alignment so branches starting from the same upstream node align at the exact same starting column, and downstream merge targets shift right to `max(branchEndCol + 1)`.
3. **Branch & Nested Branch Row Allocation (`assignBranchRows`)**:
   - `mainPath` is fixed on `row = 0`.
   - Branches are organized into a parent-child tree via `branch.parentBranchId`, sorted deterministically by `(splitColumn, mergeColumn, branchId)`.
   - Depth-first pre-order traversal assigns consecutive non-overlapping integer row indices (`1, 2, 3, ...`) so every parallel branch and every nested child branch receives its own dedicated horizontal lane directly beneath its parent.
4. **Adaptive Column Sizing**:
   - Each column `c` computes `colWidths[c] = max(cellWidth(el))` across all main-path and branch elements assigned to column `c`.
   - Wide instruction blocks (`176px`) automatically widen their column without colliding with contacts (`128px`) in adjacent rows or columns.
5. **Variable Canvas Width & Output Alignment**:
   - Across all rungs in the network, the engine computes the global `rightRailX = max(minCanvasWidth - rightMargin, maxRungRightEdge)` so all rungs share aligned left and right power rails even when long rungs exceed the default viewport width.
   - All `outputInstructions` are placed in the right-hand output column (`row = 0, 1, ...`) with a shared vertical output distribution bus when `outputInstructions.length > 1`.
6. **Wire & Junction Generation**:
   - **Main Path Wires**: Continuous horizontal segments from `leftRailX` through each `mainPath` element to `outputBusX`.
   - **Branch Wires**:
     - Vertical split drop from `splitAnchor` (`splitFromNodeId`) down to `branchY` + junction dot.
     - Series horizontal wires connecting branch elements left-to-right.
     - Horizontal tail wire extending to `mergeX` (`mergeToNodeId` left boundary).
     - Vertical merge rise from `branchY` back up to `mergeAnchor.y` + junction dot.
   - **Output Bus Wires**: Vertical distribution rail + horizontal leads into each output and out to `rightRailX`.

## 2. Parallel Branch Example Geometry

```text
          +----[ X0 (r0,c0) ]----[ X1 (r0,c1) ]----+
L --------+                                        +----( Y0 )---- R
          +----[ X2 (r1,c0) ]----------------------+
```

- `X0` is placed at `(row=0, col=0)`, `X1` at `(row=0, col=1)`.
- `X2` is placed at `(row=1, col=0)` with `mergeToNodeId` pointing to the output bus at `col=2`.
- `X2`'s tail wire automatically extends across column 1 to `mergeX = outputBusX`, then rises cleanly to `row=0` with junction dots at split and merge points.

## 3. Determinism Guarantee

- No random IDs, timestamps, or non-deterministic `Set`/`Map` iteration dependencies affect coordinates.
- Rendering the same `LadderNetwork` twice produces byte-identical `NetworkLayout` geometry and byte-identical SVG markup.
