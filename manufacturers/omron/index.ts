import type { PLCProject } from '../../packages/shared-types/src/index.ts';
import type {
  ManufacturerValidationIssue,
  ManufacturerValidationResult,
  ParsedManufacturerAddress,
  UniversalManufacturerAdapter,
} from '../core/types.ts';

/**
 * Omron Sysmac NX / NJ Adapter (Phase 8 — Priority Tier 2, IN_DEVELOPMENT).
 * Models IEC 61131-3 variable addressing alongside optional AT-mapped CIO/W/D/H memory.
 */
export function parseOmronAddress(raw: string): ParsedManufacturerAddress {
  const trimmed = (raw ?? '').trim();
  const upper = trimmed.toUpperCase();
  if (!trimmed) {
    return { valid: false, raw, normalized: '', errorCode: 'OMRON-ADDR-EMPTY', errorMessage: 'Omron variable or memory address cannot be empty.' };
  }
  if (/^(X|Y)\d+$/.test(upper)) {
    return {
      valid: false,
      raw,
      normalized: trimmed,
      errorCode: 'OMRON-MITSUBISHI-SYNTAX',
      errorMessage: `"${trimmed}" uses Mitsubishi X/Y notation. Omron NX/NJ uses IEC variables or CIO/W/D/H memory.`,
      suggestion: 'Use an IEC variable name (e.g., Start_PB) or Omron AT address (e.g., CIO0.00, W0.00, D100).',
    };
  }
  if (/^-?\d+$/.test(trimmed) || /^T#\d+(MS|S)$/i.test(trimmed)) {
    return { valid: true, raw, normalized: trimmed, deviceCode: 'CONST', universalFamily: 'CONSTANT', dataType: trimmed.startsWith('T') ? 'TIME' : 'INT', isReadOnly: true };
  }
  if (/^(CIO|W|H)\d+\.\d{1,2}$/.test(upper)) {
    return { valid: true, raw, normalized: upper, deviceCode: upper.match(/^[A-Z]+/)?.[0], universalFamily: upper.startsWith('CIO') ? 'INPUT' : 'INTERNAL_RELAY', dataType: 'BOOL' };
  }
  if (/^D\d+$/.test(upper)) {
    return { valid: true, raw, normalized: upper, deviceCode: 'D', universalFamily: 'DATA_REGISTER', dataType: 'INT' };
  }
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed)) {
    return { valid: true, raw, normalized: trimmed, deviceCode: 'VAR', universalFamily: 'INTERNAL_RELAY', dataType: 'BOOL', isSymbolicTag: true };
  }
  return { valid: false, raw, normalized: trimmed, errorCode: 'OMRON-ADDR-SYNTAX', errorMessage: `Unrecognized Omron NX/NJ variable or address "${trimmed}".` };
}

export const omronAdapter: UniversalManufacturerAdapter = {
  id: 'omron',
  name: 'Omron Industrial Automation',
  shortName: 'Omron',
  engineeringSoftware: 'Sysmac Studio',
  status: 'IN_DEVELOPMENT',
  priorityTier: 2,
  summary:
    'Sysmac NX and NJ machine automation controller adapter modeling IEC 61131-3 variables and AT-mapped CIO/W/D/H memory.',
  families: [
    {
      id: 'sysmac-nx',
      name: 'Sysmac NX Series',
      description: 'Integrated EtherCAT machine controllers (NX1P2 / NX102).',
      engineeringSoftware: 'Sysmac Studio',
      programmingStyle: 'IEC_VARIABLE',
      status: 'IN_DEVELOPMENT',
      models: [
        {
          id: 'NX1P2-9024DT',
          familyId: 'sysmac-nx',
          name: 'NX1P2-9024DT',
          description: '24-point compact NX CPU (14 DI / 10 DO NPN, built-in EtherCAT & EtherNet/IP).',
          builtInInputs: 14,
          builtInOutputs: 10,
          defaultFirmware: 'V1.45',
          firmwareVersions: [
            {
              version: 'V1.45',
              releaseNotes: 'Sysmac Studio V1.5x compatible firmware.',
              supportedFeatures: ['IEC 61131-3 Variables', 'Ladder/ST', 'TON/TOF/CTU'],
              limitations: ['EtherCAT motion axes and Sysmac .smc2 project export are unsupported.'],
            },
          ],
          status: 'IN_DEVELOPMENT',
          limitations: ['Sysmac Studio .smc2 archives and EtherCAT motion FBs are not implemented.'],
        },
      ],
    },
    {
      id: 'sysmac-nj',
      name: 'Sysmac NJ Series',
      description: 'High-speed modular machine automation controllers (NJ501).',
      engineeringSoftware: 'Sysmac Studio',
      programmingStyle: 'IEC_VARIABLE',
      status: 'SCAFFOLDED',
      models: [
        {
          id: 'NJ501-1300',
          familyId: 'sysmac-nj',
          name: 'NJ501-1300',
          description: 'Up to 16-axis synchronized EtherCAT motion & logic controller.',
          defaultFirmware: 'V1.45',
          firmwareVersions: [
            {
              version: 'V1.45',
              releaseNotes: 'Sysmac NJ501 standard firmware.',
              supportedFeatures: ['IEC 61131-3 Variables', 'Basic Ladder Logic'],
              limitations: ['Motion control and database connection instructions are unsupported.'],
            },
          ],
          status: 'SCAFFOLDED',
          limitations: ['Multi-axis MC_* motion instructions are out of scope.'],
        },
      ],
    },
  ],
  capabilities: {
    addressParsing: 'PARTIAL',
    validation: 'PARTIAL',
    instructionMapping: 'PARTIAL',
    compilationPreview: 'PARTIAL',
    rendererConvention: 'PARTIAL',
    simulation: 'DIAGNOSTIC_ONLY',
    importSupport: 'UNSUPPORTED',
    exportSupport: 'UNSUPPORTED',
    aiPromptConstraints: 'PARTIAL',
    conversionSupport: 'PARTIAL',
  },
  deviceCatalogue: [
    { code: 'VAR', name: 'IEC Global / Local Variable', universalFamily: 'INTERNAL_RELAY', syntaxExample: 'Start_PB, Motor_Run', addressPattern: '^[A-Za-z_][A-Za-z0-9_]*$', radix: 'symbolic-tag', defaultDataType: 'BOOL', accessMode: 'READ_WRITE', notes: 'Primary Sysmac NX/NJ addressing model.' },
    { code: 'CIO', name: 'Core I/O Memory (AT-mapped)', universalFamily: 'INPUT', syntaxExample: 'CIO0.00, CIO1.05', addressPattern: '^CIO\\d+\\.\\d{1,2}$', radix: 'decimal', defaultDataType: 'BOOL', accessMode: 'READ_WRITE', notes: 'Legacy/AT-mapped I/O area.' },
    { code: 'D', name: 'DM Data Memory', universalFamily: 'DATA_REGISTER', syntaxExample: 'D0, D100', addressPattern: '^D\\d+$', radix: 'decimal', defaultDataType: 'INT', accessMode: 'READ_WRITE', notes: 'Word memory area.' },
  ],
  instructionCatalogue: [
    { universalOpcode: 'NO', vendorMnemonic: 'LD', category: 'FUNCTION_BLOCK', name: 'NO Contact', description: 'IEC variable NO contact.', supported: true, supportedFamilies: ['sysmac-nx', 'sysmac-nj'] },
    { universalOpcode: 'NC', vendorMnemonic: 'LD NOT', category: 'FUNCTION_BLOCK', name: 'NC Contact', description: 'IEC variable NC contact.', supported: true, supportedFamilies: ['sysmac-nx', 'sysmac-nj'] },
    { universalOpcode: 'TON', vendorMnemonic: 'TON', category: 'TIMER', name: 'IEC On-Delay Timer', description: 'IEC 61131-3 TON FB with TIME literal.', supported: true, requiresConversion: true, supportedFamilies: ['sysmac-nx', 'sysmac-nj'] },
    { universalOpcode: 'CTU', vendorMnemonic: 'CTU', category: 'COUNTER', name: 'IEC Count Up', description: 'IEC 61131-3 CTU FB.', supported: true, supportedFamilies: ['sysmac-nx', 'sysmac-nj'] },
    { universalOpcode: 'MOV', vendorMnemonic: 'MOVE', category: 'MOVE', name: 'Move', description: 'IEC MOVE instruction.', supported: true, supportedFamilies: ['sysmac-nx', 'sysmac-nj'] },
    { universalOpcode: 'ADD', vendorMnemonic: '+', category: 'ARITHMETIC', name: 'Add', description: 'IEC arithmetic addition.', supported: true, supportedFamilies: ['sysmac-nx', 'sysmac-nj'] },
  ],
  rendererConfig: {
    modeId: 'omron',
    implemented: true,
    displayName: 'Omron Sysmac Studio',
    railAccentColor: '#005BAC',
    coilNotation: 'IEC_BOX',
    addressPlacement: 'TAG_HEADER',
    timerBoxLabel: 'IEC TON/TOF',
    counterBoxLabel: 'IEC CTU/CTD',
    notes: 'Variable-oriented IEC ladder presentation.',
  },
  simulatorSemantics: {
    capabilityLevel: 'DIAGNOSTIC_ONLY',
    defaultTimerBaseMs: 1,
    supportsNativeTON: true,
    supportsNativeTOF: true,
    supportsNativeRTO: false,
    supportsEdgeSensitiveCTU: true,
    addressingModel: 'IEC_GENERIC',
    notes: 'Diagnostic preview only — Omron Sysmac task scheduling and EtherCAT I/O refresh are not cycle-simulated.',
    unsupportedNotes: ['Sysmac Studio motion control (MC_*), EtherCAT distributed clocks, and NJ/NX task preemption are not simulated.'],
  },
  unsupportedFeatureWarnings: [
    'Omron NX/NJ adapter is IN_DEVELOPMENT; native .smc2 project export and full instruction simulation are not yet complete.',
  ],
  documentationLinks: [
    {
      title: 'NJ/NX-series Instructions Reference Manual',
      documentCode: 'W502',
      scope: 'Sysmac NX/NJ IEC 61131-3 instruction semantics and variables',
    },
  ],
  aiAddressingPrompt:
    'Omron Sysmac NX/NJ (Sysmac Studio): Use IEC 61131-3 symbolic variable names (e.g., Start_PB, Pump_Run) or optional AT-mapped CIO/W/D addresses with IEC TIME presets (T#5000ms). Never use Mitsubishi X/Y/K/SM notation.',
  parseAddress: parseOmronAddress,
  validateProject(project: PLCProject, options?: { cpuModel?: string }): ManufacturerValidationResult {
    const cpuModel = options?.cpuModel || project.plcModel || 'NX1P2-9024DT';
    const issues: ManufacturerValidationIssue[] = [];
    for (const p of project.programs) {
      for (const n of p.networks) {
        for (const r of n.rungs) {
          for (const el of r.elements) {
            const parsed = parseOmronAddress(el.device.address);
            if (!parsed.valid) {
              issues.push({
                errorCode: parsed.errorCode || 'OMRON-ADDR-INVALID',
                severity: 'error',
                definiteFailure: true,
                message: `Rung ${r.rungNumber}: ${parsed.errorMessage}`,
                rungId: r.id,
                rungNumber: r.rungNumber,
                elementId: el.id,
                deviceAddress: el.device.address,
                suggestion: parsed.suggestion,
              });
            }
          }
        }
      }
    }
    return {
      valid: issues.every((i) => i.severity !== 'error'),
      manufacturer: 'omron',
      cpuModel,
      checkedAt: new Date().toISOString(),
      errorCount: issues.filter((i) => i.severity === 'error').length,
      warningCount: issues.filter((i) => i.severity === 'warning').length,
      infoCount: issues.filter((i) => i.severity === 'info').length,
      issues,
    };
  },

  compilePreview(project: PLCProject, options?: { cpuModel?: string }) {
    const cpuModel = options?.cpuModel || project.plcModel || 'NX1P2-9024DT';
    const lines: string[] = [
      `(* Omron Sysmac Studio IEC 61131-3 ST Preview — Target: ${cpuModel} *)`,
      'PROGRAM Main',
    ];
    for (const p of project.programs) {
      for (const n of p.networks) {
        for (const r of n.rungs) {
          lines.push(`(* Rung ${r.rungNumber}: ${r.label || 'Untitled'} *)`);
          const inputs = r.elements
            .filter((el) => el.kind === 'contact')
            .map((el) => (el.contactType === 'NC' ? `NOT ${el.device.address}` : el.device.address));
          const expr = inputs.length > 0 ? inputs.join(' AND ') : 'TRUE';
          const coils = r.elements.filter((el) => el.kind === 'coil');
          if (coils.length > 0) {
            for (const c of coils) {
              if (c.coilType === 'SET') {
                lines.push(`IF ${expr} THEN ${c.device.address} := TRUE; END_IF;`);
              } else if (c.coilType === 'RESET') {
                lines.push(`IF ${expr} THEN ${c.device.address} := FALSE; END_IF;`);
              } else if (c.coilType === 'NEGATED') {
                lines.push(`${c.device.address} := NOT (${expr});`);
              } else {
                lines.push(`${c.device.address} := ${expr};`);
              }
            }
          } else {
            lines.push(`(* Logic condition: ${expr} *)`);
          }
        }
      }
    }
    lines.push('END_PROGRAM');
    return {
      format: 'Omron Sysmac IEC 61131-3 ST Preview',
      text: lines.join('\n'),
      warnings: [
        'Omron Sysmac Studio preview only — verify AT mappings and FB instances in Sysmac Studio (.smc2 binary export is unsupported).',
      ],
    };
  },
};
