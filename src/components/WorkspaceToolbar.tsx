import React from 'react';
import {
  CheckCircle2,
  Download,
  Expand,
  Focus,
  GitBranch,
  Grid3X3,
  LayoutGrid,
  LogIn,
  LogOut,
  Maximize2,
  Minimize2,
  MoveVertical,
  PanelBottom,
  PanelBottomClose,
  PanelLeft,
  PanelLeftClose,
  PanelRight,
  PanelRightClose,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Scan,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CoilType, ContactType, InstructionOp } from '../core/types';
import { DiagramViewMode, WorkspacePreset } from '../store/usePlcStore';
import { WORKSPACE_PRESET_META } from '../store/workspaceLayout';
import { FuseActionButton, SegmentedPillGroup, SpecularButton } from './ui/MicroButtons';

interface WorkspaceToolbarProps {
  viewMode: DiagramViewMode;
  zoom: number;
  leftOpen: boolean;
  rightOpen: boolean;
  bottomOpen: boolean;
  bottomHidden: boolean;
  activePreset: WorkspacePreset;
  showGrid: boolean;
  isFullscreen?: boolean;
  hasUnsavedChanges?: boolean;
  canUndo: boolean;
  canRedo: boolean;
  errorCount: number;
  simRunning: boolean;
  userDisplayName: string | null;
  authLoading: boolean;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onToggleBottom: () => void;
  onToggleFocusMode: () => void;
  onSelectPreset: (preset: WorkspacePreset) => void;
  onResetLayout: () => void;
  onToggleGrid: () => void;
  onFitWidth: () => void;
  onFitHeight?: () => void;
  onCenterDiagram?: () => void;
  onToggleFullscreen?: () => void;
  onSaveProject?: () => void;
  onChangeViewMode: (mode: DiagramViewMode) => void;
  onInsertContact: (type: ContactType) => void;
  onInsertCoil: (type: CoilType) => void;
  onInsertInstruction: (op: InstructionOp) => void;
  onAddBranch: () => void;
  onAddRung: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onZoomChange: (nextZoom: number) => void;
  onValidate: () => void;
  onToggleSim: () => void;
  onOpenExport: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

export const WorkspaceToolbar: React.FC<WorkspaceToolbarProps> = ({
  viewMode,
  zoom,
  leftOpen,
  rightOpen,
  bottomOpen,
  bottomHidden,
  activePreset,
  showGrid,
  isFullscreen = false,
  hasUnsavedChanges = false,
  canUndo,
  canRedo,
  errorCount,
  simRunning,
  userDisplayName,
  authLoading,
  onToggleLeft,
  onToggleRight,
  onToggleBottom,
  onToggleFocusMode,
  onSelectPreset,
  onResetLayout,
  onToggleGrid,
  onFitWidth,
  onFitHeight,
  onCenterDiagram,
  onToggleFullscreen,
  onSaveProject,
  onChangeViewMode,
  onInsertContact,
  onInsertCoil,
  onInsertInstruction,
  onAddBranch,
  onAddRung,
  onUndo,
  onRedo,
  onZoomChange,
  onValidate,
  onToggleSim,
  onOpenExport,
  onSignIn,
  onSignOut,
}) => {
  const isFocus = activePreset === 'focus';
  const bottomActive = !bottomHidden && bottomOpen;

  return (
    <div
      role="toolbar"
      aria-label="Ladder Engineering Toolbar"
      className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-white/[0.08] bg-[#10151F] px-2.5 py-1.5 text-xs text-[#D7DEE8]"
    >
      {/* Left: Dockable Panel Toggles + Focus Mode + Presets + Ladder Palette */}
      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
        {/* Independent Panel Visibility Controls */}
        <div
          className="flex items-center gap-0.5 rounded-md border border-white/[0.09] bg-[#0B0F17] p-0.5 shrink-0"
          role="group"
          aria-label="Workspace Panel Controls"
        >
          <button
            type="button"
            onClick={onToggleLeft}
            aria-pressed={leftOpen}
            aria-label={leftOpen ? 'Hide Explorer panel' : 'Show Explorer panel'}
            title={`${leftOpen ? 'Hide' : 'Show'} Explorer Panel (Ctrl+Shift+E)`}
            data-testid="toolbar-toggle-left"
            className={`inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              leftOpen
                ? 'bg-[#252D3B] text-white'
                : 'text-[#8F9BAE] hover:bg-[#1E2430] hover:text-white'
            }`}
          >
            {leftOpen ? <PanelLeftClose className="h-3.5 w-3.5" /> : <PanelLeft className="h-3.5 w-3.5" />}
            <span className="hidden 2xl:inline">Explorer</span>
          </button>

          <button
            type="button"
            onClick={onToggleRight}
            aria-pressed={rightOpen}
            aria-label={rightOpen ? 'Hide Properties Inspector' : 'Show Properties Inspector'}
            title={`${rightOpen ? 'Hide' : 'Show'} Properties Inspector (Ctrl+Shift+P)`}
            data-testid="toolbar-toggle-right"
            className={`inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              rightOpen
                ? 'bg-[#252D3B] text-white'
                : 'text-[#8F9BAE] hover:bg-[#1E2430] hover:text-white'
            }`}
          >
            {rightOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRight className="h-3.5 w-3.5" />}
            <span className="hidden 2xl:inline">Properties</span>
          </button>

          <button
            type="button"
            onClick={onToggleBottom}
            aria-pressed={bottomActive}
            aria-label={bottomActive ? 'Collapse Bottom panel' : 'Show Bottom panel'}
            title={`${bottomActive ? 'Collapse' : 'Expand'} Bottom Panel (Ctrl+Shift+B)`}
            data-testid="toolbar-toggle-bottom"
            className={`inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              bottomActive
                ? 'bg-[#252D3B] text-white'
                : 'text-[#8F9BAE] hover:bg-[#1E2430] hover:text-white'
            }`}
          >
            {bottomActive ? (
              <PanelBottomClose className="h-3.5 w-3.5" />
            ) : (
              <PanelBottom className="h-3.5 w-3.5" />
            )}
            <span className="hidden 2xl:inline">Bottom</span>
          </button>
        </div>

        {/* Focus Mode Primary Toggle */}
        <SpecularButton
          size="xs"
          variant={isFocus ? 'primary' : 'surface'}
          onClick={onToggleFocusMode}
          aria-pressed={isFocus}
          data-testid="toolbar-focus-mode"
          title={
            isFocus
              ? 'Exit Focus Mode and restore previous layout (Ctrl+Shift+F or Esc)'
              : 'Focus Mode — Maximize Ladder Canvas (Ctrl+Shift+F)'
          }
        >
          {isFocus ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5 text-blue-400" />}
          {isFocus ? 'Exit Focus' : 'Focus Mode'}
        </SpecularButton>

        {/* Workspace Layout Preset Selector + Reset */}
        <div className="flex items-center gap-0.5 shrink-0">
          <label htmlFor="workspace-preset-select" className="sr-only">
            Workspace Layout Preset
          </label>
          <div className="relative inline-flex items-center">
            <LayoutGrid
              aria-hidden="true"
              className="pointer-events-none absolute left-1.5 h-3 w-3 text-[#8F9BAE]"
            />
            <select
              id="workspace-preset-select"
              aria-label="Workspace Layout Preset"
              data-testid="workspace-preset-select"
              value={activePreset}
              onChange={(e) => onSelectPreset(e.target.value as WorkspacePreset)}
              title="Switch Workspace Layout Preset"
              className="rounded border border-[#2E3744] bg-[#12151B] py-1 pl-5 pr-1.5 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-500 focus:border-blue-500 focus:outline-none"
            >
              {WORKSPACE_PRESET_META.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={onResetLayout}
            aria-label="Reset workspace layout"
            title="Reset Workspace Layout to defaults"
            data-testid="toolbar-reset-layout"
            className="rounded p-1 text-[#8F9BAE] hover:bg-[#252D3B] hover:text-white transition-colors shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        <span className="mx-0.5 hidden sm:inline h-4 w-px bg-white/[0.1] shrink-0" aria-hidden="true" />

        {/* Segmented Engineering / Design View Switch */}
        <SegmentedPillGroup
          layoutId="ws-view-mode"
          ariaLabel="Diagram View Mode"
          size="xs"
          value={viewMode}
          onChange={onChangeViewMode}
          items={[
            { id: 'engineering', label: 'Eng', title: 'Engineering Schematic View' },
            { id: 'design', label: 'Design', title: 'Design Card View' },
          ]}
        />

        <span className="mx-0.5 hidden sm:inline h-4 w-px bg-white/[0.1] shrink-0" aria-hidden="true" />

        {/* Compact Ladder Insertion Palette */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => onInsertContact('NO')}
            title="Insert Normally Open Contact (-| |-)"
            aria-label="Insert Normally Open Contact"
            className="rounded border border-white/[0.11] bg-gradient-to-b from-[#1C2434] to-[#131924] px-1.5 py-1 font-mono text-[11px] text-[#E6ECF5] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-blue-400/60 hover:text-white active:scale-[0.97] transition-all whitespace-nowrap shrink-0"
          >
            -| |-
          </button>
          <button
            type="button"
            onClick={() => onInsertContact('NC')}
            title="Insert Normally Closed Contact (-|/|-)"
            aria-label="Insert Normally Closed Contact"
            className="rounded border border-white/[0.11] bg-gradient-to-b from-[#1C2434] to-[#131924] px-1.5 py-1 font-mono text-[11px] text-[#E6ECF5] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-blue-400/60 hover:text-white active:scale-[0.97] transition-all whitespace-nowrap shrink-0"
          >
            -|/|-
          </button>
          <button
            type="button"
            onClick={() => onInsertContact('POS_EDGE')}
            title="Insert Positive Edge Contact (-|↑|-)"
            aria-label="Insert Positive Edge Contact"
            className="rounded border border-white/[0.11] bg-gradient-to-b from-[#1C2434] to-[#131924] px-1.5 py-1 font-mono text-[11px] text-[#E6ECF5] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-blue-400/60 hover:text-white active:scale-[0.97] transition-all whitespace-nowrap shrink-0"
          >
            -|↑|-
          </button>
          <button
            type="button"
            onClick={onAddBranch}
            title="Add Parallel OR-Branch"
            className="inline-flex items-center gap-1 rounded border border-white/[0.11] bg-gradient-to-b from-[#1C2434] to-[#131924] px-1.5 py-1 text-[11px] font-medium text-[#E6ECF5] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-blue-400/60 hover:text-white active:scale-[0.97] transition-all whitespace-nowrap shrink-0"
          >
            <GitBranch className="h-3 w-3 text-blue-400" />
            Branch
          </button>
          <button
            type="button"
            onClick={() => onInsertCoil('OUT')}
            title="Insert Output Coil (-( )-)"
            aria-label="Insert Output Coil"
            className="rounded border border-white/[0.11] bg-gradient-to-b from-[#1C2434] to-[#131924] px-1.5 py-1 font-mono text-[11px] text-[#E6ECF5] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-blue-400/60 hover:text-white active:scale-[0.97] transition-all whitespace-nowrap shrink-0"
          >
            -( )-
          </button>
          <button
            type="button"
            onClick={() => onInsertInstruction('TON')}
            title="Insert On-Delay Timer (TON)"
            className="rounded border border-white/[0.11] bg-gradient-to-b from-[#1C2434] to-[#131924] px-1.5 py-1 font-mono text-[11px] text-[#E6ECF5] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-blue-400/60 hover:text-white active:scale-[0.97] transition-all whitespace-nowrap shrink-0"
          >
            TON
          </button>
          <button
            type="button"
            onClick={() => onInsertInstruction('CTU')}
            title="Insert Count-Up Counter (CTU)"
            className="rounded border border-white/[0.11] bg-gradient-to-b from-[#1C2434] to-[#131924] px-1.5 py-1 font-mono text-[11px] text-[#E6ECF5] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-blue-400/60 hover:text-white active:scale-[0.97] transition-all whitespace-nowrap shrink-0"
          >
            CTU
          </button>
          <button
            type="button"
            onClick={onAddRung}
            title="Append New Rung"
            className="inline-flex items-center gap-0.5 rounded border border-white/[0.11] bg-gradient-to-b from-[#1C2434] to-[#131924] px-1.5 py-1 text-[11px] font-medium text-[#E6ECF5] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-blue-400/60 hover:text-white active:scale-[0.97] transition-all whitespace-nowrap shrink-0"
          >
            <Plus className="h-3 w-3" />
            Rung
          </button>
        </div>
      </div>

      {/* Right: Undo/Redo, Zoom/Fit/Center/Fullscreen/Grid, Save, Validate, Simulate, Export, Account */}
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          className="rounded p-1 text-[#C2CBD8] hover:bg-[#252D3B] hover:text-white disabled:opacity-35 disabled:hover:bg-transparent shrink-0"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          aria-label="Redo"
          title="Redo (Ctrl+Y)"
          className="rounded p-1 text-[#C2CBD8] hover:bg-[#252D3B] hover:text-white disabled:opacity-35 disabled:hover:bg-transparent shrink-0"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        <span className="mx-0.5 hidden sm:inline h-4 w-px bg-[#2E3744] shrink-0" aria-hidden="true" />

        <button
          type="button"
          onClick={() => onZoomChange(zoom - 0.1)}
          aria-label="Zoom out"
          title="Zoom Out"
          className="rounded p-1 text-[#C2CBD8] hover:bg-[#252D3B] hover:text-white shrink-0"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onZoomChange(1)}
          title="Reset Zoom to 100%"
          aria-label={`Current zoom ${Math.round(zoom * 100)} percent, click to reset`}
          className="w-9 rounded py-0.5 text-center font-mono text-[11px] text-[#9AA6B8] hover:bg-[#252D3B] hover:text-white tabular-nums shrink-0"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={() => onZoomChange(zoom + 0.1)}
          aria-label="Zoom in"
          title="Zoom In"
          className="rounded p-1 text-[#C2CBD8] hover:bg-[#252D3B] hover:text-white shrink-0"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onFitWidth}
          aria-label="Fit ladder diagram to canvas width"
          title="Fit Ladder to Canvas Width"
          data-testid="toolbar-fit-width"
          className="rounded p-1 text-[#C2CBD8] hover:bg-[#252D3B] hover:text-white shrink-0"
        >
          <Scan className="h-3.5 w-3.5" />
        </button>
        {onFitHeight && (
          <button
            type="button"
            onClick={onFitHeight}
            aria-label="Fit ladder diagram to canvas height"
            title="Fit Diagram to Canvas Height"
            data-testid="toolbar-fit-height"
            className="rounded p-1 text-[#C2CBD8] hover:bg-[#252D3B] hover:text-white shrink-0"
          >
            <MoveVertical className="h-3.5 w-3.5" />
          </button>
        )}
        {onCenterDiagram && (
          <button
            type="button"
            onClick={onCenterDiagram}
            aria-label="Center ladder diagram"
            title="Center Diagram & Reset Pan"
            data-testid="toolbar-center-diagram"
            className="rounded p-1 text-[#C2CBD8] hover:bg-[#252D3B] hover:text-white shrink-0"
          >
            <Focus className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={onToggleGrid}
          aria-pressed={showGrid}
          aria-label={showGrid ? 'Hide canvas grid' : 'Show canvas grid'}
          title={showGrid ? 'Hide Engineering Grid' : 'Show Engineering Grid'}
          data-testid="toolbar-toggle-grid"
          className={`rounded p-1 transition-colors shrink-0 ${
            showGrid ? 'bg-[#252D3B] text-white' : 'text-[#8F9BAE] hover:bg-[#252D3B] hover:text-white'
          }`}
        >
          <Grid3X3 className="h-3.5 w-3.5" />
        </button>
        {onToggleFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-pressed={isFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen canvas' : 'Fullscreen ladder canvas'}
            title={isFullscreen ? 'Exit Fullscreen Canvas (Esc)' : 'Toggle Fullscreen Canvas'}
            data-testid="toolbar-fullscreen-canvas"
            className={`rounded p-1 transition-colors shrink-0 ${
              isFullscreen ? 'bg-blue-600 text-white' : 'text-[#C2CBD8] hover:bg-[#252D3B] hover:text-white'
            }`}
          >
            <Expand className="h-3.5 w-3.5" />
          </button>
        )}

        <span className="mx-0.5 hidden sm:inline h-4 w-px bg-[#2E3744] shrink-0" aria-hidden="true" />

        {onSaveProject && (
          <FuseActionButton
            size="xs"
            variant={hasUnsavedChanges ? 'amber' : 'surface'}
            fuseColorClass={hasUnsavedChanges ? 'bg-amber-300' : 'bg-emerald-400'}
            onClick={onSaveProject}
            aria-label="Save project snapshot"
            title={hasUnsavedChanges ? 'Unsaved changes — Click to Save Snapshot (Ctrl+S)' : 'Saved (Click to create revision snapshot)'}
            data-testid="toolbar-save-project"
          >
            <Save className="h-3 w-3" />
            {hasUnsavedChanges ? 'Save*' : 'Saved'}
          </FuseActionButton>
        )}

        <SpecularButton
          size="xs"
          variant={errorCount > 0 ? 'danger' : 'surface'}
          onClick={onValidate}
          title="Run Deterministic PLC Logic Validation"
        >
          <CheckCircle2 className={`h-3.5 w-3.5 ${errorCount > 0 ? 'text-red-200' : 'text-emerald-400'}`} />
          Validate{errorCount > 0 ? ` (${errorCount})` : ''}
        </SpecularButton>

        <SpecularButton
          size="xs"
          variant={simRunning ? 'amber' : 'emerald'}
          onClick={onToggleSim}
          title={simRunning ? 'Pause PLC Scan Simulation' : 'Start PLC Scan Simulation'}
        >
          {simRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          {simRunning ? 'Pause Sim' : 'Simulate'}
        </SpecularButton>

        <SpecularButton
          size="xs"
          variant="surface"
          onClick={onOpenExport}
          title="Export Ladder Diagram & PLC Code"
        >
          <Download className="h-3.5 w-3.5 text-blue-400" />
          Export
        </SpecularButton>

        {!authLoading &&
          (userDisplayName ? (
            <button
              type="button"
              onClick={onSignOut}
              title={`Signed in as ${userDisplayName} — Click to sign out`}
              className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#161B24] px-2 py-1 text-[11px] font-medium text-[#C2CBD8] hover:border-slate-500 hover:text-white whitespace-nowrap shrink-0"
            >
              <span className="max-w-[72px] truncate">{userDisplayName}</span>
              <LogOut className="h-3 w-3 text-[#8F9BAE]" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              aria-label="Sign in with Google"
              title="Sign in with Google to save projects and chat history"
              className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#161B24] px-2 py-1 text-[11px] font-medium text-[#C2CBD8] hover:border-blue-500 hover:text-white whitespace-nowrap shrink-0"
            >
              <LogIn className="h-3 w-3 text-blue-400" />
              <span className="hidden 2xl:inline">Sign In</span>
            </button>
          ))}
      </div>
    </div>
  );
};
