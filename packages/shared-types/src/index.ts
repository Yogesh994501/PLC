/**
 * @plc-genius/shared-types
 *
 * Manufacturer-independent public types for the Universal PLC Ladder Logic Data Model (Phase 2).
 * Represents explicit electrical connectivity, execution order, logical expressions,
 * manufacturer-independent device references, deterministic structural validation, and serialization.
 */

export const UNIVERSAL_SCHEMA_VERSION = '2.0.0' as const;

export type ManufacturerIdentifier =
  | 'universal'
  | 'mitsubishi'
  | 'siemens'
  | 'rockwell'
  | 'omron'
  | 'schneider'
  | 'beckhoff'
  | 'abb'
  | 'delta'
  | 'keyence'
  | 'panasonic'
  | 'wago'
  | 'phoenix-contact'
  | 'ls-electric';

export type DeviceFamily =
  | 'INPUT'
  | 'OUTPUT'
  | 'INTERNAL_RELAY'
  | 'TIMER'
  | 'COUNTER'
  | 'DATA_REGISTER'
  | 'SPECIAL_RELAY'
  | 'CONSTANT'
  | 'MEMORY_AREA';

export type UniversalDataType =
  | 'BOOL'
  | 'INT'
  | 'DINT'
  | 'REAL'
  | 'WORD'
  | 'DWORD'
  | 'TIME'
  | 'STRING'
  | 'STRUCT';

/**
 * Manufacturer-independent device reference.
 * Manufacturer-specific address syntax validation (e.g., FX5U octal X/Y)
 * belongs strictly in manufacturer adapter packages, never in the universal core.
 */
export interface DeviceReference {
  manufacturer: ManufacturerIdentifier;
  deviceFamily: DeviceFamily;
  address: string;
  dataType: UniversalDataType;
  symbol?: string;
  description?: string;
  metadata?: Record<string, string | number | boolean>;
}

export type UniversalContactVariant = 'NO' | 'NC' | 'POSITIVE_EDGE' | 'NEGATIVE_EDGE';
export type UniversalCoilVariant = 'NORMAL' | 'SET' | 'RESET' | 'NEGATED';
export type UniversalInstructionCategory =
  | 'TIMER'
  | 'COUNTER'
  | 'COMPARE'
  | 'ARITHMETIC'
  | 'MOVE'
  | 'SHIFT'
  | 'DATA_CONVERSION'
  | 'FUNCTION_BLOCK';

export interface ManufacturerMetadata {
  manufacturer?: ManufacturerIdentifier;
  nativeMnemonic?: string;
  vendorAttributes?: Record<string, string | number | boolean>;
}

export interface LadderElementBase {
  id: string;
  kind: 'contact' | 'coil' | 'instruction';
  device: DeviceReference;
  symbol?: string;
  comment?: string;
  sequencePosition: number;
  manufacturerMetadata?: ManufacturerMetadata;
}

export interface UniversalContactElement extends LadderElementBase {
  kind: 'contact';
  contactType: UniversalContactVariant;
}

export interface UniversalCoilElement extends LadderElementBase {
  kind: 'coil';
  coilType: UniversalCoilVariant;
}

export interface InstructionOperand {
  name: string;
  direction: 'IN' | 'OUT' | 'IN_OUT';
  reference: DeviceReference;
}

export interface UniversalInstructionElement extends LadderElementBase {
  kind: 'instruction';
  category: UniversalInstructionCategory;
  opcode: string;
  operands: InstructionOperand[];
}

export type UniversalLadderElement =
  | UniversalContactElement
  | UniversalCoilElement
  | UniversalInstructionElement;

export type ConnectivityNodeKind =
  | 'LEFT_POWER_RAIL'
  | 'RIGHT_POWER_RAIL'
  | 'ELEMENT'
  | 'BRANCH_SPLIT'
  | 'BRANCH_MERGE';

export interface ConnectivityNode {
  id: string;
  nodeKind: ConnectivityNodeKind;
  elementId?: string;
  branchId?: string;
}

export interface ElectricalConnection {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  branchId?: string;
}

export interface LadderBranch {
  id: string;
  parentBranchId?: string;
  /** Connectivity node ID where this branch splits from the upstream path */
  splitFromNodeId: string;
  /** Connectivity node ID where this branch merges back downstream */
  mergeToNodeId: string;
  /** Ordered element IDs connected in series along this branch path */
  elementIds: string[];
  /** Optional nested child branch IDs */
  nestedBranchIds: string[];
  comment?: string;
}

export interface LadderPath {
  id: string;
  elementIds: string[];
}

export interface RungConnectivityGraph {
  leftRailNodeId: string;
  rightRailNodeId: string;
  nodes: ConnectivityNode[];
  connections: ElectricalConnection[];
}

export interface LadderRung {
  id: string;
  rungNumber: number;
  label: string;
  comment: string;
  enabled: boolean;
  /** Primary ordered series path element IDs */
  mainPath: LadderPath;
  /** Parallel & nested branches attached to this rung */
  branches: LadderBranch[];
  /** Output coils and output instructions connected to the output bus / right rail */
  outputInstructions: Array<UniversalCoilElement | UniversalInstructionElement>;
  /** All element definitions indexed inside this rung (contacts, input comparators, outputs) */
  elements: UniversalLadderElement[];
  /** Explicit electrical connectivity graph independent of visual coordinates */
  connectivity: RungConnectivityGraph;
}

export interface LadderNetwork {
  id: string;
  name: string;
  description: string;
  executionOrder: number;
  rungs: LadderRung[];
}

export interface ProgramTask {
  id: string;
  name: string;
  taskType: 'CYCLIC' | 'EVENT' | 'INTERRUPT' | 'INIT';
  intervalMs?: number;
  priority: number;
}

export interface PLCProgram {
  id: string;
  name: string;
  description: string;
  executionOrder: number;
  tasks: ProgramTask[];
  networks: LadderNetwork[];
}

export interface ProjectSettings {
  scanCycleWatchdogMs: number;
  strictStructuralValidation: boolean;
  defaultTimebaseMs: number;
  educationalSafetyBanner?: string;
  customProperties?: Record<string, string | number | boolean>;
}

export interface PLCProject {
  id: string;
  schemaVersion?: string;
  name: string;
  description: string;
  manufacturer: ManufacturerIdentifier;
  plcModel: string;
  firmwareVersion: string;
  createdAt: string;
  updatedAt: string;
  programs: PLCProgram[];
  projectSettings: ProjectSettings;
  metadata?: Record<string, unknown>;
}

/** Logical Expression AST (independent of visual rendering geometry) */
export type LogicalExpression =
  | { type: 'LITERAL'; value: boolean }
  | { type: 'CONTACT'; elementId: string; device: DeviceReference; inverted: boolean }
  | { type: 'EDGE'; elementId: string; device: DeviceReference; edge: 'RISING' | 'FALLING' }
  | { type: 'INSTRUCTION_CONDITION'; elementId: string; opcode: string; operands: InstructionOperand[] }
  | { type: 'NOT'; operand: LogicalExpression }
  | { type: 'AND'; operands: LogicalExpression[] }
  | { type: 'OR'; operands: LogicalExpression[] };

export interface OutputActivationLogic {
  elementId: string;
  kind: 'coil' | 'instruction';
  targetDevice: DeviceReference;
  coilType?: UniversalCoilVariant;
  opcode?: string;
  condition: LogicalExpression;
}

export interface RungLogicConversionSuccess {
  ok: true;
  rungId: string;
  rungNumber: number;
  driveCondition: LogicalExpression;
  outputs: OutputActivationLogic[];
}

export interface RungLogicConversionError {
  ok: false;
  rungId: string;
  errorCode: string;
  message: string;
}

export type RungLogicConversionResult =
  | RungLogicConversionSuccess
  | RungLogicConversionError;

/** Deterministic Structural Validation Types */
export type StructuralSeverity = 'error' | 'warning' | 'info';

export interface StructuralValidationIssue {
  severity: StructuralSeverity;
  errorCode: string;
  message: string;
  elementId?: string;
  rungId?: string;
  suggestions: string[];
}

export interface StructuralValidationResult {
  valid: boolean;
  checkedAt: string;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  issues: StructuralValidationIssue[];
}

/** Serialization Envelope with Versioning & Integrity Checksum */
export interface SerializedPLCProject {
  schemaVersion: string;
  documentVersion: string;
  checksum: string;
  serializedAt: string;
  project: PLCProject;
}

export interface DeserializationResult {
  ok: boolean;
  project?: PLCProject;
  migratedFrom?: string;
  warnings: string[];
  error?: string;
}
