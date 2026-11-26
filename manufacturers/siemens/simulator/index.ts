import type { ManufacturerSimulatorSemantics } from '../../core/types.ts';

export const SIEMENS_SIMULATOR_SEMANTICS: ManufacturerSimulatorSemantics = {
  capabilityLevel: 'PARTIAL',
  defaultTimerBaseMs: 1,
  supportsNativeTON: true,
  supportsNativeTOF: true,
  supportsNativeRTO: true,
  supportsEdgeSensitiveCTU: true,
  addressingModel: 'SIEMENS_BYTE_BIT',
  notes:
    'Simulates core S7-1200/S7-1500 LAD logic (%I/%Q/%M/%MW/DB), IEC timers (TON, TOF, TONR with 1 ms TIME presets), IEC counters (CTU, CTD), comparisons, MOVE, and arithmetic.',
  unsupportedNotes: [
    'Hardware OB interrupts (OB30 cyclic interrupt, OB40 hardware interrupt) are not simulated.',
    'PROFINET IO, PID_Compact, Motion Control TO, and Safety F-CPU blocks are unsupported.',
  ],
};
