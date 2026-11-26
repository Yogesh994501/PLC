import type {
  LadderNetwork,
  LadderRung,
  PLCProject,
} from '../../../packages/shared-types/src/index.ts';
import type {
  FX5UCpuModel,
  FX5UValidationDiagnostic,
  FX5UValidationResult,
  GXWorks3CompatibilityReport,
  MitsubishiExportBundle,
  MitsubishiFX5UAdapterInterface,
  MitsubishiImportResult,
  MitsubishiProgramIR,
  ParsedFX5UDevice,
} from '../shared/types.ts';
import { compileProjectToMitsubishiIR } from './compiler/index.ts';
import { parseFX5UDeviceAddress } from './devices/index.ts';
import {
  buildGXWorks3CompatibilityReport,
  exportMitsubishiFX5UBundle,
} from './export/index.ts';
import { inspectAndImportMitsubishiFile } from './import/index.ts';
import { validateFX5UProject, validateFX5URung } from './validation/index.ts';

export * from './devices/index.ts';
export * from './instructions/index.ts';
export * from './validation/index.ts';
export * from './compiler/index.ts';
export * from './project/index.ts';
export * from './renderer/index.ts';
export * from './export/index.ts';
export * from './import/index.ts';

/**
 * Unified Mitsubishi MELSEC iQ-F FX5U Manufacturer Adapter (Phase 5).
 * Strictly separated from @plc-genius/ladder-core so universal logic remains vendor-agnostic.
 */
export class MitsubishiFX5UAdapter implements MitsubishiFX5UAdapterInterface {
  public readonly manufacturer = 'mitsubishi' as const;
  public readonly cpuFamily = 'MELSEC iQ-F FX5U' as const;
  public readonly defaultCpuModel: FX5UCpuModel = 'FX5U-32MR/ES';
  public readonly engineeringSoftware = 'GX Works3' as const;

  public parseDevice(address: string): ParsedFX5UDevice {
    return parseFX5UDeviceAddress(address);
  }

  public validateProject(
    project: PLCProject,
    cpuModel: FX5UCpuModel = this.defaultCpuModel
  ): FX5UValidationResult {
    return validateFX5UProject(project, cpuModel);
  }

  public validateRung(
    rung: LadderRung,
    cpuModel: FX5UCpuModel = this.defaultCpuModel
  ): FX5UValidationDiagnostic[] {
    return validateFX5URung(rung, cpuModel);
  }

  public compileNetworkToIR(
    project: PLCProject,
    network?: LadderNetwork
  ): MitsubishiProgramIR {
    return compileProjectToMitsubishiIR(project, network, this.defaultCpuModel);
  }

  public exportProjectBundle(project: PLCProject): MitsubishiExportBundle {
    return exportMitsubishiFX5UBundle(project, this.defaultCpuModel);
  }

  public buildCompatibilityReport(project: PLCProject): GXWorks3CompatibilityReport {
    return buildGXWorks3CompatibilityReport(project, this.defaultCpuModel);
  }

  public inspectImportFile(fileName: string, content: string): MitsubishiImportResult {
    return inspectAndImportMitsubishiFile(fileName, content);
  }
}

export const mitsubishiFX5UAdapter = new MitsubishiFX5UAdapter();
