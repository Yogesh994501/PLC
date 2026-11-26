export type SiemensCpuFamily = 'S7-1200' | 'S7-1500';

export type SiemensCpuModelId =
  | 'CPU 1211C DC/DC/DC'
  | 'CPU 1214C DC/DC/RLY'
  | 'CPU 1215C DC/DC/DC'
  | 'CPU 1511-1 PN'
  | 'CPU 1515-2 PN';

export type SiemensMemoryArea =
  | 'I'
  | 'Q'
  | 'M'
  | 'DB'
  | 'TIMER_DB'
  | 'COUNTER_DB'
  | 'CONSTANT'
  | 'SYMBOLIC_TAG';

export interface SiemensTimerSpec {
  opcode: 'TON' | 'TOF' | 'TP' | 'TONR';
  iecName: string;
  description: string;
  timebaseMs: 1;
  requiresInstanceDb: true;
  inputs: string[];
  outputs: string[];
}

export interface SiemensCounterSpec {
  opcode: 'CTU' | 'CTD' | 'CTUD';
  iecName: string;
  description: string;
  requiresInstanceDb: true;
  inputs: string[];
  outputs: string[];
}
