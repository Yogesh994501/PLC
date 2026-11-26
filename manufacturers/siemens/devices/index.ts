import type {
  ManufacturerDeviceRule,
  ParsedManufacturerAddress,
} from '../../core/types.ts';

/**
 * Documented Siemens SIMATIC S7-1200 / S7-1500 Device & Addressing Catalogue.
 *
 * Reference documentation:
 * - SIMATIC S7-1200 Programmable Controller System Manual (A5E02486680)
 * - SIMATIC S7-1500 / ET 200MP Automation System Manual (A5E03461182)
 * - STEP 7 (TIA Portal) LAD Programming Reference
 */
export const SIEMENS_DEVICE_CATALOGUE: ManufacturerDeviceRule[] = [
  {
    code: 'I',
    name: 'Process Image Input (%I)',
    universalFamily: 'INPUT',
    syntaxExample: '%I0.0, %I0.7, %I1.0, %IW64',
    addressPattern: '^%?I(\\d+\\.[0-7]|[BWD]\\d+)$',
    radix: 'byte-bit',
    defaultDataType: 'BOOL',
    accessMode: 'READ_ONLY',
    notes: 'Byte.bit addressing with bit offsets strictly 0–7 (e.g., %I0.8 is invalid). Physical inputs are read-only in standard LAD coils.',
    documentationRef: 'SIMATIC S7-1200 System Manual — Addressing Process Image Inputs',
  },
  {
    code: 'Q',
    name: 'Process Image Output (%Q)',
    universalFamily: 'OUTPUT',
    syntaxExample: '%Q0.0, %Q0.7, %Q1.0, %QW80',
    addressPattern: '^%?Q(\\d+\\.[0-7]|[BWD]\\d+)$',
    radix: 'byte-bit',
    defaultDataType: 'BOOL',
    accessMode: 'READ_WRITE',
    notes: 'Byte.bit addressing with bit offsets strictly 0–7. Supports bit (%Q0.0), byte (%QB0), word (%QW0), and double-word (%QD0) access.',
    documentationRef: 'SIMATIC S7-1200 System Manual — Addressing Process Image Outputs',
  },
  {
    code: 'M',
    name: 'Bit Memory (%M / %MW / %MD)',
    universalFamily: 'INTERNAL_RELAY',
    syntaxExample: '%M0.0, %M10.7, %MW0, %MD4',
    addressPattern: '^%?M(\\d+\\.[0-7]|[BWD]\\d+)$',
    radix: 'byte-bit',
    defaultDataType: 'BOOL',
    accessMode: 'READ_WRITE',
    notes: 'S7-1200 supports up to 4096 bytes (%M0.0–%M4095.7); S7-1500 supports up to 16384 bytes (%M0.0–%M16383.7). Beware overlapping %MW0 with %M0.0–%M1.7.',
    documentationRef: 'STEP 7 TIA Portal — Bit Memory Area (M)',
  },
  {
    code: 'DB',
    name: 'Data Block (DB<n>.DBX / DBW / DBD)',
    universalFamily: 'DATA_REGISTER',
    syntaxExample: 'DB1.DBX0.0, DB1.DBW2, DB1.DBD4, "MotorDB".Speed',
    addressPattern: '^DB\\d+\\.(DBX\\d+\\.[0-7]|DB[BWD]\\d+)$',
    radix: 'byte-bit',
    defaultDataType: 'INT',
    accessMode: 'READ_WRITE',
    notes: 'Standard (non-optimized) DB offsets or symbolic optimized DB tags. Optimized block access is default in TIA Portal for S7-1200/S7-1500.',
    documentationRef: 'SIMATIC S7-1200/S7-1500 — Data Blocks (DB)',
  },
  {
    code: 'IEC_TIMER',
    name: 'IEC Timer Instance DB (TON / TOF / TP / TONR)',
    universalFamily: 'TIMER',
    syntaxExample: 'TON_DB0, T0, "Tmr_Delay"',
    addressPattern: '^(TON_DB|TOF_DB|TP_DB|TONR_DB|IEC_TIMER_|T)\\d+$',
    radix: 'symbolic-tag',
    defaultDataType: 'TIME',
    accessMode: 'READ_WRITE',
    notes: 'S7-1200/S7-1500 uses IEC_TIMER instance DB structures (IN, PT, Q, ET) with 1 ms TIME resolution (T#5000ms), unlike Mitsubishi 100 ms integer K presets.',
    documentationRef: 'TIA Portal — IEC Timer Instructions (TON, TOF, TP, TONR)',
  },
  {
    code: 'IEC_COUNTER',
    name: 'IEC Counter Instance DB (CTU / CTD / CTUD)',
    universalFamily: 'COUNTER',
    syntaxExample: 'CTU_DB0, C0, "Cnt_Vehicles"',
    addressPattern: '^(CTU_DB|CTD_DB|CTUD_DB|IEC_COUNTER_|C)\\d+$',
    radix: 'symbolic-tag',
    defaultDataType: 'INT',
    accessMode: 'READ_WRITE',
    notes: 'IEC_COUNTER instance DBs expose CU/CD, R/LD, PV, Q/QU/QD, and CV fields with selectable INT/DINT/UINT data types.',
    documentationRef: 'TIA Portal — IEC Counter Instructions (CTU, CTD, CTUD)',
  },
  {
    code: 'CONST',
    name: 'IEC Constants & Time Literals',
    universalFamily: 'CONSTANT',
    syntaxExample: 'T#5000ms, T#2s, 100, 16#FF, TRUE',
    addressPattern: '^(T#\\d+(ms|s|m)|16#[0-9A-F]+|-?\\d+|TRUE|FALSE)$',
    radix: 'decimal',
    defaultDataType: 'INT',
    accessMode: 'READ_ONLY',
    notes: 'Siemens IEC literals use T#...ms/s for TIME presets, plain integers for INT/DINT, and 16# prefix for hexadecimal (not Mitsubishi K/H constants).',
    documentationRef: 'TIA Portal — Constants and Data Types',
  },
  {
    code: 'TAG',
    name: 'Symbolic PLC Tag / Global DB Tag',
    universalFamily: 'INTERNAL_RELAY',
    syntaxExample: '"Start_PB", "Motor_Run", "TankDB".LevelLow',
    addressPattern: '^"[A-Za-z_][A-Za-z0-9_ ]*"(\\.[A-Za-z_][A-Za-z0-9_]*)?$',
    radix: 'symbolic-tag',
    defaultDataType: 'BOOL',
    accessMode: 'READ_WRITE',
    notes: 'TIA Portal encourages symbolic tag addressing mapped to PLC tag tables or optimized DBs.',
    documentationRef: 'TIA Portal — PLC Tags and Symbolic Addressing',
  },
];

export function parseSiemensAddress(raw: string, cpuModel?: string): ParsedManufacturerAddress {
  const trimmed = (raw ?? '').trim();
  const norm = trimmed.toUpperCase();
  if (!trimmed) {
    return {
      valid: false,
      raw,
      normalized: '',
      errorCode: 'S7-ADDR-EMPTY',
      errorMessage: 'Siemens device address cannot be empty.',
      suggestion: 'Use %I0.0, %Q0.0, %M0.0, %MW0, DB1.DBW0, or a quoted symbolic tag.',
    };
  }

  // Catch accidental Mitsubishi FX5U notation (X0, Y0, K50, H1F, SM400)
  if (/^(X|Y)[0-9]+$/.test(norm)) {
    return {
      valid: false,
      raw,
      normalized: norm,
      errorCode: 'S7-ADDR-MITSUBISHI-SYNTAX',
      errorMessage: `"${trimmed}" uses Mitsubishi X/Y notation, which is invalid on Siemens S7-1200/S7-1500.`,
      suggestion: `Use Siemens process image syntax instead (e.g., ${norm.startsWith('X') ? '%I0.0' : '%Q0.0'}).`,
    };
  }
  if (/^K-?\d+$/.test(norm) || /^H[0-9A-F]+$/.test(norm)) {
    return {
      valid: false,
      raw,
      normalized: norm,
      errorCode: 'S7-CONST-MITSUBISHI-SYNTAX',
      errorMessage: `"${trimmed}" uses Mitsubishi K/H constant syntax, which is not valid in Siemens TIA Portal.`,
      suggestion: norm.startsWith('K')
        ? `Use integer literal "${norm.slice(1)}" or IEC time literal "T#${Number(norm.slice(1)) * 100}ms".`
        : `Use Siemens hex literal "16#${norm.slice(1)}".`,
    };
  }
  if (/^SM\d+$/.test(norm)) {
    return {
      valid: false,
      raw,
      normalized: norm,
      errorCode: 'S7-ADDR-MITSUBISHI-SM',
      errorMessage: `"${trimmed}" is a Mitsubishi FX5U Special Relay (SM) and does not exist on Siemens S7-1200/S7-1500.`,
      suggestion: 'Enable System and Clock Memory bytes in TIA Portal CPU Properties (e.g., "FirstScan" or "Clock_1Hz").',
    };
  }

  // Constants: T#5000ms, T#5s, 16#FF, integer, TRUE/FALSE
  if (/^T#\d+(MS|S|M)$/i.test(trimmed)) {
    return {
      valid: true,
      raw,
      normalized: trimmed,
      deviceCode: 'CONST',
      universalFamily: 'CONSTANT',
      dataType: 'TIME',
      isReadOnly: true,
    };
  }
  if (/^16#[0-9A-F]+$/i.test(trimmed) || /^-?\d+$/.test(trimmed) || /^(TRUE|FALSE)$/i.test(trimmed)) {
    return {
      valid: true,
      raw,
      normalized: norm,
      deviceCode: 'CONST',
      universalFamily: 'CONSTANT',
      dataType: /^(TRUE|FALSE)$/i.test(trimmed) ? 'BOOL' : 'INT',
      isReadOnly: true,
    };
  }

  // Bit addressing: %I0.0, I0.0, %Q0.0, %M0.0
  const bitMatch = /^%?([IQM])(\d+)\.(\d+)$/.exec(norm);
  if (bitMatch) {
    const area = bitMatch[1];
    const byteIdx = Number.parseInt(bitMatch[2], 10);
    const bitIdx = Number.parseInt(bitMatch[3], 10);
    if (bitIdx < 0 || bitIdx > 7) {
      return {
        valid: false,
        raw,
        normalized: norm,
        deviceCode: area,
        errorCode: 'S7-BIT-OFFSET-RANGE',
        errorMessage: `Invalid Siemens bit offset ".${bitIdx}" in "${trimmed}". Byte bit offsets must be 0–7.`,
        suggestion: `Roll over to the next byte (e.g., %${area}${byteIdx + 1}.0).`,
      };
    }

    const is1500 = cpuModel?.includes('15');
    const maxMBytes = is1500 ? 16383 : 4095;
    if (area === 'M' && byteIdx > maxMBytes) {
      return {
        valid: false,
        raw,
        normalized: `%${area}${byteIdx}.${bitIdx}`,
        deviceCode: area,
        errorCode: 'S7-M-RANGE-EXCEEDED',
        errorMessage: `Bit memory byte ${byteIdx} exceeds ${is1500 ? 'S7-1500' : 'S7-1200'} limit (0..${maxMBytes}).`,
        suggestion: `Use %M0.0..%M${maxMBytes}.7 or store data inside a Global Data Block (DB).`,
      };
    }

    return {
      valid: true,
      raw,
      normalized: `%${area}${byteIdx}.${bitIdx}`,
      deviceCode: area,
      universalFamily: area === 'I' ? 'INPUT' : area === 'Q' ? 'OUTPUT' : 'INTERNAL_RELAY',
      dataType: 'BOOL',
      numericIndex: byteIdx,
      bitOffset: bitIdx,
      isReadOnly: area === 'I',
    };
  }

  // Byte/Word/DWord addressing: %IW64, %QW80, %MB0, %MW0, %MD4
  const wordMatch = /^%?([IQM])([BWD])(\d+)$/.exec(norm);
  if (wordMatch) {
    const area = wordMatch[1];
    const size = wordMatch[2];
    const byteIdx = Number.parseInt(wordMatch[3], 10);
    return {
      valid: true,
      raw,
      normalized: `%${area}${size}${byteIdx}`,
      deviceCode: `${area}${size}`,
      universalFamily: area === 'I' ? 'INPUT' : area === 'Q' ? 'OUTPUT' : 'DATA_REGISTER',
      dataType: size === 'D' ? 'DINT' : size === 'W' ? 'INT' : 'WORD',
      numericIndex: byteIdx,
      isReadOnly: area === 'I',
    };
  }

  // Classic Data Block addressing: DB1.DBX0.0, DB1.DBW2, DB1.DBD4
  const dbBitMatch = /^DB(\d+)\.DBX(\d+)\.(\d+)$/.exec(norm);
  if (dbBitMatch) {
    const bitIdx = Number.parseInt(dbBitMatch[3], 10);
    if (bitIdx > 7) {
      return {
        valid: false,
        raw,
        normalized: norm,
        deviceCode: 'DB',
        errorCode: 'S7-DB-BIT-RANGE',
        errorMessage: `Invalid DB bit offset ".${bitIdx}" in "${trimmed}". Must be 0–7.`,
        suggestion: `Use DB${dbBitMatch[1]}.DBX${Number(dbBitMatch[2]) + 1}.0.`,
      };
    }
    return {
      valid: true,
      raw,
      normalized: norm,
      deviceCode: 'DB',
      universalFamily: 'INTERNAL_RELAY',
      dataType: 'BOOL',
      numericIndex: Number.parseInt(dbBitMatch[1], 10),
      bitOffset: bitIdx,
      isReadOnly: false,
    };
  }

  const dbWordMatch = /^DB(\d+)\.DB([BWD])(\d+)$/.exec(norm);
  if (dbWordMatch) {
    const size = dbWordMatch[2];
    return {
      valid: true,
      raw,
      normalized: norm,
      deviceCode: 'DB',
      universalFamily: 'DATA_REGISTER',
      dataType: size === 'D' ? 'DINT' : 'INT',
      numericIndex: Number.parseInt(dbWordMatch[1], 10),
      isReadOnly: false,
    };
  }

  // IEC Timer instance DBs (TON_DB0, TOF_DB1, T0)
  if (/^(TON_DB|TOF_DB|TP_DB|TONR_DB|IEC_TIMER_|T)\d+$/.test(norm)) {
    return {
      valid: true,
      raw,
      normalized: norm,
      deviceCode: 'IEC_TIMER',
      universalFamily: 'TIMER',
      dataType: 'TIME',
      isReadOnly: false,
    };
  }

  // IEC Counter instance DBs (CTU_DB0, CTD_DB1, C0)
  if (/^(CTU_DB|CTD_DB|CTUD_DB|IEC_COUNTER_|C)\d+$/.test(norm)) {
    return {
      valid: true,
      raw,
      normalized: norm,
      deviceCode: 'IEC_COUNTER',
      universalFamily: 'COUNTER',
      dataType: 'INT',
      isReadOnly: false,
    };
  }

  // Quoted symbolic TIA Portal tags ("Motor_Run" or "TankDB".LevelLow)
  if (/^"[A-Za-z_][A-Za-z0-9_ ]*"(\.[A-Za-z_][A-Za-z0-9_]*)?$/.test(trimmed)) {
    return {
      valid: true,
      raw,
      normalized: trimmed,
      deviceCode: 'TAG',
      universalFamily: 'INTERNAL_RELAY',
      dataType: 'BOOL',
      isSymbolicTag: true,
      isReadOnly: false,
    };
  }

  return {
    valid: false,
    raw,
    normalized: norm,
    errorCode: 'S7-ADDR-SYNTAX',
    errorMessage: `Unrecognized Siemens S7-1200/S7-1500 address "${trimmed}".`,
    suggestion: 'Use %I0.0, %Q0.0, %M0.0, %MW0, DB1.DBW0, TON_DB0, CTU_DB0, or a quoted symbolic tag.',
  };
}
