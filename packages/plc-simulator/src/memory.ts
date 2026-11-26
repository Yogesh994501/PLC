import type {
  DeviceFamily,
  ManufacturerIdentifier,
  PLCProject,
  UniversalDataType,
} from '../../shared-types/src/index.ts';
import { parseFX5UDeviceAddress } from '../../../manufacturers/mitsubishi/index.ts';
import { manufacturerRegistry } from '../../../manufacturers/core/index.ts';
import type {
  CounterRuntimeState,
  DeviceMemorySnapshot,
  SimulatorDeviceMetadata,
  TimerRuntimeState,
} from './types.ts';

export type MemoryRegion =
  | 'INPUT'
  | 'OUTPUT'
  | 'INTERNAL'
  | 'SPECIAL_RELAY'
  | 'TIMER'
  | 'COUNTER'
  | 'REGISTER'
  | 'CONSTANT'
  | 'UNSUPPORTED';

export interface ResolvedAddress {
  normalized: string;
  region: MemoryRegion;
  family: DeviceFamily;
  dataType: UniversalDataType;
  numericIndex?: number;
  constantValue?: number;
  retentive?: boolean;
  timebaseMs?: number;
  error?: string;
}

const UNSUPPORTED_FX5U_FAMILIES = new Set(['Z', 'B', 'W', 'SB', 'SW', 'BL', 'SD']);

export function normalizeDeviceAddress(raw: string | undefined): string {
  return (raw ?? '').trim().toUpperCase();
}

export function parseConstantValue(raw: string): number | null {
  const norm = normalizeDeviceAddress(raw);
  if (/^K-?\d+$/.test(norm)) {
    return Number.parseInt(norm.slice(1), 10);
  }
  if (/^H[0-9A-F]+$/.test(norm)) {
    return Number.parseInt(norm.slice(1), 16);
  }
  if (/^-?\d+$/.test(norm)) {
    return Number.parseInt(norm, 10);
  }
  if (/^T#\d+(MS|S)$/i.test(norm)) {
    const m = /^T#(\d+)(MS|S)$/i.exec(norm);
    if (!m) return null;
    const n = Number.parseInt(m[1], 10);
    return m[2].toUpperCase() === 'S' ? n * 1000 : n;
  }
  return null;
}

/**
 * Resolves a device address into a simulator memory region respecting
 * Mitsubishi FX5U, Siemens S7-1200/1500, Rockwell tag-based, or Universal IEC rules.
 * Explicitly returns region='UNSUPPORTED' for unsupported families rather than faking support.
 */
export function resolveSimulatorAddress(
  rawAddress: string,
  manufacturer: ManufacturerIdentifier,
  hintFamily?: DeviceFamily,
  defaultTimerBaseMs = 100
): ResolvedAddress {
  const norm = normalizeDeviceAddress(rawAddress);
  if (!norm) {
    return {
      normalized: '',
      region: 'UNSUPPORTED',
      family: hintFamily ?? 'MEMORY_AREA',
      dataType: 'BOOL',
      error: 'Empty device address.',
    };
  }

  const constVal = parseConstantValue(norm);
  if (constVal !== null) {
    return {
      normalized: norm,
      region: 'CONSTANT',
      family: 'CONSTANT',
      dataType: 'INT',
      constantValue: constVal,
    };
  }

  if (manufacturer === 'mitsubishi') {
    const parsed = parseFX5UDeviceAddress(norm);
    if (!parsed.valid || !parsed.code) {
      return {
        normalized: norm,
        region: 'UNSUPPORTED',
        family: hintFamily ?? 'MEMORY_AREA',
        dataType: 'BOOL',
        error: parsed.errorMessage || `Invalid Mitsubishi FX5U device address "${norm}".`,
      };
    }

    const code = parsed.code;
    if (UNSUPPORTED_FX5U_FAMILIES.has(code)) {
      return {
        normalized: norm,
        region: 'UNSUPPORTED',
        family: 'MEMORY_AREA',
        dataType: 'WORD',
        error: `Mitsubishi FX5U device family "${code}" (${norm}) is not simulated in this educational simulator.`,
      };
    }

    switch (code) {
      case 'X':
        return {
          normalized: norm,
          region: 'INPUT',
          family: 'INPUT',
          dataType: 'BOOL',
          numericIndex: parsed.numericValue,
        };
      case 'Y':
        return {
          normalized: norm,
          region: 'OUTPUT',
          family: 'OUTPUT',
          dataType: 'BOOL',
          numericIndex: parsed.numericValue,
        };
      case 'M':
      case 'L':
      case 'F':
        return {
          normalized: norm,
          region: 'INTERNAL',
          family: 'INTERNAL_RELAY',
          dataType: 'BOOL',
          numericIndex: parsed.numericValue,
          retentive: code === 'L',
        };
      case 'SM':
        return {
          normalized: norm,
          region: 'SPECIAL_RELAY',
          family: 'SPECIAL_RELAY',
          dataType: 'BOOL',
          numericIndex: parsed.numericValue,
        };
      case 'T':
        return {
          normalized: norm,
          region: 'TIMER',
          family: 'TIMER',
          dataType: 'TIME',
          numericIndex: parsed.numericValue,
          retentive: false,
          timebaseMs: defaultTimerBaseMs,
        };
      case 'C':
        return {
          normalized: norm,
          region: 'COUNTER',
          family: 'COUNTER',
          dataType: 'INT',
          numericIndex: parsed.numericValue,
        };
      case 'D':
      case 'R':
        return {
          normalized: norm,
          region: 'REGISTER',
          family: 'DATA_REGISTER',
          dataType: 'INT',
          numericIndex: parsed.numericValue,
          retentive: code === 'R',
        };
      default:
        return {
          normalized: norm,
          region: 'UNSUPPORTED',
          family: hintFamily ?? 'MEMORY_AREA',
          dataType: 'WORD',
          error: `Unsupported FX5U device code "${code}".`,
        };
    }
  }

  // Multi-manufacturer adapter resolution (Siemens S7, Rockwell, Omron, Schneider, etc.)
  if (manufacturer !== 'universal') {
    const adapter = manufacturerRegistry.getAdapter(manufacturer);
    if (adapter && adapter.capabilities.addressParsing !== 'UNSUPPORTED') {
      const parsed = adapter.parseAddress(rawAddress);
      if (!parsed.valid) {
        return {
          normalized: norm,
          region: 'UNSUPPORTED',
          family: hintFamily ?? 'MEMORY_AREA',
          dataType: 'BOOL',
          error: parsed.errorMessage || `Invalid ${adapter.name} address "${rawAddress}".`,
        };
      }

      const fam = parsed.universalFamily ?? hintFamily ?? 'INTERNAL_RELAY';
      const normalizedKey = parsed.normalized.toUpperCase();
      if (fam === 'INPUT') {
        return { normalized: normalizedKey, region: 'INPUT', family: 'INPUT', dataType: parsed.dataType ?? 'BOOL' };
      }
      if (fam === 'OUTPUT') {
        return { normalized: normalizedKey, region: 'OUTPUT', family: 'OUTPUT', dataType: parsed.dataType ?? 'BOOL' };
      }
      if (fam === 'SPECIAL_RELAY') {
        return { normalized: normalizedKey, region: 'SPECIAL_RELAY', family: 'SPECIAL_RELAY', dataType: 'BOOL' };
      }
      if (fam === 'TIMER') {
        return {
          normalized: normalizedKey,
          region: 'TIMER',
          family: 'TIMER',
          dataType: 'TIME',
          retentive: normalizedKey.includes('TONR') || normalizedKey.startsWith('ST'),
          timebaseMs: adapter.simulatorSemantics.defaultTimerBaseMs || defaultTimerBaseMs,
        };
      }
      if (fam === 'COUNTER') {
        return { normalized: normalizedKey, region: 'COUNTER', family: 'COUNTER', dataType: 'INT' };
      }
      if (fam === 'DATA_REGISTER' || parsed.dataType === 'INT' || parsed.dataType === 'DINT' || parsed.dataType === 'WORD') {
        return { normalized: normalizedKey, region: 'REGISTER', family: 'DATA_REGISTER', dataType: parsed.dataType ?? 'INT' };
      }
      return { normalized: normalizedKey, region: 'INTERNAL', family: 'INTERNAL_RELAY', dataType: 'BOOL' };
    }
  }

  // Universal / IEC 61131-3 addressing
  if (/^(%I|I|X)[0-9._]+$/.test(norm) || hintFamily === 'INPUT') {
    return { normalized: norm, region: 'INPUT', family: 'INPUT', dataType: 'BOOL' };
  }
  if (/^(%Q|Q|Y)[0-9._]+$/.test(norm) || hintFamily === 'OUTPUT') {
    return { normalized: norm, region: 'OUTPUT', family: 'OUTPUT', dataType: 'BOOL' };
  }
  if (/^SM\d+$/.test(norm) || hintFamily === 'SPECIAL_RELAY') {
    return { normalized: norm, region: 'SPECIAL_RELAY', family: 'SPECIAL_RELAY', dataType: 'BOOL' };
  }
  if (/^(ST|RTO|TON_DB|TOF_DB|TONR_DB|T)\d+$/.test(norm) || hintFamily === 'TIMER') {
    return {
      normalized: norm,
      region: 'TIMER',
      family: 'TIMER',
      dataType: 'TIME',
      retentive: norm.startsWith('ST') || norm.startsWith('RTO') || norm.startsWith('TONR'),
      timebaseMs: defaultTimerBaseMs,
    };
  }
  if (/^(CTU_DB|CTD_DB|C)\d+$/.test(norm) || hintFamily === 'COUNTER') {
    return { normalized: norm, region: 'COUNTER', family: 'COUNTER', dataType: 'INT' };
  }
  if (/^(D|R|%MW|%MD|MW|MD|DB\d+\.DBW|DB\d+\.DBD)\d+$/.test(norm) || hintFamily === 'DATA_REGISTER') {
    return { normalized: norm, region: 'REGISTER', family: 'DATA_REGISTER', dataType: 'INT' };
  }
  if (/^(%M|M|L|F|DB\d+\.DBX)[0-9._]+$/.test(norm) || hintFamily === 'INTERNAL_RELAY') {
    return { normalized: norm, region: 'INTERNAL', family: 'INTERNAL_RELAY', dataType: 'BOOL' };
  }

  return {
    normalized: norm,
    region: 'INTERNAL',
    family: hintFamily ?? 'INTERNAL_RELAY',
    dataType: 'BOOL',
  };
}

/**
 * Clamp arithmetic results to signed 16-bit PLC integer range (-32768..32767).
 */
export function clampInt16(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const truncated = Math.trunc(value);
  if (truncated > 32767) return 32767;
  if (truncated < -32768) return -32768;
  return truncated;
}

export function createEmptyMemorySnapshot(): DeviceMemorySnapshot {
  return {
    physicalInputs: {},
    inputImage: {},
    internalBits: {},
    specialRelays: {
      SM400: true,  // Always ON
      SM401: false, // Always OFF
      SM402: false, // Initial 1-scan RUN pulse
      SM403: false, // OFF on scan 1, ON afterward
      SM412: false, // 1-second clock (500ms ON / 500ms OFF)
    },
    outputImage: {},
    physicalOutputs: {},
    registers: {},
    timers: {},
    counters: {},
  };
}

export function cloneMemorySnapshot(mem: DeviceMemorySnapshot): DeviceMemorySnapshot {
  const timers: Record<string, TimerRuntimeState> = {};
  for (const [k, v] of Object.entries(mem.timers)) {
    timers[k] = { ...v };
  }
  const counters: Record<string, CounterRuntimeState> = {};
  for (const [k, v] of Object.entries(mem.counters)) {
    counters[k] = { ...v };
  }
  return {
    physicalInputs: { ...mem.physicalInputs },
    inputImage: { ...mem.inputImage },
    internalBits: { ...mem.internalBits },
    specialRelays: { ...mem.specialRelays },
    outputImage: { ...mem.outputImage },
    physicalOutputs: { ...mem.physicalOutputs },
    registers: { ...mem.registers },
    timers,
    counters,
  };
}

/**
 * Updates FX5U / universal special relays deterministically from scanNumber & virtualClockMs.
 */
export function updateSpecialRelays(
  memory: DeviceMemorySnapshot,
  scanNumber: number,
  virtualClockMs: number
): void {
  memory.specialRelays.SM400 = true;
  memory.specialRelays.SM401 = false;
  memory.specialRelays.SM402 = scanNumber === 1;
  memory.specialRelays.SM403 = scanNumber > 1;
  memory.specialRelays.SM412 = Math.floor(virtualClockMs / 500) % 2 === 1;
}

/**
 * Extracts all unique referenced devices from a PLCProject for initializing
 * memory slots, the Input Controls panel, and the Watch Table.
 */
export function extractProjectDeviceCatalog(
  project: PLCProject,
  defaultTimerBaseMs = 100
): SimulatorDeviceMetadata[] {
  const map = new Map<string, SimulatorDeviceMetadata>();

  const registerRef = (
    rawAddr: string | undefined,
    familyHint: DeviceFamily | undefined,
    dataTypeHint: UniversalDataType | undefined,
    symbol?: string,
    description?: string
  ) => {
    const resolved = resolveSimulatorAddress(
      rawAddr ?? '',
      project.manufacturer,
      familyHint,
      defaultTimerBaseMs
    );
    if (!resolved.normalized || resolved.region === 'CONSTANT' || resolved.region === 'UNSUPPORTED') {
      return;
    }

    const existing = map.get(resolved.normalized);
    if (existing) {
      if (!existing.symbol && symbol) existing.symbol = symbol;
      if (!existing.description && description) existing.description = description;
      return;
    }

    map.set(resolved.normalized, {
      address: resolved.normalized,
      family: resolved.family,
      dataType: dataTypeHint ?? resolved.dataType,
      symbol: symbol ?? '',
      description: description ?? '',
      writableInput: resolved.region === 'INPUT',
      writableRegister: resolved.region === 'REGISTER',
    });
  };

  for (const program of project.programs) {
    for (const network of program.networks) {
      for (const rung of network.rungs) {
        for (const el of rung.elements) {
          registerRef(
            el.device.address,
            el.device.deviceFamily,
            el.device.dataType,
            el.symbol || el.device.symbol,
            el.comment || el.device.description
          );
          if (el.kind === 'instruction') {
            for (const op of el.operands) {
              registerRef(
                op.reference.address,
                op.reference.deviceFamily,
                op.reference.dataType,
                op.reference.symbol,
                op.reference.description
              );
            }
          }
        }
      }
    }
  }

  // Always include core FX5U special relays if manufacturer is mitsubishi
  if (project.manufacturer === 'mitsubishi') {
    const smDefaults: Array<[string, string, string]> = [
      ['SM400', 'ALWAYS_ON', 'Always ON during RUN'],
      ['SM402', 'FIRST_SCAN', 'ON for 1 scan after RUN'],
      ['SM412', 'CLK_1S', '1-second virtual clock pulse'],
    ];
    for (const [addr, sym, desc] of smDefaults) {
      if (!map.has(addr)) {
        map.set(addr, {
          address: addr,
          family: 'SPECIAL_RELAY',
          dataType: 'BOOL',
          symbol: sym,
          description: desc,
          writableInput: false,
          writableRegister: false,
        });
      }
    }
  }

  const order: Record<DeviceFamily, number> = {
    INPUT: 1,
    OUTPUT: 2,
    INTERNAL_RELAY: 3,
    TIMER: 4,
    COUNTER: 5,
    DATA_REGISTER: 6,
    SPECIAL_RELAY: 7,
    MEMORY_AREA: 8,
    CONSTANT: 9,
  };

  return Array.from(map.values()).sort((a, b) => {
    const diff = (order[a.family] ?? 99) - (order[b.family] ?? 99);
    if (diff !== 0) return diff;
    return a.address.localeCompare(b.address, undefined, { numeric: true });
  });
}
