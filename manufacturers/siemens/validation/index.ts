import type { PLCProject } from '../../../packages/shared-types/src/index.ts';
import type {
  ManufacturerValidationIssue,
  ManufacturerValidationResult,
} from '../../core/types.ts';
import { parseSiemensAddress } from '../devices/index.ts';
import { SIEMENS_INSTRUCTION_CATALOGUE } from '../instructions/index.ts';

const SUPPORTED_S7_OPCODES = new Set(
  SIEMENS_INSTRUCTION_CATALOGUE.filter((i) => i.supported).map((i) => i.universalOpcode.toUpperCase())
);

/**
 * Deterministic Siemens S7-1200 / S7-1500 project validator.
 * Checks byte.bit addressing (%I/%Q/%M 0..7), rejects Mitsubishi syntax,
 * enforces read-only %I coils, validates IEC timers/counters and edge-bit reminders.
 */
export function validateSiemensProject(
  project: PLCProject,
  options?: { cpuModel?: string; firmwareVersion?: string }
): ManufacturerValidationResult {
  const cpuModel = options?.cpuModel || project.plcModel || 'CPU 1214C DC/DC/RLY';
  const firmwareVersion = options?.firmwareVersion || project.firmwareVersion || (cpuModel.includes('15') ? 'V3.0' : 'V4.6');
  const issues: ManufacturerValidationIssue[] = [];

  for (const program of project.programs) {
    for (const network of program.networks) {
      for (const rung of network.rungs) {
        for (const el of rung.elements) {
          const parsed = parseSiemensAddress(el.device.address, cpuModel);
          if (!parsed.valid) {
            issues.push({
              errorCode: parsed.errorCode || 'S7-ADDR-INVALID',
              severity: 'error',
              definiteFailure: true,
              message: `Rung ${rung.rungNumber}: ${parsed.errorMessage}`,
              rungId: rung.id,
              rungNumber: rung.rungNumber,
              elementId: el.id,
              deviceAddress: el.device.address,
              suggestion: parsed.suggestion,
              documentationRef: 'SIMATIC S7-1200/S7-1500 Addressing Guide',
            });
          } else if (el.kind === 'coil' && parsed.isReadOnly) {
            issues.push({
              errorCode: 'S7-WRITE-READONLY-INPUT',
              severity: 'error',
              definiteFailure: true,
              message: `Rung ${rung.rungNumber}: Cannot drive process image input "${parsed.normalized}" with a LAD output coil.`,
              rungId: rung.id,
              rungNumber: rung.rungNumber,
              elementId: el.id,
              deviceAddress: parsed.normalized,
              suggestion: 'Write to an output (%Q0.0), bit memory (%M0.0), or Data Block bit (DB1.DBX0.0).',
            });
          }

          if (el.kind === 'contact' && (el.contactType === 'POSITIVE_EDGE' || el.contactType === 'NEGATIVE_EDGE')) {
            const hasEdgeBit = Boolean(el.manufacturerMetadata?.vendorAttributes?.edgeMemoryBit);
            if (!hasEdgeBit) {
              issues.push({
                errorCode: 'S7-EDGE-MEMORY-BIT-NOTE',
                severity: 'warning',
                definiteFailure: false,
                message: `Rung ${rung.rungNumber}: Siemens ${el.contactType === 'POSITIVE_EDGE' ? 'P_TRIG' : 'N_TRIG'} on "${el.device.address}" requires a dedicated persistent edge memory bit (e.g., %M100.0) in TIA Portal.`,
                rungId: rung.id,
                rungNumber: rung.rungNumber,
                elementId: el.id,
                deviceAddress: el.device.address,
                suggestion: 'Assign an unused %M or Static DB BOOL bit for edge storage when importing into TIA Portal.',
                documentationRef: 'TIA Portal LAD — P_TRIG / N_TRIG',
              });
            }
          }

          if (el.kind === 'instruction') {
            const op = el.opcode.toUpperCase();
            if (!SUPPORTED_S7_OPCODES.has(op) && op !== 'END') {
              issues.push({
                errorCode: 'S7-UNSUPPORTED-OPCODE',
                severity: 'error',
                definiteFailure: true,
                message: `Rung ${rung.rungNumber}: Instruction "${el.opcode}" is not supported by the Siemens S7-1200/S7-1500 adapter.`,
                rungId: rung.id,
                rungNumber: rung.rungNumber,
                elementId: el.id,
                suggestion: 'Use documented Siemens LAD instructions (TON, TOF, TONR/RTO, CTU, CTD, CMP_*, MOV, ADD, SUB, MUL, DIV, BIT_*, SHL/SHR).',
              });
            }

            // Validate every instruction operand
            for (const operand of el.operands) {
              const opParsed = parseSiemensAddress(operand.reference.address, cpuModel);
              if (!opParsed.valid) {
                issues.push({
                  errorCode: opParsed.errorCode || 'S7-OPERAND-INVALID',
                  severity: 'error',
                  definiteFailure: true,
                  message: `Rung ${rung.rungNumber} (${el.opcode} operand ${operand.name}): ${opParsed.errorMessage}`,
                  rungId: rung.id,
                  rungNumber: rung.rungNumber,
                  elementId: el.id,
                  deviceAddress: operand.reference.address,
                  suggestion: opParsed.suggestion,
                });
              }
            }
          }
        }
      }
    }
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const infoCount = issues.filter((i) => i.severity === 'info').length;

  return {
    valid: errorCount === 0,
    manufacturer: 'siemens',
    cpuModel,
    firmwareVersion,
    checkedAt: new Date().toISOString(),
    errorCount,
    warningCount,
    infoCount,
    issues,
  };
}
