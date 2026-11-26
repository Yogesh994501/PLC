import type { UniversalManufacturerAdapter } from '../core/types.ts';
import { compileSiemensPreview } from './compiler/index.ts';
import { parseSiemensAddress, SIEMENS_DEVICE_CATALOGUE } from './devices/index.ts';
import { SIEMENS_INSTRUCTION_CATALOGUE } from './instructions/index.ts';
import { SIEMENS_RENDERER_CONFIG } from './renderer/index.ts';
import { SIEMENS_S7_1200_FAMILY } from './s7-1200/index.ts';
import { SIEMENS_S7_1500_FAMILY } from './s7-1500/index.ts';
import { SIEMENS_SIMULATOR_SEMANTICS } from './simulator/index.ts';
import { validateSiemensProject } from './validation/index.ts';

export * from './shared/types.ts';
export * from './devices/index.ts';
export * from './instructions/index.ts';
export * from './s7-1200/index.ts';
export * from './s7-1500/index.ts';
export * from './validation/index.ts';
export * from './compiler/index.ts';
export * from './renderer/index.ts';
export * from './simulator/index.ts';
export * from './import/index.ts';
export * from './export/index.ts';

/**
 * Siemens SIMATIC S7-1200 & S7-1500 Manufacturer Adapter (Phase 8).
 * Implements TIA Portal LAD device addressing, IEC timer/counter semantics,
 * validation, preview compilation, renderer conventions, and simulation semantics.
 */
export const siemensAdapter: UniversalManufacturerAdapter = {
  id: 'siemens',
  name: 'Siemens SIMATIC',
  shortName: 'Siemens',
  engineeringSoftware: 'TIA Portal (STEP 7)',
  status: 'TESTED',
  priorityTier: 1,
  summary:
    'SIMATIC S7-1200 (Tested) and S7-1500 (Implemented) adapter using TIA Portal byte.bit addressing (%I/%Q/%M/DB) and IEC 61131-3 timer/counter semantics.',
  families: [SIEMENS_S7_1200_FAMILY, SIEMENS_S7_1500_FAMILY],
  capabilities: {
    addressParsing: 'FULL',
    validation: 'FULL',
    instructionMapping: 'FULL',
    compilationPreview: 'PARTIAL',
    rendererConvention: 'FULL',
    simulation: 'PARTIAL',
    importSupport: 'UNSUPPORTED',
    exportSupport: 'PARTIAL',
    aiPromptConstraints: 'FULL',
    conversionSupport: 'FULL',
  },
  deviceCatalogue: SIEMENS_DEVICE_CATALOGUE,
  instructionCatalogue: SIEMENS_INSTRUCTION_CATALOGUE,
  rendererConfig: SIEMENS_RENDERER_CONFIG,
  simulatorSemantics: SIEMENS_SIMULATOR_SEMANTICS,
  unsupportedFeatureWarnings: [
    'Native TIA Portal .ap18/.zap18 binary archives cannot be generated or imported directly.',
    'S7-1200 does not support Statement List (STL) or legacy S5 timers.',
    'PROFINET IO hardware configuration, Motion Control TOs, PID_Compact, and Fail-Safe (F-CPU) blocks are unsupported.',
    'P_TRIG / N_TRIG edge contacts require a dedicated persistent BOOL edge memory bit in TIA Portal.',
  ],
  documentationLinks: [
    {
      title: 'SIMATIC S7-1200 Programmable Controller System Manual',
      documentCode: 'A5E02486680',
      url: 'https://support.industry.siemens.com/cs/document/109797240',
      scope: 'S7-1200 hardware, addressing, and LAD instructions',
    },
    {
      title: 'SIMATIC S7-1500 / ET 200MP Automation System Manual',
      documentCode: 'A5E03461182',
      url: 'https://support.industry.siemens.com/cs/document/59191792',
      scope: 'S7-1500 hardware, memory areas, and firmware capabilities',
    },
  ],
  aiAddressingPrompt:
    'Siemens SIMATIC S7-1200/S7-1500 (TIA Portal LAD): Inputs %I0.0..%I0.7 (bit offset strictly 0-7, NEVER %I0.8 or X0!), Outputs %Q0.0..%Q0.7, Memory %M0.0..%M10.7, Words %MW0/%MD0 or Data Blocks DB1.DBX0.0/DB1.DBW0, IEC Timers TON_DB0/TOF_DB0 with T#...ms presets (e.g., T#5000ms), IEC Counters CTU_DB0 with integer presets (e.g., 5). Never use Mitsubishi X/Y/K/H/SM notation.',
  parseAddress: parseSiemensAddress,
  validateProject: validateSiemensProject,
  compilePreview: compileSiemensPreview,
};
