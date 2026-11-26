import {
  LadderElement,
  LadderRung,
  LadderSeriesNode,
  PLCProject,
  ValidationIssue,
  ValidationReport,
} from '../core/types';
import { getManufacturerAdapter } from '../manufacturers/registry';
import { collectRungElements, getActiveNetworkRungs } from '../core/ladder-ops';
import { getSpecialRelayDefinition } from '../../manufacturers/mitsubishi/fx5u/devices/index';

/**
 * Deterministic PLC Validation Engine
 *
 * AI is never the authority for technical validation. Every check here is
 * deterministic against the selected manufacturer adapter and electrical graph rules.
 */
export function validateProject(project: PLCProject): ValidationReport {
  const adapter = getManufacturerAdapter(project.manufacturer);
  const rungs = getActiveNetworkRungs(project);
  const issues: ValidationIssue[] = [];
  let issueIdx = 0;

  const pushIssue = (issue: Omit<ValidationIssue, 'id'>) => {
    issueIdx += 1;
    issues.push({ id: `val-${issueIdx}`, ...issue });
  };

  const symbolMap = new Map(project.symbols.map((s) => [s.address.toUpperCase(), s]));
  const seenIds = new Set<string>();
  const outCoilAssignments = new Map<string, Array<{ rungId: string; rungNumber: number; elementId: string }>>();
  let hasEstopReference = false;

  const checkSeriesStructure = (nodes: LadderSeriesNode[], rung: LadderRung) => {
    for (const node of nodes) {
      if (node.nodeType === 'parallel') {
        if (node.branches.length < 2) {
          pushIssue({
            severity: 'warning',
            code: 'LAD-BR-01',
            message: `Parallel branch group on Rung ${rung.number} has fewer than 2 paths.`,
            rungId: rung.id,
            rungNumber: rung.number,
            suggestion: 'Add a second parallel path or flatten the redundant branch.',
          });
        }
        for (const branch of node.branches) {
          if (branch.length === 0) {
            pushIssue({
              severity: 'error',
              code: 'LAD-BR-02',
              message: `Empty parallel branch detected on Rung ${rung.number} (creates unintended direct short).`,
              rungId: rung.id,
              rungNumber: rung.number,
              suggestion: 'Insert at least one contact into the branch or delete the empty path.',
            });
          } else {
            checkSeriesStructure(branch, rung);
          }
        }
      }
    }
  };

  for (const rung of rungs) {
    if (rung.outputs.length === 0) {
      pushIssue({
        severity: 'error',
        code: 'LAD-RNG-01',
        message: `Rung ${rung.number} ("${rung.title}") has no output coil or output instruction.`,
        rungId: rung.id,
        rungNumber: rung.number,
        suggestion: 'Add an output coil (OUT/SET/RST) or output instruction block (TON/CTU/MOV) to complete the rung.',
      });
    }

    if (rung.inputNodes.length === 0) {
      pushIssue({
        severity: 'warning',
        code: 'LAD-RNG-02',
        message: `Rung ${rung.number} connects outputs directly to the left power rail without an input condition.`,
        rungId: rung.id,
        rungNumber: rung.number,
        suggestion: 'Add a conditional contact (or Always-ON relay such as SM400 on FX5U) for clarity.',
      });
    }

    checkSeriesStructure(rung.inputNodes, rung);

    const elements: LadderElement[] = collectRungElements(rung);
    for (const el of elements) {
      if (seenIds.has(el.id)) {
        pushIssue({
          severity: 'error',
          code: 'LAD-ID-01',
          message: `Duplicate internal element identifier "${el.id}" on Rung ${rung.number}.`,
          rungId: rung.id,
          rungNumber: rung.number,
          elementId: el.id,
        });
      }
      seenIds.add(el.id);

      const addr = el.address.trim().toUpperCase();
      const symText = `${el.symbol ?? ''} ${el.comment ?? ''}`.toUpperCase();
      if (symText.includes('ESTOP') || symText.includes('E-STOP') || symText.includes('EMERGENCY')) {
        hasEstopReference = true;
      }

      // 1. Validate address against manufacturer PLC model rules
      const addrCheck = adapter.validateAddress(el.address);
      if (!addrCheck.valid) {
        pushIssue({
          severity: 'error',
          code: 'PLC-ADDR-01',
          message: addrCheck.reason ?? `Invalid address "${el.address}" for ${adapter.plcModel}.`,
          rungId: rung.id,
          rungNumber: rung.number,
          elementId: el.id,
          address: el.address,
          suggestion: `Use a valid ${adapter.name} ${adapter.series} address (e.g., ${adapter.deviceRanges
            .slice(0, 3)
            .map((r) => r.example)
            .join(', ')}).`,
        });
      }

      // 2. Check undeclared symbol
      if (addrCheck.valid && !symbolMap.has(addr) && !el.symbol?.trim()) {
        pushIssue({
          severity: 'info',
          code: 'SYM-UNDECL-01',
          message: `Device ${addr} on Rung ${rung.number} has no symbolic tag name assigned.`,
          rungId: rung.id,
          rungNumber: rung.number,
          elementId: el.id,
          address: addr,
          suggestion: 'Assign a descriptive symbol in Properties or the Device Table for maintainability.',
        });
      }

      // 3. Check contact / coil validity (read-only devices, word-as-bit, double coil)
      const specialDef = adapter.id === 'mitsubishi' ? getSpecialRelayDefinition(addr) : undefined;
      if (el.kind === 'contact' && addrCheck.valid) {
        const wordPrefix = /^(D|W|SW|R|Z|SD|%MW|%MD)/.test(addr);
        if (addrCheck.category === 'DATA' || wordPrefix) {
          pushIssue({
            severity: 'error',
            code: 'PLC-TYPE-MISMATCH',
            message: `Word register "${addr}" cannot be used directly as a bit contact on Rung ${rung.number}.`,
            rungId: rung.id,
            rungNumber: rung.number,
            elementId: el.id,
            address: addr,
            suggestion: 'Use a comparator (CMP_EQ / CMP_GT / CMP_LT) or bit relay (M/X/Y/SM).',
          });
        }
      }

      if (el.kind === 'coil') {
        const isReadOnlySpecial = specialDef?.accessMode === 'READ_ONLY';
        if ((addrCheck.valid && addrCheck.category === 'INPUT') || isReadOnlySpecial) {
          pushIssue({
            severity: 'error',
            code: 'PLC-RO-WRITE',
            message: `Cannot write coil "${addr}" on Rung ${rung.number}: ${
              isReadOnlySpecial ? `FX5U system relay ${addr} is read-only` : 'physical inputs are read-only'
            }.`,
            rungId: rung.id,
            rungNumber: rung.number,
            elementId: el.id,
            address: addr,
            suggestion: 'Target a writable Output (Y / %Q) or Internal Relay (M / %M).',
          });
        }
        if (el.coilType === 'OUT' || el.coilType === 'NEG') {
          const list = outCoilAssignments.get(addr) ?? [];
          list.push({ rungId: rung.id, rungNumber: rung.number, elementId: el.id });
          outCoilAssignments.set(addr, list);
        }
      }

      // 4. Instruction checks
      if (el.kind === 'instruction') {
        if (specialDef?.accessMode === 'READ_ONLY' && (el.op === 'MOV' || el.op === 'ADD' || el.op === 'SUB' || el.op === 'MUL' || el.op === 'DIV')) {
          pushIssue({
            severity: 'error',
            code: 'PLC-RO-WRITE',
            message: `Cannot target read-only system device "${addr}" in ${el.op} instruction on Rung ${rung.number}.`,
            rungId: rung.id,
            rungNumber: rung.number,
            elementId: el.id,
            address: addr,
          });
        }
        if (!adapter.supportedInstructions.includes(el.op)) {
          pushIssue({
            severity: 'error',
            code: 'PLC-INST-01',
            message: `Instruction "${el.op}" is not supported on ${adapter.plcModel}.`,
            rungId: rung.id,
            rungNumber: rung.number,
            elementId: el.id,
            address: addr,
          });
        }
        if (el.op === 'DIV') {
          const divisorRaw = (el.params?.srcB ?? '').trim().toUpperCase();
          const numericDiv = adapter.parsePresetNumeric(divisorRaw);
          if (numericDiv === 0) {
            pushIssue({
              severity: 'error',
              code: 'PLC-DIV-ZERO',
              message: `Division by constant zero (${divisorRaw || 'K0'}) on Rung ${rung.number} will cause a runtime division fault.`,
              rungId: rung.id,
              rungNumber: rung.number,
              elementId: el.id,
              address: addr,
              suggestion: 'Set a non-zero constant divisor or guard dynamic divisors with CMP_GT / CMP_EQ.',
            });
          } else if (divisorRaw && numericDiv === null) {
            const hasGuard = elements.some(
              (other) =>
                other.kind === 'instruction' &&
                (other.op === 'CMP_GT' || other.op === 'CMP_LT' || other.op === 'CMP_EQ') &&
                ((other.params?.presetOrSrcA ?? '').toUpperCase() === divisorRaw ||
                  (other.params?.srcB ?? '').toUpperCase() === divisorRaw)
            );
            if (!hasGuard) {
              pushIssue({
                severity: 'warning',
                code: 'PLC-DIV-ZERO-GUARD',
                message: `DIV instruction on Rung ${rung.number} divides by register "${divisorRaw}" without an explicit non-zero guard comparator.`,
                rungId: rung.id,
                rungNumber: rung.number,
                elementId: el.id,
                address: divisorRaw,
                suggestion: `Add a comparison check verifying ${divisorRaw} != 0 before executing DIV.`,
              });
            }
          }
        }

        if (el.op === 'TON' || el.op === 'TOF') {
          const presetRaw = el.params?.presetOrSrcA ?? '';
          const preset = adapter.parsePresetNumeric(presetRaw);
          if (preset === null || preset <= 0) {
            pushIssue({
              severity: 'error',
              code: 'PLC-TMR-01',
              message: `Timer ${el.address} on Rung ${rung.number} has invalid preset "${presetRaw}".`,
              rungId: rung.id,
              rungNumber: rung.number,
              elementId: el.id,
              address: el.address,
              suggestion:
                adapter.id === 'mitsubishi'
                  ? 'Use a positive K-constant (e.g., K50 for 5.0 seconds on a 100ms timer).'
                  : 'Use a positive time preset (e.g., T#5000ms or 5000).',
            });
          }
          if (addrCheck.valid && addrCheck.category !== 'TIMER' && adapter.id === 'mitsubishi') {
            pushIssue({
              severity: 'error',
              code: 'PLC-TMR-02',
              message: `FX5U timer instruction on Rung ${rung.number} must target a T-device (T0–T511), found "${el.address}".`,
              rungId: rung.id,
              rungNumber: rung.number,
              elementId: el.id,
              address: el.address,
            });
          }
        }

        if (el.op === 'CTU' || el.op === 'CTD') {
          const preset = adapter.parsePresetNumeric(el.params?.presetOrSrcA ?? '');
          if (preset === null || preset <= 0) {
            pushIssue({
              severity: 'error',
              code: 'PLC-CNT-01',
              message: `Counter ${el.address} on Rung ${rung.number} requires a positive preset value.`,
              rungId: rung.id,
              rungNumber: rung.number,
              elementId: el.id,
              address: el.address,
            });
          }
          if (addrCheck.valid && addrCheck.category !== 'COUNTER' && adapter.id === 'mitsubishi') {
            pushIssue({
              severity: 'error',
              code: 'PLC-CNT-02',
              message: `FX5U counter instruction on Rung ${rung.number} must target a C-device (C0–C255), found "${el.address}".`,
              rungId: rung.id,
              rungNumber: rung.number,
              elementId: el.id,
              address: el.address,
            });
          }
        }
      }
    }

    // Check SM402 initial scan pulse driving non-latched OUT coil (true on scan 1 only!)
    if (adapter.id === 'mitsubishi') {
      const usesSm402 = elements.some(
        (e) => e.kind === 'contact' && e.address.trim().toUpperCase() === 'SM402'
      );
      if (usesSm402 && rung.outputs.length > 0) {
        const onlyUnlatchedOut = rung.outputs.every(
          (o) => o.kind === 'coil' && (o.coilType === 'OUT' || o.coilType === 'NEG')
        );
        if (onlyUnlatchedOut) {
          pushIssue({
            severity: 'warning',
            code: 'PLC-SM402-NONLATCH',
            message: `Rung ${rung.number} uses SM402 (initial scan 1-pulse) to drive a non-latched OUT coil; the output will drop OFF on scan 2.`,
            rungId: rung.id,
            rungNumber: rung.number,
            address: 'SM402',
            suggestion: 'Use SET or a self-holding branch (or MOV/ADD init instruction) when gating logic with SM402.',
          });
        }
      }
    }
  }

  // 5. Duplicate OUT coil detection (double-coil syndrome!)
  for (const [addr, usages] of outCoilAssignments.entries()) {
    if (usages.length > 1) {
      for (const u of usages) {
        pushIssue({
          severity: 'error',
          code: 'PLC-DBL-COIL',
          message: `Duplicate standard output coil assignment for "${addr}" (assigned on rungs ${usages
            .map((x) => x.rungNumber)
            .join(', ')}). Last rung overwrites earlier rungs.`,
          rungId: u.rungId,
          rungNumber: u.rungNumber,
          elementId: u.elementId,
          address: addr,
          suggestion: 'Combine driving conditions with parallel branches into a single OUT coil, or use SET/RST pairs.',
        });
      }
    }
  }

  // 6. Industrial safety engineering review reminder (Mandatory per Section 17)
  if (hasEstopReference) {
    pushIssue({
      severity: 'info',
      code: 'SAFE-ESTOP-01',
      message:
        'Emergency Stop logic detected in standard PLC ladder. Standard PLC logic must NEVER replace a hardwired safety relay or certified safety PLC (ISO 13849 / IEC 62061).',
      suggestion: 'Verify physical hardwired E-Stop safety circuit removes actuator power independently.',
    });
  } else {
    pushIssue({
      severity: 'warning',
      code: 'SAFE-ESTOP-02',
      message: 'No Emergency Stop interlock reference detected in this program.',
      suggestion: 'Ensure machine stop/interlock status is monitored in software in addition to hardwired safety relays.',
    });
  }

  if (!adapter.officialCompileVerified) {
    pushIssue({
      severity: 'info',
      code: 'COMPAT-01',
      message: `Internal PLC GENIUS validation only (${adapter.plcModel}). Official verification in ${adapter.engineeringSoftware} has not been executed.`,
    });
  }

  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const infos = issues.filter((i) => i.severity === 'info').length;

  return {
    timestamp: new Date().toISOString(),
    manufacturer: project.manufacturer,
    plcModel: project.plcModel,
    isInternalValidationOnly: true,
    errors,
    warnings,
    infos,
    issues,
  };
}
