import type { PLCProject } from '../../packages/shared-types/src/index.ts';
import type {
  ManufacturerDeviceRule,
  ManufacturerInstructionSpec,
  ManufacturerValidationIssue,
  ManufacturerValidationResult,
  ParsedManufacturerAddress,
  UniversalManufacturerAdapter,
} from '../core/types.ts';

/**
 * Rockwell Automation / Allen-Bradley Logix 5000 Adapter (Phase 8 — Priority Tier 2).
 * Models CompactLogix & ControlLogix tag-based addressing (BOOL, INT, DINT, REAL,
 * arrays, structures, Timer/Counter tags). Rejects Mitsubishi X/Y notation.
 */
const ROCKWELL_DEVICE_CATALOGUE: ManufacturerDeviceRule[] = [
  {
    code: 'LOCAL_I',
    name: 'Local Module Input Tag',
    universalFamily: 'INPUT',
    syntaxExample: 'Local:1:I.Data.0, Local:1:I.Data.15',
    addressPattern: '^Local:\\d+:I\\.Data\\.\\d+$',
    radix: 'symbolic-tag',
    defaultDataType: 'BOOL',
    accessMode: 'READ_ONLY',
    notes: 'Module-defined hardware input tag (read-only from ladder OTE/OTL/OTU coils).',
    documentationRef: 'Rockwell 1756-PM004 — Logix 5000 Controllers I/O and Tag Data',
  },
  {
    code: 'LOCAL_O',
    name: 'Local Module Output Tag',
    universalFamily: 'OUTPUT',
    syntaxExample: 'Local:2:O.Data.0, Local:2:O.Data.7',
    addressPattern: '^Local:\\d+:O\\.Data\\.\\d+$',
    radix: 'symbolic-tag',
    defaultDataType: 'BOOL',
    accessMode: 'READ_WRITE',
    notes: 'Module-defined hardware output tag.',
    documentationRef: 'Rockwell 1756-PM004 — Logix 5000 Controllers I/O and Tag Data',
  },
  {
    code: 'TAG',
    name: 'Controller / Program Symbolic Tag (BOOL, INT, DINT, REAL, Array, Struct)',
    universalFamily: 'INTERNAL_RELAY',
    syntaxExample: 'Motor_Run, Tank_Level[0], Pump.Running, Recipe_Setpoint',
    addressPattern: '^[A-Za-z_][A-Za-z0-9_]*(\\[\\d+\\])?(\\.[A-Za-z_][A-Za-z0-9_]*(\\[\\d+\\])?)*$',
    radix: 'symbolic-tag',
    defaultDataType: 'BOOL',
    accessMode: 'READ_WRITE',
    notes: 'Logix 5000 is purely tag-based (max 40 characters per identifier, letters/digits/underscores, starting with letter/underscore).',
    documentationRef: 'Rockwell 1756-PM004 — Tag Naming Rules',
  },
  {
    code: 'TIMER_TAG',
    name: 'TIMER Structure Tag (.PRE, .ACC, .EN, .TT, .DN)',
    universalFamily: 'TIMER',
    syntaxExample: 'Tmr_Spray, Tmr_Spray.DN, Tmr_Spray.ACC',
    addressPattern: '^[A-Za-z_][A-Za-z0-9_]*(\\.(PRE|ACC|EN|TT|DN))?$',
    radix: 'symbolic-tag',
    defaultDataType: 'TIME',
    accessMode: 'READ_WRITE',
    notes: 'Logix 5000 TIMER tags always use a 1 ms timebase (.PRE and .ACC are 32-bit DINT milliseconds).',
    documentationRef: 'Rockwell 1756-RM003 — Timer and Counter Instructions',
  },
  {
    code: 'COUNTER_TAG',
    name: 'COUNTER Structure Tag (.PRE, .ACC, .CU, .CD, .DN, .OV, .UN)',
    universalFamily: 'COUNTER',
    syntaxExample: 'Cnt_Vehicles, Cnt_Vehicles.DN, Cnt_Vehicles.ACC',
    addressPattern: '^[A-Za-z_][A-Za-z0-9_]*(\\.(PRE|ACC|CU|CD|DN|OV|UN))?$',
    radix: 'symbolic-tag',
    defaultDataType: 'DINT',
    accessMode: 'READ_WRITE',
    notes: 'Logix 5000 COUNTER tags use 32-bit DINT .PRE and .ACC with RES instruction for reset.',
    documentationRef: 'Rockwell 1756-RM003 — Timer and Counter Instructions',
  },
];

const ROCKWELL_INSTRUCTIONS: ManufacturerInstructionSpec[] = [
  { universalOpcode: 'NO', vendorMnemonic: 'XIC', category: 'FUNCTION_BLOCK', name: 'Examine If Closed', description: 'TRUE when referenced BOOL tag is 1.', supported: true, supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'NC', vendorMnemonic: 'XIO', category: 'FUNCTION_BLOCK', name: 'Examine If Open', description: 'TRUE when referenced BOOL tag is 0.', supported: true, supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'POSITIVE_EDGE', vendorMnemonic: 'ONS', category: 'FUNCTION_BLOCK', name: 'One Shot', description: 'Rising-edge pulse requiring a dedicated BOOL storage bit tag.', supported: true, requiresAdditionalOperands: ['STORAGE_BIT_TAG'], semanticDifferenceNote: 'ONS requires a unique BOOL storage tag.', supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'TON', vendorMnemonic: 'TON', category: 'TIMER', name: 'Timer On Delay', description: '1 ms timebase TIMER tag instruction.', supported: true, requiresConversion: true, semanticDifferenceNote: 'Preset (.PRE) is in milliseconds (DINT).', supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'TOF', vendorMnemonic: 'TOF', category: 'TIMER', name: 'Timer Off Delay', description: '1 ms timebase off-delay TIMER tag.', supported: true, supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'RTO', vendorMnemonic: 'RTO', category: 'TIMER', name: 'Retentive Timer On', description: 'Retains .ACC until cleared by RES.', supported: true, supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'CTU', vendorMnemonic: 'CTU', category: 'COUNTER', name: 'Count Up', description: 'Increments COUNTER.ACC on false-to-true rung transition.', supported: true, supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'RST', vendorMnemonic: 'RES / OTU', category: 'FUNCTION_BLOCK', name: 'Reset / Output Unlatch', description: 'RES clears TIMER/COUNTER tags; OTU clears BOOL latch tags.', supported: true, requiresConversion: true, supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'CMP_EQ', vendorMnemonic: 'EQU', category: 'COMPARE', name: 'Equal', description: 'TRUE when Source A == Source B.', supported: true, supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'CMP_NE', vendorMnemonic: 'NEQ', category: 'COMPARE', name: 'Not Equal', description: 'TRUE when Source A <> Source B.', supported: true, supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'CMP_GT', vendorMnemonic: 'GRT', category: 'COMPARE', name: 'Greater Than', description: 'TRUE when Source A > Source B.', supported: true, supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'CMP_GE', vendorMnemonic: 'GEQ', category: 'COMPARE', name: 'Greater Than or Equal', description: 'TRUE when Source A >= Source B.', supported: true, supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'CMP_LT', vendorMnemonic: 'LES', category: 'COMPARE', name: 'Less Than', description: 'TRUE when Source A < Source B.', supported: true, supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'CMP_LE', vendorMnemonic: 'LEQ', category: 'COMPARE', name: 'Less Than or Equal', description: 'TRUE when Source A <= Source B.', supported: true, supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'MOV', vendorMnemonic: 'MOV', category: 'MOVE', name: 'Move', description: 'Copies Source tag/literal to Dest tag.', supported: true, supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'ADD', vendorMnemonic: 'ADD', category: 'ARITHMETIC', name: 'Add', description: 'Dest := Source A + Source B.', supported: true, supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'SUB', vendorMnemonic: 'SUB', category: 'ARITHMETIC', name: 'Subtract', description: 'Dest := Source A - Source B.', supported: true, supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'MUL', vendorMnemonic: 'MUL', category: 'ARITHMETIC', name: 'Multiply', description: 'Dest := Source A * Source B.', supported: true, supportedFamilies: ['compactlogix', 'controllogix'] },
  { universalOpcode: 'DIV', vendorMnemonic: 'DIV', category: 'ARITHMETIC', name: 'Divide', description: 'Dest := Source A / Source B.', supported: true, supportedFamilies: ['compactlogix', 'controllogix'] },
];

export function parseRockwellTagAddress(raw: string): ParsedManufacturerAddress {
  const trimmed = (raw ?? '').trim();
  const upper = trimmed.toUpperCase();
  if (!trimmed) {
    return {
      valid: false,
      raw,
      normalized: '',
      errorCode: 'AB-TAG-EMPTY',
      errorMessage: 'Rockwell Logix 5000 tag name cannot be empty.',
      suggestion: 'Provide a descriptive tag name (e.g., Start_PB, Local:1:I.Data.0, Motor_Run).',
    };
  }

  // Strictly reject Mitsubishi X/Y/M/D/K/H/SM device notation in Rockwell projects!
  if (/^(X|Y|M|D|SM)\d+$/.test(upper) || /^K-?\d+$/.test(upper) || /^H[0-9A-F]+$/.test(upper)) {
    return {
      valid: false,
      raw,
      normalized: trimmed,
      errorCode: 'AB-MITSUBISHI-NOTATION-REJECTED',
      errorMessage: `"${trimmed}" uses Mitsubishi device notation, which is invalid in Rockwell Logix 5000 tag-based controllers.`,
      suggestion: 'Use Logix 5000 tags (e.g., Local:1:I.Data.0, Local:2:O.Data.0, Motor_Run, or plain integer literals like 5000).',
    };
  }

  // Numeric literal
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return {
      valid: true,
      raw,
      normalized: trimmed,
      deviceCode: 'CONST',
      universalFamily: 'CONSTANT',
      dataType: trimmed.includes('.') ? 'REAL' : 'DINT',
      isReadOnly: true,
    };
  }

  // Local hardware module tags: Local:1:I.Data.0 or Local:2:O.Data.3
  const ioMatch = /^Local:(\d+):(I|O)\.Data\.(\d+)$/i.exec(trimmed);
  if (ioMatch) {
    const isInput = ioMatch[2].toUpperCase() === 'I';
    return {
      valid: true,
      raw,
      normalized: trimmed,
      deviceCode: isInput ? 'LOCAL_I' : 'LOCAL_O',
      universalFamily: isInput ? 'INPUT' : 'OUTPUT',
      dataType: 'BOOL',
      isSymbolicTag: true,
      isReadOnly: isInput,
    };
  }

  // Valid Logix 5000 tag (with optional array index and struct member access)
  if (/^[A-Za-z_][A-Za-z0-9_]{0,39}(\[\d+\])?(\.[A-Za-z_][A-Za-z0-9_]{0,39}(\[\d+\])?)*$/.test(trimmed)) {
    const isTimerMember = /\.(PRE|ACC|EN|TT|DN)$/i.test(trimmed);
    return {
      valid: true,
      raw,
      normalized: trimmed,
      deviceCode: isTimerMember ? 'TIMER_TAG' : 'TAG',
      universalFamily: 'INTERNAL_RELAY',
      dataType: /\.(PRE|ACC)$/i.test(trimmed) ? 'DINT' : 'BOOL',
      isSymbolicTag: true,
      isReadOnly: false,
    };
  }

  return {
    valid: false,
    raw,
    normalized: trimmed,
    errorCode: 'AB-TAG-SYNTAX',
    errorMessage: `Invalid Rockwell Logix 5000 tag syntax "${trimmed}".`,
    suggestion: 'Tags must start with a letter or underscore (max 40 chars per segment) with optional [index] or .Member.',
  };
}

export const rockwellAdapter: UniversalManufacturerAdapter = {
  id: 'rockwell',
  name: 'Rockwell Automation / Allen-Bradley',
  shortName: 'Rockwell',
  engineeringSoftware: 'Studio 5000 Logix Designer',
  status: 'IN_DEVELOPMENT',
  priorityTier: 2,
  summary:
    'Tag-based Logix 5000 adapter architecture for CompactLogix 5380 and ControlLogix 5580 with BOOL/INT/DINT/REAL/Array/Struct tag validation.',
  families: [
    {
      id: 'compactlogix',
      name: 'CompactLogix 5380',
      description: 'Mid-range tag-based Logix 5000 controllers (5069 platform).',
      engineeringSoftware: 'Studio 5000 Logix Designer',
      programmingStyle: 'TAG_BASED',
      status: 'IN_DEVELOPMENT',
      models: [
        {
          id: '5069-L306ER',
          familyId: 'compactlogix',
          name: 'CompactLogix 5069-L306ER',
          description: '0.6 MB user memory, dual-IP EtherNet/IP, up to 8 local 5069 I/O modules.',
          defaultFirmware: 'v35',
          firmwareVersions: [
            {
              version: 'v35',
              releaseNotes: 'Studio 5000 Logix Designer v35.',
              supportedFeatures: ['Tag-based RLL', 'BOOL/INT/DINT/REAL', 'Arrays & UDTs', '1 ms TIMER/COUNTER'],
              limitations: ['L5X XML export and AOI execution are in development'],
            },
          ],
          status: 'IN_DEVELOPMENT',
          limitations: ['Native .ACD and .L5X Studio 5000 export are not yet implemented.'],
        },
      ],
    },
    {
      id: 'controllogix',
      name: 'ControlLogix 5580',
      description: 'High-performance chassis-based Logix 5000 controllers (1756 platform).',
      engineeringSoftware: 'Studio 5000 Logix Designer',
      programmingStyle: 'TAG_BASED',
      status: 'IN_DEVELOPMENT',
      models: [
        {
          id: '1756-L81E',
          familyId: 'controllogix',
          name: 'ControlLogix 1756-L81E',
          description: '3 MB user memory, 1 Gbps embedded EtherNet/IP port.',
          defaultFirmware: 'v35',
          firmwareVersions: [
            {
              version: 'v35',
              releaseNotes: 'Studio 5000 Logix Designer v35.',
              supportedFeatures: ['Tag-based RLL', 'UDTs', '1 ms TIMER/COUNTER'],
              limitations: ['CIP Motion, Safety GuardLogix, and L5X import/export are unsupported.'],
            },
          ],
          status: 'IN_DEVELOPMENT',
          limitations: ['GuardLogix safety tasks and native .ACD files are unsupported.'],
        },
      ],
    },
  ],
  capabilities: {
    addressParsing: 'FULL',
    validation: 'PARTIAL',
    instructionMapping: 'PARTIAL',
    compilationPreview: 'PARTIAL',
    rendererConvention: 'PARTIAL',
    simulation: 'PARTIAL',
    importSupport: 'PARTIAL',
    exportSupport: 'PARTIAL',
    aiPromptConstraints: 'FULL',
    conversionSupport: 'PARTIAL',
  },
  deviceCatalogue: ROCKWELL_DEVICE_CATALOGUE,
  instructionCatalogue: ROCKWELL_INSTRUCTIONS,
  rendererConfig: {
    modeId: 'rockwell',
    implemented: true,
    displayName: 'Studio 5000 (Logix RLL)',
    railAccentColor: '#B91C1C',
    coilNotation: 'ROCKWELL_OTE',
    addressPlacement: 'TAG_HEADER',
    timerBoxLabel: 'TON / TOF / RTO',
    counterBoxLabel: 'CTU / CTD / RES',
    notes: 'Displays tag-first Logix 5000 conventions (XIC/XIO/OTE/OTL/OTU).',
  },
  simulatorSemantics: {
    capabilityLevel: 'PARTIAL',
    defaultTimerBaseMs: 1,
    supportsNativeTON: true,
    supportsNativeTOF: true,
    supportsNativeRTO: true,
    supportsEdgeSensitiveCTU: true,
    addressingModel: 'ROCKWELL_TAG',
    notes: 'Tag-based BOOL/DINT simulation with 1 ms TIMER presets; AOIs and UDT runtime instantiation are not yet simulated.',
    unsupportedNotes: ['Add-On Instructions (AOIs), Periodic/Event task preemption, and asynchronous I/O RPI timing are not simulated.'],
  },
  unsupportedFeatureWarnings: [
    'Native binary Studio 5000 .ACD files cannot be emitted directly; export the documented Studio 5000 .L5X XML subset instead.',
    'Exported .L5X XML has NOT been compiled inside official Studio 5000 Logix Designer — verify controller tags and module mappings on import.',
    'Mitsubishi fixed device notation (X0, Y0, M0, D0, K50) is rejected — use Logix 5000 tags.',
  ],
  documentationLinks: [
    {
      title: 'Logix 5000 Controllers General Instructions Reference Manual',
      documentCode: '1756-RM003',
      scope: 'XIC, XIO, OTE, OTL, OTU, TON, TOF, RTO, CTU, RES, Math, Compare',
    },
    {
      title: 'Logix 5000 Controllers I/O and Tag Data Programming Manual',
      documentCode: '1756-PM004',
      scope: 'Tag naming rules, arrays, structures, and module-defined tags',
    },
  ],
  aiAddressingPrompt:
    'Rockwell Automation CompactLogix/ControlLogix (Studio 5000): Strictly TAG-BASED (NEVER use Mitsubishi X0/Y0/D0/K50!). Use Local:1:I.Data.0 for inputs, Local:2:O.Data.0 for outputs, descriptive BOOL/DINT/REAL tags (e.g., Motor_Run, Tank_Full), TIMER tags with 1 ms DINT presets (e.g., 5000 for 5s), and COUNTER tags.',

  parseAddress: parseRockwellTagAddress,

  validateProject(project: PLCProject, options?: { cpuModel?: string }): ManufacturerValidationResult {
    const cpuModel = options?.cpuModel || project.plcModel || '5069-L306ER';
    const issues: ManufacturerValidationIssue[] = [];
    const supportedOpcodes = new Set(ROCKWELL_INSTRUCTIONS.map((i) => i.universalOpcode.toUpperCase()));
    for (const program of project.programs) {
      for (const network of program.networks) {
        for (const rung of network.rungs) {
          for (const el of rung.elements) {
            const p = parseRockwellTagAddress(el.device.address);
            if (!p.valid) {
              issues.push({
                errorCode: p.errorCode || 'AB-TAG-INVALID',
                severity: 'error',
                definiteFailure: true,
                message: `Rung ${rung.rungNumber}: ${p.errorMessage}`,
                rungId: rung.id,
                rungNumber: rung.rungNumber,
                elementId: el.id,
                deviceAddress: el.device.address,
                suggestion: p.suggestion,
              });
            } else if (el.kind === 'coil' && p.isReadOnly) {
              issues.push({
                errorCode: 'AB-WRITE-INPUT-TAG',
                severity: 'error',
                definiteFailure: true,
                message: `Rung ${rung.rungNumber}: Cannot drive input tag "${p.normalized}" with an output coil.`,
                rungId: rung.id,
                rungNumber: rung.rungNumber,
                elementId: el.id,
                deviceAddress: p.normalized,
                suggestion: 'Use an output module tag (Local:2:O.Data.0) or controller BOOL tag.',
              });
            }
            if (el.kind === 'instruction') {
              const opUpper = el.opcode.toUpperCase();
              if (!supportedOpcodes.has(opUpper)) {
                issues.push({
                  errorCode: 'AB-INST-UNSUPPORTED',
                  severity: 'warning',
                  definiteFailure: false,
                  message: `Rung ${rung.rungNumber}: Instruction "${el.opcode}" requires manual review in Studio 5000.`,
                  rungId: rung.id,
                  rungNumber: rung.rungNumber,
                  elementId: el.id,
                  deviceAddress: el.device.address,
                });
              }
              for (const op of el.operands) {
                const opParsed = parseRockwellTagAddress(op.reference.address);
                if (!opParsed.valid) {
                  issues.push({
                    errorCode: opParsed.errorCode || 'AB-OP-INVALID',
                    severity: 'error',
                    definiteFailure: true,
                    message: `Rung ${rung.rungNumber}: ${el.opcode} operand "${op.name}" (${op.reference.address}): ${opParsed.errorMessage}`,
                    rungId: rung.id,
                    rungNumber: rung.rungNumber,
                    elementId: el.id,
                    deviceAddress: op.reference.address,
                    suggestion: opParsed.suggestion,
                  });
                }
              }
            }
          }
        }
      }
    }
    const errorCount = issues.filter((i) => i.severity === 'error').length;
    return {
      valid: errorCount === 0,
      manufacturer: 'rockwell',
      cpuModel,
      checkedAt: new Date().toISOString(),
      errorCount,
      warningCount: issues.filter((i) => i.severity === 'warning').length,
      infoCount: issues.filter((i) => i.severity === 'info').length,
      issues,
    };
  },

  compilePreview(project: PLCProject, options?: { cpuModel?: string }) {
    const cpuModel = options?.cpuModel || project.plcModel || '5069-L306ER';
    const lines: string[] = [
      `// Rockwell Studio 5000 Neutral Text Preview — Target: ${cpuModel}`,
      `// Controller: ${project.name}`,
    ];
    for (const p of project.programs) {
      for (const n of p.networks) {
        for (const r of n.rungs) {
          lines.push(`// Rung ${r.rungNumber}: ${r.label || 'Untitled'}`);
          const tokens = r.elements.map((el) => {
            if (el.kind === 'contact') {
              return el.contactType === 'NC' ? `XIO(${el.device.address})` : `XIC(${el.device.address})`;
            }
            if (el.kind === 'coil') {
              const insn =
                el.coilType === 'SET' ? 'OTL' : el.coilType === 'RESET' ? 'OTU' : 'OTE';
              return `${insn}(${el.device.address})`;
            }
            return `${el.opcode}(${el.device.address}${
              el.operands.length ? ',' + el.operands.map((o) => o.reference.address).join(',') : ''
            })`;
          });
          lines.push(`  ${tokens.join(' ')};`);
        }
      }
    }
    return {
      format: 'Studio 5000 Neutral Text (RLL) Preview',
      text: lines.join('\n'),
      warnings: [
        'Neutral text preview only — Studio 5000 .ACD binary export is unsupported; review tags in Logix Designer.',
      ],
    };
  },
};
