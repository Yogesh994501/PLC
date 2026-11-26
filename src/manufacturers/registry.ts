import { DeviceCategory, InstructionOp, ManufacturerAdapter, ManufacturerId } from '../core/types';
import { parseFX5UDeviceAddress } from '../../manufacturers/mitsubishi/fx5u/devices/parser';

function parsePresetWithOptionalK(raw: string): number | null {
  const cleaned = raw.trim().toUpperCase();
  if (/^K-?\d+$/.test(cleaned)) {
    return parseInt(cleaned.slice(1), 10);
  }
  if (/^-?\d+$/.test(cleaned)) {
    return parseInt(cleaned, 10);
  }
  if (/^T#(\d+)(MS|S)$/i.test(cleaned)) {
    const match = cleaned.match(/^T#(\d+)(MS|S)$/i);
    if (!match) return null;
    const val = parseInt(match[1], 10);
    return match[2].toUpperCase() === 'S' ? val * 1000 : val;
  }
  return null;
}

/**
 * Mitsubishi Electric MELSEC iQ-F FX5U Adapter (GX Works3)
 * - X inputs: Octal X0..X377 (no digits 8 or 9 allowed!)
 * - Y outputs: Octal Y0..Y377 (no digits 8 or 9 allowed!)
 * - M internal relays: Decimal M0..M7679
 * - T timers: Decimal T0..T511 (standard 100ms timebase, K50 = 5.0s)
 * - C counters: Decimal C0..C255
 * - D data registers: Decimal D0..D7999
 */
const mitsubishiFX5U: ManufacturerAdapter = {
  id: 'mitsubishi',
  name: 'Mitsubishi Electric',
  plcModel: 'MELSEC iQ-F FX5U-32MR/ES',
  series: 'iQ-F Series',
  engineeringSoftware: 'GX Works3',
  firmwareRange: 'Ver. 1.210+',
  status: 'implemented',
  officialCompileVerified: false,
  officialCompileNote:
    'Deterministic FX5U addressing & instruction validation active. Native .gx3 binary compilation is not fabricated; export PLCopen XML, Mitsubishi IL mnemonics, or SVG for GX Works3 engineering review.',
  supportedExportFormats: ['PLC GENIUS (.plcgenius.json)', 'PLCopen XML 2.01', 'Mitsubishi IL Mnemonics', 'IEC Structured Text', 'Vector SVG'],
  supportedImportFormats: ['PLC GENIUS (.plcgenius.json)', 'PLCopen XML 2.01'],
  supportedInstructions: ['TON', 'TOF', 'CTU', 'CTD', 'CMP_EQ', 'CMP_GT', 'CMP_LT', 'MOV', 'ADD', 'SUB', 'MUL', 'DIV'],
  timerTimebaseMs: 100,
  presetPrefix: 'K',
  showRightRail: true,
  deviceRanges: [
    { prefix: 'X', category: 'INPUT', radix: 'octal', min: 0, max: 0o1777, description: 'External Input Relay (Octal)', example: 'X0, X7, X10' },
    { prefix: 'Y', category: 'OUTPUT', radix: 'octal', min: 0, max: 0o1777, description: 'External Output Relay (Octal)', example: 'Y0, Y7, Y10' },
    { prefix: 'M', category: 'INTERNAL', radix: 'decimal', min: 0, max: 7679, description: 'Internal Auxiliary Relay', example: 'M0, M100' },
    { prefix: 'L', category: 'INTERNAL', radix: 'decimal', min: 0, max: 7679, description: 'Latch Relay', example: 'L0, L10' },
    { prefix: 'SM', category: 'INTERNAL', radix: 'decimal', min: 0, max: 9999, description: 'Special Relay (SM400 Always ON, SM402 Initial Pulse)', example: 'SM400, SM402' },
    { prefix: 'T', category: 'TIMER', radix: 'decimal', min: 0, max: 511, description: '100ms Timer Coil / Contact', example: 'T0, T10' },
    { prefix: 'C', category: 'COUNTER', radix: 'decimal', min: 0, max: 255, description: '16-bit Counter', example: 'C0, C20' },
    { prefix: 'D', category: 'DATA', radix: 'decimal', min: 0, max: 7999, description: 'Data Register (16-bit)', example: 'D0, D100' },
  ],
  validateAddress(address: string) {
    const parsed = parseFX5UDeviceAddress(address);
    if (!parsed.valid || !parsed.code) {
      return {
        valid: false,
        reason: parsed.errorMessage
          ? parsed.errorMessage.replace('FX5U OCTAL', 'FX5U octal')
          : `"${address}" is not a valid Mitsubishi FX5U device address.`,
      };
    }
    const catMap: Record<string, DeviceCategory> = {
      X: 'INPUT',
      Y: 'OUTPUT',
      M: 'INTERNAL',
      L: 'INTERNAL',
      F: 'INTERNAL',
      SM: 'INTERNAL',
      B: 'INTERNAL',
      SB: 'INTERNAL',
      T: 'TIMER',
      C: 'COUNTER',
      D: 'DATA',
      W: 'DATA',
      SW: 'DATA',
      R: 'DATA',
      Z: 'DATA',
      K: 'DATA',
      H: 'DATA',
    };
    return {
      valid: true,
      category: catMap[parsed.code] ?? 'INTERNAL',
    };
  },
  formatPreset(raw: string) {
    const clean = raw.trim().toUpperCase();
    if (/^K-?\d+$/.test(clean) || /^D\d+$/.test(clean)) return clean;
    if (/^-?\d+$/.test(clean)) return `K${clean}`;
    return clean;
  },
  parsePresetNumeric: parsePresetWithOptionalK,
};

/**
 * Siemens SIMATIC S7-1200 Adapter (TIA Portal)
 */
const siemensS71200: ManufacturerAdapter = {
  id: 'siemens',
  name: 'Siemens',
  plcModel: 'SIMATIC S7-1200 CPU 1214C DC/DC/DC',
  series: 'S7-1200 Series',
  engineeringSoftware: 'TIA Portal V18 / V19',
  firmwareRange: 'V4.5+',
  status: 'partial',
  officialCompileVerified: false,
  officialCompileNote:
    'IEC 61131-3 addressing (%I, %Q, %M, %MW, T, C) and PLCopen XML export supported. Direct TIA Portal Openness compilation requires local desktop TIA Portal installation.',
  supportedExportFormats: ['PLC GENIUS (.plcgenius.json)', 'PLCopen XML 2.01', 'IEC Structured Text', 'Vector SVG'],
  supportedImportFormats: ['PLC GENIUS (.plcgenius.json)', 'PLCopen XML 2.01'],
  supportedInstructions: ['TON', 'TOF', 'CTU', 'CTD', 'CMP_EQ', 'CMP_GT', 'CMP_LT', 'MOV', 'ADD', 'SUB'],
  timerTimebaseMs: 1,
  presetPrefix: 'T#',
  showRightRail: false,
  deviceRanges: [
    { prefix: '%I', category: 'INPUT', radix: 'iec-bit', min: 0, max: 127, description: 'Process Image Input Bit', example: '%I0.0, %I0.7' },
    { prefix: '%Q', category: 'OUTPUT', radix: 'iec-bit', min: 0, max: 127, description: 'Process Image Output Bit', example: '%Q0.0, %Q0.5' },
    { prefix: '%M', category: 'INTERNAL', radix: 'iec-bit', min: 0, max: 4095, description: 'Bit Memory Marker', example: '%M0.0, %M10.1' },
    { prefix: 'T', category: 'TIMER', radix: 'decimal', min: 0, max: 255, description: 'IEC Timer DB Instance', example: 'T0, T1' },
    { prefix: 'C', category: 'COUNTER', radix: 'decimal', min: 0, max: 255, description: 'IEC Counter DB Instance', example: 'C0, C1' },
    { prefix: '%MW', category: 'DATA', radix: 'decimal', min: 0, max: 4094, description: 'Memory Word (16-bit)', example: '%MW10, %MW20' },
  ],
  validateAddress(address: string) {
    const clean = address.trim().toUpperCase();
    if (!clean) return { valid: false, reason: 'Device address is empty.' };
    const bitMatch = clean.match(/^%?([IQM])(\d+)\.([0-7])$/);
    if (bitMatch) {
      const [, p, byteStr] = bitMatch;
      const byteNum = parseInt(byteStr, 10);
      if (p === 'I' && byteNum <= 127) return { valid: true, category: 'INPUT' };
      if (p === 'Q' && byteNum <= 127) return { valid: true, category: 'OUTPUT' };
      if (p === 'M' && byteNum <= 4095) return { valid: true, category: 'INTERNAL' };
      return { valid: false, reason: `S7-1200 byte index out of range for ${clean}.` };
    }
    const wordMatch = clean.match(/^%?MW(\d+)$/);
    if (wordMatch) {
      const n = parseInt(wordMatch[1], 10);
      if (n <= 4094) return { valid: true, category: 'DATA' };
      return { valid: false, reason: `S7-1200 memory word ${clean} exceeds %MW4094.` };
    }
    const tcMatch = clean.match(/^([TC])(\d+)$/);
    if (tcMatch) {
      const [, p, nStr] = tcMatch;
      const n = parseInt(nStr, 10);
      if (n <= 255) return { valid: true, category: p === 'T' ? 'TIMER' : 'COUNTER' };
    }
    return {
      valid: false,
      reason: `"${address}" is not valid Siemens S7-1200 syntax. Use %I0.0, %Q0.0, %M0.0, %MW0, T0, or C0.`,
    };
  },
  formatPreset(raw: string) {
    const clean = raw.trim().toUpperCase();
    if (/^T#\d+(MS|S)$/.test(clean)) return clean;
    if (/^\d+$/.test(clean)) return `T#${clean}ms`;
    return clean;
  },
  parsePresetNumeric: parsePresetWithOptionalK,
};

/**
 * Rockwell Automation Allen-Bradley CompactLogix 5380 (Studio 5000)
 */
const rockwellCompactLogix: ManufacturerAdapter = {
  id: 'rockwell',
  name: 'Rockwell Automation',
  plcModel: 'CompactLogix 5380 (5069-L306ER)',
  series: 'Logix 5000',
  engineeringSoftware: 'Studio 5000 Logix Designer',
  firmwareRange: 'V33+',
  status: 'partial',
  officialCompileVerified: false,
  officialCompileNote:
    'Tag-based addressing validation active. Native L5X routine export and Studio 5000 compilation verification are planned in Phase 8–9.',
  supportedExportFormats: ['PLC GENIUS (.plcgenius.json)', 'PLCopen XML 2.01', 'IEC Structured Text', 'Vector SVG'],
  supportedImportFormats: ['PLC GENIUS (.plcgenius.json)'],
  supportedInstructions: ['TON', 'TOF', 'CTU', 'CTD', 'CMP_EQ', 'CMP_GT', 'CMP_LT', 'MOV', 'ADD', 'SUB'],
  timerTimebaseMs: 1,
  presetPrefix: '',
  showRightRail: true,
  deviceRanges: [
    { prefix: 'Local:1:I.Data.', category: 'INPUT', radix: 'tag', min: 0, max: 31, description: 'Embedded Digital Input Tag', example: 'Local:1:I.Data.0' },
    { prefix: 'Local:2:O.Data.', category: 'OUTPUT', radix: 'tag', min: 0, max: 31, description: 'Embedded Digital Output Tag', example: 'Local:2:O.Data.0' },
    { prefix: 'Tag', category: 'INTERNAL', radix: 'tag', min: 0, max: 9999, description: 'Controller / Program Tag Identifier', example: 'Sys_Run, Tmr_Spray' },
  ],
  validateAddress(address: string) {
    const clean = address.trim();
    if (!clean) return { valid: false, reason: 'Tag name is empty.' };
    if (/^[A-Za-z_][A-Za-z0-9_.:[\]]{0,39}$/.test(clean)) {
      if (clean.includes(':I.') || clean.startsWith('I_')) return { valid: true, category: 'INPUT' };
      if (clean.includes(':O.') || clean.startsWith('O_')) return { valid: true, category: 'OUTPUT' };
      if (/^T(mr|_|\d)/i.test(clean)) return { valid: true, category: 'TIMER' };
      if (/^C(nt|_|\d)/i.test(clean)) return { valid: true, category: 'COUNTER' };
      return { valid: true, category: 'INTERNAL' };
    }
    return {
      valid: false,
      reason: `"${address}" is not a valid Studio 5000 tag identifier (must begin with a letter or underscore, max 40 chars).`,
    };
  },
  formatPreset(raw: string) {
    return raw.trim();
  },
  parsePresetNumeric: parsePresetWithOptionalK,
};

/**
 * Omron NX1P2 (Sysmac Studio)
 */
const omronNX1P2: ManufacturerAdapter = {
  id: 'omron',
  name: 'Omron',
  plcModel: 'SYSMAC NX1P2-9024DT',
  series: 'NX Series',
  engineeringSoftware: 'Sysmac Studio',
  firmwareRange: 'Ver. 1.40+',
  status: 'planned',
  officialCompileVerified: false,
  officialCompileNote:
    'Basic IEC variable syntax checking enabled. Native Sysmac Studio .smc2 integration is planned; use PLCopen XML or SVG export.',
  supportedExportFormats: ['PLC GENIUS (.plcgenius.json)', 'PLCopen XML 2.01', 'Vector SVG'],
  supportedImportFormats: ['PLC GENIUS (.plcgenius.json)'],
  supportedInstructions: ['TON', 'TOF', 'CTU', 'CTD', 'CMP_EQ', 'CMP_GT', 'CMP_LT', 'MOV'],
  timerTimebaseMs: 1,
  presetPrefix: 'T#',
  showRightRail: true,
  deviceRanges: [
    { prefix: 'I_', category: 'INPUT', radix: 'tag', min: 0, max: 999, description: 'Mapped Digital Input Variable', example: 'I_StartPB' },
    { prefix: 'Q_', category: 'OUTPUT', radix: 'tag', min: 0, max: 999, description: 'Mapped Digital Output Variable', example: 'Q_Conveyor' },
    { prefix: 'W', category: 'INTERNAL', radix: 'decimal', min: 0, max: 511, description: 'Work Bit Area', example: 'W0.00' },
  ],
  validateAddress(address: string) {
    const clean = address.trim();
    if (!clean) return { valid: false, reason: 'Variable address is empty.' };
    if (/^[A-Za-z_][A-Za-z0-9_.]{0,39}$/.test(clean)) {
      if (clean.startsWith('I_') || /^0\.\d+$/.test(clean)) return { valid: true, category: 'INPUT' };
      if (clean.startsWith('Q_') || /^100\.\d+$/.test(clean)) return { valid: true, category: 'OUTPUT' };
      return { valid: true, category: 'INTERNAL' };
    }
    return { valid: false, reason: `"${address}" is not a valid Omron Sysmac variable identifier.` };
  },
  formatPreset(raw: string) {
    return raw.trim();
  },
  parsePresetNumeric: parsePresetWithOptionalK,
};

/**
 * Schneider Electric Modicon M241 (EcoStruxure Machine Expert)
 */
const schneiderM241: ManufacturerAdapter = {
  id: 'schneider',
  name: 'Schneider Electric',
  plcModel: 'Modicon M241CE24R',
  series: 'Modicon M241',
  engineeringSoftware: 'EcoStruxure Machine Expert',
  firmwareRange: 'V5.1+',
  status: 'planned',
  officialCompileVerified: false,
  officialCompileNote:
    'IEC 61131-3 %IX / %QX / %MX addressing checks enabled. Native EcoStruxure project verification is planned; PLCopen XML export is available.',
  supportedExportFormats: ['PLC GENIUS (.plcgenius.json)', 'PLCopen XML 2.01', 'Vector SVG'],
  supportedImportFormats: ['PLC GENIUS (.plcgenius.json)'],
  supportedInstructions: ['TON', 'TOF', 'CTU', 'CTD', 'CMP_EQ', 'CMP_GT', 'CMP_LT', 'MOV'],
  timerTimebaseMs: 1,
  presetPrefix: 'T#',
  showRightRail: false,
  deviceRanges: [
    { prefix: '%IX', category: 'INPUT', radix: 'iec-bit', min: 0, max: 63, description: 'Digital Input Channel', example: '%IX0.0' },
    { prefix: '%QX', category: 'OUTPUT', radix: 'iec-bit', min: 0, max: 63, description: 'Digital Output Channel', example: '%QX0.0' },
    { prefix: '%MX', category: 'INTERNAL', radix: 'iec-bit', min: 0, max: 511, description: 'Memory Bit', example: '%MX0.0' },
  ],
  validateAddress(address: string) {
    const clean = address.trim().toUpperCase();
    if (/^%[IQM]X\d+\.[0-7]$/.test(clean)) {
      const cat: DeviceCategory = clean.startsWith('%IX')
        ? 'INPUT'
        : clean.startsWith('%QX')
          ? 'OUTPUT'
          : 'INTERNAL';
      return { valid: true, category: cat };
    }
    if (/^%MW\d+$/.test(clean)) return { valid: true, category: 'DATA' };
    if (/^[TC]\d+$/.test(clean)) return { valid: true, category: clean.startsWith('T') ? 'TIMER' : 'COUNTER' };
    return { valid: false, reason: `"${address}" does not match Schneider IEC syntax (%IX0.0, %QX0.0, %MX0.0, %MW0).` };
  },
  formatPreset(raw: string) {
    return raw.trim();
  },
  parsePresetNumeric: parsePresetWithOptionalK,
};

export const MANUFACTURER_ADAPTERS: Record<ManufacturerId, ManufacturerAdapter> = {
  mitsubishi: mitsubishiFX5U,
  siemens: siemensS71200,
  rockwell: rockwellCompactLogix,
  omron: omronNX1P2,
  schneider: schneiderM241,
};

export const MANUFACTURER_LIST: ManufacturerAdapter[] = [
  mitsubishiFX5U,
  siemensS71200,
  rockwellCompactLogix,
  omronNX1P2,
  schneiderM241,
];

export function getManufacturerAdapter(id: ManufacturerId): ManufacturerAdapter {
  return MANUFACTURER_ADAPTERS[id] ?? mitsubishiFX5U;
}

export interface InstructionCatalogItem {
  op: InstructionOp;
  label: string;
  category: 'Timers' | 'Counters' | 'Comparison' | 'Data & Math';
  description: string;
  isOutputBlock: boolean;
  defaultTarget: Record<ManufacturerId, string>;
  defaultPresetOrSrcA: Record<ManufacturerId, string>;
  defaultSrcB?: string;
}

export const INSTRUCTION_CATALOG: InstructionCatalogItem[] = [
  {
    op: 'TON',
    label: 'TON (On-Delay Timer)',
    category: 'Timers',
    description: 'Energizes timer contact after input remains ON for preset duration.',
    isOutputBlock: true,
    defaultTarget: { mitsubishi: 'T0', siemens: 'T0', rockwell: 'Tmr_Delay', omron: 'T0', schneider: 'T0' },
    defaultPresetOrSrcA: { mitsubishi: 'K50', siemens: 'T#5000ms', rockwell: '5000', omron: 'T#5000ms', schneider: 'T#5000ms' },
  },
  {
    op: 'TOF',
    label: 'TOF (Off-Delay Timer)',
    category: 'Timers',
    description: 'Keeps timer contact energized for preset duration after input turns OFF.',
    isOutputBlock: true,
    defaultTarget: { mitsubishi: 'T1', siemens: 'T1', rockwell: 'Tmr_OffDelay', omron: 'T1', schneider: 'T1' },
    defaultPresetOrSrcA: { mitsubishi: 'K30', siemens: 'T#3000ms', rockwell: '3000', omron: 'T#3000ms', schneider: 'T#3000ms' },
  },
  {
    op: 'CTU',
    label: 'CTU (Count Up)',
    category: 'Counters',
    description: 'Increments counter on each rising edge of rung power up to preset.',
    isOutputBlock: true,
    defaultTarget: { mitsubishi: 'C0', siemens: 'C0', rockwell: 'Cnt_Parts', omron: 'C0', schneider: 'C0' },
    defaultPresetOrSrcA: { mitsubishi: 'K10', siemens: '10', rockwell: '10', omron: '10', schneider: '10' },
  },
  {
    op: 'CTD',
    label: 'CTD (Count Down)',
    category: 'Counters',
    description: 'Decrements counter on each rising edge of rung power.',
    isOutputBlock: true,
    defaultTarget: { mitsubishi: 'C1', siemens: 'C1', rockwell: 'Cnt_Batch', omron: 'C1', schneider: 'C1' },
    defaultPresetOrSrcA: { mitsubishi: 'K10', siemens: '10', rockwell: '10', omron: '10', schneider: '10' },
  },
  {
    op: 'CMP_EQ',
    label: '= (Compare Equal)',
    category: 'Comparison',
    description: 'Conducts power when Source A equals Source B.',
    isOutputBlock: false,
    defaultTarget: { mitsubishi: 'D0', siemens: '%MW0', rockwell: 'Part_Count', omron: 'D0', schneider: '%MW0' },
    defaultPresetOrSrcA: { mitsubishi: 'D0', siemens: '%MW0', rockwell: 'Part_Count', omron: 'D0', schneider: '%MW0' },
    defaultSrcB: 'K10',
  },
  {
    op: 'CMP_GT',
    label: '> (Compare Greater)',
    category: 'Comparison',
    description: 'Conducts power when Source A is greater than Source B.',
    isOutputBlock: false,
    defaultTarget: { mitsubishi: 'D0', siemens: '%MW0', rockwell: 'Temp_PV', omron: 'D0', schneider: '%MW0' },
    defaultPresetOrSrcA: { mitsubishi: 'D0', siemens: '%MW0', rockwell: 'Temp_PV', omron: 'D0', schneider: '%MW0' },
    defaultSrcB: 'K50',
  },
  {
    op: 'CMP_LT',
    label: '< (Compare Less)',
    category: 'Comparison',
    description: 'Conducts power when Source A is less than Source B.',
    isOutputBlock: false,
    defaultTarget: { mitsubishi: 'D0', siemens: '%MW0', rockwell: 'Level_PV', omron: 'D0', schneider: '%MW0' },
    defaultPresetOrSrcA: { mitsubishi: 'D0', siemens: '%MW0', rockwell: 'Level_PV', omron: 'D0', schneider: '%MW0' },
    defaultSrcB: 'K20',
  },
  {
    op: 'MOV',
    label: 'MOV (Move Data)',
    category: 'Data & Math',
    description: 'Copies Source value into Destination register when rung is energized.',
    isOutputBlock: true,
    defaultTarget: { mitsubishi: 'D10', siemens: '%MW10', rockwell: 'Recipe_SP', omron: 'D10', schneider: '%MW10' },
    defaultPresetOrSrcA: { mitsubishi: 'K100', siemens: '100', rockwell: '100', omron: '100', schneider: '100' },
  },
  {
    op: 'ADD',
    label: 'ADD (Integer Add)',
    category: 'Data & Math',
    description: 'Adds Source A and Source B into Target register when energized.',
    isOutputBlock: true,
    defaultTarget: { mitsubishi: 'D20', siemens: '%MW20', rockwell: 'Total_Sum', omron: 'D20', schneider: '%MW20' },
    defaultPresetOrSrcA: { mitsubishi: 'D0', siemens: '%MW0', rockwell: 'Val_A', omron: 'D0', schneider: '%MW0' },
    defaultSrcB: 'K1',
  },
  {
    op: 'SUB',
    label: 'SUB (Integer Subtract)',
    category: 'Data & Math',
    description: 'Subtracts Source B from Source A into Target register when energized.',
    isOutputBlock: true,
    defaultTarget: { mitsubishi: 'D22', siemens: '%MW22', rockwell: 'Remaining', omron: 'D22', schneider: '%MW22' },
    defaultPresetOrSrcA: { mitsubishi: 'D10', siemens: '%MW10', rockwell: 'Batch_SP', omron: 'D10', schneider: '%MW10' },
    defaultSrcB: 'K1',
  },
  {
    op: 'MUL',
    label: 'MUL (Integer Multiply)',
    category: 'Data & Math',
    description: 'Multiplies Source A by Source B into Target register when energized.',
    isOutputBlock: true,
    defaultTarget: { mitsubishi: 'D24', siemens: '%MW24', rockwell: 'Product_Res', omron: 'D24', schneider: '%MW24' },
    defaultPresetOrSrcA: { mitsubishi: 'D0', siemens: '%MW0', rockwell: 'Factor_A', omron: 'D0', schneider: '%MW0' },
    defaultSrcB: 'K2',
  },
  {
    op: 'DIV',
    label: 'DIV (Integer Divide)',
    category: 'Data & Math',
    description: 'Divides Source A by non-zero Source B into Target register when energized.',
    isOutputBlock: true,
    defaultTarget: { mitsubishi: 'D26', siemens: '%MW26', rockwell: 'Quotient_Res', omron: 'D26', schneider: '%MW26' },
    defaultPresetOrSrcA: { mitsubishi: 'D0', siemens: '%MW0', rockwell: 'Dividend', omron: 'D0', schneider: '%MW0' },
    defaultSrcB: 'K2',
  },
];
