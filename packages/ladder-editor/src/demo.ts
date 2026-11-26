import type { PLCProject } from '../../shared-types/src/index.ts';
import {
  createBasicMotorControlUniversalProject,
  createCoil,
  createContact,
  createDeviceReference,
  createNetwork,
  createProgram,
  createProject,
  createRung,
} from '../../ladder-core/src/index.ts';

/**
 * Interactive Mitsubishi FX5U Educational Motor Control Starter Project.
 *
 * Built strictly from the Phase 2 universal data model using symbolic example addresses.
 * Clearly marked as an educational example and NOT a certified safety circuit.
 */
export function createInteractiveFX5UMotorControlDemo(): PLCProject {
  const base = createBasicMotorControlUniversalProject();
  return {
    ...base,
    id: 'proj_fx5u_motor_editor_demo',
    name: 'Mitsubishi FX5U — Educational Motor Control',
    description:
      'Interactive educational motor start/stop latch example using symbolic universal references. Not a certified safety circuit.',
    manufacturer: 'universal',
    plcModel: 'FX5U_EDUCATIONAL_EXAMPLE',
    firmwareVersion: '1.0.0',
    projectSettings: {
      ...base.projectSettings,
      educationalSafetyBanner:
        'EDUCATIONAL EXAMPLE ONLY — NOT A CERTIFIED SAFETY CIRCUIT. Physical machinery requires a certified hardwired safety relay or safety PLC.',
    },
  };
}

/**
 * Creates a clean starter universal PLC project with one valid rung.
 */
export function createBlankUniversalProject(params: {
  name: string;
  plcModel?: string;
  description?: string;
}): PLCProject {
  const startContact = createContact({
    contactType: 'NO',
    device: createDeviceReference({
      manufacturer: 'universal',
      deviceFamily: 'INPUT',
      address: 'SYM_IN_1',
      symbol: 'START_CMD',
      description: 'Symbolic start condition',
    }),
    comment: 'Starter input contact',
  });

  const outputCoil = createCoil({
    coilType: 'NORMAL',
    device: createDeviceReference({
      manufacturer: 'universal',
      deviceFamily: 'OUTPUT',
      address: 'SYM_OUT_1',
      symbol: 'MAIN_OUTPUT',
      description: 'Symbolic output coil',
    }),
    comment: 'Starter output coil',
  });

  const rung1 = createRung({
    rungNumber: 1,
    label: 'Initial Control Rung',
    comment: 'Edit contacts, add parallel branches, or append additional rungs.',
    mainElements: [startContact],
    outputInstructions: [outputCoil],
  });

  const network = createNetwork({
    name: 'Main_Control_Network',
    description: params.description?.trim() || 'Primary universal ladder network',
    executionOrder: 0,
    rungs: [rung1],
  });

  const program = createProgram({
    name: 'MAIN_PROGRAM',
    description: 'Primary cyclic ladder program',
    executionOrder: 0,
    networks: [network],
  });

  return createProject({
    name: params.name.trim() || 'Untitled Universal Project',
    description:
      params.description?.trim() ||
      'Manufacturer-independent PLC ladder project using symbolic universal references.',
    manufacturer: 'universal',
    plcModel: params.plcModel?.trim() || 'GENERIC_IEC_61131_3',
    firmwareVersion: '1.0.0',
    programs: [program],
    projectSettings: {
      educationalSafetyBanner:
        'EDUCATIONAL / DESIGN WORKSPACE — Review and validate against target PLC hardware & safety standards before commissioning.',
    },
  });
}
