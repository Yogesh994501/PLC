import type {
  InstructionOperand,
  LadderRung,
  PLCProject,
  UniversalCoilElement,
  UniversalContactElement,
  UniversalInstructionElement,
} from '../../../../packages/shared-types/src/index.ts';
import {
  createCoil,
  createContact,
  createDeviceReference,
  createInstruction,
  createNetwork,
  createProgram,
  createProject,
  createRung,
  deserializeProject,
} from '../../../../packages/ladder-core/src/index.ts';
import type {
  DetectedMitsubishiFileFormat,
  MitsubishiImportDiagnostic,
  MitsubishiImportResult,
} from '../../shared/types.ts';
import { parseFX5UDeviceAddress } from '../devices/index.ts';
import { findFX5UInstruction } from '../instructions/index.ts';

/**
 * Identifies the file format and version metadata of a candidate Mitsubishi import file.
 * Explicitly recognizes proprietary .gx3 files as unsupported rather than attempting binary hacks.
 */
export function detectMitsubishiImportFormat(
  fileName: string,
  content: string
): { format: DetectedMitsubishiFileFormat; version?: string } {
  const lower = fileName.trim().toLowerCase();
  const trimmed = content.trim();

  if (lower.endsWith('.gx3') || lower.endsWith('.gxw')) {
    return { format: 'GX_WORKS3_NATIVE_BINARY' };
  }

  if (lower.endsWith('.json') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const version =
        typeof parsed.schemaVersion === 'string'
          ? parsed.schemaVersion
          : typeof parsed.documentVersion === 'string'
            ? parsed.documentVersion
            : undefined;
      return { format: 'PLC_GENIUS_JSON', version };
    } catch {
      // Fall through to other heuristics
    }
  }

  if (lower.endsWith('.xml') || trimmed.startsWith('<?xml') || trimmed.includes('<project')) {
    const verMatch = /productVersion="([^"]+)"/.exec(trimmed) ?? /version="([^"]+)"/.exec(trimmed);
    return { format: 'PLCOPEN_XML', version: verMatch?.[1] };
  }

  if (lower.endsWith('.csv')) {
    return { format: 'GX_WORKS3_CSV' };
  }

  if (
    lower.endsWith('.il') ||
    lower.endsWith('.txt') ||
    /^\s*(LD|LDI|LDP|LDF|SM402|OUT|MOV|END)\b/im.test(trimmed)
  ) {
    return { format: 'MITSUBISHI_IL_TEXT', version: 'FX5U-IL-TEXT' };
  }

  return { format: 'UNKNOWN' };
}

function makeDeviceRef(rawAddr: string) {
  const parsed = parseFX5UDeviceAddress(rawAddr);
  return createDeviceReference({
    manufacturer: 'mitsubishi',
    deviceFamily: parsed.spec?.universalFamily ?? 'MEMORY_AREA',
    address: parsed.valid ? parsed.normalized : rawAddr.trim().toUpperCase(),
    dataType: parsed.spec?.defaultDataType ?? 'WORD',
    description: parsed.spec?.name,
  });
}

function parseMitsubishiILToProject(
  fileName: string,
  content: string,
  diagnostics: MitsubishiImportDiagnostic[],
  preservedUnknownElements: MitsubishiImportResult['preservedUnknownElements']
): PLCProject {
  const lines = content.split(/\r?\n/);
  const rungs: LadderRung[] = [];
  let rungIdx = 1;
  let currentContacts: UniversalContactElement[] = [];
  let currentOutputs: Array<UniversalCoilElement | UniversalInstructionElement> = [];

  const flushRung = () => {
    if (currentContacts.length === 0 && currentOutputs.length === 0) return;
    const rung = createRung({
      rungNumber: rungIdx,
      label: `Imported FX5U Rung ${rungIdx}`,
      comment: `Imported from ${fileName}`,
      mainElements: currentContacts,
      outputInstructions: currentOutputs,
    });
    rungs.push(rung);
    rungIdx += 1;
    currentContacts = [];
    currentOutputs = [];
  };

  lines.forEach((rawLine, lineIdx) => {
    const lineNum = lineIdx + 1;
    const stripped = rawLine.split(';')[0].trim();
    if (!stripped || stripped.startsWith('STEP') || stripped.startsWith('---')) return;

    // Support both raw "LD X0" and formatted table "    0 | LD           | X0"
    let mnemonic = '';
    let operands: string[] = [];

    if (stripped.includes('|')) {
      const cols = stripped.split('|').map((c) => c.trim());
      if (cols.length >= 3 && /^\d+$/.test(cols[0])) {
        mnemonic = cols[1].toUpperCase();
        operands = cols[2].split(/\s+/).filter(Boolean);
      } else {
        return;
      }
    } else {
      const parts = stripped.split(/\s+/).filter(Boolean);
      mnemonic = parts[0].toUpperCase();
      operands = parts.slice(1);
    }

    if (mnemonic === 'END') {
      flushRung();
      return;
    }

    if (['LD', 'LDI', 'LDP', 'LDF'].includes(mnemonic)) {
      if (currentOutputs.length > 0) flushRung();
      const addr = operands[0] ?? 'X0';
      const parsed = parseFX5UDeviceAddress(addr);
      if (!parsed.valid) {
        diagnostics.push({
          severity: 'warning',
          code: 'FX5U-IMP-INVALID-ADDR',
          message: `Line ${lineNum}: Device "${addr}" failed FX5U address validation (${parsed.errorMessage}). Preserved verbatim.`,
          lineNumber: lineNum,
          rawToken: addr,
          suggestion: parsed.suggestion ?? 'Review imported address.',
        });
      }
      currentContacts.push(
        createContact({
          contactType:
            mnemonic === 'LDI'
              ? 'NC'
              : mnemonic === 'LDP'
                ? 'POSITIVE_EDGE'
                : mnemonic === 'LDF'
                  ? 'NEGATIVE_EDGE'
                  : 'NO',
          device: makeDeviceRef(addr),
          manufacturerMetadata: { manufacturer: 'mitsubishi', nativeMnemonic: mnemonic },
        })
      );
      return;
    }

    if (['AND', 'ANI', 'ANDP', 'ANDF'].includes(mnemonic)) {
      const addr = operands[0] ?? 'X0';
      currentContacts.push(
        createContact({
          contactType:
            mnemonic === 'ANI'
              ? 'NC'
              : mnemonic === 'ANDP'
                ? 'POSITIVE_EDGE'
                : mnemonic === 'ANDF'
                  ? 'NEGATIVE_EDGE'
                  : 'NO',
          device: makeDeviceRef(addr),
          manufacturerMetadata: { manufacturer: 'mitsubishi', nativeMnemonic: mnemonic },
        })
      );
      return;
    }

    if (['OUT', 'SET', 'RST'].includes(mnemonic)) {
      const first = operands[0] ?? 'Y0';
      const parsedFirst = parseFX5UDeviceAddress(first);
      if (mnemonic === 'OUT' && parsedFirst.code === 'T' && operands[1]) {
        currentOutputs.push(
          createInstruction({
            category: 'TIMER',
            opcode: 'TON',
            device: makeDeviceRef(first),
            operands: [{ name: 'PT', direction: 'IN', reference: makeDeviceRef(operands[1]) }],
            manufacturerMetadata: { manufacturer: 'mitsubishi', nativeMnemonic: 'OUT T' },
          })
        );
      } else if (mnemonic === 'OUT' && parsedFirst.code === 'C' && operands[1]) {
        currentOutputs.push(
          createInstruction({
            category: 'COUNTER',
            opcode: 'CTU',
            device: makeDeviceRef(first),
            operands: [{ name: 'PV', direction: 'IN', reference: makeDeviceRef(operands[1]) }],
            manufacturerMetadata: { manufacturer: 'mitsubishi', nativeMnemonic: 'OUT C' },
          })
        );
      } else {
        currentOutputs.push(
          createCoil({
            coilType: mnemonic === 'SET' ? 'SET' : mnemonic === 'RST' ? 'RESET' : 'NORMAL',
            device: makeDeviceRef(first),
            manufacturerMetadata: { manufacturer: 'mitsubishi', nativeMnemonic: mnemonic },
          })
        );
      }
      return;
    }

    const spec = findFX5UInstruction(mnemonic);
    if (spec && spec.universalMapping?.elementKind === 'instruction') {
      const opItems: InstructionOperand[] = operands.map((opAddr, i) => ({
        name: spec.operands[i]?.name ?? `OP${i + 1}`,
        direction:
          spec.operands[i]?.role.includes('WRITE') ? 'OUT' : 'IN',
        reference: makeDeviceRef(opAddr),
      }));
      currentOutputs.push(
        createInstruction({
          category: spec.universalMapping.instructionCategory ?? 'FUNCTION_BLOCK',
          opcode: spec.mnemonic,
          device: makeDeviceRef(operands[operands.length - 1] ?? 'D0'),
          operands: opItems,
          manufacturerMetadata: { manufacturer: 'mitsubishi', nativeMnemonic: mnemonic },
        })
      );
      return;
    }

    // Preserve unknown instructions and vendor metadata rather than discarding them!
    preservedUnknownElements.push({
      rungNumber: rungIdx,
      rawInstruction: mnemonic,
      operands,
      reason: `Instruction "${mnemonic}" is not in the Phase 5 verified FX5U IL import subset; preserved as FUNCTION_BLOCK metadata.`,
    });
    diagnostics.push({
      severity: 'warning',
      code: 'FX5U-IMP-UNKNOWN-INST',
      message: `Line ${lineNum}: Unknown/unmapped instruction "${mnemonic} ${operands.join(' ')}" preserved with vendor metadata.`,
      lineNumber: lineNum,
      rawToken: `${mnemonic} ${operands.join(' ')}`.trim(),
      suggestion: 'Review preserved instruction block in the Properties Inspector.',
    });
    currentOutputs.push(
      createInstruction({
        category: 'FUNCTION_BLOCK',
        opcode: mnemonic,
        device: makeDeviceRef(operands[0] ?? 'D0'),
        operands: operands.map((opAddr, idx) => ({
          name: `ARG${idx + 1}`,
          direction: 'IN_OUT',
          reference: makeDeviceRef(opAddr),
        })),
        comment: `Preserved unknown FX5U instruction: ${mnemonic} ${operands.join(' ')}`.trim(),
        manufacturerMetadata: {
          manufacturer: 'mitsubishi',
          nativeMnemonic: mnemonic,
          vendorAttributes: {
            preservedUnknown: true,
            rawOperands: operands.join(' '),
            sourceLine: lineNum,
          },
        },
      })
    );
  });

  flushRung();

  const network = createNetwork({
    name: 'Imported_FX5U_Network',
    description: `Imported from ${fileName}`,
    executionOrder: 1,
    rungs,
  });

  const program = createProgram({
    name: 'IMPORTED_MAIN',
    description: `Imported FX5U IL program from ${fileName}`,
    executionOrder: 1,
    networks: [network],
  });

  return createProject({
    name: fileName.replace(/\.[^.]+$/, '') || 'Imported FX5U Project',
    description: `Imported Mitsubishi FX5U reference IL (${fileName}). Verify in GX Works3 before field use.`,
    manufacturer: 'mitsubishi',
    plcModel: 'MELSEC iQ-F FX5U-32MR/ES',
    firmwareVersion: 'Ver. 1.210+',
    programs: [program],
    projectSettings: {
      educationalSafetyBanner:
        'IMPORTED REFERENCE PROGRAM — NOT VERIFIED IN OFFICIAL GX WORKS3 OR CERTIFIED AS A SAFETY CIRCUIT.',
    },
  });
}

/**
 * Inspects and imports supported Mitsubishi reference formats while honestly rejecting
 * proprietary binary .gx3 files and preserving unknown instructions/metadata.
 */
export function inspectAndImportMitsubishiFile(
  fileName: string,
  content: string
): MitsubishiImportResult {
  const { format, version } = detectMitsubishiImportFormat(fileName, content);
  const diagnostics: MitsubishiImportDiagnostic[] = [];
  const preservedUnknownElements: MitsubishiImportResult['preservedUnknownElements'] = [];

  if (format === 'GX_WORKS3_NATIVE_BINARY') {
    diagnostics.push({
      severity: 'error',
      code: 'FX5U-IMP-GX3-UNSUPPORTED',
      message: `Native GX Works3 project file "${fileName}" (.gx3/.gxw) cannot be imported directly because it is a proprietary Mitsubishi Electric binary format.`,
      suggestion:
        'Export structured PLC GENIUS JSON or reference IL text, or review GX Works3 PLCopen XML / CSV workflow documentation.',
    });
    return {
      ok: false,
      detectedFormat: format,
      preservedUnknownElements,
      diagnostics,
      summary: 'Native .gx3 import is unsupported (proprietary binary format).',
    };
  }

  if (format === 'PLCOPEN_XML') {
    diagnostics.push({
      severity: 'warning',
      code: 'FX5U-IMP-PLCOPEN-PARTIAL',
      message: `Detected PLCopen XML file "${fileName}"${version ? ` (version ${version})` : ''}. Full FX5U PLCopen XML POU import is planned for a future phase once verified against official GX Works3 exports.`,
      suggestion: 'Use PLC GENIUS JSON (.plc.json) or FX5U Instruction List (.il.txt) for import today.',
    });
    return {
      ok: false,
      detectedFormat: format,
      detectedVersion: version,
      preservedUnknownElements,
      diagnostics,
      summary: 'PLCopen XML detected; parser stub active pending GX Works3 verification.',
    };
  }

  if (format === 'GX_WORKS3_CSV') {
    diagnostics.push({
      severity: 'info',
      code: 'FX5U-IMP-CSV-LABELS',
      message: `Detected GX Works3 CSV file "${fileName}". CSV device comment/label table import is reserved for future phase integration.`,
      suggestion: 'Import project logic using PLC GENIUS JSON (.plc.json) or FX5U IL text.',
    });
    return {
      ok: false,
      detectedFormat: format,
      preservedUnknownElements,
      diagnostics,
      summary: 'GX Works3 CSV detected; symbol/comment table import reserved for future release.',
    };
  }

  if (format === 'PLC_GENIUS_JSON') {
    const parsed = deserializeProject(content);
    if (!parsed.ok || !parsed.project) {
      diagnostics.push({
        severity: 'error',
        code: 'FX5U-IMP-JSON-INVALID',
        message: parsed.error ?? 'Malformed PLC GENIUS JSON project.',
        suggestion: 'Verify JSON syntax and schemaVersion envelope.',
      });
      return {
        ok: false,
        detectedFormat: format,
        detectedVersion: version,
        preservedUnknownElements,
        diagnostics,
        summary: parsed.error ?? 'Failed to parse JSON project.',
      };
    }

    parsed.warnings.forEach((w) =>
      diagnostics.push({
        severity: 'warning',
        code: 'FX5U-IMP-JSON-WARN',
        message: w,
        suggestion: 'Review imported project metadata and validation messages.',
      })
    );

    return {
      ok: true,
      detectedFormat: format,
      detectedVersion: version,
      project: parsed.project,
      preservedUnknownElements,
      diagnostics,
      summary: `Imported structured PLC GENIUS JSON project "${parsed.project.name}" cleanly.`,
    };
  }

  if (format === 'MITSUBISHI_IL_TEXT') {
    const project = parseMitsubishiILToProject(
      fileName,
      content,
      diagnostics,
      preservedUnknownElements
    );
    return {
      ok: true,
      detectedFormat: format,
      detectedVersion: version,
      project,
      preservedUnknownElements,
      diagnostics,
      summary: `Imported ${project.programs[0]?.networks[0]?.rungs.length ?? 0} rung(s) from FX5U reference IL (${preservedUnknownElements.length} unknown instruction(s) preserved).`,
    };
  }

  diagnostics.push({
    severity: 'error',
    code: 'FX5U-IMP-UNKNOWN-FORMAT',
    message: `Could not identify file format for "${fileName}".`,
    suggestion: 'Provide a .plc.json or FX5U .il.txt file.',
  });
  return {
    ok: false,
    detectedFormat: 'UNKNOWN',
    preservedUnknownElements,
    diagnostics,
    summary: 'Unrecognized file format.',
  };
}
