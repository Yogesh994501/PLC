# Editor Keyboard Shortcuts

Keyboard shortcuts are resolved by the pure function `resolveEditorShortcut()` in `packages/ladder-editor/src/shortcuts.ts` and bound inside `LadderEditorWorkspace.tsx`.

## Supported Shortcuts

| Shortcut | Action | Notes |
| :--- | :--- | :--- |
| `Ctrl + Z` (`Cmd + Z` on macOS) | Undo | Restores previous structured document state. |
| `Ctrl + Y` or `Ctrl + Shift + Z` | Redo | Re-applies previously undone document state. |
| `Ctrl + S` (`Cmd + S`) | Save Project | Saves active project through the configured `ProjectStorageAdapter`. Works even while focused on an inspector field inside the editor. |
| `Delete` | Delete Selection | Deletes selected element(s) or selected parallel branch when not typing in a text field. |
| `Ctrl + C` (`Cmd + C`) | Copy Selection | Copies single or multi-selected elements to the editor clipboard. |
| `Ctrl + V` (`Cmd + V`) | Paste | Pastes copied elements into the selected rung with newly generated unique IDs. |
| `Escape` | Cancel Operation | Cancels an active Parallel Branch Preview, closes context menus, or returns editor mode to `idle`. |
| `Ctrl + +` / `Ctrl + =` | Zoom In | Increases canvas zoom by +10% (clamped to 200%). |
| `Ctrl + -` | Zoom Out | Decreases canvas zoom by -10% (clamped to 35%). |
| `Ctrl + 0` | Fit Diagram | Computes deterministic fit-to-content zoom and pan for the active network. |
| `ArrowLeft` / `ArrowRight` | Navigate Elements | Moves selection across elements within the active rung. |
| `ArrowUp` / `ArrowDown` | Navigate Rungs | Moves selection to the previous or next rung in the active network. |

## Browser Shortcut Safety & Input Scoping

- Shortcuts are evaluated **only** when focus is inside the `LadderEditorWorkspace` container (`isInsideEditor === true`) and when the Ladder Editor tab is active.
- When focus is inside an `<input>`, `<textarea>`, `<select>`, or `contentEditable` control (`isEditableTarget === true`), text-editing keys (`Ctrl+Z`, `Ctrl+C`, `Ctrl+V`, `Delete`, arrow keys) are passed through natively to the form field. Only `Ctrl+S` (Save) and `Escape` (when cancelling an active overlay/preview) are intercepted.
- Phase 1 workspace shortcuts in `src/App.tsx` are explicitly gated to `activeTab === 'workspace'` so shortcuts never double-fire across tabs.
