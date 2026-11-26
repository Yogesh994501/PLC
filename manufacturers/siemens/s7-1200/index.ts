import type { PLCFamilySpec } from '../../core/types.ts';

export const SIEMENS_S7_1200_FAMILY: PLCFamilySpec = {
  id: 's7-1200',
  name: 'SIMATIC S7-1200',
  description: 'Compact modular controller family programmed in STEP 7 Basic / Professional (TIA Portal).',
  engineeringSoftware: 'TIA Portal (STEP 7 Basic / Professional)',
  programmingStyle: 'HYBRID_IEC_ADDRESS_TAG',
  status: 'TESTED',
  models: [
    {
      id: 'CPU 1211C DC/DC/DC',
      familyId: 's7-1200',
      name: 'CPU 1211C DC/DC/DC',
      description: 'Compact entry-level S7-1200 CPU (6 DI / 4 DO / 2 AI, 50 KB work memory).',
      builtInInputs: 6,
      builtInOutputs: 4,
      workMemoryKb: 50,
      defaultFirmware: 'V4.6',
      firmwareVersions: [
        {
          version: 'V4.6',
          releaseNotes: 'TIA Portal V18+ firmware with OPC UA server and IEC 61131-3 LAD/FBD/SCL.',
          supportedFeatures: ['LAD', 'FBD', 'SCL', 'IEC_TIMER', 'IEC_COUNTER', 'Optimized DB'],
          limitations: ['No STL language support on S7-1200', 'No central signal module expansion on 1211C'],
        },
        {
          version: 'V4.5',
          releaseNotes: 'TIA Portal V17 firmware.',
          supportedFeatures: ['LAD', 'FBD', 'SCL', 'IEC_TIMER', 'IEC_COUNTER'],
          limitations: ['No STL language support on S7-1200'],
        },
      ],
      status: 'TESTED',
      limitations: [
        'S7-1200 does not support Statement List (STL) or S7-300/400 legacy S5 timers.',
        'Bit memory area is limited to 4096 bytes (%M0.0–%M4095.7).',
      ],
    },
    {
      id: 'CPU 1214C DC/DC/RLY',
      familyId: 's7-1200',
      name: 'CPU 1214C DC/DC/RLY',
      description: 'Mid-range S7-1200 CPU (14 DI / 10 DO relay / 2 AI, 100 KB work memory).',
      builtInInputs: 14,
      builtInOutputs: 10,
      workMemoryKb: 100,
      defaultFirmware: 'V4.6',
      firmwareVersions: [
        {
          version: 'V4.6',
          releaseNotes: 'TIA Portal V18+ firmware supporting up to 8 signal modules.',
          supportedFeatures: ['LAD', 'FBD', 'SCL', 'IEC_TIMER', 'IEC_COUNTER', 'PID_Compact'],
          limitations: ['No STL language support on S7-1200'],
        },
        {
          version: 'V4.5',
          releaseNotes: 'TIA Portal V17 firmware.',
          supportedFeatures: ['LAD', 'FBD', 'SCL', 'IEC_TIMER', 'IEC_COUNTER'],
          limitations: ['No STL language support on S7-1200'],
        },
      ],
      status: 'TESTED',
      limitations: [
        'Relay outputs are unsuitable for high-speed PWM/PTO pulse output.',
        'Native TIA Portal .ap18/.zap18 project archives are not generated directly.',
      ],
    },
    {
      id: 'CPU 1215C DC/DC/DC',
      familyId: 's7-1200',
      name: 'CPU 1215C DC/DC/DC',
      description: 'Dual PROFINET port S7-1200 CPU (14 DI / 10 DO / 2 AI / 2 AO, 125 KB work memory).',
      builtInInputs: 14,
      builtInOutputs: 10,
      workMemoryKb: 125,
      defaultFirmware: 'V4.6',
      firmwareVersions: [
        {
          version: 'V4.6',
          releaseNotes: 'Dual PROFINET interface with IRT/MRP support.',
          supportedFeatures: ['LAD', 'FBD', 'SCL', 'IEC_TIMER', 'IEC_COUNTER'],
          limitations: ['No STL language support on S7-1200'],
        },
      ],
      status: 'IMPLEMENTED',
      limitations: ['Motion technology objects are not simulated in PLC GENIUS.'],
    },
  ],
};
