import { create } from 'zustand';
import {
  CoilType,
  ContactType,
  DeviceSymbolEntry,
  InstructionOp,
  LadderElement,
  LadderRung,
  ManufacturerId,
  PLCProject,
  SimulationState,
  ValidationReport,
} from '../core/types';
import {
  createBasicMotorControlFX5UProject,
  createPaintSprayFX5UProject,
  createStarDeltaFX5UProject,
  createTankPumpSiemensProject,
} from '../core/sample-projects';
import {
  addParallelBranchAroundElement,
  addRungToProject,
  cloneProject,
  createCoilElement,
  createContactElement,
  createInstructionElement,
  deleteElementFromProject,
  deleteRungFromProject,
  duplicateRungInProject,
  getActiveNetworkRungs,
  insertElementIntoProject,
  moveElementInProject,
  nextId,
  renumberRungs,
  saveProjectVersionSnapshot,
  updateElementInProject,
  updateRungMeta,
} from '../core/ladder-ops';
import { validateProject } from '../validation/validator';
import { createInitialSimulationState, executeScanCycle } from '../simulator/scan-engine';
import { getManufacturerAdapter } from '../manufacturers/registry';
import {
  applyWorkspacePreset,
  BottomPanelTab,
  clampBottomHeight,
  clampLeftWidth,
  clampRightWidth,
  createDefaultWorkspaceLayout,
  exitFocusModeState,
  LeftPanelTab,
  loadWorkspaceLayout,
  PANEL_BOUNDS,
  persistWorkspaceLayout,
  reconcileWorkspaceLayoutForViewport,
  selectBottomTabState,
  setBottomHiddenState,
  toggleBottomPanelState,
  toggleFocusModeState,
  toggleLeftPanelState,
  toggleRightPanelState,
  WorkspaceLayoutState,
  WorkspacePreset,
} from './workspaceLayout';

const STORAGE_KEY = 'plc_genius_projects_v1';

export type WorkspaceTab =
  | 'ai-generator'
  | 'editor'
  | 'workspace'
  | 'preview'
  | 'projects'
  | 'manufacturers';
export type DiagramViewMode = 'engineering' | 'design';
export type { BottomPanelTab, LeftPanelTab, WorkspaceLayoutState, WorkspacePreset };

interface CloudSyncHooks {
  onSaveProject?: (project: PLCProject) => void;
  onDeleteProject?: (projectId: string) => void;
}

let cloudSyncHooks: CloudSyncHooks = {};

export function setCloudSyncHooks(hooks: CloudSyncHooks) {
  cloudSyncHooks = hooks;
}

function loadInitialProjects(): PLCProject[] {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PLCProject[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // ignore corrupted storage
    }
  }
  return [
    createPaintSprayFX5UProject(),
    createBasicMotorControlFX5UProject(),
    createStarDeltaFX5UProject(),
    createTankPumpSiemensProject(),
  ];
}

function persistProjects(projects: PLCProject[], changedProject?: PLCProject): string | null {
  let storageErr: string | null = null;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
    } catch (err) {
      storageErr =
        err instanceof Error
          ? `Browser storage limit reached (${err.message}). Export your project JSON or delete older snapshots.`
          : 'Browser storage limit reached. Export your project JSON safely.';
    }
  }
  if (changedProject) {
    cloudSyncHooks.onSaveProject?.(changedProject);
  }
  return storageErr;
}

function projectFingerprint(project: PLCProject): string {
  return JSON.stringify({
    name: project.name,
    manufacturer: project.manufacturer,
    plcModel: project.plcModel,
    programs: project.programs,
    symbols: project.symbols,
  });
}

const EMPTY_VALIDATION_REPORT: ValidationReport = {
  timestamp: new Date().toISOString(),
  manufacturer: 'mitsubishi',
  plcModel: 'MELSEC iQ-F FX5U-32MR/ES',
  isInternalValidationOnly: true,
  errors: 0,
  warnings: 0,
  infos: 0,
  issues: [],
};

const EMPTY_SIMULATION_STATE: SimulationState = {
  running: false,
  scanCount: 0,
  scanTimeMs: 100,
  elapsedMs: 0,
  bits: {},
  prevBits: {},
  registers: {},
  timers: {},
  counters: {},
  energizedElements: {},
  energizedRungs: {},
  energizedBranches: {},
  trace: [],
};

interface PlcStoreState {
  projects: PLCProject[];
  activeProjectId: string | null;
  activeTab: WorkspaceTab;
  viewMode: DiagramViewMode;
  zoom: number;
  selectedRungId: string | null;
  selectedElementId: string | null;
  bottomTab: BottomPanelTab;
  bottomOpen: boolean;
  leftOpen: boolean;
  rightOpen: boolean;
  bottomHidden: boolean;
  workspaceLayout: WorkspaceLayoutState;
  lastViewportWidth: number;
  aiPanelOpen: boolean;
  exportModalOpen: boolean;

  undoStack: PLCProject[];
  redoStack: PLCProject[];
  validation: ValidationReport;
  simulation: SimulationState;
  statusMessage: string | null;
  storageWarning: string | null;
  hasUnsavedChanges: boolean;
  lastSavedFingerprints: Record<string, string>;

  getActiveProject: () => PLCProject | undefined;

  // Navigation & UI
  setActiveTab: (tab: WorkspaceTab) => void;
  setViewMode: (mode: DiagramViewMode) => void;
  setZoom: (zoom: number) => void;
  setSelectedRung: (rungId: string | null) => void;
  setSelectedElement: (rungId: string, elementId: string | null) => void;
  setLeftTab: (tab: LeftPanelTab) => void;
  setBottomTab: (tab: BottomPanelTab) => void;
  setBottomOpen: (open: boolean) => void;
  setBottomHidden: (hidden: boolean) => void;
  setLeftOpen: (open: boolean) => void;
  setRightOpen: (open: boolean) => void;
  toggleLeftPanel: () => void;
  toggleRightPanel: () => void;
  toggleBottomPanel: () => void;
  setLeftWidth: (width: number) => void;
  setRightWidth: (width: number) => void;
  setBottomHeight: (height: number) => void;
  setWorkspacePreset: (preset: WorkspacePreset) => void;
  toggleFocusMode: () => void;
  exitFocusMode: () => void;
  toggleShowGrid: () => void;
  resetWorkspaceLayout: () => void;
  reconcileViewportWidth: (viewportWidth: number) => void;
  setAiPanelOpen: (open: boolean) => void;
  setExportModalOpen: (open: boolean) => void;
  clearStatusMessage: () => void;
  clearStorageWarning: () => void;

  // Document editing (with reliable AST undo/redo)
  commitProjectChange: (nextProject: PLCProject, note?: string) => void;
  undo: () => void;
  redo: () => void;
  addRung: (afterRungId?: string) => void;
  duplicateRung: (rungId: string) => void;
  deleteRung: (rungId: string) => void;
  updateRung: (rungId: string, patch: Partial<Pick<LadderRung, 'title' | 'comment'>>) => void;
  insertContact: (contactType: ContactType) => void;
  insertCoil: (coilType: CoilType) => void;
  insertInstruction: (op: InstructionOp) => void;
  addParallelBranch: () => void;
  deleteSelectedElement: () => void;
  moveSelectedElement: (dir: -1 | 1) => void;
  updateElement: (elementId: string, updater: (el: LadderElement) => LadderElement) => void;
  upsertSymbol: (entry: DeviceSymbolEntry) => void;
  deleteSymbol: (address: string) => void;
  setProjectManufacturer: (mfg: ManufacturerId) => void;
  applyAIGeneratedRungs: (rungs: LadderRung[], symbols: DeviceSymbolEntry[], summary: string) => void;

  // Validation
  runValidation: () => void;

  // Simulation
  setSimulationRunning: (running: boolean) => void;
  stepSimulation: (deltaMs?: number) => void;
  resetSimulation: () => void;
  toggleSimInputBit: (address: string) => void;
  setSimRegister: (address: string, value: number) => void;

  // Project lifecycle & versioning
  openProject: (projectId: string) => void;
  createNewProject: (params: { name: string; manufacturer: ManufacturerId; description: string }) => void;
  renameProject: (projectId: string, newName: string) => void;
  duplicateProject: (projectId: string) => void;
  deleteProject: (projectId: string) => void;
  restoreDemoProjects: () => void;
  saveActiveProject: (note?: string) => void;
  markActiveProjectSaved: () => void;
  importProject: (project: PLCProject, warnings: string[]) => void;
  upsertSyncedWorkspaceProject: (project: PLCProject, options?: { switchTab?: boolean }) => void;
  saveVersionSnapshot: (note: string) => void;
  restoreVersionSnapshot: (version: string) => void;
  mergeCloudProjects: (remoteProjects: PLCProject[]) => void;
}

const initialProjects = loadInitialProjects();
const firstProject = initialProjects[0];
const firstRungId = firstProject ? getActiveNetworkRungs(firstProject)[0]?.id ?? null : null;
const initialWorkspaceLayout = loadWorkspaceLayout();
const initialViewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1440;
const initialFingerprints: Record<string, string> = {};
for (const p of initialProjects) {
  initialFingerprints[p.id] = projectFingerprint(p);
}

function applyLayoutUpdate(
  set: (partial: Partial<PlcStoreState>) => void,
  nextLayout: WorkspaceLayoutState,
  extra?: Partial<PlcStoreState>
) {
  persistWorkspaceLayout(nextLayout);
  set({
    workspaceLayout: nextLayout,
    leftOpen: nextLayout.leftOpen,
    rightOpen: nextLayout.rightOpen,
    bottomOpen: nextLayout.bottomOpen,
    bottomHidden: nextLayout.bottomHidden,
    bottomTab: nextLayout.bottomTab,
    ...extra,
  });
}

export const usePlcStore = create<PlcStoreState>((set, get) => ({
  projects: initialProjects,
  activeProjectId: firstProject?.id ?? null,
  activeTab: 'workspace',
  viewMode: 'engineering',
  zoom: 1,
  selectedRungId: firstRungId,
  selectedElementId: null,
  bottomTab: initialWorkspaceLayout.bottomTab,
  bottomOpen: initialWorkspaceLayout.bottomOpen,
  leftOpen: initialWorkspaceLayout.leftOpen,
  rightOpen: initialWorkspaceLayout.rightOpen,
  bottomHidden: initialWorkspaceLayout.bottomHidden,
  workspaceLayout: initialWorkspaceLayout,
  lastViewportWidth: initialViewportWidth,
  aiPanelOpen: false,
  exportModalOpen: false,

  undoStack: [],
  redoStack: [],
  validation: firstProject ? validateProject(firstProject) : EMPTY_VALIDATION_REPORT,
  simulation: firstProject ? createInitialSimulationState(firstProject) : EMPTY_SIMULATION_STATE,
  statusMessage: null,
  storageWarning: null,
  hasUnsavedChanges: false,
  lastSavedFingerprints: initialFingerprints,

  getActiveProject() {
    const { projects, activeProjectId } = get();
    if (projects.length === 0) return undefined;
    return (activeProjectId ? projects.find((p) => p.id === activeProjectId) : undefined) ?? projects[0];
  },

  setActiveTab: (activeTab) => set({ activeTab }),
  setViewMode: (viewMode) => set({ viewMode }),
  setZoom: (zoom) => set({ zoom: Math.min(1.8, Math.max(0.45, Number(zoom.toFixed(2)))) }),
  setSelectedRung: (selectedRungId) => set({ selectedRungId, selectedElementId: null }),
  setSelectedElement: (rungId, elementId) =>
    set({ selectedRungId: rungId, selectedElementId: elementId }),
  setLeftTab: (leftTab) => {
    const next = { ...get().workspaceLayout, leftTab, leftOpen: true };
    applyLayoutUpdate(set, next);
  },
  setBottomTab: (bottomTab) => {
    const next = selectBottomTabState(get().workspaceLayout, bottomTab);
    applyLayoutUpdate(set, next);
  },
  setBottomOpen: (bottomOpen) => {
    const curr = get().workspaceLayout;
    const next: WorkspaceLayoutState = {
      ...curr,
      bottomOpen,
      bottomHidden: bottomOpen ? false : curr.bottomHidden,
    };
    applyLayoutUpdate(set, next);
  },
  setBottomHidden: (hidden) => {
    const next = setBottomHiddenState(get().workspaceLayout, hidden);
    applyLayoutUpdate(set, next);
  },
  setLeftOpen: (leftOpen) => {
    const curr = get().workspaceLayout;
    const next: WorkspaceLayoutState = {
      ...curr,
      leftOpen,
      preset: leftOpen && curr.preset === 'focus' ? 'standard' : curr.preset,
      previousBeforeFocus: leftOpen && curr.preset === 'focus' ? null : curr.previousBeforeFocus,
    };
    applyLayoutUpdate(set, next);
  },
  setRightOpen: (rightOpen) => {
    const curr = get().workspaceLayout;
    const next: WorkspaceLayoutState = {
      ...curr,
      rightOpen,
      preset: rightOpen && curr.preset === 'focus' ? 'standard' : curr.preset,
      previousBeforeFocus: rightOpen && curr.preset === 'focus' ? null : curr.previousBeforeFocus,
    };
    applyLayoutUpdate(set, next, rightOpen ? { aiPanelOpen: false } : undefined);
  },
  toggleLeftPanel: () => {
    const isNarrow =
      (typeof window !== 'undefined' ? window.innerWidth : get().lastViewportWidth) <
      PANEL_BOUNDS.narrowOverlayBreakpoint;
    const next = toggleLeftPanelState(get().workspaceLayout, isNarrow);
    applyLayoutUpdate(set, next);
  },
  toggleRightPanel: () => {
    const state = get();
    const isNarrow =
      (typeof window !== 'undefined' ? window.innerWidth : state.lastViewportWidth) <
      PANEL_BOUNDS.narrowOverlayBreakpoint;
    if (state.aiPanelOpen) {
      const next: WorkspaceLayoutState = {
        ...state.workspaceLayout,
        rightOpen: true,
        leftOpen: isNarrow ? false : state.workspaceLayout.leftOpen,
      };
      applyLayoutUpdate(set, next, { aiPanelOpen: false });
      return;
    }
    const next = toggleRightPanelState(state.workspaceLayout, isNarrow);
    applyLayoutUpdate(set, next);
  },
  toggleBottomPanel: () => {
    const next = toggleBottomPanelState(get().workspaceLayout);
    applyLayoutUpdate(set, next);
  },
  setLeftWidth: (width) => {
    const next: WorkspaceLayoutState = {
      ...get().workspaceLayout,
      leftWidth: clampLeftWidth(width),
    };
    applyLayoutUpdate(set, next);
  },
  setRightWidth: (width) => {
    const next: WorkspaceLayoutState = {
      ...get().workspaceLayout,
      rightWidth: clampRightWidth(width),
    };
    applyLayoutUpdate(set, next);
  },
  setBottomHeight: (height) => {
    const next: WorkspaceLayoutState = {
      ...get().workspaceLayout,
      bottomHeight: clampBottomHeight(height),
    };
    applyLayoutUpdate(set, next);
  },
  setWorkspacePreset: (preset) => {
    const next = applyWorkspacePreset(get().workspaceLayout, preset);
    applyLayoutUpdate(set, next, preset === 'focus' ? { aiPanelOpen: false } : undefined);
  },
  toggleFocusMode: () => {
    const next = toggleFocusModeState(get().workspaceLayout);
    applyLayoutUpdate(set, next, next.preset === 'focus' ? { aiPanelOpen: false } : undefined);
  },
  exitFocusMode: () => {
    const next = exitFocusModeState(get().workspaceLayout);
    applyLayoutUpdate(set, next);
  },
  toggleShowGrid: () => {
    const curr = get().workspaceLayout;
    const next: WorkspaceLayoutState = { ...curr, showGrid: !curr.showGrid };
    applyLayoutUpdate(set, next);
  },
  resetWorkspaceLayout: () => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
    const next = createDefaultWorkspaceLayout(vw);
    applyLayoutUpdate(set, next, {
      aiPanelOpen: false,
      zoom: 1,
      statusMessage: 'Workspace layout reset to defaults.',
    });
  },
  reconcileViewportWidth: (viewportWidth) => {
    const state = get();
    const reconciled = reconcileWorkspaceLayoutForViewport(
      state.workspaceLayout,
      state.lastViewportWidth,
      viewportWidth
    );
    if (reconciled !== state.workspaceLayout) {
      applyLayoutUpdate(set, reconciled, { lastViewportWidth: viewportWidth });
    } else if (viewportWidth !== state.lastViewportWidth) {
      set({ lastViewportWidth: viewportWidth });
    }
  },
  setAiPanelOpen: (aiPanelOpen) => set({ aiPanelOpen }),
  setExportModalOpen: (exportModalOpen) => set({ exportModalOpen }),
  clearStatusMessage: () => set({ statusMessage: null }),
  clearStorageWarning: () => set({ storageWarning: null }),

  commitProjectChange(nextProject, note) {
    const state = get();
    const current = state.getActiveProject();
    if (!current) return;
    const undoStack = [...state.undoStack.slice(-29), cloneProject(current)];
    const projects = state.projects.map((p) => (p.id === nextProject.id ? nextProject : p));
    const warn = persistProjects(projects, nextProject);
    const savedFp = state.lastSavedFingerprints[nextProject.id] ?? projectFingerprint(current);
    const isDirty = projectFingerprint(nextProject) !== savedFp;
    set({
      projects,
      undoStack,
      redoStack: [],
      validation: validateProject(nextProject),
      hasUnsavedChanges: isDirty,
      storageWarning: warn ?? state.storageWarning,
      statusMessage: note ?? null,
    });
  },

  undo() {
    const state = get();
    if (state.undoStack.length === 0) return;
    const current = state.getActiveProject();
    if (!current) return;
    const previous = state.undoStack[state.undoStack.length - 1];
    const projects = state.projects.map((p) => (p.id === previous.id ? previous : p));
    const warn = persistProjects(projects, previous);
    const savedFp = state.lastSavedFingerprints[previous.id];
    const isDirty = savedFp ? projectFingerprint(previous) !== savedFp : false;
    set({
      projects,
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [...state.redoStack, cloneProject(current)],
      validation: validateProject(previous),
      selectedElementId: null,
      hasUnsavedChanges: isDirty,
      storageWarning: warn ?? state.storageWarning,
      statusMessage: 'Undid last ladder modification.',
    });
  },

  redo() {
    const state = get();
    if (state.redoStack.length === 0) return;
    const current = state.getActiveProject();
    if (!current) return;
    const next = state.redoStack[state.redoStack.length - 1];
    const projects = state.projects.map((p) => (p.id === next.id ? next : p));
    const warn = persistProjects(projects, next);
    const savedFp = state.lastSavedFingerprints[next.id];
    const isDirty = savedFp ? projectFingerprint(next) !== savedFp : false;
    set({
      projects,
      undoStack: [...state.undoStack, cloneProject(current)],
      redoStack: state.redoStack.slice(0, -1),
      validation: validateProject(next),
      selectedElementId: null,
      hasUnsavedChanges: isDirty,
      storageWarning: warn ?? state.storageWarning,
      statusMessage: 'Redid ladder modification.',
    });
  },

  addRung(afterRungId) {
    const state = get();
    const proj = state.getActiveProject();
    if (!proj) return;
    const res = addRungToProject(proj, afterRungId ?? state.selectedRungId ?? undefined);
    state.commitProjectChange(res.project, 'Added new rung.');
    set({ selectedRungId: res.newRungId, selectedElementId: null });
  },

  duplicateRung(rungId) {
    const state = get();
    const proj = state.getActiveProject();
    if (!proj) return;
    const res = duplicateRungInProject(proj, rungId);
    state.commitProjectChange(res.project, 'Duplicated rung.');
    set({ selectedRungId: res.newRungId, selectedElementId: null });
  },

  deleteRung(rungId) {
    const state = get();
    const proj = state.getActiveProject();
    if (!proj) return;
    if (getActiveNetworkRungs(proj).length <= 1) {
      set({ statusMessage: 'At least one rung is required in a network.' });
      return;
    }
    const next = deleteRungFromProject(proj, rungId);
    const remainingFirst = getActiveNetworkRungs(next)[0]?.id ?? null;
    state.commitProjectChange(next, 'Deleted rung.');
    set({ selectedRungId: remainingFirst, selectedElementId: null });
  },

  updateRung(rungId, patch) {
    const state = get();
    const proj = state.getActiveProject();
    if (!proj) return;
    const next = updateRungMeta(proj, rungId, patch);
    state.commitProjectChange(next);
  },

  insertContact(contactType) {
    const state = get();
    const proj = state.getActiveProject();
    if (!proj) return;
    const rungId = state.selectedRungId ?? getActiveNetworkRungs(proj)[0]?.id;
    if (!rungId) return;
    const el = createContactElement(proj.manufacturer, contactType);
    const res = insertElementIntoProject(proj, rungId, el, state.selectedElementId);
    state.commitProjectChange(res.project, `Inserted ${contactType} contact (${el.address}).`);
    set({ selectedRungId: rungId, selectedElementId: res.insertedId });
  },

  insertCoil(coilType) {
    const state = get();
    const proj = state.getActiveProject();
    if (!proj) return;
    const rungId = state.selectedRungId ?? getActiveNetworkRungs(proj)[0]?.id;
    if (!rungId) return;
    const el = createCoilElement(proj.manufacturer, coilType);
    const res = insertElementIntoProject(proj, rungId, el, state.selectedElementId);
    state.commitProjectChange(res.project, `Inserted ${coilType} coil (${el.address}).`);
    set({ selectedRungId: rungId, selectedElementId: res.insertedId });
  },

  insertInstruction(op) {
    const state = get();
    const proj = state.getActiveProject();
    if (!proj) return;
    const rungId = state.selectedRungId ?? getActiveNetworkRungs(proj)[0]?.id;
    if (!rungId) return;
    const el = createInstructionElement(proj.manufacturer, op);
    const res = insertElementIntoProject(proj, rungId, el, state.selectedElementId);
    state.commitProjectChange(res.project, `Inserted ${op} instruction (${el.address}).`);
    set({ selectedRungId: rungId, selectedElementId: res.insertedId });
  },

  addParallelBranch() {
    const state = get();
    const proj = state.getActiveProject();
    if (!proj) return;
    const rungId = state.selectedRungId ?? getActiveNetworkRungs(proj)[0]?.id;
    if (!rungId) return;
    const res = addParallelBranchAroundElement(proj, rungId, state.selectedElementId ?? '');
    state.commitProjectChange(res.project, 'Added parallel OR-branch.');
    if (res.newElementId) {
      set({ selectedRungId: rungId, selectedElementId: res.newElementId });
    }
  },

  deleteSelectedElement() {
    const state = get();
    const proj = state.getActiveProject();
    if (!proj || !state.selectedElementId) return;
    const next = deleteElementFromProject(proj, state.selectedElementId);
    state.commitProjectChange(next, 'Deleted element.');
    set({ selectedElementId: null });
  },

  moveSelectedElement(dir) {
    const state = get();
    const proj = state.getActiveProject();
    if (!proj || !state.selectedElementId) return;
    const next = moveElementInProject(proj, state.selectedElementId, dir);
    state.commitProjectChange(next);
  },

  updateElement(elementId, updater) {
    const state = get();
    const proj = state.getActiveProject();
    if (!proj) return;
    const next = updateElementInProject(proj, elementId, updater);
    state.commitProjectChange(next);
  },

  upsertSymbol(entry) {
    const state = get();
    const proj = state.getActiveProject();
    if (!proj) return;
    const next = cloneProject(proj);
    const idx = next.symbols.findIndex(
      (s) => s.address.toUpperCase() === entry.address.toUpperCase()
    );
    if (idx >= 0) next.symbols[idx] = entry;
    else next.symbols.push(entry);
    next.updatedAt = new Date().toISOString();
    state.commitProjectChange(next, `Saved symbol ${entry.address} (${entry.symbol}).`);
  },

  deleteSymbol(address) {
    const state = get();
    const proj = state.getActiveProject();
    if (!proj) return;
    const next = cloneProject(proj);
    next.symbols = next.symbols.filter((s) => s.address.toUpperCase() !== address.toUpperCase());
    next.updatedAt = new Date().toISOString();
    state.commitProjectChange(next, `Removed symbol ${address}.`);
  },

  setProjectManufacturer(mfg) {
    const state = get();
    const proj = state.getActiveProject();
    if (!proj) return;
    const next = cloneProject(proj);
    const adapter = getManufacturerAdapter(mfg);
    next.manufacturer = mfg;
    next.plcModel = adapter.plcModel;
    next.firmware = adapter.firmwareRange;
    next.updatedAt = new Date().toISOString();
    state.commitProjectChange(next, `Switched target PLC to ${adapter.name} ${adapter.plcModel}.`);
    set({ simulation: createInitialSimulationState(next) });
  },

  applyAIGeneratedRungs(rungs, symbols, summary) {
    const state = get();
    const proj = state.getActiveProject();
    if (!proj) return;
    const next = cloneProject(proj);
    next.programs[0].networks[0].rungs = renumberRungs(rungs);
    for (const sym of symbols) {
      const idx = next.symbols.findIndex(
        (s) => s.address.toUpperCase() === sym.address.toUpperCase()
      );
      if (idx >= 0) next.symbols[idx] = sym;
      else next.symbols.push(sym);
    }
    const versioned = saveProjectVersionSnapshot(next, `AI Update: ${summary.slice(0, 60)}`);
    state.commitProjectChange(versioned, 'Applied AI-generated structured ladder diagram & ran validation.');
    const firstId = versioned.programs[0].networks[0].rungs[0]?.id ?? null;
    const nextLayout = selectBottomTabState(get().workspaceLayout, 'validation');
    applyLayoutUpdate(set, nextLayout, {
      selectedRungId: firstId,
      selectedElementId: null,
      simulation: createInitialSimulationState(versioned),
    });
  },

  runValidation() {
    const proj = get().getActiveProject();
    if (!proj) return;
    const report = validateProject(proj);
    const nextLayout = selectBottomTabState(get().workspaceLayout, 'validation');
    applyLayoutUpdate(set, nextLayout, {
      validation: report,
      statusMessage: `Validation complete: ${report.errors} error(s), ${report.warnings} warning(s).`,
    });
  },

  setSimulationRunning(running) {
    const state = get();
    if (!state.getActiveProject()) return;
    const nextSim: SimulationState = {
      ...state.simulation,
      running,
      trace: [
        {
          scan: state.simulation.scanCount,
          event: running ? 'Simulator entered RUN mode.' : 'Simulator PAUSED.',
          timestamp: new Date().toLocaleTimeString(),
        },
        ...state.simulation.trace.slice(0, 59),
      ],
    };
    if (running && state.workspaceLayout.preset !== 'focus' && !state.workspaceLayout.bottomHidden) {
      const nextLayout = selectBottomTabState(state.workspaceLayout, 'simulation');
      applyLayoutUpdate(set, nextLayout, { simulation: nextSim });
      return;
    }
    set({ simulation: nextSim });
  },

  stepSimulation(deltaMs = 100) {
    const state = get();
    const proj = state.getActiveProject();
    if (!proj) return;
    const nextSim = executeScanCycle(proj, state.simulation, deltaMs);
    set({ simulation: nextSim });
  },

  resetSimulation() {
    const proj = get().getActiveProject();
    if (!proj) return;
    set({
      simulation: createInitialSimulationState(proj),
      statusMessage: 'Simulation state reset.',
    });
  },

  toggleSimInputBit(address) {
    const state = get();
    const addr = address.trim().toUpperCase();
    const proj = state.getActiveProject();
    if (!proj) return;
    const currentVal = Boolean(state.simulation.bits[addr]);
    const updatedSim: SimulationState = {
      ...state.simulation,
      bits: { ...state.simulation.bits, [addr]: !currentVal },
      trace: [
        {
          scan: state.simulation.scanCount,
          event: `Input ${addr} forced ${!currentVal ? 'ON' : 'OFF'}.`,
          timestamp: new Date().toLocaleTimeString(),
        },
        ...state.simulation.trace.slice(0, 59),
      ],
    };
    const afterScan = state.simulation.running
      ? executeScanCycle(proj, updatedSim, 50)
      : updatedSim;
    set({ simulation: afterScan });
  },

  setSimRegister(address, value) {
    const addr = address.trim().toUpperCase();
    set((s) => ({
      simulation: {
        ...s.simulation,
        registers: { ...s.simulation.registers, [addr]: value },
      },
    }));
  },

  openProject(projectId) {
    const state = get();
    const target = state.projects.find((p) => p.id === projectId);
    if (!target) return;
    const firstRung = getActiveNetworkRungs(target)[0]?.id ?? null;
    const savedFp = state.lastSavedFingerprints[target.id] ?? projectFingerprint(target);
    set({
      activeProjectId: target.id,
      activeTab: 'workspace',
      selectedRungId: firstRung,
      selectedElementId: null,
      undoStack: [],
      redoStack: [],
      validation: validateProject(target),
      simulation: createInitialSimulationState(target),
      hasUnsavedChanges: projectFingerprint(target) !== savedFp,
      lastSavedFingerprints: { ...state.lastSavedFingerprints, [target.id]: savedFp },
      statusMessage: `Opened project "${target.name}".`,
    });
  },

  createNewProject({ name, manufacturer, description }) {
    const adapter = getManufacturerAdapter(manufacturer);
    const now = new Date().toISOString();
    const defaultIn =
      manufacturer === 'mitsubishi'
        ? 'X0'
        : manufacturer === 'siemens'
          ? '%I0.0'
          : manufacturer === 'rockwell'
            ? 'Local:1:I.Data.0'
            : manufacturer === 'schneider'
              ? '%IX0.0'
              : 'I_Start';
    const defaultOut =
      manufacturer === 'mitsubishi'
        ? 'Y0'
        : manufacturer === 'siemens'
          ? '%Q0.0'
          : manufacturer === 'rockwell'
            ? 'Local:2:O.Data.0'
            : manufacturer === 'schneider'
              ? '%QX0.0'
              : 'Q_Motor';

    const rungId = nextId('rung');
    const programs: PLCProject['programs'] = [
      {
        id: nextId('prog'),
        name: 'MAIN',
        programType: 'MAIN',
        networks: [
          {
            id: nextId('net'),
            name: 'Main_Control',
            description: description || 'Primary ladder control network',
            rungs: [
              {
                id: rungId,
                number: 0,
                title: 'Initial Control Rung',
                comment: 'Starter rung — edit contacts, coils, or use AI Assistant to expand.',
                inputNodes: [
                  {
                    id: nextId('node'),
                    nodeType: 'element',
                    element: {
                      id: nextId('el'),
                      kind: 'contact',
                      contactType: 'NO',
                      address: defaultIn,
                      symbol: 'START_PB',
                    },
                  },
                ],
                outputs: [
                  {
                    id: nextId('el'),
                    kind: 'coil',
                    coilType: 'OUT',
                    address: defaultOut,
                    symbol: 'MAIN_OUT',
                  },
                ],
              },
            ],
          },
        ],
      },
    ];
    const symbols: DeviceSymbolEntry[] = [
      { address: defaultIn, symbol: 'START_PB', category: 'INPUT', dataType: 'BOOL', comment: 'Start Input' },
      { address: defaultOut, symbol: 'MAIN_OUT', category: 'OUTPUT', dataType: 'BOOL', comment: 'Main Output' },
    ];
    const proj: PLCProject = {
      id: nextId('proj'),
      name: name.trim() || 'Untitled_PLC_Project',
      description: description.trim() || `${adapter.name} ${adapter.plcModel} project`,
      manufacturer,
      plcModel: adapter.plcModel,
      firmware: adapter.firmwareRange,
      version: '1.0.0',
      createdAt: now,
      updatedAt: now,
      programs,
      symbols,
      history: [
        {
          version: '1.0.0',
          timestamp: now,
          note: 'Project created',
          programs: JSON.parse(JSON.stringify(programs)),
          symbols: JSON.parse(JSON.stringify(symbols)),
        },
      ],
    };
    const state = get();
    const projects = [proj, ...state.projects];
    const warn = persistProjects(projects, proj);
    set({
      projects,
      activeProjectId: proj.id,
      activeTab: 'workspace',
      selectedRungId: rungId,
      selectedElementId: null,
      undoStack: [],
      redoStack: [],
      validation: validateProject(proj),
      simulation: createInitialSimulationState(proj),
      hasUnsavedChanges: false,
      lastSavedFingerprints: {
        ...state.lastSavedFingerprints,
        [proj.id]: projectFingerprint(proj),
      },
      storageWarning: warn ?? state.storageWarning,
      statusMessage: `Created project "${proj.name}" for ${adapter.plcModel}.`,
    });
  },

  renameProject(projectId, newName) {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const state = get();
    const target = state.projects.find((p) => p.id === projectId);
    if (!target) return;
    const updated: PLCProject = {
      ...target,
      name: trimmed,
      updatedAt: new Date().toISOString(),
    };
    const projects = state.projects.map((p) => (p.id === projectId ? updated : p));
    const warn = persistProjects(projects, updated);
    set({
      projects,
      storageWarning: warn ?? state.storageWarning,
      statusMessage: `Renamed project to "${trimmed}".`,
    });
  },

  duplicateProject(projectId) {
    const state = get();
    const src = state.projects.find((p) => p.id === projectId);
    if (!src) return;
    const copy = cloneProject(src);
    copy.id = nextId('proj');
    copy.name = `${src.name}_Copy`;
    copy.createdAt = new Date().toISOString();
    copy.updatedAt = copy.createdAt;
    const projects = [copy, ...state.projects];
    const warn = persistProjects(projects, copy);
    set({
      projects,
      lastSavedFingerprints: {
        ...state.lastSavedFingerprints,
        [copy.id]: projectFingerprint(copy),
      },
      storageWarning: warn ?? state.storageWarning,
      statusMessage: `Duplicated "${src.name}".`,
    });
  },

  deleteProject(projectId) {
    const state = get();
    const remaining = state.projects.filter((p) => p.id !== projectId);
    const warn = persistProjects(remaining);
    cloudSyncHooks.onDeleteProject?.(projectId);
    if (remaining.length === 0) {
      set({
        projects: [],
        activeProjectId: null,
        selectedRungId: null,
        selectedElementId: null,
        undoStack: [],
        redoStack: [],
        validation: EMPTY_VALIDATION_REPORT,
        simulation: EMPTY_SIMULATION_STATE,
        hasUnsavedChanges: false,
        storageWarning: warn ?? state.storageWarning,
        statusMessage: 'Deleted project. Create or load a project to resume.',
      });
      return;
    }
    const nextActive =
      state.activeProjectId === projectId ? remaining[0] : (state.getActiveProject() ?? remaining[0]);
    const nextRung = getActiveNetworkRungs(nextActive)[0]?.id ?? null;
    set({
      projects: remaining,
      activeProjectId: nextActive.id,
      selectedRungId: nextRung,
      selectedElementId: null,
      validation: validateProject(nextActive),
      simulation: createInitialSimulationState(nextActive),
      hasUnsavedChanges: false,
      storageWarning: warn ?? state.storageWarning,
      statusMessage: 'Deleted project.',
    });
  },

  restoreDemoProjects() {
    const demos = [
      createPaintSprayFX5UProject(),
      createBasicMotorControlFX5UProject(),
      createStarDeltaFX5UProject(),
      createTankPumpSiemensProject(),
    ];
    const fps: Record<string, string> = {};
    for (const d of demos) fps[d.id] = projectFingerprint(d);
    const warn = persistProjects(demos, demos[0]);
    set({
      projects: demos,
      activeProjectId: demos[0].id,
      selectedRungId: getActiveNetworkRungs(demos[0])[0]?.id ?? null,
      selectedElementId: null,
      undoStack: [],
      redoStack: [],
      validation: validateProject(demos[0]),
      simulation: createInitialSimulationState(demos[0]),
      hasUnsavedChanges: false,
      lastSavedFingerprints: fps,
      storageWarning: warn ?? null,
      statusMessage: 'Restored sample industrial ladder projects.',
    });
  },

  saveActiveProject(note) {
    const state = get();
    const current = state.getActiveProject();
    if (!current) return;
    const saved = note
      ? saveProjectVersionSnapshot(current, note.trim() || 'Manual save')
      : { ...cloneProject(current), updatedAt: new Date().toISOString() };
    const projects = state.projects.map((p) => (p.id === saved.id ? saved : p));
    const warn = persistProjects(projects, saved);
    set({
      projects,
      hasUnsavedChanges: false,
      lastSavedFingerprints: {
        ...state.lastSavedFingerprints,
        [saved.id]: projectFingerprint(saved),
      },
      storageWarning: warn ?? state.storageWarning,
      statusMessage: `Saved project "${saved.name}" (v${saved.version}).`,
    });
  },

  markActiveProjectSaved() {
    const state = get();
    const current = state.getActiveProject();
    if (!current) return;
    set({
      hasUnsavedChanges: false,
      lastSavedFingerprints: {
        ...state.lastSavedFingerprints,
        [current.id]: projectFingerprint(current),
      },
    });
  },

  importProject(project, warnings) {
    const state = get();
    const exists = state.projects.some((p) => p.id === project.id);
    const projects = exists
      ? state.projects.map((p) => (p.id === project.id ? project : p))
      : [project, ...state.projects];
    const warn = persistProjects(projects, project);
    const firstRung = getActiveNetworkRungs(project)[0]?.id ?? null;
    set({
      projects,
      activeProjectId: project.id,
      activeTab: 'workspace',
      selectedRungId: firstRung,
      selectedElementId: null,
      undoStack: [],
      redoStack: [],
      validation: validateProject(project),
      simulation: createInitialSimulationState(project),
      hasUnsavedChanges: false,
      lastSavedFingerprints: {
        ...state.lastSavedFingerprints,
        [project.id]: projectFingerprint(project),
      },
      storageWarning: warn ?? state.storageWarning,
      statusMessage:
        warnings.length > 0
          ? `Imported "${project.name}" with warning: ${warnings[0]}`
          : `Imported project "${project.name}".`,
    });
  },

  upsertSyncedWorkspaceProject(project, options) {
    const state = get();
    const existing = state.projects.find((p) => p.id === project.id);
    const mergedSymbols = new Map(
      (existing?.symbols ?? []).map((s) => [s.address.toUpperCase(), s])
    );
    for (const sym of project.symbols) {
      mergedSymbols.set(sym.address.toUpperCase(), sym);
    }

    const syncedProject: PLCProject = existing
      ? {
          ...project,
          createdAt: existing.createdAt || project.createdAt,
          version: existing.version || project.version,
          history: existing.history.length > 0 ? existing.history : project.history,
          symbols: Array.from(mergedSymbols.values()),
        }
      : project;

    const projects = existing
      ? state.projects.map((p) => (p.id === syncedProject.id ? syncedProject : p))
      : [syncedProject, ...state.projects];

    const warn = persistProjects(projects, syncedProject);
    const shouldSwitch = Boolean(options?.switchTab);
    const isCurrentActive = state.activeProjectId === syncedProject.id;
    const firstRung = getActiveNetworkRungs(syncedProject)[0]?.id ?? null;

    set({
      projects,
      activeProjectId: shouldSwitch || !state.activeProjectId ? syncedProject.id : state.activeProjectId,
      activeTab: shouldSwitch ? 'workspace' : state.activeTab,
      ...(shouldSwitch || isCurrentActive
        ? {
            selectedRungId: isCurrentActive ? state.selectedRungId ?? firstRung : firstRung,
            validation: validateProject(syncedProject),
            simulation: createInitialSimulationState(syncedProject),
            hasUnsavedChanges: false,
          }
        : {}),
      lastSavedFingerprints: {
        ...state.lastSavedFingerprints,
        [syncedProject.id]: projectFingerprint(syncedProject),
      },
      storageWarning: warn ?? state.storageWarning,
      statusMessage: `Synced "${syncedProject.name}" from Ladder Editor.`,
    });
  },

  saveVersionSnapshot(note) {
    const state = get();
    const current = state.getActiveProject();
    if (!current) return;
    const next = saveProjectVersionSnapshot(
      current,
      note.trim() || 'Manual checkpoint'
    );
    const projects = state.projects.map((p) => (p.id === next.id ? next : p));
    const warn = persistProjects(projects, next);
    set({
      projects,
      hasUnsavedChanges: false,
      lastSavedFingerprints: {
        ...state.lastSavedFingerprints,
        [next.id]: projectFingerprint(next),
      },
      storageWarning: warn ?? state.storageWarning,
      statusMessage: `Saved snapshot v${next.version}.`,
    });
  },

  restoreVersionSnapshot(version) {
    const state = get();
    const current = state.getActiveProject();
    if (!current) return;
    const snap = current.history.find((h) => h.version === version);
    if (!snap) return;
    const next = cloneProject(current);
    next.programs = JSON.parse(JSON.stringify(snap.programs));
    next.symbols = JSON.parse(JSON.stringify(snap.symbols));
    next.updatedAt = new Date().toISOString();
    state.commitProjectChange(next, `Restored snapshot v${version}.`);
    set({ simulation: createInitialSimulationState(next), selectedElementId: null });
  },

  mergeCloudProjects(remoteProjects) {
    if (!Array.isArray(remoteProjects) || remoteProjects.length === 0) return;
    const state = get();
    const byId = new Map<string, PLCProject>();
    for (const local of state.projects) {
      byId.set(local.id, local);
    }
    for (const remote of remoteProjects) {
      if (remote && remote.id && Array.isArray(remote.programs)) {
        const existing = byId.get(remote.id);
        if (!existing || new Date(remote.updatedAt).getTime() >= new Date(existing.updatedAt).getTime()) {
          byId.set(remote.id, remote);
        }
      }
    }
    const merged = Array.from(byId.values());
    const warn = persistProjects(merged);
    const nextActive = (state.activeProjectId ? byId.get(state.activeProjectId) : undefined) ?? merged[0];
    if (!nextActive) return;
    set({
      projects: merged,
      activeProjectId: nextActive.id,
      validation: validateProject(nextActive),
      storageWarning: warn ?? state.storageWarning,
    });
  },
}));
