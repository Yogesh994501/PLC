import type { DeviceFamily, ManufacturerIdentifier, UniversalDataType } from '../../shared-types/src/index.ts';
import type { ExternalPowerFlowState } from '../../ladder-renderer/src/types.ts';
import type { PLCValidationReport } from '../../plc-validation/src/types.ts';

export type SimulatorStatus = 'STOPPED' | 'RUNNING' | 'PAUSED' | 'FAULTED';

export type SimulatorSpeedMultiplier = 0.25 | 0.5 | 1 | 2 | 5;

export interface TimerRuntimeState {
  address: string;
  timerType: 'TON' | 'RTO' | 'TOF';
  timebaseMs: number;
  presetCounts: number;
  presetMs: number;
  accumulatedMs: number;
  accumulatedCounts: number;
  coilEnergized: boolean;
  prevCoilEnergized: boolean;
  done: boolean;
  retentive: boolean;
}

export interface CounterRuntimeState {
  address: string;
  counterType: 'CTU' | 'CTD';
  preset: number;
  currentValue: number;
  prevCountInput: boolean;
  done: boolean;
}

export interface DeviceMemorySnapshot {
  /** Field terminal input states set by user / scenario stimulus */
  physicalInputs: Record<string, boolean>;
  /** Latched input image sampled at Stage 1 of the scan cycle */
  inputImage: Record<string, boolean>;
  /** General internal bit relays (M, L, F, %M) */
  internalBits: Record<string, boolean>;
  /** System special relays (e.g., FX5U SM400, SM401, SM402, SM403, SM412) */
  specialRelays: Record<string, boolean>;
  /** Output image computed during Stages 2–4 */
  outputImage: Record<string, boolean>;
  /** Physical outputs committed at Stage 5 of the scan cycle */
  physicalOutputs: Record<string, boolean>;
  /** Signed 16-bit integer data registers (D, R, %MW) */
  registers: Record<string, number>;
  /** Timer runtime table (T, ST) */
  timers: Record<string, TimerRuntimeState>;
  /** Counter runtime table (C) */
  counters: Record<string, CounterRuntimeState>;
}

export type SimulationEventCategory =
  | 'INPUT'
  | 'OUTPUT'
  | 'INTERNAL'
  | 'REGISTER'
  | 'TIMER'
  | 'COUNTER'
  | 'VALIDATION'
  | 'FAULT'
  | 'CONTROL';

export interface DeviceTransitionEvent {
  id: string;
  scanNumber: number;
  virtualClockMs: number;
  category: SimulationEventCategory;
  device?: string;
  previousValue?: string;
  newValue?: string;
  message: string;
}

export interface ScanHistoryEntry {
  scanNumber: number;
  virtualClockMs: number;
  scanIntervalMs: number;
  status: SimulatorStatus;
  physicalInputs: Record<string, boolean>;
  inputImage: Record<string, boolean>;
  physicalOutputs: Record<string, boolean>;
  internalBits: Record<string, boolean>;
  registers: Record<string, number>;
  timers: Record<string, { accumulatedMs: number; presetMs: number; done: boolean }>;
  counters: Record<string, { currentValue: number; preset: number; done: boolean }>;
  changeCount: number;
  changes: DeviceTransitionEvent[];
}

export interface SimulatorFault {
  code: string;
  message: string;
  rungId?: string;
  rungNumber?: number;
  elementId?: string;
  deviceAddress?: string;
  scanNumber: number;
  virtualClockMs: number;
}

export interface SimulatorDeviceMetadata {
  address: string;
  family: DeviceFamily;
  dataType: UniversalDataType;
  symbol: string;
  description: string;
  writableInput: boolean;
  writableRegister: boolean;
}

export interface WatchTableRow {
  device: string;
  symbol: string;
  description: string;
  family: DeviceFamily;
  dataType: UniversalDataType;
  currentValue: string;
  previousValue: string;
  changed: boolean;
  pinned: boolean;
}

export interface SimulatorConfig {
  /** Virtual clock increment per scan cycle in ms (default: 50 ms) */
  scanIntervalMs: number;
  /** Maximum retained scan history frames (bounded memory, default: 200) */
  maxHistory: number;
  /** Maximum retained event log entries (bounded memory, default: 500) */
  maxEvents: number;
  /** Default timer base in ms when manufacturer rules do not specify one (default: 100 ms for FX5U) */
  defaultTimerBaseMs: number;
}

export interface SimulatorSnapshot {
  status: SimulatorStatus;
  manufacturer: ManufacturerIdentifier;
  plcModel: string;
  scanNumber: number;
  virtualClockMs: number;
  scanIntervalMs: number;
  memory: DeviceMemorySnapshot;
  powerFlow: ExternalPowerFlowState;
  devices: SimulatorDeviceMetadata[];
  fault: SimulatorFault | null;
  validation: PLCValidationReport;
  history: ScanHistoryEntry[];
  events: DeviceTransitionEvent[];
  simulationNotice: string;
}

export const SIMULATION_SAFETY_NOTICE =
  'Simulation only — not connected to physical PLC hardware.' as const;
