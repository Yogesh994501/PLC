import type {
  DeviceFamily,
  LadderRung,
  ManufacturerIdentifier as ManufacturerId,
  PLCProject,
  UniversalCoilElement,
  UniversalCoilVariant,
  UniversalContactElement,
  UniversalContactVariant,
  UniversalDataType,
  UniversalInstructionCategory,
  UniversalInstructionElement,
  UniversalLadderElement,
} from '../../../../../packages/shared-types/src/index.ts';
import {
  addParallelBranchToRung,
  createCoil,
  createContact,
  createDeviceReference,
  createInstruction,
  createNetwork,
  createProgram,
  createProject,
  createRung,
  validateUniversalProject,
} from '../../../../../packages/ladder-core/src/index.ts';
import {
  buildGXWorks3CompatibilityReport,
  compileProjectToMitsubishiIR,
  formatMitsubishiInstructionList,
  parseFX5UDeviceAddress,
  validateFX5UProject,
  type FX5UCpuModel,
} from '../../../../../manufacturers/mitsubishi/index.ts';
import { manufacturerRegistry } from '../../../../../manufacturers/core/index.ts';
import { AIProviderError, type AIProviderAdapter } from '../providers/types.ts';
import { buildLadderGenerationPrompt } from '../prompts/index.ts';
import {
  detectUnsupportedBlueprintInstructions,
  MANDATORY_AI_SAFETY_DISCLAIMER,
  MANDATORY_GX3_HONESTY_NOTICE,
  validateIOAssignments,
} from '../safety/index.ts';
import {
  parseStructuredJsonSafely,
  type BlueprintCompareNode,
  type BlueprintContactNode,
  type BlueprintRung,
  type ExtractedIOItem,
  type GenerationPreviewResponse,
  type RequirementAnalysis,
  type StructuredLadderBlueprint,
} from '../schemas/index.ts';

function safeStr(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function extractAddress(node: unknown, keys: string[]): string {
  if (!node || typeof node !== 'object') return '';
  const rec = node as Record<string, unknown>;
  for (const key of keys) {
    const val = rec[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
    if (val && typeof val === 'object' && 'address' in (val as Record<string, unknown>)) {
      const nested = safeStr((val as Record<string, unknown>).address);
      if (nested) return nested;
    }
  }
  return '';
}

function inferDeviceRef(
  address: unknown,
  symbol: unknown,
  comment: unknown,
  manufacturer: ManufacturerId,
  fallbackFamily: DeviceFamily = 'INTERNAL_RELAY',
  fallbackDataType: UniversalDataType = 'BOOL'
) {
  const cleanAddr = safeStr(address).toUpperCase() || 'UNASSIGNED';
  const cleanSymbol = safeStr(symbol);
  const cleanComment = safeStr(comment);
  if (manufacturer === 'mitsubishi') {
    const parsed = parseFX5UDeviceAddress(cleanAddr);
    return createDeviceReference({
      manufacturer: 'mitsubishi',
      deviceFamily: parsed.spec?.universalFamily ?? fallbackFamily,
      address: parsed.valid ? parsed.normalized : cleanAddr,
      dataType: parsed.spec?.defaultDataType ?? fallbackDataType,
      symbol: cleanSymbol || cleanAddr,
      description: cleanComment || cleanSymbol || cleanAddr,
      metadata: {
        cpuSeries: 'MELSEC iQ-F FX5U',
        targetSoftware: 'GX Works3',
        generatedBy: 'plc-genius-ai-phase6',
      },
    });
  }
  return createDeviceReference({
    manufacturer,
    deviceFamily: fallbackFamily,
    address: cleanAddr,
    dataType: fallbackDataType,
    symbol: cleanSymbol || cleanAddr,
    description: cleanComment || cleanSymbol || cleanAddr,
  });
}

function normalizeContactVariant(raw: unknown): UniversalContactVariant {
  if (raw === 'NO' || raw === 'NC' || raw === 'POSITIVE_EDGE' || raw === 'NEGATIVE_EDGE') {
    return raw;
  }
  return 'NO';
}

function normalizeCoilVariant(raw: unknown): UniversalCoilVariant {
  if (raw === 'NORMAL' || raw === 'SET' || raw === 'RESET' || raw === 'NEGATED') {
    return raw;
  }
  return 'NORMAL';
}

function normalizeInstructionCategory(raw: unknown): UniversalInstructionCategory {
  if (raw === 'CONVERSION') return 'DATA_CONVERSION';
  const allowed: UniversalInstructionCategory[] = [
    'TIMER',
    'COUNTER',
    'COMPARE',
    'ARITHMETIC',
    'MOVE',
    'SHIFT',
    'DATA_CONVERSION',
    'FUNCTION_BLOCK',
  ];
  return allowed.includes(raw as UniversalInstructionCategory)
    ? (raw as UniversalInstructionCategory)
    : 'FUNCTION_BLOCK';
}

function buildLeafElement(
  leaf: BlueprintContactNode | BlueprintCompareNode,
  idPrefix: string,
  manufacturer: ManufacturerId
): UniversalContactElement | UniversalInstructionElement {
  const rec = (leaf ?? {}) as unknown as Record<string, unknown>;
  if (leaf?.kind === 'compare') {
    const leftAddr = extractAddress(rec, ['leftAddress', 'left', 'srcA', 'address', 'device']) || 'D0';
    const rightAddr = extractAddress(rec, ['rightAddress', 'right', 'srcB', 'preset', 'value']) || 'K0';
    const opcode = (safeStr(rec.opcode) || safeStr(rec.op) || 'LD=').toUpperCase();
    const comment = safeStr(rec.comment) || undefined;
    const leftRef = inferDeviceRef(leftAddr, rec.symbol, comment, manufacturer, 'DATA_REGISTER', 'INT');
    const rightRef = inferDeviceRef(rightAddr, undefined, undefined, manufacturer, 'CONSTANT', 'INT');
    return createInstruction({
      id: idPrefix,
      category: 'COMPARE',
      opcode,
      device: leftRef,
      operands: [
        { name: 's1', direction: 'IN', reference: leftRef },
        { name: 's2', direction: 'IN', reference: rightRef },
      ],
      comment,
    });
  }

  const contactAddr = extractAddress(rec, ['address', 'device', 'targetAddress']) || 'M0';
  const comment = safeStr(rec.comment) || undefined;
  return createContact({
    id: idPrefix,
    contactType: normalizeContactVariant(rec.contactType),
    device: inferDeviceRef(contactAddr, rec.symbol, comment, manufacturer, 'INPUT', 'BOOL'),
    comment,
  });
}

/**
 * Deterministically compiles a BlueprintRung into a Phase 2 universal LadderRung
 * with explicit electrical connectivity and parallel branches.
 */
export function compileBlueprintRung(
  bpRung: BlueprintRung,
  manufacturer: ManufacturerId,
  idSeed: string
): LadderRung {
  const mainElements: UniversalLadderElement[] = [];
  const pendingBranches: Array<{
    splitAnchorMainIndex: number; // -1 means leftRail
    mergeAnchorMainIndex: number; // index in mainElements AFTER parallel block, or -1 for first output
    elements: UniversalLadderElement[];
    comment?: string;
  }> = [];

  let leafCounter = 0;
  for (const step of bpRung.inputSteps ?? []) {
    if (step.kind === 'parallel' && Array.isArray(step.branches) && step.branches.length > 0) {
      const splitAnchorMainIndex = mainElements.length - 1;
      // Branch 0 goes onto main path
      const primaryBranch = step.branches[0] ?? [];
      for (const leaf of primaryBranch) {
        leafCounter += 1;
        mainElements.push(buildLeafElement(leaf, `${idSeed}_m_${leafCounter}`, manufacturer));
      }
      const mergeAnchorMainIndex = mainElements.length; // will point to the next main element added after this parallel group, or -1 if none

      // Additional branches become parallel branches spanning split -> merge
      for (let bIdx = 1; bIdx < step.branches.length; bIdx++) {
        const brLeaves = step.branches[bIdx] ?? [];
        if (brLeaves.length === 0) continue;
        const brElements = brLeaves.map((leaf, lIdx) =>
          buildLeafElement(leaf, `${idSeed}_b${bIdx}_${lIdx + 1}_${++leafCounter}`, manufacturer)
        );
        pendingBranches.push({
          splitAnchorMainIndex,
          mergeAnchorMainIndex,
          elements: brElements,
          comment: step.comment ?? `Parallel branch ${bIdx}`,
        });
      }
    } else if (step.kind === 'contact' || step.kind === 'compare') {
      leafCounter += 1;
      mainElements.push(buildLeafElement(step, `${idSeed}_m_${leafCounter}`, manufacturer));
    }
  }

  const outputInstructions: Array<UniversalCoilElement | UniversalInstructionElement> = [];
  let outCounter = 0;
  for (const out of Array.isArray(bpRung.outputs) ? bpRung.outputs : []) {
    if (!out || typeof out !== 'object') continue;
    const outRec = out as unknown as Record<string, unknown>;
    outCounter += 1;
    if (out.kind === 'coil') {
      const coilAddr = extractAddress(outRec, ['address', 'targetAddress', 'device']) || 'M0';
      const comment = safeStr(outRec.comment) || undefined;
      outputInstructions.push(
        createCoil({
          id: `${idSeed}_out_${outCounter}`,
          coilType: normalizeCoilVariant(outRec.coilType),
          device: inferDeviceRef(coilAddr, outRec.symbol, comment, manufacturer, 'OUTPUT', 'BOOL'),
          comment,
        })
      );
    } else if (out.kind === 'instruction') {
      const cat = normalizeInstructionCategory(outRec.category);
      const fallbackFam: DeviceFamily =
        cat === 'TIMER' ? 'TIMER' : cat === 'COUNTER' ? 'COUNTER' : 'DATA_REGISTER';
      const fallbackDt: UniversalDataType = cat === 'TIMER' ? 'TIME' : 'INT';
      const targetAddr =
        extractAddress(outRec, ['targetAddress', 'address', 'device', 'target']) ||
        (cat === 'TIMER' ? 'T0' : cat === 'COUNTER' ? 'C0' : 'D0');
      const comment = safeStr(outRec.comment) || undefined;
      const targetRef = inferDeviceRef(
        targetAddr,
        outRec.symbol,
        comment,
        manufacturer,
        fallbackFam,
        fallbackDt
      );
      const rawOperands = Array.isArray(outRec.operands) ? outRec.operands : [];
      const operands = rawOperands
        .filter((op): op is Record<string, unknown> => Boolean(op && typeof op === 'object'))
        .map((op) => {
          const opAddr = extractAddress(op, ['address', 'value', 'preset', 'device', 'target']) || 'K0';
          const opDir = op.direction === 'OUT' || op.direction === 'IN_OUT' ? op.direction : 'IN';
          return {
            name: safeStr(op.name) || 'op',
            direction: opDir as 'IN' | 'IN_OUT' | 'OUT',
            reference: inferDeviceRef(
              opAddr,
              undefined,
              undefined,
              manufacturer,
              /^K-?\d+$/i.test(opAddr) ||
                /^H[0-9A-F]+$/i.test(opAddr) ||
                /^-?\d+(\.\d+)?$/.test(opAddr) ||
                /^T#\d+(?:MS|S|M|H)$/i.test(opAddr)
                ? 'CONSTANT'
                : 'DATA_REGISTER',
              (safeStr(op.dataType) as UniversalDataType) ||
                (/^T#/i.test(opAddr) ? 'TIME' : 'INT')
            ),
          };
        });
      const fallbackOpcode = cat === 'TIMER' ? 'TON' : cat === 'COUNTER' ? 'CTU' : 'MOV';
      const opcode = (safeStr(outRec.opcode) || safeStr(outRec.op) || fallbackOpcode).toUpperCase();
      outputInstructions.push(
        createInstruction({
          id: `${idSeed}_inst_${outCounter}`,
          category: cat,
          opcode,
          device: targetRef,
          operands,
          comment,
        })
      );
    }
  }

  let rung = createRung({
    id: `${idSeed}_rung`,
    rungNumber: bpRung.rungNumber,
    label: bpRung.label || `Rung ${bpRung.rungNumber}`,
    comment: bpRung.comment || '',
    mainElements,
    outputInstructions,
  });

  // Attach parallel branches using Phase 2 connectivity API
  for (const pb of pendingBranches) {
    const splitFromNodeId =
      pb.splitAnchorMainIndex < 0
        ? rung.connectivity.leftRailNodeId
        : `node_${mainElements[pb.splitAnchorMainIndex].id}`;

    const mergeToNodeId =
      pb.mergeAnchorMainIndex < mainElements.length
        ? `node_${mainElements[pb.mergeAnchorMainIndex].id}`
        : outputInstructions[0]
          ? `node_${outputInstructions[0].id}`
          : rung.connectivity.rightRailNodeId;

    const added = addParallelBranchToRung(rung, {
      splitFromNodeId,
      mergeToNodeId,
      branchElements: pb.elements,
      comment: pb.comment,
    });
    rung = added.rung;
  }

  return rung;
}

/**
 * Compiles a StructuredLadderBlueprint into a complete Phase 2 PLCProject.
 */
export function compileBlueprintToUniversalProject(
  blueprint: StructuredLadderBlueprint
): PLCProject {
  const genTag = `ai_${Date.now().toString(36)}`;
  const rungs = blueprint.rungs.map((r, idx) =>
    compileBlueprintRung(
      { ...r, rungNumber: idx + 1 },
      blueprint.manufacturer,
      `${genTag}_r${idx + 1}`
    )
  );

  return createProject({
    id: `proj_${genTag}`,
    name: blueprint.projectName || 'AI Generated PLC Project',
    description: blueprint.description || 'Structured ladder project generated via PLC GENIUS AI.',
    manufacturer: blueprint.manufacturer,
    plcModel: blueprint.plcModel || (blueprint.manufacturer === 'mitsubishi' ? 'FX5U-32MR/ES' : 'Universal'),
    firmwareVersion: blueprint.manufacturer === 'mitsubishi' ? 'Ver. 1.210+' : '1.0.0',
    programs: [
      createProgram({
        id: `prog_${genTag}`,
        name: blueprint.programName || 'MAIN_AI',
        description: blueprint.description || 'AI-generated main control program',
        executionOrder: 1,
        networks: [
          createNetwork({
            id: `net_${genTag}`,
            name: blueprint.networkName || 'Main_Control_Logic',
            description: blueprint.projectName,
            executionOrder: 1,
            rungs,
          }),
        ],
      }),
    ],
    projectSettings: {
      educationalSafetyBanner: MANDATORY_AI_SAFETY_DISCLAIMER,
    },
  });
}

/**
 * Runs complete structural (Phase 2) + manufacturer (Phase 5 FX5U) validation on a generated project.
 * Never bypasses validation.
 */
export function validateGeneratedProject(
  project: PLCProject,
  ioTable?: ExtractedIOItem[]
) {
  const structuralValidation = validateUniversalProject(project);
  const ioIssues = ioTable ? validateIOAssignments(ioTable, project.manufacturer) : [];

  const fx5uCpu = (project.plcModel || 'FX5U-32MR/ES') as FX5UCpuModel;
  const mitsubishiValidation =
    project.manufacturer === 'mitsubishi' ? validateFX5UProject(project, fx5uCpu) : undefined;
  const mitsubishiIR =
    project.manufacturer === 'mitsubishi' ? compileProjectToMitsubishiIR(project, undefined, fx5uCpu) : undefined;
  const mitsubishiILText = mitsubishiIR ? formatMitsubishiInstructionList(mitsubishiIR) : undefined;
  const compatibilityReport =
    project.manufacturer === 'mitsubishi' ? buildGXWorks3CompatibilityReport(project, fx5uCpu) : undefined;

  const mfgValidation =
    project.manufacturer !== 'mitsubishi' && project.manufacturer !== 'universal'
      ? manufacturerRegistry.validateForManufacturer(
          project,
          project.manufacturer,
          project.plcModel,
          project.firmwareVersion
        )
      : undefined;

  const blockingReasons: string[] = [];
  if (!structuralValidation.valid) {
    blockingReasons.push(
      `Universal structural validation found ${structuralValidation.errorCount} error(s).`
    );
  }
  const ioErrors = ioIssues.filter((i) => i.severity === 'error');
  if (ioErrors.length > 0) {
    blockingReasons.push(`Confirmed I/O table has ${ioErrors.length} blocking error(s).`);
  }
  if (mitsubishiValidation && !mitsubishiValidation.valid) {
    blockingReasons.push(
      `Mitsubishi FX5U validation found ${mitsubishiValidation.errorCount} error(s).`
    );
  }
  if (mitsubishiValidation && mitsubishiValidation.unsupportedInstructions.length > 0) {
    blockingReasons.push(
      `Detected ${mitsubishiValidation.unsupportedInstructions.length} unsupported FX5U instruction(s).`
    );
  }
  if (mfgValidation && !mfgValidation.valid) {
    blockingReasons.push(
      `${project.manufacturer.toUpperCase()} (${mfgValidation.cpuModel}) validation found ${mfgValidation.errorCount} error(s).`
    );
  }

  return {
    structuralValidation,
    ioIssues,
    mitsubishiValidation,
    mitsubishiIR,
    mitsubishiILText,
    compatibilityReport,
    mfgValidation,
    canImport: blockingReasons.length === 0,
    blockingReasons,
  };
}

/**
 * Full Phase 6 Structured Ladder Generation Agent:
 * Natural language + confirmed I/O + clarifications -> Blueprint -> Phase 2 PLCProject -> Validation -> Preview.
 */
export async function runLadderGenerationAgent(
  provider: AIProviderAdapter,
  params: {
    requirement: string;
    manufacturer: ManufacturerId;
    plcModel: string;
    ioTable: ExtractedIOItem[];
    clarifications: Array<{ questionId: string; question: string; answer: string; required?: boolean }>;
    analysis?: RequirementAnalysis;
  }
): Promise<GenerationPreviewResponse> {
  // Gate 1: Reject invalid/duplicate confirmed I/O BEFORE invoking LLM
  const preIoIssues = validateIOAssignments(params.ioTable, params.manufacturer);
  const preIoErrors = preIoIssues.filter((i) => i.severity === 'error');
  if (preIoErrors.length > 0) {
    throw new AIProviderError(
      provider.id,
      'IO_VALIDATION_FAILED',
      `Cannot generate ladder logic until I/O errors are fixed: ${preIoErrors.map((e) => e.message).join(' | ')}`,
      422,
      false
    );
  }

  const prompt = buildLadderGenerationPrompt({
    requirement: params.requirement,
    manufacturer: params.manufacturer,
    plcModel: params.plcModel,
    ioTable: params.ioTable,
    clarifications: params.clarifications,
    analysis: params.analysis,
  });

  const rawResult = await provider.generateStructuredJson({
    systemInstruction: prompt.systemInstruction,
    userPrompt: prompt.userPrompt,
  });

  const parsed = parseStructuredJsonSafely<StructuredLadderBlueprint>(rawResult.text);
  if (!parsed.ok) {
    throw new AIProviderError(
      provider.id,
      'INVALID_JSON_OUTPUT',
      `AI ladder generator returned invalid JSON: ${parsed.error}`,
      502,
      true
    );
  }

  const bp = parsed.data;
  if (!bp || !Array.isArray(bp.rungs) || bp.rungs.length === 0) {
    throw new AIProviderError(
      provider.id,
      'EMPTY_LADDER_BLUEPRINT',
      'AI ladder generator returned zero rungs. Please refine the requirement and try again.',
      422,
      true
    );
  }

  const normalizedBlueprint: StructuredLadderBlueprint = {
    projectName: bp.projectName || params.analysis?.projectName || 'AI Generated PLC Project',
    description: bp.description || params.requirement,
    programName: bp.programName || 'MAIN_AI',
    networkName: bp.networkName || 'Main_Control_Logic',
    manufacturer: params.manufacturer,
    plcModel: params.plcModel,
    assumptions: Array.isArray(bp.assumptions) ? bp.assumptions : [],
    safetyNotes: [
      ...(Array.isArray(bp.safetyNotes) ? bp.safetyNotes : []),
      MANDATORY_AI_SAFETY_DISCLAIMER,
      ...(params.manufacturer === 'mitsubishi' ? [MANDATORY_GX3_HONESTY_NOTICE] : []),
    ],
    unsupportedRequestedFeatures: Array.isArray(bp.unsupportedRequestedFeatures)
      ? bp.unsupportedRequestedFeatures
      : [],
    rungs: bp.rungs,
  };

  const unsupportedFeatures = detectUnsupportedBlueprintInstructions(normalizedBlueprint);
  const project = compileBlueprintToUniversalProject(normalizedBlueprint);
  const val = validateGeneratedProject(project, params.ioTable);

  const unansweredRequired = (params.clarifications ?? []).filter(
    (c) => c?.required && !safeStr(c.answer)
  ).length;
  const answeredCount = (params.clarifications ?? []).filter((c) => Boolean(safeStr(c?.answer))).length;

  const combinedBlocking = [...val.blockingReasons];
  if (unsupportedFeatures.length > 0 && !combinedBlocking.some((r) => r.includes('unsupported'))) {
    combinedBlocking.push(
      `Unsupported feature(s) flagged for ${params.manufacturer}: ${unsupportedFeatures.join('; ')}`
    );
  }

  return {
    generationId: `gen_${Date.now().toString(36)}`,
    generatedAt: new Date().toISOString(),
    providerUsed: rawResult.providerId,
    modelUsed: rawResult.model,
    requirementSummary: normalizedBlueprint.description,
    operatingSequence:
      params.analysis?.operatingSequence?.length
        ? params.analysis.operatingSequence
        : normalizedBlueprint.rungs.map((r) => `Rung ${r.rungNumber}: ${r.label}`),
    ioTable: params.ioTable,
    assumptions: normalizedBlueprint.assumptions,
    safetyNotes: Array.from(new Set(normalizedBlueprint.safetyNotes)),
    clarificationStatus: {
      totalQuestions: params.clarifications.length,
      answeredQuestions: answeredCount,
      unansweredRequired,
    },
    rungCount: project.programs[0]?.networks[0]?.rungs.length ?? 0,
    manufacturer: params.manufacturer,
    plcModel: params.plcModel,
    unsupportedFeatures,
    project,
    structuralValidation: val.structuralValidation,
    mitsubishiValidation: val.mitsubishiValidation,
    mitsubishiIR: val.mitsubishiIR,
    mitsubishiILText: val.mitsubishiILText,
    compatibilityReport: val.compatibilityReport,
    manufacturerValidationErrorCount: val.mfgValidation?.errorCount,
    manufacturerValidationWarningCount: val.mfgValidation?.warningCount,
    manufacturerValidationMessages: val.mfgValidation?.issues.map((iss) => ({
      code: iss.errorCode,
      severity: iss.severity,
      message: iss.message,
      suggestion: iss.suggestion,
    })),
    canImport: combinedBlocking.length === 0,
    blockingReasons: combinedBlocking,
    educationalDisclaimer: MANDATORY_AI_SAFETY_DISCLAIMER,
  };
}
