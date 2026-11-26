import type {
  PLCProject,
  UniversalLadderElement,
} from '../../shared-types/src/index.ts';
import {
  generateStableId,
  validateUniversalProject,
} from '../../ladder-core/src/index.ts';
import type { LadderRenderThemeName } from '../../ladder-renderer/src/types.ts';
import {
  applyEditorPreset,
  clampEditorBottomHeight,
  clampEditorLeftWidth,
  clampEditorRightWidth,
  createDefaultEditorLayout,
  type EditorPreset,
  loadEditorLayout,
  persistEditorLayout,
  reconcileEditorLayoutForViewport,
  toggleEditorFocusLayout,
  toggleEditorPanelInLayout,
} from './editorLayout.ts';
import {
  createElementFromCatalogue,
  findCatalogueItem,
} from './catalogue.ts';
import { createInteractiveFX5UMotorControlDemo } from './demo.ts';
import {
  addNetworkToProgram,
  addProgramToProject,
  cloneUniversalProject,
  computeBranchPreview,
  createNewRungInNetwork,
  createParallelBranchOnRung,
  deleteBranchFromRung,
  deleteElementsFromRung,
  deleteRungFromNetwork,
  duplicateRungInNetwork,
  findElementInProject,
  findRungInProject,
  insertElementIntoRung,
  mergeBranchesOnRung,
  pasteElementsIntoRung,
  reorderElementInRung,
  updateBranchEndpoints,
  updateElementProperties,
  updateRungProperties,
} from './operations.ts';
import type {
  BranchPreviewSpec,
  CatalogueItemSpec,
  ContextMenuState,
  EditorBottomTab,
  EditorConsoleEntry,
  EditorLeftTab,
  EditorSelectionState,
  EditorState,
  ElementPropertyPatch,
  HistorySnapshot,
  RungPropertyPatch,
  SeriesInsertPosition,
} from './types.ts';

function defaultSelectionForProject(project: PLCProject): EditorSelectionState {
  const prog = project.programs[0] ?? null;
  const net = prog?.networks[0] ?? null;
  const rung = net?.rungs[0] ?? null;
  return {
    programId: prog?.id ?? null,
    networkId: net?.id ?? null,
    rungId: rung?.id ?? null,
    elementId: null,
    selectedElementIds: [],
    branchId: null,
  };
}

function makeConsoleEntry(
  level: EditorConsoleEntry['level'],
  message: string
): EditorConsoleEntry {
  return {
    id: generateStableId('log'),
    timestamp: new Date().toLocaleTimeString(),
    level,
    message,
  };
}

function appendLog(
  log: EditorConsoleEntry[],
  level: EditorConsoleEntry['level'],
  message: string
): EditorConsoleEntry[] {
  return [makeConsoleEntry(level, message), ...log.slice(0, 79)];
}

export function createInitialEditorState(
  initialProject?: PLCProject,
  documentVersion = '1.0.0'
): EditorState {
  const document = initialProject
    ? cloneUniversalProject(initialProject)
    : createInteractiveFX5UMotorControlDemo();
  const selection = defaultSelectionForProject(document);
  const validation = validateUniversalProject(document);

  const initialLayout = loadEditorLayout();

  return {
    document,
    documentVersion,
    selection,
    operation: { type: 'idle' },
    viewport: {
      zoom: 1,
      panX: 18,
      panY: 18,
      theme: 'engineering',
      showGrid: true,
      showDeviceLabels: true,
      showComments: true,
    },
    history: {
      past: [],
      future: [],
      maxDepth: 50,
    },
    validation,
    panels: {
      leftOpen: initialLayout.leftOpen,
      rightOpen: initialLayout.rightOpen,
      bottomOpen: initialLayout.bottomOpen,
      leftTab: 'explorer',
      bottomTab: 'validation',
    },
    layout: initialLayout,
    consoleLog: [
      makeConsoleEntry(
        'info',
        `Loaded project "${document.name}" (${validation.errorCount} error(s), ${validation.warningCount} warning(s)).`
      ),
    ],
    clipboard: null,
    contextMenu: null,
    dirty: false,
    lastSavedAt: null,
    statusBanner: null,
  };
}

export type EditorAction =
  | { type: 'SELECT_NETWORK'; programId: string; networkId: string }
  | { type: 'SELECT_RUNG'; rungId: string | null }
  | { type: 'SELECT_ELEMENT'; rungId: string; elementId: string; additive?: boolean }
  | { type: 'SELECT_BRANCH'; rungId: string; branchId: string | null }
  | { type: 'CLEAR_SELECTION' }
  | { type: 'SET_CONTEXT_MENU'; menu: ContextMenuState | null }
  | { type: 'SET_ZOOM'; zoom: number }
  | { type: 'SET_PAN'; panX: number; panY: number }
  | { type: 'SET_VIEWPORT_TRANSFORM'; zoom: number; panX: number; panY: number }
  | { type: 'SET_THEME'; theme: LadderRenderThemeName }
  | { type: 'TOGGLE_GRID' }
  | { type: 'TOGGLE_DEVICE_LABELS' }
  | { type: 'TOGGLE_COMMENTS' }
  | { type: 'SET_LEFT_TAB'; tab: EditorLeftTab }
  | { type: 'SET_BOTTOM_TAB'; tab: EditorBottomTab }
  | { type: 'TOGGLE_LEFT_PANEL'; isNarrowOverlay?: boolean }
  | { type: 'TOGGLE_RIGHT_PANEL'; isNarrowOverlay?: boolean }
  | { type: 'TOGGLE_BOTTOM_PANEL' }
  | { type: 'SET_EDITOR_LEFT_WIDTH'; width: number }
  | { type: 'SET_EDITOR_RIGHT_WIDTH'; width: number }
  | { type: 'SET_EDITOR_BOTTOM_HEIGHT'; height: number }
  | { type: 'APPLY_EDITOR_PRESET'; preset: EditorPreset }
  | { type: 'TOGGLE_EDITOR_FOCUS_MODE' }
  | { type: 'EXIT_EDITOR_FOCUS_MODE' }
  | { type: 'RECONCILE_EDITOR_VIEWPORT'; prevWidth: number; nextWidth: number }
  | { type: 'RESET_EDITOR_LAYOUT'; viewportWidth?: number }
  | { type: 'CLEAR_BANNER' }
  | { type: 'CANCEL_OPERATION' }
  | { type: 'START_DRAG_CATALOGUE'; itemId: string }
  | { type: 'END_DRAG_CATALOGUE' }
  | {
      type: 'CREATE_RUNG';
      afterRungId?: string | null;
      label?: string;
      comment?: string;
      empty?: boolean;
    }
  | { type: 'DELETE_RUNG'; rungId: string }
  | { type: 'DUPLICATE_RUNG'; rungId: string }
  | { type: 'UPDATE_RUNG'; rungId: string; patch: RungPropertyPatch }
  | { type: 'ADD_NETWORK'; programId: string; name: string; description?: string }
  | { type: 'ADD_PROGRAM'; name: string; description?: string }
  | {
      type: 'INSERT_CATALOGUE_ITEM';
      itemId: string;
      rungId?: string | null;
      referenceElementId?: string | null;
      position?: SeriesInsertPosition;
      targetBranchId?: string | null;
      overrides?: { address?: string; symbol?: string; comment?: string };
    }
  | {
      type: 'INSERT_ELEMENT';
      rungId?: string | null;
      element: UniversalLadderElement;
      referenceElementId?: string | null;
      position?: SeriesInsertPosition;
      targetBranchId?: string | null;
    }
  | { type: 'DELETE_SELECTION' }
  | { type: 'DELETE_ELEMENTS'; rungId: string; elementIds: string[] }
  | { type: 'REORDER_ELEMENT'; elementId: string; direction: -1 | 1 }
  | { type: 'UPDATE_ELEMENT'; elementId: string; patch: ElementPropertyPatch }
  | {
      type: 'BEGIN_BRANCH_PREVIEW';
      rungId?: string | null;
      anchorElementId?: string | null;
      splitFromNodeId?: string;
      mergeToNodeId?: string;
      parentBranchId?: string;
      elementSpec?: CatalogueItemSpec;
    }
  | {
      type: 'UPDATE_BRANCH_PREVIEW';
      splitFromNodeId?: string;
      mergeToNodeId?: string;
      elementSpec?: CatalogueItemSpec;
      defaultAddress?: string;
      defaultSymbol?: string;
    }
  | { type: 'COMMIT_BRANCH_PREVIEW' }
  | {
      type: 'CREATE_BRANCH_DIRECT';
      rungId: string;
      splitFromNodeId: string;
      mergeToNodeId: string;
      branchElements: UniversalLadderElement[];
      parentBranchId?: string;
      comment?: string;
    }
  | {
      type: 'UPDATE_BRANCH_ENDPOINTS';
      rungId: string;
      branchId: string;
      splitFromNodeId: string;
      mergeToNodeId: string;
    }
  | {
      type: 'MERGE_BRANCHES';
      rungId: string;
      sourceBranchId: string;
      targetBranchId: string;
    }
  | { type: 'DELETE_BRANCH'; rungId: string; branchId: string }
  | { type: 'COPY_SELECTION' }
  | { type: 'PASTE_CLIPBOARD'; rungId?: string | null }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'JUMP_TO_HISTORY'; snapshotId: string }
  | { type: 'RUN_VALIDATION' }
  | { type: 'FOCUS_LOCATION'; rungId?: string; elementId?: string }
  | { type: 'NAVIGATE_KEY'; direction: 'left' | 'right' | 'up' | 'down' }
  | { type: 'MARK_SAVED'; savedAt: string; message?: string }
  | {
      type: 'LOAD_PROJECT';
      project: PLCProject;
      documentVersion?: string;
      warnings?: string[];
      sourceLabel?: string;
    }
  | {
      type: 'APPLY_AI_PROPOSAL';
      project: PLCProject;
      summary: string;
      warnings?: string[];
    }
  | { type: 'SET_PROJECT_META'; name?: string; description?: string; plcModel?: string }
  | { type: 'LOG_MESSAGE'; level: EditorConsoleEntry['level']; message: string };

function commitDocumentMutation(
  state: EditorState,
  nextDoc: PLCProject,
  label: string,
  nextSelection?: Partial<EditorSelectionState>,
  warnings: string[] = []
): EditorState {
  const snapshot: HistorySnapshot = {
    id: generateStableId('hist'),
    timestamp: new Date().toLocaleTimeString(),
    label,
    document: cloneUniversalProject(state.document),
    selection: {
      ...state.selection,
      selectedElementIds: [...state.selection.selectedElementIds],
    },
  };

  const past = [...state.history.past.slice(-(state.history.maxDepth - 1)), snapshot];
  const validation = validateUniversalProject(nextDoc);

  const mergedSelection: EditorSelectionState = {
    ...state.selection,
    ...nextSelection,
  };

  let log = appendLog(state.consoleLog, 'info', label);
  for (const w of warnings) {
    log = appendLog(log, 'warning', w);
  }

  return {
    ...state,
    document: nextDoc,
    selection: mergedSelection,
    operation: { type: 'idle' },
    history: {
      ...state.history,
      past,
      future: [],
    },
    validation,
    consoleLog: log,
    contextMenu: null,
    dirty: true,
    statusBanner: {
      level: warnings.length > 0 ? 'warning' : 'info',
      text: warnings.length > 0 ? `${label} (${warnings[0]})` : label,
    },
  };
}

function rejectMutation(state: EditorState, message: string): EditorState {
  return {
    ...state,
    consoleLog: appendLog(state.consoleLog, 'error', message),
    statusBanner: { level: 'error', text: message },
  };
}

function resolveActiveTargetIds(state: EditorState): {
  programId: string;
  networkId: string;
  rungId: string | null;
} {
  const prog =
    state.document.programs.find((p) => p.id === state.selection.programId) ??
    state.document.programs[0];
  const net =
    prog?.networks.find((n) => n.id === state.selection.networkId) ?? prog?.networks[0];
  const rung =
    net?.rungs.find((r) => r.id === state.selection.rungId) ?? net?.rungs[0] ?? null;

  return {
    programId: prog?.id ?? '',
    networkId: net?.id ?? '',
    rungId: rung?.id ?? null,
  };
}

/**
 * Pure, predictable state reducer for the Phase 4 Interactive Ladder Editor.
 * The structured PLCProject remains the single authoritative source of truth.
 */
export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'SELECT_NETWORK': {
      const prog = state.document.programs.find((p) => p.id === action.programId);
      const net = prog?.networks.find((n) => n.id === action.networkId);
      const firstRung = net?.rungs[0]?.id ?? null;
      return {
        ...state,
        selection: {
          programId: action.programId,
          networkId: action.networkId,
          rungId: firstRung,
          elementId: null,
          selectedElementIds: [],
          branchId: null,
        },
        operation: { type: 'idle' },
        contextMenu: null,
      };
    }

    case 'SELECT_RUNG': {
      if (!action.rungId) {
        return {
          ...state,
          selection: {
            ...state.selection,
            elementId: null,
            selectedElementIds: [],
            branchId: null,
          },
          contextMenu: null,
        };
      }
      const lookup = findRungInProject(state.document, action.rungId);
      if (!lookup) return state;
      return {
        ...state,
        selection: {
          programId: lookup.programId,
          networkId: lookup.networkId,
          rungId: lookup.rung.id,
          elementId: null,
          selectedElementIds: [],
          branchId: null,
        },
        contextMenu: null,
      };
    }

    case 'SELECT_ELEMENT': {
      const loc = findElementInProject(state.document, action.elementId);
      if (!loc) return state;
      const sameRung = state.selection.rungId === loc.rung.id;
      let nextIds: string[];
      if (action.additive && sameRung) {
        if (state.selection.selectedElementIds.includes(action.elementId)) {
          nextIds = state.selection.selectedElementIds.filter((id) => id !== action.elementId);
        } else {
          nextIds = [...state.selection.selectedElementIds, action.elementId];
        }
      } else {
        nextIds = [action.elementId];
      }
      const primaryId = nextIds.length > 0 ? nextIds[nextIds.length - 1] : null;
      return {
        ...state,
        selection: {
          programId: loc.programId,
          networkId: loc.networkId,
          rungId: loc.rung.id,
          elementId: primaryId,
          selectedElementIds: nextIds,
          branchId: loc.branch?.id ?? null,
        },
        contextMenu: null,
      };
    }

    case 'SELECT_BRANCH': {
      const lookup = findRungInProject(state.document, action.rungId);
      if (!lookup) return state;
      return {
        ...state,
        selection: {
          programId: lookup.programId,
          networkId: lookup.networkId,
          rungId: lookup.rung.id,
          elementId: null,
          selectedElementIds: [],
          branchId: action.branchId,
        },
        contextMenu: null,
      };
    }

    case 'CLEAR_SELECTION':
      return {
        ...state,
        selection: {
          ...state.selection,
          elementId: null,
          selectedElementIds: [],
          branchId: null,
        },
        contextMenu: null,
      };

    case 'SET_CONTEXT_MENU':
      return { ...state, contextMenu: action.menu };

    case 'SET_ZOOM': {
      const clamped = Math.min(2.0, Math.max(0.35, Number(action.zoom.toFixed(2))));
      return {
        ...state,
        viewport: { ...state.viewport, zoom: clamped },
      };
    }

    case 'SET_PAN':
      return {
        ...state,
        viewport: { ...state.viewport, panX: action.panX, panY: action.panY },
      };

    case 'SET_VIEWPORT_TRANSFORM':
      return {
        ...state,
        viewport: {
          ...state.viewport,
          zoom: Math.min(2.0, Math.max(0.35, Number(action.zoom.toFixed(3)))),
          panX: action.panX,
          panY: action.panY,
        },
      };

    case 'SET_THEME':
      return {
        ...state,
        viewport: { ...state.viewport, theme: action.theme },
      };

    case 'TOGGLE_GRID':
      return {
        ...state,
        viewport: { ...state.viewport, showGrid: !state.viewport.showGrid },
      };

    case 'TOGGLE_DEVICE_LABELS':
      return {
        ...state,
        viewport: { ...state.viewport, showDeviceLabels: !state.viewport.showDeviceLabels },
      };

    case 'TOGGLE_COMMENTS':
      return {
        ...state,
        viewport: { ...state.viewport, showComments: !state.viewport.showComments },
      };

    case 'SET_LEFT_TAB': {
      const nextLayout = { ...state.layout, leftOpen: true };
      persistEditorLayout(nextLayout);
      return {
        ...state,
        layout: nextLayout,
        panels: { ...state.panels, leftTab: action.tab, leftOpen: true },
      };
    }

    case 'SET_BOTTOM_TAB': {
      const nextLayout = { ...state.layout, bottomOpen: true };
      persistEditorLayout(nextLayout);
      return {
        ...state,
        layout: nextLayout,
        panels: { ...state.panels, bottomTab: action.tab, bottomOpen: true },
      };
    }

    case 'TOGGLE_LEFT_PANEL': {
      const nextLayout = toggleEditorPanelInLayout(state.layout, 'left', Boolean(action.isNarrowOverlay));
      persistEditorLayout(nextLayout);
      return {
        ...state,
        layout: nextLayout,
        panels: {
          ...state.panels,
          leftOpen: nextLayout.leftOpen,
          rightOpen: nextLayout.rightOpen,
        },
      };
    }

    case 'TOGGLE_RIGHT_PANEL': {
      const nextLayout = toggleEditorPanelInLayout(state.layout, 'right', Boolean(action.isNarrowOverlay));
      persistEditorLayout(nextLayout);
      return {
        ...state,
        layout: nextLayout,
        panels: {
          ...state.panels,
          rightOpen: nextLayout.rightOpen,
          leftOpen: nextLayout.leftOpen,
        },
      };
    }

    case 'TOGGLE_BOTTOM_PANEL': {
      const nextLayout = toggleEditorPanelInLayout(state.layout, 'bottom', false);
      persistEditorLayout(nextLayout);
      return {
        ...state,
        layout: nextLayout,
        panels: { ...state.panels, bottomOpen: nextLayout.bottomOpen },
      };
    }

    case 'SET_EDITOR_LEFT_WIDTH': {
      const nextLayout = { ...state.layout, leftWidth: clampEditorLeftWidth(action.width) };
      persistEditorLayout(nextLayout);
      return { ...state, layout: nextLayout };
    }

    case 'SET_EDITOR_RIGHT_WIDTH': {
      const nextLayout = { ...state.layout, rightWidth: clampEditorRightWidth(action.width) };
      persistEditorLayout(nextLayout);
      return { ...state, layout: nextLayout };
    }

    case 'SET_EDITOR_BOTTOM_HEIGHT': {
      const nextLayout = { ...state.layout, bottomHeight: clampEditorBottomHeight(action.height) };
      persistEditorLayout(nextLayout);
      return { ...state, layout: nextLayout };
    }

    case 'APPLY_EDITOR_PRESET': {
      const applied = applyEditorPreset(state.layout, action.preset);
      persistEditorLayout(applied.layout);
      return {
        ...state,
        layout: applied.layout,
        panels: {
          ...state.panels,
          leftOpen: applied.layout.leftOpen,
          rightOpen: applied.layout.rightOpen,
          bottomOpen: applied.layout.bottomOpen,
          leftTab: applied.leftTab ?? state.panels.leftTab,
          bottomTab: applied.bottomTab ?? state.panels.bottomTab,
        },
      };
    }

    case 'TOGGLE_EDITOR_FOCUS_MODE': {
      const nextLayout = toggleEditorFocusLayout(state.layout);
      persistEditorLayout(nextLayout);
      return {
        ...state,
        layout: nextLayout,
        panels: {
          ...state.panels,
          leftOpen: nextLayout.leftOpen,
          rightOpen: nextLayout.rightOpen,
          bottomOpen: nextLayout.bottomOpen,
        },
      };
    }

    case 'EXIT_EDITOR_FOCUS_MODE': {
      if (state.layout.preset !== 'focus') return state;
      const nextLayout = toggleEditorFocusLayout(state.layout);
      persistEditorLayout(nextLayout);
      return {
        ...state,
        layout: nextLayout,
        panels: {
          ...state.panels,
          leftOpen: nextLayout.leftOpen,
          rightOpen: nextLayout.rightOpen,
          bottomOpen: nextLayout.bottomOpen,
        },
      };
    }

    case 'RECONCILE_EDITOR_VIEWPORT': {
      const nextLayout = reconcileEditorLayoutForViewport(
        state.layout,
        action.prevWidth,
        action.nextWidth
      );
      if (nextLayout === state.layout) return state;
      persistEditorLayout(nextLayout);
      return {
        ...state,
        layout: nextLayout,
        panels: {
          ...state.panels,
          leftOpen: nextLayout.leftOpen,
          rightOpen: nextLayout.rightOpen,
          bottomOpen: nextLayout.bottomOpen,
        },
      };
    }

    case 'RESET_EDITOR_LAYOUT': {
      const vw = action.viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1440);
      const nextLayout = createDefaultEditorLayout(vw);
      persistEditorLayout(nextLayout);
      return {
        ...state,
        layout: nextLayout,
        viewport: { ...state.viewport, zoom: 1, panX: 18, panY: 18 },
        panels: {
          ...state.panels,
          leftOpen: nextLayout.leftOpen,
          rightOpen: nextLayout.rightOpen,
          bottomOpen: nextLayout.bottomOpen,
        },
      };
    }

    case 'CLEAR_BANNER':
      return { ...state, statusBanner: null };

    case 'CANCEL_OPERATION':
      return {
        ...state,
        operation: { type: 'idle' },
        contextMenu: null,
      };

    case 'START_DRAG_CATALOGUE':
      return {
        ...state,
        operation: { type: 'dragging-catalogue', itemId: action.itemId },
      };

    case 'END_DRAG_CATALOGUE':
      return state.operation.type === 'dragging-catalogue'
        ? { ...state, operation: { type: 'idle' } }
        : state;

    case 'CREATE_RUNG': {
      const target = resolveActiveTargetIds(state);
      const res = createNewRungInNetwork(state.document, target.programId, target.networkId, {
        afterRungId: action.afterRungId ?? target.rungId,
        label: action.label,
        comment: action.comment,
        empty: action.empty,
      });
      if (!res.ok) return rejectMutation(state, res.error ?? 'Could not create rung.');
      return commitDocumentMutation(
        state,
        res.project,
        `Created new rung (${action.label ?? 'Control Rung'}).`,
        {
          rungId: res.changedRungId ?? target.rungId,
          elementId: res.changedElementId ?? null,
          selectedElementIds: res.changedElementId ? [res.changedElementId] : [],
          branchId: null,
        },
        res.warnings
      );
    }

    case 'DELETE_RUNG': {
      const res = deleteRungFromNetwork(state.document, action.rungId);
      if (!res.ok) return rejectMutation(state, res.error ?? 'Could not delete rung.');
      return commitDocumentMutation(
        state,
        res.project,
        'Deleted rung.',
        {
          rungId: res.changedRungId ?? null,
          elementId: null,
          selectedElementIds: [],
          branchId: null,
        },
        res.warnings
      );
    }

    case 'DUPLICATE_RUNG': {
      const res = duplicateRungInNetwork(state.document, action.rungId);
      if (!res.ok) return rejectMutation(state, res.error ?? 'Could not duplicate rung.');
      return commitDocumentMutation(
        state,
        res.project,
        'Duplicated rung.',
        {
          rungId: res.changedRungId ?? state.selection.rungId,
          elementId: null,
          selectedElementIds: [],
          branchId: null,
        },
        res.warnings
      );
    }

    case 'UPDATE_RUNG': {
      const res = updateRungProperties(state.document, action.rungId, action.patch);
      if (!res.ok) return rejectMutation(state, res.error ?? 'Could not update rung.');
      const desc =
        action.patch.enabled !== undefined
          ? `${action.patch.enabled ? 'Enabled' : 'Disabled'} rung.`
          : 'Updated rung metadata.';
      return commitDocumentMutation(state, res.project, desc, {}, res.warnings);
    }

    case 'ADD_NETWORK': {
      const res = addNetworkToProgram(
        state.document,
        action.programId,
        action.name,
        action.description
      );
      if (!res.ok) return rejectMutation(state, res.error ?? 'Could not add network.');
      const prog = res.project.programs.find((p) => p.id === action.programId);
      const addedNet = prog?.networks[prog.networks.length - 1];
      return commitDocumentMutation(
        state,
        res.project,
        `Created network "${addedNet?.name ?? action.name}".`,
        {
          programId: action.programId,
          networkId: addedNet?.id ?? state.selection.networkId,
          rungId: res.changedRungId ?? null,
          elementId: null,
          selectedElementIds: [],
          branchId: null,
        }
      );
    }

    case 'ADD_PROGRAM': {
      const res = addProgramToProject(state.document, action.name, action.description);
      if (!res.ok) return rejectMutation(state, res.error ?? 'Could not add program.');
      const addedProg = res.project.programs[res.project.programs.length - 1];
      const addedNet = addedProg?.networks[0];
      return commitDocumentMutation(
        state,
        res.project,
        `Created program "${addedProg?.name ?? action.name}".`,
        {
          programId: addedProg?.id ?? null,
          networkId: addedNet?.id ?? null,
          rungId: res.changedRungId ?? null,
          elementId: null,
          selectedElementIds: [],
          branchId: null,
        }
      );
    }

    case 'INSERT_CATALOGUE_ITEM': {
      const spec = findCatalogueItem(action.itemId);
      if (!spec) {
        return rejectMutation(state, `Unknown instruction catalogue item "${action.itemId}".`);
      }
      const target = resolveActiveTargetIds(state);
      const targetRungId = action.rungId ?? target.rungId;
      if (!targetRungId) {
        return rejectMutation(state, 'Create or select a rung before inserting elements.');
      }

      const element = createElementFromCatalogue(spec, state.document, action.overrides);
      const res = insertElementIntoRung(state.document, targetRungId, element, {
        referenceElementId:
          action.referenceElementId !== undefined
            ? action.referenceElementId
            : state.selection.elementId,
        position: action.position ?? 'after',
        targetBranchId:
          action.targetBranchId !== undefined
            ? action.targetBranchId
            : state.selection.branchId,
      });
      if (!res.ok) return rejectMutation(state, res.error ?? 'Insert failed.');

      const insertedLoc = res.changedElementId
        ? findElementInProject(res.project, res.changedElementId)
        : null;

      return commitDocumentMutation(
        state,
        res.project,
        `Inserted ${spec.label} (${element.device.address}).`,
        {
          rungId: targetRungId,
          elementId: res.changedElementId ?? null,
          selectedElementIds: res.changedElementId ? [res.changedElementId] : [],
          branchId: insertedLoc?.branch?.id ?? null,
        },
        res.warnings
      );
    }

    case 'INSERT_ELEMENT': {
      const target = resolveActiveTargetIds(state);
      const targetRungId = action.rungId ?? target.rungId;
      if (!targetRungId) {
        return rejectMutation(state, 'Select a rung before inserting elements.');
      }
      const res = insertElementIntoRung(state.document, targetRungId, action.element, {
        referenceElementId:
          action.referenceElementId !== undefined
            ? action.referenceElementId
            : state.selection.elementId,
        position: action.position ?? 'after',
        targetBranchId: action.targetBranchId,
      });
      if (!res.ok) return rejectMutation(state, res.error ?? 'Insert failed.');
      return commitDocumentMutation(
        state,
        res.project,
        `Inserted ${action.element.kind} (${action.element.device.address}).`,
        {
          rungId: targetRungId,
          elementId: res.changedElementId ?? null,
          selectedElementIds: res.changedElementId ? [res.changedElementId] : [],
        },
        res.warnings
      );
    }

    case 'DELETE_SELECTION': {
      const { rungId, selectedElementIds, elementId, branchId } = state.selection;
      if (!rungId) return state;
      const idsToDelete =
        selectedElementIds.length > 0
          ? selectedElementIds
          : elementId
            ? [elementId]
            : [];

      if (idsToDelete.length > 0) {
        const res = deleteElementsFromRung(state.document, rungId, idsToDelete);
        if (!res.ok) return rejectMutation(state, res.error ?? 'Delete failed.');
        return commitDocumentMutation(
          state,
          res.project,
          `Deleted ${idsToDelete.length} selected element(s).`,
          {
            rungId,
            elementId: null,
            selectedElementIds: [],
            branchId: null,
          },
          res.warnings
        );
      }

      if (branchId) {
        const res = deleteBranchFromRung(state.document, rungId, branchId);
        if (!res.ok) return rejectMutation(state, res.error ?? 'Could not delete branch.');
        return commitDocumentMutation(
          state,
          res.project,
          'Deleted parallel branch.',
          { rungId, branchId: null },
          res.warnings
        );
      }

      return state;
    }

    case 'DELETE_ELEMENTS': {
      const res = deleteElementsFromRung(state.document, action.rungId, action.elementIds);
      if (!res.ok) return rejectMutation(state, res.error ?? 'Delete failed.');
      return commitDocumentMutation(
        state,
        res.project,
        `Deleted ${action.elementIds.length} element(s).`,
        {
          rungId: action.rungId,
          elementId: null,
          selectedElementIds: [],
          branchId: null,
        },
        res.warnings
      );
    }

    case 'REORDER_ELEMENT': {
      const res = reorderElementInRung(state.document, action.elementId, action.direction);
      if (!res.ok) return rejectMutation(state, res.error ?? 'Reorder blocked.');
      return commitDocumentMutation(
        state,
        res.project,
        `Moved element ${action.direction < 0 ? 'earlier' : 'later'} in sequence.`,
        {
          rungId: res.changedRungId ?? state.selection.rungId,
          elementId: action.elementId,
          selectedElementIds: [action.elementId],
        },
        res.warnings
      );
    }

    case 'UPDATE_ELEMENT': {
      const res = updateElementProperties(state.document, action.elementId, action.patch);
      if (!res.ok) return rejectMutation(state, res.error ?? 'Invalid property update.');
      const loc = findElementInProject(res.project, action.elementId);
      const targetAddr = loc?.element.device.address ?? action.elementId;
      return commitDocumentMutation(
        state,
        res.project,
        `Updated element ${targetAddr}.`,
        {
          rungId: res.changedRungId ?? state.selection.rungId,
          elementId: action.elementId,
          selectedElementIds: [action.elementId],
        },
        res.warnings
      );
    }

    case 'BEGIN_BRANCH_PREVIEW': {
      const target = resolveActiveTargetIds(state);
      const rungId = action.rungId ?? target.rungId;
      if (!rungId) {
        return rejectMutation(state, 'Select a rung before creating a parallel branch.');
      }
      const preview = computeBranchPreview(state.document, rungId, {
        anchorElementId: action.anchorElementId ?? state.selection.elementId,
        splitFromNodeId: action.splitFromNodeId,
        mergeToNodeId: action.mergeToNodeId,
        parentBranchId: action.parentBranchId,
        elementSpec: action.elementSpec,
      });
      if (!preview) {
        return rejectMutation(state, 'Unable to compute parallel branch preview for this rung.');
      }
      return {
        ...state,
        selection: {
          ...state.selection,
          rungId,
        },
        operation: { type: 'branch-preview', preview },
        contextMenu: null,
        statusBanner: {
          level: preview.valid ? 'info' : 'warning',
          text: preview.valid
            ? `Branch Preview: ${preview.splitLabel} → ${preview.mergeLabel}. Confirm to commit or press Escape to cancel.`
            : preview.validationMessage ?? 'Adjust branch split/merge anchors before committing.',
        },
      };
    }

    case 'UPDATE_BRANCH_PREVIEW': {
      if (state.operation.type !== 'branch-preview') return state;
      const curr = state.operation.preview;
      const recomputed = computeBranchPreview(state.document, curr.rungId, {
        splitFromNodeId: action.splitFromNodeId ?? curr.splitFromNodeId,
        mergeToNodeId: action.mergeToNodeId ?? curr.mergeToNodeId,
        parentBranchId: curr.parentBranchId,
        elementSpec: action.elementSpec ?? curr.elementSpec,
      });
      if (!recomputed) return state;
      const mergedPreview: BranchPreviewSpec = {
        ...recomputed,
        defaultAddress:
          action.defaultAddress !== undefined ? action.defaultAddress : curr.defaultAddress,
        defaultSymbol:
          action.defaultSymbol !== undefined ? action.defaultSymbol : curr.defaultSymbol,
      };
      return {
        ...state,
        operation: { type: 'branch-preview', preview: mergedPreview },
      };
    }

    case 'COMMIT_BRANCH_PREVIEW': {
      if (state.operation.type !== 'branch-preview') return state;
      const preview = state.operation.preview;
      const branchElement = createElementFromCatalogue(preview.elementSpec, state.document, {
        address: preview.defaultAddress.trim() || undefined,
        symbol: preview.defaultSymbol.trim() || undefined,
      });
      const res = createParallelBranchOnRung(state.document, preview.rungId, {
        splitFromNodeId: preview.splitFromNodeId,
        mergeToNodeId: preview.mergeToNodeId,
        parentBranchId: preview.parentBranchId,
        branchElements: [branchElement],
        comment: `Parallel branch (${preview.splitLabel} -> ${preview.mergeLabel})`,
      });
      if (!res.ok) return rejectMutation(state, res.error ?? 'Could not create parallel branch.');
      return commitDocumentMutation(
        state,
        res.project,
        `Created parallel OR branch with ${branchElement.device.address}.`,
        {
          rungId: preview.rungId,
          elementId: res.changedElementId ?? null,
          selectedElementIds: res.changedElementId ? [res.changedElementId] : [],
          branchId: res.changedBranchId ?? null,
        },
        res.warnings
      );
    }

    case 'CREATE_BRANCH_DIRECT': {
      const res = createParallelBranchOnRung(state.document, action.rungId, {
        splitFromNodeId: action.splitFromNodeId,
        mergeToNodeId: action.mergeToNodeId,
        branchElements: action.branchElements,
        parentBranchId: action.parentBranchId,
        comment: action.comment,
      });
      if (!res.ok) return rejectMutation(state, res.error ?? 'Could not create parallel branch.');
      return commitDocumentMutation(
        state,
        res.project,
        `Created parallel OR branch (${action.branchElements[0]?.device.address ?? 'branch'}).`,
        {
          rungId: action.rungId,
          elementId: res.changedElementId ?? null,
          selectedElementIds: res.changedElementId ? [res.changedElementId] : [],
          branchId: res.changedBranchId ?? null,
        },
        res.warnings
      );
    }

    case 'UPDATE_BRANCH_ENDPOINTS': {
      const res = updateBranchEndpoints(
        state.document,
        action.rungId,
        action.branchId,
        action.splitFromNodeId,
        action.mergeToNodeId
      );
      if (!res.ok) return rejectMutation(state, res.error ?? 'Could not update branch endpoints.');
      return commitDocumentMutation(
        state,
        res.project,
        'Updated parallel branch split/merge connections.',
        { rungId: action.rungId, branchId: action.branchId },
        res.warnings
      );
    }

    case 'MERGE_BRANCHES': {
      const res = mergeBranchesOnRung(
        state.document,
        action.rungId,
        action.sourceBranchId,
        action.targetBranchId
      );
      if (!res.ok) return rejectMutation(state, res.error ?? 'Could not merge branches.');
      return commitDocumentMutation(
        state,
        res.project,
        'Merged parallel branch junction.',
        { rungId: action.rungId, branchId: action.sourceBranchId },
        res.warnings
      );
    }

    case 'DELETE_BRANCH': {
      const res = deleteBranchFromRung(state.document, action.rungId, action.branchId);
      if (!res.ok) return rejectMutation(state, res.error ?? 'Could not delete branch.');
      return commitDocumentMutation(
        state,
        res.project,
        'Deleted parallel branch.',
        {
          rungId: action.rungId,
          elementId: null,
          selectedElementIds: [],
          branchId: null,
        },
        res.warnings
      );
    }

    case 'COPY_SELECTION': {
      const { rungId, selectedElementIds, elementId } = state.selection;
      if (!rungId) return state;
      const lookup = findRungInProject(state.document, rungId);
      if (!lookup) return state;
      const ids =
        selectedElementIds.length > 0
          ? selectedElementIds
          : elementId
            ? [elementId]
            : [];
      if (ids.length === 0) return state;

      const elements = ids
        .map((id) => lookup.rung.elements.find((e) => e.id === id))
        .filter((e): e is UniversalLadderElement => Boolean(e))
        .map((e) => JSON.parse(JSON.stringify(e)) as UniversalLadderElement);

      if (elements.length === 0) return state;
      return {
        ...state,
        clipboard: {
          sourceRungId: rungId,
          elements,
          copiedAt: new Date().toISOString(),
        },
        consoleLog: appendLog(
          state.consoleLog,
          'info',
          `Copied ${elements.length} element(s) to clipboard.`
        ),
        statusBanner: {
          level: 'info',
          text: `Copied ${elements.length} element(s). Press Ctrl+V to paste.`,
        },
      };
    }

    case 'PASTE_CLIPBOARD': {
      if (!state.clipboard || state.clipboard.elements.length === 0) {
        return rejectMutation(state, 'Clipboard is empty. Select and copy an element first.');
      }
      const target = resolveActiveTargetIds(state);
      const targetRungId = action.rungId ?? target.rungId;
      if (!targetRungId) {
        return rejectMutation(state, 'Select a rung before pasting.');
      }
      const res = pasteElementsIntoRung(
        state.document,
        targetRungId,
        state.clipboard.elements,
        state.selection.elementId
      );
      if (!res.ok) return rejectMutation(state, res.error ?? 'Paste failed.');
      return commitDocumentMutation(
        state,
        res.project,
        `Pasted ${state.clipboard.elements.length} element(s) into rung.`,
        {
          rungId: targetRungId,
          elementId: res.changedElementId ?? null,
          selectedElementIds: res.changedElementId ? [res.changedElementId] : [],
        },
        res.warnings
      );
    }

    case 'UNDO': {
      if (state.history.past.length === 0) return state;
      const previous = state.history.past[state.history.past.length - 1];
      const currentSnap: HistorySnapshot = {
        id: generateStableId('hist'),
        timestamp: new Date().toLocaleTimeString(),
        label: previous.label,
        document: cloneUniversalProject(state.document),
        selection: {
          ...state.selection,
          selectedElementIds: [...state.selection.selectedElementIds],
        },
      };
      const restoredDoc = cloneUniversalProject(previous.document);
      const validation = validateUniversalProject(restoredDoc);
      return {
        ...state,
        document: restoredDoc,
        selection: {
          ...previous.selection,
          selectedElementIds: [...previous.selection.selectedElementIds],
        },
        operation: { type: 'idle' },
        contextMenu: null,
        history: {
          ...state.history,
          past: state.history.past.slice(0, -1),
          future: [currentSnap, ...state.history.future],
        },
        validation,
        dirty: true,
        consoleLog: appendLog(state.consoleLog, 'info', `Undo: ${previous.label}`),
        statusBanner: { level: 'info', text: `Undid: ${previous.label}` },
      };
    }

    case 'REDO': {
      if (state.history.future.length === 0) return state;
      const nextSnap = state.history.future[0];
      const currentSnap: HistorySnapshot = {
        id: generateStableId('hist'),
        timestamp: new Date().toLocaleTimeString(),
        label: nextSnap.label,
        document: cloneUniversalProject(state.document),
        selection: {
          ...state.selection,
          selectedElementIds: [...state.selection.selectedElementIds],
        },
      };
      const restoredDoc = cloneUniversalProject(nextSnap.document);
      const validation = validateUniversalProject(restoredDoc);
      return {
        ...state,
        document: restoredDoc,
        selection: {
          ...nextSnap.selection,
          selectedElementIds: [...nextSnap.selection.selectedElementIds],
        },
        operation: { type: 'idle' },
        contextMenu: null,
        history: {
          ...state.history,
          past: [...state.history.past, currentSnap],
          future: state.history.future.slice(1),
        },
        validation,
        dirty: true,
        consoleLog: appendLog(state.consoleLog, 'info', `Redo: ${nextSnap.label}`),
        statusBanner: { level: 'info', text: `Redid: ${nextSnap.label}` },
      };
    }

    case 'JUMP_TO_HISTORY': {
      const idx = state.history.past.findIndex((h) => h.id === action.snapshotId);
      if (idx < 0) return state;
      const targetSnap = state.history.past[idx];
      const movedToFuture: HistorySnapshot[] = [
        ...state.history.past.slice(idx + 1),
        {
          id: generateStableId('hist'),
          timestamp: new Date().toLocaleTimeString(),
          label: 'State before history restore',
          document: cloneUniversalProject(state.document),
          selection: {
            ...state.selection,
            selectedElementIds: [...state.selection.selectedElementIds],
          },
        },
      ];
      const restoredDoc = cloneUniversalProject(targetSnap.document);
      return {
        ...state,
        document: restoredDoc,
        selection: {
          ...targetSnap.selection,
          selectedElementIds: [...targetSnap.selection.selectedElementIds],
        },
        operation: { type: 'idle' },
        history: {
          ...state.history,
          past: state.history.past.slice(0, idx),
          future: [...movedToFuture, ...state.history.future],
        },
        validation: validateUniversalProject(restoredDoc),
        dirty: true,
        consoleLog: appendLog(state.consoleLog, 'info', `Restored history state before "${targetSnap.label}".`),
        statusBanner: { level: 'info', text: `Restored earlier document state.` },
      };
    }

    case 'RUN_VALIDATION': {
      const validation = validateUniversalProject(state.document);
      const msg = `Validation completed: ${validation.errorCount} error(s), ${validation.warningCount} warning(s), ${validation.infoCount} info.`;
      return {
        ...state,
        validation,
        panels: { ...state.panels, bottomOpen: true, bottomTab: 'validation' },
        consoleLog: appendLog(
          state.consoleLog,
          validation.errorCount > 0 ? 'error' : validation.warningCount > 0 ? 'warning' : 'success',
          msg
        ),
        statusBanner: {
          level: validation.errorCount > 0 ? 'error' : 'success',
          text: msg,
        },
      };
    }

    case 'FOCUS_LOCATION': {
      if (action.elementId) {
        const loc = findElementInProject(state.document, action.elementId);
        if (loc) {
          return {
            ...state,
            selection: {
              programId: loc.programId,
              networkId: loc.networkId,
              rungId: loc.rung.id,
              elementId: loc.element.id,
              selectedElementIds: [loc.element.id],
              branchId: loc.branch?.id ?? null,
            },
            contextMenu: null,
          };
        }
      }
      if (action.rungId) {
        const lookup = findRungInProject(state.document, action.rungId);
        if (lookup) {
          return {
            ...state,
            selection: {
              programId: lookup.programId,
              networkId: lookup.networkId,
              rungId: lookup.rung.id,
              elementId: null,
              selectedElementIds: [],
              branchId: null,
            },
            contextMenu: null,
          };
        }
      }
      return state;
    }

    case 'NAVIGATE_KEY': {
      const target = resolveActiveTargetIds(state);
      const prog = state.document.programs.find((p) => p.id === target.programId);
      const net = prog?.networks.find((n) => n.id === target.networkId);
      if (!net || net.rungs.length === 0) return state;

      const rungIdx = Math.max(
        0,
        net.rungs.findIndex((r) => r.id === target.rungId)
      );
      const rung = net.rungs[rungIdx];

      if (action.direction === 'up' || action.direction === 'down') {
        const nextIdx =
          action.direction === 'up'
            ? Math.max(0, rungIdx - 1)
            : Math.min(net.rungs.length - 1, rungIdx + 1);
        const nextRung = net.rungs[nextIdx];
        return {
          ...state,
          selection: {
            ...state.selection,
            rungId: nextRung.id,
            elementId: nextRung.elements[0]?.id ?? null,
            selectedElementIds: nextRung.elements[0] ? [nextRung.elements[0].id] : [],
            branchId: null,
          },
        };
      }

      // Left / right across ordered elements in the active rung
      const orderedIds = rung.elements.map((e) => e.id);
      if (orderedIds.length === 0) return state;
      const curIdx = state.selection.elementId
        ? orderedIds.indexOf(state.selection.elementId)
        : -1;
      const nextElIdx =
        curIdx < 0
          ? 0
          : action.direction === 'left'
            ? Math.max(0, curIdx - 1)
            : Math.min(orderedIds.length - 1, curIdx + 1);
      const nextElId = orderedIds[nextElIdx];
      const loc = findElementInProject(state.document, nextElId);
      return {
        ...state,
        selection: {
          ...state.selection,
          rungId: rung.id,
          elementId: nextElId,
          selectedElementIds: [nextElId],
          branchId: loc?.branch?.id ?? null,
        },
      };
    }

    case 'MARK_SAVED': {
      const msg = action.message ?? `Saved project "${state.document.name}".`;
      return {
        ...state,
        dirty: false,
        lastSavedAt: action.savedAt,
        consoleLog: appendLog(state.consoleLog, 'success', msg),
        statusBanner: { level: 'success', text: msg },
      };
    }

    case 'LOAD_PROJECT': {
      const loaded = cloneUniversalProject(action.project);
      const selection = defaultSelectionForProject(loaded);
      const validation = validateUniversalProject(loaded);
      const warnings = action.warnings ?? [];
      let log = appendLog(
        state.consoleLog,
        'success',
        `Opened project "${loaded.name}"${action.sourceLabel ? ` (${action.sourceLabel})` : ''}.`
      );
      for (const w of warnings) {
        log = appendLog(log, 'warning', w);
      }
      return {
        ...state,
        document: loaded,
        documentVersion: action.documentVersion ?? '1.0.0',
        selection,
        operation: { type: 'idle' },
        history: { past: [], future: [], maxDepth: state.history.maxDepth },
        validation,
        contextMenu: null,
        dirty: false,
        consoleLog: log,
        statusBanner: {
          level: warnings.length > 0 ? 'warning' : 'success',
          text:
            warnings.length > 0
              ? `Opened "${loaded.name}" with note: ${warnings[0]}`
              : `Opened project "${loaded.name}".`,
        },
      };
    }

    case 'APPLY_AI_PROPOSAL': {
      const nextDoc = cloneUniversalProject(action.project);
      nextDoc.updatedAt = new Date().toISOString();
      const prog =
        nextDoc.programs.find((p) => p.id === state.selection.programId) ?? nextDoc.programs[0];
      const net =
        prog?.networks.find((n) => n.id === state.selection.networkId) ?? prog?.networks[0];
      const existingRung = net?.rungs.find((r) => r.id === state.selection.rungId);
      const nextRung = existingRung ?? net?.rungs[net.rungs.length - 1] ?? null;

      return commitDocumentMutation(
        state,
        nextDoc,
        `AI Edit: ${action.summary}`,
        {
          programId: prog?.id ?? null,
          networkId: net?.id ?? null,
          rungId: nextRung?.id ?? null,
          elementId: null,
          selectedElementIds: [],
          branchId: null,
        },
        action.warnings ?? []
      );
    }

    case 'SET_PROJECT_META': {
      const next = cloneUniversalProject(state.document);
      if (action.name !== undefined) {
        if (!action.name.trim()) {
          return rejectMutation(state, 'Project name cannot be empty.');
        }
        next.name = action.name.trim();
      }
      if (action.description !== undefined) {
        next.description = action.description;
      }
      if (action.plcModel !== undefined) {
        next.plcModel = action.plcModel.trim() || 'GENERIC_IEC_61131_3';
      }
      next.updatedAt = new Date().toISOString();
      return commitDocumentMutation(state, next, `Updated project metadata (${next.name}).`);
    }

    case 'LOG_MESSAGE':
      return {
        ...state,
        consoleLog: appendLog(state.consoleLog, action.level, action.message),
        statusBanner: { level: action.level, text: action.message },
      };

    default:
      return state;
  }
}
