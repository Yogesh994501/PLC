import type { ManufacturerRendererConfig } from '../../core/types.ts';

export const SIEMENS_RENDERER_CONFIG: ManufacturerRendererConfig = {
  modeId: 'siemens',
  implemented: true,
  displayName: 'Siemens TIA Portal (LAD)',
  railAccentColor: '#009999',
  coilNotation: 'IEC_BOX',
  addressPlacement: 'ABOVE_SYMBOL',
  timerBoxLabel: 'IEC_TIMER (TON/TOF/TONR)',
  counterBoxLabel: 'IEC_COUNTER (CTU/CTD)',
  notes: 'Uses TIA Portal LAD conventions with %I/%Q/%M/DB notation and IEC FB timer/counter headers.',
};
