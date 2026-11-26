import type {
  FX5UDeviceCode,
  FX5UInstructionSpec,
} from '../../shared/types.ts';

const BIT_READ_DEVICES: FX5UDeviceCode[] = ['X', 'Y', 'M', 'L', 'F', 'SM', 'T', 'C', 'B', 'SB'];
const BIT_WRITE_DEVICES: FX5UDeviceCode[] = ['Y', 'M', 'L', 'F', 'B', 'SM', 'SB'];
const WORD_READ_DEVICES: FX5UDeviceCode[] = ['D', 'W', 'R', 'Z', 'T', 'C', 'SW', 'K', 'H'];
const WORD_WRITE_DEVICES: FX5UDeviceCode[] = ['D', 'W', 'R', 'Z'];
const WORD_DEVICE_ONLY: FX5UDeviceCode[] = ['D', 'W', 'R', 'Z', 'T', 'C', 'SW'];
const RESET_DEVICES: FX5UDeviceCode[] = ['Y', 'M', 'L', 'F', 'B', 'T', 'C', 'D', 'W', 'R', 'Z', 'SM', 'SB'];

/**
 * Structured Mitsubishi MELSEC iQ-F FX5U Instruction Catalogue.
 *
 * Reference documentation:
 * - MELSEC iQ-F FX5 Programming Manual (Instructions, Standard Functions/Function Blocks) — JY997D55701
 *
 * Covers:
 * - Basic Logic: LD, LDI, AND, ANI, OR, ORI, OUT, SET, RST, INV, LDP, LDF, ANDP, ANDF, ORP, ORF
 * - Timers: OUT T (TON), RST T
 * - Counters: OUT C (CTU), RST C
 * - Data Operations: MOV, DMOV, FMOV, BMOV, XCH
 * - Arithmetic: ADD (+), SUB (-), MUL (*), DIV (/), INC, DEC
 * - Comparison: LD=, LD>, LD<, AND=, AND>, AND<, OR=, OR>, OR< (plus documented >=, <=, <> companions)
 * - Bit Operations: SET, RST, SFTL, SFTR
 */
export const FX5U_INSTRUCTION_CATALOGUE: Record<string, FX5UInstructionSpec> = {
  // ---------------- BASIC LOGIC ----------------
  LD: {
    mnemonic: 'LD',
    group: 'BASIC_LOGIC',
    description: 'Starts a logical operation with a Normally Open (NO) bit contact.',
    operandCount: 1,
    operands: [
      { name: 'd', description: 'Bit device to read', role: 'BIT_READ', allowedDevices: BIT_READ_DEVICES },
    ],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Reads bit state (ON = TRUE, OFF = FALSE) at the start of a rung or branch block.',
    deviceRestrictions: ['Bit devices only (X, Y, M, L, F, SM, T, C, B, SB). Word registers require bit indexing.'],
    universalMapping: {
      elementKind: 'contact',
      contactType: 'NO',
      mappingNotes: 'Maps to first NO contact on left rail or parallel branch start.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: LD',
  },
  LDI: {
    mnemonic: 'LDI',
    group: 'BASIC_LOGIC',
    description: 'Starts a logical operation with a Normally Closed (NC) bit contact.',
    operandCount: 1,
    operands: [
      { name: 'd', description: 'Bit device to read (inverted)', role: 'BIT_READ', allowedDevices: BIT_READ_DEVICES },
    ],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Reads inverted bit state (OFF = TRUE, ON = FALSE) at the start of a rung or branch block.',
    deviceRestrictions: ['Bit devices only (X, Y, M, L, F, SM, T, C, B, SB).'],
    universalMapping: {
      elementKind: 'contact',
      contactType: 'NC',
      mappingNotes: 'Maps to first NC contact on left rail or parallel branch start.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: LDI',
  },
  AND: {
    mnemonic: 'AND',
    group: 'BASIC_LOGIC',
    description: 'Series connection of a Normally Open (NO) bit contact.',
    operandCount: 1,
    operands: [
      { name: 'd', description: 'Bit device in series', role: 'BIT_READ', allowedDevices: BIT_READ_DEVICES },
    ],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Computes logical AND between current rung result and bit device state.',
    deviceRestrictions: ['Bit devices only.'],
    universalMapping: {
      elementKind: 'contact',
      contactType: 'NO',
      mappingNotes: 'Maps to subsequent series NO contacts.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: AND',
  },
  ANI: {
    mnemonic: 'ANI',
    group: 'BASIC_LOGIC',
    description: 'Series connection of a Normally Closed (NC) bit contact.',
    operandCount: 1,
    operands: [
      { name: 'd', description: 'Inverted bit device in series', role: 'BIT_READ', allowedDevices: BIT_READ_DEVICES },
    ],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Computes logical AND between current rung result and inverted bit device state.',
    deviceRestrictions: ['Bit devices only.'],
    universalMapping: {
      elementKind: 'contact',
      contactType: 'NC',
      mappingNotes: 'Maps to subsequent series NC contacts.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: ANI',
  },
  OR: {
    mnemonic: 'OR',
    group: 'BASIC_LOGIC',
    description: 'Parallel (single-contact) connection of a Normally Open (NO) bit contact.',
    operandCount: 1,
    operands: [
      { name: 'd', description: 'Bit device in parallel', role: 'BIT_READ', allowedDevices: BIT_READ_DEVICES },
    ],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Computes logical OR between preceding single contact/block and bit device state.',
    deviceRestrictions: ['Bit devices only. Multi-element parallel blocks use LD + ORB.'],
    universalMapping: {
      elementKind: 'contact',
      contactType: 'NO',
      mappingNotes: 'Maps to single-element parallel NO branch.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: OR',
  },
  ORI: {
    mnemonic: 'ORI',
    group: 'BASIC_LOGIC',
    description: 'Parallel (single-contact) connection of a Normally Closed (NC) bit contact.',
    operandCount: 1,
    operands: [
      { name: 'd', description: 'Inverted bit device in parallel', role: 'BIT_READ', allowedDevices: BIT_READ_DEVICES },
    ],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Computes logical OR between preceding contact/block and inverted bit device state.',
    deviceRestrictions: ['Bit devices only.'],
    universalMapping: {
      elementKind: 'contact',
      contactType: 'NC',
      mappingNotes: 'Maps to single-element parallel NC branch.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: ORI',
  },
  OUT: {
    mnemonic: 'OUT',
    group: 'BASIC_LOGIC',
    description: 'Drives a writable bit output coil continuously according to rung power flow.',
    operandCount: 1,
    operands: [
      { name: 'd', description: 'Writable bit output device', role: 'BIT_WRITE', allowedDevices: BIT_WRITE_DEVICES },
    ],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Turns target bit ON when rung condition is TRUE and OFF when rung condition is FALSE.',
    deviceRestrictions: [
      'Input relays (X), read-only SM flags (SM400/SM401/SM402), and constants (K/H) cannot be driven by OUT.',
      'Timer/Counter coils use OUT T<n> <preset> or OUT C<n> <preset>.',
    ],
    universalMapping: {
      elementKind: 'coil',
      coilType: 'NORMAL',
      mappingNotes: 'Maps to universal NORMAL coil.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: OUT',
  },
  SET: {
    mnemonic: 'SET',
    group: 'BIT_OPERATION',
    description: 'Latches a writable bit device ON when rung condition is TRUE; retains ON state when rung turns OFF.',
    operandCount: 1,
    operands: [
      { name: 'd', description: 'Writable bit device to latch ON', role: 'BIT_WRITE', allowedDevices: BIT_WRITE_DEVICES },
    ],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Sets target bit to 1 while rung is TRUE; requires RST to clear.',
    deviceRestrictions: ['Cannot target X inputs, constants, or read-only SM relays (such as SM402).'],
    universalMapping: {
      elementKind: 'coil',
      coilType: 'SET',
      mappingNotes: 'Maps to universal SET coil.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: SET',
  },
  RST: {
    mnemonic: 'RST',
    group: 'BIT_OPERATION',
    description: 'Resets a bit device OFF, resets a timer/counter (coil + current value), or clears a word register to 0.',
    operandCount: 1,
    operands: [
      { name: 'd', description: 'Bit device, Timer, Counter, or Word register to reset', role: 'BIT_OR_WORD_RESET', allowedDevices: RESET_DEVICES },
    ],
    dataWidth: 'MIXED',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Clears bit device to 0, resets T/C current value and completion bit to 0, or clears D/W/R/Z register to 0.',
    deviceRestrictions: ['Cannot target X inputs, constants (K/H), or read-only SM flags.'],
    universalMapping: {
      elementKind: 'coil',
      coilType: 'RESET',
      mappingNotes: 'Maps to universal RESET coil or timer/counter reset instruction.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: RST',
  },
  INV: {
    mnemonic: 'INV',
    group: 'BASIC_LOGIC',
    description: 'Inverts the current logical power-flow result on the rung.',
    operandCount: 0,
    operands: [],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Flips active rung logic state (TRUE -> FALSE, FALSE -> TRUE). Cannot be placed directly at the left bus.',
    deviceRestrictions: ['Takes 0 operands; must follow at least one input contact or logic block.'],
    universalMapping: {
      elementKind: 'coil',
      coilType: 'NEGATED',
      mappingNotes: 'Used alongside OUT to emulate universal NEGATED coil (INV + OUT d).',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: INV',
  },
  LDP: {
    mnemonic: 'LDP',
    group: 'BASIC_LOGIC',
    description: 'Starts a rung or branch with a rising-edge (OFF->ON) pulse contact.',
    operandCount: 1,
    operands: [
      { name: 'd', description: 'Bit device sampled on rising edge', role: 'BIT_READ', allowedDevices: BIT_READ_DEVICES },
    ],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Conducts for 1 scan when target bit transitions from OFF to ON.',
    deviceRestrictions: ['Bit devices only.'],
    universalMapping: {
      elementKind: 'contact',
      contactType: 'POSITIVE_EDGE',
      mappingNotes: 'Maps to first POSITIVE_EDGE contact on rung or branch.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: LDP',
  },
  LDF: {
    mnemonic: 'LDF',
    group: 'BASIC_LOGIC',
    description: 'Starts a rung or branch with a falling-edge (ON->OFF) pulse contact.',
    operandCount: 1,
    operands: [
      { name: 'd', description: 'Bit device sampled on falling edge', role: 'BIT_READ', allowedDevices: BIT_READ_DEVICES },
    ],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Conducts for 1 scan when target bit transitions from ON to OFF.',
    deviceRestrictions: ['Bit devices only.'],
    universalMapping: {
      elementKind: 'contact',
      contactType: 'NEGATIVE_EDGE',
      mappingNotes: 'Maps to first NEGATIVE_EDGE contact on rung or branch.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: LDF',
  },
  ANDP: {
    mnemonic: 'ANDP',
    group: 'BASIC_LOGIC',
    description: 'Series rising-edge (OFF->ON) pulse contact.',
    operandCount: 1,
    operands: [
      { name: 'd', description: 'Bit device sampled on rising edge', role: 'BIT_READ', allowedDevices: BIT_READ_DEVICES },
    ],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Logical AND with 1-scan rising edge of bit device.',
    deviceRestrictions: ['Bit devices only.'],
    universalMapping: {
      elementKind: 'contact',
      contactType: 'POSITIVE_EDGE',
      mappingNotes: 'Maps to series POSITIVE_EDGE contact.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: ANDP',
  },
  ANDF: {
    mnemonic: 'ANDF',
    group: 'BASIC_LOGIC',
    description: 'Series falling-edge (ON->OFF) pulse contact.',
    operandCount: 1,
    operands: [
      { name: 'd', description: 'Bit device sampled on falling edge', role: 'BIT_READ', allowedDevices: BIT_READ_DEVICES },
    ],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Logical AND with 1-scan falling edge of bit device.',
    deviceRestrictions: ['Bit devices only.'],
    universalMapping: {
      elementKind: 'contact',
      contactType: 'NEGATIVE_EDGE',
      mappingNotes: 'Maps to series NEGATIVE_EDGE contact.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: ANDF',
  },
  ORP: {
    mnemonic: 'ORP',
    group: 'BASIC_LOGIC',
    description: 'Parallel rising-edge (OFF->ON) pulse contact.',
    operandCount: 1,
    operands: [
      { name: 'd', description: 'Bit device sampled on rising edge', role: 'BIT_READ', allowedDevices: BIT_READ_DEVICES },
    ],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Logical OR with 1-scan rising edge of bit device.',
    deviceRestrictions: ['Bit devices only.'],
    universalMapping: {
      elementKind: 'contact',
      contactType: 'POSITIVE_EDGE',
      mappingNotes: 'Maps to single-element parallel POSITIVE_EDGE branch.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: ORP',
  },
  ORF: {
    mnemonic: 'ORF',
    group: 'BASIC_LOGIC',
    description: 'Parallel falling-edge (ON->OFF) pulse contact.',
    operandCount: 1,
    operands: [
      { name: 'd', description: 'Bit device sampled on falling edge', role: 'BIT_READ', allowedDevices: BIT_READ_DEVICES },
    ],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Logical OR with 1-scan falling edge of bit device.',
    deviceRestrictions: ['Bit devices only.'],
    universalMapping: {
      elementKind: 'contact',
      contactType: 'NEGATIVE_EDGE',
      mappingNotes: 'Maps to single-element parallel NEGATIVE_EDGE branch.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: ORF',
  },

  // ---------------- TIMERS ----------------
  'OUT_T': {
    mnemonic: 'OUT T',
    aliases: ['TON', 'OUT_T', 'TIMER'],
    group: 'TIMER',
    description: 'Drives a 16-bit FX5U low-speed timer coil (default 100ms timebase; e.g., OUT T0 K50 = 5.0s).',
    operandCount: 2,
    operands: [
      { name: 'T', description: 'Timer device (T0–T511 default)', role: 'TIMER_DEVICE', allowedDevices: ['T'] },
      { name: 'PT', description: 'Preset time value (K0–K32767 or word device)', role: 'CONSTANT_OR_WORD', allowedDevices: WORD_READ_DEVICES, minConstant: 0, maxConstant: 32767 },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'While rung input is ON, timer increments toward preset PT. When elapsed >= PT, completion contact T<n> turns ON. When rung turns OFF, elapsed value resets to 0.',
    deviceRestrictions: [
      'First operand must be a T device.',
      'Constant preset must be non-negative (K0–K32767); negative presets are invalid.',
      'Timebase (default 100ms for OUT T; 10ms/1ms via OUTH T) is configured in GX Works3 CPU Parameters.',
    ],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'TIMER',
      universalOpcode: 'TON',
      mappingNotes: 'Maps universal TON instruction to Mitsubishi OUT T<n> <PT>.',
    },
    documentationRef: 'JY997D55701 — Output Instructions: OUT T',
  },
  'RST_T': {
    mnemonic: 'RST T',
    aliases: ['RST_T'],
    group: 'TIMER',
    description: 'Resets a timer device coil and clears its current elapsed value to 0.',
    operandCount: 1,
    operands: [
      { name: 'T', description: 'Timer device to reset', role: 'TIMER_DEVICE', allowedDevices: ['T'] },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Clears current value of T<n> to 0 and turns its completion contact OFF.',
    deviceRestrictions: ['Target must be a valid T device.'],
    universalMapping: {
      elementKind: 'coil',
      coilType: 'RESET',
      mappingNotes: 'Maps universal RESET coil targeting a T device to RST T<n>.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: RST (Timer)',
  },

  // ---------------- COUNTERS ----------------
  'OUT_C': {
    mnemonic: 'OUT C',
    aliases: ['CTU', 'OUT_C', 'COUNTER'],
    group: 'COUNTER',
    description: 'Drives a 16-bit FX5U up counter coil (e.g., OUT C0 K10). Increments on OFF->ON transitions.',
    operandCount: 2,
    operands: [
      { name: 'C', description: '16-bit Counter device (C0–C255 default)', role: 'COUNTER_DEVICE', allowedDevices: ['C'] },
      { name: 'PV', description: 'Preset count (K1–K32767 or word device)', role: 'CONSTANT_OR_WORD', allowedDevices: WORD_READ_DEVICES, minConstant: 1, maxConstant: 32767 },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Increments C<n> on each rising edge of the rung condition. When current count >= PV, completion contact C<n> latches ON until reset with RST C<n>.',
    deviceRestrictions: [
      'First operand must be a C device (C0–C255 default).',
      'Constant preset should be K1–K32767; K0 or negative presets are invalid/improper for counting.',
      'Requires RST C<n> to clear count and completion contact.',
    ],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'COUNTER',
      universalOpcode: 'CTU',
      mappingNotes: 'Maps universal CTU instruction to Mitsubishi OUT C<n> <PV>.',
    },
    documentationRef: 'JY997D55701 — Output Instructions: OUT C',
  },
  'RST_C': {
    mnemonic: 'RST C',
    aliases: ['RST_C'],
    group: 'COUNTER',
    description: 'Resets a 16-bit counter current count to 0 and turns off its completion contact.',
    operandCount: 1,
    operands: [
      { name: 'C', description: 'Counter device to reset', role: 'COUNTER_DEVICE', allowedDevices: ['C'] },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Clears counter current value to 0 and resets completion contact C<n> OFF.',
    deviceRestrictions: ['Target must be a valid C device.'],
    universalMapping: {
      elementKind: 'coil',
      coilType: 'RESET',
      mappingNotes: 'Maps universal RESET coil targeting a C device to RST C<n>.',
    },
    documentationRef: 'JY997D55701 — Basic Instructions: RST (Counter)',
  },

  // ---------------- DATA OPERATIONS ----------------
  MOV: {
    mnemonic: 'MOV',
    group: 'DATA_OPERATION',
    description: 'Transfers 16-bit data from source (s) to writable destination word (d).',
    operandCount: 2,
    operands: [
      { name: 's', description: '16-bit source word or constant', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 'd', description: '16-bit writable destination word', role: 'WORD_WRITE', allowedDevices: WORD_WRITE_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Copies 16-bit value of (s) into (d) when rung is TRUE. Source (s) is unchanged.',
    deviceRestrictions: ['Destination (d) must be a writable word device (D, W, R, Z); constants K/H are prohibited as destination.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'MOVE',
      universalOpcode: 'MOV',
      mappingNotes: 'Direct 1:1 mapping with universal MOV instruction.',
    },
    documentationRef: 'JY997D55701 — Data Transfer Instructions: MOV',
  },
  DMOV: {
    mnemonic: 'DMOV',
    group: 'DATA_OPERATION',
    description: 'Transfers 32-bit double-word data from (s, s+1) or 32-bit constant into (d, d+1).',
    operandCount: 2,
    operands: [
      { name: 's', description: '32-bit source word pair or constant', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES, registerFootprint: 2 },
      { name: 'd', description: '32-bit writable destination pair (d, d+1)', role: 'WORD_WRITE', allowedDevices: WORD_WRITE_DEVICES, registerFootprint: 2 },
    ],
    dataWidth: '32-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Copies 32-bit value into two consecutive 16-bit registers (d low word, d+1 high word).',
    deviceRestrictions: ['Occupies both d and d+1; ensure d+1 does not exceed register range or collide with unrelated variables.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'MOVE',
      universalOpcode: 'DMOV',
      mappingNotes: 'Maps to 32-bit universal MOVE instruction.',
    },
    documentationRef: 'JY997D55701 — Data Transfer Instructions: DMOV',
  },
  FMOV: {
    mnemonic: 'FMOV',
    group: 'DATA_OPERATION',
    description: 'Fill-moves a single 16-bit source value (s) into (n) consecutive word registers starting at (d).',
    operandCount: 3,
    operands: [
      { name: 's', description: '16-bit source value or constant', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 'd', description: 'Starting destination word device', role: 'WORD_WRITE', allowedDevices: WORD_WRITE_DEVICES },
      { name: 'n', description: 'Number of consecutive words to fill (1..32767)', role: 'CONSTANT_OR_WORD', allowedDevices: WORD_READ_DEVICES, minConstant: 1, maxConstant: 32767 },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Writes (s) into d, d+1, ..., d+(n-1).',
    deviceRestrictions: ['Count (n) must be >= 1 and d+(n-1) must remain inside the destination family range.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'MOVE',
      universalOpcode: 'FMOV',
      mappingNotes: 'Maps to universal MOVE instruction with opcode FMOV.',
    },
    documentationRef: 'JY997D55701 — Data Transfer Instructions: FMOV',
  },
  BMOV: {
    mnemonic: 'BMOV',
    group: 'DATA_OPERATION',
    description: 'Block-moves (n) consecutive 16-bit words from source block (s) to destination block (d).',
    operandCount: 3,
    operands: [
      { name: 's', description: 'Starting source word device (non-constant)', role: 'WORD_READ', allowedDevices: WORD_DEVICE_ONLY },
      { name: 'd', description: 'Starting destination word device', role: 'WORD_WRITE', allowedDevices: WORD_WRITE_DEVICES },
      { name: 'n', description: 'Number of words to copy (1..32767)', role: 'CONSTANT_OR_WORD', allowedDevices: WORD_READ_DEVICES, minConstant: 1, maxConstant: 32767 },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Transfers n consecutive 16-bit words from s..s+(n-1) to d..d+(n-1).',
    deviceRestrictions: ['Source (s) must be a word device (constants K/H cannot be block-moved). Count (n) must be >= 1.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'MOVE',
      universalOpcode: 'BMOV',
      mappingNotes: 'Maps to universal MOVE instruction with opcode BMOV.',
    },
    documentationRef: 'JY997D55701 — Data Transfer Instructions: BMOV',
  },
  XCH: {
    mnemonic: 'XCH',
    group: 'DATA_OPERATION',
    description: 'Exchanges the 16-bit contents of two writable word devices (d1) and (d2).',
    operandCount: 2,
    operands: [
      { name: 'd1', description: 'First writable 16-bit word device', role: 'WORD_WRITE', allowedDevices: WORD_WRITE_DEVICES },
      { name: 'd2', description: 'Second writable 16-bit word device', role: 'WORD_WRITE', allowedDevices: WORD_WRITE_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Swaps 16-bit values stored in d1 and d2 when rung is TRUE (use pulsed XCHP for single-scan swap).',
    deviceRestrictions: ['Both d1 and d2 must be writable word devices (constants K/H prohibited).'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'MOVE',
      universalOpcode: 'XCH',
      mappingNotes: 'Maps to universal MOVE instruction with opcode XCH.',
    },
    documentationRef: 'JY997D55701 — Data Transfer Instructions: XCH',
  },

  // ---------------- ARITHMETIC ----------------
  ADD: {
    mnemonic: 'ADD',
    aliases: ['+'],
    group: 'ARITHMETIC',
    description: 'Signed 16-bit binary addition: d = s1 + s2 (FX5U `+ s1 s2 d`).',
    operandCount: 3,
    minOperands: 2,
    maxOperands: 3,
    operands: [
      { name: 's1', description: 'Augend (16-bit word or constant)', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Addend (16-bit word or constant)', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 'd', description: '16-bit signed sum destination', role: 'WORD_WRITE', allowedDevices: WORD_WRITE_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Computes signed 16-bit s1 + s2 -> d (updates carry/zero flags SM8020/SM8022). In GX Works3 IL, mnemonic is `+` (or ADD).',
    deviceRestrictions: ['Destination (d) must be a writable word device. Signed 16-bit range is -32768..32767.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'ARITHMETIC',
      universalOpcode: 'ADD',
      mappingNotes: 'Maps universal ADD to FX5U 16-bit binary addition (`+` / ADD).',
    },
    documentationRef: 'JY997D55701 — Arithmetic Operation Instructions: + (ADD)',
  },
  SUB: {
    mnemonic: 'SUB',
    aliases: ['-'],
    group: 'ARITHMETIC',
    description: 'Signed 16-bit binary subtraction: d = s1 - s2 (FX5U `- s1 s2 d`).',
    operandCount: 3,
    minOperands: 2,
    maxOperands: 3,
    operands: [
      { name: 's1', description: 'Minuend (16-bit word or constant)', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Subtrahend (16-bit word or constant)', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 'd', description: '16-bit signed difference destination', role: 'WORD_WRITE', allowedDevices: WORD_WRITE_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Computes signed 16-bit s1 - s2 -> d. In GX Works3 IL, mnemonic is `-` (or SUB).',
    deviceRestrictions: ['Destination (d) must be a writable word device.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'ARITHMETIC',
      universalOpcode: 'SUB',
      mappingNotes: 'Maps universal SUB to FX5U 16-bit binary subtraction (`-` / SUB).',
    },
    documentationRef: 'JY997D55701 — Arithmetic Operation Instructions: - (SUB)',
  },
  MUL: {
    mnemonic: 'MUL',
    aliases: ['*'],
    group: 'ARITHMETIC',
    description: 'Signed 16-bit binary multiplication storing a 32-bit product in (d, d+1) (FX5U `* s1 s2 d`).',
    operandCount: 3,
    operands: [
      { name: 's1', description: 'Multiplicand (16-bit word or constant)', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Multiplier (16-bit word or constant)', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 'd', description: '32-bit product destination pair (d low, d+1 high)', role: 'WORD_WRITE', allowedDevices: WORD_WRITE_DEVICES, registerFootprint: 2 },
    ],
    dataWidth: '32-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Multiplies two 16-bit signed integers and writes a 32-bit signed product into consecutive words (d) and (d+1).',
    deviceRestrictions: ['Destination occupies TWO consecutive 16-bit registers: d (lower 16 bits) and d+1 (upper 16 bits).'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'ARITHMETIC',
      universalOpcode: 'MUL',
      mappingNotes: 'Maps universal MUL to FX5U `*` (32-bit product footprint d..d+1).',
    },
    documentationRef: 'JY997D55701 — Arithmetic Operation Instructions: * (MUL)',
  },
  DIV: {
    mnemonic: 'DIV',
    aliases: ['/'],
    group: 'ARITHMETIC',
    description: 'Signed 16-bit binary division storing 16-bit quotient in (d) and 16-bit remainder in (d+1) (FX5U `/ s1 s2 d`).',
    operandCount: 3,
    operands: [
      { name: 's1', description: 'Dividend (16-bit word or constant)', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Divisor (16-bit word or non-zero constant)', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 'd', description: 'Destination pair: d = quotient, d+1 = remainder', role: 'WORD_WRITE', allowedDevices: WORD_WRITE_DEVICES, registerFootprint: 2 },
    ],
    dataWidth: '32-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Divides signed 16-bit s1 by s2, storing quotient in d and remainder in d+1. Division by zero triggers an FX5U operation error (SM0/SD0).',
    deviceRestrictions: [
      'Divisor (s2) MUST NOT be zero — guard register divisors with a non-zero comparison (`AND<> s2 K0` or `LD<> s2 K0`).',
      'Destination occupies TWO consecutive 16-bit registers: d (quotient) and d+1 (remainder).',
    ],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'ARITHMETIC',
      universalOpcode: 'DIV',
      mappingNotes: 'Maps universal DIV to FX5U `/` with mandatory division-by-zero engineering guard.',
    },
    documentationRef: 'JY997D55701 — Arithmetic Operation Instructions: / (DIV)',
  },
  INC: {
    mnemonic: 'INC',
    aliases: ['INCP'],
    group: 'ARITHMETIC',
    description: 'Increments a 16-bit signed word device (d) by 1.',
    operandCount: 1,
    operands: [
      { name: 'd', description: '16-bit writable word device to increment', role: 'WORD_WRITE', allowedDevices: WORD_WRITE_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Adds 1 to (d) every scan the rung is TRUE (use rising-edge contact or INCP for single increment per event).',
    deviceRestrictions: ['Destination (d) must be a writable word device.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'ARITHMETIC',
      universalOpcode: 'INC',
      mappingNotes: 'Maps universal INC to FX5U INC (or INCP for edge-triggered execution).',
    },
    documentationRef: 'JY997D55701 — Increment/Decrement Instructions: INC',
  },
  DEC: {
    mnemonic: 'DEC',
    aliases: ['DECP'],
    group: 'ARITHMETIC',
    description: 'Decrements a 16-bit signed word device (d) by 1.',
    operandCount: 1,
    operands: [
      { name: 'd', description: '16-bit writable word device to decrement', role: 'WORD_WRITE', allowedDevices: WORD_WRITE_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Subtracts 1 from (d) every scan the rung is TRUE (use rising-edge contact or DECP for single decrement per event).',
    deviceRestrictions: ['Destination (d) must be a writable word device.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'ARITHMETIC',
      universalOpcode: 'DEC',
      mappingNotes: 'Maps universal DEC to FX5U DEC (or DECP for edge-triggered execution).',
    },
    documentationRef: 'JY997D55701 — Increment/Decrement Instructions: DEC',
  },

  // ---------------- COMPARISON ----------------
  'LD=': {
    mnemonic: 'LD=',
    aliases: ['CMP_EQ', 'EQ'],
    group: 'COMPARISON',
    description: 'Starts rung/branch with 16-bit signed equality comparison (s1 = s2).',
    operandCount: 2,
    operands: [
      { name: 's1', description: 'First 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Second 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Conducts when signed 16-bit s1 == s2.',
    deviceRestrictions: ['Both operands must be 16-bit word devices or constants.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'COMPARE',
      universalOpcode: 'LD=',
      mappingNotes: 'Maps to universal COMPARE instruction at rung/branch start.',
    },
    documentationRef: 'JY997D55701 — Comparison Operation Instructions: LD=',
  },
  'LD>': {
    mnemonic: 'LD>',
    aliases: ['CMP_GT', 'GT'],
    group: 'COMPARISON',
    description: 'Starts rung/branch with 16-bit signed greater-than comparison (s1 > s2).',
    operandCount: 2,
    operands: [
      { name: 's1', description: 'First 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Second 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Conducts when signed 16-bit s1 > s2.',
    deviceRestrictions: ['Word devices or constants only.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'COMPARE',
      universalOpcode: 'LD>',
      mappingNotes: 'Maps to universal COMPARE instruction (GT).',
    },
    documentationRef: 'JY997D55701 — Comparison Operation Instructions: LD>',
  },
  'LD<': {
    mnemonic: 'LD<',
    aliases: ['CMP_LT', 'LT'],
    group: 'COMPARISON',
    description: 'Starts rung/branch with 16-bit signed less-than comparison (s1 < s2).',
    operandCount: 2,
    operands: [
      { name: 's1', description: 'First 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Second 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Conducts when signed 16-bit s1 < s2.',
    deviceRestrictions: ['Word devices or constants only.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'COMPARE',
      universalOpcode: 'LD<',
      mappingNotes: 'Maps to universal COMPARE instruction (LT).',
    },
    documentationRef: 'JY997D55701 — Comparison Operation Instructions: LD<',
  },
  'AND=': {
    mnemonic: 'AND=',
    group: 'COMPARISON',
    description: 'Series 16-bit signed equality comparison (s1 = s2).',
    operandCount: 2,
    operands: [
      { name: 's1', description: 'First 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Second 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Logical AND with (s1 == s2).',
    deviceRestrictions: ['Word devices or constants only.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'COMPARE',
      universalOpcode: 'AND=',
      mappingNotes: 'Maps to series universal COMPARE (EQ).',
    },
    documentationRef: 'JY997D55701 — Comparison Operation Instructions: AND=',
  },
  'AND>': {
    mnemonic: 'AND>',
    group: 'COMPARISON',
    description: 'Series 16-bit signed greater-than comparison (s1 > s2).',
    operandCount: 2,
    operands: [
      { name: 's1', description: 'First 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Second 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Logical AND with (s1 > s2).',
    deviceRestrictions: ['Word devices or constants only.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'COMPARE',
      universalOpcode: 'AND>',
      mappingNotes: 'Maps to series universal COMPARE (GT).',
    },
    documentationRef: 'JY997D55701 — Comparison Operation Instructions: AND>',
  },
  'AND<': {
    mnemonic: 'AND<',
    group: 'COMPARISON',
    description: 'Series 16-bit signed less-than comparison (s1 < s2).',
    operandCount: 2,
    operands: [
      { name: 's1', description: 'First 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Second 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Logical AND with (s1 < s2).',
    deviceRestrictions: ['Word devices or constants only.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'COMPARE',
      universalOpcode: 'AND<',
      mappingNotes: 'Maps to series universal COMPARE (LT).',
    },
    documentationRef: 'JY997D55701 — Comparison Operation Instructions: AND<',
  },
  'OR=': {
    mnemonic: 'OR=',
    group: 'COMPARISON',
    description: 'Parallel 16-bit signed equality comparison (s1 = s2).',
    operandCount: 2,
    operands: [
      { name: 's1', description: 'First 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Second 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Logical OR with (s1 == s2).',
    deviceRestrictions: ['Word devices or constants only.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'COMPARE',
      universalOpcode: 'OR=',
      mappingNotes: 'Maps to parallel universal COMPARE (EQ).',
    },
    documentationRef: 'JY997D55701 — Comparison Operation Instructions: OR=',
  },
  'OR>': {
    mnemonic: 'OR>',
    group: 'COMPARISON',
    description: 'Parallel 16-bit signed greater-than comparison (s1 > s2).',
    operandCount: 2,
    operands: [
      { name: 's1', description: 'First 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Second 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Logical OR with (s1 > s2).',
    deviceRestrictions: ['Word devices or constants only.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'COMPARE',
      universalOpcode: 'OR>',
      mappingNotes: 'Maps to parallel universal COMPARE (GT).',
    },
    documentationRef: 'JY997D55701 — Comparison Operation Instructions: OR>',
  },
  'OR<': {
    mnemonic: 'OR<',
    group: 'COMPARISON',
    description: 'Parallel 16-bit signed less-than comparison (s1 < s2).',
    operandCount: 2,
    operands: [
      { name: 's1', description: 'First 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Second 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Logical OR with (s1 < s2).',
    deviceRestrictions: ['Word devices or constants only.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'COMPARE',
      universalOpcode: 'OR<',
      mappingNotes: 'Maps to parallel universal COMPARE (LT).',
    },
    documentationRef: 'JY997D55701 — Comparison Operation Instructions: OR<',
  },
  // Documented companion comparisons needed for >=, <=, <> (e.g., division-by-zero guard and capacity checks)
  'LD>=': {
    mnemonic: 'LD>=',
    aliases: ['CMP_GE', 'GE'],
    group: 'COMPARISON',
    description: 'Starts rung/branch with 16-bit signed greater-than-or-equal comparison (s1 >= s2).',
    operandCount: 2,
    operands: [
      { name: 's1', description: 'First 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Second 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Conducts when signed 16-bit s1 >= s2.',
    deviceRestrictions: ['Word devices or constants only.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'COMPARE',
      universalOpcode: 'LD>=',
      mappingNotes: 'Maps to universal COMPARE (GE).',
    },
    documentationRef: 'JY997D55701 — Comparison Operation Instructions: LD>=',
  },
  'AND>=': {
    mnemonic: 'AND>=',
    group: 'COMPARISON',
    description: 'Series 16-bit signed greater-than-or-equal comparison (s1 >= s2).',
    operandCount: 2,
    operands: [
      { name: 's1', description: 'First 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Second 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Logical AND with (s1 >= s2).',
    deviceRestrictions: ['Word devices or constants only.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'COMPARE',
      universalOpcode: 'AND>=',
      mappingNotes: 'Maps to series universal COMPARE (GE).',
    },
    documentationRef: 'JY997D55701 — Comparison Operation Instructions: AND>=',
  },
  'LD<>': {
    mnemonic: 'LD<>',
    aliases: ['CMP_NE', 'NE'],
    group: 'COMPARISON',
    description: 'Starts rung/branch with 16-bit signed not-equal comparison (s1 <> s2).',
    operandCount: 2,
    operands: [
      { name: 's1', description: 'First 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Second 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Conducts when signed 16-bit s1 != s2 (commonly used to guard against division by zero).',
    deviceRestrictions: ['Word devices or constants only.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'COMPARE',
      universalOpcode: 'LD<>',
      mappingNotes: 'Maps to universal COMPARE (NE).',
    },
    documentationRef: 'JY997D55701 — Comparison Operation Instructions: LD<>',
  },
  'AND<>': {
    mnemonic: 'AND<>',
    group: 'COMPARISON',
    description: 'Series 16-bit signed not-equal comparison (s1 <> s2).',
    operandCount: 2,
    operands: [
      { name: 's1', description: 'First 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
      { name: 's2', description: 'Second 16-bit value/device', role: 'WORD_READ', allowedDevices: WORD_READ_DEVICES },
    ],
    dataWidth: '16-BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Logical AND with (s1 != s2). Standard FX5U interlock before DIV instruction.',
    deviceRestrictions: ['Word devices or constants only.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'COMPARE',
      universalOpcode: 'AND<>',
      mappingNotes: 'Maps to series universal COMPARE (NE).',
    },
    documentationRef: 'JY997D55701 — Comparison Operation Instructions: AND<>',
  },

  // ---------------- BIT SHIFT OPERATIONS ----------------
  SFTL: {
    mnemonic: 'SFTL',
    aliases: ['SFTLP'],
    group: 'BIT_OPERATION',
    description: 'Bit shift left: shifts n1-bit register starting at (d) left by n2 bits, feeding in n2 source bits from (s).',
    operandCount: 4,
    operands: [
      { name: 's', description: 'Source bit device head', role: 'BIT_READ', allowedDevices: BIT_READ_DEVICES },
      { name: 'd', description: 'Destination bit shift register head', role: 'BIT_WRITE', allowedDevices: ['Y', 'M', 'L', 'B'] },
      { name: 'n1', description: 'Shift register bit length (K1..K1024)', role: 'CONSTANT_OR_WORD', allowedDevices: ['K', 'H'], minConstant: 1, maxConstant: 1024 },
      { name: 'n2', description: 'Number of bits shifted per execution (K1..n1)', role: 'CONSTANT_OR_WORD', allowedDevices: ['K', 'H'], minConstant: 1, maxConstant: 1024 },
    ],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Shifts bit array d..d+(n1-1) toward higher addresses by n2 bits; source bits s..s+(n2-1) fill lower bits.',
    deviceRestrictions: ['n2 must be <= n1, and both n1 and n2 must be >= 1. Use pulsed SFTLP or edge contact to shift once per event.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'SHIFT',
      universalOpcode: 'SFTL',
      mappingNotes: 'Maps universal SHIFT (SFTL) to Mitsubishi SFTL.',
    },
    documentationRef: 'JY997D55701 — Shift Instructions: SFTL',
  },
  SFTR: {
    mnemonic: 'SFTR',
    aliases: ['SFTRP'],
    group: 'BIT_OPERATION',
    description: 'Bit shift right: shifts n1-bit register starting at (d) right by n2 bits, feeding in n2 source bits from (s).',
    operandCount: 4,
    operands: [
      { name: 's', description: 'Source bit device head', role: 'BIT_READ', allowedDevices: BIT_READ_DEVICES },
      { name: 'd', description: 'Destination bit shift register head', role: 'BIT_WRITE', allowedDevices: ['Y', 'M', 'L', 'B'] },
      { name: 'n1', description: 'Shift register bit length (K1..K1024)', role: 'CONSTANT_OR_WORD', allowedDevices: ['K', 'H'], minConstant: 1, maxConstant: 1024 },
      { name: 'n2', description: 'Number of bits shifted per execution (K1..n1)', role: 'CONSTANT_OR_WORD', allowedDevices: ['K', 'H'], minConstant: 1, maxConstant: 1024 },
    ],
    dataWidth: 'BIT',
    supportedCpuFamily: 'MELSEC iQ-F FX5U / FX5UC',
    executionBehavior: 'Shifts bit array d..d+(n1-1) toward lower addresses by n2 bits; source bits s..s+(n2-1) enter upper bits.',
    deviceRestrictions: ['n2 must be <= n1, and both n1 and n2 must be >= 1.'],
    universalMapping: {
      elementKind: 'instruction',
      instructionCategory: 'SHIFT',
      universalOpcode: 'SFTR',
      mappingNotes: 'Maps universal SHIFT (SFTR) to Mitsubishi SFTR.',
    },
    documentationRef: 'JY997D55701 — Shift Instructions: SFTR',
  },
};

export function listFX5UInstructions(): FX5UInstructionSpec[] {
  return Object.values(FX5U_INSTRUCTION_CATALOGUE);
}

export function findFX5UInstruction(rawOpcode: string): FX5UInstructionSpec | undefined {
  const normalized = rawOpcode.trim().toUpperCase();
  if (!normalized) return undefined;

  if (FX5U_INSTRUCTION_CATALOGUE[normalized]) {
    return FX5U_INSTRUCTION_CATALOGUE[normalized];
  }

  for (const spec of Object.values(FX5U_INSTRUCTION_CATALOGUE)) {
    if (spec.mnemonic.toUpperCase() === normalized) return spec;
    if (spec.aliases?.some((a) => a.toUpperCase() === normalized)) return spec;
  }

  // Handle pulsed variants (MOVP, ADDP, SUBP, MULP, DIVP, INCP, DECP, SFTLP, SFTRP)
  if (normalized.endsWith('P') && normalized.length > 2) {
    const base = normalized.slice(0, -1);
    const baseSpec = FX5U_INSTRUCTION_CATALOGUE[base];
    if (baseSpec && baseSpec.group !== 'BASIC_LOGIC' && baseSpec.group !== 'COMPARISON') {
      return baseSpec;
    }
  }

  return undefined;
}
