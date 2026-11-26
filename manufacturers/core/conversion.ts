import type {
  DeviceReference,
  ManufacturerIdentifier,
  PLCProject,
  UniversalLadderElement,
} from '../../packages/shared-types/src/index.ts';
import { mapInstructionToTarget } from './mapping.ts';
import type {
  AddressConversionEntry,
  ElementConversionEntry,
  InstructionMappingResult,
  ProjectConversionPreview,
  UniversalManufacturerAdapter,
} from './types.ts';

function deepCloneProject(project: PLCProject): PLCProject {
  return JSON.parse(JSON.stringify(project)) as PLCProject;
}

function parseOctalOrDecIndex(raw: string, isOctal: boolean): number | null {
  const digits = raw.replace(/^[A-Z%]+/i, '');
  if (!digits) return null;
  if (isOctal) {
    if (!/^[0-7]+$/.test(digits)) return null;
    return Number.parseInt(digits, 8);
  }
  if (!/^\d+$/.test(digits)) return null;
  return Number.parseInt(digits, 10);
}

function toOctalString(idx: number): string {
  return Math.max(0, idx).toString(8);
}

function parseByteBitIndex(raw: string): number | null {
  const m = /(\d+)\.([0-7])$/.exec(raw);
  if (!m) return null;
  return Number.parseInt(m[1], 10) * 8 + Number.parseInt(m[2], 10);
}

function toByteBit(prefix: string, linearIdx: number): string {
  const safe = Math.max(0, linearIdx);
  return `${prefix}${Math.floor(safe / 8)}.${safe % 8}`;
}

function sanitizeTagName(raw: string, fallbackPrefix: string, index: number): string {
  const clean = raw.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, `${fallbackPrefix}_$1`);
  return clean.length > 0 ? clean.slice(0, 38) : `${fallbackPrefix}_${index}`;
}

/**
 * Converts a single device reference between source and target manufacturers.
 * Explicitly reports MANUAL_REVIEW or UNSUPPORTED when exact semantic equivalence does not exist.
 */
function convertDeviceAddress(
  ref: DeviceReference,
  sourceMfg: ManufacturerIdentifier,
  targetAdapter: UniversalManufacturerAdapter,
  context: { isTimerPreset?: boolean; sourceTimerBaseMs?: number; seqCounter: { n: number } }
): { converted: DeviceReference; entry: AddressConversionEntry } {
  const srcAddr = ref.address.trim();
  const upper = srcAddr.toUpperCase();
  const targetMfg = targetAdapter.id;

  if (sourceMfg === targetMfg) {
    return {
      converted: { ...ref, manufacturer: targetMfg },
      entry: {
        sourceAddress: srcAddr,
        targetAddress: srcAddr,
        symbol: ref.symbol,
        deviceFamily: ref.deviceFamily,
        status: 'MAPPED',
        note: 'Same manufacturer — address preserved.',
      },
    };
  }

  // Handle constants first (e.g., FX5U K50 <-> Siemens T#5000ms or 50)
  if (ref.deviceFamily === 'CONSTANT' || /^K-?\d+$/.test(upper) || /^H[0-9A-F]+$/.test(upper) || /^T#\d+(MS|S)$/i.test(srcAddr) || /^-?\d+$/.test(srcAddr)) {
    let numericVal: number | null = null;
    let isMsTime = false;
    if (/^K-?\d+$/.test(upper)) numericVal = Number.parseInt(upper.slice(1), 10);
    else if (/^H[0-9A-F]+$/.test(upper)) numericVal = Number.parseInt(upper.slice(1), 16);
    else if (/^T#(\d+)MS$/i.test(srcAddr)) {
      numericVal = Number.parseInt(srcAddr.replace(/[^0-9]/g, ''), 10);
      isMsTime = true;
    } else if (/^T#(\d+)S$/i.test(srcAddr)) {
      numericVal = Number.parseInt(srcAddr.replace(/[^0-9]/g, ''), 10) * 1000;
      isMsTime = true;
    } else if (/^-?\d+$/.test(srcAddr)) {
      numericVal = Number.parseInt(srcAddr, 10);
    }

    if (numericVal !== null) {
      let targetConst = String(numericVal);
      let note = 'Numeric constant converted.';
      if (targetMfg === 'siemens') {
        if (context.isTimerPreset) {
          const ms = isMsTime ? numericVal : numericVal * (context.sourceTimerBaseMs ?? 100);
          targetConst = `T#${ms}ms`;
          note = `Converted timer preset ${srcAddr} to Siemens IEC TIME literal ${targetConst} (1 ms resolution).`;
        } else if (upper.startsWith('H')) {
          targetConst = `16#${upper.slice(1)}`;
          note = `Converted hex constant ${srcAddr} to Siemens literal ${targetConst}.`;
        }
      } else if (targetMfg === 'mitsubishi') {
        if (context.isTimerPreset && isMsTime) {
          const counts = Math.max(1, Math.round(numericVal / 100));
          targetConst = `K${counts}`;
          note = `Converted TIME ${srcAddr} to FX5U 100 ms count ${targetConst}.`;
        } else {
          targetConst = `K${numericVal}`;
          note = `Converted integer constant to Mitsubishi decimal constant ${targetConst}.`;
        }
      } else if (targetMfg === 'rockwell') {
        if (context.isTimerPreset) {
          const ms = isMsTime ? numericVal : numericVal * (context.sourceTimerBaseMs ?? 100);
          targetConst = String(ms);
          note = `Converted timer preset to Logix 5000 1 ms DINT (${targetConst}).`;
        }
      } else if ((targetMfg === 'omron' || targetMfg === 'schneider') && context.isTimerPreset) {
        const ms = isMsTime ? numericVal : numericVal * (context.sourceTimerBaseMs ?? 100);
        targetConst = `T#${ms}ms`;
        note = `Converted timer preset to IEC TIME literal ${targetConst}.`;
      }

      return {
        converted: { ...ref, manufacturer: targetMfg, address: targetConst },
        entry: {
          sourceAddress: srcAddr,
          targetAddress: targetConst,
          symbol: ref.symbol,
          deviceFamily: 'CONSTANT',
          status: context.isTimerPreset ? 'MANUAL_REVIEW' : 'MAPPED',
          note,
        },
      };
    }
  }

  // Mitsubishi Special Relays (SM400..SM412) have no direct identical bit address on other PLC vendors
  if (/^SM\d+$/.test(upper) || ref.deviceFamily === 'SPECIAL_RELAY') {
    const targetAddr =
      targetMfg === 'siemens'
        ? upper === 'SM400'
          ? 'TRUE'
          : upper === 'SM401'
            ? 'FALSE'
            : upper === 'SM402'
              ? '"FirstScan"'
              : upper === 'SM412'
                ? '"Clock_1Hz"'
                : `"${upper}_REVIEW"`
        : targetMfg === 'rockwell'
          ? upper === 'SM402'
            ? 'S_FS'
            : sanitizeTagName(ref.symbol || upper, 'SysFlag', context.seqCounter.n++)
          : srcAddr;

    return {
      converted: { ...ref, manufacturer: targetMfg, address: targetAddr },
      entry: {
        sourceAddress: srcAddr,
        targetAddress: targetAddr,
        symbol: ref.symbol,
        deviceFamily: 'SPECIAL_RELAY',
        status: 'MANUAL_REVIEW',
        note: `System relay "${srcAddr}" mapped to ${targetAdapter.shortName} equivalent "${targetAddr}" — verify CPU System/Clock Memory settings.`,
      },
    };
  }

  // Compute linear index from source address
  let linearIdx = 0;
  if (/^X[0-7]+$/.test(upper)) linearIdx = parseOctalOrDecIndex(upper, true) ?? 0;
  else if (/^Y[0-7]+$/.test(upper)) linearIdx = parseOctalOrDecIndex(upper, true) ?? 0;
  else if (/^%?[IQM]\d+\.[0-7]$/.test(upper)) linearIdx = parseByteBitIndex(upper) ?? 0;
  else {
    const m = /(\d+)$/.exec(upper);
    linearIdx = m ? Number.parseInt(m[1], 10) : context.seqCounter.n++;
  }

  // Target: Siemens S7-1200 / S7-1500
  if (targetMfg === 'siemens') {
    let targetAddr = '%M0.0';
    let status: AddressConversionEntry['status'] = 'MAPPED';
    let note = 'Converted to Siemens TIA Portal address.';

    switch (ref.deviceFamily) {
      case 'INPUT':
        targetAddr = toByteBit('%I', linearIdx);
        note = `Mapped input ${srcAddr} -> Siemens process image input ${targetAddr}.`;
        break;
      case 'OUTPUT':
        targetAddr = toByteBit('%Q', linearIdx);
        note = `Mapped output ${srcAddr} -> Siemens process image output ${targetAddr}.`;
        break;
      case 'INTERNAL_RELAY':
        targetAddr = toByteBit('%M', linearIdx);
        note = `Mapped internal relay ${srcAddr} -> Siemens bit memory ${targetAddr}.`;
        break;
      case 'DATA_REGISTER':
        targetAddr = `%MW${linearIdx * 2}`;
        status = 'MANUAL_REVIEW';
        note = `Mapped 16-bit register ${srcAddr} -> ${targetAddr} (word-aligned byte offset; verify no overlap with %M bits or migrate to Global DB).`;
        break;
      case 'TIMER':
        targetAddr = `TON_DB${linearIdx}`;
        status = 'MANUAL_REVIEW';
        note = `Mapped timer ${srcAddr} -> IEC_TIMER instance DB ${targetAddr}.`;
        break;
      case 'COUNTER':
        targetAddr = `CTU_DB${linearIdx}`;
        status = 'MANUAL_REVIEW';
        note = `Mapped counter ${srcAddr} -> IEC_COUNTER instance DB ${targetAddr}.`;
        break;
      default:
        targetAddr = `%M${Math.floor(linearIdx / 8)}.${linearIdx % 8}`;
        status = 'MANUAL_REVIEW';
        note = `Mapped ${srcAddr} -> ${targetAddr}; confirm target memory area.`;
    }
    return {
      converted: { ...ref, manufacturer: 'siemens', address: targetAddr },
      entry: { sourceAddress: srcAddr, targetAddress: targetAddr, symbol: ref.symbol, deviceFamily: ref.deviceFamily, status, note },
    };
  }

  // Target: Mitsubishi FX5U
  if (targetMfg === 'mitsubishi') {
    let targetAddr = `M${linearIdx}`;
    let status: AddressConversionEntry['status'] = 'MAPPED';
    let note = 'Converted to Mitsubishi FX5U address.';
    switch (ref.deviceFamily) {
      case 'INPUT':
        targetAddr = `X${toOctalString(linearIdx)}`;
        note = `Mapped input ${srcAddr} -> FX5U octal input ${targetAddr}.`;
        break;
      case 'OUTPUT':
        targetAddr = `Y${toOctalString(linearIdx)}`;
        note = `Mapped output ${srcAddr} -> FX5U octal output ${targetAddr}.`;
        break;
      case 'INTERNAL_RELAY':
        targetAddr = `M${linearIdx}`;
        break;
      case 'DATA_REGISTER':
        targetAddr = `D${linearIdx}`;
        break;
      case 'TIMER':
        targetAddr = `T${linearIdx}`;
        status = 'MANUAL_REVIEW';
        note = `Mapped timer ${srcAddr} -> FX5U 100 ms timer ${targetAddr}; verify preset scaling.`;
        break;
      case 'COUNTER':
        targetAddr = `C${linearIdx}`;
        status = 'MANUAL_REVIEW';
        note = `Mapped counter ${srcAddr} -> FX5U counter ${targetAddr}.`;
        break;
    }
    return {
      converted: { ...ref, manufacturer: 'mitsubishi', address: targetAddr },
      entry: { sourceAddress: srcAddr, targetAddress: targetAddr, symbol: ref.symbol, deviceFamily: ref.deviceFamily, status, note },
    };
  }

  // Target: Rockwell Automation (Strictly tag-based!)
  if (targetMfg === 'rockwell') {
    let targetAddr: string;
    let status: AddressConversionEntry['status'] = 'MAPPED';
    let note = 'Converted to Rockwell Logix 5000 tag.';
    switch (ref.deviceFamily) {
      case 'INPUT':
        targetAddr = `Local:1:I.Data.${linearIdx}`;
        status = 'MANUAL_REVIEW';
        note = `Mapped input ${srcAddr} -> module input tag ${targetAddr} (verify chassis slot number).`;
        break;
      case 'OUTPUT':
        targetAddr = `Local:2:O.Data.${linearIdx}`;
        status = 'MANUAL_REVIEW';
        note = `Mapped output ${srcAddr} -> module output tag ${targetAddr} (verify chassis slot number).`;
        break;
      case 'TIMER':
        targetAddr = sanitizeTagName(ref.symbol || `Tmr_${linearIdx}`, 'Tmr', linearIdx);
        status = 'MANUAL_REVIEW';
        note = `Mapped timer ${srcAddr} -> TIMER tag ${targetAddr} (1 ms DINT .PRE).`;
        break;
      case 'COUNTER':
        targetAddr = sanitizeTagName(ref.symbol || `Cnt_${linearIdx}`, 'Cnt', linearIdx);
        status = 'MANUAL_REVIEW';
        note = `Mapped counter ${srcAddr} -> COUNTER tag ${targetAddr}.`;
        break;
      default:
        targetAddr = sanitizeTagName(ref.symbol || `Tag_${srcAddr}`, 'Tag', linearIdx);
        note = `Mapped ${srcAddr} -> controller tag "${targetAddr}".`;
    }
    return {
      converted: { ...ref, manufacturer: 'rockwell', address: targetAddr },
      entry: { sourceAddress: srcAddr, targetAddress: targetAddr, symbol: ref.symbol, deviceFamily: ref.deviceFamily, status, note },
    };
  }

  // Target: Schneider Modicon M241/M251
  if (targetMfg === 'schneider') {
    const targetAddr =
      ref.deviceFamily === 'INPUT'
        ? toByteBit('%IX', linearIdx)
        : ref.deviceFamily === 'OUTPUT'
          ? toByteBit('%QX', linearIdx)
          : ref.deviceFamily === 'DATA_REGISTER'
            ? `%MW${linearIdx}`
            : ref.deviceFamily === 'INTERNAL_RELAY'
              ? toByteBit('%MX', linearIdx)
              : sanitizeTagName(ref.symbol || srcAddr, 'Var', linearIdx);
    return {
      converted: { ...ref, manufacturer: 'schneider', address: targetAddr },
      entry: {
        sourceAddress: srcAddr,
        targetAddress: targetAddr,
        symbol: ref.symbol,
        deviceFamily: ref.deviceFamily,
        status: ref.deviceFamily === 'TIMER' || ref.deviceFamily === 'COUNTER' ? 'MANUAL_REVIEW' : 'MAPPED',
        note: `Mapped to Modicon M241/M251 IEC address "${targetAddr}".`,
      },
    };
  }

  // Target: Omron Sysmac NX/NJ
  if (targetMfg === 'omron') {
    const targetAddr = sanitizeTagName(ref.symbol || `Var_${srcAddr}`, 'Var', linearIdx);
    return {
      converted: { ...ref, manufacturer: 'omron', address: targetAddr },
      entry: {
        sourceAddress: srcAddr,
        targetAddress: targetAddr,
        symbol: ref.symbol,
        deviceFamily: ref.deviceFamily,
        status: 'MANUAL_REVIEW',
        note: `Mapped to Sysmac IEC variable "${targetAddr}" (bind physical I/O in Sysmac Studio I/O Map).`,
      },
    };
  }

  return {
    converted: { ...ref, manufacturer: targetMfg },
    entry: {
      sourceAddress: srcAddr,
      targetAddress: srcAddr,
      symbol: ref.symbol,
      deviceFamily: ref.deviceFamily,
      status: 'UNSUPPORTED',
      note: `Target adapter "${targetAdapter.name}" (${targetAdapter.status}) does not support automatic address conversion.`,
    },
  };
}

/**
 * Generates a non-mutating cross-manufacturer project conversion preview.
 * NEVER mutates the original project and NEVER silently drops unsupported instructions.
 */
export function buildProjectConversionPreview(
  originalProject: PLCProject,
  targetAdapter: UniversalManufacturerAdapter,
  options?: { targetFamilyId?: string; targetCpuModel?: string; targetFirmware?: string }
): ProjectConversionPreview {
  const targetFamily =
    targetAdapter.families.find((f) => f.id === options?.targetFamilyId) ?? targetAdapter.families[0];
  const targetModel =
    targetFamily?.models.find((m) => m.id === options?.targetCpuModel) ?? targetFamily?.models[0];
  const targetFirmware = options?.targetFirmware || targetModel?.defaultFirmware || '1.0';

  const previewProject = deepCloneProject(originalProject);
  previewProject.id = `${originalProject.id}_conv_${targetAdapter.id}`;
  previewProject.name = `${originalProject.name} (${targetAdapter.shortName})`;
  previewProject.manufacturer = targetAdapter.id;
  previewProject.plcModel = targetModel?.id ?? targetAdapter.shortName;
  previewProject.firmwareVersion = targetFirmware;
  previewProject.updatedAt = new Date().toISOString();
  previewProject.projectSettings.defaultTimebaseMs = targetAdapter.simulatorSemantics.defaultTimerBaseMs;

  const compatibleElements: ElementConversionEntry[] = [];
  const convertedElements: ElementConversionEntry[] = [];
  const manualReviewElements: ElementConversionEntry[] = [];
  const unsupportedElements: ElementConversionEntry[] = [];
  const addressMapDedup = new Map<string, AddressConversionEntry>();
  const instructionMappings: InstructionMappingResult[] = [];
  const seenOpcodes = new Set<string>();
  const blockingReasons: string[] = [];
  const warnings: string[] = [];

  if (targetAdapter.capabilities.conversionSupport === 'UNSUPPORTED') {
    blockingReasons.push(
      `Target manufacturer "${targetAdapter.name}" (${targetAdapter.status}) does not implement automated project conversion yet.`
    );
  }

  const seqCounter = { n: 0 };
  const sourceTimerBaseMs = originalProject.projectSettings.defaultTimebaseMs || 100;

  const recordAddrEntry = (entry: AddressConversionEntry) => {
    const key = `${entry.sourceAddress}=>${entry.targetAddress}`;
    if (!addressMapDedup.has(key)) {
      addressMapDedup.set(key, entry);
    }
  };

  for (const program of previewProject.programs) {
    for (const network of program.networks) {
      for (const rung of network.rungs) {
        const convertElement = (el: UniversalLadderElement) => {
          const srcAddr = el.device.address;
          const devRes = convertDeviceAddress(el.device, originalProject.manufacturer, targetAdapter, {
            sourceTimerBaseMs,
            seqCounter,
          });
          el.device = devRes.converted;
          recordAddrEntry(devRes.entry);

          if (el.kind === 'contact') {
            const mapping = mapInstructionToTarget(
              el.contactType,
              el.contactType,
              targetAdapter,
              targetFamily?.id
            );
            if (!seenOpcodes.has(el.contactType)) {
              seenOpcodes.add(el.contactType);
              instructionMappings.push(mapping);
            }
            const entry: ElementConversionEntry = {
              rungId: rung.id,
              rungNumber: rung.rungNumber,
              elementId: el.id,
              elementKind: 'contact',
              sourceSummary: `${el.contactType} ${srcAddr}`,
              targetSummary: `${mapping.targetMnemonic || el.contactType} ${el.device.address}`,
              classification: !mapping.compatible
                ? 'UNSUPPORTED'
                : mapping.classification === 'REQUIRES_OPERANDS' ||
                    mapping.classification === 'SEMANTIC_DIFFERENCE' ||
                    devRes.entry.status === 'MANUAL_REVIEW'
                  ? 'MANUAL_REVIEW'
                  : srcAddr !== el.device.address
                    ? 'CONVERTED'
                    : 'COMPATIBLE',
              reason:
                mapping.classification !== 'DIRECT'
                  ? mapping.explanation
                  : devRes.entry.note,
            };
            if (entry.classification === 'UNSUPPORTED') unsupportedElements.push(entry);
            else if (entry.classification === 'MANUAL_REVIEW') manualReviewElements.push(entry);
            else if (entry.classification === 'CONVERTED') convertedElements.push(entry);
            else compatibleElements.push(entry);
            return;
          }

          if (el.kind === 'coil') {
            const entry: ElementConversionEntry = {
              rungId: rung.id,
              rungNumber: rung.rungNumber,
              elementId: el.id,
              elementKind: 'coil',
              sourceSummary: `${el.coilType} ${srcAddr}`,
              targetSummary: `${el.coilType} ${el.device.address}`,
              classification:
                devRes.entry.status === 'UNSUPPORTED'
                  ? 'UNSUPPORTED'
                  : devRes.entry.status === 'MANUAL_REVIEW'
                    ? 'MANUAL_REVIEW'
                    : srcAddr !== el.device.address
                      ? 'CONVERTED'
                      : 'COMPATIBLE',
              reason: devRes.entry.note,
            };
            if (entry.classification === 'UNSUPPORTED') unsupportedElements.push(entry);
            else if (entry.classification === 'MANUAL_REVIEW') manualReviewElements.push(entry);
            else if (entry.classification === 'CONVERTED') convertedElements.push(entry);
            else compatibleElements.push(entry);
            return;
          }

          // Instruction element
          const op = el.opcode.toUpperCase();
          const mapping = mapInstructionToTarget(op, el.opcode, targetAdapter, targetFamily?.id);
          if (!seenOpcodes.has(op)) {
            seenOpcodes.add(op);
            instructionMappings.push(mapping);
          }

          const isTimer = op === 'TON' || op === 'TOF' || op === 'RTO' || op === 'ST';
          el.operands = el.operands.map((operand) => {
            const isPresetOp =
              isTimer && (operand.name === 'PT' || operand.name === 'K' || operand.name === 'PRESET');
            const opRes = convertDeviceAddress(
              operand.reference,
              originalProject.manufacturer,
              targetAdapter,
              { isTimerPreset: isPresetOp, sourceTimerBaseMs, seqCounter }
            );
            recordAddrEntry(opRes.entry);
            return { ...operand, reference: opRes.converted };
          });

          if (mapping.compatible && mapping.targetMnemonic) {
            el.manufacturerMetadata = {
              ...el.manufacturerMetadata,
              manufacturer: targetAdapter.id,
              nativeMnemonic: mapping.targetMnemonic,
            };
          }

          const entry: ElementConversionEntry = {
            rungId: rung.id,
            rungNumber: rung.rungNumber,
            elementId: el.id,
            elementKind: 'instruction',
            sourceSummary: `${el.opcode} ${srcAddr}`,
            targetSummary: mapping.compatible
              ? `${mapping.targetMnemonic || el.opcode} ${el.device.address}`
              : `[UNSUPPORTED] ${el.opcode} ${srcAddr}`,
            classification: !mapping.compatible
              ? 'UNSUPPORTED'
              : mapping.classification === 'REQUIRES_OPERANDS' ||
                  mapping.classification === 'SEMANTIC_DIFFERENCE' ||
                  mapping.classification === 'REQUIRES_CONVERSION'
                ? 'MANUAL_REVIEW'
                : 'CONVERTED',
            reason: mapping.conversionError || mapping.semanticNotes || mapping.explanation,
          };

          if (entry.classification === 'UNSUPPORTED') {
            unsupportedElements.push(entry);
            blockingReasons.push(
              `Rung ${rung.rungNumber}: ${entry.sourceSummary} cannot be automatically converted to ${targetAdapter.name}.`
            );
          } else if (entry.classification === 'MANUAL_REVIEW') {
            manualReviewElements.push(entry);
            warnings.push(`Rung ${rung.rungNumber} (${entry.sourceSummary}): ${entry.reason}`);
          } else {
            convertedElements.push(entry);
          }
        };

        for (const el of rung.elements) {
          convertElement(el);
        }
        // Sync outputInstructions references with updated elements
        const byId = new Map(rung.elements.map((e) => [e.id, e]));
        rung.outputInstructions = rung.outputInstructions.map(
          (o) => (byId.get(o.id) as typeof o | undefined) ?? o
        );
      }
    }
  }

  const targetValidation = targetAdapter.validateProject(previewProject, {
    cpuModel: targetModel?.id,
    firmwareVersion: targetFirmware,
  });

  if (!targetValidation.valid) {
    warnings.push(
      `Target ${targetAdapter.shortName} validation reported ${targetValidation.errorCount} error(s) requiring attention.`
    );
  }

  return {
    conversionId: `conv_${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    sourceManufacturer: originalProject.manufacturer,
    sourceModel: originalProject.plcModel,
    targetManufacturer: targetAdapter.id,
    targetFamily: targetFamily?.name ?? targetAdapter.name,
    targetModel: targetModel?.id ?? targetAdapter.shortName,
    targetFirmware,
    compatibleElements,
    convertedElements,
    manualReviewElements,
    unsupportedElements,
    addressMapping: Array.from(addressMapDedup.values()),
    instructionMapping: instructionMappings,
    targetValidation,
    canApply: blockingReasons.length === 0 && unsupportedElements.length === 0,
    blockingReasons,
    warnings,
    previewProject,
  };
}

/**
 * Applies an approved conversion preview, returning a brand-new project copy
 * while leaving the original project completely untouched.
 */
export function applyApprovedConversion(
  preview: ProjectConversionPreview,
  options?: { allowManualReviewWarnings?: boolean }
): { ok: boolean; project?: PLCProject; error?: string } {
  if (!preview.canApply || preview.unsupportedElements.length > 0) {
    return {
      ok: false,
      error: `Cannot automatically apply conversion containing ${preview.unsupportedElements.length} unsupported element(s): ${preview.blockingReasons.join(' ')}`,
    };
  }
  if (preview.manualReviewElements.length > 0 && !options?.allowManualReviewWarnings) {
    return {
      ok: false,
      error: `Conversion contains ${preview.manualReviewElements.length} item(s) requiring explicit user confirmation of manual-review warnings.`,
    };
  }
  return {
    ok: true,
    project: deepCloneProject(preview.previewProject),
  };
}
