export type EditorPreset =
  | 'standard'
  | 'programming'
  | 'focus'
  | 'simulation'
  | 'validation';

export type EditorLeftTabId = 'explorer' | 'catalogue' | 'devices';
export type EditorBottomTabId = 'validation' | 'console' | 'history' | 'watch';

export interface EditorLayoutSnapshot {
  preset: Exclude<EditorPreset, 'focus'>;
  leftOpen: boolean;
  rightOpen: boolean;
  bottomOpen: boolean;
  leftTab: EditorLeftTabId;
  bottomTab: EditorBottomTabId;
}

export interface EditorLayoutState {
  preset: EditorPreset;
  leftOpen: boolean;
  rightOpen: boolean;
  bottomOpen: boolean;
  leftWidth: number;
  rightWidth: number;
  bottomHeight: number;
  previousBeforeFocus: EditorLayoutSnapshot | null;
}

export const EDITOR_LAYOUT_STORAGE_KEY = 'plc_genius_universal_editor_layout_v1';

export const EDITOR_PANEL_BOUNDS = {
  left: { min: 180, max: 420, default: 248 },
  right: { min: 220, max: 460, default: 280 },
  bottom: { min: 120, max: 420, default: 208 },
  minCanvasWidth: 360,
  narrowOverlayBreakpoint: 960,
} as const;

export function clampEditorLeftWidth(width: number): number {
  if (!Number.isFinite(width)) return EDITOR_PANEL_BOUNDS.left.default;
  return Math.max(
    EDITOR_PANEL_BOUNDS.left.min,
    Math.min(EDITOR_PANEL_BOUNDS.left.max, Math.round(width))
  );
}

export function clampEditorRightWidth(width: number): number {
  if (!Number.isFinite(width)) return EDITOR_PANEL_BOUNDS.right.default;
  return Math.max(
    EDITOR_PANEL_BOUNDS.right.min,
    Math.min(EDITOR_PANEL_BOUNDS.right.max, Math.round(width))
  );
}

export function clampEditorBottomHeight(height: number): number {
  if (!Number.isFinite(height)) return EDITOR_PANEL_BOUNDS.bottom.default;
  return Math.max(
    EDITOR_PANEL_BOUNDS.bottom.min,
    Math.min(EDITOR_PANEL_BOUNDS.bottom.max, Math.round(height))
  );
}

export function createDefaultEditorLayout(viewportWidth = 1440): EditorLayoutState {
  const isNarrow = viewportWidth < EDITOR_PANEL_BOUNDS.narrowOverlayBreakpoint;
  return {
    preset: 'standard',
    leftOpen: !isNarrow,
    rightOpen: !isNarrow,
    bottomOpen: !isNarrow,
    leftWidth: EDITOR_PANEL_BOUNDS.left.default,
    rightWidth: EDITOR_PANEL_BOUNDS.right.default,
    bottomHeight: EDITOR_PANEL_BOUNDS.bottom.default,
    previousBeforeFocus: null,
  };
}

export function applyEditorPreset(
  state: EditorLayoutState,
  preset: EditorPreset
): { layout: EditorLayoutState; leftTab?: EditorLeftTabId; bottomTab?: EditorBottomTabId } {
  if (preset === 'focus') {
    const snapshot: EditorLayoutSnapshot =
      state.preset === 'focus' && state.previousBeforeFocus
        ? state.previousBeforeFocus
        : {
            preset: state.preset === 'focus' ? 'standard' : state.preset,
            leftOpen: state.leftOpen,
            rightOpen: state.rightOpen,
            bottomOpen: state.bottomOpen,
            leftTab: 'explorer',
            bottomTab: 'validation',
          };
    return {
      layout: {
        ...state,
        preset: 'focus',
        leftOpen: false,
        rightOpen: false,
        bottomOpen: false,
        previousBeforeFocus: snapshot,
      },
    };
  }

  switch (preset) {
    case 'standard':
      return {
        layout: {
          ...state,
          preset: 'standard',
          leftOpen: true,
          rightOpen: true,
          bottomOpen: true,
          previousBeforeFocus: null,
        },
        bottomTab: 'validation',
      };
    case 'programming':
      return {
        layout: {
          ...state,
          preset: 'programming',
          leftOpen: true,
          rightOpen: false,
          bottomOpen: false,
          previousBeforeFocus: null,
        },
        leftTab: 'catalogue',
      };
    case 'simulation':
      return {
        layout: {
          ...state,
          preset: 'simulation',
          leftOpen: false,
          rightOpen: true,
          bottomOpen: true,
          previousBeforeFocus: null,
        },
        bottomTab: 'watch',
      };
    case 'validation':
      return {
        layout: {
          ...state,
          preset: 'validation',
          leftOpen: true,
          rightOpen: false,
          bottomOpen: true,
          previousBeforeFocus: null,
        },
        bottomTab: 'validation',
      };
  }
}

export function toggleEditorFocusLayout(state: EditorLayoutState): EditorLayoutState {
  if (state.preset === 'focus') {
    const prev = state.previousBeforeFocus;
    if (prev) {
      return {
        ...state,
        preset: prev.preset,
        leftOpen: prev.leftOpen,
        rightOpen: prev.rightOpen,
        bottomOpen: prev.bottomOpen,
        previousBeforeFocus: null,
      };
    }
    return applyEditorPreset(state, 'standard').layout;
  }
  return applyEditorPreset(state, 'focus').layout;
}

export function toggleEditorPanelInLayout(
  state: EditorLayoutState,
  panel: 'left' | 'right' | 'bottom',
  isNarrowOverlay = false
): EditorLayoutState {
  if (panel === 'left') {
    const nextOpen = !state.leftOpen;
    return {
      ...state,
      leftOpen: nextOpen,
      rightOpen: isNarrowOverlay && nextOpen ? false : state.rightOpen,
      preset: nextOpen && state.preset === 'focus' ? 'standard' : state.preset,
      previousBeforeFocus: nextOpen && state.preset === 'focus' ? null : state.previousBeforeFocus,
    };
  }
  if (panel === 'right') {
    const nextOpen = !state.rightOpen;
    return {
      ...state,
      rightOpen: nextOpen,
      leftOpen: isNarrowOverlay && nextOpen ? false : state.leftOpen,
      preset: nextOpen && state.preset === 'focus' ? 'standard' : state.preset,
      previousBeforeFocus: nextOpen && state.preset === 'focus' ? null : state.previousBeforeFocus,
    };
  }
  const nextOpen = !state.bottomOpen;
  return {
    ...state,
    bottomOpen: nextOpen,
    preset: nextOpen && state.preset === 'focus' ? 'standard' : state.preset,
    previousBeforeFocus: nextOpen && state.preset === 'focus' ? null : state.previousBeforeFocus,
  };
}

export function reconcileEditorLayoutForViewport(
  state: EditorLayoutState,
  prevWidth: number,
  nextWidth: number
): EditorLayoutState {
  const wasNarrow = prevWidth < EDITOR_PANEL_BOUNDS.narrowOverlayBreakpoint;
  const isNarrow = nextWidth < EDITOR_PANEL_BOUNDS.narrowOverlayBreakpoint;
  if (!wasNarrow && isNarrow) {
    return {
      ...state,
      leftOpen: false,
      rightOpen: false,
      bottomOpen: false,
    };
  }
  if (wasNarrow && !isNarrow && state.preset !== 'focus') {
    return applyEditorPreset(state, state.preset).layout;
  }
  return state;
}

export function computeEffectiveEditorDockedWidths(
  state: EditorLayoutState,
  viewportWidth: number
): { leftDockedWidth: number; rightDockedWidth: number } {
  if (viewportWidth < EDITOR_PANEL_BOUNDS.narrowOverlayBreakpoint) {
    return { leftDockedWidth: 0, rightDockedWidth: 0 };
  }
  const requestedLeft = state.leftOpen ? state.leftWidth : 0;
  const requestedRight = state.rightOpen ? state.rightWidth : 0;
  const maxCombined = Math.max(200, viewportWidth - EDITOR_PANEL_BOUNDS.minCanvasWidth - 24);
  if (requestedLeft + requestedRight <= maxCombined) {
    return { leftDockedWidth: requestedLeft, rightDockedWidth: requestedRight };
  }
  const ratio = maxCombined / Math.max(1, requestedLeft + requestedRight);
  return {
    leftDockedWidth: requestedLeft > 0 ? Math.max(160, Math.floor(requestedLeft * ratio)) : 0,
    rightDockedWidth: requestedRight > 0 ? Math.max(180, Math.floor(requestedRight * ratio)) : 0,
  };
}

const VALID_PRESETS: EditorPreset[] = ['standard', 'programming', 'focus', 'simulation', 'validation'];

export function sanitizeEditorLayout(
  raw: unknown,
  fallbackViewportWidth = 1440
): EditorLayoutState {
  const defaults = createDefaultEditorLayout(fallbackViewportWidth);
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;
  const preset = VALID_PRESETS.includes(obj.preset as EditorPreset)
    ? (obj.preset as EditorPreset)
    : defaults.preset;
  const isNarrow = fallbackViewportWidth < EDITOR_PANEL_BOUNDS.narrowOverlayBreakpoint;
  return {
    preset,
    leftOpen: isNarrow ? false : typeof obj.leftOpen === 'boolean' ? obj.leftOpen : defaults.leftOpen,
    rightOpen: isNarrow ? false : typeof obj.rightOpen === 'boolean' ? obj.rightOpen : defaults.rightOpen,
    bottomOpen: isNarrow ? false : typeof obj.bottomOpen === 'boolean' ? obj.bottomOpen : defaults.bottomOpen,
    leftWidth: clampEditorLeftWidth(Number(obj.leftWidth ?? defaults.leftWidth)),
    rightWidth: clampEditorRightWidth(Number(obj.rightWidth ?? defaults.rightWidth)),
    bottomHeight: clampEditorBottomHeight(Number(obj.bottomHeight ?? defaults.bottomHeight)),
    previousBeforeFocus: null,
  };
}

export function loadEditorLayout(): EditorLayoutState {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(EDITOR_LAYOUT_STORAGE_KEY);
      if (raw) {
        return sanitizeEditorLayout(JSON.parse(raw), vw);
      }
    } catch {
      // Ignore malformed stored preferences
    }
  }
  return createDefaultEditorLayout(vw);
}

export function persistEditorLayout(layout: EditorLayoutState): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(EDITOR_LAYOUT_STORAGE_KEY, JSON.stringify(layout));
    } catch {
      // Ignore storage errors
    }
  }
}

export const EDITOR_PRESET_META: Array<{ id: EditorPreset; label: string }> = [
  { id: 'standard', label: 'Standard' },
  { id: 'programming', label: 'Programming' },
  { id: 'focus', label: 'Focus' },
  { id: 'simulation', label: 'Simulation' },
  { id: 'validation', label: 'Validation' },
];
