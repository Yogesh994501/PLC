import type {
  LadderNetwork,
  LadderRung,
  UniversalLadderElement,
} from '../../shared-types/src/index.ts';

export type LadderRenderThemeName = 'engineering' | 'modern';

export interface LadderThemeTokens {
  name: LadderRenderThemeName;
  canvasBg: string;
  gutterBg: string;
  gutterBorder: string;
  gridColor: string;
  railStroke: string;
  railWidth: number;
  wireStroke: string;
  wireWidth: number;
  energizedStroke: string;
  energizedWidth: number;
  energizedFill: string;
  inactiveStroke: string;
  disabledOpacity: number;
  symbolStroke: string;
  symbolStrokeWidth: number;
  symbolFill: string;
  instructionBg: string;
  instructionHeaderBg: string;
  addressColor: string;
  symbolLabelColor: string;
  commentColor: string;
  rungHeaderBg: string;
  rungHeaderSelectedBg: string;
  rungHeaderBorder: string;
  rungNumberColor: string;
  rungDividerColor: string;
  selectionFill: string;
  selectionStroke: string;
  hoverFill: string;
  hoverStroke: string;
  missingDeviceColor: string;
  errorBg: string;
  errorBorder: string;
  errorText: string;
  fontMono: string;
  fontSans: string;
}

/**
 * Externally supplied power-flow visualization state.
 * The renderer NEVER executes PLC scan simulation internally; it purely visualizes this state.
 */
export interface ExternalPowerFlowState {
  active: boolean;
  energizedRungIds?: Record<string, boolean>;
  energizedElementIds?: Record<string, boolean>;
  energizedBranchIds?: Record<string, boolean>;
  energizedWireKeys?: Record<string, boolean>;
  liveTimerValues?: Record<string, { elapsed: string; preset: string; done?: boolean }>;
  liveCounterValues?: Record<string, { current: number; preset: number; done?: boolean }>;
}

export type LadderManufacturerVisualMode =
  | 'universal'
  | 'mitsubishi'
  | 'siemens'
  | 'rockwell'
  | 'omron'
  | 'schneider';

export interface LadderDisplayOptions {
  theme: LadderRenderThemeName;
  manufacturerMode?: LadderManufacturerVisualMode;
  showGrid: boolean;
  showDeviceLabels: boolean;
  showComments: boolean;
  showRightRail: boolean;
  minCanvasWidth?: number;
}

export interface LayoutMetrics {
  gutterWidth: number;
  leftRailX: number;
  leadInWidth: number;
  contactCellWidth: number;
  coilCellWidth: number;
  instructionCellWidth: number;
  rowHeight: number;
  rungHeaderHeight: number;
  rungPadTop: number;
  rungPadBottom: number;
  outputBusGap: number;
  rightMargin: number;
}

export interface WireSegment {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  branchId?: string;
  rungId: string;
  wireKind: 'horizontal' | 'vertical' | 'rail-lead' | 'output-bus';
}

export interface JunctionDot {
  id: string;
  x: number;
  y: number;
  branchId?: string;
}

export interface PositionedElement {
  element: UniversalLadderElement;
  rungId: string;
  column: number;
  row: number;
  branchId?: string;
  isOutput: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  missingDevice: boolean;
}

export interface RenderErrorDetail {
  errorCode: string;
  message: string;
  elementId?: string;
  suggestions: string[];
}

export interface RungLayout {
  rung: LadderRung;
  topY: number;
  height: number;
  baseWireY: number;
  rowCount: number;
  elements: PositionedElement[];
  wires: WireSegment[];
  junctions: JunctionDot[];
  outputBusX: number;
  contentRightX: number;
  renderErrors: RenderErrorDetail[];
  missingDeviceCount: number;
}

export interface NetworkLayout {
  network: LadderNetwork;
  metrics: LayoutMetrics;
  rungs: RungLayout[];
  leftRailX: number;
  rightRailX: number;
  totalWidth: number;
  totalHeight: number;
  endRungY: number;
  hasErrors: boolean;
}

export interface FitTransformResult {
  zoom: number;
  panX: number;
  panY: number;
}

export interface LadderSelectionState {
  selectedRungId: string | null;
  selectedElementId: string | null;
  selectedElementIds?: string[];
  hoveredElementId?: string | null;
}
