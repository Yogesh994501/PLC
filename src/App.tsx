import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { Menu, Sparkles, X } from 'lucide-react';
import { setCloudSyncHooks, usePlcStore, WorkspaceTab } from './store/usePlcStore';
import { SegmentedPillGroup, SpecularButton } from './components/ui/MicroButtons';
import {
  computeEffectiveDockedWidths,
  PANEL_BOUNDS,
} from './store/workspaceLayout';
import { useAuth } from './context/AuthContext';
import { LadderCanvas } from './renderer/LadderCanvas';
import { LeftExplorerPanel } from './components/LeftExplorerPanel';
import { RightInspectorPanel } from './components/RightInspectorPanel';
import { BottomEngineeringDock } from './components/BottomEngineeringDock';
import { WorkspaceToolbar } from './components/WorkspaceToolbar';
import { ResizeHandle } from './components/ResizeHandle';
import type { PLCProject } from './core/types';
import { universalProjectToWorkspaceProject } from './core/universal-bridge';
import type { PLCProject as UniversalPLCProject } from '../packages/shared-types/src/index';

const AIAssistantDrawer = lazy(() =>
  import('./components/AIAssistantDrawer').then((m) => ({ default: m.AIAssistantDrawer }))
);
const AIGeneratorPage = lazy(() =>
  import('./components/AIGeneratorPage').then((m) => ({ default: m.AIGeneratorPage }))
);
const ProjectsDashboard = lazy(() =>
  import('./components/ProjectsDashboard').then((m) => ({ default: m.ProjectsDashboard }))
);
const ManufacturersMatrix = lazy(() =>
  import('./components/ManufacturersMatrix').then((m) => ({ default: m.ManufacturersMatrix }))
);
const ExportSafetyModal = lazy(() =>
  import('./components/ExportSafetyModal').then((m) => ({ default: m.ExportSafetyModal }))
);
const LadderPreviewPage = lazy(() =>
  import('./components/LadderPreviewPage').then((m) => ({ default: m.LadderPreviewPage }))
);
const UniversalEditorPage = lazy(() =>
  import('./components/UniversalEditorPage').then((m) => ({ default: m.UniversalEditorPage }))
);

function RouteLoadingFallback({ label }: { label: string }) {
  return (
    <div className="flex flex-1 items-center justify-center bg-[#0B0F17] text-xs font-mono text-[#9AA6B8]">
      {label}
    </div>
  );
}

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'ai-generator', label: 'AI Generator' },
  { id: 'editor', label: 'Ladder Editor' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'preview', label: 'Renderer Preview' },
  { id: 'projects', label: 'Projects' },
  { id: 'manufacturers', label: 'Manufacturers' },
];

export default function App() {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [pendingEditorImport, setPendingEditorImport] = useState<{
    project: UniversalPLCProject;
    token: number;
    sourceLabel?: string;
  } | null>(null);
  const [hasVisitedEditor, setHasVisitedEditor] = useState(false);
  const [editorAiOpen, setEditorAiOpen] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  const [fitWidthSignal, setFitWidthSignal] = useState(0);
  const [fitHeightSignal, setFitHeightSignal] = useState(0);
  const [centerSignal, setCenterSignal] = useState(0);
  const [isCanvasFullscreen, setIsCanvasFullscreen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440
  );

  const { user, loading: authLoading, authError, signInWithGoogle, logOut, getIdToken, clearAuthError } =
    useAuth();

  const {
    projects,
    activeTab,
    viewMode,
    zoom,
    selectedRungId,
    selectedElementId,
    bottomTab,
    bottomOpen,
    bottomHidden,
    leftOpen,
    rightOpen,
    workspaceLayout,
    aiPanelOpen,
    exportModalOpen,
    undoStack,
    redoStack,
    validation,
    simulation,
    statusMessage,
    storageWarning,
    hasUnsavedChanges,
    getActiveProject,
    setActiveTab,
    setViewMode,
    setZoom,
    setSelectedRung,
    setSelectedElement,
    setLeftTab,
    setBottomTab,
    setLeftOpen,
    setRightOpen,
    toggleLeftPanel,
    toggleRightPanel,
    toggleBottomPanel,
    setLeftWidth,
    setRightWidth,
    setBottomHeight,
    setWorkspacePreset,
    toggleFocusMode,
    exitFocusMode,
    toggleShowGrid,
    resetWorkspaceLayout,
    reconcileViewportWidth,
    setAiPanelOpen,
    setExportModalOpen,
    clearStatusMessage,
    clearStorageWarning,
    commitProjectChange,
    undo,
    redo,
    addRung,
    duplicateRung,
    deleteRung,
    updateRung,
    insertContact,
    insertCoil,
    insertInstruction,
    addParallelBranch,
    deleteSelectedElement,
    moveSelectedElement,
    updateElement,
    upsertSymbol,
    deleteSymbol,
    setProjectManufacturer,
    applyAIGeneratedRungs,
    runValidation,
    setSimulationRunning,
    stepSimulation,
    resetSimulation,
    toggleSimInputBit,
    setSimRegister,
    openProject,
    createNewProject,
    renameProject,
    duplicateProject,
    deleteProject,
    restoreDemoProjects,
    saveActiveProject,
    importProject,
    upsertSyncedWorkspaceProject,
    saveVersionSnapshot,
    restoreVersionSnapshot,
    mergeCloudProjects,
  } = usePlcStore();

  const activeProject = getActiveProject();
  const isNarrowOverlay = viewportWidth < PANEL_BOUNDS.narrowOverlayBreakpoint;
  const { effectiveLeftWidth, effectiveRightWidth } = computeEffectiveDockedWidths(
    viewportWidth,
    leftOpen,
    rightOpen,
    workspaceLayout.leftWidth,
    workspaceLayout.rightWidth
  );

  // Track responsive viewport width so narrow viewports collapse/reconcile overlays cleanly
  useEffect(() => {
    const onResize = () => {
      const nextW = window.innerWidth;
      setViewportWidth(nextW);
      reconcileViewportWidth(nextW);
      if (nextW >= 900) {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [reconcileViewportWidth]);

  useEffect(() => {
    if (activeTab === 'editor') {
      setHasVisitedEditor(true);
    }
  }, [activeTab]);

  const handleOpenProjectInEditor = async (projectId: string) => {
    const target = projects.find((p) => p.id === projectId);
    if (!target) return;
    const { workspaceProjectToUniversalProject } = await import('./core/universal-bridge');
    const converted = workspaceProjectToUniversalProject(target);
    setPendingEditorImport({
      project: converted,
      token: Date.now(),
      sourceLabel: `Workspace Project (${target.name})`,
    });
    setHasVisitedEditor(true);
    setActiveTab('editor');
  };

  // Warn user before leaving/reloading page if either workspace or universal editor has unsaved changes
  useEffect(() => {
    if (!hasUnsavedChanges && !editorDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges, editorDirty]);

  // Synchronize projects with backend when signed in
  useEffect(() => {
    if (!user) {
      setCloudSyncHooks({});
      return;
    }

    let cancelled = false;
    setCloudSyncHooks({
      onSaveProject: (project: PLCProject) => {
        void (async () => {
          try {
            const token = await getIdToken();
            if (!token) return;
            await fetch(`/api/projects/${encodeURIComponent(project.id)}`, {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify(project),
            });
          } catch {
            // Silent background sync retry on next edit
          }
        })();
      },
      onDeleteProject: (projectId: string) => {
        void (async () => {
          try {
            const token = await getIdToken();
            if (!token) return;
            await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${token}` },
            });
          } catch {
            // Ignore transient sync errors
          }
        })();
      },
    });

    void (async () => {
      try {
        const token = await getIdToken();
        if (!token || cancelled) return;
        const res = await fetch('/api/projects', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { projects?: PLCProject[] };
        if (!cancelled && Array.isArray(data.projects) && data.projects.length > 0) {
          mergeCloudProjects(data.projects);
        }
      } catch {
        // Continue cleanly with local projects
      }
    })();

    return () => {
      cancelled = true;
      setCloudSyncHooks({});
    };
  }, [user, getIdToken, mergeCloudProjects]);

  // Real-time PLC scan cycle loop when simulator is in RUN mode
  useEffect(() => {
    if (!simulation.running) return;
    const timer = window.setInterval(() => {
      stepSimulation(100);
    }, 100);
    return () => window.clearInterval(timer);
  }, [simulation.running, stepSimulation]);

  // Auto-dismiss transient status banner
  useEffect(() => {
    if (!statusMessage) return;
    const t = window.setTimeout(() => clearStatusMessage(), 4500);
    return () => window.clearTimeout(t);
  }, [statusMessage, clearStatusMessage]);

  // Engineering IDE keyboard shortcuts for Workspace:
  // Ctrl+Shift+E (Explorer), Ctrl+Shift+P (Properties), Ctrl+Shift+B (Bottom),
  // Ctrl+Shift+F (Focus Mode), Escape (Exit Focus Mode / Close Overlay), Undo/Redo/Delete
  useEffect(() => {
    if (activeTab !== 'workspace') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // Workspace panel & Focus Mode shortcuts (Ctrl+Shift+E/P/B/F)
      if (mod && e.shiftKey && !e.altKey) {
        if (key === 'e') {
          e.preventDefault();
          toggleLeftPanel();
          return;
        }
        if (key === 'p') {
          e.preventDefault();
          toggleRightPanel();
          return;
        }
        if (key === 'b') {
          e.preventDefault();
          toggleBottomPanel();
          return;
        }
        if (key === 'f') {
          e.preventDefault();
          toggleFocusMode();
          return;
        }
      }

      if (e.key === 'Escape') {
        if (isCanvasFullscreen) {
          setIsCanvasFullscreen(false);
          return;
        }
        if (mobileNavOpen) {
          setMobileNavOpen(false);
          return;
        }
        if (!inEditable && workspaceLayout.preset === 'focus') {
          e.preventDefault();
          exitFocusMode();
          return;
        }
        if (!inEditable && isNarrowOverlay && (leftOpen || rightOpen || aiPanelOpen)) {
          e.preventDefault();
          if (aiPanelOpen) setAiPanelOpen(false);
          else {
            if (leftOpen) setLeftOpen(false);
            if (rightOpen) setRightOpen(false);
          }
          return;
        }
      }

      if (mod && !e.altKey && !e.shiftKey && key === 's') {
        e.preventDefault();
        saveActiveProject('Manual Save (Ctrl+S)');
        return;
      }

      if (mod && key === 'z' && !e.shiftKey) {
        if (!inEditable) {
          e.preventDefault();
          undo();
        }
      } else if ((mod && key === 'y') || (mod && e.shiftKey && key === 'z')) {
        if (!inEditable) {
          e.preventDefault();
          redo();
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !inEditable && selectedElementId) {
        e.preventDefault();
        deleteSelectedElement();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTab,
    undo,
    redo,
    deleteSelectedElement,
    selectedElementId,
    toggleLeftPanel,
    toggleRightPanel,
    toggleBottomPanel,
    toggleFocusMode,
    exitFocusMode,
    isCanvasFullscreen,
    saveActiveProject,
    workspaceLayout.preset,
    isNarrowOverlay,
    leftOpen,
    rightOpen,
    aiPanelOpen,
    setLeftOpen,
    setRightOpen,
    setAiPanelOpen,
    mobileNavOpen,
  ]);

  const userDisplayName = user ? user.displayName || user.email || 'Account' : null;
  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Workspace';
  const showNarrowBackdrop = isNarrowOverlay && (leftOpen || rightOpen || aiPanelOpen);

  const isAiActive =
    (activeTab === 'editor' && editorAiOpen) || (activeTab === 'workspace' && aiPanelOpen);

  return (
    <MotionConfig reducedMotion="user">
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0B0F17] text-[#E6ECF5]">
      {/* Strictly 3-Zone Top Bar Contract (responsive dropdown below 900px so narrow viewports never clip) */}
      <header className="relative z-40 flex h-12 shrink-0 items-center justify-between gap-2 sm:gap-4 border-b border-white/[0.08] bg-[#0B0F17]/95 backdrop-blur-md px-3 sm:px-5 shadow-[0_1px_0_rgba(255,255,255,0.03)]">
        {/* Zone 1: Single wordmark + machined ladder emblem */}
        <a
          href="#workspace"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('workspace');
          }}
          className="inline-flex items-center gap-2 text-sm sm:text-[15px] font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          <span
            aria-hidden="true"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-blue-400/35 bg-gradient-to-b from-blue-500/20 to-blue-600/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]"
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-blue-400" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round">
              <path d="M4 5v14M20 5v14M4 12h5M15 12h5M9 8.5v7M15 8.5v7" />
            </svg>
          </span>
          <span>PLC GENIUS</span>
        </a>

        {/* Zone 2: Clean single-line elastic navigation strip on desktop, compact nav button on narrow viewports */}
        <nav
          aria-label="Primary Navigation"
          className="hidden min-[900px]:flex items-center"
        >
          <SegmentedPillGroup
            layoutId="app-primary-nav"
            ariaLabel="Workspace Views"
            size="sm"
            value={activeTab}
            onChange={setActiveTab}
            items={NAV_ITEMS.map((item) => ({ id: item.id, label: item.label }))}
            className="bg-[#080B12] border-white/[0.08]"
          />
        </nav>

        <div className="flex min-[900px]:hidden items-center">
          <button
            type="button"
            onClick={() => setMobileNavOpen((prev) => !prev)}
            aria-expanded={mobileNavOpen}
            aria-label="Open navigation menu"
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#141B26] px-2.5 py-1 text-xs font-medium text-[#E2E8F0] hover:border-blue-500/70 whitespace-nowrap shrink-0"
          >
            {mobileNavOpen ? <X className="h-3.5 w-3.5" /> : <Menu className="h-3.5 w-3.5" />}
            <span>{activeNavLabel}</span>
          </button>
        </div>

        {/* Zone 3: Single Primary Action with React Bits Specular edge sheen */}
        <div className="flex items-center shrink-0">
          <SpecularButton
            variant={isAiActive ? 'surface' : 'primary'}
            size="sm"
            onClick={() => {
              if (activeTab === 'editor') {
                setEditorAiOpen((prev) => !prev);
              } else if (activeTab === 'workspace') {
                setAiPanelOpen(!aiPanelOpen);
              } else {
                setActiveTab('ai-generator');
              }
            }}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {isAiActive ? 'Hide AI' : 'AI Assistant'}
          </SpecularButton>
        </div>

        {/* Compact Navigation Popover for < 900px viewports */}
        {mobileNavOpen && (
          <nav
            aria-label="Mobile Navigation"
            className="absolute left-0 right-0 top-12 z-50 flex flex-wrap gap-1.5 border-b border-white/[0.1] bg-[#0E131D] p-2.5 shadow-2xl min-[900px]:hidden"
          >
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileNavOpen(false);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === item.id
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'bg-[#171F2C] text-[#C2CBD8] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        )}
      </header>

      {authError && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between border-b border-red-800/60 bg-red-950/60 px-4 py-1.5 text-xs text-red-200"
        >
          <span>{authError}</span>
          <button
            type="button"
            onClick={clearAuthError}
            className="font-semibold text-red-100 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {storageWarning && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between border-b border-amber-700/60 bg-amber-950/70 px-4 py-1.5 text-xs text-amber-200"
        >
          <span>{storageWarning}</span>
          <button
            type="button"
            onClick={clearStorageWarning}
            className="font-semibold text-amber-100 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Workspace Area (Dockable, Collapsible, Resizable Industrial IDE) */}
      {activeTab === 'workspace' && !activeProject && (
        <main className="flex flex-1 flex-col items-center justify-center bg-[#14171D] p-6 text-center">
          <div className="max-w-md rounded-lg border border-[#2A313C] bg-[#161A22] p-6 space-y-4">
            <h2 className="text-base font-semibold text-white">No Active PLC Project</h2>
            <p className="text-xs text-[#9AA6B8]">
              Create a new project from the Projects Dashboard, import a PLCopen XML / JSON file, or restore the sample FX5U projects to start editing ladder diagrams.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('projects')}
                className="rounded bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Open Projects Dashboard
              </button>
              <button
                type="button"
                onClick={restoreDemoProjects}
                className="rounded border border-[#2E3744] bg-[#212733] px-3.5 py-2 text-xs font-semibold text-[#E2E8F0] hover:border-blue-500"
              >
                Restore Sample FX5U Projects
              </button>
            </div>
          </div>
        </main>
      )}

      {activeTab === 'workspace' && activeProject && (
        <main
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
          data-testid="workspace-shell"
          data-workspace-preset={workspaceLayout.preset}
        >
          <WorkspaceToolbar
            viewMode={viewMode}
            zoom={zoom}
            leftOpen={leftOpen}
            rightOpen={rightOpen && !aiPanelOpen}
            bottomOpen={bottomOpen}
            bottomHidden={bottomHidden}
            activePreset={workspaceLayout.preset}
            showGrid={workspaceLayout.showGrid}
            isFullscreen={isCanvasFullscreen}
            hasUnsavedChanges={hasUnsavedChanges}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            errorCount={validation.errors}
            simRunning={simulation.running}
            userDisplayName={userDisplayName}
            authLoading={authLoading}
            onToggleLeft={toggleLeftPanel}
            onToggleRight={toggleRightPanel}
            onToggleBottom={toggleBottomPanel}
            onToggleFocusMode={toggleFocusMode}
            onSelectPreset={setWorkspacePreset}
            onResetLayout={resetWorkspaceLayout}
            onToggleGrid={toggleShowGrid}
            onFitWidth={() => setFitWidthSignal((s) => s + 1)}
            onFitHeight={() => setFitHeightSignal((s) => s + 1)}
            onCenterDiagram={() => setCenterSignal((s) => s + 1)}
            onToggleFullscreen={() => setIsCanvasFullscreen((f) => !f)}
            onSaveProject={() => saveActiveProject('Manual Save')}
            onChangeViewMode={setViewMode}
            onInsertContact={insertContact}
            onInsertCoil={insertCoil}
            onInsertInstruction={insertInstruction}
            onAddBranch={addParallelBranch}
            onAddRung={() => addRung()}
            onUndo={undo}
            onRedo={redo}
            onZoomChange={setZoom}
            onValidate={runValidation}
            onToggleSim={() => setSimulationRunning(!simulation.running)}
            onOpenExport={() => setExportModalOpen(true)}
            onSignIn={() => void signInWithGoogle()}
            onSignOut={() => void logOut()}
          />

          <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
            {/* Backdrop for overlay drawers on narrow viewports (< 960px) */}
            {showNarrowBackdrop && (
              <div
                aria-hidden="true"
                data-testid="narrow-drawer-backdrop"
                onClick={() => {
                  if (aiPanelOpen) setAiPanelOpen(false);
                  if (leftOpen) setLeftOpen(false);
                  if (rightOpen) setRightOpen(false);
                }}
                className="absolute inset-0 z-20 bg-black/45"
              />
            )}

            {/* Left Explorer / Devices / Library Panel + Draggable Vertical Splitter */}
            {leftOpen &&
              (isNarrowOverlay ? (
                <div className="absolute inset-y-0 left-0 z-30 flex min-h-0">
                  <LeftExplorerPanel
                    project={activeProject}
                    selectedRungId={selectedRungId}
                    validationIssues={validation.issues}
                    width={effectiveLeftWidth}
                    activeTab={workspaceLayout.leftTab}
                    isOverlay
                    onChangeTab={setLeftTab}
                    onCollapse={() => setLeftOpen(false)}
                    onSelectRung={(id) => {
                      setSelectedRung(id);
                      setLeftOpen(false);
                    }}
                    onAddRung={() => addRung()}
                    onInsertContact={insertContact}
                    onInsertCoil={insertCoil}
                    onInsertInstruction={insertInstruction}
                    onUpsertSymbol={upsertSymbol}
                    onDeleteSymbol={deleteSymbol}
                  />
                </div>
              ) : (
                <>
                  <LeftExplorerPanel
                    project={activeProject}
                    selectedRungId={selectedRungId}
                    validationIssues={validation.issues}
                    width={effectiveLeftWidth}
                    activeTab={workspaceLayout.leftTab}
                    onChangeTab={setLeftTab}
                    onCollapse={() => setLeftOpen(false)}
                    onSelectRung={(id) => setSelectedRung(id)}
                    onAddRung={() => addRung()}
                    onInsertContact={insertContact}
                    onInsertCoil={insertCoil}
                    onInsertInstruction={insertInstruction}
                    onUpsertSymbol={upsertSymbol}
                    onDeleteSymbol={deleteSymbol}
                  />
                  <ResizeHandle
                    orientation="vertical"
                    direction={1}
                    ariaLabel="Resize Explorer panel width"
                    currentValue={workspaceLayout.leftWidth}
                    min={PANEL_BOUNDS.left.min}
                    max={PANEL_BOUNDS.left.max}
                    onResize={setLeftWidth}
                    onReset={() => setLeftWidth(PANEL_BOUNDS.left.default)}
                    testId="resize-handle-left"
                  />
                </>
              ))}

            {/* Center Dominant White Engineering Canvas + Resizable Bottom Dock */}
            <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
              {statusMessage && (
                <div
                  role="status"
                  className="flex shrink-0 items-center justify-between border-b border-blue-200 bg-blue-50 px-4 py-1 text-xs font-medium text-blue-900"
                >
                  <span className="truncate">{statusMessage}</span>
                  <button
                    type="button"
                    onClick={clearStatusMessage}
                    className="ml-3 shrink-0 text-blue-700 hover:text-blue-950 font-semibold"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              <LadderCanvas
                svgRef={svgRef}
                project={activeProject}
                viewMode={viewMode}
                zoom={zoom}
                showGrid={workspaceLayout.showGrid}
                fitWidthSignal={fitWidthSignal}
                fitHeightSignal={fitHeightSignal}
                centerSignal={centerSignal}
                isFullscreen={isCanvasFullscreen}
                onExitFullscreen={() => setIsCanvasFullscreen(false)}
                onAutoZoom={setZoom}
                selectedRungId={selectedRungId}
                selectedElementId={selectedElementId}
                simulation={simulation}
                validationIssues={validation.issues}
                onSelectRung={(rungId) => setSelectedRung(rungId)}
                onSelectElement={(rungId, elementId) => setSelectedElement(rungId, elementId)}
                onUpdateElementAddress={(elementId, newAddress) =>
                  updateElement(elementId, (el) =>
                    el.kind === 'instruction'
                      ? { ...el, address: newAddress, params: { ...el.params, target: newAddress } }
                      : { ...el, address: newAddress }
                  )
                }
                onToggleSimInput={toggleSimInputBit}
                onAddRung={(afterId) => addRung(afterId)}
              />

              {/* Horizontal Splitter above expanded Bottom Panel */}
              {!bottomHidden && bottomOpen && (
                <ResizeHandle
                  orientation="horizontal"
                  direction={-1}
                  ariaLabel="Resize Bottom panel height"
                  currentValue={workspaceLayout.bottomHeight}
                  min={PANEL_BOUNDS.bottom.min}
                  max={PANEL_BOUNDS.bottom.max}
                  onResize={setBottomHeight}
                  onReset={() => setBottomHeight(PANEL_BOUNDS.bottom.default)}
                  testId="resize-handle-bottom"
                />
              )}

              <BottomEngineeringDock
                project={activeProject}
                open={bottomOpen}
                hidden={bottomHidden}
                height={workspaceLayout.bottomHeight}
                activeTab={bottomTab}
                validation={validation}
                simulation={simulation}
                onToggleOpen={toggleBottomPanel}
                onChangeTab={setBottomTab}
                onSelectIssue={(issue) => {
                  if (issue.rungId && issue.elementId) {
                    setSelectedElement(issue.rungId, issue.elementId);
                  } else if (issue.rungId) {
                    setSelectedRung(issue.rungId);
                  }
                }}
                onRunSim={() => setSimulationRunning(true)}
                onPauseSim={() => setSimulationRunning(false)}
                onStepSim={() => stepSimulation(100)}
                onResetSim={resetSimulation}
                onToggleInput={toggleSimInputBit}
                onSetRegister={setSimRegister}
              />
            </div>

            {/* Right Panel: AI Assistant Drawer OR Properties Inspector + Draggable Vertical Splitter */}
            {aiPanelOpen ? (
              isNarrowOverlay ? (
                <div className="absolute inset-y-0 right-0 z-30 flex min-h-0">
                  <Suspense fallback={<RouteLoadingFallback label="Loading AI Assistant..." />}>
                    <AIAssistantDrawer
                      project={activeProject}
                      isSignedIn={Boolean(user)}
                      getIdToken={getIdToken}
                      onClose={() => setAiPanelOpen(false)}
                      onApplyDiagram={applyAIGeneratedRungs}
                    />
                  </Suspense>
                </div>
              ) : (
                <Suspense fallback={<RouteLoadingFallback label="Loading AI Assistant..." />}>
                  <AIAssistantDrawer
                    project={activeProject}
                    isSignedIn={Boolean(user)}
                    getIdToken={getIdToken}
                    onClose={() => setAiPanelOpen(false)}
                    onApplyDiagram={applyAIGeneratedRungs}
                  />
                </Suspense>
              )
            ) : (
              rightOpen &&
              (isNarrowOverlay ? (
                <div className="absolute inset-y-0 right-0 z-30 flex min-h-0">
                  <RightInspectorPanel
                    project={activeProject}
                    selectedRungId={selectedRungId}
                    selectedElementId={selectedElementId}
                    width={effectiveRightWidth}
                    isOverlay
                    onHide={() => setRightOpen(false)}
                    onUpdateElement={updateElement}
                    onDeleteElement={deleteSelectedElement}
                    onMoveElement={moveSelectedElement}
                    onAddParallelBranch={addParallelBranch}
                    onUpdateRung={updateRung}
                    onDuplicateRung={duplicateRung}
                    onDeleteRung={deleteRung}
                    onChangeManufacturer={setProjectManufacturer}
                  />
                </div>
              ) : (
                <>
                  <ResizeHandle
                    orientation="vertical"
                    direction={-1}
                    ariaLabel="Resize Properties Inspector width"
                    currentValue={workspaceLayout.rightWidth}
                    min={PANEL_BOUNDS.right.min}
                    max={PANEL_BOUNDS.right.max}
                    onResize={setRightWidth}
                    onReset={() => setRightWidth(PANEL_BOUNDS.right.default)}
                    testId="resize-handle-right"
                  />
                  <RightInspectorPanel
                    project={activeProject}
                    selectedRungId={selectedRungId}
                    selectedElementId={selectedElementId}
                    width={effectiveRightWidth}
                    onHide={() => setRightOpen(false)}
                    onUpdateElement={updateElement}
                    onDeleteElement={deleteSelectedElement}
                    onMoveElement={moveSelectedElement}
                    onAddParallelBranch={addParallelBranch}
                    onUpdateRung={updateRung}
                    onDuplicateRung={duplicateRung}
                    onDeleteRung={deleteRung}
                    onChangeManufacturer={setProjectManufacturer}
                  />
                </>
              ))
            )}
          </div>
        </main>
      )}

      {activeTab === 'ai-generator' && (
        <Suspense fallback={<RouteLoadingFallback label="Loading AI Generator..." />}>
          <AIGeneratorPage
            onImportIntoEditor={(project) => {
              setPendingEditorImport({
                project,
                token: Date.now(),
                sourceLabel: 'Phase 6 AI Ladder Generator',
              });
              setHasVisitedEditor(true);
              setActiveTab('editor');
            }}
          />
        </Suspense>
      )}

      {/* Lazy-mount UniversalEditorPage on first visit and keep alive afterwards so edits & simulation state persist */}
      {hasVisitedEditor && (
        <div className={activeTab === 'editor' ? 'flex min-h-0 flex-1 overflow-hidden' : 'hidden'}>
          <Suspense fallback={<RouteLoadingFallback label="Loading Ladder Editor..." />}>
            <UniversalEditorPage
              importedProject={pendingEditorImport}
              aiAssistantOpen={editorAiOpen}
              onToggleAiAssistant={() => setEditorAiOpen((prev) => !prev)}
              isVisible={activeTab === 'editor'}
              onDirtyChange={setEditorDirty}
              onProjectSaved={(universalProj) => {
                void (async () => {
                  const { universalProjectToWorkspaceProject } = await import(
                    './core/universal-bridge'
                  );
                  const existing = usePlcStore
                    .getState()
                    .projects.find((p) => p.id === universalProj.id);
                  const converted = universalProjectToWorkspaceProject(universalProj, existing);
                  upsertSyncedWorkspaceProject(converted, { switchTab: false });
                })();
              }}
            />
          </Suspense>
        </div>
      )}

      {activeTab === 'preview' && (
        <Suspense fallback={<RouteLoadingFallback label="Loading Renderer Preview..." />}>
          <LadderPreviewPage />
        </Suspense>
      )}

      {activeTab === 'projects' && (
        <Suspense fallback={<RouteLoadingFallback label="Loading Projects Dashboard..." />}>
          <ProjectsDashboard
            projects={projects}
            activeProject={activeProject}
            hasUnsavedChanges={hasUnsavedChanges}
            userEmail={user?.email ?? null}
            userDisplayName={userDisplayName}
            onSignIn={() => void signInWithGoogle()}
            onSignOut={() => void logOut()}
            onOpenProject={openProject}
            onOpenInEditor={(projectId) => void handleOpenProjectInEditor(projectId)}
            onCreateProject={createNewProject}
            onRenameProject={renameProject}
            onDuplicateProject={duplicateProject}
            onDeleteProject={deleteProject}
            onRestoreDemos={restoreDemoProjects}
            onImportProject={importProject}
            onSaveSnapshot={saveVersionSnapshot}
            onRestoreSnapshot={restoreVersionSnapshot}
          />
        </Suspense>
      )}

      {activeTab === 'manufacturers' && (
        <Suspense fallback={<RouteLoadingFallback label="Loading Manufacturers Matrix..." />}>
          <ManufacturersMatrix
            activeManufacturer={activeProject?.manufacturer ?? 'mitsubishi'}
            onSelectManufacturer={(mfg) => {
              setProjectManufacturer(mfg);
              setActiveTab('workspace');
            }}
            onOpenEditor={() => {
              setHasVisitedEditor(true);
              setActiveTab('editor');
            }}
          />
        </Suspense>
      )}

      {exportModalOpen && activeProject && (
        <Suspense fallback={null}>
          <ExportSafetyModal
            project={activeProject}
            svgElement={svgRef.current}
            onClose={() => setExportModalOpen(false)}
            onApplyConvertedProject={(universalProj, summary) => {
              const converted = universalProjectToWorkspaceProject(universalProj, activeProject);
              commitProjectChange(converted, summary);
            }}
            onImportProject={(universalProj, summary) => {
              const converted = universalProjectToWorkspaceProject(universalProj);
              importProject(converted, [summary]);
              setExportModalOpen(false);
            }}
          />
        </Suspense>
      )}
    </div>
    </MotionConfig>
  );
}
