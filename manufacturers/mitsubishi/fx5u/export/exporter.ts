import type { PLCProject } from '../../../../packages/shared-types/src/index.ts';
import { serializeProject } from '../../../../packages/ladder-core/src/index.ts';
import type {
  FX5UCpuModel,
  FX5UDeviceCode,
  GXWorks3CompatibilityReport,
  GXWorks3FormatCapability,
  MitsubishiExportBundle,
  MitsubishiProgramIR,
} from '../../shared/types.ts';
import {
  compileProjectToMitsubishiIR,
  formatMitsubishiInstructionList,
} from '../compiler/index.ts';
import { parseFX5UDeviceAddress } from '../devices/index.ts';
import { validateFX5UProject } from '../validation/index.ts';

/**
 * Documented GX Works3 format capability matrix.
 * Explicitly honest about proprietary .gx3 limitations and official verification boundaries.
 */
export const GX_WORKS3_FORMAT_CAPABILITIES: GXWorks3FormatCapability[] = [
  {
    formatId: 'plc-genius-json',
    formatName: 'PLC GENIUS Universal Ladder JSON',
    fileExtension: '.plc.json',
    supportLevel: 'SUPPORTED',
    canExportHere: true,
    verifiedInOfficialGXWorks3: false,
    summary:
      'Complete lossless export of the structured universal ladder model, explicit connectivity graph, branches, symbols, comments, and Mitsubishi FX5U metadata.',
    limitations: [
      'Internal PLC GENIUS exchange format — not directly importable into Mitsubishi GX Works3.',
    ],
  },
  {
    formatId: 'mitsubishi-il',
    formatName: 'Mitsubishi FX5U Instruction List (Reference IL)',
    fileExtension: '.il.txt',
    supportLevel: 'SUPPORTED',
    canExportHere: true,
    verifiedInOfficialGXWorks3: false,
    summary:
      'Step-numbered FX5U mnemonic listing (LD, LDI, AND, ANI, OR, ORB, ANB, OUT, SET, RST, MOV, ADD, SUB, MUL, DIV, etc.) suitable for engineering review and manual entry.',
    limitations: [
      'Reference textual listing only; GX Works3 for MELSEC iQ-F FX5U primarily uses Ladder, FBD/LD, and Structured Text (ST) editors rather than raw legacy IL file import.',
      'Not compiled or verified inside official GX Works3 software.',
    ],
  },
  {
    formatId: 'human-readable-report',
    formatName: 'Human-Readable Engineering Ladder Report',
    fileExtension: '.report.txt',
    supportLevel: 'SUPPORTED',
    canExportHere: true,
    verifiedInOfficialGXWorks3: false,
    summary:
      'Structured engineering report listing CPU target, rung-by-rung logic, device usage, special relays (SM402), IL steps, and FX5U validation diagnostics.',
    limitations: ['Documentation and peer-review artifact only.'],
  },
  {
    formatId: 'plcopen-xml',
    formatName: 'PLCopen XML (IEC 61131-10)',
    fileExtension: '.xml',
    supportLevel: 'PARTIAL_REFERENCE_ONLY',
    canExportHere: false,
    verifiedInOfficialGXWorks3: false,
    summary:
      'GX Works3 supports partial PLCopen XML import/export for select IEC 61131-3 POU types depending on GX Works3 version and CPU series, with vendor-specific extensions.',
    limitations: [
      'Mitsubishi FX5U-specific devices, CPU parameters, and module configurations are not fully portable via generic PLCopen XML.',
      'Not enabled as a certified GX Works3 export in PLC GENIUS without official GX Works3 round-trip verification.',
    ],
  },
  {
    formatId: 'gx3-native',
    formatName: 'Mitsubishi GX Works3 Native Project (.gx3)',
    fileExtension: '.gx3',
    supportLevel: 'UNSUPPORTED_PROPRIETARY',
    canExportHere: false,
    verifiedInOfficialGXWorks3: false,
    summary:
      'Proprietary binary Mitsubishi Electric engineering project format. PLC GENIUS does NOT fabricate or reverse-engineer .gx3 files.',
    limitations: [
      'Native .gx3 generation is unsupported because the binary format is proprietary to Mitsubishi Electric and requires official GX Works3 verification.',
      'Use the Instruction List and Human-Readable Engineering Report to build and verify the project inside official GX Works3.',
    ],
  },
];

function collectProjectMetrics(project: PLCProject, ir: MitsubishiProgramIR): {
  deviceFamiliesUsed: FX5UDeviceCode[];
  specialRelaysUsed: string[];
  supportedMnemonics: string[];
} {
  const families = new Set<FX5UDeviceCode>();
  const specialRelays = new Set<string>();
  const mnemonics = new Set<string>();

  for (const step of ir.steps) {
    if (!step.unsupported && step.instruction !== 'END') {
      mnemonics.add(step.instruction);
    }
    for (const op of step.operands) {
      const parsed = parseFX5UDeviceAddress(op);
      if (parsed.valid && parsed.code) {
        families.add(parsed.code);
        if (parsed.code === 'SM') {
          specialRelays.add(parsed.normalized);
        }
      }
    }
  }

  // Also scan raw project elements in case disabled rungs reference devices
  for (const program of project.programs) {
    for (const network of program.networks) {
      for (const rung of network.rungs) {
        for (const el of rung.elements) {
          const parsed = parseFX5UDeviceAddress(el.device.address);
          if (parsed.valid && parsed.code) {
            families.add(parsed.code);
            if (parsed.code === 'SM') specialRelays.add(parsed.normalized);
          }
        }
      }
    }
  }

  return {
    deviceFamiliesUsed: Array.from(families).sort(),
    specialRelaysUsed: Array.from(specialRelays).sort(),
    supportedMnemonics: Array.from(mnemonics).sort(),
  };
}

export function buildGXWorks3CompatibilityReport(
  project: PLCProject,
  cpuModel: FX5UCpuModel = 'FX5U-32MR/ES'
): GXWorks3CompatibilityReport {
  const validation = validateFX5UProject(project, cpuModel);
  const ir = compileProjectToMitsubishiIR(project, undefined, cpuModel);
  const metrics = collectProjectMetrics(project, ir);

  const overallCompatibility: GXWorks3CompatibilityReport['overallCompatibility'] =
    validation.errorCount > 0 || validation.unsupportedInstructions.length > 0
      ? 'HAS_ERRORS'
      : validation.warningCount > 0
        ? 'REQUIRES_REVIEW'
        : 'READY_FOR_MANUAL_ENTRY';

  const engineeringNotices: string[] = [
    'Native Mitsubishi GX Works3 (.gx3) project generation is NOT supported. PLC GENIUS never fabricates proprietary .gx3 binaries.',
    'All FX5U validations and Instruction List outputs are based on documented MELSEC iQ-F FX5U specifications (JY997D55401 / JY997D55701) and have NOT been verified inside official GX Works3 software.',
    'Before commissioning physical machinery, recreate/verify the ladder program, CPU device parameters, and hardwired safety circuits (ISO 13849 / IEC 62061) using official Mitsubishi Electric GX Works3.',
  ];

  if (metrics.specialRelaysUsed.includes('SM402')) {
    engineeringNotices.push(
      'SM402 detected: turns ON for 1 scan only after STOP->RUN transition (replaces FX3U M8002). Confirm initialization logic does not rely on SM402 staying ON on scan 2+.'
    );
  }

  return {
    generatedAt: new Date().toISOString(),
    projectName: project.name,
    targetCpuModel: cpuModel,
    targetSoftware: 'GX Works3',
    nativeGx3ExportSupported: false,
    verifiedInOfficialSoftware: false,
    overallCompatibility,
    validationSummary: {
      errorCount: validation.errorCount,
      warningCount: validation.warningCount,
      infoCount: validation.infoCount,
      unsupportedInstructionCount: validation.unsupportedInstructions.length,
    },
    supportedInstructionMnemonicsUsed: metrics.supportedMnemonics,
    unsupportedInstructions: validation.unsupportedInstructions,
    deviceFamiliesUsed: metrics.deviceFamiliesUsed,
    specialRelaysUsed: metrics.specialRelaysUsed,
    formatCapabilities: GX_WORKS3_FORMAT_CAPABILITIES,
    engineeringNotices,
  };
}

export function formatHumanReadableLadderReport(
  project: PLCProject,
  ir: MitsubishiProgramIR,
  compatibility: GXWorks3CompatibilityReport
): string {
  const lines: string[] = [
    `================================================================================`,
    `PLC GENIUS — MITSUBISHI FX5U HUMAN-READABLE LADDER ENGINEERING REPORT`,
    `================================================================================`,
    `Project Name      : ${project.name}`,
    `Target CPU Model  : ${compatibility.targetCpuModel} (MELSEC iQ-F FX5U)`,
    `Target IDE        : ${compatibility.targetSoftware}`,
    `Generated At      : ${compatibility.generatedAt}`,
    `Official GX3 Check: NOT VERIFIED IN OFFICIAL GX WORKS3 SOFTWARE`,
    `Native .gx3 Export: UNSUPPORTED (Proprietary Mitsubishi Electric format)`,
    `--------------------------------------------------------------------------------`,
    `VALIDATION SUMMARY`,
    `  Errors                  : ${compatibility.validationSummary.errorCount}`,
    `  Warnings                : ${compatibility.validationSummary.warningCount}`,
    `  Unsupported Instructions: ${compatibility.validationSummary.unsupportedInstructionCount}`,
    `  Device Families Used    : ${compatibility.deviceFamiliesUsed.join(', ') || 'None'}`,
    `  Special Relays Used     : ${compatibility.specialRelaysUsed.join(', ') || 'None'}`,
    `  Total Estimated Steps   : ${ir.totalSteps}`,
    `--------------------------------------------------------------------------------`,
    `RUNG-BY-RUNG SUMMARY`,
  ];

  for (const r of ir.rungs) {
    lines.push(``);
    lines.push(`[Rung ${r.rungNumber}] ${r.label}${r.enabled ? '' : ' [DISABLED]'} (Start Step: ${r.startStep})`);
    if (r.comment) {
      lines.push(`  Comment: ${r.comment}`);
    }
    for (const s of r.steps) {
      lines.push(
        `    Step ${String(s.stepNumber).padStart(4, ' ')}: ${s.instruction.padEnd(10, ' ')} ${s.operandText.padEnd(16, ' ')} ; ${s.description}`
      );
    }
    for (const w of r.warnings) {
      lines.push(`  WARNING: ${w}`);
    }
  }

  lines.push(``);
  lines.push(`--------------------------------------------------------------------------------`);
  lines.push(`ENGINEERING NOTICES & SAFETY`);
  for (const notice of compatibility.engineeringNotices) {
    lines.push(`  - ${notice}`);
  }
  lines.push(`================================================================================`);

  return lines.join('\n');
}

/**
 * Generates the complete Mitsubishi FX5U export bundle:
 * - Mitsubishi IR
 * - Instruction List text
 * - Human-Readable Ladder Report
 * - Universal Structured JSON Export (Phase 2 schema)
 * - Honest GX Works3 Compatibility Report
 */
export function exportMitsubishiFX5UBundle(
  project: PLCProject,
  cpuModel: FX5UCpuModel = 'FX5U-32MR/ES',
  documentVersion = '1.0.0'
): MitsubishiExportBundle {
  const ir = compileProjectToMitsubishiIR(project, undefined, cpuModel);
  const instructionListText = formatMitsubishiInstructionList(ir);
  const compatibilityReport = buildGXWorks3CompatibilityReport(project, cpuModel);
  const humanReadableReport = formatHumanReadableLadderReport(project, ir, compatibilityReport);
  const jsonExport = serializeProject(project, documentVersion);

  return {
    ir,
    instructionListText,
    humanReadableReport,
    jsonExport,
    compatibilityReport,
  };
}
