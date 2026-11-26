import type { PLCProject } from '../../shared-types/src/index.ts';
import {
  createCoil,
  createContact,
  createDeviceReference,
  createNetwork,
  createProgram,
  createProject,
  createRung,
} from './factories.ts';
import { addParallelBranchToRung } from './connectivity.ts';

/**
 * Phase 2 Reference Example: Mitsubishi FX5U — Basic Motor Control
 *
 * Uses manufacturer-independent symbolic DeviceReferences inside the universal core.
 * Manufacturer-specific Mitsubishi FX5U physical addressing (X0, X1, X2, Y0, Y1, Y2)
 * is mapped strictly inside the Mitsubishi adapter layer, NOT hardcoded here.
 *
 * EDUCATIONAL EXAMPLE ONLY — NOT A CERTIFIED SAFETY CIRCUIT.
 */
export function createBasicMotorControlUniversalProject(): PLCProject {
  const startPB = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'INPUT',
    address: 'SYM_START_PB',
    symbol: 'START_PB',
    description: 'Momentary Start Pushbutton (NO)',
  });
  const stopPB = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'INPUT',
    address: 'SYM_STOP_PB',
    symbol: 'STOP_PB',
    description: 'Stop Pushbutton',
  });
  const estopStatus = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'INPUT',
    address: 'SYM_ESTOP_STATUS',
    symbol: 'ESTOP_ACTIVE',
    description: 'Emergency Stop Status Monitor Input (Hardwired safety relay required separately)',
  });
  const motorCoilDev = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'OUTPUT',
    address: 'SYM_MOTOR_CMD',
    symbol: 'MOTOR_RUN',
    description: 'Main Motor Starter Output Coil',
  });
  const runIndicatorDev = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'OUTPUT',
    address: 'SYM_RUN_LAMP',
    symbol: 'MOTOR_RUN_IND',
    description: 'Green Motor Running Indicator Lamp',
  });
  const estopIndicatorDev = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'OUTPUT',
    address: 'SYM_ESTOP_LAMP',
    symbol: 'ESTOP_IND',
    description: 'Red Emergency Stop Status Indicator Lamp',
  });

  // Rung 1: Start PB OR Motor Holding Contact, AND NOT Stop PB, AND NOT E-Stop -> Motor Output Coil
  const startContact = createContact({
    id: 'el_start_pb',
    contactType: 'NO',
    device: startPB,
    comment: 'Initiates motor start sequence',
  });
  const stopContact = createContact({
    id: 'el_stop_pb',
    contactType: 'NC',
    device: stopPB,
    comment: 'Breaks holding circuit on stop press',
  });
  const estopInterlock = createContact({
    id: 'el_estop_nc',
    contactType: 'NC',
    device: estopStatus,
    comment: 'Software interlock on E-Stop status',
  });
  const motorOutputCoil = createCoil({
    id: 'el_motor_coil',
    coilType: 'NORMAL',
    device: motorCoilDev,
    comment: 'Energizes main motor starter',
  });

  const rung1Base = createRung({
    id: 'rung_motor_latch',
    rungNumber: 1,
    label: 'Basic Motor Start/Stop Holding Circuit',
    comment:
      'Start PB latches Motor Output Coil via parallel holding contact. Stops on Stop PB or E-Stop status. Educational example only — not a certified safety circuit.',
    mainElements: [startContact, stopContact, estopInterlock],
    outputInstructions: [motorOutputCoil],
  });

  // Add parallel holding branch around Start PB, merging into Stop PB upstream node
  const holdingContact = createContact({
    id: 'el_motor_hold',
    contactType: 'NO',
    device: motorCoilDev,
    comment: 'Motor self-holding seal-in contact',
  });
  const { rung: rung1 } = addParallelBranchToRung(rung1Base, {
    splitFromNodeId: rung1Base.connectivity.leftRailNodeId,
    mergeToNodeId: `node_${stopContact.id}`,
    branchElements: [holdingContact],
    comment: 'Motor seal-in holding branch',
  });

  // Rung 2: Motor Running Indicator
  const rung2 = createRung({
    id: 'rung_motor_indicator',
    rungNumber: 2,
    label: 'Motor Running Indicator',
    comment: 'Illuminates green motor running indicator when Motor Output Coil is energized.',
    mainElements: [
      createContact({
        id: 'el_motor_status_no',
        contactType: 'NO',
        device: motorCoilDev,
      }),
    ],
    outputInstructions: [
      createCoil({
        id: 'el_run_lamp_coil',
        coilType: 'NORMAL',
        device: runIndicatorDev,
      }),
    ],
  });

  // Rung 3: Emergency Stop Status Indication
  const rung3 = createRung({
    id: 'rung_estop_indicator',
    rungNumber: 3,
    label: 'Emergency Stop Status Indication',
    comment:
      'Illuminates E-Stop status indicator when E-Stop status input is active. Educational status monitoring only; hardwired safety relay required.',
    mainElements: [
      createContact({
        id: 'el_estop_status_no',
        contactType: 'NO',
        device: estopStatus,
      }),
    ],
    outputInstructions: [
      createCoil({
        id: 'el_estop_lamp_coil',
        coilType: 'NORMAL',
        device: estopIndicatorDev,
      }),
    ],
  });

  const network = createNetwork({
    id: 'net_basic_motor',
    name: 'Basic_Motor_Control',
    description: 'Three-rung basic motor latch, run indicator, and E-Stop status monitor',
    executionOrder: 0,
    rungs: [rung1, rung2, rung3],
  });

  const program = createProgram({
    id: 'prog_motor_main',
    name: 'MAIN_MOTOR_CTRL',
    description: 'Primary cyclic ladder program for basic motor control',
    executionOrder: 0,
    networks: [network],
  });

  return createProject({
    id: 'proj_basic_motor_universal',
    name: 'Mitsubishi FX5U — Basic Motor Control',
    description:
      'Educational universal ladder model example (Start/Stop latch, running lamp, E-Stop status indication). Not a certified safety circuit.',
    manufacturer: 'universal',
    plcModel: 'GENERIC_IEC_61131_3',
    firmwareVersion: '1.0.0',
    programs: [program],
    projectSettings: {
      educationalSafetyBanner:
        'EDUCATIONAL EXAMPLE ONLY: Not a certified safety circuit. Physical machinery requires a certified hardwired safety relay or safety PLC.',
    },
  });
}
