import type { EditorShortcutCommand } from './types.ts';

export interface ShortcutKeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

export interface ShortcutContext {
  isInsideEditor: boolean;
  isEditableTarget: boolean;
  hasSelection: boolean;
  hasActiveOperation: boolean;
}

/**
 * Pure, deterministic keyboard shortcut resolver for the interactive ladder editor.
 * Strictly avoids hijacking browser shortcuts outside the editor or while editing form inputs.
 */
export function resolveEditorShortcut(
  event: ShortcutKeyLike,
  context: ShortcutContext
): EditorShortcutCommand | null {
  if (!context.isInsideEditor) return null;

  const mod = Boolean(event.ctrlKey || event.metaKey);
  const keyLower = event.key.toLowerCase();

  // Escape always cancels active editor operations/overlays cleanly
  if (event.key === 'Escape') {
    if (context.hasActiveOperation || !context.isEditableTarget) {
      return 'escape';
    }
    return null;
  }

  // Ctrl+S is allowed inside editor even when a form input has focus so engineers can save reliably
  if (mod && !event.altKey && keyLower === 's') {
    return 'save';
  }

  // Ctrl+Shift+E/P/B/F ide panel & Focus Mode shortcuts (must precede non-shift mod checks)
  if (mod && event.shiftKey && !event.altKey) {
    if (keyLower === 'e') return 'toggle-left-panel';
    if (keyLower === 'p') return 'toggle-right-panel';
    if (keyLower === 'b') return 'toggle-bottom-panel';
    if (keyLower === 'f') return 'toggle-focus-mode';
  }

  // Never override text editing shortcuts when typing inside inputs/textareas/selects
  if (context.isEditableTarget) return null;

  if (mod && !event.altKey) {
    if (keyLower === 'z' && !event.shiftKey) return 'undo';
    if (keyLower === 'y' || (keyLower === 'z' && event.shiftKey)) return 'redo';
    if (keyLower === 'c' && context.hasSelection) return 'copy';
    if (keyLower === 'v') return 'paste';
    if (event.key === '+' || event.key === '=') return 'zoom-in';
    if (event.key === '-' || event.key === '_') return 'zoom-out';
    if (event.key === '0') return 'zoom-fit';
    return null;
  }

  if (event.key === 'Delete' && context.hasSelection) {
    return 'delete';
  }

  if (!event.altKey && !mod) {
    if (event.key === 'ArrowLeft') return 'nav-left';
    if (event.key === 'ArrowRight') return 'nav-right';
    if (event.key === 'ArrowUp') return 'nav-up';
    if (event.key === 'ArrowDown') return 'nav-down';
  }

  return null;
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined') return false;
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}
