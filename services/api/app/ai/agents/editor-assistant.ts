import type {
  LadderRung,
  PLCProject,
  UniversalLadderElement,
} from '../../../../../packages/shared-types/src/index.ts';
import {
  addParallelBranchToRung,
  createCoil,
  createContact,
  createDeviceReference,
  createInstruction,
  createRung,
} from '../../../../../packages/ladder-core/src/index.ts';
import { parseFX5UDeviceAddress } from '../../../../../manufacturers/mitsubishi/index.ts';
import { AIProviderError, type AIProviderAdapter } from '../providers/types.ts';
import { buildExplainRungPrompt, buildSuggestEditPrompt } from '../prompts/index.ts';
import { MANDATORY_AI_SAFETY_DISCLAIMER } from '../safety/index.ts';
import {
  parseStructuredJsonSafely,
  type AIEditProposalResponse,
  type ProposedEditOperation,
  type RungExplanationResponse,
} from '../schemas/index.ts';
import { compileBlueprintRung, validateGeneratedProject } from './ladder-generator.ts';

function cloneProjectDeep(project: PLCProject): PLCProject {
  return JSON.parse(JSON.stringify(project)) as PLCProject;
}

function findRung(project: PLCProject, rungId: string): LadderRung | null {
  for (const p of project.programs) {
    for (const n of p.networks) {
      const found = n.rungs.find((r) => r.id === rungId);
      if (found) return found;
    }
  }
  return null;
}

function rebuildRungFromMainAndOutputs(
  existing: LadderRung,
  nextMain: UniversalLadderElement[],
  nextOutputs: LadderRung['outputInstructions']
): LadderRung {
  let rebuilt = createRung({
    id: existing.id,
    rungNumber: existing.rungNumber,
    label: existing.label,
    comment: existing.comment,
    enabled: existing.enabled,
    mainElements: nextMain,
    outputInstructions: nextOutputs,
  });

  // Re-attach existing parallel branches whose anchors still exist
  const validNodeIds = new Set(rebuilt.connectivity.nodes.map((n) => n.id));
  for (const br of existing.branches) {
    const branchEls = br.elementIds
      .map((id) => existing.elements.find((e) => e.id === id))
      .filter((e): e is UniversalLadderElement => Boolean(e));
    if (branchEls.length === 0) continue;
    const splitNode = validNodeIds.has(br.splitFromNodeId)
      ? br.splitFromNodeId
      : rebuilt.connectivity.leftRailNodeId;
    const mergeNode = validNodeIds.has(br.mergeToNodeId)
      ? br.mergeToNodeId
      : nextOutputs[0]
        ? `node_${nextOutputs[0].id}`
        : rebuilt.connectivity.rightRailNodeId;
    rebuilt = addParallelBranchToRung(rebuilt, {
      splitFromNodeId: splitNode,
      mergeToNodeId: mergeNode,
      branchElements: branchEls,
      comment: br.comment,
    }).rung;
  }

  return rebuilt;
}

function makeDeviceRef(project: PLCProject, address: unknown, symbol?: unknown, comment?: unknown) {
  const cleanAddr = (typeof address === 'string' ? address.trim() : '').toUpperCase() || 'M0';
  const cleanSymbol = typeof symbol === 'string' ? symbol.trim() : '';
  const cleanComment = typeof comment === 'string' ? comment.trim() : '';
  if (project.manufacturer === 'mitsubishi') {
    const parsed = parseFX5UDeviceAddress(cleanAddr);
    return createDeviceReference({
      manufacturer: 'mitsubishi',
      deviceFamily: parsed.spec?.universalFamily ?? 'INTERNAL_RELAY',
      address: parsed.valid ? parsed.normalized : cleanAddr,
      dataType: parsed.spec?.defaultDataType ?? 'BOOL',
      symbol: cleanSymbol || cleanAddr,
      description: cleanComment || cleanSymbol || cleanAddr,
    });
  }
  return createDeviceReference({
    manufacturer: project.manufacturer,
    deviceFamily: 'INTERNAL_RELAY',
    address: cleanAddr,
    dataType: 'BOOL',
    symbol: cleanSymbol || cleanAddr,
    description: cleanComment || cleanSymbol || cleanAddr,
  });
}

/**
 * Pure deterministic function that applies ProposedEditOperation[] onto a deep clone of PLCProject,
 * returning the candidate preview project without mutating the original document.
 */
export function applyProposedOperationsToClone(
  originalProject: PLCProject,
  operations: ProposedEditOperation[]
): PLCProject {
  const draft = cloneProjectDeep(originalProject);
  const firstNetwork = draft.programs[0]?.networks[0];
  if (!firstNetwork) return draft;

  const opStamp = Date.now().toString(36);

  operations.forEach((op, idx) => {
    if (op.type === 'INSERT_CONTACT') {
      const rIdx = firstNetwork.rungs.findIndex((r) => r.id === op.rungId);
      const targetIdx = rIdx >= 0 ? rIdx : 0;
      const rung = firstNetwork.rungs[targetIdx];
      if (!rung) return;
      const currentMain = rung.mainPath.elementIds
        .map((id) => rung.elements.find((e) => e.id === id))
        .filter((e): e is UniversalLadderElement => Boolean(e));

      const contact = createContact({
        id: `ai_ed_c_${opStamp}_${idx}`,
        contactType: op.contactType,
        device: makeDeviceRef(draft, op.address, op.symbol, op.comment),
        comment: op.comment,
      });

      const nextMain =
        op.position === 'start' ? [contact, ...currentMain] : [...currentMain, contact];
      firstNetwork.rungs[targetIdx] = rebuildRungFromMainAndOutputs(
        rung,
        nextMain,
        rung.outputInstructions
      );
      return;
    }

    if (op.type === 'INSERT_COIL') {
      const rIdx = firstNetwork.rungs.findIndex((r) => r.id === op.rungId);
      const targetIdx = rIdx >= 0 ? rIdx : 0;
      const rung = firstNetwork.rungs[targetIdx];
      if (!rung) return;
      const currentMain = rung.mainPath.elementIds
        .map((id) => rung.elements.find((e) => e.id === id))
        .filter((e): e is UniversalLadderElement => Boolean(e));

      const coil = createCoil({
        id: `ai_ed_o_${opStamp}_${idx}`,
        coilType: op.coilType,
        device: makeDeviceRef(draft, op.address, op.symbol, op.comment),
        comment: op.comment,
      });
      firstNetwork.rungs[targetIdx] = rebuildRungFromMainAndOutputs(rung, currentMain, [
        ...rung.outputInstructions,
        coil,
      ]);
      return;
    }

    if (op.type === 'INSERT_TIMER') {
      const rIdx = firstNetwork.rungs.findIndex((r) => r.id === op.rungId);
      const targetIdx = rIdx >= 0 ? rIdx : 0;
      const rung = firstNetwork.rungs[targetIdx];
      if (!rung) return;
      const currentMain = rung.mainPath.elementIds
        .map((id) => rung.elements.find((e) => e.id === id))
        .filter((e): e is UniversalLadderElement => Boolean(e));

      const timerDev = makeDeviceRef(draft, op.timerAddress, op.symbol, op.comment);
      const presetDev = makeDeviceRef(draft, op.presetAddress, 'PRESET', 'Timer preset');
      const timerInst = createInstruction({
        id: `ai_ed_t_${opStamp}_${idx}`,
        category: 'TIMER',
        opcode: 'TON',
        device: { ...timerDev, deviceFamily: 'TIMER', dataType: 'TIME' },
        operands: [{ name: 'PT', direction: 'IN', reference: { ...presetDev, dataType: 'INT' } }],
        comment: op.comment,
      });
      firstNetwork.rungs[targetIdx] = rebuildRungFromMainAndOutputs(rung, currentMain, [
        ...rung.outputInstructions,
        timerInst,
      ]);
      return;
    }

    if (op.type === 'ADD_PARALLEL_BRANCH') {
      const rIdx = firstNetwork.rungs.findIndex((r) => r.id === op.rungId);
      const targetIdx = rIdx >= 0 ? rIdx : 0;
      const rung = firstNetwork.rungs[targetIdx];
      if (!rung) return;

      const anchorId = op.anchorElementId ?? rung.mainPath.elementIds[0];
      const anchorIndex = rung.mainPath.elementIds.findIndex((id) => id === anchorId);
      const splitFromNodeId =
        anchorIndex <= 0
          ? rung.connectivity.leftRailNodeId
          : `node_${rung.mainPath.elementIds[anchorIndex - 1]}`;
      const mergeToNodeId =
        anchorIndex >= 0 && anchorIndex + 1 < rung.mainPath.elementIds.length
          ? `node_${rung.mainPath.elementIds[anchorIndex + 1]}`
          : rung.outputInstructions[0]
            ? `node_${rung.outputInstructions[0].id}`
            : rung.connectivity.rightRailNodeId;

      const branchContact = createContact({
        id: `ai_ed_br_${opStamp}_${idx}`,
        contactType: op.contactType,
        device: makeDeviceRef(draft, op.address, op.symbol, op.comment),
        comment: op.comment,
      });

      firstNetwork.rungs[targetIdx] = addParallelBranchToRung(rung, {
        splitFromNodeId,
        mergeToNodeId,
        branchElements: [branchContact],
        comment: op.comment ?? 'AI-proposed parallel branch',
      }).rung;
      return;
    }

    if (op.type === 'UPDATE_ADDRESS') {
      for (const p of draft.programs) {
        for (const n of p.networks) {
          for (const rung of n.rungs) {
            const updateEl = (el: UniversalLadderElement) => {
              if (el.id !== op.elementId) return;
              const nextRef = makeDeviceRef(
                draft,
                op.newAddress,
                op.newSymbol ?? el.symbol ?? el.device.symbol,
                op.comment ?? el.comment
              );
              el.device = { ...el.device, ...nextRef };
              if (op.newSymbol) el.symbol = op.newSymbol;
              if (op.comment) el.comment = op.comment;
            };
            rung.elements.forEach(updateEl);
            rung.outputInstructions.forEach(updateEl);
          }
        }
      }
      return;
    }

    if (op.type === 'APPEND_RUNG' && op.rung) {
      const nextNum = firstNetwork.rungs.length + 1;
      const compiled = compileBlueprintRung(
        { ...op.rung, rungNumber: nextNum },
        draft.manufacturer,
        `ai_ed_r_${opStamp}_${idx}`
      );
      firstNetwork.rungs.push(compiled);
    }
  });

  draft.updatedAt = new Date().toISOString();
  return draft;
}

export async function runExplainRungAgent(
  provider: AIProviderAdapter,
  params: { project: PLCProject; rungId: string }
): Promise<RungExplanationResponse> {
  const rung = findRung(params.project, params.rungId);
  if (!rung) {
    throw new AIProviderError(
      provider.id,
      'RUNG_NOT_FOUND',
      `Rung "${params.rungId}" was not found in the active project.`,
      404,
      false
    );
  }

  const prompt = buildExplainRungPrompt({
    project: params.project,
    rungJson: JSON.stringify(rung, null, 2),
  });

  const rawResult = await provider.generateStructuredJson({
    systemInstruction: prompt.systemInstruction,
    userPrompt: prompt.userPrompt,
  });

  const parsed = parseStructuredJsonSafely<Record<string, unknown>>(rawResult.text);
  if (!parsed.ok) {
    throw new AIProviderError(
      provider.id,
      'INVALID_JSON_OUTPUT',
      `Rung explanation returned invalid JSON: ${parsed.error}`,
      502,
      true
    );
  }

  const d = parsed.data;
  const safetyReminders = Array.isArray(d.safetyReminders)
    ? d.safetyReminders.filter((s): s is string => typeof s === 'string')
    : [];
  safetyReminders.push(MANDATORY_AI_SAFETY_DISCLAIMER);

  return {
    rungId: rung.id,
    rungNumber: rung.rungNumber,
    summary: typeof d.summary === 'string' ? d.summary : `Explanation of Rung ${rung.rungNumber}.`,
    stepByStepLogic: Array.isArray(d.stepByStepLogic)
      ? d.stepByStepLogic.filter((s): s is string => typeof s === 'string')
      : [],
    devicesReferenced: Array.isArray(d.devicesReferenced)
      ? (d.devicesReferenced as RungExplanationResponse['devicesReferenced'])
      : [],
    potentialIssues: Array.isArray(d.potentialIssues)
      ? d.potentialIssues.filter((s): s is string => typeof s === 'string')
      : [],
    safetyReminders: Array.from(new Set(safetyReminders)),
    providerUsed: rawResult.providerId,
    modelUsed: rawResult.model,
  };
}

export async function runSuggestEditAgent(
  provider: AIProviderAdapter,
  params: {
    project: PLCProject;
    command: string;
    selectedRungId?: string | null;
    selectedElementId?: string | null;
  }
): Promise<AIEditProposalResponse> {
  const prompt = buildSuggestEditPrompt(params);
  const rawResult = await provider.generateStructuredJson({
    systemInstruction: prompt.systemInstruction,
    userPrompt: prompt.userPrompt,
  });

  const parsed = parseStructuredJsonSafely<Record<string, unknown>>(rawResult.text);
  if (!parsed.ok) {
    throw new AIProviderError(
      provider.id,
      'INVALID_JSON_OUTPUT',
      `AI edit assistant returned invalid JSON: ${parsed.error}`,
      502,
      true
    );
  }

  const d = parsed.data;
  const operations = Array.isArray(d.operations)
    ? (d.operations as ProposedEditOperation[])
    : [];

  // Build validated preview without ever mutating params.project
  const previewProject = applyProposedOperationsToClone(params.project, operations);
  const val = validateGeneratedProject(previewProject);

  return {
    proposalId: `prop_${Date.now().toString(36)}`,
    command: params.command,
    summary: typeof d.summary === 'string' ? d.summary : 'Proposed structured ladder modification.',
    changeDescriptions: Array.isArray(d.changeDescriptions)
      ? d.changeDescriptions.filter((s): s is string => typeof s === 'string')
      : [],
    assumptions: Array.isArray(d.assumptions)
      ? d.assumptions.filter((s): s is string => typeof s === 'string')
      : [],
    safetyWarnings: Array.from(
      new Set([
        ...(Array.isArray(d.safetyWarnings)
          ? d.safetyWarnings.filter((s): s is string => typeof s === 'string')
          : []),
        MANDATORY_AI_SAFETY_DISCLAIMER,
      ])
    ),
    operations,
    previewProject,
    structuralValidation: val.structuralValidation,
    mitsubishiValidation: val.mitsubishiValidation,
    canApply: val.canImport,
    blockingReasons: val.blockingReasons,
    providerUsed: rawResult.providerId,
    modelUsed: rawResult.model,
  };
}
