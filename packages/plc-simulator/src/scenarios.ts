import type { PLCProject } from '../../shared-types/src/index.ts';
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
} from '../../ladder-core/src/index.ts';

export interface SimulationScenarioDefinition {
  id: 'motor-start-stop' | 'water-tank' | 'traffic-light' | 'auto-parking' | 'plc-calculator';
  code: string;
  title: string;
  subtitle: string;
  educationalNotice: string;
  suggestedSteps: string[];
  initialRegisters?: Record<string, number>;
  buildProject: () => PLCProject;
}

const EDUCATIONAL_BANNER =
  'EDUCATIONAL SIMULATION ONLY — Standard PLC ladder logic never replaces certified hardwired safety relays or safety PLCs.';

function fxRef(
  family: Parameters<typeof createDeviceReference>[0]['deviceFamily'],
  address: string,
  symbol?: string,
  description?: string
) {
  return createDeviceReference({
    manufacturer: 'mitsubishi',
    deviceFamily: family,
    address,
    symbol,
    description,
  });
}

/**
 * Scenario A: Classic 3-Wire Motor Start/Stop Holding Circuit (FX5U)
 */
export function buildMotorStartStopScenario(): PLCProject {
  const startCt = createContact({
    id: 'ms_start',
    contactType: 'NO',
    device: fxRef('INPUT', 'X0', 'START_PB', 'Momentary motor start pushbutton'),
  });
  const stopCt = createContact({
    id: 'ms_stop',
    contactType: 'NC',
    device: fxRef('INPUT', 'X1', 'STOP_PB', 'Motor stop pushbutton (active high stops motor)'),
  });
  const motorCoil = createCoil({
    id: 'ms_motor',
    coilType: 'NORMAL',
    device: fxRef('OUTPUT', 'Y0', 'MOTOR_RUN', 'Main motor starter contactor'),
  });

  const rung0Base = createRung({
    id: 'ms_rung_0',
    rungNumber: 0,
    label: 'Motor Start/Stop Seal-In',
    comment: 'Start (X0) energizes Motor (Y0); Y0 seals around X0 until Stop (X1) opens the circuit.',
    mainElements: [startCt, stopCt],
    outputInstructions: [motorCoil],
  });

  const sealCt = createContact({
    id: 'ms_seal',
    contactType: 'NO',
    device: fxRef('OUTPUT', 'Y0', 'MOTOR_RUN', 'Holding contact across START_PB'),
  });

  const { rung: rung0 } = addParallelBranchToRung(rung0Base, {
    splitFromNodeId: rung0Base.connectivity.leftRailNodeId,
    mergeToNodeId: `node_${stopCt.id}`,
    branchElements: [sealCt],
    comment: 'Seal-in holding branch',
  });

  const rung1 = createRung({
    id: 'ms_rung_1',
    rungNumber: 1,
    label: 'Run Pilot Lamp',
    comment: 'Illuminates run status pilot lamp (Y1) while Motor (Y0) is energized.',
    mainElements: [
      createContact({
        id: 'ms_lamp_ct',
        contactType: 'NO',
        device: fxRef('OUTPUT', 'Y0', 'MOTOR_RUN', 'Motor running feedback'),
      }),
    ],
    outputInstructions: [
      createCoil({
        id: 'ms_lamp_out',
        coilType: 'NORMAL',
        device: fxRef('OUTPUT', 'Y1', 'RUN_LAMP', 'Green motor running indicator'),
      }),
    ],
  });

  return createProject({
    id: 'scenario_motor_start_stop',
    name: 'Scenario A — Motor Start/Stop',
    description: 'Educational FX5U seal-in motor holding circuit with run status pilot lamp.',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    projectSettings: {
      scanCycleWatchdogMs: 200,
      strictStructuralValidation: true,
      defaultTimebaseMs: 100,
      educationalSafetyBanner: EDUCATIONAL_BANNER,
    },
    programs: [
      createProgram({
        id: 'ms_prog',
        name: 'MAIN',
        description: 'Motor control program',
        executionOrder: 0,
        networks: [
          createNetwork({
            id: 'ms_net',
            name: 'MotorControl',
            description: 'Holding circuit and status lamp',
            executionOrder: 0,
            rungs: [rung0, rung1],
          }),
        ],
      }),
    ],
  });
}

/**
 * Scenario B: Automatic Water Tank Filling System with Manual Mode (FX5U)
 */
export function buildAutomaticWaterTankScenario(): PLCProject {
  // Rung 0: Auto/Manual selector latch or direct mode flag M0 (X4 ON = Manual Mode)
  const rung0 = createRung({
    id: 'wt_rung_0',
    rungNumber: 0,
    label: 'Manual Mode Selector',
    comment: 'X4 selects Manual Mode (M0=ON) vs Automatic Level Mode (M0=OFF).',
    mainElements: [
      createContact({
        id: 'wt_mode_sw',
        contactType: 'NO',
        device: fxRef('INPUT', 'X4', 'MANUAL_SEL', 'Mode selector switch (ON=Manual, OFF=Auto)'),
      }),
    ],
    outputInstructions: [
      createCoil({
        id: 'wt_mode_m0',
        coilType: 'NORMAL',
        device: fxRef('INTERNAL_RELAY', 'M0', 'MANUAL_MODE', 'Active when Manual Mode is selected'),
      }),
    ],
  });

  // Rung 1: Automatic Fill Request (M1) — starts on Low Level (X0) when NOT in Manual Mode (NC M0), latches until High Level (X1)
  const autoNotManual = createContact({
    id: 'wt_auto_gate',
    contactType: 'NC',
    device: fxRef('INTERNAL_RELAY', 'M0', 'MANUAL_MODE', 'Active only in Auto mode'),
  });
  const lowLevelCt = createContact({
    id: 'wt_low_sw',
    contactType: 'NO',
    device: fxRef('INPUT', 'X0', 'LEVEL_LOW', 'Low-level float switch (ON when tank is low)'),
  });
  const highLevelNc = createContact({
    id: 'wt_high_sw',
    contactType: 'NC',
    device: fxRef('INPUT', 'X1', 'LEVEL_HIGH', 'High-level float switch (ON when tank is full)'),
  });
  const autoReqCoil = createCoil({
    id: 'wt_auto_m1',
    coilType: 'NORMAL',
    device: fxRef('INTERNAL_RELAY', 'M1', 'AUTO_FILL_REQ', 'Latched automatic fill request'),
  });

  const rung1Base = createRung({
    id: 'wt_rung_1',
    rungNumber: 1,
    label: 'Automatic Level Fill Latch',
    comment: 'In Auto mode (M0=OFF), Low Level (X0) latches M1 until High Level (X1) triggers.',
    mainElements: [autoNotManual, lowLevelCt, highLevelNc],
    outputInstructions: [autoReqCoil],
  });

  const { rung: rung1 } = addParallelBranchToRung(rung1Base, {
    splitFromNodeId: `node_${autoNotManual.id}`,
    mergeToNodeId: `node_${highLevelNc.id}`,
    branchElements: [
      createContact({
        id: 'wt_auto_seal',
        contactType: 'NO',
        device: fxRef('INTERNAL_RELAY', 'M1', 'AUTO_FILL_REQ', 'Auto fill seal-in contact'),
      }),
    ],
    comment: 'Auto fill holding contact',
  });

  // Rung 2: Pump Contactor (Y0) — driven by AUTO_FILL_REQ (M1) OR (MANUAL_MODE (M0) AND MANUAL_START (X2)) gated by NOT MANUAL_STOP (X3) and NOT LEVEL_HIGH (X1)
  const autoDriveCt = createContact({
    id: 'wt_drive_auto',
    contactType: 'NO',
    device: fxRef('INTERNAL_RELAY', 'M1', 'AUTO_FILL_REQ', 'Auto mode fill request'),
  });
  const manStopNc = createContact({
    id: 'wt_man_stop',
    contactType: 'NC',
    device: fxRef('INPUT', 'X3', 'MANUAL_STOP', 'Stop pushbutton (breaks pump circuit)'),
  });
  const overflowNc = createContact({
    id: 'wt_overflow_nc',
    contactType: 'NC',
    device: fxRef('INPUT', 'X1', 'LEVEL_HIGH', 'High-level overflow interlock'),
  });
  const pumpCoil = createCoil({
    id: 'wt_pump_y0',
    coilType: 'NORMAL',
    device: fxRef('OUTPUT', 'Y0', 'FILL_PUMP', 'Water tank fill pump motor'),
  });

  const rung2Base = createRung({
    id: 'wt_rung_2',
    rungNumber: 2,
    label: 'Water Pump Output Control',
    comment: 'Drives Fill Pump (Y0) from Auto latch (M1) or Manual Start (X2) in Manual mode, protected by Stop (X3) and High Level (X1).',
    mainElements: [autoDriveCt, manStopNc, overflowNc],
    outputInstructions: [pumpCoil],
  });

  const { rung: rung2 } = addParallelBranchToRung(rung2Base, {
    splitFromNodeId: rung2Base.connectivity.leftRailNodeId,
    mergeToNodeId: `node_${manStopNc.id}`,
    branchElements: [
      createContact({
        id: 'wt_man_gate',
        contactType: 'NO',
        device: fxRef('INTERNAL_RELAY', 'M0', 'MANUAL_MODE', 'Manual mode active'),
      }),
      createContact({
        id: 'wt_man_start',
        contactType: 'NO',
        device: fxRef('INPUT', 'X2', 'MANUAL_START', 'Manual pump start pushbutton'),
      }),
    ],
    comment: 'Manual override start branch',
  });

  return createProject({
    id: 'scenario_water_tank',
    name: 'Scenario B — Automatic Water Tank',
    description: 'Educational FX5U water tank level controller with auto seal-in and manual mode.',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    projectSettings: {
      scanCycleWatchdogMs: 200,
      strictStructuralValidation: true,
      defaultTimebaseMs: 100,
      educationalSafetyBanner: EDUCATIONAL_BANNER,
    },
    programs: [
      createProgram({
        id: 'wt_prog',
        name: 'MAIN',
        description: 'Water tank filling sequence',
        executionOrder: 0,
        networks: [
          createNetwork({
            id: 'wt_net',
            name: 'TankControl',
            description: 'Mode selection, level latch, and pump output',
            executionOrder: 0,
            rungs: [rung0, rung1, rung2],
          }),
        ],
      }),
    ],
  });
}

/**
 * Scenario C: Sequential Traffic Light Controller with Virtual Timers (FX5U)
 * T0 = Green phase (2.0s / K20), T1 = Yellow phase (1.0s / K10), T2 = Red phase (2.0s / K20)
 */
export function buildTrafficLightScenario(): PLCProject {
  // Rung 0: Green Phase Timer T0 (runs while X0=ON and T2 not done)
  const rung0 = createRung({
    id: 'tl_rung_0',
    rungNumber: 0,
    label: 'Phase 1 — Green Timer (2.0 s)',
    comment: 'When Run Switch (X0) is ON and Red Timer (T2) has not recycled, T0 times 2.0 s (K20 x 100 ms).',
    mainElements: [
      createContact({
        id: 'tl_run_0',
        contactType: 'NO',
        device: fxRef('INPUT', 'X0', 'CYCLE_RUN', 'Traffic controller run enable'),
      }),
      createContact({
        id: 'tl_t2_reset',
        contactType: 'NC',
        device: fxRef('TIMER', 'T2', 'TMR_RED', 'Cycle reset when Red phase completes'),
      }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'tl_t0',
        category: 'TIMER',
        opcode: 'TON',
        device: fxRef('TIMER', 'T0', 'TMR_GREEN', 'Green phase 2.0s timer'),
        operands: [
          { name: 'T', direction: 'OUT', reference: fxRef('TIMER', 'T0', 'TMR_GREEN') },
          { name: 'PT', direction: 'IN', reference: fxRef('CONSTANT', 'K20', 'K20', '2.0 seconds (20 x 100ms)') },
        ],
      }),
    ],
  });

  // Rung 1: Yellow Phase Timer T1 (runs after T0 completes)
  const rung1 = createRung({
    id: 'tl_rung_1',
    rungNumber: 1,
    label: 'Phase 2 — Yellow Timer (1.0 s)',
    comment: 'Starts when Green Timer T0 completes; times 1.0 s (K10 x 100 ms).',
    mainElements: [
      createContact({
        id: 'tl_run_1',
        contactType: 'NO',
        device: fxRef('INPUT', 'X0', 'CYCLE_RUN'),
      }),
      createContact({
        id: 'tl_t0_dn',
        contactType: 'NO',
        device: fxRef('TIMER', 'T0', 'TMR_GREEN'),
      }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'tl_t1',
        category: 'TIMER',
        opcode: 'TON',
        device: fxRef('TIMER', 'T1', 'TMR_YELLOW', 'Yellow phase 1.0s timer'),
        operands: [
          { name: 'T', direction: 'OUT', reference: fxRef('TIMER', 'T1', 'TMR_YELLOW') },
          { name: 'PT', direction: 'IN', reference: fxRef('CONSTANT', 'K10', 'K10', '1.0 second (10 x 100ms)') },
        ],
      }),
    ],
  });

  // Rung 2: Red Phase Timer T2 (runs after T1 completes; when T2 completes, Rung 0 resets cycle!)
  const rung2 = createRung({
    id: 'tl_rung_2',
    rungNumber: 2,
    label: 'Phase 3 — Red Timer (2.0 s)',
    comment: 'Starts when Yellow Timer T1 completes; T2 done resets T0/T1/T2 on the next scan.',
    mainElements: [
      createContact({
        id: 'tl_run_2',
        contactType: 'NO',
        device: fxRef('INPUT', 'X0', 'CYCLE_RUN'),
      }),
      createContact({
        id: 'tl_t1_dn',
        contactType: 'NO',
        device: fxRef('TIMER', 'T1', 'TMR_YELLOW'),
      }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'tl_t2',
        category: 'TIMER',
        opcode: 'TON',
        device: fxRef('TIMER', 'T2', 'TMR_RED', 'Red phase 2.0s timer'),
        operands: [
          { name: 'T', direction: 'OUT', reference: fxRef('TIMER', 'T2', 'TMR_RED') },
          { name: 'PT', direction: 'IN', reference: fxRef('CONSTANT', 'K20', 'K20', '2.0 seconds (20 x 100ms)') },
        ],
      }),
    ],
  });

  // Rung 3: Green Lamp Y2 (X0 AND NOT T0)
  const rung3 = createRung({
    id: 'tl_rung_3',
    rungNumber: 3,
    label: 'Green Lamp Output',
    comment: 'Energizes Green Lamp (Y2) during Phase 1 (T0 timing).',
    mainElements: [
      createContact({ id: 'tl_g_run', contactType: 'NO', device: fxRef('INPUT', 'X0', 'CYCLE_RUN') }),
      createContact({ id: 'tl_g_t0', contactType: 'NC', device: fxRef('TIMER', 'T0', 'TMR_GREEN') }),
    ],
    outputInstructions: [
      createCoil({ id: 'tl_y2', coilType: 'NORMAL', device: fxRef('OUTPUT', 'Y2', 'GREEN_LAMP', 'Traffic light green lamp') }),
    ],
  });

  // Rung 4: Yellow Lamp Y1 (X0 AND T0 AND NOT T1)
  const rung4 = createRung({
    id: 'tl_rung_4',
    rungNumber: 4,
    label: 'Yellow Lamp Output',
    comment: 'Energizes Yellow Lamp (Y1) during Phase 2 (T0 done, T1 timing).',
    mainElements: [
      createContact({ id: 'tl_y_run', contactType: 'NO', device: fxRef('INPUT', 'X0', 'CYCLE_RUN') }),
      createContact({ id: 'tl_y_t0', contactType: 'NO', device: fxRef('TIMER', 'T0', 'TMR_GREEN') }),
      createContact({ id: 'tl_y_t1', contactType: 'NC', device: fxRef('TIMER', 'T1', 'TMR_YELLOW') }),
    ],
    outputInstructions: [
      createCoil({ id: 'tl_y1', coilType: 'NORMAL', device: fxRef('OUTPUT', 'Y1', 'YELLOW_LAMP', 'Traffic light yellow lamp') }),
    ],
  });

  // Rung 5: Red Lamp Y0 (X0 AND T1 AND NOT T2)
  const rung5 = createRung({
    id: 'tl_rung_5',
    rungNumber: 5,
    label: 'Red Lamp Output',
    comment: 'Energizes Red Lamp (Y0) during Phase 3 (T1 done, T2 timing).',
    mainElements: [
      createContact({ id: 'tl_r_run', contactType: 'NO', device: fxRef('INPUT', 'X0', 'CYCLE_RUN') }),
      createContact({ id: 'tl_r_t1', contactType: 'NO', device: fxRef('TIMER', 'T1', 'TMR_YELLOW') }),
      createContact({ id: 'tl_r_t2', contactType: 'NC', device: fxRef('TIMER', 'T2', 'TMR_RED') }),
    ],
    outputInstructions: [
      createCoil({ id: 'tl_y0', coilType: 'NORMAL', device: fxRef('OUTPUT', 'Y0', 'RED_LAMP', 'Traffic light red lamp') }),
    ],
  });

  return createProject({
    id: 'scenario_traffic_light',
    name: 'Scenario C — Traffic Light',
    description: 'Educational FX5U sequential traffic light using chained 100ms timers T0, T1, and T2.',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    projectSettings: {
      scanCycleWatchdogMs: 200,
      strictStructuralValidation: true,
      defaultTimebaseMs: 100,
      educationalSafetyBanner: EDUCATIONAL_BANNER,
    },
    programs: [
      createProgram({
        id: 'tl_prog',
        name: 'MAIN',
        description: 'Traffic light sequencer',
        executionOrder: 0,
        networks: [
          createNetwork({
            id: 'tl_net',
            name: 'TrafficSequencer',
            description: 'Green -> Yellow -> Red timer loop',
            executionOrder: 0,
            rungs: [rung0, rung1, rung2, rung3, rung4, rung5],
          }),
        ],
      }),
    ],
  });
}

/**
 * Scenario D: Automatic Parking Lot Counter & Capacity Comparator (FX5U)
 */
export function buildAutomaticParkingScenario(): PLCProject {
  // Rung 0: Vehicle Entry Counter C0 (Preset K5) — only counts when lot not full
  const rung0 = createRung({
    id: 'pk_rung_0',
    rungNumber: 0,
    label: 'Vehicle Entry Counter (Cap = 5)',
    comment: 'Rising edge of Entry Sensor (X0) increments Vehicle Counter C0 up to capacity K5.',
    mainElements: [
      createContact({
        id: 'pk_entry_ct',
        contactType: 'NO',
        device: fxRef('INPUT', 'X0', 'ENTRY_SENSOR', 'Entry inductive loop detector'),
      }),
      createContact({
        id: 'pk_not_full',
        contactType: 'NC',
        device: fxRef('COUNTER', 'C0', 'VEH_COUNT', 'Blocks counting when lot reaches capacity'),
      }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'pk_c0',
        category: 'COUNTER',
        opcode: 'CTU',
        device: fxRef('COUNTER', 'C0', 'VEH_COUNT', 'Vehicles currently inside parking lot'),
        operands: [
          { name: 'C', direction: 'OUT', reference: fxRef('COUNTER', 'C0', 'VEH_COUNT') },
          { name: 'PV', direction: 'IN', reference: fxRef('CONSTANT', 'K5', 'K5', 'Maximum lot capacity (5 vehicles)') },
        ],
      }),
    ],
  });

  // Rung 1: Exit / Lot Clear Reset (X1 resets counter C0)
  const rung1 = createRung({
    id: 'pk_rung_1',
    rungNumber: 1,
    label: 'Exit / Clear Counter Reset',
    comment: 'Exit Clear Switch (X1) resets vehicle counter C0 back to 0.',
    mainElements: [
      createContact({
        id: 'pk_exit_ct',
        contactType: 'NO',
        device: fxRef('INPUT', 'X1', 'EXIT_RESET', 'Exit / lot clear sensor'),
      }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'pk_rst_c0',
        category: 'COUNTER',
        opcode: 'RST',
        device: fxRef('COUNTER', 'C0', 'VEH_COUNT'),
        operands: [{ name: 'TARGET', direction: 'OUT', reference: fxRef('COUNTER', 'C0', 'VEH_COUNT') }],
      }),
    ],
  });

  // Rung 2: Capacity Comparison (C0 >= K5) -> LOT_FULL Indicator (Y1)
  const rung2 = createRung({
    id: 'pk_rung_2',
    rungNumber: 2,
    label: 'Capacity Full Indicator',
    comment: 'Compares vehicle count C0 against capacity K5; turns on LOT_FULL sign (Y1).',
    mainElements: [
      createInstruction({
        id: 'pk_cmp_full',
        category: 'COMPARE',
        opcode: 'CMP_GE',
        device: fxRef('COUNTER', 'C0', 'VEH_COUNT'),
        operands: [
          { name: 'A', direction: 'IN', reference: fxRef('COUNTER', 'C0', 'VEH_COUNT') },
          { name: 'B', direction: 'IN', reference: fxRef('CONSTANT', 'K5', 'K5') },
        ],
      }),
    ],
    outputInstructions: [
      createCoil({
        id: 'pk_full_y1',
        coilType: 'NORMAL',
        device: fxRef('OUTPUT', 'Y1', 'LOT_FULL', 'Parking Lot Full illuminated sign'),
      }),
    ],
  });

  // Rung 3: Entry Barrier Gate Open (Y0) when spaces available (C0 < K5) and Entry Sensor active
  const rung3 = createRung({
    id: 'pk_rung_3',
    rungNumber: 3,
    label: 'Entry Gate Control',
    comment: 'Opens Entry Barrier (Y0) when Entry Sensor (X0) detects vehicle and count C0 < K5.',
    mainElements: [
      createContact({
        id: 'pk_gate_entry',
        contactType: 'NO',
        device: fxRef('INPUT', 'X0', 'ENTRY_SENSOR'),
      }),
      createInstruction({
        id: 'pk_cmp_space',
        category: 'COMPARE',
        opcode: 'CMP_LT',
        device: fxRef('COUNTER', 'C0', 'VEH_COUNT'),
        operands: [
          { name: 'A', direction: 'IN', reference: fxRef('COUNTER', 'C0', 'VEH_COUNT') },
          { name: 'B', direction: 'IN', reference: fxRef('CONSTANT', 'K5', 'K5') },
        ],
      }),
    ],
    outputInstructions: [
      createCoil({
        id: 'pk_gate_y0',
        coilType: 'NORMAL',
        device: fxRef('OUTPUT', 'Y0', 'GATE_OPEN', 'Entry barrier gate actuator'),
      }),
    ],
  });

  return createProject({
    id: 'scenario_auto_parking',
    name: 'Scenario D — Automatic Parking',
    description: 'Educational FX5U vehicle counter (C0) with capacity comparator and full-lot indicator.',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    projectSettings: {
      scanCycleWatchdogMs: 200,
      strictStructuralValidation: true,
      defaultTimebaseMs: 100,
      educationalSafetyBanner: EDUCATIONAL_BANNER,
    },
    programs: [
      createProgram({
        id: 'pk_prog',
        name: 'MAIN',
        description: 'Parking capacity controller',
        executionOrder: 0,
        networks: [
          createNetwork({
            id: 'pk_net',
            name: 'ParkingLot',
            description: 'Counter, reset, comparator, and barrier gate',
            executionOrder: 0,
            rungs: [rung0, rung1, rung2, rung3],
          }),
        ],
      }),
    ],
  });
}

/**
 * Scenario E: PLC Arithmetic Calculator with Division-by-Zero Protection (FX5U)
 * D0 = Operand A, D1 = Operand B -> D10=Sum, D11=Diff, D12=Prod, D13=Quotient (guarded by CMP_NE D1 K0)
 */
export function buildCalculatorScenario(): PLCProject {
  const opA = () => fxRef('DATA_REGISTER', 'D0', 'OPERAND_A', 'First 16-bit integer operand');
  const opB = () => fxRef('DATA_REGISTER', 'D1', 'OPERAND_B', 'Second 16-bit integer operand (divisor)');

  // Rung 0: Startup initialization on first scan SM402 (D0=20, D1=4)
  const rung0 = createRung({
    id: 'calc_rung_0',
    rungNumber: 0,
    label: 'Initialize Sample Operands (First Scan)',
    comment: 'On Scan #1 (SM402), loads D0=20 and D1=4 so arithmetic results are immediately observable.',
    mainElements: [
      createContact({
        id: 'calc_sm402',
        contactType: 'NO',
        device: fxRef('SPECIAL_RELAY', 'SM402', 'FIRST_SCAN', 'FX5U 1-scan startup pulse'),
      }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'calc_init_a',
        category: 'MOVE',
        opcode: 'MOV',
        device: opA(),
        operands: [
          { name: 'SRC', direction: 'IN', reference: fxRef('CONSTANT', 'K20', 'K20') },
          { name: 'DST', direction: 'OUT', reference: opA() },
        ],
      }),
      createInstruction({
        id: 'calc_init_b',
        category: 'MOVE',
        opcode: 'MOV',
        device: opB(),
        operands: [
          { name: 'SRC', direction: 'IN', reference: fxRef('CONSTANT', 'K4', 'K4') },
          { name: 'DST', direction: 'OUT', reference: opB() },
        ],
      }),
    ],
  });

  // Rung 1: Addition (D10 = D0 + D1) & Subtraction (D11 = D0 - D1) & Multiplication (D12 = D0 * D1)
  const rung1 = createRung({
    id: 'calc_rung_1',
    rungNumber: 1,
    label: 'ADD / SUB / MUL Execution',
    comment: 'When Compute Enable (X0) is ON, calculates Sum (D10), Difference (D11), and Product (D12).',
    mainElements: [
      createContact({
        id: 'calc_en_1',
        contactType: 'NO',
        device: fxRef('INPUT', 'X0', 'CALC_ENABLE', 'Enable arithmetic computation'),
      }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'calc_add',
        category: 'ARITHMETIC',
        opcode: 'ADD',
        device: fxRef('DATA_REGISTER', 'D10', 'RESULT_SUM', 'D0 + D1'),
        operands: [
          { name: 'A', direction: 'IN', reference: opA() },
          { name: 'B', direction: 'IN', reference: opB() },
          { name: 'DST', direction: 'OUT', reference: fxRef('DATA_REGISTER', 'D10', 'RESULT_SUM', 'D0 + D1') },
        ],
      }),
      createInstruction({
        id: 'calc_sub',
        category: 'ARITHMETIC',
        opcode: 'SUB',
        device: fxRef('DATA_REGISTER', 'D11', 'RESULT_DIFF', 'D0 - D1'),
        operands: [
          { name: 'A', direction: 'IN', reference: opA() },
          { name: 'B', direction: 'IN', reference: opB() },
          { name: 'DST', direction: 'OUT', reference: fxRef('DATA_REGISTER', 'D11', 'RESULT_DIFF', 'D0 - D1') },
        ],
      }),
      createInstruction({
        id: 'calc_mul',
        category: 'ARITHMETIC',
        opcode: 'MUL',
        device: fxRef('DATA_REGISTER', 'D12', 'RESULT_PROD', 'D0 * D1'),
        operands: [
          { name: 'A', direction: 'IN', reference: opA() },
          { name: 'B', direction: 'IN', reference: opB() },
          { name: 'DST', direction: 'OUT', reference: fxRef('DATA_REGISTER', 'D12', 'RESULT_PROD', 'D0 * D1') },
        ],
      }),
    ],
  });

  // Rung 2: Guarded Division (CMP_NE D1 K0 -> DIV D0 D1 D13)
  const rung2 = createRung({
    id: 'calc_rung_2',
    rungNumber: 2,
    label: 'Protected Division (D1 <> 0)',
    comment: 'Guards DIV with CMP_NE (D1 <> K0) so setting D1=0 safely prevents a divide-by-zero CPU fault.',
    mainElements: [
      createContact({
        id: 'calc_en_2',
        contactType: 'NO',
        device: fxRef('INPUT', 'X0', 'CALC_ENABLE'),
      }),
      createInstruction({
        id: 'calc_guard_ne',
        category: 'COMPARE',
        opcode: 'CMP_NE',
        device: opB(),
        operands: [
          { name: 'A', direction: 'IN', reference: opB() },
          { name: 'B', direction: 'IN', reference: fxRef('CONSTANT', 'K0', 'K0') },
        ],
      }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'calc_div',
        category: 'ARITHMETIC',
        opcode: 'DIV',
        device: fxRef('DATA_REGISTER', 'D13', 'RESULT_QUOT', 'Integer quotient D0 / D1'),
        operands: [
          { name: 'A', direction: 'IN', reference: opA() },
          { name: 'B', direction: 'IN', reference: opB() },
          { name: 'DST', direction: 'OUT', reference: fxRef('DATA_REGISTER', 'D13', 'RESULT_QUOT', 'Integer quotient D0 / D1') },
        ],
      }),
    ],
  });

  // Rung 3: Division-by-Zero Alarm Indicator (Y0)
  const rung3 = createRung({
    id: 'calc_rung_3',
    rungNumber: 3,
    label: 'Divide-by-Zero Fault Lamp',
    comment: 'Energizes DIV_ZERO_ALM (Y0) when X0 is ON and divisor D1 equals K0.',
    mainElements: [
      createContact({
        id: 'calc_en_3',
        contactType: 'NO',
        device: fxRef('INPUT', 'X0', 'CALC_ENABLE'),
      }),
      createInstruction({
        id: 'calc_cmp_zero',
        category: 'COMPARE',
        opcode: 'CMP_EQ',
        device: opB(),
        operands: [
          { name: 'A', direction: 'IN', reference: opB() },
          { name: 'B', direction: 'IN', reference: fxRef('CONSTANT', 'K0', 'K0') },
        ],
      }),
    ],
    outputInstructions: [
      createCoil({
        id: 'calc_alm_y0',
        coilType: 'NORMAL',
        device: fxRef('OUTPUT', 'Y0', 'DIV_ZERO_ALM', 'Divisor-is-zero protection indicator'),
      }),
    ],
  });

  return createProject({
    id: 'scenario_plc_calculator',
    name: 'Scenario E — PLC Calculator',
    description: 'Educational FX5U ADD/SUB/MUL/DIV calculator with divide-by-zero interlock protection.',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    projectSettings: {
      scanCycleWatchdogMs: 200,
      strictStructuralValidation: true,
      defaultTimebaseMs: 100,
      educationalSafetyBanner: EDUCATIONAL_BANNER,
    },
    programs: [
      createProgram({
        id: 'calc_prog',
        name: 'MAIN',
        description: 'Protected arithmetic calculator',
        executionOrder: 0,
        networks: [
          createNetwork({
            id: 'calc_net',
            name: 'Arithmetic',
            description: 'ADD, SUB, MUL, guarded DIV, and fault indicator',
            executionOrder: 0,
            rungs: [rung0, rung1, rung2, rung3],
          }),
        ],
      }),
    ],
  });
}

export const SIMULATION_SCENARIOS: SimulationScenarioDefinition[] = [
  {
    id: 'motor-start-stop',
    code: 'A',
    title: 'Motor Start/Stop',
    subtitle: '3-wire seal-in holding circuit with Start (X0), Stop (X1), and Motor (Y0).',
    educationalNotice: EDUCATIONAL_BANNER,
    suggestedSteps: [
      'Toggle X0 (START_PB) ON and run a scan -> Y0 (MOTOR_RUN) & Y1 (RUN_LAMP) energize.',
      'Toggle X0 OFF -> parallel Y0 seal-in branch keeps Y0 energized.',
      'Toggle X1 (STOP_PB) ON -> breaks circuit and de-energizes Y0.',
    ],
    buildProject: buildMotorStartStopScenario,
  },
  {
    id: 'water-tank',
    code: 'B',
    title: 'Automatic Water Tank',
    subtitle: 'Low/High level sensors (X0/X1), Auto latch (M1), Manual mode (X4/X2/X3), Pump (Y0).',
    educationalNotice: EDUCATIONAL_BANNER,
    suggestedSteps: [
      'Leave X4 OFF (Auto). Pulse X0 (LEVEL_LOW) -> M1 latches and Pump Y0 starts.',
      'Toggle X1 (LEVEL_HIGH) ON -> Pump Y0 stops automatically.',
      'Toggle X4 ON (Manual) and X2 (MANUAL_START) ON to test manual override.',
    ],
    buildProject: buildAutomaticWaterTankScenario,
  },
  {
    id: 'traffic-light',
    code: 'C',
    title: 'Traffic Light',
    subtitle: 'Chained FX5U 100ms timers T0 (Green 2s) -> T1 (Yellow 1s) -> T2 (Red 2s).',
    educationalNotice: EDUCATIONAL_BANNER,
    suggestedSteps: [
      'Toggle X0 (CYCLE_RUN) ON and Start Simulation.',
      'Observe Green (Y2) -> Yellow (Y1) -> Red (Y0) cycle automatically via virtual clock.',
    ],
    buildProject: buildTrafficLightScenario,
  },
  {
    id: 'auto-parking',
    code: 'D',
    title: 'Automatic Parking',
    subtitle: 'Edge-sensitive entry counter C0 (preset 5), CMP_GE capacity check, Gate (Y0) & Full (Y1).',
    educationalNotice: EDUCATIONAL_BANNER,
    suggestedSteps: [
      'Pulse X0 (ENTRY_SENSOR) 5 times -> C0 increments 1..5 (holding X0 ON does not double-count!).',
      'At C0 = 5, LOT_FULL (Y1) energizes and Entry Gate (Y0) stays blocked.',
      'Pulse X1 (EXIT_RESET) to reset C0 back to 0.',
    ],
    buildProject: buildAutomaticParkingScenario,
  },
  {
    id: 'plc-calculator',
    code: 'E',
    title: 'PLC Calculator',
    subtitle: 'ADD (D10), SUB (D11), MUL (D12), guarded DIV (D13), and Div-Zero Lamp (Y0).',
    educationalNotice: EDUCATIONAL_BANNER,
    suggestedSteps: [
      'Run 1 scan so SM402 loads D0=20 and D1=4, then toggle X0 (CALC_ENABLE) ON.',
      'Inspect D10=24, D11=16, D12=80, D13=5 in the Watch Table.',
      'Set D1=0 -> CMP_NE blocks DIV safely and Y0 (DIV_ZERO_ALM) illuminates.',
    ],
    buildProject: buildCalculatorScenario,
  },
];
