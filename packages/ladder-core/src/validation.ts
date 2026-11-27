import type {
  PLCProject,
  StructuralValidationIssue,
  StructuralValidationResult,
  UniversalContactVariant,
  UniversalCoilVariant,
  UniversalInstructionCategory,
} from '../../shared-types/src/index.ts';
import { validateRungConnectivity } from './connectivity.ts';

const VALID_CONTACT_TYPES = new Set<UniversalContactVariant>([
  'NO',
  'NC',
  'POSITIVE_EDGE',
  'NEGATIVE_EDGE',
]);
const VALID_COIL_TYPES = new Set<UniversalCoilVariant>(['NORMAL', 'SET', 'RESET', 'NEGATED']);
const VALID_INST_CATEGORIES = new Set<UniversalInstructionCategory>([
  'TIMER',
  'COUNTER',
  'COMPARE',
  'ARITHMETIC',
  'MOVE',
  'SHIFT',
  'DATA_CONVERSION',
  'FUNCTION_BLOCK',
]);

/**
 * Deterministic structural validation for the Universal PLC Ladder Data Model.
 * Never depends on AI. Validates hierarchy, unique IDs, connectivity, branches,
 * element types, required operands, duplicate definitions, and execution order.
 */
export function validateUniversalProject(project: PLCProject): StructuralValidationResult {
  const issues: StructuralValidationIssue[] = [];
  const globalIds = new Set<string>();

  const registerId = (id: string, kind: string, rungId?: string, elementId?: string) => {
    if (!id || !id.trim()) {
      issues.push({
        severity: 'error',
        errorCode: 'STRUCT_EMPTY_ID',
        message: `${kind} is missing a required unique identifier.`,
        rungId,
        elementId,
        suggestions: ['Assign a non-empty stable unique identifier using the ladder-core factory functions.'],
      });
      return;
    }
    if (globalIds.has(id)) {
      issues.push({
        severity: 'error',
        errorCode: 'STRUCT_DUPLICATE_ID',
        message: `Duplicate identifier "${id}" detected (${kind}).`,
        rungId,
        elementId,
        suggestions: ['Every project, program, network, rung, branch, and element must have a globally unique ID.'],
      });
    } else {
      globalIds.add(id);
    }
  };

  // 1. Project-level checks
  registerId(project.id, 'PLCProject');
  if (!project || typeof project !== 'object') {
    issues.push({
      severity: 'error',
      errorCode: 'STRUCT_INVALID_PROJECT',
      message: 'PLCProject object is missing or malformed.',
      suggestions: ['Provide a valid structured PLCProject object.'],
    });
    return {
      valid: false,
      checkedAt: new Date().toISOString(),
      errorCount: 1,
      warningCount: 0,
      infoCount: 0,
      issues,
    };
  }
  if (!(project.name ?? '').trim()) {
    issues.push({
      severity: 'error',
      errorCode: 'STRUCT_MISSING_PROJECT_NAME',
      message: 'PLCProject is missing a required name.',
      suggestions: ['Provide a descriptive project name.'],
    });
  }
  if (!(project.plcModel ?? '').trim()) {
    issues.push({
      severity: 'warning',
      errorCode: 'STRUCT_MISSING_PLC_MODEL',
      message: 'PLCProject has no target PLC model specified.',
      suggestions: ['Select a PLC model or keep GENERIC_IEC_61131_3 during early design.'],
    });
  }
  const projectPrograms = Array.isArray(project.programs) ? project.programs : [];
  if (projectPrograms.length === 0) {
    issues.push({
      severity: 'error',
      errorCode: 'STRUCT_NO_PROGRAMS',
      message: 'PLCProject must contain at least one PLCProgram.',
      suggestions: ['Create a main program using createProgram().'],
    });
  }

  // 2. Program execution order & hierarchy checks
  const programOrders = new Set<number>();
  const standardCoilWrites = new Map<string, Array<{ rungId: string; elementId: string; rungNumber: number }>>();

  for (const program of projectPrograms) {
    if (!program || typeof program !== 'object') continue;
    registerId(program.id, 'PLCProgram');
    if (!(program.name ?? '').trim()) {
      issues.push({
        severity: 'error',
        errorCode: 'STRUCT_MISSING_PROGRAM_NAME',
        message: `Program "${program.id}" is missing a name.`,
        suggestions: ['Provide a valid program identifier (e.g. MAIN_CONTROL).'],
      });
    }
    if (!Number.isInteger(program.executionOrder) || program.executionOrder < 0) {
      issues.push({
        severity: 'error',
        errorCode: 'STRUCT_INVALID_EXECUTION_ORDER',
        message: `Program "${program.name}" has invalid executionOrder (${program.executionOrder}).`,
        suggestions: ['Use non-negative integer execution orders starting at 0.'],
      });
    } else if (programOrders.has(program.executionOrder)) {
      issues.push({
        severity: 'error',
        errorCode: 'STRUCT_DUPLICATE_EXECUTION_ORDER',
        message: `Duplicate program executionOrder ${program.executionOrder} on program "${program.name}".`,
        suggestions: ['Assign distinct executionOrder values to guarantee deterministic scan order.'],
      });
    } else {
      programOrders.add(program.executionOrder);
    }

    const programNetworks = Array.isArray(program.networks) ? program.networks : [];
    if (programNetworks.length === 0) {
      issues.push({
        severity: 'warning',
        errorCode: 'STRUCT_EMPTY_PROGRAM',
        message: `Program "${program.name}" contains no ladder networks.`,
        suggestions: ['Add at least one LadderNetwork using createNetwork().'],
      });
    }

    const networkOrders = new Set<number>();
    for (const network of programNetworks) {
      if (!network || typeof network !== 'object') continue;
      registerId(network.id, 'LadderNetwork');
      if (!Number.isInteger(network.executionOrder) || network.executionOrder < 0) {
        issues.push({
          severity: 'error',
          errorCode: 'STRUCT_INVALID_EXECUTION_ORDER',
          message: `Network "${network.name}" has invalid executionOrder (${network.executionOrder}).`,
          suggestions: ['Use non-negative integer execution orders.'],
        });
      } else if (networkOrders.has(network.executionOrder)) {
        issues.push({
          severity: 'error',
          errorCode: 'STRUCT_DUPLICATE_EXECUTION_ORDER',
          message: `Duplicate network executionOrder ${network.executionOrder} in program "${program.name}".`,
          suggestions: ['Ensure each network in a program has a unique executionOrder.'],
        });
      } else {
        networkOrders.add(network.executionOrder);
      }

      const rungNumbers = new Set<number>();
      for (const rung of Array.isArray(network.rungs) ? network.rungs : []) {
        if (!rung || typeof rung !== 'object') continue;
        const safeOutputs = Array.isArray(rung.outputInstructions) ? rung.outputInstructions : [];
        const safeBranches = Array.isArray(rung.branches) ? rung.branches : [];
        const safeElements = Array.isArray(rung.elements) ? rung.elements : [];
        const safeMainIds = Array.isArray(rung.mainPath?.elementIds) ? rung.mainPath.elementIds : [];

        registerId(rung.id, 'LadderRung', rung.id);
        if (!Number.isInteger(rung.rungNumber) || rung.rungNumber < 0) {
          issues.push({
            severity: 'error',
            errorCode: 'STRUCT_INVALID_RUNG_NUMBER',
            message: `Rung "${rung.id}" has invalid rungNumber (${rung.rungNumber}).`,
            rungId: rung.id,
            suggestions: ['Number rungs sequentially starting from 0 or 1.'],
          });
        } else if (rungNumbers.has(rung.rungNumber)) {
          issues.push({
            severity: 'error',
            errorCode: 'STRUCT_DUPLICATE_RUNG_NUMBER',
            message: `Duplicate rungNumber ${rung.rungNumber} inside network "${network.name}".`,
            rungId: rung.id,
            suggestions: ['Renumber rungs so each rung number is unique within its network.'],
          });
        } else {
          rungNumbers.add(rung.rungNumber);
        }

        if (safeOutputs.length === 0) {
          issues.push({
            severity: 'error',
            errorCode: 'STRUCT_MISSING_OUTPUT',
            message: `Rung ${rung.rungNumber} ("${rung.label}") has no outputInstructions.`,
            rungId: rung.id,
            suggestions: ['Attach at least one coil or output instruction to the rung.'],
          });
        }

        for (const br of safeBranches) {
          if (br) registerId(br.id, 'LadderBranch', rung.id);
        }

        const rungElMap = new Map(safeElements.filter(Boolean).map((e) => [e.id, e]));
        for (const elId of safeMainIds) {
          if (!rungElMap.has(elId)) {
            issues.push({
              severity: 'error',
              errorCode: 'STRUCT_UNKNOWN_MAIN_PATH_ELEMENT',
              message: `Rung ${rung.rungNumber} mainPath references unknown element ID "${elId}".`,
              rungId: rung.id,
              elementId: elId,
              suggestions: ['Ensure every element ID in mainPath exists in rung.elements.'],
            });
          }
        }

        for (const el of safeElements) {
          if (!el) continue;
          registerId(el.id, `LadderElement(${el.kind})`, rung.id, el.id);

          if (!el.device || !(el.device.address ?? '').trim()) {
            issues.push({
              severity: 'error',
              errorCode: 'STRUCT_MISSING_DEVICE_ADDRESS',
              message: `Element "${el.id}" on rung ${rung.rungNumber} is missing a device address.`,
              rungId: rung.id,
              elementId: el.id,
              suggestions: ['Provide a valid symbolic or physical address in the DeviceReference.'],
            });
          }

          if (el.kind === 'contact') {
            if (!VALID_CONTACT_TYPES.has(el.contactType)) {
              issues.push({
                severity: 'error',
                errorCode: 'STRUCT_INVALID_ELEMENT_TYPE',
                message: `Unsupported contactType "${String(el.contactType)}" on element "${el.id}".`,
                rungId: rung.id,
                elementId: el.id,
                suggestions: ['Use NO, NC, POSITIVE_EDGE, or NEGATIVE_EDGE.'],
              });
            }
          } else if (el.kind === 'coil') {
            if (!VALID_COIL_TYPES.has(el.coilType)) {
              issues.push({
                severity: 'error',
                errorCode: 'STRUCT_INVALID_ELEMENT_TYPE',
                message: `Unsupported coilType "${String(el.coilType)}" on element "${el.id}".`,
                rungId: rung.id,
                elementId: el.id,
                suggestions: ['Use NORMAL, SET, RESET, or NEGATED.'],
              });
            }
            if (el.device?.deviceFamily === 'INPUT') {
              issues.push({
                severity: 'error',
                errorCode: 'STRUCT_COIL_DRIVES_INPUT',
                message: `Coil "${el.id}" on rung ${rung.rungNumber} targets an INPUT device family ("${el.device.address}").`,
                rungId: rung.id,
                elementId: el.id,
                suggestions: ['Target an OUTPUT or INTERNAL_RELAY device instead.'],
              });
            }
            if ((el.coilType === 'NORMAL' || el.coilType === 'NEGATED') && el.device?.address) {
              const key = `${el.device.deviceFamily}:${el.device.address.toUpperCase()}`;
              const list = standardCoilWrites.get(key) ?? [];
              list.push({ rungId: rung.id, elementId: el.id, rungNumber: rung.rungNumber });
              standardCoilWrites.set(key, list);
            }
          } else if (el.kind === 'instruction') {
            if (!VALID_INST_CATEGORIES.has(el.category)) {
              issues.push({
                severity: 'error',
                errorCode: 'STRUCT_INVALID_ELEMENT_TYPE',
                message: `Unsupported instruction category "${String(el.category)}" on element "${el.id}".`,
                rungId: rung.id,
                elementId: el.id,
                suggestions: ['Use TIMER, COUNTER, COMPARE, ARITHMETIC, MOVE, SHIFT, DATA_CONVERSION, or FUNCTION_BLOCK.'],
              });
            }
            if (!(el.opcode ?? '').trim()) {
              issues.push({
                severity: 'error',
                errorCode: 'STRUCT_MISSING_OPCODE',
                message: `Instruction "${el.id}" on rung ${rung.rungNumber} is missing an opcode.`,
                rungId: rung.id,
                elementId: el.id,
                suggestions: ['Specify an instruction opcode such as TON, CTU, MOV, ADD, or CMP.'],
              });
            }
            if (!Array.isArray(el.operands) || el.operands.length === 0) {
              issues.push({
                severity: 'error',
                errorCode: 'STRUCT_MISSING_OPERANDS',
                message: `Instruction "${el.opcode}" (${el.id}) on rung ${rung.rungNumber} requires at least one operand.`,
                rungId: rung.id,
                elementId: el.id,
                suggestions: ['Add required IN / OUT operands to the instruction.'],
              });
            }
          }
        }

        // 3. Explicit connectivity validation
        if (rung.connectivity && Array.isArray(rung.connectivity.nodes) && Array.isArray(rung.connectivity.connections)) {
          issues.push(...validateRungConnectivity(rung));
        } else {
          issues.push({
            severity: 'error',
            errorCode: 'CONN_MISSING_CONNECTIVITY',
            message: `Rung ${rung.rungNumber} ("${rung.label}") is missing a valid connectivity graph.`,
            rungId: rung.id,
            suggestions: ['Restore nodes and connections via createRung().'],
          });
        }
      }
    }
  }

  // 4. Conflicting standard coil definitions across rungs
  for (const [key, usages] of standardCoilWrites.entries()) {
    if (usages.length > 1) {
      for (const usage of usages) {
        issues.push({
          severity: 'warning',
          errorCode: 'STRUCT_CONFLICTING_COIL_ASSIGNMENT',
          message: `Device ${key} is driven by multiple NORMAL/NEGATED coils across rungs ${usages
            .map((u) => u.rungNumber)
            .join(', ')}.`,
          rungId: usage.rungId,
          elementId: usage.elementId,
          suggestions: ['Combine conditions with parallel branches or use SET/RESET coils.'],
        });
      }
    }
  }

  if (project.projectSettings?.educationalSafetyBanner) {
    issues.push({
      severity: 'info',
      errorCode: 'SAFETY_NOTICE',
      message: project.projectSettings.educationalSafetyBanner,
      suggestions: ['Always perform formal engineering and safety review before field commissioning.'],
    });
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const infoCount = issues.filter((i) => i.severity === 'info').length;

  return {
    valid: errorCount === 0,
    checkedAt: new Date().toISOString(),
    errorCount,
    warningCount,
    infoCount,
    issues,
  };
}
