import type { ManufacturerIdentifier, PLCProject } from '../../packages/shared-types/src/index.ts';
import { mitsubishiAdapter } from '../mitsubishi/adapter.ts';
import { siemensAdapter } from '../siemens/index.ts';
import { rockwellAdapter } from '../rockwell/index.ts';
import { omronAdapter } from '../omron/index.ts';
import { schneiderAdapter } from '../schneider/index.ts';
import { TIER3_SCAFFOLD_ADAPTERS } from '../other/index.ts';
import { applyApprovedConversion, buildProjectConversionPreview } from './conversion.ts';
import type {
  AdapterCapabilities,
  ManufacturerInstructionSpec,
  ManufacturerValidationResult,
  PLCCpuModelSpec,
  PLCFamilySpec,
  ProjectConversionPreview,
  UniversalManufacturerAdapter,
} from './types.ts';

/**
 * Central Multi-Manufacturer PLC Registry (Phase 8).
 * Registers all 13 target manufacturers with honest capability declarations,
 * discovers families/models/firmware, and strictly rejects unsupported combinations.
 */
export class ManufacturerRegistry {
  private readonly adapters = new Map<ManufacturerIdentifier, UniversalManufacturerAdapter>();

  constructor(initialAdapters?: UniversalManufacturerAdapter[]) {
    const list = initialAdapters ?? [
      mitsubishiAdapter,
      siemensAdapter,
      rockwellAdapter,
      omronAdapter,
      schneiderAdapter,
      ...TIER3_SCAFFOLD_ADAPTERS,
    ];
    for (const adapter of list) {
      this.register(adapter);
    }
  }

  public register(adapter: UniversalManufacturerAdapter): void {
    this.adapters.set(adapter.id, adapter);
  }

  public listManufacturers(): UniversalManufacturerAdapter[] {
    return Array.from(this.adapters.values());
  }

  public getAdapter(id: string): UniversalManufacturerAdapter | undefined {
    return this.adapters.get(id as ManufacturerIdentifier);
  }

  public getFamilies(manufacturerId: string): PLCFamilySpec[] | null {
    const adapter = this.getAdapter(manufacturerId);
    return adapter ? adapter.families : null;
  }

  public getModels(manufacturerId: string, familyId?: string): PLCCpuModelSpec[] | null {
    const adapter = this.getAdapter(manufacturerId);
    if (!adapter) return null;
    if (familyId) {
      const fam = adapter.families.find((f) => f.id === familyId);
      return fam ? fam.models : [];
    }
    return adapter.families.flatMap((f) => f.models);
  }

  public getCapabilities(manufacturerId: string): AdapterCapabilities | null {
    const adapter = this.getAdapter(manufacturerId);
    return adapter ? adapter.capabilities : null;
  }

  public getInstructions(manufacturerId: string): ManufacturerInstructionSpec[] | null {
    const adapter = this.getAdapter(manufacturerId);
    return adapter ? adapter.instructionCatalogue : null;
  }

  /**
   * Validates that a manufacturer / family / CPU model / firmware combination actually exists.
   */
  public verifyTargetSelection(
    manufacturerId: string,
    cpuModelId?: string,
    firmwareVersion?: string
  ): { ok: boolean; adapter?: UniversalManufacturerAdapter; family?: PLCFamilySpec; model?: PLCCpuModelSpec; error?: string } {
    const adapter = this.getAdapter(manufacturerId);
    if (!adapter) {
      return { ok: false, error: `Unknown PLC manufacturer "${manufacturerId}".` };
    }
    if (!cpuModelId) {
      const fam = adapter.families[0];
      return { ok: true, adapter, family: fam, model: fam?.models[0] };
    }

    for (const fam of adapter.families) {
      const model = fam.models.find((m) => m.id === cpuModelId || m.name === cpuModelId);
      if (model) {
        if (
          firmwareVersion &&
          model.firmwareVersions.length > 0 &&
          !model.firmwareVersions.some((fw) => fw.version === firmwareVersion)
        ) {
          return {
            ok: false,
            error: `Firmware "${firmwareVersion}" is not declared for ${adapter.name} ${model.id}. Supported: ${model.firmwareVersions.map((f) => f.version).join(', ')}.`,
          };
        }
        return { ok: true, adapter, family: fam, model };
      }
    }

    return {
      ok: false,
      error: `CPU model "${cpuModelId}" is not registered under manufacturer "${adapter.name}".`,
    };
  }

  public validateForManufacturer(
    project: PLCProject,
    manufacturerId?: string,
    cpuModel?: string,
    firmwareVersion?: string
  ): ManufacturerValidationResult {
    const targetId = manufacturerId || project.manufacturer;
    const adapter = this.getAdapter(targetId);
    if (!adapter) {
      return {
        valid: false,
        manufacturer: project.manufacturer,
        cpuModel: cpuModel || project.plcModel,
        checkedAt: new Date().toISOString(),
        errorCount: 1,
        warningCount: 0,
        infoCount: 0,
        issues: [
          {
            errorCode: 'MFG-UNKNOWN',
            severity: 'error',
            definiteFailure: true,
            message: `Manufacturer "${targetId}" is not registered in the PLC GENIUS manufacturer registry.`,
          },
        ],
      };
    }
    return adapter.validateProject(project, { cpuModel, firmwareVersion });
  }

  public previewConversion(
    project: PLCProject,
    targetManufacturerId: string,
    options?: { targetFamilyId?: string; targetCpuModel?: string; targetFirmware?: string }
  ): { ok: boolean; preview?: ProjectConversionPreview; error?: string } {
    const check = this.verifyTargetSelection(
      targetManufacturerId,
      options?.targetCpuModel,
      options?.targetFirmware
    );
    if (!check.ok || !check.adapter) {
      return { ok: false, error: check.error || 'Unsupported conversion target.' };
    }
    const preview = buildProjectConversionPreview(project, check.adapter, {
      targetFamilyId: options?.targetFamilyId || check.family?.id,
      targetCpuModel: check.model?.id,
      targetFirmware: options?.targetFirmware || check.model?.defaultFirmware,
    });
    return { ok: true, preview };
  }

  public applyConversion(
    preview: ProjectConversionPreview,
    options?: { allowManualReviewWarnings?: boolean }
  ): { ok: boolean; project?: PLCProject; error?: string } {
    return applyApprovedConversion(preview, options);
  }
}

export const manufacturerRegistry = new ManufacturerRegistry();
