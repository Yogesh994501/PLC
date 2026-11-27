import type { PLCProject } from '../../../shared-types/src/index.ts';
import { validatePLCProject } from '../../../plc-validation/src/index.ts';
import { manufacturerRegistry } from '../../../../manufacturers/core/index.ts';
import {
  buildGXWorks3CompatibilityReport,
  findFX5UInstruction,
  validateFX5UProject,
  type FX5UCpuModel,
} from '../../../../manufacturers/mitsubishi/index.ts';
import type {
  ExportPreviewSummary,
  ProjectFormatId,
  TargetExportSelection,
  UnifiedExportCompatibilityReport,
} from '../types/index.ts';
import { ExportFormatRegistry, defaultExportFormatRegistry } from './ExportFormatRegistry.ts';

function isConstantText(addr: string): boolean {
  const norm = (addr ?? '').trim().toUpperCase();
  return (
    !norm ||
    /^K-?\d+$/.test(norm) ||
    /^H[0-9A-F]+$/.test(norm) ||
    /^-?\d+(\.\d+)?$/.test(norm) ||
    /^T#\d+(MS|S)$/i.test(norm)
  );
}

export function resolveDefaultTargetSelection(project: PLCProject): TargetExportSelection {
  const safeMfg = project?.manufacturer ?? 'mitsubishi';
  const adapter =
    manufacturerRegistry.getAdapter(safeMfg) ??
    manufacturerRegistry.getAdapter('mitsubishi')!;
  const matchedFamily =
    adapter.families.find((f) =>
      f.models.some((m) => m.id === project?.plcModel || m.name === project?.plcModel)
    ) ?? adapter.families[0];
  const matchedModel =
    matchedFamily?.models.find((m) => m.id === project?.plcModel || m.name === project?.plcModel) ??
    matchedFamily?.models[0];
  const matchedFirmware =
    matchedModel?.firmwareVersions.find((fw) => fw.version === project?.firmwareVersion)?.version ??
    matchedModel?.defaultFirmware ??
    project?.firmwareVersion ??
    'V1.280';

  return {
    manufacturer: adapter.id,
    familyId: matchedFamily?.id ?? 'generic-iec',
    cpuModel: matchedModel?.id ?? project?.plcModel ?? 'FX5U-32MR/ES',
    firmwareVersion: matchedFirmware,
    engineeringSoftware: matchedFamily?.engineeringSoftware ?? adapter.engineeringSoftware,
  };
}

export function buildVendorImportInstructions(
  selection: TargetExportSelection,
  formatId: ProjectFormatId
): string[] {
  if (selection.manufacturer === 'mitsubishi') {
    if (formatId === 'mitsubishi_gx3') {
      return [
        'Native .gx3 binary files cannot be generated directly outside Mitsubishi Electric GX Works3 or the NDA-restricted GX Works3 Open Interface API.',
        'Export GX Works3 IEC 61131-10 XML (.gx3.xml) and Global Label CSV (.gx3.labels.csv), or use the FX5U Instruction List (.fx5u.il.txt) and Structured Text (.fx5u.st.txt).',
        `In GX Works3, create a MELSEC iQ-F project for CPU ${selection.cpuModel}, then use [Project] -> [Import File] -> [IEC61131-10 XML Format] or recreate rungs with the Reference Report.`,
        'Configure CPU Module Parameters & physical X/Y I/O allocations, press F4 (Convert) and Shift+Alt+F4 (Rebuild All) in GX Works3.',
      ];
    }
    if (formatId === 'gx3_iec61131_xml') {
      return [
        `Open GX Works3 and create/open a MELSEC iQ-F project targeting ${selection.cpuModel} (Firmware ${selection.firmwareVersion}).`,
        'Select [Project] -> [Import File] -> [IEC61131-10 XML Format] and choose the exported .gx3.xml file.',
        'Review imported Global Labels, POUs, timer/counter FB instances, and configure CPU Parameters manually.',
        'Run Rebuild All (Shift+Alt+F4) in GX Works3 to verify official compilation before simulation or download.',
      ];
    }
    if (formatId === 'gx3_label_csv') {
      return [
        `Open your GX Works3 ${selection.cpuModel} project and double-click Global Label -> Global in the Navigation pane.`,
        'Right-click the Global Label editor -> select Read from CSV File and load the exported UTF-16LE BOM .gx3.labels.csv file.',
        'Verify device assignments (X/Y/M/L/F/T/C/D) and data types before referencing labels in Ladder/ST POUs.',
      ];
    }
    if (formatId === 'mitsubishi_st') {
      return [
        `Open your GX Works3 ${selection.cpuModel} project and create a new Program POU with language Structured Text (ST).`,
        'Import the companion .gx3.labels.csv (or assign devices in Global/Local Labels), then paste the .fx5u.st.txt body into the ST editor.',
        'Press F4 (Convert) and Rebuild All (Shift+Alt+F4) inside GX Works3 to validate official compilation.',
      ];
    }
    return [
      `Create a new FX5U project targeting ${selection.cpuModel} (Firmware ${selection.firmwareVersion}) inside GX Works3.`,
      'Use the exported .fx5u.il.txt mnemonics and rung comments (plus .gx3.labels.csv for symbols) to enter or inspect the Ladder POUs in GX Works3.',
      'Configure CPU memory parameters (latch relays L, timers T 100ms base, counters C) and hardwired safety relays externally.',
      'Run Rebuild All (Shift+Alt+F4) inside GX Works3 to verify official compilation.',
    ];
  }

  if (selection.manufacturer === 'siemens') {
    return [
      `Open ${selection.engineeringSoftware} and create a project with ${selection.cpuModel} (Firmware ${selection.firmwareVersion}).`,
      'In the Project Tree under your CPU, expand "External sources" -> "Add new external file" and select the exported .scl file.',
      'Right-click the imported .scl source -> "Generate blocks from source" to create the Function Block.',
      'Create PLC Tags mapping physical inputs/outputs (%I, %Q), call the FB from OB1 [Main], and compile (Ctrl+B) inside TIA Portal.',
    ];
  }

  if (selection.manufacturer === 'rockwell') {
    return [
      `Open Studio 5000 Logix Designer and target controller ${selection.cpuModel} (${selection.firmwareVersion}).`,
      'Import the .L5X controller file (File -> Open / Import) or import routines into MainProgram -> MainRoutine.',
      'Map hardware Local:* module tags to your configured I/O chassis modules and run Verify Controller before downloading.',
    ];
  }

  if (selection.manufacturer === 'schneider') {
    return [
      `Open EcoStruxure Machine Expert and select controller ${selection.cpuModel}.`,
      'Go to Project -> Import PLCopenXML... and select the exported .plcopen.xml file.',
      'Map %IX/%QX hardware addresses in I/O Mapping and execute Build -> Generate Code.',
    ];
  }

  if (selection.manufacturer === 'omron') {
    return [
      `Open Sysmac Studio and create a project for ${selection.cpuModel} (${selection.firmwareVersion}).`,
      'Import the PLCopen XML POUs/variables via Sysmac Studio XML import or recreate via the .st.txt / .report.txt guide.',
      'Assign AT hardware I/O mappings under I/O Map and run Project -> Rebuild Controller.',
    ];
  }

  return [
    'Import the PLCopen XML (.plcopen.xml) or Structured Text (.st.txt) artifact into an IEC 61131-3 compliant IDE.',
    'Bind physical hardware I/O channels to project variables and compile in the target IDE before commissioning.',
  ];
}

function collectInstructionsAndDevicesSummary(
  project: PLCProject,
  targetAdapter: ReturnType<typeof manufacturerRegistry.getAdapter>
): {
  supported: string[];
  unsupported: Array<{ rungNumber: number; opcode: string; reason: string }>;
  networkCount: number;
  rungCount: number;
  instructionCount: number;
  deviceCount: number;
} {
  const supported = new Set<string>();
  const unsupported: Array<{ rungNumber: number; opcode: string; reason: string }> = [];
  const devices = new Set<string>();
  const catalogue = targetAdapter?.instructionCatalogue ?? [];
  const isMitsubishiTarget = targetAdapter?.id === 'mitsubishi';

  let networkCount = 0;
  let rungCount = 0;
  let instructionCount = 0;

  for (const prog of Array.isArray(project?.programs) ? project.programs : []) {
    if (!prog || !Array.isArray(prog.networks)) continue;
    for (const net of prog.networks) {
      if (!net) continue;
      networkCount += 1;
      for (const rung of Array.isArray(net.rungs) ? net.rungs : []) {
        if (!rung) continue;
        rungCount += 1;
        const seenElIds = new Set<string>();
        const allElements = [
          ...(Array.isArray(rung.elements) ? rung.elements : []),
          ...(Array.isArray(rung.outputInstructions) ? rung.outputInstructions : []),
        ];
        for (const el of allElements) {
          if (!el) continue;
          if (el.id) {
            if (seenElIds.has(el.id)) continue;
            seenElIds.add(el.id);
          }
          instructionCount += 1;
          const devAddr = el.device?.address?.trim().toUpperCase();
          if (devAddr && !isConstantText(devAddr)) devices.add(devAddr);

          if (el.kind === 'contact') {
            supported.add(`CONTACT:${el.contactType}`);
          } else if (el.kind === 'coil') {
            supported.add(`COIL:${el.coilType}`);
          } else if (el.kind === 'instruction') {
            for (const op of Array.isArray(el.operands) ? el.operands : []) {
              const oa = op?.reference?.address?.trim().toUpperCase();
              if (oa && !isConstantText(oa)) devices.add(oa);
            }
            const up = (el.opcode ?? '').trim().toUpperCase();
            if (!up) {
              unsupported.push({
                rungNumber: rung.rungNumber,
                opcode: '(EMPTY)',
                reason: 'Instruction has an empty opcode.',
              });
              continue;
            }
            if (isMitsubishiTarget) {
              const spec = findFX5UInstruction(up);
              if (spec) {
                supported.add(spec.mnemonic);
              } else {
                unsupported.push({
                  rungNumber: rung.rungNumber,
                  opcode: el.opcode,
                  reason: `${el.opcode} is not in the supported Mitsubishi MELSEC iQ-F FX5U instruction catalogue.`,
                });
              }
            } else if (!targetAdapter) {
              supported.add(up);
            } else {
              const match = catalogue.find(
                (c) =>
                  c.universalOpcode.toUpperCase() === up ||
                  c.vendorMnemonic.toUpperCase() === up
              );
              if (match && match.supported) {
                supported.add(up);
              } else {
                unsupported.push({
                  rungNumber: rung.rungNumber,
                  opcode: el.opcode,
                  reason: match
                    ? `${el.opcode} is flagged unsupported on ${targetAdapter.name}.`
                    : `Instruction "${el.opcode}" is not registered on ${targetAdapter.name}.`,
                });
              }
            }
          }
        }
      }
    }
  }

  return {
    supported: Array.from(supported).sort(),
    unsupported,
    networkCount,
    rungCount,
    instructionCount,
    deviceCount: devices.size,
  };
}

export class ExportCompatibilityChecker {
  private readonly registry: ExportFormatRegistry;

  constructor(registry: ExportFormatRegistry = defaultExportFormatRegistry) {
    this.registry = registry;
  }

  public check(
    project: PLCProject,
    selection: TargetExportSelection,
    formatId: ProjectFormatId
  ): UnifiedExportCompatibilityReport {
    const classification = this.registry.classifyFormat(formatId);
    const formatCap = this.registry.getFormat(formatId);
    const formatLabel = formatCap?.name ?? formatId;
    const vendorImportSteps = buildVendorImportInstructions(selection, formatId);

    const errors: UnifiedExportCompatibilityReport['errors'] = [];
    const warnings: UnifiedExportCompatibilityReport['warnings'] = [];
    const manualChangesRequired: string[] = [];

    if (!project || typeof project !== 'object' || !Array.isArray(project.programs) || project.programs.length === 0) {
      errors.push({
        code: 'EXP-CORRUPT-PROJECT',
        message: 'Project is incomplete or corrupted (missing programs array).',
        suggestion: 'Restore a valid project structure containing at least one program and network.',
      });
    }

    // 1 & 2 & 3: Manufacturer / CPU / Firmware Verification
    const targetCheck = manufacturerRegistry.verifyTargetSelection(
      selection.manufacturer,
      selection.cpuModel,
      selection.firmwareVersion
    );
    if (!targetCheck.ok || !targetCheck.adapter) {
      errors.push({
        code: 'EXP-TARGET-INVALID',
        message: targetCheck.error || 'Selected PLC manufacturer, CPU, or firmware is not supported.',
      });
    }

    const targetAdapter = targetCheck.adapter;

    // Cross-manufacturer mismatch check for Exchange targets
    const requiresConversionFirst =
      selection.manufacturer !== 'universal' &&
      project?.manufacturer !== selection.manufacturer;

    if (requiresConversionFirst && classification === 'EXCHANGE_FORMAT') {
      errors.push({
        code: 'EXP-CROSS-MFG-CONVERSION-REQUIRED',
        message: `Project uses ${(project?.manufacturer ?? 'unknown').toUpperCase()} conventions (${project?.plcModel ?? 'Unknown'}), which differ from export target ${selection.manufacturer.toUpperCase()} (${selection.cpuModel}). Convert project to ${selection.manufacturer.toUpperCase()} first.`,
        suggestion: 'Use "Convert Manufacturer" or convert target addressing before exporting an exchange file.',
      });
      manualChangesRequired.push(
        `Run cross-manufacturer conversion from ${(project?.manufacturer ?? 'unknown').toUpperCase()} to ${selection.manufacturer.toUpperCase()} and verify device addresses.`
      );
    }

    // 4 & 5 & 6: Universal Structural + Logic + Manufacturer Validation
    if (project && Array.isArray(project.programs) && project.programs.length > 0) {
      const structural = validatePLCProject(project);
      for (const iss of structural.diagnostics) {
        if (iss.severity === 'error') {
          errors.push({
            code: iss.code,
            message: iss.message,
            rungNumber: iss.rungNumber,
            suggestion: iss.suggestions?.[0],
          });
        } else if (iss.severity === 'warning') {
          warnings.push({
            code: iss.code,
            message: iss.message,
            rungNumber: iss.rungNumber,
            suggestion: iss.suggestions?.[0],
          });
        }
      }
    }

    const summaryStats = collectInstructionsAndDevicesSummary(project, targetAdapter);

    if (selection.manufacturer === 'mitsubishi' && project && Array.isArray(project.programs)) {
      const fx5uReport = validateFX5UProject(project, selection.cpuModel as FX5UCpuModel);
      const compat = buildGXWorks3CompatibilityReport(project, selection.cpuModel as FX5UCpuModel);
      for (const d of fx5uReport.diagnostics) {
        if (d.severity === 'error') {
          errors.push({
            code: d.errorCode,
            message: d.message,
            rungNumber: d.rungNumber,
            suggestion: d.suggestedCorrection,
          });
        } else if (d.severity === 'warning') {
          warnings.push({
            code: d.errorCode,
            message: d.message,
            rungNumber: d.rungNumber,
            suggestion: d.suggestedCorrection,
          });
        }
      }
      for (const u of compat.unsupportedInstructions) {
        if (!summaryStats.unsupported.some((x) => x.opcode === u.opcode && x.rungNumber === u.rungNumber)) {
          summaryStats.unsupported.push({
            rungNumber: u.rungNumber,
            opcode: u.opcode,
            reason: u.reason,
          });
        }
      }
      // Check FX5U built-in terminal limits on 32/64/80-pt models
      const builtInPts = targetCheck.model?.builtInInputs;
      if (builtInPts !== undefined) {
        for (const p of project.programs) {
          for (const n of p?.networks ?? []) {
            for (const r of n?.rungs ?? []) {
              for (const el of r?.elements ?? []) {
                const addr = el?.device?.address?.trim().toUpperCase() ?? '';
                if (/^[XY][0-7]+$/.test(addr)) {
                  const octVal = parseInt(addr.slice(1), 8);
                  if (octVal >= builtInPts) {
                    warnings.push({
                      code: 'FX5U-EXPANSION-IO',
                      message: `Rung ${r.rungNumber}: Device "${addr}" exceeds ${selection.cpuModel} built-in terminals (${builtInPts} pts) and requires an FX5 extension module in GX Works3.`,
                      rungNumber: r.rungNumber,
                    });
                  }
                }
              }
            }
          }
        }
      }
    } else if (targetAdapter && !requiresConversionFirst && project && Array.isArray(project.programs)) {
      const mfgRes = targetAdapter.validateProject(project, {
        cpuModel: selection.cpuModel,
        firmwareVersion: selection.firmwareVersion,
      });
      for (const iss of mfgRes.issues) {
        if (iss.severity === 'error') {
          errors.push({
            code: iss.errorCode,
            message: iss.message,
            rungNumber: iss.rungNumber,
            suggestion: iss.suggestion,
          });
        } else if (iss.severity === 'warning') {
          warnings.push({
            code: iss.errorCode,
            message: iss.message,
            rungNumber: iss.rungNumber,
            suggestion: iss.suggestion,
          });
        }
      }
    }

    // 7. Unresolved imported elements check
    const rawUnresolved = project?.metadata?.unresolvedElements;
    const unresolved = Array.isArray(rawUnresolved) ? rawUnresolved : [];
    if (unresolved.length > 0) {
      warnings.push({
        code: 'EXP-UNRESOLVED-ELEMENTS',
        message: `${unresolved.length} vendor-specific element(s) from prior import are preserved in metadata and must be reviewed manually.`,
      });
      manualChangesRequired.push(
        `Review ${unresolved.length} preserved vendor-specific instruction(s) that do not auto-map into portable exchange formats.`
      );
    }

    manualChangesRequired.push(
      `Confirm physical wiring polarity, hardware I/O modules, and hardwired safety circuits (ISO 13849 / IEC 62061) in ${selection.engineeringSoftware}.`
    );
    if (classification === 'NATIVE_PROJECT') {
      manualChangesRequired.push(
        `Native proprietary binary (${formatCap?.extensions.join(', ') || formatId}) is not generated directly; use a verified Exchange Format or Engineering Documentation instead.`
      );
    }

    // 8. Final verification status & export permission
    let verificationStatus: UnifiedExportCompatibilityReport['verificationStatus'];
    let canExport = true;

    if (classification === 'NATIVE_PROJECT') {
      verificationStatus = 'UNSUPPORTED_NATIVE_FORMAT';
      canExport = false;
    } else if (
      errors.length > 0 ||
      (classification === 'EXCHANGE_FORMAT' && summaryStats.unsupported.length > 0)
    ) {
      verificationStatus = 'BLOCKED_ERRORS';
      canExport = classification === 'DOCUMENTATION' || classification === 'INTERNAL_BACKUP';
    } else if (warnings.length > 0) {
      verificationStatus = 'WARNINGS_REQUIRE_REVIEW';
      canExport = true;
    } else {
      verificationStatus = 'READY_FOR_EXCHANGE_EXPORT';
      canExport = true;
    }

    const limitations = [
      ...(formatCap?.limitations ?? []),
      'NOT verified or compiled in official vendor PLC engineering software.',
    ];

    return {
      generatedAt: new Date().toISOString(),
      projectName: project?.name ?? 'Untitled_PLC_Project',
      sourceManufacturer: project?.manufacturer ?? 'universal',
      targetSelection: selection,
      exportFormat: formatId,
      formatLabel,
      formatClassification: classification,
      verificationStatus,
      canExport,
      requiresConversionFirst,
      officialSoftwareTested: false,
      errorCount: errors.length,
      warningCount: warnings.length,
      supportedInstructions: summaryStats.supported,
      unsupportedInstructions: summaryStats.unsupported,
      errors,
      warnings,
      manualChangesRequired,
      vendorImportSteps,
      limitations,
    };
  }

  public summarize(
    project: PLCProject,
    selection: TargetExportSelection,
    formatId: ProjectFormatId
  ): ExportPreviewSummary {
    const adapter = manufacturerRegistry.getAdapter(selection.manufacturer);
    const stats = collectInstructionsAndDevicesSummary(project, adapter);
    const report = this.check(project, selection, formatId);
    const family = adapter?.families.find((f) => f.id === selection.familyId);

    return {
      plcModel: family?.name ?? project?.plcModel ?? selection.cpuModel,
      cpuType: selection.cpuModel,
      engineeringSoftware: selection.engineeringSoftware,
      softwareVersion: selection.firmwareVersion,
      networkCount: stats.networkCount,
      rungCount: stats.rungCount,
      instructionCount: stats.instructionCount,
      deviceCount: stats.deviceCount,
      supportedInstructions: report.supportedInstructions,
      unsupportedInstructions: report.unsupportedInstructions,
      compatibilityWarnings: report.warnings.map((w) => ({
        code: w.code,
        message: w.message,
        rungNumber: w.rungNumber,
      })),
      blockingErrors: report.errors.map((e) => ({
        code: e.code,
        message: e.message,
        rungNumber: e.rungNumber,
      })),
      readyForExport: report.canExport,
    };
  }
}

export const defaultExportCompatibilityChecker = new ExportCompatibilityChecker();
