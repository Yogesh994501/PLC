import type {
  InstructionOperand,
  PLCProject,
  UniversalCoilElement,
  UniversalContactElement,
  UniversalInstructionElement,
  UniversalLadderElement,
} from '../../shared-types/src/index.ts';
import {
  createCoil,
  createContact,
  createDeviceReference,
  createInstruction,
} from '../../ladder-core/src/factories.ts';
import type { CatalogueItemSpec } from './types.ts';

export const CONTACT_CATALOGUE: readonly CatalogueItemSpec[] = [
  {
    id: 'contact_no',
    label: 'Normally Open Contact',
    shortCode: 'NO',
    description: 'Passes power when referenced boolean bit is TRUE.',
    kind: 'contact',
    contactType: 'NO',
    defaultDeviceFamily: 'INPUT',
    defaultDataType: 'BOOL',
    defaultAddressPrefix: 'SYM_IN_',
    defaultSymbolPrefix: 'INPUT_',
  },
  {
    id: 'contact_nc',
    label: 'Normally Closed Contact',
    shortCode: 'NC',
    description: 'Passes power when referenced boolean bit is FALSE.',
    kind: 'contact',
    contactType: 'NC',
    defaultDeviceFamily: 'INPUT',
    defaultDataType: 'BOOL',
    defaultAddressPrefix: 'SYM_NC_',
    defaultSymbolPrefix: 'INTERLOCK_',
  },
  {
    id: 'contact_pos_edge',
    label: 'Positive Edge Contact',
    shortCode: 'P↑',
    description: 'Triggers for one scan cycle on a FALSE → TRUE transition.',
    kind: 'contact',
    contactType: 'POSITIVE_EDGE',
    defaultDeviceFamily: 'INPUT',
    defaultDataType: 'BOOL',
    defaultAddressPrefix: 'SYM_PULSE_',
    defaultSymbolPrefix: 'RISING_TRIG_',
  },
  {
    id: 'contact_neg_edge',
    label: 'Negative Edge Contact',
    shortCode: 'N↓',
    description: 'Triggers for one scan cycle on a TRUE → FALSE transition.',
    kind: 'contact',
    contactType: 'NEGATIVE_EDGE',
    defaultDeviceFamily: 'INPUT',
    defaultDataType: 'BOOL',
    defaultAddressPrefix: 'SYM_FALL_',
    defaultSymbolPrefix: 'FALLING_TRIG_',
  },
];

export const COIL_CATALOGUE: readonly CatalogueItemSpec[] = [
  {
    id: 'coil_normal',
    label: 'Normal Output Coil',
    shortCode: '( )',
    description: 'Assigns rung power state directly to an output or internal relay.',
    kind: 'coil',
    coilType: 'NORMAL',
    defaultDeviceFamily: 'OUTPUT',
    defaultDataType: 'BOOL',
    defaultAddressPrefix: 'SYM_OUT_',
    defaultSymbolPrefix: 'OUTPUT_',
  },
  {
    id: 'coil_set',
    label: 'Set (Latch) Coil',
    shortCode: '(S)',
    description: 'Latches target bit TRUE when rung condition becomes energized.',
    kind: 'coil',
    coilType: 'SET',
    defaultDeviceFamily: 'INTERNAL_RELAY',
    defaultDataType: 'BOOL',
    defaultAddressPrefix: 'SYM_LATCH_',
    defaultSymbolPrefix: 'LATCH_BIT_',
  },
  {
    id: 'coil_reset',
    label: 'Reset (Unlatch) Coil',
    shortCode: '(R)',
    description: 'Resets target bit FALSE when rung condition becomes energized.',
    kind: 'coil',
    coilType: 'RESET',
    defaultDeviceFamily: 'INTERNAL_RELAY',
    defaultDataType: 'BOOL',
    defaultAddressPrefix: 'SYM_LATCH_',
    defaultSymbolPrefix: 'RESET_BIT_',
  },
  {
    id: 'coil_negated',
    label: 'Negated Output Coil',
    shortCode: '(/)',
    description: 'Writes inverted rung power state to the target output or relay.',
    kind: 'coil',
    coilType: 'NEGATED',
    defaultDeviceFamily: 'OUTPUT',
    defaultDataType: 'BOOL',
    defaultAddressPrefix: 'SYM_INV_OUT_',
    defaultSymbolPrefix: 'INV_OUTPUT_',
  },
];

export const INSTRUCTION_CATALOGUE: readonly CatalogueItemSpec[] = [
  {
    id: 'inst_timer',
    label: 'On-Delay Timer (TON)',
    shortCode: 'TON',
    description: 'Delays output activation for preset time duration PT.',
    kind: 'instruction',
    instructionCategory: 'TIMER',
    defaultOpcode: 'TON',
    defaultDeviceFamily: 'TIMER',
    defaultDataType: 'TIME',
    defaultAddressPrefix: 'SYM_TMR_',
    defaultSymbolPrefix: 'TIMER_',
  },
  {
    id: 'inst_counter',
    label: 'Up Counter (CTU)',
    shortCode: 'CTU',
    description: 'Increments count on rising rung input until reaching preset PV.',
    kind: 'instruction',
    instructionCategory: 'COUNTER',
    defaultOpcode: 'CTU',
    defaultDeviceFamily: 'COUNTER',
    defaultDataType: 'INT',
    defaultAddressPrefix: 'SYM_CNT_',
    defaultSymbolPrefix: 'COUNTER_',
  },
  {
    id: 'inst_compare',
    label: 'Compare Instruction (CMP)',
    shortCode: 'CMP',
    description: 'Evaluates relational comparison between two numeric operands.',
    kind: 'instruction',
    instructionCategory: 'COMPARE',
    defaultOpcode: 'CMP_GE',
    defaultDeviceFamily: 'DATA_REGISTER',
    defaultDataType: 'INT',
    defaultAddressPrefix: 'SYM_REG_',
    defaultSymbolPrefix: 'COMPARE_',
  },
  {
    id: 'inst_arithmetic',
    label: 'Arithmetic Instruction (ADD)',
    shortCode: 'ADD',
    description: 'Performs arithmetic operation on source operands into destination.',
    kind: 'instruction',
    instructionCategory: 'ARITHMETIC',
    defaultOpcode: 'ADD',
    defaultDeviceFamily: 'DATA_REGISTER',
    defaultDataType: 'INT',
    defaultAddressPrefix: 'SYM_REG_',
    defaultSymbolPrefix: 'CALC_',
  },
  {
    id: 'inst_move',
    label: 'Move Data (MOV)',
    shortCode: 'MOV',
    description: 'Copies source register or constant into destination register.',
    kind: 'instruction',
    instructionCategory: 'MOVE',
    defaultOpcode: 'MOV',
    defaultDeviceFamily: 'DATA_REGISTER',
    defaultDataType: 'INT',
    defaultAddressPrefix: 'SYM_REG_',
    defaultSymbolPrefix: 'MOVE_',
  },
  {
    id: 'inst_fb',
    label: 'Function Block (FB)',
    shortCode: 'FB',
    description: 'Manufacturer-independent reusable function block invocation.',
    kind: 'instruction',
    instructionCategory: 'FUNCTION_BLOCK',
    defaultOpcode: 'FB_CTRL',
    defaultDeviceFamily: 'MEMORY_AREA',
    defaultDataType: 'STRUCT',
    defaultAddressPrefix: 'SYM_FB_',
    defaultSymbolPrefix: 'CTRL_BLOCK_',
  },
];

export const FULL_INSTRUCTION_CATALOGUE: readonly CatalogueItemSpec[] = [
  ...CONTACT_CATALOGUE,
  ...COIL_CATALOGUE,
  ...INSTRUCTION_CATALOGUE,
];

export function findCatalogueItem(itemId: string): CatalogueItemSpec | undefined {
  return FULL_INSTRUCTION_CATALOGUE.find((item) => item.id === itemId);
}

/**
 * Computes a clean next symbolic reference index inside the project without inventing
 * vendor-specific physical PLC addresses.
 */
export function nextSymbolicSequence(project: PLCProject, prefix: string): number {
  let maxNum = 0;
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^${escaped}(\\d+)$`, 'i');
  for (const prog of project.programs) {
    for (const net of prog.networks) {
      for (const rung of net.rungs) {
        for (const el of rung.elements) {
          const match = pattern.exec(el.device.address);
          if (match) {
            const parsed = Number.parseInt(match[1], 10);
            if (Number.isFinite(parsed) && parsed > maxNum) {
              maxNum = parsed;
            }
          }
        }
      }
    }
  }
  return maxNum + 1;
}

function buildDefaultOperands(
  spec: CatalogueItemSpec,
  targetAddress: string,
  manufacturer: PLCProject['manufacturer']
): InstructionOperand[] {
  const cat = spec.instructionCategory ?? 'FUNCTION_BLOCK';
  if (cat === 'TIMER') {
    return [
      {
        name: 'PT',
        direction: 'IN',
        reference: createDeviceReference({
          manufacturer,
          deviceFamily: 'CONSTANT',
          address: 'T#5S',
          dataType: 'TIME',
          symbol: 'PRESET_TIME',
        }),
      },
      {
        name: 'TB',
        direction: 'IN',
        reference: createDeviceReference({
          manufacturer,
          deviceFamily: 'CONSTANT',
          address: '100ms',
          dataType: 'TIME',
          symbol: 'TIME_BASE',
        }),
      },
      {
        name: 'Q',
        direction: 'OUT',
        reference: createDeviceReference({
          manufacturer,
          deviceFamily: 'INTERNAL_RELAY',
          address: `${targetAddress}_DN`,
          dataType: 'BOOL',
          symbol: `${targetAddress}_DONE`,
        }),
      },
    ];
  }
  if (cat === 'COUNTER') {
    return [
      {
        name: 'PV',
        direction: 'IN',
        reference: createDeviceReference({
          manufacturer,
          deviceFamily: 'CONSTANT',
          address: 'K10',
          dataType: 'INT',
          symbol: 'PRESET_COUNT',
        }),
      },
      {
        name: 'R',
        direction: 'IN',
        reference: createDeviceReference({
          manufacturer,
          deviceFamily: 'INPUT',
          address: 'SYM_CNT_RESET',
          dataType: 'BOOL',
          symbol: 'RESET_COND',
        }),
      },
      {
        name: 'Q',
        direction: 'OUT',
        reference: createDeviceReference({
          manufacturer,
          deviceFamily: 'INTERNAL_RELAY',
          address: `${targetAddress}_DN`,
          dataType: 'BOOL',
          symbol: `${targetAddress}_DONE`,
        }),
      },
    ];
  }
  if (cat === 'COMPARE') {
    return [
      {
        name: 'IN1',
        direction: 'IN',
        reference: createDeviceReference({
          manufacturer,
          deviceFamily: 'DATA_REGISTER',
          address: targetAddress,
          dataType: 'INT',
          symbol: 'SRC_A',
        }),
      },
      {
        name: 'IN2',
        direction: 'IN',
        reference: createDeviceReference({
          manufacturer,
          deviceFamily: 'CONSTANT',
          address: 'K100',
          dataType: 'INT',
          symbol: 'THRESHOLD',
        }),
      },
    ];
  }
  if (cat === 'ARITHMETIC') {
    return [
      {
        name: 'IN1',
        direction: 'IN',
        reference: createDeviceReference({
          manufacturer,
          deviceFamily: 'DATA_REGISTER',
          address: 'SYM_SRC_1',
          dataType: 'INT',
        }),
      },
      {
        name: 'IN2',
        direction: 'IN',
        reference: createDeviceReference({
          manufacturer,
          deviceFamily: 'CONSTANT',
          address: 'K1',
          dataType: 'INT',
        }),
      },
      {
        name: 'OUT',
        direction: 'OUT',
        reference: createDeviceReference({
          manufacturer,
          deviceFamily: 'DATA_REGISTER',
          address: targetAddress,
          dataType: 'INT',
          symbol: 'RESULT',
        }),
      },
    ];
  }
  if (cat === 'MOVE') {
    return [
      {
        name: 'SRC',
        direction: 'IN',
        reference: createDeviceReference({
          manufacturer,
          deviceFamily: 'CONSTANT',
          address: 'K0',
          dataType: 'INT',
        }),
      },
      {
        name: 'DST',
        direction: 'OUT',
        reference: createDeviceReference({
          manufacturer,
          deviceFamily: 'DATA_REGISTER',
          address: targetAddress,
          dataType: 'INT',
        }),
      },
    ];
  }
  return [
    {
      name: 'EN',
      direction: 'IN',
      reference: createDeviceReference({
        manufacturer,
        deviceFamily: 'INTERNAL_RELAY',
        address: 'SYM_FB_EN',
        dataType: 'BOOL',
      }),
    },
    {
      name: 'OUT',
      direction: 'OUT',
      reference: createDeviceReference({
        manufacturer,
        deviceFamily: 'DATA_REGISTER',
        address: targetAddress,
        dataType: 'INT',
      }),
    },
  ];
}

export function createElementFromCatalogue(
  spec: CatalogueItemSpec,
  project: PLCProject,
  overrides?: {
    address?: string;
    symbol?: string;
    comment?: string;
  }
): UniversalLadderElement {
  const seq = nextSymbolicSequence(project, spec.defaultAddressPrefix);
  const address = (overrides?.address ?? `${spec.defaultAddressPrefix}${seq}`).trim();
  const symbol = (overrides?.symbol ?? `${spec.defaultSymbolPrefix}${seq}`).trim();
  const comment = overrides?.comment?.trim() || undefined;
  const manufacturer = project.manufacturer;

  const device = createDeviceReference({
    manufacturer,
    deviceFamily: spec.defaultDeviceFamily,
    address,
    dataType: spec.defaultDataType,
    symbol,
  });

  if (spec.kind === 'contact') {
    const contact: UniversalContactElement = createContact({
      contactType: spec.contactType ?? 'NO',
      device,
      symbol,
      comment,
    });
    return contact;
  }

  if (spec.kind === 'coil') {
    const coil: UniversalCoilElement = createCoil({
      coilType: spec.coilType ?? 'NORMAL',
      device,
      symbol,
      comment,
    });
    return coil;
  }

  const instruction: UniversalInstructionElement = createInstruction({
    category: spec.instructionCategory ?? 'FUNCTION_BLOCK',
    opcode: spec.defaultOpcode ?? 'FB_CTRL',
    device,
    operands: buildDefaultOperands(spec, address, manufacturer),
    symbol,
    comment,
  });
  return instruction;
}

/**
 * Determines whether a catalogue element belongs on the output bus (right side)
 * vs. the input/condition logic path (left/series/branch side).
 */
export function isOutputSideElement(el: UniversalLadderElement): boolean {
  if (el.kind === 'coil') return true;
  if (el.kind === 'instruction') {
    return el.category !== 'COMPARE';
  }
  return false;
}
