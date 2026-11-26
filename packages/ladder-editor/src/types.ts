import type {
  DeviceFamily,
  DeviceReference,
  InstructionOperand,
  LadderBranch,
  LadderRung,
  PLCProject,
  StructuralValidationResult,
  UniversalCoilVariant,
  UniversalContactVariant,
  UniversalDataType,
  UniversalInstructionCategory,
  UniversalLadderElement,
} from '../../shared-types/src/index.ts';
import type { LadderRenderThemeName } from '../../ladder-renderer/src/types.ts';
import type { EditorLayoutState } from './editorLayout.ts';

export type CatalogueItemKind = 'contact' | 'coil' | 'instruction';

export interface CatalogueItemSpec {
  id: string;
  label: string;
  shortCode: string;
  description: string;
  kind: CatalogueItemKind;
  contactType?: UniversalContactVariant;
  coilType?: UniversalCoilVariant;
  instructionCategory?: UniversalInstructionCategory;
  defaultOpcode?: string;
  defaultDeviceFamily: DeviceFamily;
  defaultDataType: UniversalDataType;
  defaultAddressPrefix: string;
  defaultSymbolPrefix: string;
}

export type SeriesInsertPosition = 'before' | 'after' | 'end';

export interface EditorSelectionState {
  programId: string | null;
  networkId: string | null;
  rungId: string | null;
  elementId: string | null;
  selectedElementIds: string[];
  branchId: string | null;
}

export interface BranchPreviewSpec {
  rungId: string;
  splitFromNodeId: string;
  mergeToNodeId: string;
  parentBranchId?: string;
  splitLabel: string;
  mergeLabel: string;
  elementSpec: CatalogueItemSpec;
  defaultAddress: string;
  defaultSymbol: string;
  valid: boolean;
  validationMessage?: string;
}

export interface ContextMenuState {
  x: number;
  y: number;
  targetKind: 'rung' | 'element';
  rungId: string;
  elementId?: string;
  branchId?: string;
}

export type EditingOperation =
  | { type: 'idle' }
  | { type: 'branch-preview'; preview: BranchPreviewSpec }
  | { type: 'dragging-catalogue'; itemId: string };

export interface CanvasViewportState {
  zoom: number;
  panX: number;
  panY: number;
  theme: LadderRenderThemeName;
  showGrid: boolean;
  showDeviceLabels: boolean;
  showComments: boolean;
}

export interface HistorySnapshot {
  id: string;
  timestamp: string;
  label: string;
  document: PLCProject;
  selection: EditorSelectionState;
}

export interface EditorHistoryState {
  past: HistorySnapshot[];
  future: HistorySnapshot[];
  maxDepth: number;
}

export type EditorLeftTab = 'explorer' | 'catalogue' | 'devices';
export type EditorBottomTab = 'validation' | 'console' | 'history' | 'watch';

export interface EditorPanelState {
  leftOpen: boolean;
  rightOpen: boolean;
  bottomOpen: boolean;
  leftTab: EditorLeftTab;
  bottomTab: EditorBottomTab;
}

export interface EditorConsoleEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warning' | 'error' | 'success';
  message: string;
}

export interface ClipboardPayload {
  sourceRungId: string;
  elements: UniversalLadderElement[];
  copiedAt: string;
}

export interface ProjectDeviceSummary {
  address: string;
  symbol: string;
  deviceFamily: DeviceFamily;
  dataType: UniversalDataType;
  usageCount: number;
  firstRungId: string;
  firstElementId: string;
  firstRungNumber: number;
}

export interface OperationResult<T = PLCProject> {
  ok: boolean;
  project: T;
  changedElementId?: string;
  changedRungId?: string;
  changedBranchId?: string;
  error?: string;
  warnings: string[];
}

export interface ElementPropertyPatch {
  address?: string;
  deviceFamily?: DeviceFamily;
  dataType?: UniversalDataType;
  symbol?: string;
  comment?: string;
  contactType?: UniversalContactVariant;
  coilType?: UniversalCoilVariant;
  opcode?: string;
  operands?: InstructionOperand[];
  vendorMetadata?: Record<string, string | number | boolean>;
}

export interface RungPropertyPatch {
  label?: string;
  comment?: string;
  enabled?: boolean;
}

export interface SavedProjectRecord {
  id: string;
  name: string;
  plcModel: string;
  manufacturer: string;
  documentVersion: string;
  updatedAt: string;
  savedAt: string;
  serializedJson: string;
}

export interface ProjectStorageAdapter {
  readonly adapterName: string;
  listProjects(): SavedProjectRecord[];
  saveProject(project: PLCProject, documentVersion?: string): {
    ok: boolean;
    record?: SavedProjectRecord;
    error?: string;
  };
  loadProject(projectId: string): {
    ok: boolean;
    project?: PLCProject;
    documentVersion?: string;
    warnings: string[];
    error?: string;
  };
  deleteProject(projectId: string): boolean;
}

export interface EditorState {
  document: PLCProject;
  documentVersion: string;
  selection: EditorSelectionState;
  operation: EditingOperation;
  viewport: CanvasViewportState;
  history: EditorHistoryState;
  validation: StructuralValidationResult;
  panels: EditorPanelState;
  layout: EditorLayoutState;
  consoleLog: EditorConsoleEntry[];
  clipboard: ClipboardPayload | null;
  contextMenu: ContextMenuState | null;
  dirty: boolean;
  lastSavedAt: string | null;
  statusBanner: { level: 'info' | 'warning' | 'error' | 'success'; text: string } | null;
}

export interface RungLookupResult {
  programIndex: number;
  networkIndex: number;
  rungIndex: number;
  programId: string;
  networkId: string;
  rung: LadderRung;
}

export interface ElementLocationResult extends RungLookupResult {
  element: UniversalLadderElement;
  container: 'mainPath' | 'branch' | 'output';
  branch?: LadderBranch;
  indexInContainer: number;
}

export type EditorShortcutCommand =
  | 'undo'
  | 'redo'
  | 'save'
  | 'delete'
  | 'copy'
  | 'paste'
  | 'escape'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-fit'
  | 'toggle-left-panel'
  | 'toggle-right-panel'
  | 'toggle-bottom-panel'
  | 'toggle-focus-mode'
  | 'nav-left'
  | 'nav-right'
  | 'nav-up'
  | 'nav-down';
