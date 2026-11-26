import type {
  DeviceReference,
  PLCProject as UniversalPLCProject,
} from '../../packages/shared-types/src/index.ts';
import { getManufacturerAdapter } from './registry.ts';

/**
 * Mitsubishi FX5U Adapter Mapping Layer
 *
 * Maps manufacturer-independent symbolic DeviceReferences from @plc-genius/ladder-core
 * onto validated Mitsubishi MELSEC iQ-F FX5U octal/decimal device addresses without
 * polluting the universal core with vendor-specific addressing rules.
 */
export const DEFAULT_FX5U_MOTOR_SYMBOL_MAP: Record<string, string> = {
  SYM_START_PB: 'X0',
  SYM_STOP_PB: 'X1',
  SYM_ESTOP_STATUS: 'X2',
  SYM_MOTOR_CMD: 'Y0',
  SYM_RUN_LAMP: 'Y1',
  SYM_ESTOP_LAMP: 'Y2',
};

export function mapUniversalProjectToMitsubishiFX5U(
  universalProject: UniversalPLCProject,
  symbolToFx5uAddress: Record<string, string> = DEFAULT_FX5U_MOTOR_SYMBOL_MAP
): UniversalPLCProject {
  const adapter = getManufacturerAdapter('mitsubishi');
  const cloned = JSON.parse(JSON.stringify(universalProject)) as UniversalPLCProject;

  const mapDevice = (dev: DeviceReference): DeviceReference => {
    const mappedAddress = symbolToFx5uAddress[dev.address] ?? dev.address;
    const validation = adapter.validateAddress(mappedAddress);
    if (!validation.valid) {
      throw new Error(
        `Mitsubishi FX5U mapping rejected address "${mappedAddress}" for "${dev.address}": ${validation.reason}`
      );
    }
    return {
      ...dev,
      manufacturer: 'mitsubishi',
      address: mappedAddress,
      metadata: {
        ...(dev.metadata ?? {}),
        universalSourceAddress: dev.address,
        targetSoftware: adapter.engineeringSoftware,
      },
    };
  };

  cloned.manufacturer = 'mitsubishi';
  cloned.plcModel = adapter.plcModel;
  cloned.firmwareVersion = adapter.firmwareRange;

  for (const program of cloned.programs) {
    for (const network of program.networks) {
      for (const rung of network.rungs) {
        for (const el of rung.elements) {
          el.device = mapDevice(el.device);
          if (el.kind === 'instruction') {
            el.operands = el.operands.map((op) => ({
              ...op,
              reference: mapDevice(op.reference),
            }));
          }
        }
        for (const out of rung.outputInstructions) {
          out.device = mapDevice(out.device);
          if (out.kind === 'instruction') {
            out.operands = out.operands.map((op) => ({
              ...op,
              reference: mapDevice(op.reference),
            }));
          }
        }
      }
    }
  }

  return cloned;
}
