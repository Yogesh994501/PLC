import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type {
  PLCProject,
  StructuralValidationIssue,
  StructuralValidationResult,
} from '../../../shared-types/src/index.ts';
import {
  computeFitToContentTransform,
  type NetworkLayout,
} from '../../../ladder-renderer/src/index.ts';
import {
  PLCSimulatorEngine,
  SIMULATION_SCENARIOS,
  type SimulatorSnapshot,
  type SimulatorSpeedMultiplier,
} from '../../../plc-simulator/src/index.ts';
import { validateFX5UProject } from '../../../../manufacturers/mitsubishi/index.ts';
import { ResizeHandle } from '../../../../src/components/ResizeHandle.tsx';
import {
  computeEffectiveEditorDockedWidths,
  EDITOR_PANEL_BOUNDS,
} from '../editorLayout.ts';
import { findElementInProject } from '../operations.ts';
import { isEditableElement, resolveEditorShortcut } from '../shortcuts.ts';
import { createInitialEditorState, editorReducer } from '../store.ts';
import { LocalStorageProjectAdapter } from '../storage.ts';
import type { ProjectStorageAdapter, SavedProjectRecord } from '../types.ts';
import { EditorBottomPanel } from './EditorBottomPanel.tsx';
import { EditorCanvas } from './EditorCanvas.tsx';
import { EditorToolbar } from './EditorToolbar.tsx';
import { InstructionListView } from './InstructionListView.tsx';
import { ProjectExplorerSidebar } from './ProjectExplorerSidebar.tsx';
import { NewProjectModal, OpenProjectModal } from './ProjectModals.tsx';
import { PropertiesInspector } from './PropertiesInspector.tsx';

const EditorAIAssistantPanel = React.lazy(() =>
  import('./EditorAIAssistantPanel.tsx').then((m) => ({ default: m.EditorAIAssistantPanel }))
);
const Fx5uExportModal = React.lazy(() =>
  import('./Fx5uExportModal.tsx').then((m) => ({ default: m.Fx5uExportModal }))
);

export interface LadderEditorWorkspaceProps {
  initialProject?: PLCProject;
  storageAdapter?: ProjectStorageAdapter;
  importedProject?: { project: PLCProject; token: number; sourceLabel?: string } | null;
  aiAssistantOpen?: boolean;
  onToggleAiAssistant?: () => void;
  isVisible?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onProjectSaved?: (project: PLCProject) => void;
}

/**
 * Full-screen interactive Universal PLC Ladder Engineering IDE (Phase 4).
 * Framework-agnostic React workspace reusable across Web and Desktop apps.
 */
export const LadderEditorWorkspace: React.FC<LadderEditorWorkspaceProps> = ({
  initialProject,
  storageAdapter,
  importedProject,
  aiAssistantOpen,
  onToggleAiAssistant,
  isVisible = true,
  onDirtyChange,
  onProjectSaved,
}) => {
  const adapter = useMemo(
    () => storageAdapter ?? new LocalStorageProjectAdapter(),
    [storageAdapter]
  );

  const [state, dispatch] = useReducer(
    editorReducer,
    initialProject,
    (proj) => createInitialEditorState(proj)
  );

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [openModalOpen, setOpenModalOpen] = useState(false);
  const [fx5uExportOpen, setFx5uExportOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'ladder' | 'il'>('ladder');
  const [internalAiOpen, setInternalAiOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [savedProjects, setSavedProjects] = useState<SavedProjectRecord[]>(() =>
    adapter.listProjects()
  );

  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440
  );
  const prevWidthRef = useRef<number>(viewportWidth);

  const effectiveAiOpen = aiAssistantOpen !== undefined ? aiAssistantOpen : internalAiOpen;
  const isNarrowOverlay = viewportWidth < EDITOR_PANEL_BOUNDS.narrowOverlayBreakpoint;

  const handleToggleAi = useCallback(() => {
    if (onToggleAiAssistant) {
      onToggleAiAssistant();
    } else {
      setInternalAiOpen((prev) => !prev);
    }
  }, [onToggleAiAssistant]);

  useEffect(() => {
    onDirtyChange?.(state.dirty);
  }, [state.dirty, onDirtyChange]);

  useEffect(() => {
    const onResize = () => {
      const nextWidth = window.innerWidth;
      const prevWidth = prevWidthRef.current;
      prevWidthRef.current = nextWidth;
      setViewportWidth(nextWidth);
      dispatch({ type: 'RECONCILE_EDITOR_VIEWPORT', prevWidth, nextWidth });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const { leftDockedWidth, rightDockedWidth } = useMemo(
    () => computeEffectiveEditorDockedWidths(state.layout, viewportWidth),
    [state.layout, viewportWidth]
  );

  const lastImportTokenRef = useRef<number | null>(null);
  useEffect(() => {
    if (!importedProject) return;
    if (lastImportTokenRef.current === importedProject.token) return;
    lastImportTokenRef.current = importedProject.token;
    setViewMode('ladder');
    dispatch({
      type: 'LOAD_PROJECT',
      project: importedProject.project,
      documentVersion: '1.0.0',
      sourceLabel: importedProject.sourceLabel || 'Phase 6 AI Ladder Generator',
    });
  }, [importedProject]);

  const workspaceRootRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const latestLayoutRef = useRef<NetworkLayout | null>(null);

  // Interactive Phase 7 Simulator Engine inside Universal Editor
  const simEngineRef = useRef<PLCSimulatorEngine | null>(null);
  const pendingInitialRegistersRef = useRef<Record<string, number> | null>(null);
  const [simSnapshot, setSimSnapshot] = useState<SimulatorSnapshot | null>(null);
  const [simSpeed, setSimSpeed] = useState<SimulatorSpeedMultiplier>(1);

  useEffect(() => {
    const engine = new PLCSimulatorEngine(state.document);
    if (pendingInitialRegistersRef.current) {
      for (const [addr, val] of Object.entries(pendingInitialRegistersRef.current)) {
        engine.setRegisterValue(addr, val);
      }
      pendingInitialRegistersRef.current = null;
    }
    simEngineRef.current = engine;
    setSimSnapshot(engine.getSnapshot());
  }, [state.document]);

  useEffect(() => {
    if (!isVisible && simSnapshot?.status === 'RUNNING' && simEngineRef.current) {
      setSimSnapshot(simEngineRef.current.pause());
      return;
    }
    if (!isVisible || simSnapshot?.status !== 'RUNNING') return;
    const intervalMs = Math.max(40, Math.round(120 / simSpeed));
    const timer = window.setInterval(() => {
      if (simEngineRef.current) {
        setSimSnapshot(simEngineRef.current.stepScan());
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isVisible, simSnapshot?.status, simSpeed]);

  const activeProgram = useMemo(
    () =>
      state.document.programs.find((p) => p.id === state.selection.programId) ??
      state.document.programs[0],
    [state.document.programs, state.selection.programId]
  );

  const activeNetwork = useMemo(
    () =>
      activeProgram?.networks.find((n) => n.id === state.selection.networkId) ??
      activeProgram?.networks[0],
    [activeProgram, state.selection.networkId]
  );

  const selectedRung = useMemo(
    () => activeNetwork?.rungs.find((r) => r.id === state.selection.rungId) ?? null,
    [activeNetwork, state.selection.rungId]
  );

  const selectedElement = useMemo(() => {
    if (!state.selection.elementId) return null;
    return findElementInProject(state.document, state.selection.elementId)?.element ?? null;
  }, [state.document, state.selection.elementId]);

  const selectedBranch = useMemo(() => {
    if (!selectedRung || !state.selection.branchId) return null;
    return selectedRung.branches.find((b) => b.id === state.selection.branchId) ?? null;
  }, [selectedRung, state.selection.branchId]);

  const combinedValidation = useMemo<StructuralValidationResult>(() => {
    if (state.document.manufacturer !== 'mitsubishi') {
      return state.validation;
    }
    const fx5uRes = validateFX5UProject(state.document);
    const fx5uIssues: StructuralValidationIssue[] = fx5uRes.diagnostics.map((d) => ({
      errorCode: d.errorCode,
      severity: d.severity,
      message: d.message,
      rungId: d.rungId,
      elementId: d.elementId,
      suggestions: d.suggestedCorrection ? [d.suggestedCorrection] : [],
    }));

    const issues = [...state.validation.issues, ...fx5uIssues];
    const errorCount = issues.filter((i) => i.severity === 'error').length;
    const warningCount = issues.filter((i) => i.severity === 'warning').length;
    const infoCount = issues.filter((i) => i.severity === 'info').length;
    return {
      valid: errorCount === 0,
      errorCount,
      warningCount,
      infoCount,
      issues,
      checkedAt: fx5uRes.checkedAt,
    };
  }, [state.document, state.validation]);

  const handleSaveProject = useCallback(() => {
    const res = adapter.saveProject(state.document, state.documentVersion);
    if (!res.ok || !res.record) {
      dispatch({
        type: 'LOG_MESSAGE',
        level: 'error',
        message: res.error ?? 'Failed to save project.',
      });
      return;
    }
    setSavedProjects(adapter.listProjects());
    dispatch({
      type: 'MARK_SAVED',
      savedAt: res.record.savedAt,
      message: `Saved "${state.document.name}" (${adapter.adapterName}).`,
    });
    onProjectSaved?.(state.document);
  }, [adapter, state.document, state.documentVersion, onProjectSaved]);

  const handleFitToScreen = useCallback(() => {
    const host = canvasHostRef.current;
    const layout = latestLayoutRef.current;
    if (!host || !layout) return;
    const fit = computeFitToContentTransform(layout, host.clientWidth, host.clientHeight, 24);
    dispatch({
      type: 'SET_VIEWPORT_TRANSFORM',
      zoom: fit.zoom,
      panX: fit.panX,
      panY: fit.panY,
    });
  }, []);

  const handleFitHeight = useCallback(() => {
    const host = canvasHostRef.current;
    const layout = latestLayoutRef.current;
    if (!host || !layout || host.clientHeight <= 0) return;
    const zoom = Math.max(
      0.35,
      Math.min(1.8, (host.clientHeight - 40) / Math.max(120, layout.totalHeight))
    );
    const panX = Math.max(12, Math.round((host.clientWidth - layout.totalWidth * zoom) / 2));
    dispatch({
      type: 'SET_VIEWPORT_TRANSFORM',
      zoom,
      panX,
      panY: 16,
    });
  }, []);

  const handleCenterDiagram = useCallback(() => {
    const host = canvasHostRef.current;
    const layout = latestLayoutRef.current;
    if (!host || !layout) return;
    const panX = Math.round((host.clientWidth - layout.totalWidth * state.viewport.zoom) / 2);
    const panY = Math.max(
      16,
      Math.round((host.clientHeight - layout.totalHeight * state.viewport.zoom) / 2)
    );
    dispatch({
      type: 'SET_VIEWPORT_TRANSFORM',
      zoom: state.viewport.zoom,
      panX,
      panY,
    });
  }, [state.viewport.zoom]);

  const handleStartSim = useCallback(() => {
    dispatch({ type: 'SET_BOTTOM_TAB', tab: 'watch' });
    if (!state.panels.bottomOpen) {
      dispatch({ type: 'TOGGLE_BOTTOM_PANEL' });
    }
    if (simEngineRef.current) {
      setSimSnapshot(simEngineRef.current.start());
    }
  }, [state.panels.bottomOpen]);

  const handleToggleSimFromToolbar = useCallback(() => {
    if (simSnapshot?.status === 'RUNNING' && simEngineRef.current) {
      setSimSnapshot(simEngineRef.current.pause());
    } else {
      handleStartSim();
    }
  }, [simSnapshot?.status, handleStartSim]);

  const handleLoadScenario = useCallback(
    (scenarioId: string) => {
      const sc = SIMULATION_SCENARIOS.find((s) => s.id === scenarioId);
      if (!sc) return;
      pendingInitialRegistersRef.current = sc.initialRegisters ?? null;
      setViewMode('ladder');
      dispatch({
        type: 'LOAD_PROJECT',
        project: sc.buildProject(),
        documentVersion: '1.0.0',
        sourceLabel: `Scenario ${sc.code}: ${sc.title}`,
      });
      dispatch({ type: 'SET_BOTTOM_TAB', tab: 'watch' });
      if (!state.panels.bottomOpen) {
        dispatch({ type: 'TOGGLE_BOTTOM_PANEL' });
      }
    },
    [state.panels.bottomOpen]
  );

  const handleLayoutComputed = useCallback((layout: NetworkLayout) => {
    const prevNetId = latestLayoutRef.current?.network.id;
    latestLayoutRef.current = layout;
    if (prevNetId !== layout.network.id && canvasHostRef.current) {
      const host = canvasHostRef.current;
      if (host.clientWidth > 0 && host.clientHeight > 0) {
        const fit = computeFitToContentTransform(
          layout,
          host.clientWidth,
          host.clientHeight,
          20,
          0.35,
          1.0
        );
        dispatch({
          type: 'SET_VIEWPORT_TRANSFORM',
          zoom: fit.zoom,
          panX: fit.panX,
          panY: fit.panY,
        });
      }
    }
  }, []);

  // Scoped Keyboard Shortcuts (only when editor tab is visible)
  useEffect(() => {
    if (!isVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const root = workspaceRootRef.current;
      if (!root) return;
      const activeEl = document.activeElement;
      const isInsideEditor =
        !activeEl ||
        activeEl === document.body ||
        root.contains(activeEl) ||
        root.contains(e.target as Node | null);

      const cmd = resolveEditorShortcut(e, {
        isInsideEditor,
        isEditableTarget: isEditableElement(e.target),
        hasSelection:
          Boolean(state.selection.elementId) ||
          state.selection.selectedElementIds.length > 0 ||
          Boolean(state.selection.branchId),
        hasActiveOperation:
          isFullscreen ||
          state.layout.preset === 'focus' ||
          state.operation.type !== 'idle' ||
          Boolean(state.contextMenu),
      });

      if (!cmd) return;
      e.preventDefault();

      switch (cmd) {
        case 'undo':
          dispatch({ type: 'UNDO' });
          break;
        case 'redo':
          dispatch({ type: 'REDO' });
          break;
        case 'save':
          handleSaveProject();
          break;
        case 'delete':
          dispatch({ type: 'DELETE_SELECTION' });
          break;
        case 'copy':
          dispatch({ type: 'COPY_SELECTION' });
          break;
        case 'paste':
          dispatch({ type: 'PASTE_CLIPBOARD' });
          break;
        case 'escape':
          if (isFullscreen) {
            setIsFullscreen(false);
          } else if (state.layout.preset === 'focus') {
            dispatch({ type: 'EXIT_EDITOR_FOCUS_MODE' });
          } else {
            dispatch({ type: 'CANCEL_OPERATION' });
          }
          break;
        case 'zoom-in':
          dispatch({ type: 'SET_ZOOM', zoom: state.viewport.zoom + 0.1 });
          break;
        case 'zoom-out':
          dispatch({ type: 'SET_ZOOM', zoom: state.viewport.zoom - 0.1 });
          break;
        case 'zoom-fit':
          handleFitToScreen();
          break;
        case 'toggle-left-panel':
          dispatch({ type: 'TOGGLE_LEFT_PANEL', isNarrowOverlay });
          break;
        case 'toggle-right-panel':
          dispatch({ type: 'TOGGLE_RIGHT_PANEL', isNarrowOverlay });
          break;
        case 'toggle-bottom-panel':
          dispatch({ type: 'TOGGLE_BOTTOM_PANEL' });
          break;
        case 'toggle-focus-mode':
          dispatch({ type: 'TOGGLE_EDITOR_FOCUS_MODE' });
          break;
        case 'nav-left':
          dispatch({ type: 'NAVIGATE_KEY', direction: 'left' });
          break;
        case 'nav-right':
          dispatch({ type: 'NAVIGATE_KEY', direction: 'right' });
          break;
        case 'nav-up':
          dispatch({ type: 'NAVIGATE_KEY', direction: 'up' });
          break;
        case 'nav-down':
          dispatch({ type: 'NAVIGATE_KEY', direction: 'down' });
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isVisible,
    isFullscreen,
    isNarrowOverlay,
    handleSaveProject,
    handleFitToScreen,
    state.layout.preset,
    state.selection.elementId,
    state.selection.selectedElementIds.length,
    state.selection.branchId,
    state.operation.type,
    state.contextMenu,
    state.viewport.zoom,
  ]);

  useEffect(() => {
    if (
      !state.statusBanner ||
      state.statusBanner.level === 'error' ||
      state.statusBanner.level === 'warning'
    ) {
      return;
    }
    const t = window.setTimeout(() => dispatch({ type: 'CLEAR_BANNER' }), 4200);
    return () => window.clearTimeout(t);
  }, [state.statusBanner]);

  const handleOpenSaved = (projectId: string) => {
    const res = adapter.loadProject(projectId);
    if (!res.ok || !res.project) {
      dispatch({
        type: 'LOG_MESSAGE',
        level: 'error',
        message: res.error ?? 'Could not load saved project.',
      });
      return;
    }
    dispatch({
      type: 'LOAD_PROJECT',
      project: res.project,
      documentVersion: res.documentVersion,
      warnings: res.warnings,
      sourceLabel: adapter.adapterName,
    });
  };

  if (!activeNetwork) {
    return (
      <main className="flex flex-1 items-center justify-center bg-[#14171D] text-sm text-[#9AA6B8]">
        No ladder network found in project.
      </main>
    );
  }

  return (
    <main
      ref={workspaceRootRef}
      data-testid="ladder-editor-workspace"
      tabIndex={-1}
      className="flex flex-1 flex-col overflow-hidden bg-[#14171D] text-[#E6EAF0] outline-none"
    >
      {/* Top Editor Toolbar */}
      <EditorToolbar
        projectName={state.document.name}
        dirty={state.dirty}
        canUndo={state.history.past.length > 0}
        canRedo={state.history.future.length > 0}
        hasSelection={
          Boolean(state.selection.elementId) ||
          state.selection.selectedElementIds.length > 0 ||
          Boolean(state.selection.branchId)
        }
        errorCount={combinedValidation.errorCount}
        warningCount={combinedValidation.warningCount}
        isVisible={isVisible}
        zoom={state.viewport.zoom}
        theme={state.viewport.theme}
        showGrid={state.viewport.showGrid}
        showDeviceLabels={state.viewport.showDeviceLabels}
        showComments={state.viewport.showComments}
        leftOpen={state.panels.leftOpen}
        rightOpen={state.panels.rightOpen}
        bottomOpen={state.panels.bottomOpen}
        activePreset={state.layout.preset}
        isFullscreen={isFullscreen}
        simRunning={simSnapshot?.status === 'RUNNING'}
        viewMode={viewMode}
        onChangeViewMode={setViewMode}
        onLoadFx5uDemo={(project, title) => {
          dispatch({
            type: 'LOAD_PROJECT',
            project,
            documentVersion: '1.0.0',
            sourceLabel: title,
          });
        }}
        onOpenFx5uExport={() => setFx5uExportOpen(true)}
        onNewProject={() => setNewModalOpen(true)}
        onOpenProjects={() => {
          setSavedProjects(adapter.listProjects());
          setOpenModalOpen(true);
        }}
        onSaveProject={handleSaveProject}
        onCreateRung={() => dispatch({ type: 'CREATE_RUNG' })}
        onInsertCatalogueItem={(itemId) => dispatch({ type: 'INSERT_CATALOGUE_ITEM', itemId })}
        onBeginBranchPreview={() => dispatch({ type: 'BEGIN_BRANCH_PREVIEW' })}
        onDeleteSelection={() => dispatch({ type: 'DELETE_SELECTION' })}
        onUndo={() => dispatch({ type: 'UNDO' })}
        onRedo={() => dispatch({ type: 'REDO' })}
        onZoomIn={() => dispatch({ type: 'SET_ZOOM', zoom: state.viewport.zoom + 0.1 })}
        onZoomOut={() => dispatch({ type: 'SET_ZOOM', zoom: state.viewport.zoom - 0.1 })}
        onFitToScreen={handleFitToScreen}
        onFitHeight={handleFitHeight}
        onCenterDiagram={handleCenterDiagram}
        onToggleFullscreen={() => setIsFullscreen((f) => !f)}
        onValidate={() => dispatch({ type: 'RUN_VALIDATION' })}
        onToggleSim={handleToggleSimFromToolbar}
        onChangeTheme={(theme) => dispatch({ type: 'SET_THEME', theme })}
        onToggleGrid={() => dispatch({ type: 'TOGGLE_GRID' })}
        onToggleDeviceLabels={() => dispatch({ type: 'TOGGLE_DEVICE_LABELS' })}
        onToggleComments={() => dispatch({ type: 'TOGGLE_COMMENTS' })}
        onToggleLeft={() => dispatch({ type: 'TOGGLE_LEFT_PANEL', isNarrowOverlay })}
        onToggleRight={() => dispatch({ type: 'TOGGLE_RIGHT_PANEL', isNarrowOverlay })}
        onToggleBottom={() => dispatch({ type: 'TOGGLE_BOTTOM_PANEL' })}
        onToggleFocusMode={() => dispatch({ type: 'TOGGLE_EDITOR_FOCUS_MODE' })}
        onSelectPreset={(preset) => dispatch({ type: 'APPLY_EDITOR_PRESET', preset })}
        onResetLayout={() => dispatch({ type: 'RESET_EDITOR_LAYOUT', viewportWidth })}
        aiOpen={effectiveAiOpen}
        onToggleAi={handleToggleAi}
      />

      {/* Main 3-Column IDE Body */}
      <div className="relative flex flex-1 overflow-hidden">
        {isNarrowOverlay && (state.panels.leftOpen || state.panels.rightOpen || effectiveAiOpen) && (
          <div
            aria-hidden="true"
            onClick={() => {
              if (state.panels.leftOpen) {
                dispatch({ type: 'TOGGLE_LEFT_PANEL', isNarrowOverlay: true });
              }
              if (state.panels.rightOpen) {
                dispatch({ type: 'TOGGLE_RIGHT_PANEL', isNarrowOverlay: true });
              }
              if (effectiveAiOpen) {
                handleToggleAi();
              }
            }}
            className="absolute inset-0 z-30 bg-black/50"
          />
        )}

        {/* Left Sidebar: Project Explorer, Catalogue & Device List */}
        {state.panels.leftOpen && (
          <>
            <ProjectExplorerSidebar
              project={state.document}
              selection={state.selection}
              activeTab={state.panels.leftTab}
              width={isNarrowOverlay ? Math.min(280, Math.max(220, viewportWidth - 40)) : leftDockedWidth}
              isOverlay={isNarrowOverlay}
              onCollapse={() => dispatch({ type: 'TOGGLE_LEFT_PANEL', isNarrowOverlay })}
              onChangeTab={(tab) => dispatch({ type: 'SET_LEFT_TAB', tab })}
              onSelectNetwork={(programId, networkId) =>
                dispatch({ type: 'SELECT_NETWORK', programId, networkId })
              }
              onSelectRung={(rungId) => dispatch({ type: 'SELECT_RUNG', rungId })}
              onFocusElement={(rungId, elementId) =>
                dispatch({ type: 'FOCUS_LOCATION', rungId, elementId })
              }
              onCreateRung={(afterRungId) => dispatch({ type: 'CREATE_RUNG', afterRungId })}
              onDeleteRung={(rungId) => dispatch({ type: 'DELETE_RUNG', rungId })}
              onAddNetwork={(programId, name) => dispatch({ type: 'ADD_NETWORK', programId, name })}
              onInsertCatalogueItem={(itemId) => dispatch({ type: 'INSERT_CATALOGUE_ITEM', itemId })}
              onDragStartCatalogueItem={(itemId) =>
                dispatch({ type: 'START_DRAG_CATALOGUE', itemId })
              }
              onDragEndCatalogueItem={() => dispatch({ type: 'END_DRAG_CATALOGUE' })}
            />
            {!isNarrowOverlay && (
              <ResizeHandle
                orientation="vertical"
                direction={1}
                ariaLabel="Resize left explorer panel"
                currentValue={state.layout.leftWidth}
                min={EDITOR_PANEL_BOUNDS.left.min}
                max={EDITOR_PANEL_BOUNDS.left.max}
                onResize={(width) => dispatch({ type: 'SET_EDITOR_LEFT_WIDTH', width })}
                onReset={() =>
                  dispatch({
                    type: 'SET_EDITOR_LEFT_WIDTH',
                    width: EDITOR_PANEL_BOUNDS.left.default,
                  })
                }
                testId="editor-left-resize-handle"
              />
            )}
          </>
        )}

        {/* Center Engineering Canvas / Instruction List + Bottom Diagnostics Dock */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {viewMode === 'il' ? (
            <InstructionListView
              project={state.document}
              network={activeNetwork}
              selectedRungId={state.selection.rungId}
              selectedElementId={state.selection.elementId}
              onFocusRungInLadder={(rungId, elementId) => {
                setViewMode('ladder');
                dispatch({ type: 'FOCUS_LOCATION', rungId, elementId });
              }}
            />
          ) : (
            <EditorCanvas
              network={activeNetwork}
              safetyBanner={state.document.projectSettings.educationalSafetyBanner}
              viewport={state.viewport}
              selection={state.selection}
              operation={state.operation}
              contextMenu={state.contextMenu}
              statusBanner={state.statusBanner}
              canPaste={Boolean(state.clipboard && state.clipboard.elements.length > 0)}
              powerFlow={
                simSnapshot && (simSnapshot.status === 'RUNNING' || simSnapshot.scanNumber > 0)
                  ? simSnapshot.powerFlow
                  : undefined
              }
              isFullscreen={isFullscreen}
              onExitFullscreen={() => setIsFullscreen(false)}
              onZoomChange={(zoom) => dispatch({ type: 'SET_ZOOM', zoom })}
              onPanChange={(panX, panY) => dispatch({ type: 'SET_PAN', panX, panY })}
              onSelectRung={(rungId) => dispatch({ type: 'SELECT_RUNG', rungId })}
              onSelectElement={(rungId, elementId, additive) =>
                dispatch({ type: 'SELECT_ELEMENT', rungId, elementId, additive })
              }
              onOpenContextMenu={(menu) => dispatch({ type: 'SET_CONTEXT_MENU', menu })}
              onLayoutComputed={handleLayoutComputed}
              onDropCatalogueItem={(itemId, rungId, referenceElementId) =>
                dispatch({
                  type: 'INSERT_CATALOGUE_ITEM',
                  itemId,
                  rungId,
                  referenceElementId: referenceElementId ?? null,
                  position: referenceElementId ? 'after' : 'end',
                })
              }
              onInsertCatalogueItem={(itemId, opts) =>
                dispatch({
                  type: 'INSERT_CATALOGUE_ITEM',
                  itemId,
                  rungId: opts?.rungId,
                  referenceElementId: opts?.referenceElementId,
                  position: opts?.position,
                })
              }
              onUpdateBranchPreview={(patch) => dispatch({ type: 'UPDATE_BRANCH_PREVIEW', ...patch })}
              onCommitBranchPreview={() => dispatch({ type: 'COMMIT_BRANCH_PREVIEW' })}
              onCancelOperation={() => dispatch({ type: 'CANCEL_OPERATION' })}
              onBeginBranchPreview={(rungId, anchorElementId) =>
                dispatch({ type: 'BEGIN_BRANCH_PREVIEW', rungId, anchorElementId })
              }
              onReorderElement={(elementId, direction) =>
                dispatch({ type: 'REORDER_ELEMENT', elementId, direction })
              }
              onCopySelection={() => dispatch({ type: 'COPY_SELECTION' })}
              onPasteClipboard={(rungId) => dispatch({ type: 'PASTE_CLIPBOARD', rungId })}
              onDeleteSelection={() => dispatch({ type: 'DELETE_SELECTION' })}
              onDuplicateRung={(rungId) => dispatch({ type: 'DUPLICATE_RUNG', rungId })}
              onToggleRungEnabled={(rungId, enabled) =>
                dispatch({ type: 'UPDATE_RUNG', rungId, patch: { enabled } })
              }
              onDeleteRung={(rungId) => dispatch({ type: 'DELETE_RUNG', rungId })}
              onDismissBanner={() => dispatch({ type: 'CLEAR_BANNER' })}
              canvasHostRef={canvasHostRef}
            />
          )}

          {state.panels.bottomOpen && (
            <ResizeHandle
              orientation="horizontal"
              direction={-1}
              ariaLabel="Resize bottom diagnostics panel"
              currentValue={state.layout.bottomHeight}
              min={EDITOR_PANEL_BOUNDS.bottom.min}
              max={EDITOR_PANEL_BOUNDS.bottom.max}
              onResize={(height) => dispatch({ type: 'SET_EDITOR_BOTTOM_HEIGHT', height })}
              onReset={() =>
                dispatch({
                  type: 'SET_EDITOR_BOTTOM_HEIGHT',
                  height: EDITOR_PANEL_BOUNDS.bottom.default,
                })
              }
              testId="editor-bottom-resize-handle"
            />
          )}

          <EditorBottomPanel
            project={state.document}
            open={state.panels.bottomOpen}
            height={state.layout.bottomHeight}
            activeTab={state.panels.bottomTab}
            validation={combinedValidation}
            consoleLog={state.consoleLog}
            history={state.history}
            simSnapshot={simSnapshot}
            simSpeed={simSpeed}
            onStartSim={handleStartSim}
            onPauseSim={() => {
              if (simEngineRef.current) setSimSnapshot(simEngineRef.current.pause());
            }}
            onStopSim={() => {
              if (simEngineRef.current) setSimSnapshot(simEngineRef.current.stop());
            }}
            onStepSim={() => {
              if (simEngineRef.current) setSimSnapshot(simEngineRef.current.stepScan());
            }}
            onResetSim={() => {
              if (simEngineRef.current) setSimSnapshot(simEngineRef.current.reset());
            }}
            onChangeSimSpeed={setSimSpeed}
            onToggleSimInput={(addr) => {
              if (simEngineRef.current) setSimSnapshot(simEngineRef.current.togglePhysicalInput(addr));
            }}
            onSetSimRegister={(addr, val) => {
              if (simEngineRef.current) setSimSnapshot(simEngineRef.current.setRegisterValue(addr, val));
            }}
            onLoadScenario={handleLoadScenario}
            onToggleOpen={() => dispatch({ type: 'TOGGLE_BOTTOM_PANEL' })}
            onChangeTab={(tab) => dispatch({ type: 'SET_BOTTOM_TAB', tab })}
            onFocusIssue={(issue) => {
              setViewMode('ladder');
              dispatch({
                type: 'FOCUS_LOCATION',
                rungId: issue.rungId,
                elementId: issue.elementId,
              });
            }}
            onFocusDevice={(rungId, elementId) =>
              dispatch({ type: 'FOCUS_LOCATION', rungId, elementId })
            }
            onJumpToHistory={(snapshotId) => dispatch({ type: 'JUMP_TO_HISTORY', snapshotId })}
            onUndo={() => dispatch({ type: 'UNDO' })}
            onRedo={() => dispatch({ type: 'REDO' })}
          />
        </div>

        {/* Right Sidebar: Collapsible AI Assistant OR Dynamic Properties Inspector */}
        {effectiveAiOpen ? (
          <div
            className={
              isNarrowOverlay
                ? 'absolute inset-y-0 right-0 z-40 flex h-full max-w-[92vw] shadow-2xl'
                : 'flex h-full shrink-0'
            }
          >
            <React.Suspense
              fallback={
                <div className="flex w-80 items-center justify-center border-l border-[#252D3B] bg-[#161920] text-xs font-mono text-[#9AA6B8]">
                  Loading AI Panel...
                </div>
              }
            >
              <EditorAIAssistantPanel
                project={state.document}
                selectedRung={selectedRung}
                selectedElement={selectedElement}
                canUndo={state.history.past.length > 0}
                onAcceptProposal={(nextProject, summary, warnings) =>
                  dispatch({
                    type: 'APPLY_AI_PROPOSAL',
                    project: nextProject,
                    summary,
                    warnings,
                  })
                }
                onUndo={() => dispatch({ type: 'UNDO' })}
                onClose={handleToggleAi}
              />
            </React.Suspense>
          </div>
        ) : (
          state.panels.rightOpen && (
            <>
              {!isNarrowOverlay && (
                <ResizeHandle
                  orientation="vertical"
                  direction={-1}
                  ariaLabel="Resize right inspector panel"
                  currentValue={state.layout.rightWidth}
                  min={EDITOR_PANEL_BOUNDS.right.min}
                  max={EDITOR_PANEL_BOUNDS.right.max}
                  onResize={(width) => dispatch({ type: 'SET_EDITOR_RIGHT_WIDTH', width })}
                  onReset={() =>
                    dispatch({
                      type: 'SET_EDITOR_RIGHT_WIDTH',
                      width: EDITOR_PANEL_BOUNDS.right.default,
                    })
                  }
                  testId="editor-right-resize-handle"
                />
              )}
              <PropertiesInspector
                project={state.document}
                selectedRung={selectedRung}
                selectedElement={selectedElement}
                selectedBranch={selectedBranch}
                selectedCount={state.selection.selectedElementIds.length}
                width={
                  isNarrowOverlay
                    ? Math.min(300, Math.max(236, viewportWidth - 36))
                    : rightDockedWidth
                }
                isOverlay={isNarrowOverlay}
                onCollapse={() => dispatch({ type: 'TOGGLE_RIGHT_PANEL', isNarrowOverlay })}
                onUpdateElement={(elementId, patch) =>
                  dispatch({ type: 'UPDATE_ELEMENT', elementId, patch })
                }
                onUpdateRung={(rungId, patch) => dispatch({ type: 'UPDATE_RUNG', rungId, patch })}
                onDeleteSelection={() => dispatch({ type: 'DELETE_SELECTION' })}
                onDuplicateRung={(rungId) => dispatch({ type: 'DUPLICATE_RUNG', rungId })}
                onDeleteRung={(rungId) => dispatch({ type: 'DELETE_RUNG', rungId })}
                onReorderElement={(elementId, direction) =>
                  dispatch({ type: 'REORDER_ELEMENT', elementId, direction })
                }
                onBeginBranchPreview={(anchorElementId) =>
                  dispatch({ type: 'BEGIN_BRANCH_PREVIEW', anchorElementId })
                }
                onInsertIntoBranch={(branchId, itemId) =>
                  dispatch({
                    type: 'INSERT_CATALOGUE_ITEM',
                    itemId,
                    targetBranchId: branchId,
                    referenceElementId: null,
                    position: 'end',
                  })
                }
                onUpdateBranchEndpoints={(rungId, branchId, splitFromNodeId, mergeToNodeId) =>
                  dispatch({
                    type: 'UPDATE_BRANCH_ENDPOINTS',
                    rungId,
                    branchId,
                    splitFromNodeId,
                    mergeToNodeId,
                  })
                }
                onMergeBranches={(rungId, sourceBranchId, targetBranchId) =>
                  dispatch({
                    type: 'MERGE_BRANCHES',
                    rungId,
                    sourceBranchId,
                    targetBranchId,
                  })
                }
                onDeleteBranch={(rungId, branchId) =>
                  dispatch({ type: 'DELETE_BRANCH', rungId, branchId })
                }
                onUpdateProjectMeta={(patch) => dispatch({ type: 'SET_PROJECT_META', ...patch })}
              />
            </>
          )
        )}
      </div>

      {/* Modals */}
      {newModalOpen && (
        <NewProjectModal
          onClose={() => setNewModalOpen(false)}
          onCreate={(project) =>
            dispatch({
              type: 'LOAD_PROJECT',
              project,
              documentVersion: '1.0.0',
              sourceLabel: 'new project',
            })
          }
        />
      )}

      {openModalOpen && (
        <OpenProjectModal
          activeProject={state.document}
          documentVersion={state.documentVersion}
          savedProjects={savedProjects}
          onClose={() => setOpenModalOpen(false)}
          onOpenSaved={handleOpenSaved}
          onDeleteSaved={(id) => {
            adapter.deleteProject(id);
            setSavedProjects(adapter.listProjects());
          }}
          onImportProject={(project, documentVersion, warnings) =>
            dispatch({
              type: 'LOAD_PROJECT',
              project,
              documentVersion,
              warnings,
              sourceLabel: 'project import',
            })
          }
        />
      )}

      {fx5uExportOpen && (
        <React.Suspense fallback={null}>
          <Fx5uExportModal
            project={state.document}
            documentVersion={state.documentVersion}
            svgElement={(canvasHostRef.current?.querySelector('svg') as SVGSVGElement | null) ?? null}
            onClose={() => setFx5uExportOpen(false)}
            onImportProject={(project, summary) =>
              dispatch({
                type: 'LOAD_PROJECT',
                project,
                documentVersion: '1.0.0',
                sourceLabel: `import (${summary})`,
              })
            }
          />
        </React.Suspense>
      )}
    </main>
  );
};
