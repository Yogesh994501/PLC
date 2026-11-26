import type { PLCProject } from '../../shared-types/src/index.ts';
import {
  addParallelBranchToRung,
  attachOutputPathToRung,
} from '../../ladder-core/src/connectivity.ts';
import { createBasicMotorControlUniversalProject } from '../../ladder-core/src/examples.ts';
import {
  createCoil,
  createContact,
  createDeviceReference,
  createInstruction,
  createNetwork,
  createProgram,
  createProject,
  createRung,
} from '../../ladder-core/src/factories.ts';
import type { ExternalPowerFlowState } from './types.ts';

/**
 * Demonstration Project 1:
 * Directly reuses the Phase 2 Basic Motor Control universal structured document.
 * - Rung 1: Start/Stop motor holding circuit with parallel holding branch
 * - Rung 2: Motor running indicator
 * - Rung 3: Emergency Stop status indication
 */
export function createMotorControlRendererDemo(): PLCProject {
  return createBasicMotorControlUniversalProject();
}

/**
 * Demonstration Project 2:
 * Universal Process Automation Demo using generic symbolic addresses:
 * - Three series contacts
 * - Two parallel branches (including a nested branch)
 * - Timer instruction (TON)
 * - Counter instruction (CTU)
 * - Set and Reset coils (SET / RESET)
 * - Compare + Move instructions
 */
export function createAdvancedElementsRendererDemo(): PLCProject {
  const autoMode = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'INPUT',
    address: 'IN_AUTO_MODE',
    symbol: 'AUTO_MODE',
    description: 'Auto Mode Selector Switch',
  });
  const guardClosed = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'INPUT',
    address: 'IN_GUARD_OK',
    symbol: 'GUARD_CLOSED',
    description: 'Safety Guard Closed Monitor',
  });
  const partSensor = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'INPUT',
    address: 'IN_PART_DET',
    symbol: 'PART_SENSOR',
    description: 'Workpiece Photoelectric Sensor',
  });
  const manualOverride = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'INPUT',
    address: 'IN_MAN_JOG',
    symbol: 'MANUAL_JOG',
    description: 'Manual Cycle Override Pushbutton',
  });
  const remoteStart = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'INPUT',
    address: 'IN_REM_CMD',
    symbol: 'REMOTE_CMD',
    description: 'SCADA Remote Start Bit',
  });
  const resetBtn = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'INPUT',
    address: 'IN_RESET_PB',
    symbol: 'RESET_PB',
    description: 'Cycle & Batch Reset Button',
  });
  const cycleLatch = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'INTERNAL_RELAY',
    address: 'MEM_CYCLE_RUN',
    symbol: 'CYCLE_LATCH',
    description: 'Latched Process Cycle Flag',
  });
  const dwellTimerDev = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'TIMER',
    address: 'TMR_DWELL',
    dataType: 'TIME',
    symbol: 'DWELL_5S',
    description: '5.0s Process Dwell Timer',
  });
  const timerPreset = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'CONSTANT',
    address: 'T#5000ms',
    dataType: 'TIME',
    symbol: 'PT_5S',
  });
  const batchCounterDev = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'COUNTER',
    address: 'CNT_BATCH',
    dataType: 'INT',
    symbol: 'BATCH_CNT',
    description: 'Completed Part Batch Counter',
  });
  const counterPreset = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'CONSTANT',
    address: '10',
    dataType: 'INT',
    symbol: 'PV_10',
  });
  const valveOut = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'OUTPUT',
    address: 'OUT_VALVE_A',
    symbol: 'PROCESS_VALVE',
    description: 'Main Process Solenoid Valve',
  });

  // Rung 1: Three series contacts + two parallel branches -> SET coil + TON Timer
  const cAuto = createContact({
    id: 'adv_c_auto',
    contactType: 'NO',
    device: autoMode,
    comment: 'Requires Auto Mode',
  });
  const cGuard = createContact({
    id: 'adv_c_guard',
    contactType: 'NO',
    device: guardClosed,
    comment: 'Guard Door Closed',
  });
  const cPart = createContact({
    id: 'adv_c_part',
    contactType: 'POSITIVE_EDGE',
    device: partSensor,
    comment: 'Rising-edge part arrival',
  });

  const setCycleCoil = createCoil({
    id: 'adv_out_set_cycle',
    coilType: 'SET',
    device: cycleLatch,
    comment: 'Latches cycle run relay',
  });

  const rung1Base = createRung({
    id: 'adv_rung_1',
    rungNumber: 1,
    label: 'Series Interlocks, Dual Parallel Branches & Cycle Set',
    comment:
      'Three series contacts (AUTO_MODE, GUARD_CLOSED, PART_SENSOR rising edge) with two parallel override/holding branches driving a SET coil and dwell timer.',
    mainElements: [cAuto, cGuard, cPart],
    outputInstructions: [setCycleCoil],
  });

  // Parallel Branch 1: Manual Jog bypasses Auto Mode + Part Sensor into Guard check
  const cManual = createContact({
    id: 'adv_c_manual',
    contactType: 'NO',
    device: manualOverride,
    comment: 'Manual override input',
  });
  const { rung: rung1WithBr1, branch: br1 } = addParallelBranchToRung(rung1Base, {
    splitFromNodeId: rung1Base.connectivity.leftRailNodeId,
    mergeToNodeId: `node_${cGuard.id}`,
    branchElements: [cManual],
    comment: 'Manual override branch',
  });

  // Parallel Branch 2 (Nested under Branch 1): Remote Start OR-path
  const cRemote = createContact({
    id: 'adv_c_remote',
    contactType: 'NO',
    device: remoteStart,
    comment: 'Remote supervisory command',
  });
  const { rung: rung1WithBr2 } = addParallelBranchToRung(rung1WithBr1, {
    splitFromNodeId: `${br1.id}_split`,
    mergeToNodeId: `${br1.id}_merge`,
    parentBranchId: br1.id,
    branchElements: [cRemote],
    comment: 'Nested remote command branch',
  });

  // Second parallel output on Rung 1: Valve Output Coil
  const rung1 = attachOutputPathToRung(
    rung1WithBr2,
    createCoil({
      id: 'adv_out_valve',
      coilType: 'NORMAL',
      device: valveOut,
      comment: 'Process actuator coil',
    })
  );

  // Rung 2: Dwell Timer (TON)
  const tonInstruction = createInstruction({
    id: 'adv_inst_ton',
    category: 'TIMER',
    opcode: 'TON',
    device: dwellTimerDev,
    comment: '5.0s On-Delay Dwell Timer',
    operands: [
      { name: 'IN', direction: 'IN', reference: cycleLatch },
      { name: 'PT', direction: 'IN', reference: timerPreset },
    ],
  });

  const rung2 = createRung({
    id: 'adv_rung_2',
    rungNumber: 2,
    label: 'Process Dwell Timer (TON)',
    comment: 'Runs 5.0-second on-delay timer TMR_DWELL while CYCLE_LATCH is active.',
    mainElements: [
      createContact({
        id: 'adv_c_latch_tmr',
        contactType: 'NO',
        device: cycleLatch,
      }),
    ],
    outputInstructions: [tonInstruction],
  });

  // Rung 3: Batch Counter (CTU) + Reset Cycle Latch on Timer Done
  const ctuInstruction = createInstruction({
    id: 'adv_inst_ctu',
    category: 'COUNTER',
    opcode: 'CTU',
    device: batchCounterDev,
    comment: 'Counts completed cycles to PV=10',
    operands: [
      { name: 'CU', direction: 'IN', reference: dwellTimerDev },
      { name: 'PV', direction: 'IN', reference: counterPreset },
    ],
  });

  const rung3Base = createRung({
    id: 'adv_rung_3',
    rungNumber: 3,
    label: 'Batch Counter (CTU) & Cycle Latch Reset',
    comment:
      'Increments CNT_BATCH on TMR_DWELL completion and resets MEM_CYCLE_RUN via RESET coil.',
    mainElements: [
      createContact({
        id: 'adv_c_tmr_done',
        contactType: 'POSITIVE_EDGE',
        device: dwellTimerDev,
        comment: 'Timer Done rising edge',
      }),
    ],
    outputInstructions: [ctuInstruction],
  });

  const rung3 = attachOutputPathToRung(
    rung3Base,
    createCoil({
      id: 'adv_out_rst_cycle',
      coilType: 'RESET',
      device: cycleLatch,
      comment: 'Clears cycle latch on completion',
    })
  );

  // Rung 4: Manual Reset Pushbutton (Negative Edge) -> Reset Batch Counter
  const rung4 = createRung({
    id: 'adv_rung_4',
    rungNumber: 4,
    label: 'Operator Counter & Cycle Reset',
    comment: 'Resets batch counter and cycle flag on operator reset release (negative edge).',
    mainElements: [
      createContact({
        id: 'adv_c_reset_neg',
        contactType: 'NEGATIVE_EDGE',
        device: resetBtn,
        comment: 'Reset PB release edge',
      }),
    ],
    outputInstructions: [
      createCoil({
        id: 'adv_out_rst_cnt',
        coilType: 'RESET',
        device: batchCounterDev,
        comment: 'Resets batch counter',
      }),
    ],
  });

  const mainNetwork = createNetwork({
    id: 'net_process_demo',
    name: 'Process_Control_Suite',
    description:
      'Demonstrates 3 series contacts, 2 parallel/nested branches, TON timer, CTU counter, and SET/RESET coils.',
    executionOrder: 0,
    rungs: [rung1, rung2, rung3, rung4],
  });

  // Second Network: Invalid connectivity diagnostic example (explicitly isolated for renderer error verification)
  const brokenRung = createRung({
    id: 'diag_broken_rung',
    rungNumber: 1,
    label: 'Invalid Connectivity Safety Check',
    comment: 'Intentionally contains a dangling node to verify safe error rendering without altering logic.',
    mainElements: [
      createContact({
        id: 'diag_c1',
        contactType: 'NO',
        device: autoMode,
      }),
    ],
    outputInstructions: [
      createCoil({
        id: 'diag_out1',
        coilType: 'NORMAL',
        device: valveOut,
      }),
    ],
  });
  brokenRung.connectivity.nodes.push({
    id: 'node_dangling_orphan',
    nodeKind: 'ELEMENT',
    elementId: 'missing_el_99',
  });

  const diagNetwork = createNetwork({
    id: 'net_error_diagnostics',
    name: 'Invalid_Graph_Diagnostics',
    description:
      'Demonstrates explicit rendering error handling when a rung contains dangling connectivity nodes.',
    executionOrder: 1,
    rungs: [brokenRung],
  });

  const program = createProgram({
    id: 'prog_process_demo',
    name: 'PROCESS_MAIN',
    description: 'Universal renderer showcase program',
    executionOrder: 0,
    networks: [mainNetwork, diagNetwork],
  });

  return createProject({
    id: 'proj_universal_renderer_demo',
    name: 'Universal Multi-Branch & Timer/Counter Demo',
    description:
      'Demonstrates series contacts, dual/nested parallel branches, TON timer, CTU counter, and SET/RESET coils using symbolic references.',
    manufacturer: 'universal',
    plcModel: 'GENERIC_IEC_61131_3',
    firmwareVersion: '1.0.0',
    programs: [program],
    projectSettings: {
      educationalSafetyBanner:
        'DEMONSTRATION MODEL: Generic symbolic addresses rendered directly from the Phase 2 universal connectivity graph.',
    },
  });
}

/**
 * Sample externally supplied power-flow visualization state for Motor Control Demo.
 * Purely demonstrates how the renderer consumes external state without running simulation internally.
 */
export const MOTOR_CONTROL_SAMPLE_POWER_FLOW: ExternalPowerFlowState = {
  active: true,
  energizedRungIds: {
    rung_motor_latch: true,
    rung_motor_indicator: true,
    rung_estop_indicator: false,
  },
  energizedElementIds: {
    el_motor_hold: true,
    el_stop_pb: true,
    el_estop_nc: true,
    el_motor_coil: true,
    el_motor_status_no: true,
    el_run_lamp_coil: true,
  },
  energizedBranchIds: {
    // Any holding branch active on rung 1
  },
};
