import type { PLCProject } from '../../../../packages/shared-types/src/index.ts';
import {
  addParallelBranchToRung,
  createCoil,
  createContact,
  createDeviceReference,
  createInstruction,
  createNetwork,
  createProgram,
  createProject,
  createRung,
} from '../../../../packages/ladder-core/src/index.ts';
import type { FX5UDemoProjectDescriptor } from '../../shared/types.ts';
import { parseFX5UDeviceAddress } from '../devices/index.ts';

const EDUCATIONAL_SAFETY_BANNER =
  'EDUCATIONAL MITSUBISHI FX5U EXAMPLE ONLY — NOT A CERTIFIED SAFETY CIRCUIT AND NOT VERIFIED IN OFFICIAL GX WORKS3.';

function fx5uDev(
  address: string,
  symbol: string,
  description: string
) {
  const parsed = parseFX5UDeviceAddress(address);
  return createDeviceReference({
    manufacturer: 'mitsubishi',
    deviceFamily: parsed.spec?.universalFamily ?? 'MEMORY_AREA',
    address: parsed.valid ? parsed.normalized : address,
    dataType: parsed.spec?.defaultDataType ?? 'BOOL',
    symbol,
    description,
    metadata: {
      cpuSeries: 'MELSEC iQ-F FX5U',
      targetSoftware: 'GX Works3',
    },
  });
}

/**
 * Example A: Motor Start/Stop Holding Circuit (FX5U)
 */
export function createFX5UMotorHoldingDemo(): PLCProject {
  const x0 = fx5uDev('X0', 'START_PB', 'Start Pushbutton (NO)');
  const x1 = fx5uDev('X1', 'STOP_PB', 'Stop Pushbutton (NC interlock)');
  const y0 = fx5uDev('Y0', 'MOTOR_RUN', 'Motor Starter Output Coil');
  const y1 = fx5uDev('Y1', 'RUN_LAMP', 'Motor Running Indicator Lamp');

  const startContact = createContact({
    id: 'fx5u_a_start',
    contactType: 'NO',
    device: x0,
    comment: 'Start pushbutton (X0)',
    manufacturerMetadata: { manufacturer: 'mitsubishi', nativeMnemonic: 'LD' },
  });
  const stopContact = createContact({
    id: 'fx5u_a_stop',
    contactType: 'NC',
    device: x1,
    comment: 'Stop pushbutton breaks seal-in latch (X1)',
    manufacturerMetadata: { manufacturer: 'mitsubishi', nativeMnemonic: 'ANI' },
  });
  const motorCoil = createCoil({
    id: 'fx5u_a_motor_out',
    coilType: 'NORMAL',
    device: y0,
    comment: 'Drives motor starter contactor (Y0)',
    manufacturerMetadata: { manufacturer: 'mitsubishi', nativeMnemonic: 'OUT' },
  });

  const rung1Base = createRung({
    id: 'fx5u_a_r1',
    rungNumber: 1,
    label: 'Motor Start/Stop Self-Holding Circuit',
    comment:
      'Pressing X0 energizes Y0 and latches via parallel holding contact Y0. Pressing X1 stops Y0. Educational example — hardwired safety relay required for machinery.',
    mainElements: [startContact, stopContact],
    outputInstructions: [motorCoil],
  });

  const holdContact = createContact({
    id: 'fx5u_a_hold',
    contactType: 'NO',
    device: y0,
    comment: 'Parallel seal-in holding contact (Y0)',
    manufacturerMetadata: { manufacturer: 'mitsubishi', nativeMnemonic: 'OR' },
  });

  const { rung: rung1 } = addParallelBranchToRung(rung1Base, {
    splitFromNodeId: rung1Base.connectivity.leftRailNodeId,
    mergeToNodeId: `node_${stopContact.id}`,
    branchElements: [holdContact],
    comment: 'Self-holding parallel latch branch',
  });

  const rung2 = createRung({
    id: 'fx5u_a_r2',
    rungNumber: 2,
    label: 'Motor Running Status Lamp',
    comment: 'Illuminates pilot lamp Y1 whenever motor output Y0 is energized.',
    mainElements: [
      createContact({
        id: 'fx5u_a_y0_ind',
        contactType: 'NO',
        device: y0,
        comment: 'Motor active feedback',
      }),
    ],
    outputInstructions: [
      createCoil({
        id: 'fx5u_a_y1_out',
        coilType: 'NORMAL',
        device: y1,
        comment: 'Green pilot lamp (Y1)',
      }),
    ],
  });

  return createProject({
    id: 'proj_fx5u_demo_motor',
    name: 'FX5U Demo A — Motor Start/Stop Holding Circuit',
    description:
      'Educational Mitsubishi FX5U motor start/stop latch using octal inputs (X0, X1) and outputs (Y0, Y1). Not a certified safety circuit.',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    firmwareVersion: 'Ver. 1.210+',
    programs: [
      createProgram({
        id: 'prog_fx5u_a',
        name: 'MAIN_MOTOR',
        description: 'Motor Start/Stop Holding Circuit',
        executionOrder: 1,
        networks: [
          createNetwork({
            id: 'net_fx5u_a',
            name: 'Motor_Start_Stop_Latch',
            description: 'FX5U basic seal-in motor control',
            executionOrder: 1,
            rungs: [rung1, rung2],
          }),
        ],
      }),
    ],
    projectSettings: { educationalSafetyBanner: EDUCATIONAL_SAFETY_BANNER },
  });
}

/**
 * Example B: Automatic Initialization using SM402 (First-Scan Pulse)
 */
export function createFX5UInitializationDemo(): PLCProject {
  const sm402 = fx5uDev(
    'SM402',
    'INIT_SCAN1',
    'After RUN, ON for 1 scan only (replaces FX3U M8002). Turns OFF automatically on scan 2.'
  );
  const m0 = fx5uDev('M0', 'SYS_READY', 'System Initialized & Ready Latch');
  const m10 = fx5uDev('M10', 'FAULT_LATCH', 'Startup Fault Flag Cleared on Scan 1');
  const d0 = fx5uDev('D0', 'SPEED_SP', 'Default Speed Setpoint Register');
  const d1 = fx5uDev('D1', 'BATCH_CNT', 'Startup Cycle Counter Register');
  const y0 = fx5uDev('Y0', 'READY_LAMP', 'System Ready Indicator Lamp');

  const rung1 = createRung({
    id: 'fx5u_b_r1',
    rungNumber: 1,
    label: 'First-Scan Register Initialization (SM402)',
    comment:
      'SM402 turns ON for ONLY the first scan after STOP->RUN (never stays continuously ON). Loads default setpoint K100 into D0 and clears D1 to K0.',
    mainElements: [
      createContact({
        id: 'fx5u_b_sm402_1',
        contactType: 'NO',
        device: sm402,
        comment: '1-scan initial pulse after RUN',
      }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'fx5u_b_mov_d0',
        category: 'MOVE',
        opcode: 'MOV',
        device: d0,
        operands: [
          { name: 's', direction: 'IN', reference: fx5uDev('K100', 'INIT_SP', 'Initial setpoint 100') },
          { name: 'd', direction: 'OUT', reference: d0 },
        ],
        comment: 'Load default setpoint K100 -> D0 on scan 1',
      }),
      createInstruction({
        id: 'fx5u_b_mov_d1',
        category: 'MOVE',
        opcode: 'MOV',
        device: d1,
        operands: [
          { name: 's', direction: 'IN', reference: fx5uDev('K0', 'ZERO', 'Constant 0') },
          { name: 'd', direction: 'OUT', reference: d1 },
        ],
        comment: 'Clear counter register D1 = 0 on scan 1',
      }),
    ],
  });

  const rung2 = createRung({
    id: 'fx5u_b_r2',
    rungNumber: 2,
    label: 'First-Scan Relay Reset & Ready Latch (SM402)',
    comment:
      'Uses SET M0 (latched) and RST M10 instead of a non-latched OUT coil because SM402 automatically turns OFF on scan 2.',
    mainElements: [
      createContact({
        id: 'fx5u_b_sm402_2',
        contactType: 'NO',
        device: sm402,
        comment: '1-scan initial pulse after RUN',
      }),
    ],
    outputInstructions: [
      createCoil({
        id: 'fx5u_b_rst_m10',
        coilType: 'RESET',
        device: m10,
        comment: 'Clear stale startup fault bit M10',
      }),
      createCoil({
        id: 'fx5u_b_set_m0',
        coilType: 'SET',
        device: m0,
        comment: 'Latch system ready bit M0 ON after scan 1 init',
      }),
    ],
  });

  const rung3 = createRung({
    id: 'fx5u_b_r3',
    rungNumber: 3,
    label: 'System Ready Lamp Output',
    comment: 'Because M0 was latched by SET on scan 1, Y0 stays energized on scan 2 and onward.',
    mainElements: [
      createContact({
        id: 'fx5u_b_m0_no',
        contactType: 'NO',
        device: m0,
        comment: 'Latched system ready state',
      }),
    ],
    outputInstructions: [
      createCoil({
        id: 'fx5u_b_y0_out',
        coilType: 'NORMAL',
        device: y0,
        comment: 'Ready lamp remains ON after initialization',
      }),
    ],
  });

  return createProject({
    id: 'proj_fx5u_demo_sm402',
    name: 'FX5U Demo B — Automatic Initialization (SM402)',
    description:
      'Demonstrates documented Mitsubishi FX5U SM402 initial-scan behavior (ON for scan 1 only after STOP->RUN) for register and relay initialization.',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    firmwareVersion: 'Ver. 1.210+',
    programs: [
      createProgram({
        id: 'prog_fx5u_b',
        name: 'MAIN_INIT',
        description: 'SM402 First-Scan Initialization',
        executionOrder: 1,
        networks: [
          createNetwork({
            id: 'net_fx5u_b',
            name: 'SM402_Initialization',
            description: 'One-scan startup register and flag initialization',
            executionOrder: 1,
            rungs: [rung1, rung2, rung3],
          }),
        ],
      }),
    ],
    projectSettings: { educationalSafetyBanner: EDUCATIONAL_SAFETY_BANNER },
  });
}

/**
 * Example C: Timer Example (OUT T0 K50 = 5.0 seconds at 100ms low-speed timebase)
 */
export function createFX5UTimerDemo(): PLCProject {
  const x0 = fx5uDev('X0', 'TMR_ENABLE', 'Timer Enable Selector Switch');
  const x1 = fx5uDev('X1', 'TMR_RESET', 'Manual Timer Reset Pushbutton');
  const t0 = fx5uDev('T0', 'DELAY_5S', '100ms Timer T0 (Preset K50 = 5.0s)');
  const y0 = fx5uDev('Y0', 'DONE_LAMP', '5-Second Delay Complete Output');

  const rung1 = createRung({
    id: 'fx5u_c_r1',
    rungNumber: 1,
    label: '5-Second On-Delay Timer (OUT T0 K50)',
    comment:
      'While X0 is ON, low-speed 100ms timer T0 accumulates to preset K50 (50 x 100ms = 5.0 seconds). Releasing X0 resets T0 automatically.',
    mainElements: [
      createContact({ id: 'fx5u_c_x0', contactType: 'NO', device: x0, comment: 'Timer enable input' }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'fx5u_c_t0',
        category: 'TIMER',
        opcode: 'TON',
        device: t0,
        operands: [
          { name: 'PT', direction: 'IN', reference: fx5uDev('K50', 'PRESET_5S', '50 x 100ms = 5.0s') },
        ],
        comment: 'FX5U OUT T0 K50 timer coil',
        manufacturerMetadata: { manufacturer: 'mitsubishi', nativeMnemonic: 'OUT T' },
      }),
    ],
  });

  const rung2 = createRung({
    id: 'fx5u_c_r2',
    rungNumber: 2,
    label: 'Timer Completion Contact Output',
    comment: 'Completion contact T0 closes once elapsed time reaches K50, energizing output Y0.',
    mainElements: [
      createContact({ id: 'fx5u_c_t0_no', contactType: 'NO', device: t0, comment: 'Timer T0 done contact' }),
    ],
    outputInstructions: [
      createCoil({ id: 'fx5u_c_y0', coilType: 'NORMAL', device: y0, comment: 'Delay elapsed output' }),
    ],
  });

  const rung3 = createRung({
    id: 'fx5u_c_r3',
    rungNumber: 3,
    label: 'Explicit Timer Reset (RST T0)',
    comment: 'Pressing X1 executes RST T0 to clear elapsed value and completion bit immediately.',
    mainElements: [
      createContact({ id: 'fx5u_c_x1', contactType: 'NO', device: x1, comment: 'Reset pushbutton' }),
    ],
    outputInstructions: [
      createCoil({ id: 'fx5u_c_rst_t0', coilType: 'RESET', device: t0, comment: 'Reset timer T0' }),
    ],
  });

  return createProject({
    id: 'proj_fx5u_demo_timer',
    name: 'FX5U Demo C — Timer Example (OUT T0 K50)',
    description:
      'Educational Mitsubishi FX5U 100ms timer demonstration with preset K50 (5.0s), completion contact T0, and explicit reset RST T0.',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    firmwareVersion: 'Ver. 1.210+',
    programs: [
      createProgram({
        id: 'prog_fx5u_c',
        name: 'MAIN_TIMER',
        description: 'FX5U Timer Demonstration',
        executionOrder: 1,
        networks: [
          createNetwork({
            id: 'net_fx5u_c',
            name: 'Timer_Delay_Control',
            description: 'OUT T0 K50 and completion contact',
            executionOrder: 1,
            rungs: [rung1, rung2, rung3],
          }),
        ],
      }),
    ],
    projectSettings: { educationalSafetyBanner: EDUCATIONAL_SAFETY_BANNER },
  });
}

/**
 * Example D: Counter Example (OUT C0 K10 + RST C0)
 */
export function createFX5UCounterDemo(): PLCProject {
  const x0 = fx5uDev('X0', 'PART_SENS', 'Photoelectric Part Pulse Sensor');
  const x1 = fx5uDev('X1', 'CNT_RESET', 'Batch Counter Reset Pushbutton');
  const c0 = fx5uDev('C0', 'BATCH_C0', '16-bit Up Counter C0 (Preset K10)');
  const y0 = fx5uDev('Y0', 'BATCH_FULL', 'Batch Complete Indicator Lamp');

  const rung1 = createRung({
    id: 'fx5u_d_r1',
    rungNumber: 1,
    label: '16-Bit Part Batch Counter (OUT C0 K10)',
    comment:
      'Each rising edge of part sensor X0 increments 16-bit counter C0. When current count reaches K10, completion contact C0 latches ON.',
    mainElements: [
      createContact({
        id: 'fx5u_d_x0_p',
        contactType: 'POSITIVE_EDGE',
        device: x0,
        comment: 'Rising-edge part detection (LDP X0)',
      }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'fx5u_d_c0',
        category: 'COUNTER',
        opcode: 'CTU',
        device: c0,
        operands: [
          { name: 'PV', direction: 'IN', reference: fx5uDev('K10', 'BATCH_SIZE', '10 parts per batch') },
        ],
        comment: 'FX5U OUT C0 K10 up counter',
        manufacturerMetadata: { manufacturer: 'mitsubishi', nativeMnemonic: 'OUT C' },
      }),
    ],
  });

  const rung2 = createRung({
    id: 'fx5u_d_r2',
    rungNumber: 2,
    label: 'Batch Complete Indicator',
    comment: 'Energizes Y0 when counter C0 reaches preset count K10.',
    mainElements: [
      createContact({ id: 'fx5u_d_c0_no', contactType: 'NO', device: c0, comment: 'Counter C0 done contact' }),
    ],
    outputInstructions: [
      createCoil({ id: 'fx5u_d_y0', coilType: 'NORMAL', device: y0, comment: 'Batch complete lamp' }),
    ],
  });

  const rung3 = createRung({
    id: 'fx5u_d_r3',
    rungNumber: 3,
    label: 'Counter Reset (RST C0)',
    comment: 'Pressing X1 clears C0 current count to 0 and resets completion contact C0.',
    mainElements: [
      createContact({ id: 'fx5u_d_x1', contactType: 'NO', device: x1, comment: 'Reset pushbutton' }),
    ],
    outputInstructions: [
      createCoil({ id: 'fx5u_d_rst_c0', coilType: 'RESET', device: c0, comment: 'Reset counter C0' }),
    ],
  });

  return createProject({
    id: 'proj_fx5u_demo_counter',
    name: 'FX5U Demo D — Counter Example (OUT C0 K10)',
    description:
      'Educational Mitsubishi FX5U 16-bit counter demonstration with rising-edge input, preset K10, completion indicator, and RST C0 reset.',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    firmwareVersion: 'Ver. 1.210+',
    programs: [
      createProgram({
        id: 'prog_fx5u_d',
        name: 'MAIN_COUNTER',
        description: 'FX5U Batch Counter Example',
        executionOrder: 1,
        networks: [
          createNetwork({
            id: 'net_fx5u_d',
            name: 'Batch_Counter_Control',
            description: 'OUT C0 K10 and RST C0',
            executionOrder: 1,
            rungs: [rung1, rung2, rung3],
          }),
        ],
      }),
    ],
    projectSettings: { educationalSafetyBanner: EDUCATIONAL_SAFETY_BANNER },
  });
}

/**
 * Example E: Arithmetic Calculator (ADD, SUB, MUL, DIV with Division-by-Zero Protection)
 */
export function createFX5UArithmeticCalculatorDemo(): PLCProject {
  const sm402 = fx5uDev('SM402', 'INIT_SCAN1', 'Initial 1-scan pulse loads sample operands');
  const x0 = fx5uDev('X0', 'CMD_ADD', 'Execute Addition (D0 + D1 -> D10)');
  const x1 = fx5uDev('X1', 'CMD_SUB', 'Execute Subtraction (D0 - D1 -> D12)');
  const x2 = fx5uDev('X2', 'CMD_MUL', 'Execute Multiplication (D0 * D1 -> D14..D15)');
  const x3 = fx5uDev('X3', 'CMD_DIV', 'Execute Division (D0 / D1 -> D16 Q, D17 R)');
  const d0 = fx5uDev('D0', 'OP_A', 'Operand A (16-bit signed)');
  const d1 = fx5uDev('D1', 'OP_B', 'Operand B / Divisor (16-bit signed)');
  const d10 = fx5uDev('D10', 'RES_ADD', 'Addition Sum Result');
  const d12 = fx5uDev('D12', 'RES_SUB', 'Subtraction Difference Result');
  const d14 = fx5uDev('D14', 'RES_MUL', '32-Bit Product Pair (D14 Low, D15 High)');
  const d16 = fx5uDev('D16', 'RES_DIV', 'Division Result Pair (D16 Quotient, D17 Remainder)');
  const y7 = fx5uDev('Y7', 'DIV0_ALM', 'Division-by-Zero Fault Indicator');

  const rung1 = createRung({
    id: 'fx5u_e_r1',
    rungNumber: 1,
    label: 'Initialize Sample Operands on Scan 1 (SM402)',
    comment: 'Loads D0 = K100 and D1 = K25 on the first scan after RUN using SM402.',
    mainElements: [
      createContact({ id: 'fx5u_e_sm402', contactType: 'NO', device: sm402, comment: 'Scan-1 init pulse' }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'fx5u_e_init_a',
        category: 'MOVE',
        opcode: 'MOV',
        device: d0,
        operands: [
          { name: 's', direction: 'IN', reference: fx5uDev('K100', 'VAL_100', 'Initial A = 100') },
          { name: 'd', direction: 'OUT', reference: d0 },
        ],
        comment: 'D0 := 100',
      }),
      createInstruction({
        id: 'fx5u_e_init_b',
        category: 'MOVE',
        opcode: 'MOV',
        device: d1,
        operands: [
          { name: 's', direction: 'IN', reference: fx5uDev('K25', 'VAL_25', 'Initial B = 25') },
          { name: 'd', direction: 'OUT', reference: d1 },
        ],
        comment: 'D1 := 25',
      }),
    ],
  });

  const rung2 = createRung({
    id: 'fx5u_e_r2',
    rungNumber: 2,
    label: '16-Bit Addition (ADD D0 D1 D10)',
    comment: 'Computes signed 16-bit D10 = D0 + D1 when X0 is pressed.',
    mainElements: [
      createContact({ id: 'fx5u_e_x0', contactType: 'NO', device: x0, comment: 'Add trigger' }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'fx5u_e_add',
        category: 'ARITHMETIC',
        opcode: 'ADD',
        device: d10,
        operands: [
          { name: 's1', direction: 'IN', reference: d0 },
          { name: 's2', direction: 'IN', reference: d1 },
          { name: 'd', direction: 'OUT', reference: d10 },
        ],
        comment: 'D10 = D0 + D1',
      }),
    ],
  });

  const rung3 = createRung({
    id: 'fx5u_e_r3',
    rungNumber: 3,
    label: '16-Bit Subtraction (SUB D0 D1 D12)',
    comment: 'Computes signed 16-bit D12 = D0 - D1 when X1 is pressed.',
    mainElements: [
      createContact({ id: 'fx5u_e_x1', contactType: 'NO', device: x1, comment: 'Subtract trigger' }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'fx5u_e_sub',
        category: 'ARITHMETIC',
        opcode: 'SUB',
        device: d12,
        operands: [
          { name: 's1', direction: 'IN', reference: d0 },
          { name: 's2', direction: 'IN', reference: d1 },
          { name: 'd', direction: 'OUT', reference: d12 },
        ],
        comment: 'D12 = D0 - D1',
      }),
    ],
  });

  const rung4 = createRung({
    id: 'fx5u_e_r4',
    rungNumber: 4,
    label: '16-Bit Multiplication -> 32-Bit Product (MUL D0 D1 D14)',
    comment: 'FX5U MUL writes a 32-bit signed product into consecutive words D14 (low) and D15 (high).',
    mainElements: [
      createContact({ id: 'fx5u_e_x2', contactType: 'NO', device: x2, comment: 'Multiply trigger' }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'fx5u_e_mul',
        category: 'ARITHMETIC',
        opcode: 'MUL',
        device: d14,
        operands: [
          { name: 's1', direction: 'IN', reference: d0 },
          { name: 's2', direction: 'IN', reference: d1 },
          { name: 'd', direction: 'OUT', reference: d14 },
        ],
        comment: '(D15, D14) = D0 * D1',
      }),
    ],
  });

  const rung5 = createRung({
    id: 'fx5u_e_r5',
    rungNumber: 5,
    label: 'Protected Division with Zero-Divisor Interlock (AND<> D1 K0 -> DIV)',
    comment:
      'Guards DIV with AND<> D1 K0 so division never executes when D1 = 0 (preventing FX5U CPU operation error SM0/SD0). Stores quotient in D16 and remainder in D17.',
    mainElements: [
      createContact({ id: 'fx5u_e_x3', contactType: 'NO', device: x3, comment: 'Divide trigger' }),
      createInstruction({
        id: 'fx5u_e_neq0',
        category: 'COMPARE',
        opcode: 'AND<>',
        device: d1,
        operands: [
          { name: 's1', direction: 'IN', reference: d1 },
          { name: 's2', direction: 'IN', reference: fx5uDev('K0', 'ZERO', 'Constant 0') },
        ],
        comment: 'Division-by-zero interlock (D1 <> 0)',
      }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'fx5u_e_div',
        category: 'ARITHMETIC',
        opcode: 'DIV',
        device: d16,
        operands: [
          { name: 's1', direction: 'IN', reference: d0 },
          { name: 's2', direction: 'IN', reference: d1 },
          { name: 'd', direction: 'OUT', reference: d16 },
        ],
        comment: 'D16 = quotient, D17 = remainder',
      }),
    ],
  });

  const rung6 = createRung({
    id: 'fx5u_e_r6',
    rungNumber: 6,
    label: 'Division-by-Zero Fault Indicator',
    comment: 'Energizes alarm lamp Y7 if division is requested while divisor D1 equals K0.',
    mainElements: [
      createContact({ id: 'fx5u_e_x3_alm', contactType: 'NO', device: x3, comment: 'Divide requested' }),
      createInstruction({
        id: 'fx5u_e_eq0',
        category: 'COMPARE',
        opcode: 'AND=',
        device: d1,
        operands: [
          { name: 's1', direction: 'IN', reference: d1 },
          { name: 's2', direction: 'IN', reference: fx5uDev('K0', 'ZERO', 'Constant 0') },
        ],
        comment: 'Divisor is zero (D1 = 0)',
      }),
    ],
    outputInstructions: [
      createCoil({ id: 'fx5u_e_y7', coilType: 'NORMAL', device: y7, comment: 'Division-by-zero fault lamp' }),
    ],
  });

  return createProject({
    id: 'proj_fx5u_demo_calc',
    name: 'FX5U Demo E — Arithmetic Calculator (Div-by-0 Guard)',
    description:
      'Educational Mitsubishi FX5U arithmetic calculator demonstrating ADD, SUB, MUL (32-bit D14/D15), and DIV (quotient D16, remainder D17) with mandatory zero-divisor protection.',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    firmwareVersion: 'Ver. 1.210+',
    programs: [
      createProgram({
        id: 'prog_fx5u_e',
        name: 'MAIN_CALC',
        description: 'FX5U Arithmetic Calculator',
        executionOrder: 1,
        networks: [
          createNetwork({
            id: 'net_fx5u_e',
            name: 'Arithmetic_Operations',
            description: 'ADD, SUB, MUL, guarded DIV',
            executionOrder: 1,
            rungs: [rung1, rung2, rung3, rung4, rung5, rung6],
          }),
        ],
      }),
    ],
    projectSettings: { educationalSafetyBanner: EDUCATIONAL_SAFETY_BANNER },
  });
}

/**
 * Example F: Automatic Parking System (Entry/Exit sensors, Vehicle Count, Capacity Comparison, Full & Available Indicators)
 */
export function createFX5UParkingSystemDemo(): PLCProject {
  const sm402 = fx5uDev('SM402', 'INIT_SCAN1', 'Initial 1-scan pulse loads lot capacity');
  const sm400 = fx5uDev('SM400', 'ALWAYS_ON', 'Always ON special relay for continuous calculation');
  const x0 = fx5uDev('X0', 'ENTRY_SENS', 'Entry Gate Vehicle Sensor (rising edge)');
  const x1 = fx5uDev('X1', 'EXIT_SENS', 'Exit Gate Vehicle Sensor (rising edge)');
  const d0 = fx5uDev('D0', 'MAX_CAP', 'Parking Lot Maximum Capacity (K20)');
  const d1 = fx5uDev('D1', 'VEH_COUNT', 'Current Vehicles Inside Lot');
  const d2 = fx5uDev('D2', 'FREE_SPOTS', 'Available Parking Spaces (D0 - D1)');
  const y0 = fx5uDev('Y0', 'LOT_FULL', 'Red LOT FULL Sign Output');
  const y1 = fx5uDev('Y1', 'SPACES_OK', 'Green SPACES AVAILABLE Sign Output');

  const rung1 = createRung({
    id: 'fx5u_f_r1',
    rungNumber: 1,
    label: 'Initialize Parking Capacity on First Scan (SM402)',
    comment: 'Sets maximum lot capacity D0 = K20 and clears current vehicle count D1 = K0 on CPU RUN scan 1.',
    mainElements: [
      createContact({ id: 'fx5u_f_sm402', contactType: 'NO', device: sm402, comment: 'First-scan init pulse' }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'fx5u_f_set_cap',
        category: 'MOVE',
        opcode: 'MOV',
        device: d0,
        operands: [
          { name: 's', direction: 'IN', reference: fx5uDev('K20', 'CAP_20', '20 parking bays') },
          { name: 'd', direction: 'OUT', reference: d0 },
        ],
        comment: 'Capacity D0 = 20',
      }),
      createInstruction({
        id: 'fx5u_f_clr_cnt',
        category: 'MOVE',
        opcode: 'MOV',
        device: d1,
        operands: [
          { name: 's', direction: 'IN', reference: fx5uDev('K0', 'ZERO', 'Constant 0') },
          { name: 'd', direction: 'OUT', reference: d1 },
        ],
        comment: 'Vehicle count D1 = 0',
      }),
    ],
  });

  const rung2 = createRung({
    id: 'fx5u_f_r2',
    rungNumber: 2,
    label: 'Vehicle Entry Increment (LDP X0 + AND< D1 D0 -> INC D1)',
    comment: 'Increments D1 once per entering vehicle while count D1 is strictly below capacity D0.',
    mainElements: [
      createContact({ id: 'fx5u_f_x0_p', contactType: 'POSITIVE_EDGE', device: x0, comment: 'Entry sensor rising edge' }),
      createInstruction({
        id: 'fx5u_f_lt_cap',
        category: 'COMPARE',
        opcode: 'AND<',
        device: d1,
        operands: [
          { name: 's1', direction: 'IN', reference: d1 },
          { name: 's2', direction: 'IN', reference: d0 },
        ],
        comment: 'Guard: count < max capacity',
      }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'fx5u_f_inc',
        category: 'ARITHMETIC',
        opcode: 'INC',
        device: d1,
        operands: [{ name: 'd', direction: 'OUT', reference: d1 }],
        comment: 'Increment vehicle count D1',
      }),
    ],
  });

  const rung3 = createRung({
    id: 'fx5u_f_r3',
    rungNumber: 3,
    label: 'Vehicle Exit Decrement (LDP X1 + AND> D1 K0 -> DEC D1)',
    comment: 'Decrements D1 once per exiting vehicle while count D1 > 0 (prevents negative count underflow).',
    mainElements: [
      createContact({ id: 'fx5u_f_x1_p', contactType: 'POSITIVE_EDGE', device: x1, comment: 'Exit sensor rising edge' }),
      createInstruction({
        id: 'fx5u_f_gt_0',
        category: 'COMPARE',
        opcode: 'AND>',
        device: d1,
        operands: [
          { name: 's1', direction: 'IN', reference: d1 },
          { name: 's2', direction: 'IN', reference: fx5uDev('K0', 'ZERO', 'Constant 0') },
        ],
        comment: 'Guard: count > 0',
      }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'fx5u_f_dec',
        category: 'ARITHMETIC',
        opcode: 'DEC',
        device: d1,
        operands: [{ name: 'd', direction: 'OUT', reference: d1 }],
        comment: 'Decrement vehicle count D1',
      }),
    ],
  });

  const rung4 = createRung({
    id: 'fx5u_f_r4',
    rungNumber: 4,
    label: 'Calculate Remaining Spaces (SUB D0 D1 D2)',
    comment: 'Continuously updates available spaces register D2 = D0 - D1 using Always ON relay SM400.',
    mainElements: [
      createContact({ id: 'fx5u_f_sm400', contactType: 'NO', device: sm400, comment: 'Always ON (SM400)' }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'fx5u_f_sub_free',
        category: 'ARITHMETIC',
        opcode: 'SUB',
        device: d2,
        operands: [
          { name: 's1', direction: 'IN', reference: d0 },
          { name: 's2', direction: 'IN', reference: d1 },
          { name: 'd', direction: 'OUT', reference: d2 },
        ],
        comment: 'Available spaces D2 = Capacity D0 - Count D1',
      }),
    ],
  });

  const rung5 = createRung({
    id: 'fx5u_f_r5',
    rungNumber: 5,
    label: 'Parking Lot FULL Indicator (LD>= D1 D0 -> OUT Y0)',
    comment: 'Turns ON Red FULL sign Y0 when vehicle count reaches or equals capacity D0.',
    mainElements: [
      createInstruction({
        id: 'fx5u_f_ge_full',
        category: 'COMPARE',
        opcode: 'LD>=',
        device: d1,
        operands: [
          { name: 's1', direction: 'IN', reference: d1 },
          { name: 's2', direction: 'IN', reference: d0 },
        ],
        comment: 'Lot full condition (D1 >= D0)',
      }),
    ],
    outputInstructions: [
      createCoil({ id: 'fx5u_f_y0', coilType: 'NORMAL', device: y0, comment: 'Red LOT FULL indicator' }),
    ],
  });

  const rung6 = createRung({
    id: 'fx5u_f_r6',
    rungNumber: 6,
    label: 'Available Spaces Indicator (LD< D1 D0 -> OUT Y1)',
    comment: 'Turns ON Green AVAILABLE sign Y1 whenever at least one bay is free (D1 < D0).',
    mainElements: [
      createInstruction({
        id: 'fx5u_f_lt_avail',
        category: 'COMPARE',
        opcode: 'LD<',
        device: d1,
        operands: [
          { name: 's1', direction: 'IN', reference: d1 },
          { name: 's2', direction: 'IN', reference: d0 },
        ],
        comment: 'Spaces available (D1 < D0)',
      }),
    ],
    outputInstructions: [
      createCoil({ id: 'fx5u_f_y1', coilType: 'NORMAL', device: y1, comment: 'Green SPACES AVAILABLE indicator' }),
    ],
  });

  return createProject({
    id: 'proj_fx5u_demo_parking',
    name: 'FX5U Demo F — Automatic Parking System',
    description:
      'Educational Mitsubishi FX5U automatic parking lot controller with entry/exit rising-edge sensors, vehicle count (D1), capacity comparison (D0=20), remaining spaces (D2), and FULL/AVAILABLE lamps.',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    firmwareVersion: 'Ver. 1.210+',
    programs: [
      createProgram({
        id: 'prog_fx5u_f',
        name: 'MAIN_PARKING',
        description: 'Automatic Parking System Controller',
        executionOrder: 1,
        networks: [
          createNetwork({
            id: 'net_fx5u_f',
            name: 'Parking_Capacity_Control',
            description: 'Entry/Exit count, remaining spaces, and FULL/AVAILABLE signs',
            executionOrder: 1,
            rungs: [rung1, rung2, rung3, rung4, rung5, rung6],
          }),
        ],
      }),
    ],
    projectSettings: { educationalSafetyBanner: EDUCATIONAL_SAFETY_BANNER },
  });
}

export const FX5U_DEMO_PROJECTS: FX5UDemoProjectDescriptor[] = [
  {
    id: 'fx5u-demo-a',
    code: 'A',
    title: 'A. Motor Start/Stop Holding Circuit',
    shortTitle: 'A · Motor Latch',
    summary: 'Octal X0/X1 inputs, Y0 self-holding parallel latch, and Y1 status lamp.',
    educationalNote: 'Educational example only — standard PLC logic is NOT a certified safety circuit.',
    highlights: ['X0/X1 Octal', 'Parallel Seal-In Branch', 'Y0/Y1 Outputs'],
    buildProject: createFX5UMotorHoldingDemo,
  },
  {
    id: 'fx5u-demo-b',
    code: 'B',
    title: 'B. Automatic Initialization (SM402)',
    shortTitle: 'B · SM402 Init',
    summary: 'First-scan pulse SM402 initializes D0/D1 registers, clears M10, and latches M0.',
    educationalNote: 'SM402 turns ON for scan 1 only after STOP->RUN and turns OFF automatically on scan 2.',
    highlights: ['SM402 Initial Pulse', 'MOV K100 D0', 'SET/RST Initialization'],
    buildProject: createFX5UInitializationDemo,
  },
  {
    id: 'fx5u-demo-c',
    code: 'C',
    title: 'C. Timer Example (OUT T0 K50)',
    shortTitle: 'C · Timer T0',
    summary: '5.0-second 100ms timer (OUT T0 K50), completion contact T0, and RST T0.',
    educationalNote: 'Default FX5U low-speed timer base is 100ms (configured in GX Works3 CPU Parameters).',
    highlights: ['OUT T0 K50', 'T0 Done Contact', 'RST T0'],
    buildProject: createFX5UTimerDemo,
  },
  {
    id: 'fx5u-demo-d',
    code: 'D',
    title: 'D. Counter Example (OUT C0 K10)',
    shortTitle: 'D · Counter C0',
    summary: 'Rising-edge part sensor (LDP X0) drives 16-bit counter C0 with preset K10 and RST C0.',
    educationalNote: 'FX5U 16-bit counters use C0–C255; 32-bit counters use LC devices.',
    highlights: ['LDP X0 Edge', 'OUT C0 K10', 'RST C0'],
    buildProject: createFX5UCounterDemo,
  },
  {
    id: 'fx5u-demo-e',
    code: 'E',
    title: 'E. Arithmetic Calculator (Div-by-0 Guard)',
    shortTitle: 'E · Calculator',
    summary: 'ADD, SUB, MUL (32-bit D14..D15), and DIV (D16/D17) with mandatory AND<> D1 K0 guard.',
    educationalNote: 'Always guard register divisors with <> K0 to prevent FX5U CPU operation errors (SM0/SD0).',
    highlights: ['ADD / SUB / MUL', 'DIV + Zero Guard', 'SM402 Init'],
    buildProject: createFX5UArithmeticCalculatorDemo,
  },
  {
    id: 'fx5u-demo-f',
    code: 'F',
    title: 'F. Automatic Parking System',
    shortTitle: 'F · Parking Lot',
    summary: 'Entry/exit rising-edge sensors, vehicle count D1, capacity D0=20, free spots D2, FULL/OK signs.',
    educationalNote: 'Educational automation example — physical gate barriers require certified safety sensors.',
    highlights: ['INC / DEC Count', 'LD>= / LD< Compare', 'SUB Remaining Spots'],
    buildProject: createFX5UParkingSystemDemo,
  },
];

/**
 * Repeatable 8-Feature Mitsubishi FX5U Export Verification Fixture (Phase 6):
 * 1. Start/stop motor control (X0/X1)
 * 2. Seal-in circuit (Y0)
 * 3. Parallel bypass branch (X2)
 * 4. Timer (OUT T0 K50 = 5.0s)
 * 5. Counter (OUT C0 K10)
 * 6. SET and RST (SET Y1 / RST C0 & RST Y1)
 * 7. Data register operations (MOV K100 D0, DMOV D0 D2, ADD D0 K5 D6, guarded DIV D6 K2 D10)
 * 8. Comparison instructions (LD>= D6 K105 -> SET Y2)
 * Organized cleanly across 2 distinct networks to verify multi-network preservation.
 */
export function createFx5uExportVerificationProject(): PLCProject {
  const x0 = fx5uDev('X0', 'START_PB', 'Motor Start Pushbutton (NO)');
  const x1 = fx5uDev('X1', 'STOP_PB', 'Motor Stop Pushbutton (NC)');
  const x2 = fx5uDev('X2', 'BYPASS_SW', 'Parallel Bypass Selector');
  const x3 = fx5uDev('X3', 'PART_PULSE', 'Part Counter Sensor Pulse');
  const x4 = fx5uDev('X4', 'BATCH_RESET', 'Reset Batch & Alarms Pushbutton');
  const y0 = fx5uDev('Y0', 'MOTOR_RUN', 'Main Motor Contactor');
  const y1 = fx5uDev('Y1', 'BATCH_LATCH', 'Latched Batch Complete Output (SET/RST)');
  const y2 = fx5uDev('Y2', 'HIGH_VAL_ALM', 'Comparison Triggered Output (D6 >= 105)');
  const y3 = fx5uDev('Y3', 'DELAY_READY', '5s Timer T0 Done Indicator');
  const t0 = fx5uDev('T0', 'TMR_DELAY', '5.0-second Startup Delay Timer');
  const c0 = fx5uDev('C0', 'CNT_BATCH', '10-part 16-bit Batch Counter');
  const d0 = fx5uDev('D0', 'BASE_SP', 'Base Setpoint Word D0');
  const d2 = fx5uDev('D2', 'SHADOW_DW', 'Double-Word Mirror D2..D3 (DMOV)');
  const d6 = fx5uDev('D6', 'SCALED_SP', 'Adjusted Setpoint D6 (D0 + K5)');
  const d10 = fx5uDev('D10', 'HALF_QUOT', 'Division Result D10 quotient / D11 remainder');

  // Net 1 Rung 1: Start/Stop + Seal-In + Parallel branch X2
  let rung1 = createRung({
    id: 'fx5u_ver_r1',
    rungNumber: 1,
    label: 'Start/Stop Seal-In & Parallel Bypass',
    comment: 'Motor X0 latched via Y0 or bypassed in parallel via X2, stopped by NC X1.',
    mainElements: [
      createContact({ id: 'ver_x0', contactType: 'NO', device: x0, comment: 'Start NO' }),
      createContact({ id: 'ver_x1', contactType: 'NC', device: x1, comment: 'Stop NC' }),
    ],
    outputInstructions: [
      createCoil({ id: 'ver_y0', coilType: 'NORMAL', device: y0, comment: 'Motor Contactor' }),
    ],
  });
  rung1 = addParallelBranchToRung(rung1, {
    splitFromNodeId: rung1.connectivity.leftRailNodeId,
    mergeToNodeId: 'node_ver_x1',
    branchElements: [
      createContact({ id: 'ver_y0_seal', contactType: 'NO', device: y0, comment: 'Seal-In Y0' }),
    ],
  }).rung;
  rung1 = addParallelBranchToRung(rung1, {
    splitFromNodeId: rung1.connectivity.leftRailNodeId,
    mergeToNodeId: 'node_ver_x1',
    branchElements: [
      createContact({ id: 'ver_x2_byp', contactType: 'NO', device: x2, comment: 'Parallel Bypass X2' }),
    ],
  }).rung;

  // Net 1 Rung 2: 5s Timer OUT T0 K50 + Output Y3
  const rung2 = createRung({
    id: 'fx5u_ver_r2',
    rungNumber: 2,
    label: 'Delay Timer (OUT T0 K50)',
    comment: 'Starts T0 (5.0s @ 100ms base) while Y0 runs.',
    mainElements: [
      createContact({ id: 'ver_y0_tmr', contactType: 'NO', device: y0, comment: 'Motor Running' }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'ver_t0_out',
        category: 'TIMER',
        opcode: 'TON',
        device: t0,
        operands: [{ name: 'PT', direction: 'IN', reference: fx5uDev('K50', 'DELAY_5S', '5.0s Preset') }],
        comment: 'FX5U OUT T0 K50',
        manufacturerMetadata: { manufacturer: 'mitsubishi', nativeMnemonic: 'OUT T' },
      }),
    ],
  });

  const rung3 = createRung({
    id: 'fx5u_ver_r3',
    rungNumber: 3,
    label: 'Timer Done & Batch Counter (OUT C0 K10)',
    comment: 'Drives Y3 when T0 completes; counts rising pulses X3 on C0.',
    mainElements: [
      createContact({ id: 'ver_x3_p', contactType: 'POSITIVE_EDGE', device: x3, comment: 'Part Pulse LDP X3' }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'ver_c0_out',
        category: 'COUNTER',
        opcode: 'CTU',
        device: c0,
        operands: [{ name: 'PV', direction: 'IN', reference: fx5uDev('K10', 'BATCH_TARGET', '10 Parts') }],
        comment: 'FX5U OUT C0 K10',
        manufacturerMetadata: { manufacturer: 'mitsubishi', nativeMnemonic: 'OUT C' },
      }),
    ],
  });

  const rung4 = createRung({
    id: 'fx5u_ver_r4',
    rungNumber: 4,
    label: 'Timer Indicator + SET Y1 Batch Latch',
    comment: 'Latches Y1 when C0 completes; mirrors T0 completion on Y3.',
    mainElements: [
      createContact({ id: 'ver_t0_dn', contactType: 'NO', device: t0, comment: 'T0 Complete' }),
      createContact({ id: 'ver_c0_dn', contactType: 'NO', device: c0, comment: 'C0 Complete' }),
    ],
    outputInstructions: [
      createCoil({ id: 'ver_y3_out', coilType: 'NORMAL', device: y3, comment: 'Timer Ready Lamp' }),
      createCoil({ id: 'ver_y1_set', coilType: 'SET', device: y1, comment: 'SET Y1 Latch' }),
    ],
  });

  const rung5 = createRung({
    id: 'fx5u_ver_r5',
    rungNumber: 5,
    label: 'Counter & Latch Reset (RST)',
    comment: 'Resets C0 and unlatches Y1/Y2 on X4.',
    mainElements: [
      createContact({ id: 'ver_x4_rst', contactType: 'NO', device: x4, comment: 'Reset Input' }),
    ],
    outputInstructions: [
      createCoil({ id: 'ver_rst_c0', coilType: 'RESET', device: c0, comment: 'RST C0' }),
      createCoil({ id: 'ver_rst_y1', coilType: 'RESET', device: y1, comment: 'RST Y1' }),
      createCoil({ id: 'ver_rst_y2', coilType: 'RESET', device: y2, comment: 'RST Y2' }),
    ],
  });

  // Net 2 Rung 6: Data Register MOV / DMOV / ADD
  const rung6 = createRung({
    id: 'fx5u_ver_r6',
    rungNumber: 6,
    label: 'Data Register Math (MOV / DMOV / ADD)',
    comment: 'Loads K100->D0, mirrors D0->D2..D3 via DMOV, computes D6 = D0 + 5.',
    mainElements: [
      createContact({ id: 'ver_y0_math', contactType: 'NO', device: y0, comment: 'Enable Math When Motor Runs' }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'ver_mov',
        category: 'MOVE',
        opcode: 'MOV',
        device: d0,
        operands: [
          { name: 's', direction: 'IN', reference: fx5uDev('K100', 'SETPOINT_100', 'Constant 100') },
          { name: 'd', direction: 'OUT', reference: d0 },
        ],
        comment: 'MOV K100 D0',
      }),
      createInstruction({
        id: 'ver_dmov',
        category: 'MOVE',
        opcode: 'DMOV',
        device: d2,
        operands: [
          { name: 's', direction: 'IN', reference: d0 },
          { name: 'd', direction: 'OUT', reference: d2 },
        ],
        comment: 'DMOV D0 D2 (32-bit D2..D3)',
      }),
      createInstruction({
        id: 'ver_add',
        category: 'ARITHMETIC',
        opcode: 'ADD',
        device: d6,
        operands: [
          { name: 's1', direction: 'IN', reference: d0 },
          { name: 's2', direction: 'IN', reference: fx5uDev('K5', 'OFFSET_5', 'Constant 5') },
          { name: 'd', direction: 'OUT', reference: d6 },
        ],
        comment: 'ADD D0 K5 D6',
      }),
    ],
  });

  // Net 2 Rung 7: Guarded DIV + Comparison LD>=
  const rung7 = createRung({
    id: 'fx5u_ver_r7',
    rungNumber: 7,
    label: 'Comparison & Guarded Division (LD>= / AND<> / DIV)',
    comment: 'Checks D6 >= 105 and D6 <> 0, divides D6/2 into D10(Q)/D11(R) and latches Y2.',
    mainElements: [
      createInstruction({
        id: 'ver_cmp_ge',
        category: 'COMPARE',
        opcode: 'LD>=',
        device: d6,
        operands: [
          { name: 's1', direction: 'IN', reference: d6 },
          { name: 's2', direction: 'IN', reference: fx5uDev('K105', 'THRESH_105', 'Threshold 105') },
        ],
        comment: 'D6 >= 105',
      }),
      createInstruction({
        id: 'ver_div_guard',
        category: 'COMPARE',
        opcode: 'AND<>',
        device: d6,
        operands: [
          { name: 's1', direction: 'IN', reference: d6 },
          { name: 's2', direction: 'IN', reference: fx5uDev('K0', 'ZERO', 'Zero Guard') },
        ],
        comment: 'Non-zero guard D6 <> 0',
      }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'ver_div',
        category: 'ARITHMETIC',
        opcode: 'DIV',
        device: d10,
        operands: [
          { name: 's1', direction: 'IN', reference: d6 },
          { name: 's2', direction: 'IN', reference: fx5uDev('K2', 'DIV_TWO', 'Divisor 2') },
          { name: 'd', direction: 'OUT', reference: d10 },
        ],
        comment: 'DIV D6 K2 D10 (Q=D10, R=D11)',
      }),
      createCoil({ id: 'ver_y2_set', coilType: 'SET', device: y2, comment: 'Threshold Reached SET Y2' }),
    ],
  });

  return createProject({
    id: 'proj_fx5u_export_verification',
    name: 'FX5U_Export_Verification_Suite',
    description:
      'Repeatable 8-feature Mitsubishi FX5U export verification project covering Start/Stop, Seal-In, Parallel Branches, Timer, Counter, SET/RST, Data Registers, and Comparisons across 2 networks.',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    firmwareVersion: 'V1.280',
    programs: [
      createProgram({
        id: 'prog_fx5u_ver',
        name: 'MAIN_FX5U_VERIFY',
        description: '8-Feature Mitsubishi FX5U Verification Program',
        executionOrder: 1,
        networks: [
          createNetwork({
            id: 'net_motor_seq',
            name: 'Motor_Control_Sequence',
            description: 'Start/Stop, Seal-In, Parallel Branch, T0 Delay, C0 Batch, SET/RST',
            executionOrder: 1,
            rungs: [rung1, rung2, rung3, rung4, rung5],
          }),
          createNetwork({
            id: 'net_math_cmp',
            name: 'Data_Math_Compare_Sequence',
            description: 'MOV, DMOV, ADD, Guarded DIV, LD>= Comparison',
            executionOrder: 2,
            rungs: [rung6, rung7],
          }),
        ],
      }),
    ],
    projectSettings: {
      defaultTimebaseMs: 100,
      educationalSafetyBanner: EDUCATIONAL_SAFETY_BANNER,
    },
  });
}
