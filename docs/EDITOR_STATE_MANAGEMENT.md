# Editor State Management Architecture

## Single Source of Truth

The Phase 4 interactive editor maintains a strict separation between **authoritative engineering data** and **ephemeral UI/interaction state** inside `packages/ladder-editor/src/store.ts` (`EditorState` + pure `editorReducer`):

| State Slice | Responsibility | Persisted? |
| :--- | :--- | :--- |
| `document: PLCProject` | Single authoritative structured PLC document (programs, networks, rungs, elements, explicit connectivity graph). | Yes (JSON + Storage Adapter) |
| `documentVersion: string` | User-level document semantic version preserved across save/load. | Yes |
| `selection: EditorSelectionState` | Active `programId`, `networkId`, `rungId`, primary `elementId`, multi-selection `selectedElementIds`, and `branchId`. | No (captured in undo snapshots for smooth UX) |
| `operation: EditingOperation` | Current interactive workflow (`idle`, `branch-preview`, or `dragging-catalogue`). | No |
| `viewport: CanvasViewportState` | `zoom`, `panX`, `panY`, `theme`, `showGrid`, `showDeviceLabels`, `showComments`. | No |
| `history: EditorHistoryState` | Immutable `past` and `future` stacks of full structured document snapshots. | No |
| `validation: StructuralValidationResult` | Deterministic Phase 2 `validateUniversalProject(document)` result recomputed automatically after every document change. | Derived |
| `panels: EditorPanelState` | Open/closed state and active tabs for Left, Right, and Bottom IDE panels. | No |
| `clipboard: ClipboardPayload \| null` | Deep-cloned selected universal elements ready for paste with regenerated unique IDs. | No |
| `consoleLog` & `statusBanner` | Chronological log of real user actions and transient validation/error feedback. | No |

## Change Propagation Pipeline

Every editing action flows deterministically through a single pipeline:

1. **Dispatch**: UI control (toolbar, catalogue click/drag, context menu, property inspector, or keyboard shortcut) dispatches a typed `EditorAction`.
2. **Pure Graph Operation**: `editorReducer` delegates to a pure function in `packages/ladder-editor/src/operations.ts` that deep-clones the document, applies the structural mutation, rebuilds `RungConnectivityGraph`, and runs `validateRungConnectivity`.
3. **Commit or Reject**:
   - If the operation returns `ok: false`, the document is untouched and an error banner + console entry explains why the edit was prevented.
   - If `ok: true`, `commitDocumentMutation()` pushes the prior immutable document onto `history.past`, clears `history.future`, recomputes `validateUniversalProject(nextDoc)`, updates selection, and marks `dirty = true`.
4. **Automatic Renderer Sync**: React passes the updated `LadderNetwork` to Phase 3's `<LadderRenderer>`, which deterministically recalculates layout geometry and re-renders SVG symbols and wires.
