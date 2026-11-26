export type WorkspacePreset =
  | 'standard'
  | 'programming'
  | 'focus'
  | 'simulation'
  | 'validation';

export type LeftPanelTab = 'explorer' | 'devices' | 'library';
export type BottomPanelTab = 'validation' | 'simulation' | 'io' | 'code';

export const WORKSPACE_LAYOUT_STORAGE_KEY = 'plc_genius_workspace_layout_v1';

export const PANEL_BOUNDS = {
  left: { min: 180, max: 420, default: 248 },
  right: { min: 220, max: 460, default: 276 },
  bottom: { min: 120, max: 420, default: 216 },
  minCanvasWidth: 360,
  minCanvasHeight: 160,
  narrowOverlayBreakpoint: 960,
} as const;

export interface PanelArrangementSnapshot {
  preset: Exclude<WorkspacePreset, 'focus'>;
  leftOpen: boolean;
  rightOpen: boolean;
  bottomOpen: boolean;
  bottomHidden: boolean;
  leftTab: LeftPanelTab;
  bottomTab: BottomPanelTab;
}

export interface WorkspaceLayoutState {
  preset: WorkspacePreset;
  leftOpen: boolean;
  rightOpen: boolean;
  /** True = bottom dock is expanded to bottomHeight; False = compact status bar */
  bottomOpen: boolean;
  /** True = bottom dock is completely hidden (0px, used in Focus Mode) */
  bottomHidden: boolean;
  leftWidth: number;
  rightWidth: number;
  bottomHeight: number;
  leftTab: LeftPanelTab;
  bottomTab: BottomPanelTab;
  showGrid: boolean;
  /** Snapshot saved right before entering Focus Mode so exiting restores exact previous layout */
  previousBeforeFocus: PanelArrangementSnapshot | null;
}

export function clampLeftWidth(width: number): number {
  if (!Number.isFinite(width)) return PANEL_BOUNDS.left.default;
  return Math.round(Math.min(PANEL_BOUNDS.left.max, Math.max(PANEL_BOUNDS.left.min, width)));
}

export function clampRightWidth(width: number): number {
  if (!Number.isFinite(width)) return PANEL_BOUNDS.right.default;
  return Math.round(Math.min(PANEL_BOUNDS.right.max, Math.max(PANEL_BOUNDS.right.min, width)));
}

export function clampBottomHeight(height: number): number {
  if (!Number.isFinite(height)) return PANEL_BOUNDS.bottom.default;
  return Math.round(Math.min(PANEL_BOUNDS.bottom.max, Math.max(PANEL_BOUNDS.bottom.min, height)));
}

/**
 * Dynamically constrains docked panel widths so the central ladder canvas never gets
 * crushed below minCanvasWidth on mid-sized screens (e.g. 1024x768).
 */
export function computeEffectiveDockedWidths(
  viewportWidth: number,
  leftOpen: boolean,
  rightOpen: boolean,
  leftWidth: number,
  rightWidth: number
): { effectiveLeftWidth: number; effectiveRightWidth: number } {
  const clampedLeft = leftOpen ? clampLeftWidth(leftWidth) : 0;
  const clampedRight = rightOpen ? clampRightWidth(rightWidth) : 0;

  if (viewportWidth < PANEL_BOUNDS.narrowOverlayBreakpoint) {
    return {
      effectiveLeftWidth: Math.min(clampedLeft || PANEL_BOUNDS.left.default, Math.max(220, viewportWidth - 48)),
      effectiveRightWidth: Math.min(clampedRight || PANEL_BOUNDS.right.default, Math.max(240, viewportWidth - 48)),
    };
  }

  const maxCombined = Math.max(0, viewportWidth - PANEL_BOUNDS.minCanvasWidth);
  const totalRequested = clampedLeft + clampedRight;
  if (totalRequested <= maxCombined || totalRequested === 0) {
    return { effectiveLeftWidth: clampedLeft, effectiveRightWidth: clampedRight };
  }

  const scale = maxCombined / totalRequested;
  return {
    effectiveLeftWidth: leftOpen ? Math.max(PANEL_BOUNDS.left.min, Math.floor(clampedLeft * scale)) : 0,
    effectiveRightWidth: rightOpen ? Math.max(PANEL_BOUNDS.right.min, Math.floor(clampedRight * scale)) : 0,
  };
}

export function createDefaultWorkspaceLayout(viewportWidth = 1440): WorkspaceLayoutState {
  const isCompact = viewportWidth < PANEL_BOUNDS.narrowOverlayBreakpoint;
  return {
    preset: 'standard',
    leftOpen: !isCompact,
    rightOpen: !isCompact,
    bottomOpen: !isCompact,
    bottomHidden: false,
    leftWidth: PANEL_BOUNDS.left.default,
    rightWidth: PANEL_BOUNDS.right.default,
    bottomHeight: PANEL_BOUNDS.bottom.default,
    leftTab: 'explorer',
    bottomTab: 'validation',
    showGrid: true,
    previousBeforeFocus: null,
  };
}

export function captureArrangementSnapshot(state: WorkspaceLayoutState): PanelArrangementSnapshot {
  return {
    preset: state.preset === 'focus' ? (state.previousBeforeFocus?.preset ?? 'standard') : state.preset,
    leftOpen: state.leftOpen,
    rightOpen: state.rightOpen,
    bottomOpen: state.bottomOpen,
    bottomHidden: state.bottomHidden,
    leftTab: state.leftTab,
    bottomTab: state.bottomTab,
  };
}

export function applyWorkspacePreset(
  state: WorkspaceLayoutState,
  preset: WorkspacePreset
): WorkspaceLayoutState {
  if (preset === 'focus') {
    if (state.preset === 'focus') return state;
    return {
      ...state,
      preset: 'focus',
      previousBeforeFocus: captureArrangementSnapshot(state),
      leftOpen: false,
      rightOpen: false,
      bottomOpen: false,
      bottomHidden: true,
    };
  }

  switch (preset) {
    case 'standard':
      return {
        ...state,
        preset: 'standard',
        leftOpen: true,
        rightOpen: true,
        bottomOpen: true,
        bottomHidden: false,
        previousBeforeFocus: null,
      };
    case 'programming':
      return {
        ...state,
        preset: 'programming',
        leftOpen: true,
        rightOpen: true,
        bottomOpen: false,
        bottomHidden: false,
        leftTab: state.leftTab === 'explorer' ? 'library' : state.leftTab,
        previousBeforeFocus: null,
      };
    case 'simulation':
      return {
        ...state,
        preset: 'simulation',
        leftOpen: false,
        rightOpen: false,
        bottomOpen: true,
        bottomHidden: false,
        bottomTab: 'simulation',
        previousBeforeFocus: null,
      };
    case 'validation':
      return {
        ...state,
        preset: 'validation',
        leftOpen: false,
        rightOpen: false,
        bottomOpen: true,
        bottomHidden: false,
        bottomTab: 'validation',
        previousBeforeFocus: null,
      };
  }
}

export function toggleFocusModeState(state: WorkspaceLayoutState): WorkspaceLayoutState {
  if (state.preset === 'focus') {
    const prev = state.previousBeforeFocus;
    if (prev) {
      return {
        ...state,
        preset: prev.preset,
        leftOpen: prev.leftOpen,
        rightOpen: prev.rightOpen,
        bottomOpen: prev.bottomOpen,
        bottomHidden: prev.bottomHidden,
        leftTab: prev.leftTab,
        bottomTab: prev.bottomTab,
        previousBeforeFocus: null,
      };
    }
    return applyWorkspacePreset(state, 'standard');
  }
  return applyWorkspacePreset(state, 'focus');
}

export function exitFocusModeState(state: WorkspaceLayoutState): WorkspaceLayoutState {
  if (state.preset !== 'focus') return state;
  return toggleFocusModeState(state);
}

export function toggleLeftPanelState(
  state: WorkspaceLayoutState,
  isNarrowOverlay = false
): WorkspaceLayoutState {
  const nextOpen = !state.leftOpen;
  return {
    ...state,
    leftOpen: nextOpen,
    rightOpen: isNarrowOverlay && nextOpen ? false : state.rightOpen,
    preset: nextOpen && state.preset === 'focus' ? 'standard' : state.preset,
    previousBeforeFocus: nextOpen && state.preset === 'focus' ? null : state.previousBeforeFocus,
  };
}

export function toggleRightPanelState(
  state: WorkspaceLayoutState,
  isNarrowOverlay = false
): WorkspaceLayoutState {
  const nextOpen = !state.rightOpen;
  return {
    ...state,
    rightOpen: nextOpen,
    leftOpen: isNarrowOverlay && nextOpen ? false : state.leftOpen,
    preset: nextOpen && state.preset === 'focus' ? 'standard' : state.preset,
    previousBeforeFocus: nextOpen && state.preset === 'focus' ? null : state.previousBeforeFocus,
  };
}

/**
 * Reconciles panels cleanly when crossing the narrow-viewport overlay threshold (< 960px),
 * guaranteeing the central ladder canvas is never buried under persisted desktop drawers.
 */
export function reconcileWorkspaceLayoutForViewport(
  state: WorkspaceLayoutState,
  prevViewportWidth: number,
  nextViewportWidth: number
): WorkspaceLayoutState {
  const wasNarrow = prevViewportWidth < PANEL_BOUNDS.narrowOverlayBreakpoint;
  const isNarrow = nextViewportWidth < PANEL_BOUNDS.narrowOverlayBreakpoint;
  if (!wasNarrow && isNarrow) {
    return {
      ...state,
      leftOpen: false,
      rightOpen: false,
      bottomOpen: false,
    };
  }
  if (wasNarrow && !isNarrow && state.preset !== 'focus') {
    const presetTarget = applyWorkspacePreset(state, state.preset);
    return {
      ...state,
      leftOpen: presetTarget.leftOpen,
      rightOpen: presetTarget.rightOpen,
      bottomOpen: presetTarget.bottomOpen,
      bottomHidden: presetTarget.bottomHidden,
    };
  }
  return state;
}

export function toggleBottomPanelState(state: WorkspaceLayoutState): WorkspaceLayoutState {
  if (state.bottomHidden) {
    return {
      ...state,
      bottomHidden: false,
      bottomOpen: true,
      preset: state.preset === 'focus' ? 'standard' : state.preset,
      previousBeforeFocus: state.preset === 'focus' ? null : state.previousBeforeFocus,
    };
  }
  return {
    ...state,
    bottomOpen: !state.bottomOpen,
  };
}

export function setBottomHiddenState(
  state: WorkspaceLayoutState,
  hidden: boolean
): WorkspaceLayoutState {
  return {
    ...state,
    bottomHidden: hidden,
    bottomOpen: hidden ? false : state.bottomOpen,
  };
}

export function selectBottomTabState(
  state: WorkspaceLayoutState,
  tab: BottomPanelTab
): WorkspaceLayoutState {
  return {
    ...state,
    bottomTab: tab,
    bottomHidden: false,
    bottomOpen: true,
    preset: state.preset === 'focus' ? (tab === 'simulation' ? 'simulation' : tab === 'validation' ? 'validation' : 'standard') : state.preset,
    previousBeforeFocus: state.preset === 'focus' ? null : state.previousBeforeFocus,
  };
}

const VALID_PRESETS: WorkspacePreset[] = [
  'standard',
  'programming',
  'focus',
  'simulation',
  'validation',
];
const VALID_LEFT_TABS: LeftPanelTab[] = ['explorer', 'devices', 'library'];
const VALID_BOTTOM_TABS: BottomPanelTab[] = ['validation', 'simulation', 'io', 'code'];

export function sanitizeWorkspaceLayout(
  raw: unknown,
  fallbackViewportWidth = 1440
): WorkspaceLayoutState {
  const defaults = createDefaultWorkspaceLayout(fallbackViewportWidth);
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;

  const preset = VALID_PRESETS.includes(obj.preset as WorkspacePreset)
    ? (obj.preset as WorkspacePreset)
    : defaults.preset;
  const leftTab = VALID_LEFT_TABS.includes(obj.leftTab as LeftPanelTab)
    ? (obj.leftTab as LeftPanelTab)
    : defaults.leftTab;
  const bottomTab = VALID_BOTTOM_TABS.includes(obj.bottomTab as BottomPanelTab)
    ? (obj.bottomTab as BottomPanelTab)
    : defaults.bottomTab;

  let previousBeforeFocus: PanelArrangementSnapshot | null = null;
  if (obj.previousBeforeFocus && typeof obj.previousBeforeFocus === 'object') {
    const p = obj.previousBeforeFocus as Record<string, unknown>;
    const prevPreset =
      VALID_PRESETS.includes(p.preset as WorkspacePreset) && p.preset !== 'focus'
        ? (p.preset as Exclude<WorkspacePreset, 'focus'>)
        : 'standard';
    previousBeforeFocus = {
      preset: prevPreset,
      leftOpen: typeof p.leftOpen === 'boolean' ? p.leftOpen : true,
      rightOpen: typeof p.rightOpen === 'boolean' ? p.rightOpen : true,
      bottomOpen: typeof p.bottomOpen === 'boolean' ? p.bottomOpen : true,
      bottomHidden: typeof p.bottomHidden === 'boolean' ? p.bottomHidden : false,
      leftTab: VALID_LEFT_TABS.includes(p.leftTab as LeftPanelTab)
        ? (p.leftTab as LeftPanelTab)
        : 'explorer',
      bottomTab: VALID_BOTTOM_TABS.includes(p.bottomTab as BottomPanelTab)
        ? (p.bottomTab as BottomPanelTab)
        : 'validation',
    };
  }

  const isNarrow = fallbackViewportWidth < PANEL_BOUNDS.narrowOverlayBreakpoint;

  return {
    preset,
    leftOpen: isNarrow
      ? false
      : typeof obj.leftOpen === 'boolean'
        ? obj.leftOpen
        : defaults.leftOpen,
    rightOpen: isNarrow
      ? false
      : typeof obj.rightOpen === 'boolean'
        ? obj.rightOpen
        : defaults.rightOpen,
    bottomOpen: isNarrow
      ? false
      : typeof obj.bottomOpen === 'boolean'
        ? obj.bottomOpen
        : defaults.bottomOpen,
    bottomHidden: typeof obj.bottomHidden === 'boolean' ? obj.bottomHidden : defaults.bottomHidden,
    leftWidth: clampLeftWidth(Number(obj.leftWidth ?? defaults.leftWidth)),
    rightWidth: clampRightWidth(Number(obj.rightWidth ?? defaults.rightWidth)),
    bottomHeight: clampBottomHeight(Number(obj.bottomHeight ?? defaults.bottomHeight)),
    leftTab,
    bottomTab,
    showGrid: typeof obj.showGrid === 'boolean' ? obj.showGrid : defaults.showGrid,
    previousBeforeFocus,
  };
}

export function loadWorkspaceLayout(): WorkspaceLayoutState {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(WORKSPACE_LAYOUT_STORAGE_KEY);
      if (raw) {
        return sanitizeWorkspaceLayout(JSON.parse(raw), vw);
      }
    } catch {
      // Ignore malformed stored preferences
    }
  }
  return createDefaultWorkspaceLayout(vw);
}

export function persistWorkspaceLayout(layout: WorkspaceLayoutState): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(WORKSPACE_LAYOUT_STORAGE_KEY, JSON.stringify(layout));
    } catch {
      // Ignore storage quota errors
    }
  }
}

export const WORKSPACE_PRESET_META: Array<{
  id: WorkspacePreset;
  label: string;
  description: string;
}> = [
  {
    id: 'standard',
    label: 'Standard',
    description: 'Explorer, Properties Inspector, and Bottom Panel available',
  },
  {
    id: 'programming',
    label: 'Programming',
    description: 'Explorer & Properties open, Bottom Panel minimized to status bar',
  },
  {
    id: 'focus',
    label: 'Focus',
    description: 'Maximum ladder canvas — hide all side and bottom panels',
  },
  {
    id: 'simulation',
    label: 'Simulation',
    description: 'Wide ladder canvas with Simulation & Watch Table expanded',
  },
  {
    id: 'validation',
    label: 'Validation',
    description: 'Wide ladder canvas with Deterministic Validation expanded',
  },
];
