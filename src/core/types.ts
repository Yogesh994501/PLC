/**
 * Universal PLC Ladder Diagram Data Model (AST & Electrical Graph)
 *
 * Represents genuine logical electrical connectivity (series & parallel branches),
 * never merely visual coordinates or flat SVG markup.
 */

export type ManufacturerId =
  | 'mitsubishi'
  | 'siemens'
  | 'rockwell'
  | 'omron'
  | 'schneider';

export type ContactType = 'NO' | 'NC' | 'POS_EDGE' | 'NEG_EDGE';
export type CoilType = 'OUT' | 'SET' | 'RST' | 'NEG';
export type InstructionOp =
  | 'TON'
  | 'TOF'
  | 'CTU'
  | 'CTD'
  | 'CMP_EQ'
  | 'CMP_GT'
  | 'CMP_LT'
  | 'MOV'
  | 'ADD'
  | 'SUB'
  | 'MUL'
  | 'DIV';

export type ElementKind = 'contact' | 'coil' | 'instruction';

export interface LadderContact {
  id: string;
  kind: 'contact';
  contactType: ContactType;
  address: string;
  symbol?: string;
  comment?: string;
}

export interface LadderCoil {
  id: string;
  kind: 'coil';
  coilType: CoilType;
  address: string;
  symbol?: string;
  comment?: string;
}

export interface InstructionParams {
  /** Primary target/device address (e.g., T0, C0, D10) */
  target: string;
  /** Preset value or source operand A (e.g., K50, D0, 5000) */
  presetOrSrcA: string;
  /** Optional second operand B (e.g., D1 or K10 for ADD/SUB/CMP) */
  srcB?: string;
  /** Timebase in milliseconds for timers (e.g., 100ms for FX5U T-timers) */
  timebaseMs?: number;
}

export interface LadderInstruction {
  id: string;
  kind: 'instruction';
  op: InstructionOp;
  address: string;
  symbol?: string;
  comment?: string;
  params: InstructionParams;
}

export type LadderElement = LadderContact | LadderCoil | LadderInstruction;

/**
 * A ParallelGroup represents an electrical OR-junction where 2 or more
 * parallel horizontal paths split from a common vertical left bus and merge
 * back into a common vertical right bus.
 */
export interface ParallelGroup {
  id: string;
  nodeType: 'parallel';
  branches: LadderSeriesNode[][];
}

export interface ElementNode {
  id: string;
  nodeType: 'element';
  element: LadderElement;
}

export type LadderSeriesNode = ElementNode | ParallelGroup;

/**
 * A single electrical rung from left power rail to right power rail.
 * `nodes` are evaluated left-to-right in electrical series.
 * Outputs (coils / output instructions) sit on the right-hand side of the rung
 * or inside parallel output branches.
 */
export interface LadderRung {
  id: string;
  number: number;
  title: string;
  comment: string;
  /** Series chain of input/logic elements and parallel branches */
  inputNodes: LadderSeriesNode[];
  /** One or more output elements (coils or output instructions) wired in parallel at the right rail */
  outputs: LadderElement[];
}

export interface LadderNetwork {
  id: string;
  name: string;
  description: string;
  rungs: LadderRung[];
}

export interface LadderProgram {
  id: string;
  name: string;
  programType: 'MAIN' | 'SUBROUTINE' | 'INTERRUPT';
  networks: LadderNetwork[];
}

export type DeviceCategory = 'INPUT' | 'OUTPUT' | 'INTERNAL' | 'TIMER' | 'COUNTER' | 'DATA';

export interface DeviceSymbolEntry {
  address: string;
  symbol: string;
  category: DeviceCategory;
  dataType: 'BOOL' | 'INT' | 'TIME' | 'WORD';
  comment: string;
  initialValue?: number | boolean;
}

export interface ProjectVersionSnapshot {
  version: string;
  timestamp: string;
  note: string;
  programs: LadderProgram[];
  symbols: DeviceSymbolEntry[];
}

export interface PLCProject {
  id: string;
  name: string;
  description: string;
  manufacturer: ManufacturerId;
  plcModel: string;
  firmware: string;
  version: string;
  createdAt: string;
  updatedAt: string;
  programs: LadderProgram[];
  symbols: DeviceSymbolEntry[];
  history: ProjectVersionSnapshot[];
}

export type ValidationSeverity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  id: string;
  severity: ValidationSeverity;
  code: string;
  message: string;
  rungId?: string;
  rungNumber?: number;
  elementId?: string;
  address?: string;
  suggestion?: string;
}

export interface ValidationReport {
  timestamp: string;
  manufacturer: ManufacturerId;
  plcModel: string;
  isInternalValidationOnly: true;
  errors: number;
  warnings: number;
  infos: number;
  issues: ValidationIssue[];
}

export interface TimerRuntimeState {
  elapsedMs: number;
  presetMs: number;
  done: boolean;
  timing: boolean;
}

export interface CounterRuntimeState {
  current: number;
  preset: number;
  done: boolean;
  lastInput: boolean;
}

export interface SimulationState {
  running: boolean;
  scanCount: number;
  scanTimeMs: number;
  /** Accumulated virtual simulation elapsed time in milliseconds */
  elapsedMs: number;
  /** Boolean states for X, Y, M, %I, %Q, %M, or tag bits */
  bits: Record<string, boolean>;
  /** Previous scan bit states for positive/negative edge detection */
  prevBits: Record<string, boolean>;
  /** Numeric register values (D0, %MW0, etc.) */
  registers: Record<string, number>;
  /** Timers keyed by address (e.g., T0) */
  timers: Record<string, TimerRuntimeState>;
  /** Counters keyed by address (e.g., C0) */
  counters: Record<string, CounterRuntimeState>;
  /** Element IDs currently conducting electrical power */
  energizedElements: Record<string, boolean>;
  /** Rung IDs whose right-hand output bus is energized */
  energizedRungs: Record<string, boolean>;
  /** Parallel branch keys (`${parallelId}:${branchIndex}`) conducting power */
  energizedBranches: Record<string, boolean>;
  /** Execution trace log */
  trace: Array<{ scan: number; event: string; timestamp: string }>;
}

export type CompatibilityTier = 'implemented' | 'partial' | 'planned';

export interface DeviceRangeSpec {
  prefix: string;
  category: DeviceCategory;
  radix: 'octal' | 'decimal' | 'iec-bit' | 'tag';
  min: number;
  max: number;
  description: string;
  example: string;
}

export interface ManufacturerAdapter {
  id: ManufacturerId;
  name: string;
  plcModel: string;
  series: string;
  engineeringSoftware: string;
  firmwareRange: string;
  status: CompatibilityTier;
  officialCompileVerified: boolean;
  officialCompileNote: string;
  supportedExportFormats: string[];
  supportedImportFormats: string[];
  supportedInstructions: InstructionOp[];
  timerTimebaseMs: number;
  presetPrefix: string;
  showRightRail: boolean;
  deviceRanges: DeviceRangeSpec[];
  validateAddress: (address: string) => {
    valid: boolean;
    category?: DeviceCategory;
    reason?: string;
  };
  formatPreset: (raw: string) => string;
  parsePresetNumeric: (raw: string) => number | null;
}

export interface AIProposedIO {
  address: string;
  symbol: string;
  category: DeviceCategory;
  comment: string;
}

export interface AIGenerationResponse {
  summary: string;
  clarifications: string[];
  safetyNotes: string[];
  proposedIO: AIProposedIO[];
  rungs: LadderRung[];
  rungExplanations: Array<{ rungNumber: number; explanation: string }>;
}
