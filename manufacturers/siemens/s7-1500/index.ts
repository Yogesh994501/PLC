import type { PLCFamilySpec } from '../../core/types.ts';

export const SIEMENS_S7_1500_FAMILY: PLCFamilySpec = {
  id: 's7-1500',
  name: 'SIMATIC S7-1500',
  description: 'High-performance modular controller family programmed in STEP 7 Professional (TIA Portal).',
  engineeringSoftware: 'TIA Portal (STEP 7 Professional)',
  programmingStyle: 'HYBRID_IEC_ADDRESS_TAG',
  status: 'IMPLEMENTED',
  models: [
    {
      id: 'CPU 1511-1 PN',
      familyId: 's7-1500',
      name: 'CPU 1511-1 PN',
      description: 'Entry-level S7-1500 CPU with PROFINET IRT interface (150 KB program / 1 MB data memory).',
      workMemoryKb: 150,
      defaultFirmware: 'V3.0',
      firmwareVersions: [
        {
          version: 'V3.0',
          releaseNotes: 'TIA Portal V18+ firmware with expanded memory and security profiles.',
          supportedFeatures: ['LAD', 'FBD', 'SCL', 'STL', 'GRAPH', 'IEC_TIMER', 'IEC_COUNTER', 'Optimized DB'],
          limitations: ['S7-1500 GRAPH / Motion Control / Safety F-CPU blocks are not modeled in PLC GENIUS yet.'],
        },
        {
          version: 'V2.9',
          releaseNotes: 'TIA Portal V17 firmware.',
          supportedFeatures: ['LAD', 'FBD', 'SCL', 'IEC_TIMER', 'IEC_COUNTER'],
          limitations: ['Motion Control and F-CPU safety blocks are out of scope.'],
        },
      ],
      status: 'IMPLEMENTED',
      limitations: [
        'Bit memory spans up to 16,384 bytes (%M0.0–%M16383.7); Global DBs are recommended for structured programs.',
        'Hardware configuration (PROFINET IO modules, OB interrupts) must be configured in TIA Portal.',
      ],
    },
    {
      id: 'CPU 1515-2 PN',
      familyId: 's7-1500',
      name: 'CPU 1515-2 PN',
      description: 'Mid-to-high performance dual-subnet PROFINET S7-1500 CPU (500 KB program / 3 MB data memory).',
      workMemoryKb: 500,
      defaultFirmware: 'V3.0',
      firmwareVersions: [
        {
          version: 'V3.0',
          releaseNotes: 'Dual PROFINET interfaces for plant/machine network separation.',
          supportedFeatures: ['LAD', 'FBD', 'SCL', 'IEC_TIMER', 'IEC_COUNTER', 'Optimized DB'],
          limitations: ['Multi-axis motion & fail-safe F-CPU instructions are unsupported.'],
        },
      ],
      status: 'IMPLEMENTED',
      limitations: ['Native TIA Portal binary archive export is not supported; use structured LAD/SCL preview.'],
    },
  ],
};
