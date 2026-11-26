import type { ManufacturerIdentifier, PLCProject } from '../../shared-types/src/index.ts';
import { validatePLCProject } from '../../plc-validation/src/index.ts';
import { manufacturerRegistry } from '../../../manufacturers/core/index.ts';
import {
  buildGXWorks3CompatibilityReport,
  validateFX5UProject,
  type FX5UCpuModel,
} from '../../../manufacturers/mitsubishi/index.ts';
import { getFormatCapability } from './compatibility/index.ts';
import type {
  ExportClassification,
  ExportFormatOption,
  ProjectFormatId,
  TargetExportSelection,
  UnifiedExportCompatibilityReport,
} from './types/index.ts';

const NATIVE_BLOCKED_FORMATS = new Set<ProjectFormatId>([
  'mitsubishi_gx3',
  'siemens_ap18',
  'rockwell_acd',
  'omron_smc2',
  'schneider_project',
]);

const EXCHANGE_FORMATS = new Set<ProjectFormatId>([
  'mitsubishi_il',
  'siemens_scl',
  'siemens_scl_awl',
  'rockwell_l5x',
  'plcopen_xml',
  'iec_st',
]);

const DOCUMENTATION_FORMATS = new Set<ProjectFormatId>([
  'generic_pdf_doc',
  'generic_html_doc',
  'human_report',
  'generic_csv_io',
  'generic_csv_symbols',
  'ladder_svg',
]);

const INTERNAL_BACKUP_FORMATS = new Set<ProjectFormatId>([
  'plcgenius_json',
  'compat_json',
]);

export function classifyExportFormat(formatId: ProjectFormatId): ExportClassification {
  if (NATIVE_BLOCKED_FORMATS.has(formatId)) return 'NATIVE_PROJECT';
  if (EXCHANGE_FORMATS.has(formatId)) return 'EXCHANGE_FORMAT';
  if (INTERNAL_BACKUP_FORMATS.has(formatId)) return 'INTERNAL_BACKUP';
  return 'DOCUMENTATION';
}

export function resolveDefaultTargetSelection(project: PLCProject): TargetExportSelection {
  const adapter =
    manufacturerRegistry.getAdapter(project.manufacturer) ??
    manufacturerRegistry.getAdapter('mitsubishi')!;
  const matchedFamily =
    adapter.families.find((f) =>
      f.models.some((m) => m.id === project.plcModel || m.name === project.plcModel)
    ) ?? adapter.families[0];
  const matchedModel =
    matchedFamily?.models.find((m) => m.id === project.plcModel || m.name === project.plcModel) ??
    matchedFamily?.models[0];
  const matchedFirmware =
    matchedModel?.firmwareVersions.find((fw) => fw.version === project.firmwareVersion)?.version ??
    matchedModel?.defaultFirmware ??
    project.firmwareVersion ??
    '1.0';

  return {
    manufacturer: adapter.id,
    familyId: matchedFamily?.id ?? 'generic-iec',
    cpuModel: matchedModel?.id ?? project.plcModel ?? 'Generic IEC 61131-3',
    firmwareVersion: matchedFirmware,
    engineeringSoftware: matchedFamily?.engineeringSoftware ?? adapter.engineeringSoftware,
  };
}

const NATIVE_FORMAT_BY_MFG: Record<
  string,
  { id: ProjectFormatId; label: string; ext: string; reason: string }
> = {
  mitsubishi: {
    id: 'mitsubishi_gx3',
    label: 'GX Works3 Native Project Archive (.gx3)',
    ext: '.gx3',
    reason:
      'Proprietary binary Mitsubishi Electric format. PLC GENIUS never fabricates fake .gx3 archives.',
  },
  siemens: {
    id: 'siemens_ap18',
    label: 'TIA Portal Project Archive (.ap18 / .zap18)',
    ext: '.ap18',
    reason:
      'Proprietary binary TIA Portal format (requires Siemens TIA Openness on Windows).',
  },
  rockwell: {
    id: 'rockwell_acd',
    label: 'Studio 5000 Binary Project (.ACD)',
    ext: '.ACD',
    reason: 'Proprietary Studio 5000 binary container. Use Studio 5000 L5X XML (.L5X) instead.',
  },
  omron: {
    id: 'omron_smc2',
    label: 'Sysmac Studio Native Project (.smc2)',
    ext: '.smc2',
    reason: 'Proprietary Sysmac Studio binary archive. Use PLCopen XML (.plcopen.xml) instead.',
  },
  schneider: {
    id: 'schneider_project',
    label: 'EcoStruxure Machine Expert Project (.project)',
    ext: '.project',
    reason: 'Proprietary EcoStruxure binary archive. Use PLCopen XML (.plcopen.xml) instead.',
  },
};

/**
 * Returns strictly the formats genuinely implemented or explicitly unsupported for the
 * selected Manufacturer + Family + CPU + Engineering Software.
 */
export function listExportFormatsForTarget(
  selection: TargetExportSelection
): ExportFormatOption[] {
  const options: ExportFormatOption[] = [];

  // 1. Native Project Export status (Honest — never fabricated)
  const nativeSpec = NATIVE_FORMAT_BY_MFG[selection.manufacturer];
  if (nativeSpec) {
    options.push({
      formatId: nativeSpec.id,
      classification: 'NATIVE_PROJECT',
      label: nativeSpec.label,
      fileExtension: nativeSpec.ext,
      supported: false,
      officialSoftwareTested: false,
      description: `Direct ${selection.engineeringSoftware} native binary archive is currently unsupported.`,
      limitations: [nativeSpec.reason],
    });
  }

  // 2. Manufacturer-Filtered Exchange Format Export
  if (selection.manufacturer === 'mitsubishi') {
    options.push(
      {
        formatId: 'mitsubishi_il',
        classification: 'EXCHANGE_FORMAT',
        label: 'Mitsubishi FX5U/FX5UC Instruction List (.fx5u.il.txt)',
        fileExtension: '.fx5u.il.txt',
        supported: true,
        officialSoftwareTested: false,
        description:
          'Step-numbered GX Works3 IL mnemonic listing (LD/LDI/LDP/AND/OR/ORB/ANB/OUT/SET/RST/MOV/ADD/SUB/MUL/DIV/CMP).',
        limitations: [
          'GX Works3 primarily imports FBD/LD/ST via PLCopen XML or manual ladder/ST entry rather than raw FX3U IL text.',
          'Follow the attached GX Works3 recreation steps and verify inside official GX Works3.',
        ],
      },
      {
        formatId: 'plcopen_xml',
        classification: 'EXCHANGE_FORMAT',
        label: 'PLCopen XML Exchange Subset (.plcopen.xml)',
        fileExtension: '.plcopen.xml',
        supported: true,
        experimental: true,
        officialSoftwareTested: false,
        description:
          'IEC 61131-10 TC6 0201 XML containing POU variables and LD rungs for GX Works3 / IEC exchange testing.',
        limitations: [
          'GX Works3 imports PLCopen XML labels/POUs with version-specific rules; hardware parameters must be set inside GX Works3.',
        ],
      }
    );
  } else if (selection.manufacturer === 'siemens') {
    options.push({
      formatId: 'siemens_scl',
      classification: 'EXCHANGE_FORMAT',
      label: 'Siemens TIA Portal External SCL Source (.scl)',
      fileExtension: '.scl',
      supported: true,
      officialSoftwareTested: false,
      description:
        'IEC 61131-3 External Source (.scl) importable via TIA Portal "External sources -> Generate blocks from source".',
      limitations: [
        'Compiles to an SCL Function Block in TIA Portal rather than graphical LAD network objects; call the generated FB from OB1.',
      ],
    });
  } else if (selection.manufacturer === 'rockwell') {
    options.push({
      formatId: 'rockwell_l5x',
      classification: 'EXCHANGE_FORMAT',
      label: 'Rockwell Studio 5000 L5X XML (.L5X)',
      fileExtension: '.L5X',
      supported: true,
      officialSoftwareTested: false,
      description:
        'Documented RSLogix5000Content XML v1.0 with Controller tags and RLL neutral-text rungs (XIC/XIO/OTE/OTL/OTU/TON/CTU/MOV/Math).',
      limitations: [
        'Covers RLL routines and base Controller tags; configure hardware I/O modules (Local:1:I / Local:2:O) inside Studio 5000 before import.',
      ],
    });
  } else if (selection.manufacturer === 'omron' || selection.manufacturer === 'schneider') {
    options.push(
      {
        formatId: 'plcopen_xml',
        classification: 'EXCHANGE_FORMAT',
        label:
          selection.manufacturer === 'schneider'
            ? 'PLCopen XML for EcoStruxure Machine Expert (.plcopen.xml)'
            : 'PLCopen XML for Sysmac Studio (.plcopen.xml)',
        fileExtension: '.plcopen.xml',
        supported: true,
        officialSoftwareTested: false,
        description: `IEC 61131-10 TC6 0201 exchange XML compatible with ${selection.engineeringSoftware} PLCopen import workflows.`,
        limitations: [
          `Software logic POU/variables only; physical I/O bus and EtherCAT/Modbus mappings must be assigned inside ${selection.engineeringSoftware}.`,
        ],
      },
      {
        formatId: 'iec_st',
        classification: 'EXCHANGE_FORMAT',
        label: 'IEC 61131-3 Structured Text Listing (.st.txt)',
        fileExtension: '.st.txt',
        supported: true,
        officialSoftwareTested: false,
        description: `Structured Text equivalent for reference or pasting into an ST POU inside ${selection.engineeringSoftware}.`,
        limitations: ['Reference IEC ST listing only.'],
      }
    );
  } else {
    options.push(
      {
        formatId: 'plcopen_xml',
        classification: 'EXCHANGE_FORMAT',
        label: 'IEC 61131-10 PLCopen XML (.plcopen.xml)',
        fileExtension: '.plcopen.xml',
        supported: true,
        officialSoftwareTested: false,
        description: 'Vendor-neutral IEC 61131-10 TC6 0201 ladder interchange XML.',
        limitations: ['Generic IEC subset; vendor I/O configuration is separate.'],
      },
      {
        formatId: 'iec_st',
        classification: 'EXCHANGE_FORMAT',
        label: 'IEC 61131-3 Structured Text (.st.txt)',
        fileExtension: '.st.txt',
        supported: true,
        officialSoftwareTested: false,
        description: 'Portable IEC 61131-3 Structured Text representation.',
        limitations: ['Reference text only.'],
      }
    );
  }

  // 3. Documentation Exports (Always available for visual & engineering handoff)
  options.push(
    {
      formatId: 'generic_pdf_doc',
      classification: 'DOCUMENTATION',
      label: 'PDF Engineering Documentation Dossier (.pdf)',
      fileExtension: '.pdf',
      supported: true,
      officialSoftwareTested: false,
      description: 'Printable engineering package with CPU target, device table, rungs, and safety notices.',
      limitations: ['Documentation only — not an executable PLC file.'],
    },
    {
      formatId: 'human_report',
      classification: 'DOCUMENTATION',
      label: `${selection.engineeringSoftware} Recreation & Verification Guide (.report.txt)`,
      fileExtension: '.report.txt',
      supported: true,
      officialSoftwareTested: false,
      description: `Rung-by-rung logic, instruction mnemonics, compatibility report, and ${selection.engineeringSoftware} entry steps.`,
      limitations: ['Human-readable engineering guide only.'],
    },
    {
      formatId: 'generic_html_doc',
      classification: 'DOCUMENTATION',
      label: 'HTML Ladder Dossier (.doc.html)',
      fileExtension: '.doc.html',
      supported: true,
      officialSoftwareTested: false,
      description: 'Standalone HTML report suitable for printing or browser Save-as-PDF.',
      limitations: ['Documentation artifact only.'],
    },
    {
      formatId: 'generic_csv_io',
      classification: 'DOCUMENTATION',
      label: 'CSV Device & I/O Address Table (.io.csv)',
      fileExtension: '.io.csv',
      supported: true,
      officialSoftwareTested: false,
      description: 'All addressed inputs, outputs, relays, timers, counters, and cross-references.',
      limitations: ['Tabular address reference only.'],
    },
    {
      formatId: 'generic_csv_symbols',
      classification: 'DOCUMENTATION',
      label: 'CSV Symbol & Tag Table (.symbols.csv)',
      fileExtension: '.symbols.csv',
      supported: true,
      officialSoftwareTested: false,
      description: 'Symbol/tag declarations importable or reviewable in spreadsheets.',
      limitations: ['Tabular tag reference only.'],
    },
    {
      formatId: 'ladder_svg',
      classification: 'DOCUMENTATION',
      label: 'Vector Ladder Schematic (.ladder.svg)',
      fileExtension: '.ladder.svg',
      supported: true,
      officialSoftwareTested: false,
      description: 'Clean scalable SVG diagram of the ladder network.',
      limitations: ['Visual vector graphic only.'],
    }
  );

  // 4. Internal Backup / Developer Menu (explicitly separated)
  options.push(
    {
      formatId: 'plcgenius_json',
      classification: 'INTERNAL_BACKUP',
      label: 'PLC GENIUS Project Archive (.plc.json)',
      fileExtension: '.plc.json',
      supported: true,
      officialSoftwareTested: false,
      description: 'Lossless internal backup & restore format for PLC GENIUS (Schema v2.0.0).',
      limitations: ['For backing up/reopening inside PLC GENIUS only — not opened by vendor PLC software.'],
    },
    {
      formatId: 'compat_json',
      classification: 'INTERNAL_BACKUP',
      label: 'Verification & Compatibility Record (.compat.json)',
      fileExtension: '.compat.json',
      supported: true,
      officialSoftwareTested: false,
      description: 'Structured JSON snapshot of pre-export checks and vendor compatibility metadata.',
      limitations: ['QA / developer inspection artifact only.'],
    }
  );

  return options;
}

export function buildVendorImportInstructions(
  selection: TargetExportSelection,
  formatId: ProjectFormatId
): string[] {
  if (selection.manufacturer === 'mitsubishi') {
    if (formatId === 'mitsubishi_gx3') {
      return [
        `Native .gx3 binary files cannot be generated directly outside Mitsubishi Electric GX Works3.`,
        `Export the Mitsubishi FX5U Instruction List (.fx5u.il.txt) and Human-Readable Guide (.report.txt) from PLC GENIUS.`,
        `In GX Works3, create a new MELSEC iQ-F project for CPU ${selection.cpuModel}, configure Module Parameters & physical X/Y I/O ranges, and enter or verify each rung in the Ladder/ST editor.`,
        `Press F4 (Convert) and Shift+Alt+F4 (Rebuild All) in GX Works3 to compile with zero errors before simulator/PLC testing.`,
      ];
    }
    return [
      `Create a new FX5U project targeting ${selection.cpuModel} (Firmware ${selection.firmwareVersion}) inside GX Works3.`,
      formatId === 'plcopen_xml'
        ? `Use GX Works3's PLCopen XML / label import tools or verify POU mappings manually in the navigation tree.`
        : `Use the exported .fx5u.il.txt mnemonics and rung comments as an engineering template to construct the Ladder / Structured Ladder blocks in GX Works3.`,
      `Configure CPU memory parameters (latch relays L, timers T 100ms base, counters C) and hardwired safety relays externally (never rely solely on software ladder for E-Stop).`,
      `Run Rebuild All (Shift+Alt+F4) inside GX Works3 to verify official compilation.`,
    ];
  }

  if (selection.manufacturer === 'siemens') {
    return [
      `Open ${selection.engineeringSoftware} and create a project with ${selection.cpuModel} (Firmware ${selection.firmwareVersion}).`,
      `In the Project Tree under your CPU, expand "External sources" -> click "Add new external file" and select the exported .scl file.`,
      `Right-click the imported .scl source -> choose "Generate blocks from source" to create the Function Block.`,
      `Create PLC Tags mapping physical inputs/outputs (%I, %Q) referenced by the program, call the generated FB from OB1 [Main], and compile (Ctrl+B) inside TIA Portal.`,
    ];
  }

  if (selection.manufacturer === 'rockwell') {
    return [
      `Open Studio 5000 Logix Designer and target controller ${selection.cpuModel} (${selection.firmwareVersion}).`,
      `Either import the .L5X controller file directly (File -> Open / Import) or use Tools -> Import -> Routines / Rungs into MainProgram -> MainRoutine.`,
      `In Studio 5000's Import Configuration dialog, map Local hardware module I/O tags (e.g. Local:1:I.Data.0) to your configured I/O chassis modules.`,
      `Verify all controller tags, Timer .PRE millisecond values (1 ms Logix timebase), and run Verify Controller before downloading.`,
    ];
  }

  if (selection.manufacturer === 'schneider') {
    return [
      `Open EcoStruxure Machine Expert and select controller ${selection.cpuModel}.`,
      `Go to Project -> Import PLCopenXML... and select the exported .plcopen.xml file.`,
      `Map %IX/%QX addresses in your TM3 / embedded I/O Hardware Mapping tab and execute Build -> Generate Code.`,
    ];
  }

  if (selection.manufacturer === 'omron') {
    return [
      `Open Sysmac Studio and create a project for ${selection.cpuModel} (${selection.firmwareVersion}).`,
      `Import the PLCopen XML POUs/variables via Sysmac Studio's XML import tools or recreate via the .st.txt / .report.txt engineering guide.`,
      `Assign AT hardware I/O mappings under I/O Map and run Project -> Rebuild Controller before testing.`,
    ];
  }

  return [
    `Import the PLCopen XML (.plcopen.xml) or Structured Text (.st.txt) artifact into an IEC 61131-3 compliant IDE (CODESYS, OpenPLC, TwinCAT, etc.).`,
    `Bind physical hardware I/O channels to project variables and compile using the target IDE before commissioning.`,
  ];
}

function collectInstructionsSummary(
  project: PLCProject,
  targetAdapter: ReturnType<typeof manufacturerRegistry.getAdapter>
): { supported: string[]; unsupported: Array<{ rungNumber: number; opcode: string; reason: string }> } {
  const supported = new Set<string>();
  const unsupported: Array<{ rungNumber: number; opcode: string; reason: string }> = [];
  const catalogue = targetAdapter?.instructionCatalogue ?? [];

  for (const prog of project.programs) {
    for (const net of prog.networks) {
      for (const rung of net.rungs) {
        for (const el of rung.elements) {
          if (el.kind === 'contact') {
            supported.add(`CONTACT:${el.contactType}`);
          } else if (el.kind === 'coil') {
            supported.add(`COIL:${el.coilType}`);
          } else {
            const up = el.opcode.toUpperCase();
            const match = catalogue.find(
              (c) => c.universalOpcode.toUpperCase() === up || c.vendorMnemonic.toUpperCase() === up
            );
            if (!targetAdapter || (match && match.supported)) {
              supported.add(up);
            } else if (match && !match.supported) {
              unsupported.push({
                rungNumber: rung.rungNumber,
                opcode: el.opcode,
                reason: `${el.opcode} is not supported on ${targetAdapter.name}.`,
              });
            } else {
              supported.add(up);
            }
          }
        }
      }
    }
  }

  return { supported: Array.from(supported).sort(), unsupported };
}

/**
 * Runs 8-point Pre-Export Compatibility Verification across manufacturer, CPU,
 * firmware, instructions, device addressing, parameters, unresolved features, and format capability.
 */
export function evaluateExportCompatibility(
  project: PLCProject,
  selection: TargetExportSelection,
  formatId: ProjectFormatId
): UnifiedExportCompatibilityReport {
  const classification = classifyExportFormat(formatId);
  const formatCap = getFormatCapability(formatId);
  const formatLabel = formatCap?.name ?? formatId;
  const vendorImportSteps = buildVendorImportInstructions(selection, formatId);

  const errors: UnifiedExportCompatibilityReport['errors'] = [];
  const warnings: UnifiedExportCompatibilityReport['warnings'] = [];
  const manualChangesRequired: string[] = [];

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

  // Cross-manufacturer mismatch check for Exchange/Native targets
  const requiresConversionFirst =
    selection.manufacturer !== 'universal' &&
    project.manufacturer !== selection.manufacturer;

  if (requiresConversionFirst && classification === 'EXCHANGE_FORMAT') {
    errors.push({
      code: 'EXP-CROSS-MFG-CONVERSION-REQUIRED',
      message: `Project uses ${project.manufacturer.toUpperCase()} conventions (${project.plcModel}), which differ from export target ${selection.manufacturer.toUpperCase()} (${selection.cpuModel}). Convert project to ${selection.manufacturer.toUpperCase()} first.`,
      suggestion: 'Use "Convert Project for Target PLC" before exporting an exchange file.',
    });
    manualChangesRequired.push(
      `Run cross-manufacturer conversion from ${project.manufacturer.toUpperCase()} to ${selection.manufacturer.toUpperCase()} and verify device addresses.`
    );
  }

  // 4 & 5 & 6: Universal Structural + Target Manufacturer Address/Instruction/Parameter Validation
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

  const instSummary = collectInstructionsSummary(project, targetAdapter);

  if (selection.manufacturer === 'mitsubishi') {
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
      if (!instSummary.unsupported.some((x) => x.opcode === u.opcode && x.rungNumber === u.rungNumber)) {
        instSummary.unsupported.push({
          rungNumber: u.rungNumber,
          opcode: u.opcode,
          reason: u.reason,
        });
      }
    }
    // Check FX5U built-in terminal limits on 32/64/80-pt models (informational expansion warning)
    const builtInPts = targetCheck.model?.builtInInputs;
    if (builtInPts !== undefined) {
      for (const p of project.programs) {
        for (const n of p.networks) {
          for (const r of n.rungs) {
            for (const el of r.elements) {
              const addr = el.device.address.trim().toUpperCase();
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
  } else if (targetAdapter && !requiresConversionFirst) {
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
  const rawUnresolved = project.metadata?.unresolvedElements;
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

  // Honest manual engineering reminders
  manualChangesRequired.push(
    `Confirm physical wiring polarity, hardware I/O modules, and hardwired safety circuits (ISO 13849 / IEC 62061) in ${selection.engineeringSoftware}.`
  );
  if (classification === 'NATIVE_PROJECT') {
    manualChangesRequired.push(
      `Native proprietary binary (${formatCap?.extensions.join(', ') || formatId}) is not generated directly; use a supported Exchange Format or Engineering Guide instead.`
    );
  }

  // 8. Final verification status & export permission
  let verificationStatus: UnifiedExportCompatibilityReport['verificationStatus'];
  let canExport = true;

  if (classification === 'NATIVE_PROJECT') {
    verificationStatus = 'UNSUPPORTED_NATIVE_FORMAT';
    canExport = false;
  } else if (errors.length > 0 || (classification === 'EXCHANGE_FORMAT' && instSummary.unsupported.length > 0)) {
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
    projectName: project.name,
    sourceManufacturer: project.manufacturer,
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
    supportedInstructions: instSummary.supported,
    unsupportedInstructions: instSummary.unsupported,
    errors,
    warnings,
    manualChangesRequired: Array.from(new Set(manualChangesRequired)),
    vendorImportSteps,
    limitations: Array.from(new Set(limitations)),
  };
}

export function formatUnifiedEngineeringReport(
  project: PLCProject,
  report: UnifiedExportCompatibilityReport
): string {
  const lines: string[] = [
    '================================================================================',
    `PLC GENIUS — ENGINEERING DOCUMENTATION & ${report.targetSelection.engineeringSoftware.toUpperCase()} GUIDE`,
    '================================================================================',
    `Project Name        : ${project.name}`,
    `Target Manufacturer : ${report.targetSelection.manufacturer.toUpperCase()}`,
    `Target PLC Family   : ${report.targetSelection.familyId}`,
    `Target CPU Model    : ${report.targetSelection.cpuModel}`,
    `Firmware Version    : ${report.targetSelection.firmwareVersion}`,
    `Engineering Software: ${report.targetSelection.engineeringSoftware}`,
    `Export Format       : ${report.formatLabel}`,
    `Verification Status : ${report.verificationStatus}`,
    `Official IDE Tested : NO (officialSoftwareTested = false)`,
    '--------------------------------------------------------------------------------',
    `COMPATIBILITY SUMMARY (${report.errorCount} error(s), ${report.warningCount} warning(s))`,
    `  Supported Instructions  : ${report.supportedInstructions.join(', ') || 'None'}`,
    `  Unsupported Instructions: ${report.unsupportedInstructions.length}`,
  ];

  for (const e of report.errors) {
    lines.push(`  [ERROR ${e.code}] ${e.message}`);
  }
  for (const w of report.warnings) {
    lines.push(`  [WARN  ${w.code}] ${w.message}`);
  }

  lines.push('--------------------------------------------------------------------------------');
  lines.push('PROGRAM RUNGS');
  for (const p of project.programs) {
    for (const n of p.networks) {
      for (const r of n.rungs) {
        lines.push(`  Rung ${r.rungNumber}: ${r.label}${r.comment ? ` — ${r.comment}` : ''}`);
        const summary = r.elements
          .map((el) =>
            el.kind === 'contact'
              ? `[${el.contactType} ${el.device.address}${el.device.symbol ? `(${el.device.symbol})` : ''}]`
              : el.kind === 'coil'
                ? `(${el.coilType} ${el.device.address}${el.device.symbol ? `(${el.device.symbol})` : ''})`
                : `{${el.opcode} ${el.device.address} ${el.operands.map((o) => o.reference.address).join(',')}}`
          )
          .join(' -> ');
        lines.push(`    ${summary}`);
      }
    }
  }

  lines.push('--------------------------------------------------------------------------------');
  lines.push(`MANUAL CHANGES & ${report.targetSelection.engineeringSoftware.toUpperCase()} IMPORT STEPS`);
  report.vendorImportSteps.forEach((step, idx) => {
    lines.push(`  ${idx + 1}. ${step}`);
  });
  report.manualChangesRequired.forEach((req) => {
    lines.push(`  * Manual Review: ${req}`);
  });
  lines.push('================================================================================');
  return lines.join('\n');
}
