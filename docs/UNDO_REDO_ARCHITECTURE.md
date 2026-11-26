# Undo and Redo Architecture

## Design Principle: Structured Document Snapshots (Never SVG Snapshots)

PLC ladder diagrams are engineering graphs, not bitmap or SVG drawings. Therefore, undo/redo in `packages/ladder-editor` snapshots the **complete, immutable structured `PLCProject` document** (along with selection metadata and a human-readable operation label) rather than SVG DOM nodes or incremental fragile diffs.

## Data Structure

```ts
export interface HistorySnapshot {
  id: string;
  timestamp: string;
  label: string;
  document: PLCProject;
  selection: EditorSelectionState;
}

export interface EditorHistoryState {
  past: HistorySnapshot[];
  future: HistorySnapshot[];
  maxDepth: number; // default: 50
}
```

## Lifecycle of an Edit

1. **Before Commit**: Whenever a document-mutating action succeeds (`CREATE_RUNG`, `DELETE_RUNG`, `INSERT_CATALOGUE_ITEM`, `UPDATE_ELEMENT`, `DELETE_SELECTION`, `COMMIT_BRANCH_PREVIEW`, `DELETE_BRANCH`, `MERGE_BRANCHES`, `REORDER_ELEMENT`, `PASTE_CLIPBOARD`, etc.), the current `state.document` is deep-cloned into a `HistorySnapshot` and appended to `history.past` (bounded to `maxDepth`).
2. **Branching Edit Clears Redo**: Any new mutation after an undo clears `history.future` to keep history strictly linear and predictable.
3. **Undo (`Ctrl+Z` or Toolbar)**:
   - Pops the most recent snapshot from `history.past`.
   - Pushes a deep clone of the current document onto the front of `history.future`.
   - Restores the popped `document` and `selection`.
   - Automatically re-runs `validateUniversalProject` and triggers SVG layout recomputation.
4. **Redo (`Ctrl+Y` / `Ctrl+Shift+Z` or Toolbar)**:
   - Shifts the next snapshot from `history.future`.
   - Pushes the current document onto `history.past`.
   - Restores the redone `document` and `selection` and re-validates.
5. **History Panel Jump (`JUMP_TO_HISTORY`)**:
   - Engineers can inspect every recorded edit in the bottom **Operation History** tab and restore any prior snapshot in one click without losing the ability to redo forward.
6. **Rejected Edits Never Pollute History**:
   - Invalid operations (empty address, coil targeting `INPUT`, invalid branch merge, deleting last output) return early before `commitDocumentMutation`, so failed attempts never enter the undo stack.
