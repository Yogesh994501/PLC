import type { PLCProject } from '../../shared-types/src/index.ts';
import { validateUniversalProject } from '../../ladder-core/src/index.ts';
import { manufacturerRegistry } from '../../../manufacturers/core/index.ts';
import { runLogicDiagnostics } from './logicDiagnostics.ts';
import type {
  PLCValidationReport,
  ValidationCategory,
  ValidationDiagnostic,
} from './types.ts';

export * from './types.ts';
export { runLogicDiagnostics } from './logicDiagnostics.ts';

/**
 * Unified Phase 7 + Phase 8 Deterministic PLC Validation Engine.
 * Combines:
 * 1. Phase 2 Universal Structural Validation (connectivity, branches, duplicate IDs, missing operands)
 * 2. Phase 5 & Phase 8 Manufacturer Adapter Validation (Mitsubishi FX5U, Siemens S7-1200/S7-1500, Rockwell, Omron, Schneider, Tier 3)
 * 3. Phase 7 Logic, Timer/Counter, and Runtime-Safety Diagnostics
 *
 * Strictly distinguishes definite errors (valid=false) from potential warnings (valid=true, hasWarnings=true).
 */
export function validatePLCProject(project: PLCProject): PLCValidationReport {
  const checkedAt = new Date().toISOString();
  const diagnostics: ValidationDiagnostic[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (diag: ValidationDiagnostic) => {
    const key = `${diag.code}|${diag.rungId ?? ''}|${diag.elementId ?? ''}|${diag.deviceAddress ?? ''}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    diagnostics.push(diag);
  };

  // Map rungId -> rungNumber for readable diagnostics
  const rungNumberById = new Map<string, number>();
  for (const program of project.programs) {
    for (const network of program.networks) {
      for (const rung of network.rungs) {
        rungNumberById.set(rung.id, rung.rungNumber);
      }
    }
  }

  // 1. Structural Validation (Phase 2)
  const structural = validateUniversalProject(project);
  structural.issues.forEach((issue, idx) => {
    pushUnique({
      id: `struct-${idx + 1}-${issue.errorCode}`,
      code: issue.errorCode,
      category: 'structural',
      severity: issue.severity,
      definiteFailure: issue.severity === 'error',
      message: issue.message,
      rungId: issue.rungId,
      rungNumber: issue.rungId ? rungNumberById.get(issue.rungId) : undefined,
      elementId: issue.elementId,
      suggestions: issue.suggestions ?? [],
    });
  });

  // 2. Manufacturer-Specific Validation (Phase 5 & Phase 8 Multi-Manufacturer Registry)
  if (project.manufacturer !== 'universal') {
    const mfgResult = manufacturerRegistry.validateForManufacturer(
      project,
      project.manufacturer,
      project.plcModel
    );
    mfgResult.issues.forEach((d, idx) => {
      // Avoid double-reporting double-coil when Phase 7 logic pass also checks it
      const isDoubleCoil = d.errorCode.includes('DOUBLE_COIL') || d.errorCode.includes('DUPLICATE_COIL');
      const code = isDoubleCoil ? 'VAL-LOGIC-DOUBLE-COIL' : d.errorCode;
      pushUnique({
        id: `mfg-${idx + 1}-${code}`,
        code,
        category: 'manufacturer',
        severity: d.severity,
        definiteFailure: d.definiteFailure,
        message: d.message,
        rungId: d.rungId,
        rungNumber: d.rungNumber ?? (d.rungId ? rungNumberById.get(d.rungId) : undefined),
        elementId: d.elementId,
        deviceAddress: d.deviceAddress,
        suggestions: d.suggestion ? [d.suggestion] : [],
        documentationRef: d.documentationRef,
      });
    });
  }

  // 3. Phase 7 Logic, Timer/Counter, and Runtime-Safety Diagnostics
  const logicDiags = runLogicDiagnostics(project);
  for (const d of logicDiags) {
    pushUnique(d);
  }

  const byCategory: Record<ValidationCategory, number> = {
    structural: 0,
    manufacturer: 0,
    logic: 0,
    timer_counter: 0,
    runtime_safety: 0,
  };

  let errors = 0;
  let warnings = 0;
  let infos = 0;
  let definiteFailures = 0;
  let potentialWarnings = 0;

  for (const d of diagnostics) {
    byCategory[d.category] += 1;
    if (d.severity === 'error') errors += 1;
    else if (d.severity === 'warning') warnings += 1;
    else infos += 1;

    if (d.definiteFailure) definiteFailures += 1;
    else if (d.severity === 'warning') potentialWarnings += 1;
  }

  return {
    valid: errors === 0,
    hasWarnings: warnings > 0,
    checkedAt,
    manufacturer: project.manufacturer,
    plcModel: project.plcModel,
    summary: {
      total: diagnostics.length,
      errors,
      warnings,
      infos,
      definiteFailures,
      potentialWarnings,
      byCategory,
    },
    diagnostics,
  };
}
