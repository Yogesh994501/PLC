import type {
  FX5UDeviceCode,
  FX5UDeviceSpec,
  SpecialRelayDefinition,
} from '../../shared/types.ts';

/**
 * Official MELSEC iQ-F FX5U Device Catalogue (Metadata-Driven).
 *
 * Reference documentation:
 * - MELSEC iQ-F FX5 User's Manual (Application) — JY997D55401 (Device / Label Memory Allocation)
 * - MELSEC iQ-F FX5 Programming Manual (Instructions, Standard Functions/Function Blocks) — JY997D55701
 *
 * Generic FX5U addressing rules (radix, bit/word classification, default memory allocation)
 * are explicitly separated from CPU hardware I/O limits and GX Works3 parameter-configurable limits.
 */
export const FX5U_DEVICE_CATALOGUE: Record<FX5UDeviceCode, FX5UDeviceSpec> = {
  X: {
    code: 'X',
    name: 'Input Relay',
    universalFamily: 'INPUT',
    radix: 'octal',
    addressPattern: '^X[0-7]+$',
    exampleAddresses: ['X0', 'X1', 'X7', 'X10', 'X17', 'X177'],
    defaultMin: 0,
    defaultMax: 0o1777, // 1024 points (X0..X1777 octal)
    parameterConfigurable: false,
    bitWordClass: 'BIT',
    defaultDataType: 'BOOL',
    accessMode: 'READ_ONLY',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      'FX5U input devices use strictly OCTAL numbering (digits 0–7 only; X8 and X9 are invalid).',
    cpuFirmwareNotes:
      'Addressable device table spans X0–X1777 (1024 points), while actual physical terminal inputs depend on CPU model (e.g., FX5U-32M has 16 built-in inputs X0–X17) and attached extension modules (up to 256/512 I/O points).',
    specialRestrictions: [
      'Physical input image cannot be driven by user output coils (OUT/SET/RST X is invalid in standard ladder).',
      'Digits 8 and 9 are prohibited in octal addressing.',
    ],
    documentationRef: 'JY997D55401 — Input Relay (X)',
  },
  Y: {
    code: 'Y',
    name: 'Output Relay',
    universalFamily: 'OUTPUT',
    radix: 'octal',
    addressPattern: '^Y[0-7]+$',
    exampleAddresses: ['Y0', 'Y1', 'Y7', 'Y10', 'Y17', 'Y177'],
    defaultMin: 0,
    defaultMax: 0o1777, // 1024 points (Y0..Y1777 octal)
    parameterConfigurable: false,
    bitWordClass: 'BIT',
    defaultDataType: 'BOOL',
    accessMode: 'READ_WRITE',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      'FX5U output devices use strictly OCTAL numbering (digits 0–7 only; Y8 and Y9 are invalid).',
    cpuFirmwareNotes:
      'Addressable output device space is Y0–Y1777 (1024 points); physical outputs depend on CPU model (e.g., FX5U-32M has 16 built-in outputs Y0–Y17) plus expansion modules.',
    specialRestrictions: [
      'Digits 8 and 9 are prohibited in octal addressing.',
      'Avoid driving the same Y coil with multiple OUT instructions (double-coil conflict).',
    ],
    documentationRef: 'JY997D55401 — Output Relay (Y)',
  },
  M: {
    code: 'M',
    name: 'Internal Relay',
    universalFamily: 'INTERNAL_RELAY',
    radix: 'decimal',
    addressPattern: '^M\\d+$',
    exampleAddresses: ['M0', 'M10', 'M100', 'M7679'],
    defaultMin: 0,
    defaultMax: 7679, // Default 7,680 points
    configurableMax: 32767, // Configurable via GX Works3 CPU Parameters within device memory
    parameterConfigurable: true,
    bitWordClass: 'BIT',
    defaultDataType: 'BOOL',
    accessMode: 'READ_WRITE',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      'Decimal-numbered general-purpose internal bit relays. Non-latched by default (latch range configurable in CPU Parameters).',
    cpuFirmwareNotes:
      'Default FX5U allocation is M0–M7679 (7,680 points). Expandable up to M32767 via GX Works3 CPU Parameter Device/Label Memory Area Setting subject to total device memory.',
    specialRestrictions: [
      'Unlike legacy FX3U (where M8000+ were special relays), FX5U uses SM devices for special relays.',
    ],
    documentationRef: 'JY997D55401 — Internal Relay (M)',
  },
  L: {
    code: 'L',
    name: 'Latch Relay',
    universalFamily: 'INTERNAL_RELAY',
    radix: 'decimal',
    addressPattern: '^L\\d+$',
    exampleAddresses: ['L0', 'L100', 'L7679'],
    defaultMin: 0,
    defaultMax: 7679, // Default 7,680 points
    configurableMax: 32767,
    parameterConfigurable: true,
    bitWordClass: 'BIT',
    defaultDataType: 'BOOL',
    accessMode: 'READ_WRITE',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      'Decimal-numbered power-failure retentive (latched) internal bit relays stored in FX5U non-volatile memory.',
    cpuFirmwareNotes:
      'Default FX5U allocation is L0–L7679 (7,680 points); adjustable in GX Works3 CPU Parameters.',
    specialRestrictions: [
      'Retains state across STOP/RUN and power cycles; initialize explicitly with SM402 when clean startup state is required.',
    ],
    documentationRef: 'JY997D55401 — Latch Relay (L)',
  },
  F: {
    code: 'F',
    name: 'Annunciator Relay',
    universalFamily: 'INTERNAL_RELAY',
    radix: 'decimal',
    addressPattern: '^F\\d+$',
    exampleAddresses: ['F0', 'F10', 'F127'],
    defaultMin: 0,
    defaultMax: 127, // Default 128 points
    configurableMax: 32767,
    parameterConfigurable: true,
    bitWordClass: 'BIT',
    defaultDataType: 'BOOL',
    accessMode: 'READ_WRITE',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      'Decimal-numbered annunciator bits for external fault/alarm detection; activating F updates system annunciator flags (SM62 / SD62).',
    cpuFirmwareNotes:
      'Default FX5U allocation is F0–F127 (128 points); parameter-configurable in GX Works3.',
    specialRestrictions: [
      'Intended for alarm/fault annunciation; reset annunciator bits with RST F<n> once alarm is cleared.',
    ],
    documentationRef: 'JY997D55401 — Annunciator (F)',
  },
  SM: {
    code: 'SM',
    name: 'Special Relay',
    universalFamily: 'SPECIAL_RELAY',
    radix: 'decimal',
    addressPattern: '^SM\\d+$',
    exampleAddresses: ['SM400', 'SM401', 'SM402', 'SM403', 'SM412'],
    defaultMin: 0,
    defaultMax: 9999, // SM0..SM9999 (10,000 points)
    parameterConfigurable: false,
    bitWordClass: 'BIT',
    defaultDataType: 'BOOL',
    accessMode: 'SYSTEM_MOSTLY_RO',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      'FX5U system-assigned special bit relays (replaces FX3U M8000+ series). Includes SM400 (Always ON), SM401 (Always OFF), SM402 (Initial 1-scan pulse after RUN), SM412 (1-second clock).',
    cpuFirmwareNotes:
      'Addressable space is SM0–SM9999; only documented numbers are assigned by FX5U firmware—unassigned SM addresses are reserved by the system.',
    specialRestrictions: [
      'System-managed read-only SM relays (including SM400, SM401, SM402, SM403, SM409–SM413) MUST NOT be written by OUT, SET, or RST.',
      'Do not use unassigned SM numbers as general-purpose flags.',
    ],
    documentationRef: 'JY997D55401 — Special Relay (SM) List',
  },
  T: {
    code: 'T',
    name: 'Timer',
    universalFamily: 'TIMER',
    radix: 'decimal',
    addressPattern: '^T\\d+$',
    exampleAddresses: ['T0', 'T1', 'T10', 'T511'],
    defaultMin: 0,
    defaultMax: 511, // Default 512 points
    configurableMax: 1023,
    parameterConfigurable: true,
    bitWordClass: 'BIT_AND_WORD',
    defaultDataType: 'TIME',
    accessMode: 'READ_WRITE',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      'Decimal-numbered timer devices. Acts as a bit contact/coil (completion state) in basic logic and as a 16-bit word (elapsed value) in data/compare instructions.',
    cpuFirmwareNotes:
      'Default FX5U allocation is T0–T511 (512 points). Timebase (default low-speed 100ms for OUT T; high-speed 10ms/1ms via OUTH T) is defined in GX Works3 CPU Parameters.',
    specialRestrictions: [
      'Timer coil requires a non-negative preset operand (K0–K32767 or word register).',
      'Retentive timers use ST devices in FX5U (separate from standard T devices).',
    ],
    documentationRef: 'JY997D55401 — Timer (T)',
  },
  C: {
    code: 'C',
    name: 'Counter (16-bit)',
    universalFamily: 'COUNTER',
    radix: 'decimal',
    addressPattern: '^C\\d+$',
    exampleAddresses: ['C0', 'C1', 'C10', 'C255'],
    defaultMin: 0,
    defaultMax: 255, // Default 256 points
    configurableMax: 1023,
    parameterConfigurable: true,
    bitWordClass: 'BIT_AND_WORD',
    defaultDataType: 'INT',
    accessMode: 'READ_WRITE',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      'Decimal-numbered 16-bit up counters. Acts as a bit contact/coil (completion state) in logic and as a 16-bit word (current count) in data/compare instructions.',
    cpuFirmwareNotes:
      'Default FX5U allocation is C0–C255 (256 points). Note: 32-bit up/down counters in FX5U use LC devices (LC0–LC63), NOT C200–C255 as in legacy FX3U.',
    specialRestrictions: [
      'Requires RST C<n> to clear the current count and reset the completion contact.',
      'Preset value for 16-bit C counters is 1..32767 (preset 0 causes immediate/non-counting completion).',
    ],
    documentationRef: 'JY997D55401 — Counter (C)',
  },
  D: {
    code: 'D',
    name: 'Data Register',
    universalFamily: 'DATA_REGISTER',
    radix: 'decimal',
    addressPattern: '^D\\d+$',
    exampleAddresses: ['D0', 'D10', 'D100', 'D7999'],
    defaultMin: 0,
    defaultMax: 7999, // Default 8,000 points
    configurableMax: 32767,
    parameterConfigurable: true,
    bitWordClass: 'WORD',
    defaultDataType: 'INT',
    accessMode: 'READ_WRITE',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      'Decimal-numbered 16-bit word data registers. Consecutive pairs D(n) and D(n+1) hold 32-bit values (DMOV, MUL 32-bit product) or DIV quotient + remainder.',
    cpuFirmwareNotes:
      'Default FX5U allocation is D0–D7999 (8,000 points); expandable via GX Works3 CPU Parameters within available device memory. Special registers use SD (not D8000+ as in FX3U).',
    specialRestrictions: [
      'Cannot be used directly as a bit contact/coil without bit specification (e.g., D0.0).',
      'When used as destination of 32-bit instructions (DMOV, MUL, DIV), D(n+1) is also overwritten.',
    ],
    documentationRef: 'JY997D55401 — Data Register (D)',
  },
  Z: {
    code: 'Z',
    name: 'Index Register',
    universalFamily: 'DATA_REGISTER',
    radix: 'decimal',
    addressPattern: '^Z\\d+$',
    exampleAddresses: ['Z0', 'Z1', 'Z19'],
    defaultMin: 0,
    defaultMax: 19, // 20 points (Z0..Z19)
    parameterConfigurable: false,
    bitWordClass: 'WORD',
    defaultDataType: 'INT',
    accessMode: 'READ_WRITE',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      '16-bit index registers used to offset device addresses dynamically (e.g., D10Z0).',
    cpuFirmwareNotes:
      'FX5U provides 20 standard 16-bit index registers Z0–Z19 (and 32-bit LZ0–LZ1 in firmware supporting long index registers).',
    specialRestrictions: [
      'Cannot be used as a bit contact/coil.',
      'Ensure indexed offset does not push effective device address out of range at runtime.',
    ],
    documentationRef: 'JY997D55401 — Index Register (Z)',
  },
  B: {
    code: 'B',
    name: 'Link Relay',
    universalFamily: 'MEMORY_AREA',
    radix: 'hexadecimal',
    addressPattern: '^B[0-9A-F]+$',
    exampleAddresses: ['B0', 'B1F', 'BFF'],
    defaultMin: 0x0,
    defaultMax: 0x0ff, // Default 256 points (B0..BFF)
    configurableMax: 0x7fff, // Configurable within CPU device memory
    parameterConfigurable: true,
    bitWordClass: 'BIT',
    defaultDataType: 'BOOL',
    accessMode: 'READ_WRITE',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      'Hexadecimal-numbered bit devices for network/link data exchange (CC-Link, Simple PLC Communication) or general bit storage when unused by links.',
    cpuFirmwareNotes:
      'Default FX5U allocation is B0–BFF (256 points); parameter-configurable in GX Works3.',
    specialRestrictions: ['Hexadecimal addressing (0–9, A–F).'],
    documentationRef: 'JY997D55401 — Link Relay (B)',
  },
  W: {
    code: 'W',
    name: 'Link Register',
    universalFamily: 'MEMORY_AREA',
    radix: 'hexadecimal',
    addressPattern: '^W[0-9A-F]+$',
    exampleAddresses: ['W0', 'W1A', 'WFF'],
    defaultMin: 0x0,
    defaultMax: 0x0ff, // Default 256 points (W0..WFF)
    configurableMax: 0x7fff,
    parameterConfigurable: true,
    bitWordClass: 'WORD',
    defaultDataType: 'WORD',
    accessMode: 'READ_WRITE',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      'Hexadecimal-numbered 16-bit word devices for network/link communication.',
    cpuFirmwareNotes:
      'Default FX5U allocation is W0–WFF (256 points); parameter-configurable in GX Works3.',
    specialRestrictions: [
      'Hexadecimal addressing (0–9, A–F).',
      'Word device — not directly usable as a bit contact/coil.',
    ],
    documentationRef: 'JY997D55401 — Link Register (W)',
  },
  SB: {
    code: 'SB',
    name: 'Link Special Relay',
    universalFamily: 'MEMORY_AREA',
    radix: 'hexadecimal',
    addressPattern: '^SB[0-9A-F]+$',
    exampleAddresses: ['SB0', 'SB47', 'SB1FF'],
    defaultMin: 0x0,
    defaultMax: 0x1ff, // Default 512 points (SB0..SB1FF)
    configurableMax: 0x1fff,
    parameterConfigurable: true,
    bitWordClass: 'BIT',
    defaultDataType: 'BOOL',
    accessMode: 'SYSTEM_MOSTLY_RO',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      'Hexadecimal-numbered bit devices reporting network/CC-Link module status and control flags.',
    cpuFirmwareNotes:
      'Default FX5U allocation is SB0–SB1FF (512 points); assigned per active network module.',
    specialRestrictions: ['Hexadecimal addressing; check module manual before writing control SB bits.'],
    documentationRef: 'JY997D55401 — Link Special Relay (SB)',
  },
  SW: {
    code: 'SW',
    name: 'Link Special Register',
    universalFamily: 'MEMORY_AREA',
    radix: 'hexadecimal',
    addressPattern: '^SW[0-9A-F]+$',
    exampleAddresses: ['SW0', 'SW20', 'SW1FF'],
    defaultMin: 0x0,
    defaultMax: 0x1ff, // Default 512 points (SW0..SW1FF)
    configurableMax: 0x1fff,
    parameterConfigurable: true,
    bitWordClass: 'WORD',
    defaultDataType: 'WORD',
    accessMode: 'SYSTEM_MOSTLY_RO',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      'Hexadecimal-numbered 16-bit word devices holding network diagnostic codes and link station status.',
    cpuFirmwareNotes:
      'Default FX5U allocation is SW0–SW1FF (512 points); active only when corresponding network parameters are configured.',
    specialRestrictions: ['Word device; hexadecimal addressing.'],
    documentationRef: 'JY997D55401 — Link Special Register (SW)',
  },
  R: {
    code: 'R',
    name: 'File Register',
    universalFamily: 'MEMORY_AREA',
    radix: 'decimal',
    addressPattern: '^R\\d+$',
    exampleAddresses: ['R0', 'R100', 'R32767'],
    defaultMin: 0,
    defaultMax: 32767, // Up to 32,768 points when File Register capacity is configured
    parameterConfigurable: true,
    bitWordClass: 'WORD',
    defaultDataType: 'INT',
    accessMode: 'READ_WRITE',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      'Decimal-numbered 16-bit file registers stored in CPU memory or SD memory card for large structured datasets and recipes.',
    cpuFirmwareNotes:
      'FX5U supports up to 32,768 points (R0–R32767) when File Register capacity is allocated in GX Works3 CPU Parameters (0 points if unallocated).',
    specialRestrictions: [
      'Verify File Register capacity is enabled in GX Works3 CPU Memory/Device Parameters before downloading.',
      'Word device — cannot be used directly as a bit contact/coil.',
    ],
    documentationRef: 'JY997D55401 — File Register (R)',
  },
  K: {
    code: 'K',
    name: 'Decimal Constant',
    universalFamily: 'CONSTANT',
    radix: 'decimal',
    addressPattern: '^K-?\\d+$',
    exampleAddresses: ['K0', 'K10', 'K50', 'K-100', 'K32767'],
    defaultMin: -32768,
    defaultMax: 32767,
    configurableMax: 2147483647, // 32-bit signed constant range for 32-bit instructions (DMOV, etc.)
    parameterConfigurable: false,
    allowNegative: true,
    bitWordClass: 'CONSTANT',
    defaultDataType: 'INT',
    accessMode: 'READ_ONLY',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      'Signed decimal constant (16-bit: K-32768 to K32767; 32-bit instructions: K-2147483648 to K2147483647).',
    cpuFirmwareNotes: 'Standard MELSEC iQ-F literal constant notation.',
    specialRestrictions: [
      'Read-only literal value; cannot be used as a destination operand or bit coil.',
    ],
    documentationRef: 'JY997D55701 — Constants (K)',
  },
  H: {
    code: 'H',
    name: 'Hexadecimal Constant',
    universalFamily: 'CONSTANT',
    radix: 'hexadecimal',
    addressPattern: '^H[0-9A-F]+$',
    exampleAddresses: ['H0', 'H00FF', 'H1A2B', 'HFFFF'],
    defaultMin: 0x0,
    defaultMax: 0xffff,
    configurableMax: 0xffffffff, // 32-bit hexadecimal constant
    parameterConfigurable: false,
    bitWordClass: 'CONSTANT',
    defaultDataType: 'WORD',
    accessMode: 'READ_ONLY',
    supportedCpuModels: ['FX5U_SERIES', 'FX5U-32MR/ES', 'FX5U-32MT/ES', 'FX5U-64MR/ES', 'FX5U-80MR/ES', 'FX5UC-32MT/D'],
    genericRuleNotes:
      'Hexadecimal constant (16-bit: H0 to HFFFF; 32-bit instructions: H0 to HFFFFFFFF).',
    cpuFirmwareNotes: 'Standard MELSEC iQ-F hexadecimal literal notation.',
    specialRestrictions: [
      'Read-only literal value; cannot be used as a destination operand or bit coil.',
    ],
    documentationRef: 'JY997D55701 — Constants (H)',
  },
};

/**
 * Dedicated FX5U Special Relay Registry (with comprehensive SM402 documentation).
 */
export const FX5U_SPECIAL_RELAYS: Record<string, SpecialRelayDefinition> = {
  SM400: {
    address: 'SM400',
    deviceCode: 'SM',
    number: 400,
    name: 'Always ON',
    category: 'SYSTEM_STATUS',
    accessMode: 'READ_ONLY',
    initialScanOnly: false,
    remainsContinuouslyOn: true,
    fx3uLegacyEquivalent: 'M8000',
    behaviorSummary: 'Continuously ON during every scan while the FX5U CPU is in RUN mode.',
    differenceFromOrdinaryRelays:
      'Driven exclusively by CPU firmware; user program cannot turn SM400 OFF.',
    recommendedUsage: [
      'Unconditional execution of instructions that must execute every scan.',
    ],
    prohibitedUsage: ['Do not drive SM400 with OUT, SET, or RST.'],
    documentationRef: 'JY997D55401 — SM400 (Always ON)',
  },
  SM401: {
    address: 'SM401',
    deviceCode: 'SM',
    number: 401,
    name: 'Always OFF',
    category: 'SYSTEM_STATUS',
    accessMode: 'READ_ONLY',
    initialScanOnly: false,
    remainsContinuouslyOn: false,
    fx3uLegacyEquivalent: 'M8001',
    behaviorSummary: 'Continuously OFF during every scan while the FX5U CPU is in RUN mode.',
    differenceFromOrdinaryRelays:
      'Driven exclusively by CPU firmware; user program cannot turn SM401 ON.',
    recommendedUsage: ['Temporarily disabling branch paths during commissioning or diagnostics.'],
    prohibitedUsage: ['Do not drive SM401 with OUT, SET, or RST.'],
    documentationRef: 'JY997D55401 — SM401 (Always OFF)',
  },
  SM402: {
    address: 'SM402',
    deviceCode: 'SM',
    number: 402,
    name: 'After RUN, ON for 1 Scan Only (Initial Pulse)',
    category: 'INITIALIZATION',
    accessMode: 'READ_ONLY',
    initialScanOnly: true,
    remainsContinuouslyOn: false,
    fx3uLegacyEquivalent: 'M8002',
    behaviorSummary:
      'Turns ON for exactly ONE scan cycle immediately after the FX5U CPU transitions from STOP to RUN (including power-ON startup in RUN mode). From the 2nd scan cycle onward, SM402 automatically turns OFF and stays OFF until the next STOP-to-RUN transition.',
    differenceFromOrdinaryRelays:
      'Unlike ordinary internal relays (M0–M7679), SM402 is system-controlled and strictly read-only. It cannot be latched, forced, or written via OUT/SET/RST in ladder logic, and it automatically de-energizes after scan 1 without requiring user reset logic.',
    recommendedUsage: [
      'Initialize default data register setpoints (e.g., MOV K50 D0) on startup.',
      'Clear non-retentive or latched startup state bits (RST M10 / RST L0) cleanly.',
      'Reset counters or timers to known starting values at CPU RUN transition.',
      'Set initial machine operating mode flags (SET M0) once per RUN cycle.',
    ],
    prohibitedUsage: [
      'NEVER assume SM402 remains continuously ON after scan 1 (use SM400 for always-ON logic).',
      'NEVER use SM402 to drive a non-latched OUT coil expecting it to stay energized on scan 2+.',
      'NEVER write to SM402 with OUT, SET, or RST instructions.',
    ],
    documentationRef: 'JY997D55401 — SM402 (After RUN, ON for 1 scan only)',
  },
  SM403: {
    address: 'SM403',
    deviceCode: 'SM',
    number: 403,
    name: 'After RUN, OFF for 1 Scan Only',
    category: 'INITIALIZATION',
    accessMode: 'READ_ONLY',
    initialScanOnly: true,
    remainsContinuouslyOn: true,
    fx3uLegacyEquivalent: 'M8003',
    behaviorSummary:
      'OFF during the first scan cycle after STOP-to-RUN transition, then turns ON and remains ON from scan 2 onward.',
    differenceFromOrdinaryRelays:
      'System-managed read-only complement of SM402; cannot be written by user logic.',
    recommendedUsage: ['Delaying normal cyclic evaluation until scan 2 after SM402 initialization completes.'],
    prohibitedUsage: ['Do not drive SM403 with OUT, SET, or RST.'],
    documentationRef: 'JY997D55401 — SM403 (After RUN, OFF for 1 scan only)',
  },
  SM412: {
    address: 'SM412',
    deviceCode: 'SM',
    number: 412,
    name: '1-Second Clock Pulse',
    category: 'CLOCK',
    accessMode: 'READ_ONLY',
    initialScanOnly: false,
    remainsContinuouslyOn: false,
    fx3uLegacyEquivalent: 'M8013',
    behaviorSummary: 'Alternates ON for 0.5 seconds and OFF for 0.5 seconds continuously in RUN mode.',
    differenceFromOrdinaryRelays: 'Hardware/firmware clock flag; read-only in user logic.',
    recommendedUsage: ['Indicator lamp flashing and 1-second periodic heartbeat pulses.'],
    prohibitedUsage: ['Do not drive SM412 with OUT, SET, or RST.'],
    documentationRef: 'JY997D55401 — SM412 (1-second clock)',
  },
};

export const SM402_DEFINITION: SpecialRelayDefinition = FX5U_SPECIAL_RELAYS.SM402;

export function getFX5UDeviceSpec(code: FX5UDeviceCode): FX5UDeviceSpec {
  return FX5U_DEVICE_CATALOGUE[code];
}

export function listFX5UDeviceSpecs(): FX5UDeviceSpec[] {
  return Object.values(FX5U_DEVICE_CATALOGUE);
}

export function getSpecialRelayDefinition(address: string): SpecialRelayDefinition | undefined {
  return FX5U_SPECIAL_RELAYS[address.trim().toUpperCase()];
}
