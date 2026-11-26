import React, { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  Expand,
  FilePlus2,
  Focus,
  FolderOpen,
  GitBranch,
  Grid,
  LayoutGrid,
  Maximize2,
  MessageSquareText,
  Minimize2,
  MoveVertical,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Sparkles,
  Tag,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PLCProject } from '../../../shared-types/src/index.ts';
import type { LadderRenderThemeName } from '../../../ladder-renderer/src/types.ts';
import { FX5U_DEMO_PROJECTS } from '../../../../manufacturers/mitsubishi/index.ts';
import { EDITOR_PRESET_META, type EditorPreset } from '../editorLayout.ts';
import {
  COIL_CATALOGUE,
  CONTACT_CATALOGUE,
  INSTRUCTION_CATALOGUE,
} from '../catalogue.ts';
import { FuseActionButton, SegmentedPillGroup, SpecularButton } from '../../../../src/components/ui/MicroButtons.tsx';

export interface EditorToolbarProps {
  projectName: string;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  hasSelection: boolean;
  errorCount: number;
  warningCount: number;
  isVisible?: boolean;
  zoom: number;
  theme: LadderRenderThemeName;
  showGrid: boolean;
  showDeviceLabels: boolean;
  showComments: boolean;
  leftOpen: boolean;
  rightOpen: boolean;
  bottomOpen: boolean;
  activePreset?: EditorPreset;
  isFullscreen?: boolean;
  simRunning?: boolean;
  viewMode: 'ladder' | 'il';
  onChangeViewMode: (mode: 'ladder' | 'il') => void;
  onLoadFx5uDemo: (project: PLCProject, title: string) => void;
  onOpenFx5uExport: () => void;
  onNewProject: () => void;
  onOpenProjects: () => void;
  onSaveProject: () => void;
  onCreateRung: () => void;
  onInsertCatalogueItem: (itemId: string) => void;
  onBeginBranchPreview: () => void;
  onDeleteSelection: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitToScreen: () => void;
  onFitHeight?: () => void;
  onCenterDiagram?: () => void;
  onToggleFullscreen?: () => void;
  onValidate: () => void;
  onToggleSim?: () => void;
  onChangeTheme: (theme: LadderRenderThemeName) => void;
  onToggleGrid: () => void;
  onToggleDeviceLabels: () => void;
  onToggleComments: () => void;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onToggleBottom: () => void;
  onToggleFocusMode?: () => void;
  onSelectPreset?: (preset: EditorPreset) => void;
  onResetLayout?: () => void;
  aiOpen?: boolean;
  onToggleAi?: () => void;
}

export const EditorToolbar: React.FC<EditorToolbarProps> = ({
  projectName,
  dirty,
  canUndo,
  canRedo,
  hasSelection,
  errorCount,
  warningCount,
  isVisible = true,
  zoom,
  theme,
  showGrid,
  showDeviceLabels,
  showComments,
  leftOpen,
  rightOpen,
  bottomOpen,
  activePreset = 'standard',
  isFullscreen = false,
  simRunning = false,
  viewMode,
  onChangeViewMode,
  onLoadFx5uDemo,
  onOpenFx5uExport,
  onNewProject,
  onOpenProjects,
  onSaveProject,
  onCreateRung,
  onInsertCatalogueItem,
  onBeginBranchPreview,
  onDeleteSelection,
  onUndo,
  onRedo,
  onZoomIn,
  onZoomOut,
  onFitToScreen,
  onFitHeight,
  onCenterDiagram,
  onToggleFullscreen,
  onValidate,
  onToggleSim,
  onChangeTheme,
  onToggleGrid,
  onToggleDeviceLabels,
  onToggleComments,
  onToggleLeft,
  onToggleRight,
  onToggleBottom,
  onToggleFocusMode,
  onSelectPreset,
  onResetLayout,
  aiOpen = false,
  onToggleAi,
}) => {
  const [openMenu, setOpenMenu] = useState<'contact' | 'coil' | 'instruction' | 'fx5u' | null>(null);
  const isFocus = activePreset === 'focus';

  const handlePick = (itemId: string) => {
    onInsertCatalogueItem(itemId);
    setOpenMenu(null);
  };

  return (
    <div
      role="toolbar"
      aria-label="Ladder Editor Toolbar"
      className="relative z-20 flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-white/[0.08] bg-[#10151F] px-2.5 py-1.5 text-xs"
    >
      {/* Left: Panel Controls + Focus + Presets + Project File + Editing Commands */}
      <div className="flex flex-wrap items-center gap-1 min-w-0">
        {onToggleFocusMode && (
          <SpecularButton
            size="xs"
            variant={isFocus ? 'primary' : 'surface'}
            onClick={onToggleFocusMode}
            aria-pressed={isFocus}
            data-testid="editor-focus-mode"
            title={isFocus ? 'Exit Focus Mode (Esc)' : 'Focus Mode — Maximize Canvas (Ctrl+Shift+F)'}
          >
            {isFocus ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5 text-blue-400" />}
            <span className="hidden sm:inline">{isFocus ? 'Exit Focus' : 'Focus'}</span>
          </SpecularButton>
        )}

        {onSelectPreset && (
          <div className="relative inline-flex items-center shrink-0">
            <LayoutGrid aria-hidden="true" className="pointer-events-none absolute left-1.5 h-3 w-3 text-[#8F9BAE]" />
            <select
              aria-label="Editor Layout Preset"
              data-testid="editor-preset-select"
              value={activePreset}
              onChange={(e) => onSelectPreset(e.target.value as EditorPreset)}
              className="rounded border border-[#2E3744] bg-[#12151B] py-1 pl-5 pr-1 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-500 focus:border-blue-500 focus:outline-none"
            >
              {EDITOR_PRESET_META.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {onResetLayout && (
          <button
            type="button"
            onClick={onResetLayout}
            aria-label="Reset editor layout"
            title="Reset Editor Layout"
            className="rounded p-1 text-[#8F9BAE] hover:bg-[#252D3B] hover:text-white shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={onToggleLeft}
          aria-label={leftOpen ? 'Hide Project Explorer' : 'Show Project Explorer'}
          aria-pressed={leftOpen}
          title={leftOpen ? 'Hide Project Explorer' : 'Show Project Explorer'}
          className={`rounded p-1.5 transition-colors shrink-0 ${
            leftOpen ? 'bg-[#252D3B] text-white' : 'text-[#9AA6B8] hover:bg-[#232A36] hover:text-white'
          }`}
        >
          <PanelLeft className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onNewProject}
          title="New Project"
          className="inline-flex items-center gap-1 rounded border border-white/[0.1] bg-[#161D2A] px-1.5 py-1 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-400/60 hover:text-white whitespace-nowrap shrink-0 transition-colors"
        >
          <FilePlus2 className="h-3.5 w-3.5 text-blue-400" />
          New
        </button>

        <button
          type="button"
          onClick={onOpenProjects}
          title="Open Saved Project or Import JSON"
          className="inline-flex items-center gap-1 rounded border border-white/[0.1] bg-[#161D2A] px-1.5 py-1 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-400/60 hover:text-white whitespace-nowrap shrink-0 transition-colors"
        >
          <FolderOpen className="h-3.5 w-3.5 text-blue-400" />
          Open
        </button>

        <FuseActionButton
          size="xs"
          variant={dirty ? 'amber' : 'primary'}
          fuseColorClass="bg-emerald-300"
          onClick={onSaveProject}
          title="Save Project (Ctrl+S)"
        >
          <Save className="h-3.5 w-3.5" />
          {dirty ? 'Save*' : 'Save'}
        </FuseActionButton>

        {/* Mitsubishi FX5U Educational Examples Dropdown */}
        <div className="relative shrink-0">
          <button
            type="button"
            aria-expanded={openMenu === 'fx5u'}
            aria-label="Mitsubishi FX5U Examples"
            title="Load Mitsubishi FX5U Educational Demo Projects (A–F)"
            onClick={() => setOpenMenu(openMenu === 'fx5u' ? null : 'fx5u')}
            className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#212733] px-2 py-1 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-500 whitespace-nowrap"
          >
            <Cpu className="h-3.5 w-3.5 text-amber-400" />
            FX5U
          </button>
          {openMenu === 'fx5u' && (
            <div
              role="menu"
              aria-label="Mitsubishi FX5U Educational Demo Projects"
              className="absolute left-0 top-full mt-1 w-80 rounded border border-[#343E4E] bg-[#161B24] py-1.5 shadow-2xl z-40"
            >
              <div className="border-b border-[#262D38] px-3 pb-1.5 mb-1">
                <div className="text-[11px] font-semibold text-white">
                  Mitsubishi FX5U Examples (Educational Only)
                </div>
                <div className="text-[10px] text-[#8F9BAE]">
                  GX Works3 conventions · Not certified safety circuits
                </div>
              </div>
              {FX5U_DEMO_PROJECTS.map((demo) => (
                <button
                  key={demo.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onLoadFx5uDemo(demo.buildProject(), demo.title);
                    setOpenMenu(null);
                  }}
                  className="flex w-full flex-col gap-0.5 px-3 py-1.5 text-left hover:bg-[#252D3B]"
                >
                  <div className="text-[11.5px] font-semibold text-[#E2E8F0]">
                    {demo.title}
                  </div>
                  <div className="text-[10px] text-[#8F9BAE] leading-snug">
                    {demo.summary}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <span className="mx-0.5 h-4 w-px bg-[#2E3744] shrink-0" aria-hidden="true" />

        <button
          type="button"
          onClick={onCreateRung}
          title="Create New Rung"
          className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#212733] px-1.5 py-1 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-500 whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5 text-blue-400" />
          Rung
        </button>

        {/* Insert Contact Dropdown */}
        <div className="relative shrink-0">
          <button
            type="button"
            aria-expanded={openMenu === 'contact'}
            aria-label="Insert Contact"
            onClick={() => setOpenMenu(openMenu === 'contact' ? null : 'contact')}
            className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#212733] px-1.5 py-1 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-500 whitespace-nowrap"
          >
            Contact
          </button>
          {openMenu === 'contact' && (
            <div
              role="menu"
              aria-label="Contact Types"
              className="absolute left-0 top-full mt-1 w-56 rounded border border-[#343E4E] bg-[#161B24] py-1 shadow-xl z-40"
            >
              {CONTACT_CATALOGUE.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  onClick={() => handlePick(item.id)}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#252D3B]"
                >
                  <span>{item.label}</span>
                  <span className="font-mono text-[10px] text-blue-300">{item.shortCode}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Insert Coil Dropdown */}
        <div className="relative shrink-0">
          <button
            type="button"
            aria-expanded={openMenu === 'coil'}
            aria-label="Insert Coil"
            onClick={() => setOpenMenu(openMenu === 'coil' ? null : 'coil')}
            className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#212733] px-1.5 py-1 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-500 whitespace-nowrap"
          >
            Coil
          </button>
          {openMenu === 'coil' && (
            <div
              role="menu"
              aria-label="Coil Types"
              className="absolute left-0 top-full mt-1 w-52 rounded border border-[#343E4E] bg-[#161B24] py-1 shadow-xl z-40"
            >
              {COIL_CATALOGUE.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  onClick={() => handlePick(item.id)}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#252D3B]"
                >
                  <span>{item.label}</span>
                  <span className="font-mono text-[10px] text-blue-300">{item.shortCode}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Insert Instruction Dropdown */}
        <div className="relative shrink-0">
          <button
            type="button"
            aria-expanded={openMenu === 'instruction'}
            aria-label="Insert Instruction"
            onClick={() => setOpenMenu(openMenu === 'instruction' ? null : 'instruction')}
            className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#212733] px-1.5 py-1 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-500 whitespace-nowrap"
          >
            Instr
          </button>
          {openMenu === 'instruction' && (
            <div
              role="menu"
              aria-label="Instruction Types"
              className="absolute left-0 top-full mt-1 w-60 rounded border border-[#343E4E] bg-[#161B24] py-1 shadow-xl z-40"
            >
              {INSTRUCTION_CATALOGUE.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  onClick={() => handlePick(item.id)}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#252D3B]"
                >
                  <span>{item.label}</span>
                  <span className="font-mono text-[10px] text-blue-300">{item.shortCode}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onBeginBranchPreview}
          aria-label="Add Branch"
          title="Add Parallel Branch"
          className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#212733] px-1.5 py-1 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-500 whitespace-nowrap shrink-0"
        >
          <GitBranch className="h-3.5 w-3.5 text-blue-400" />
          Branch
        </button>

        <button
          type="button"
          onClick={onDeleteSelection}
          disabled={!hasSelection}
          aria-label="Delete"
          title="Delete Selected Element or Branch (Delete)"
          className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#212733] p-1.5 text-[11px] font-medium text-[#E2E8F0] hover:border-red-500 hover:text-red-200 disabled:opacity-40 shrink-0"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>

        <span className="mx-0.5 h-4 w-px bg-[#2E3744] shrink-0" aria-hidden="true" />

        <button
          type="button"
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          onClick={onUndo}
          disabled={!canUndo}
          className="rounded p-1.5 text-[#D7DEE8] hover:bg-[#252D3B] disabled:opacity-35 shrink-0"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Redo"
          title="Redo (Ctrl+Y)"
          onClick={onRedo}
          disabled={!canRedo}
          className="rounded p-1.5 text-[#D7DEE8] hover:bg-[#252D3B] disabled:opacity-35 shrink-0"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Right: Validate + Simulate + Export + View Options + Zoom + Panels */}
      <div className="flex flex-wrap items-center gap-1" title={projectName}>
        {onToggleSim && (
          <SpecularButton
            size="xs"
            variant={simRunning ? 'amber' : 'emerald'}
            onClick={onToggleSim}
            data-testid="editor-toolbar-sim-toggle"
            title={simRunning ? 'Pause Live PLC Simulation' : 'Run Live PLC Simulation'}
          >
            {simRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {simRunning ? 'Pause' : 'Simulate'}
          </SpecularButton>
        )}
        <SpecularButton
          size="xs"
          variant={errorCount > 0 ? 'danger' : 'surface'}
          onClick={onValidate}
          title={`Validate Project (${errorCount} error(s), ${warningCount} warning(s))`}
          aria-label={`Validate (${errorCount}E/${warningCount}W)`}
        >
          <CheckCircle2
            className={`h-3.5 w-3.5 ${
              errorCount > 0 ? 'text-red-200' : warningCount > 0 ? 'text-amber-400' : 'text-emerald-400'
            }`}
          />
          <span className="font-mono tabular-nums text-[10.5px]">
            {errorCount}E/{warningCount}W
          </span>
        </SpecularButton>

        <SpecularButton
          size="xs"
          variant="surface"
          onClick={onOpenFx5uExport}
          title="Mitsubishi FX5U Export, Instruction List & GX Works3 Compatibility Report"
        >
          <Download className="h-3.5 w-3.5 text-blue-400" />
          Export
        </SpecularButton>

        <span className="mx-0.5 h-4 w-px bg-white/[0.1]" aria-hidden="true" />

        {/* Ladder Diagram / Instruction List (IL) Switcher */}
        <SegmentedPillGroup
          layoutId="ed-view-mode"
          ariaLabel="Program View Mode"
          size="xs"
          disableLayoutAnimation={!isVisible}
          value={viewMode}
          onChange={onChangeViewMode}
          items={[
            { id: 'ladder', label: 'Ladder' },
            { id: 'il', label: 'IL' },
          ]}
        />

        <SegmentedPillGroup
          layoutId="ed-theme-mode"
          ariaLabel="Ladder Theme Mode"
          size="xs"
          disableLayoutAnimation={!isVisible}
          value={theme}
          onChange={onChangeTheme}
          items={[
            { id: 'engineering', label: 'Eng', title: 'Engineering Theme' },
            { id: 'modern', label: 'Mod', title: 'Modern Theme' },
          ]}
        />

        <button
          type="button"
          aria-label="Toggle Grid"
          aria-pressed={showGrid}
          title="Toggle Canvas Grid"
          onClick={onToggleGrid}
          className={`rounded p-1.5 shrink-0 ${
            showGrid ? 'bg-[#252D3B] text-blue-300' : 'text-[#8F9BAE] hover:text-white'
          }`}
        >
          <Grid className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Toggle Device Labels"
          aria-pressed={showDeviceLabels}
          title="Toggle Device Labels"
          onClick={onToggleDeviceLabels}
          className={`rounded p-1.5 shrink-0 ${
            showDeviceLabels ? 'bg-[#252D3B] text-blue-300' : 'text-[#8F9BAE] hover:text-white'
          }`}
        >
          <Tag className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Toggle Comments"
          aria-pressed={showComments}
          title="Toggle Comments"
          onClick={onToggleComments}
          className={`rounded p-1.5 shrink-0 ${
            showComments ? 'bg-[#252D3B] text-blue-300' : 'text-[#8F9BAE] hover:text-white'
          }`}
        >
          <MessageSquareText className="h-3.5 w-3.5" />
        </button>

        <span className="mx-0.5 h-4 w-px bg-[#2E3744] shrink-0" aria-hidden="true" />

        <button
          type="button"
          aria-label="Zoom out"
          title="Zoom Out (Ctrl+-)"
          onClick={onZoomOut}
          className="rounded p-1 text-[#C2CBD8] hover:bg-[#252D3B] hover:text-white shrink-0"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <span
          data-testid="editor-zoom-value"
          className="w-10 text-center font-mono text-[11px] text-[#C2CBD8] tabular-nums shrink-0"
        >
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          aria-label="Zoom in"
          title="Zoom In (Ctrl++)"
          onClick={onZoomIn}
          className="rounded p-1 text-[#C2CBD8] hover:bg-[#252D3B] hover:text-white shrink-0"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Fit diagram to screen"
          title="Fit Diagram Width & Content (Ctrl+0)"
          onClick={onFitToScreen}
          className="rounded p-1 text-[#C2CBD8] hover:bg-[#252D3B] hover:text-white shrink-0"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
        {onFitHeight && (
          <button
            type="button"
            aria-label="Fit diagram to height"
            title="Fit Diagram to Height"
            onClick={onFitHeight}
            className="rounded p-1 text-[#C2CBD8] hover:bg-[#252D3B] hover:text-white shrink-0"
          >
            <MoveVertical className="h-3.5 w-3.5" />
          </button>
        )}
        {onCenterDiagram && (
          <button
            type="button"
            aria-label="Center diagram"
            title="Center Diagram & Reset Pan"
            onClick={onCenterDiagram}
            className="rounded p-1 text-[#C2CBD8] hover:bg-[#252D3B] hover:text-white shrink-0"
          >
            <Focus className="h-3.5 w-3.5" />
          </button>
        )}
        {onToggleFullscreen && (
          <button
            type="button"
            aria-label={isFullscreen ? 'Exit fullscreen canvas' : 'Fullscreen canvas'}
            aria-pressed={isFullscreen}
            title={isFullscreen ? 'Exit Fullscreen (Esc)' : 'Toggle Fullscreen Canvas'}
            onClick={onToggleFullscreen}
            className={`rounded p-1 shrink-0 ${
              isFullscreen ? 'bg-blue-600 text-white' : 'text-[#C2CBD8] hover:bg-[#252D3B] hover:text-white'
            }`}
          >
            <Expand className="h-3.5 w-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={onToggleBottom}
          aria-label={bottomOpen ? 'Hide Bottom Panel' : 'Show Bottom Panel'}
          aria-pressed={bottomOpen}
          className={`rounded p-1.5 shrink-0 ${
            bottomOpen ? 'bg-[#252D3B] text-white' : 'text-[#9AA6B8] hover:text-white'
          }`}
        >
          <PanelBottom className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onToggleRight}
          aria-label={rightOpen ? 'Hide Properties Inspector' : 'Show Properties Inspector'}
          aria-pressed={rightOpen}
          className={`rounded p-1.5 shrink-0 ${
            rightOpen ? 'bg-[#252D3B] text-white' : 'text-[#9AA6B8] hover:text-white'
          }`}
        >
          <PanelRight className="h-3.5 w-3.5" />
        </button>
        {onToggleAi && (
          <SpecularButton
            size="xs"
            variant={aiOpen ? 'primary' : 'surface'}
            data-testid="editor-toolbar-ai-toggle"
            onClick={onToggleAi}
            aria-label={aiOpen ? 'Hide Editor AI Assistant' : 'Open Editor AI Assistant'}
            aria-pressed={aiOpen}
            title="Toggle Context-Aware Ladder AI Assistant"
          >
            <Sparkles className="h-3.5 w-3.5 text-blue-300" />
            AI
          </SpecularButton>
        )}
      </div>
    </div>
  );
};
