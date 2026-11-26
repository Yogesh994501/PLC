import type { PLCProject } from '../../packages/shared-types/src/index.ts';
import type {
  ManufacturerValidationIssue,
  ManufacturerValidationResult,
  ParsedManufacturerAddress,
  UniversalManufacturerAdapter,
} from '../core/types.ts';

/**
 * Schneider Electric Modicon M241 / M251 Adapter (Phase 8 — Priority Tier 2, IN_DEVELOPMENT).
 * Strictly scoped to Modicon M241 and M251 (EcoStruxure Machine Expert / CODESYS IEC 61131-3).
 */
export function parseSchneiderAddress(raw: string): ParsedManufacturerAddress {
  const trimmed = (raw ?? '').trim();
  const upper = trimmed.toUpperCase();
  if (!trimmed) {
    return { valid: false, raw, normalized: '', errorCode: 'SE-ADDR-EMPTY', errorMessage: 'Schneider Modicon address/variable cannot be empty.' };
  }
  if (/^(X|Y)\d+$/.test(upper)) {
    return {
      valid: false,
      raw,
      normalized: trimmed,
      errorCode: 'SE-MITSUBISHI-SYNTAX',
      errorMessage: `"${trimmed}" uses Mitsubishi X/Y notation. Modicon M241/M251 uses %IX/%QX/%MX/%MW or IEC variables.`,
      suggestion: 'Use %IX0.0, %QX0.0, %MX0.0, %MW0, or an IEC variable name.',
    };
  }
  if (/^-?\d+$/.test(trimmed) || /^T#\d+(MS|S)$/i.test(trimmed)) {
    return { valid: true, raw, normalized: trimmed, deviceCode: 'CONST', universalFamily: 'CONSTANT', dataType: trimmed.startsWith('T') ? 'TIME' : 'INT', isReadOnly: true };
  }
  if (/^%IX\d+\.\d+$/.test(upper)) {
    return { valid: true, raw, normalized: upper, deviceCode: '%IX', universalFamily: 'INPUT', dataType: 'BOOL', isReadOnly: true };
  }
  if (/^%QX\d+\.\d+$/.test(upper)) {
    return { valid: true, raw, normalized: upper, deviceCode: '%QX', universalFamily: 'OUTPUT', dataType: 'BOOL' };
  }
  if (/^%MX\d+(\.\d+)?$/.test(upper)) {
    return { valid: true, raw, normalized: upper, deviceCode: '%MX', universalFamily: 'INTERNAL_RELAY', dataType: 'BOOL' };
  }
  if (/^%(MW|MD)\d+$/.test(upper)) {
    return { valid: true, raw, normalized: upper, deviceCode: upper.slice(0, 3), universalFamily: 'DATA_REGISTER', dataType: upper.startsWith('%MD') ? 'DINT' : 'INT' };
  }
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed)) {
    return { valid: true, raw, normalized: trimmed, deviceCode: 'VAR', universalFamily: 'INTERNAL_RELAY', dataType: 'BOOL', isSymbolicTag: true };
  }
  return { valid: false, raw, normalized: trimmed, errorCode: 'SE-ADDR-SYNTAX', errorMessage: `Unrecognized Modicon M241/M251 address "${trimmed}".` };
}

export const schneiderAdapter: UniversalManufacturerAdapter = {
  id: 'schneider',
  name: 'Schneider Electric',
  shortName: 'Schneider',
  engineeringSoftware: 'EcoStruxure Machine Expert',
  status: 'IN_DEVELOPMENT',
  priorityTier: 2,
  summary:
    'IEC 61131-3 adapter scoped strictly to Modicon M241 and Modicon M251 controllers (EcoStruxure Machine Expert). Does not cover M221 or M580.',
  families: [
    {
      id: 'modicon-m241',
      name: 'Modicon M241',
      description: 'Compact logic controller with embedded I/O and CANopen/Ethernet.',
      engineeringSoftware: 'EcoStruxure Machine Expert',
      programmingStyle: 'HYBRID_IEC_ADDRESS_TAG',
      status: 'IN_DEVELOPMENT',
      models: [
        {
          id: 'TM241CE24R',
          familyId: 'modicon-m241',
          name: 'Modicon TM241CE24R',
          description: '24 I/O (14 DI, 10 relay DO), Ethernet port, CODESYS-based IEC 61131-3 runtime.',
          builtInInputs: 14,
          builtInOutputs: 10,
          defaultFirmware: 'V5.1',
          firmwareVersions: [
            {
              version: 'V5.1',
              releaseNotes: 'EcoStruxure Machine Expert V2.x runtime.',
              supportedFeatures: ['LD', 'ST', 'FBD', '%IX/%QX/%MX/%MW', 'IEC TON/TOF/CTU'],
              limitations: ['Does not cover Modicon M221 (Machine Expert Basic) or M580 (Control Expert).'],
            },
          ],
          status: 'IN_DEVELOPMENT',
          limitations: ['Native .project archive export is not implemented.'],
        },
      ],
    },
    {
      id: 'modicon-m251',
      name: 'Modicon M251',
      description: 'Modular Ethernet/CANopen logic controller without embedded I/O (uses TM3 expansion).',
      engineeringSoftware: 'EcoStruxure Machine Expert',
      programmingStyle: 'HYBRID_IEC_ADDRESS_TAG',
      status: 'IN_DEVELOPMENT',
      models: [
        {
          id: 'TM251MESE',
          familyId: 'modicon-m251',
          name: 'Modicon TM251MESE',
          description: 'Dual Ethernet logic controller for modular TM3 and distributed EtherNet/IP / Modbus TCP I/O.',
          defaultFirmware: 'V5.1',
          firmwareVersions: [
            {
              version: 'V5.1',
              releaseNotes: 'EcoStruxure Machine Expert V2.x runtime.',
              supportedFeatures: ['LD', 'ST', 'FBD', 'IEC TON/TOF/CTU'],
              limitations: ['Requires TM3/distributed I/O mapping in Machine Expert.'],
            },
          ],
          status: 'IN_DEVELOPMENT',
          limitations: ['No built-in physical I/O; Modbus TCP / CANopen bus configuration is out of scope.'],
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
    { code: '%IX', name: 'IEC Digital Input', universalFamily: 'INPUT', syntaxExample: '%IX0.0, %IX0.7', addressPattern: '^%IX\\d+\\.\\d+$', radix: 'byte-bit', defaultDataType: 'BOOL', accessMode: 'READ_ONLY', notes: 'Physical input bit.' },
    { code: '%QX', name: 'IEC Digital Output', universalFamily: 'OUTPUT', syntaxExample: '%QX0.0, %QX0.7', addressPattern: '^%QX\\d+\\.\\d+$', radix: 'byte-bit', defaultDataType: 'BOOL', accessMode: 'READ_WRITE', notes: 'Physical output bit.' },
    { code: '%MX', name: 'Memory Bit', universalFamily: 'INTERNAL_RELAY', syntaxExample: '%MX0.0, %MX10.0', addressPattern: '^%MX\\d+(\\.\\d+)?$', radix: 'byte-bit', defaultDataType: 'BOOL', accessMode: 'READ_WRITE', notes: 'Located memory bit.' },
    { code: '%MW', name: 'Memory Word', universalFamily: 'DATA_REGISTER', syntaxExample: '%MW0, %MW100', addressPattern: '^%MW\\d+$', radix: 'decimal', defaultDataType: 'INT', accessMode: 'READ_WRITE', notes: '16-bit Modbus-accessible word register.' },
  ],
  instructionCatalogue: [
    { universalOpcode: 'NO', vendorMnemonic: '-| |-', category: 'FUNCTION_BLOCK', name: 'Contact', description: 'IEC LD NO contact.', supported: true, supportedFamilies: ['modicon-m241', 'modicon-m251'] },
    { universalOpcode: 'NC', vendorMnemonic: '-|/|-', category: 'FUNCTION_BLOCK', name: 'Negated Contact', description: 'IEC LD NC contact.', supported: true, supportedFamilies: ['modicon-m241', 'modicon-m251'] },
    { universalOpcode: 'TON', vendorMnemonic: 'TON', category: 'TIMER', name: 'IEC On-Delay Timer', description: 'Standard IEC 61131-3 TON FB.', supported: true, requiresConversion: true, supportedFamilies: ['modicon-m241', 'modicon-m251'] },
    { universalOpcode: 'TOF', vendorMnemonic: 'TOF', category: 'TIMER', name: 'IEC Off-Delay Timer', description: 'Standard IEC 61131-3 TOF FB.', supported: true, supportedFamilies: ['modicon-m241', 'modicon-m251'] },
    { universalOpcode: 'CTU', vendorMnemonic: 'CTU', category: 'COUNTER', name: 'IEC Count Up', description: 'Standard IEC 61131-3 CTU FB.', supported: true, supportedFamilies: ['modicon-m241', 'modicon-m251'] },
    { universalOpcode: 'MOV', vendorMnemonic: 'MOVE', category: 'MOVE', name: 'Move', description: 'IEC MOVE box.', supported: true, supportedFamilies: ['modicon-m241', 'modicon-m251'] },
  ],
  rendererConfig: {
    modeId: 'schneider',
    implemented: true,
    displayName: 'EcoStruxure Machine Expert',
    railAccentColor: '#15803D',
    coilNotation: 'IEC_BOX',
    addressPlacement: 'ABOVE_SYMBOL',
    timerBoxLabel: 'IEC TON/TOF',
    counterBoxLabel: 'IEC CTU/CTD',
    notes: 'IEC 61131-3 CODESYS-derived LD styling for Modicon M241/M251.',
  },
  simulatorSemantics: {
    capabilityLevel: 'DIAGNOSTIC_ONLY',
    defaultTimerBaseMs: 1,
    supportsNativeTON: true,
    supportsNativeTOF: true,
    supportsNativeRTO: false,
    supportsEdgeSensitiveCTU: true,
    addressingModel: 'IEC_GENERIC',
    notes: 'Diagnostic preview only — Modicon M241/M251 hardware task timing and TM3 I/O bus are not cycle-simulated.',
    unsupportedNotes: ['Modicon M221, M340, and M580 are NOT covered by this adapter.'],
  },
  unsupportedFeatureWarnings: [
    'Scoped strictly to Modicon M241 and M251; does not support M221, M340, or M580 controllers.',
    'EcoStruxure Machine Expert .project binary export is not implemented.',
  ],
  documentationLinks: [
    {
      title: 'Modicon M241 Logic Controller Programming Guide',
      documentCode: 'EIO0000003059',
      scope: 'Modicon M241 memory mapping, IEC 61131-3 languages, and I/O rules',
    },
    {
      title: 'Modicon M251 Logic Controller Programming Guide',
      documentCode: 'EIO0000003097',
      scope: 'Modicon M251 configuration and TM3 expansion semantics',
    },
  ],
  aiAddressingPrompt:
    'Schneider Electric Modicon M241/M251 (EcoStruxure Machine Expert): Use IEC 61131-3 addressing (%IX0.0 inputs, %QX0.0 outputs, %MX0.0 memory bits, %MW0 words) or IEC variables with T#...ms time presets.',
  parseAddress: parseSchneiderAddress,
  validateProject(project: PLCProject, options?: { cpuModel?: string }): ManufacturerValidationResult {
    const cpuModel = options?.cpuModel || project.plcModel || 'TM241CE24R';
    const issues: ManufacturerValidationIssue[] = [];
    for (const p of project.programs) {
      for (const n of p.networks) {
        for (const r of n.rungs) {
          for (const el of r.elements) {
            const parsed = parseSchneiderAddress(el.device.address);
            if (!parsed.valid) {
              issues.push({
                errorCode: parsed.errorCode || 'SE-ADDR-INVALID',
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
      manufacturer: 'schneider',
      cpuModel,
      checkedAt: new Date().toISOString(),
      errorCount: issues.filter((i) => i.severity === 'error').length,
      warningCount: issues.filter((i) => i.severity === 'warning').length,
      infoCount: issues.filter((i) => i.severity === 'info').length,
      issues,
    };
  },

  compilePreview(project: PLCProject, options?: { cpuModel?: string }) {
    const cpuModel = options?.cpuModel || project.plcModel || 'TM241CE24R';
    const lines: string[] = [
      `(* Schneider EcoStruxure Machine Expert ST/LD Preview — Target: ${cpuModel} *)`,
      'PROGRAM PLC_PRG',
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
          for (const c of coils) {
            if (c.coilType === 'SET') {
              lines.push(`IF ${expr} THEN ${c.device.address} := TRUE; END_IF;`);
            } else if (c.coilType === 'RESET') {
              lines.push(`IF ${expr} THEN ${c.device.address} := FALSE; END_IF;`);
            } else {
              lines.push(`${c.device.address} := ${c.coilType === 'NEGATED' ? `NOT (${expr})` : expr};`);
            }
          }
        }
      }
    }
    lines.push('END_PROGRAM');
    return {
      format: 'EcoStruxure Machine Expert ST Preview',
      text: lines.join('\n'),
      warnings: [
        'Scoped strictly to Modicon M241/M251 preview — verify TM3 I/O configuration inside EcoStruxure Machine Expert.',
      ],
    };
  },
};
