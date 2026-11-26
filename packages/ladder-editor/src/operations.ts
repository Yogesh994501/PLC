import type {
  ConnectivityNode,
  ElectricalConnection,
  LadderBranch,
  LadderRung,
  PLCProject,
  UniversalCoilElement,
  UniversalInstructionElement,
  UniversalLadderElement,
} from '../../shared-types/src/index.ts';
import {
  createCoil,
  createContact,
  createDeviceReference,
  createNetwork,
  createProgram,
  createRung,
  generateStableId,
  validateRungConnectivity,
} from '../../ladder-core/src/index.ts';
import {
  CONTACT_CATALOGUE,
  createElementFromCatalogue,
  isOutputSideElement,
} from './catalogue.ts';
import type {
  BranchPreviewSpec,
  CatalogueItemSpec,
  ElementLocationResult,
  ElementPropertyPatch,
  OperationResult,
  ProjectDeviceSummary,
  RungLookupResult,
  RungPropertyPatch,
  SeriesInsertPosition,
} from './types.ts';

export function cloneUniversalProject(project: PLCProject): PLCProject {
  return JSON.parse(JSON.stringify(project)) as PLCProject;
}

function touchProject(project: PLCProject): PLCProject {
  project.updatedAt = new Date().toISOString();
  return project;
}

export function findRungInProject(
  project: PLCProject,
  rungId: string
): RungLookupResult | null {
  for (let pIdx = 0; pIdx < project.programs.length; pIdx += 1) {
    const program = project.programs[pIdx];
    for (let nIdx = 0; nIdx < program.networks.length; nIdx += 1) {
      const network = program.networks[nIdx];
      for (let rIdx = 0; rIdx < network.rungs.length; rIdx += 1) {
        const rung = network.rungs[rIdx];
        if (rung.id === rungId) {
          return {
            programIndex: pIdx,
            networkIndex: nIdx,
            rungIndex: rIdx,
            programId: program.id,
            networkId: network.id,
            rung,
          };
        }
      }
    }
  }
  return null;
}

export function findElementInProject(
  project: PLCProject,
  elementId: string
): ElementLocationResult | null {
  for (let pIdx = 0; pIdx < project.programs.length; pIdx += 1) {
    const program = project.programs[pIdx];
    for (let nIdx = 0; nIdx < program.networks.length; nIdx += 1) {
      const network = program.networks[nIdx];
      for (let rIdx = 0; rIdx < network.rungs.length; rIdx += 1) {
        const rung = network.rungs[rIdx];
        const element = rung.elements.find((e) => e.id === elementId);
        if (!element) continue;

        const mainIdx = rung.mainPath.elementIds.indexOf(elementId);
        if (mainIdx >= 0) {
          return {
            programIndex: pIdx,
            networkIndex: nIdx,
            rungIndex: rIdx,
            programId: program.id,
            networkId: network.id,
            rung,
            element,
            container: 'mainPath',
            indexInContainer: mainIdx,
          };
        }

        for (const br of rung.branches) {
          const brIdx = br.elementIds.indexOf(elementId);
          if (brIdx >= 0) {
            return {
              programIndex: pIdx,
              networkIndex: nIdx,
              rungIndex: rIdx,
              programId: program.id,
              networkId: network.id,
              rung,
              element,
              container: 'branch',
              branch: br,
              indexInContainer: brIdx,
            };
          }
        }

        const outIdx = rung.outputInstructions.findIndex((o) => o.id === elementId);
        if (outIdx >= 0) {
          return {
            programIndex: pIdx,
            networkIndex: nIdx,
            rungIndex: rIdx,
            programId: program.id,
            networkId: network.id,
            rung,
            element,
            container: 'output',
            indexInContainer: outIdx,
          };
        }
      }
    }
  }
  return null;
}

/**
 * Rebuilds explicit electrical connectivity nodes & edges deterministically from
 * rung.mainPath, rung.branches, and rung.outputInstructions.
 * Guarantees series (AND) and parallel (OR) topology are strictly preserved without
 * ever deriving electrical connectivity from screen coordinates.
 */
export function rebuildRungConnectivity(rung: LadderRung): LadderRung {
  const leftRailNodeId = rung.connectivity.leftRailNodeId || `${rung.id}_rail_left`;
  const rightRailNodeId = rung.connectivity.rightRailNodeId || `${rung.id}_rail_right`;

  const elementById = new Map<string, UniversalLadderElement>();
  for (const el of rung.elements) {
    elementById.set(el.id, el);
  }
  for (const out of rung.outputInstructions) {
    elementById.set(out.id, out);
  }

  // Keep only non-empty valid branches and sync nestedBranchIds
  const validBranches = rung.branches
    .map((br) => ({
      ...br,
      elementIds: br.elementIds.filter((id) => elementById.has(id)),
      nestedBranchIds: [] as string[],
    }))
    .filter((br) => br.elementIds.length > 0);

  const branchById = new Map(validBranches.map((b) => [b.id, b]));
  for (const br of validBranches) {
    if (br.parentBranchId && branchById.has(br.parentBranchId)) {
      branchById.get(br.parentBranchId)!.nestedBranchIds.push(br.id);
    } else if (br.parentBranchId) {
      br.parentBranchId = undefined;
    }
  }

  const mainIds = rung.mainPath.elementIds.filter((id) => elementById.has(id));
  const outputs = rung.outputInstructions.filter((o) => elementById.has(o.id));

  // Build ordered unique element list referenced by this rung
  const orderedElements: UniversalLadderElement[] = [];
  const seen = new Set<string>();
  const pushEl = (id: string) => {
    if (seen.has(id)) return;
    const found = elementById.get(id);
    if (!found) return;
    seen.add(id);
    orderedElements.push({ ...found, sequencePosition: orderedElements.length });
  };
  for (const id of mainIds) pushEl(id);
  for (const br of validBranches) {
    for (const id of br.elementIds) pushEl(id);
  }
  for (const out of outputs) pushEl(out.id);

  // Sync outputInstructions objects with orderedElements
  const refreshedMap = new Map(orderedElements.map((e) => [e.id, e]));
  const refreshedOutputs = outputs.map(
    (o) => refreshedMap.get(o.id) as UniversalCoilElement | UniversalInstructionElement
  );

  const nodes: ConnectivityNode[] = [
    { id: leftRailNodeId, nodeKind: 'LEFT_POWER_RAIL' },
    { id: rightRailNodeId, nodeKind: 'RIGHT_POWER_RAIL' },
  ];
  const connections: ElectricalConnection[] = [];
  let connIdx = 0;
  const nextConnId = (tag: string) => {
    connIdx += 1;
    return `${rung.id}_c_${tag}_${connIdx}`;
  };

  // Main series path
  let prevNodeId = leftRailNodeId;
  for (const elId of mainIds) {
    const nodeId = `node_${elId}`;
    nodes.push({ id: nodeId, nodeKind: 'ELEMENT', elementId: elId });
    connections.push({
      id: nextConnId('main'),
      fromNodeId: prevNodeId,
      toNodeId: nodeId,
    });
    prevNodeId = nodeId;
  }

  // Output bus -> each output -> right rail
  for (const out of refreshedOutputs) {
    const outNodeId = `node_${out.id}`;
    nodes.push({ id: outNodeId, nodeKind: 'ELEMENT', elementId: out.id });
    connections.push({
      id: nextConnId('out_in'),
      fromNodeId: prevNodeId,
      toNodeId: outNodeId,
    });
    connections.push({
      id: nextConnId('out_rail'),
      fromNodeId: outNodeId,
      toNodeId: rightRailNodeId,
    });
  }

  // Register branch nodes first so nested branches can anchor to parent branch nodes
  for (const br of validBranches) {
    nodes.push({ id: `${br.id}_split`, nodeKind: 'BRANCH_SPLIT', branchId: br.id });
    for (const elId of br.elementIds) {
      nodes.push({
        id: `node_${elId}`,
        nodeKind: 'ELEMENT',
        elementId: elId,
        branchId: br.id,
      });
    }
    nodes.push({ id: `${br.id}_merge`, nodeKind: 'BRANCH_MERGE', branchId: br.id });
  }

  const nodeIdSet = new Set(nodes.map((n) => n.id));
  const fallbackMergeNode =
    refreshedOutputs.length > 0 ? `node_${refreshedOutputs[0].id}` : rightRailNodeId;

  // Wire each branch
  for (const br of validBranches) {
    if (!nodeIdSet.has(br.splitFromNodeId)) {
      br.splitFromNodeId = leftRailNodeId;
    }
    if (!nodeIdSet.has(br.mergeToNodeId)) {
      br.mergeToNodeId = fallbackMergeNode;
    }

    const splitJunctionId = `${br.id}_split`;
    const mergeJunctionId = `${br.id}_merge`;

    connections.push({
      id: nextConnId('br_in'),
      fromNodeId: br.splitFromNodeId,
      toNodeId: splitJunctionId,
      branchId: br.id,
    });

    let brPrev = splitJunctionId;
    for (const elId of br.elementIds) {
      const elNodeId = `node_${elId}`;
      connections.push({
        id: nextConnId('br_el'),
        fromNodeId: brPrev,
        toNodeId: elNodeId,
        branchId: br.id,
      });
      brPrev = elNodeId;
    }

    connections.push({
      id: nextConnId('br_out'),
      fromNodeId: brPrev,
      toNodeId: mergeJunctionId,
      branchId: br.id,
    });

    connections.push({
      id: nextConnId('br_merge'),
      fromNodeId: mergeJunctionId,
      toNodeId: br.mergeToNodeId,
      branchId: br.id,
    });
  }

  return {
    ...rung,
    mainPath: {
      id: rung.mainPath.id || `${rung.id}_main`,
      elementIds: mainIds,
    },
    branches: validBranches,
    outputInstructions: refreshedOutputs,
    elements: orderedElements,
    connectivity: {
      leftRailNodeId,
      rightRailNodeId,
      nodes,
      connections,
    },
  };
}

function renumberNetworkRungs(rungs: LadderRung[]): LadderRung[] {
  return rungs.map((r, idx) => ({
    ...r,
    rungNumber: idx + 1,
  }));
}

function getNetworkFromClone(
  project: PLCProject,
  programId: string,
  networkId: string
) {
  const prog = project.programs.find((p) => p.id === programId) ?? project.programs[0];
  if (!prog) return null;
  const net = prog.networks.find((n) => n.id === networkId) ?? prog.networks[0];
  if (!net) return null;
  return { program: prog, network: net };
}

function describeNodeAnchor(rung: LadderRung, nodeId: string): string {
  if (nodeId === rung.connectivity.leftRailNodeId) return 'Left Power Rail';
  if (nodeId === rung.connectivity.rightRailNodeId) return 'Right Power Rail';
  const node = rung.connectivity.nodes.find((n) => n.id === nodeId);
  if (node?.elementId) {
    const el = rung.elements.find((e) => e.id === node.elementId);
    if (el) return `${el.device.address}${el.symbol ? ` (${el.symbol})` : ''}`;
  }
  if (node?.nodeKind === 'BRANCH_SPLIT') return `Branch Start (${node.branchId})`;
  if (node?.nodeKind === 'BRANCH_MERGE') return `Branch Merge (${node.branchId})`;
  return nodeId;
}

/**
 * Creates a new valid rung (with one starter NO contact and one normal coil) inside a network.
 */
export function createNewRungInNetwork(
  project: PLCProject,
  programId: string,
  networkId: string,
  options?: {
    afterRungId?: string | null;
    label?: string;
    comment?: string;
    empty?: boolean;
  }
): OperationResult {
  const next = cloneUniversalProject(project);
  const target = getNetworkFromClone(next, programId, networkId);
  if (!target) {
    return { ok: false, project, error: 'Target network not found.', warnings: [] };
  }

  const nextNum = target.network.rungs.length + 1;
  const starterContact = createContact({
    contactType: 'NO',
    device: createDeviceReference({
      manufacturer: next.manufacturer,
      deviceFamily: 'INPUT',
      address: `SYM_IN_${nextNum}`,
      symbol: `COND_${nextNum}`,
    }),
  });
  const starterCoil = createCoil({
    coilType: 'NORMAL',
    device: createDeviceReference({
      manufacturer: next.manufacturer,
      deviceFamily: 'OUTPUT',
      address: `SYM_OUT_${nextNum}`,
      symbol: `OUT_${nextNum}`,
    }),
  });

  const newRung = createRung({
    rungNumber: nextNum,
    label: options?.label?.trim() || `Control Rung ${nextNum}`,
    comment: options?.comment ?? '',
    mainElements: options?.empty ? [] : [starterContact],
    outputInstructions: options?.empty ? [] : [starterCoil],
  });

  if (options?.afterRungId) {
    const idx = target.network.rungs.findIndex((r) => r.id === options.afterRungId);
    if (idx >= 0) {
      target.network.rungs.splice(idx + 1, 0, newRung);
    } else {
      target.network.rungs.push(newRung);
    }
  } else {
    target.network.rungs.push(newRung);
  }

  target.network.rungs = renumberNetworkRungs(target.network.rungs);
  touchProject(next);

  return {
    ok: true,
    project: next,
    changedRungId: newRung.id,
    changedElementId: options?.empty ? undefined : starterContact.id,
    warnings: [],
  };
}

export function deleteRungFromNetwork(
  project: PLCProject,
  rungId: string
): OperationResult {
  const lookup = findRungInProject(project, rungId);
  if (!lookup) {
    return { ok: false, project, error: 'Rung not found.', warnings: [] };
  }

  const next = cloneUniversalProject(project);
  const net = next.programs[lookup.programIndex].networks[lookup.networkIndex];
  if (net.rungs.length <= 1) {
    return {
      ok: false,
      project,
      error: 'A network must keep at least one rung. Edit or clear this rung instead.',
      warnings: [],
    };
  }

  net.rungs.splice(lookup.rungIndex, 1);
  net.rungs = renumberNetworkRungs(net.rungs);
  touchProject(next);

  const fallbackRung = net.rungs[Math.min(lookup.rungIndex, net.rungs.length - 1)];
  return {
    ok: true,
    project: next,
    changedRungId: fallbackRung?.id,
    warnings: [],
  };
}

export function duplicateRungInNetwork(
  project: PLCProject,
  rungId: string
): OperationResult {
  const lookup = findRungInProject(project, rungId);
  if (!lookup) {
    return { ok: false, project, error: 'Rung not found.', warnings: [] };
  }

  const next = cloneUniversalProject(project);
  const net = next.programs[lookup.programIndex].networks[lookup.networkIndex];
  const src = net.rungs[lookup.rungIndex];

  const newRungId = generateStableId('rung');
  const idMap = new Map<string, string>();
  const branchIdMap = new Map<string, string>();

  const clonedElements = src.elements.map((el) => {
    const newId = generateStableId(el.kind === 'contact' ? 'ct' : el.kind === 'coil' ? 'cl' : 'inst');
    idMap.set(el.id, newId);
    return {
      ...JSON.parse(JSON.stringify(el)),
      id: newId,
    } as UniversalLadderElement;
  });

  for (const br of src.branches) {
    branchIdMap.set(br.id, generateStableId('br'));
  }

  const remapNodeId = (nodeId: string): string => {
    if (nodeId === src.connectivity.leftRailNodeId) return `${newRungId}_rail_left`;
    if (nodeId === src.connectivity.rightRailNodeId) return `${newRungId}_rail_right`;
    if (nodeId.startsWith('node_')) {
      const oldEl = nodeId.slice(5);
      const mapped = idMap.get(oldEl);
      if (mapped) return `node_${mapped}`;
    }
    for (const [oldBr, newBr] of branchIdMap.entries()) {
      if (nodeId === `${oldBr}_split`) return `${newBr}_split`;
      if (nodeId === `${oldBr}_merge`) return `${newBr}_merge`;
    }
    return `${newRungId}_rail_left`;
  };

  const clonedBranches: LadderBranch[] = src.branches.map((br) => ({
    id: branchIdMap.get(br.id)!,
    parentBranchId: br.parentBranchId ? branchIdMap.get(br.parentBranchId) : undefined,
    splitFromNodeId: remapNodeId(br.splitFromNodeId),
    mergeToNodeId: remapNodeId(br.mergeToNodeId),
    elementIds: br.elementIds.map((id) => idMap.get(id)!).filter(Boolean),
    nestedBranchIds: br.nestedBranchIds.map((id) => branchIdMap.get(id)!).filter(Boolean),
    comment: br.comment,
  }));

  const clonedRungDraft: LadderRung = {
    id: newRungId,
    rungNumber: src.rungNumber + 1,
    label: `${src.label} (Copy)`,
    comment: src.comment,
    enabled: src.enabled,
    mainPath: {
      id: `${newRungId}_main`,
      elementIds: src.mainPath.elementIds.map((id) => idMap.get(id)!).filter(Boolean),
    },
    branches: clonedBranches,
    outputInstructions: src.outputInstructions
      .map((o) => clonedElements.find((e) => e.id === idMap.get(o.id)))
      .filter((e): e is UniversalCoilElement | UniversalInstructionElement => Boolean(e)),
    elements: clonedElements,
    connectivity: {
      leftRailNodeId: `${newRungId}_rail_left`,
      rightRailNodeId: `${newRungId}_rail_right`,
      nodes: [],
      connections: [],
    },
  };

  const rebuilt = rebuildRungConnectivity(clonedRungDraft);
  net.rungs.splice(lookup.rungIndex + 1, 0, rebuilt);
  net.rungs = renumberNetworkRungs(net.rungs);
  touchProject(next);

  return {
    ok: true,
    project: next,
    changedRungId: rebuilt.id,
    warnings: [],
  };
}

export function updateRungProperties(
  project: PLCProject,
  rungId: string,
  patch: RungPropertyPatch
): OperationResult {
  const lookup = findRungInProject(project, rungId);
  if (!lookup) {
    return { ok: false, project, error: 'Rung not found.', warnings: [] };
  }

  const next = cloneUniversalProject(project);
  const rung = next.programs[lookup.programIndex].networks[lookup.networkIndex].rungs[lookup.rungIndex];

  if (patch.label !== undefined) {
    if (!patch.label.trim()) {
      return { ok: false, project, error: 'Rung label cannot be empty.', warnings: [] };
    }
    rung.label = patch.label.trim();
  }
  if (patch.comment !== undefined) {
    rung.comment = patch.comment;
  }
  if (patch.enabled !== undefined) {
    rung.enabled = patch.enabled;
  }

  touchProject(next);
  return { ok: true, project: next, changedRungId: rung.id, warnings: [] };
}

export function addNetworkToProgram(
  project: PLCProject,
  programId: string,
  name: string,
  description = ''
): OperationResult {
  const next = cloneUniversalProject(project);
  const prog = next.programs.find((p) => p.id === programId) ?? next.programs[0];
  if (!prog) {
    return { ok: false, project, error: 'Program not found.', warnings: [] };
  }
  const cleanName = name.trim() || `Network_${prog.networks.length + 1}`;
  const starterRung = createRung({
    rungNumber: 1,
    label: 'Initial Rung',
    mainElements: [
      createContact({
        contactType: 'NO',
        device: createDeviceReference({
          manufacturer: next.manufacturer,
          deviceFamily: 'INPUT',
          address: `SYM_NET${prog.networks.length + 1}_IN1`,
          symbol: 'START_COND',
        }),
      }),
    ],
    outputInstructions: [
      createCoil({
        coilType: 'NORMAL',
        device: createDeviceReference({
          manufacturer: next.manufacturer,
          deviceFamily: 'OUTPUT',
          address: `SYM_NET${prog.networks.length + 1}_OUT1`,
          symbol: 'OUT_CMD',
        }),
      }),
    ],
  });
  const maxOrder = prog.networks.reduce((m, n) => Math.max(m, n.executionOrder), -1);
  const net = createNetwork({
    name: cleanName,
    description,
    executionOrder: maxOrder + 1,
    rungs: [starterRung],
  });
  prog.networks.push(net);
  touchProject(next);
  return {
    ok: true,
    project: next,
    changedRungId: starterRung.id,
    warnings: [],
  };
}

export function addProgramToProject(
  project: PLCProject,
  name: string,
  description = ''
): OperationResult {
  const next = cloneUniversalProject(project);
  const cleanName = name.trim() || `PROGRAM_${next.programs.length + 1}`;
  const starterRung = createRung({
    rungNumber: 1,
    label: 'Initial Rung',
    mainElements: [
      createContact({
        contactType: 'NO',
        device: createDeviceReference({
          manufacturer: next.manufacturer,
          deviceFamily: 'INPUT',
          address: `SYM_P${next.programs.length + 1}_IN1`,
          symbol: 'ENABLE',
        }),
      }),
    ],
    outputInstructions: [
      createCoil({
        coilType: 'NORMAL',
        device: createDeviceReference({
          manufacturer: next.manufacturer,
          deviceFamily: 'OUTPUT',
          address: `SYM_P${next.programs.length + 1}_OUT1`,
          symbol: 'OUTPUT',
        }),
      }),
    ],
  });
  const net = createNetwork({
    name: 'Main_Network',
    executionOrder: 0,
    rungs: [starterRung],
  });
  const maxOrder = next.programs.reduce((m, p) => Math.max(m, p.executionOrder), -1);
  const prog = createProgram({
    name: cleanName,
    description,
    executionOrder: maxOrder + 1,
    networks: [net],
  });
  next.programs.push(prog);
  touchProject(next);
  return {
    ok: true,
    project: next,
    changedRungId: starterRung.id,
    warnings: [],
  };
}

/**
 * Inserts a structured element into a rung in series (before, after, or at end)
 * or onto the output bus if the element is a coil or output instruction.
 * Preserves electrical connectivity and rejects unsafe edits.
 */
export function insertElementIntoRung(
  project: PLCProject,
  rungId: string,
  element: UniversalLadderElement,
  options?: {
    referenceElementId?: string | null;
    position?: SeriesInsertPosition;
    targetBranchId?: string | null;
  }
): OperationResult {
  const lookup = findRungInProject(project, rungId);
  if (!lookup) {
    return { ok: false, project, error: 'Target rung not found.', warnings: [] };
  }

  const next = cloneUniversalProject(project);
  const rung =
    next.programs[lookup.programIndex].networks[lookup.networkIndex].rungs[lookup.rungIndex];

  if (rung.elements.some((e) => e.id === element.id)) {
    return {
      ok: false,
      project,
      error: `Duplicate element ID "${element.id}" cannot be inserted.`,
      warnings: [],
    };
  }

  const position = options?.position ?? 'after';
  const refId = options?.referenceElementId ?? null;
  const warnings: string[] = [];

  if (isOutputSideElement(element)) {
    // Coils & output instructions always belong on the output bus connected to the right power rail
    const outEl = element as UniversalCoilElement | UniversalInstructionElement;
    rung.elements.push(outEl);
    const refOutIdx = refId
      ? rung.outputInstructions.findIndex((o) => o.id === refId)
      : -1;
    if (refOutIdx >= 0) {
      const insertAt = position === 'before' ? refOutIdx : refOutIdx + 1;
      rung.outputInstructions.splice(insertAt, 0, outEl);
    } else {
      rung.outputInstructions.push(outEl);
    }
  } else {
    // Condition element (contact or compare instruction)
    rung.elements.push(element);

    // Determine if inserting inside a branch or on the main series path
    let targetBranch: LadderBranch | undefined;
    if (options?.targetBranchId) {
      targetBranch = rung.branches.find((b) => b.id === options.targetBranchId);
    } else if (refId) {
      targetBranch = rung.branches.find((b) => b.elementIds.includes(refId));
    }

    if (targetBranch) {
      const idx = refId ? targetBranch.elementIds.indexOf(refId) : -1;
      if (idx >= 0 && position !== 'end') {
        targetBranch.elementIds.splice(position === 'before' ? idx : idx + 1, 0, element.id);
      } else {
        targetBranch.elementIds.push(element.id);
      }
    } else {
      const idx = refId ? rung.mainPath.elementIds.indexOf(refId) : -1;
      if (idx >= 0 && position !== 'end') {
        rung.mainPath.elementIds.splice(position === 'before' ? idx : idx + 1, 0, element.id);
      } else {
        rung.mainPath.elementIds.push(element.id);
      }
    }
  }

  const rebuilt = rebuildRungConnectivity(rung);
  const connErrors = validateRungConnectivity(rebuilt).filter((i) => i.severity === 'error');
  if (connErrors.length > 0) {
    return {
      ok: false,
      project,
      error: `Insert blocked to preserve electrical connectivity: ${connErrors[0].message}`,
      warnings,
    };
  }

  next.programs[lookup.programIndex].networks[lookup.networkIndex].rungs[lookup.rungIndex] =
    rebuilt;
  touchProject(next);

  return {
    ok: true,
    project: next,
    changedRungId: rebuilt.id,
    changedElementId: element.id,
    warnings,
  };
}

/**
 * Deletes one or more selected elements from a rung while preserving valid connectivity
 * and keeping OR/AND relationships intact.
 */
export function deleteElementsFromRung(
  project: PLCProject,
  rungId: string,
  elementIds: string[]
): OperationResult {
  const uniqueIds = Array.from(new Set(elementIds)).filter(Boolean);
  if (uniqueIds.length === 0) {
    return { ok: false, project, error: 'No elements selected to delete.', warnings: [] };
  }

  const lookup = findRungInProject(project, rungId);
  if (!lookup) {
    return { ok: false, project, error: 'Rung not found.', warnings: [] };
  }

  const next = cloneUniversalProject(project);
  const rung =
    next.programs[lookup.programIndex].networks[lookup.networkIndex].rungs[lookup.rungIndex];
  const warnings: string[] = [];

  // Prevent removing every output instruction on a rung (leaves rung electrically disconnected)
  const remainingOutputs = rung.outputInstructions.filter((o) => !uniqueIds.includes(o.id));
  if (rung.outputInstructions.length > 0 && remainingOutputs.length === 0) {
    return {
      ok: false,
      project,
      error:
        'Cannot delete the last output coil/instruction on a rung (every rung requires an output connected to the right power rail). Add another output first or delete the rung.',
      warnings,
    };
  }

  const deletedSet = new Set(uniqueIds);

  // Safely remap branch split/merge anchors referencing deleted mainPath elements
  for (const elId of uniqueIds) {
    const mainIdx = rung.mainPath.elementIds.indexOf(elId);
    if (mainIdx >= 0) {
      const targetNodeId = `node_${elId}`;
      const upstreamId = rung.mainPath.elementIds
        .slice(0, mainIdx)
        .reverse()
        .find((id) => !deletedSet.has(id));
      const downstreamId = rung.mainPath.elementIds
        .slice(mainIdx + 1)
        .find((id) => !deletedSet.has(id));

      const upstreamNode = upstreamId
        ? `node_${upstreamId}`
        : rung.connectivity.leftRailNodeId;
      const downstreamNode = downstreamId
        ? `node_${downstreamId}`
        : remainingOutputs[0]
          ? `node_${remainingOutputs[0].id}`
          : rung.connectivity.rightRailNodeId;

      for (const br of rung.branches) {
        if (br.splitFromNodeId === targetNodeId) {
          br.splitFromNodeId = upstreamNode;
        }
        if (br.mergeToNodeId === targetNodeId) {
          br.mergeToNodeId = downstreamNode;
        }
      }
    }
  }

  // Remove from mainPath, branches, outputs, elements
  rung.mainPath.elementIds = rung.mainPath.elementIds.filter((id) => !deletedSet.has(id));
  rung.outputInstructions = remainingOutputs;

  const removedBranchIds = new Set<string>();
  for (const br of rung.branches) {
    br.elementIds = br.elementIds.filter((id) => !deletedSet.has(id));
    if (br.elementIds.length === 0) {
      removedBranchIds.add(br.id);
    }
  }

  // Also cascade removal of nested branches whose parent became empty
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const br of rung.branches) {
      if (!removedBranchIds.has(br.id) && br.parentBranchId && removedBranchIds.has(br.parentBranchId)) {
        removedBranchIds.add(br.id);
        expanded = true;
      }
    }
  }

  if (removedBranchIds.size > 0) {
    warnings.push(
      `Removed ${removedBranchIds.size} empty parallel branch(es) after deleting their last element.`
    );
    const cascadeDeletedEls = new Set<string>();
    for (const br of rung.branches) {
      if (removedBranchIds.has(br.id)) {
        for (const id of br.elementIds) cascadeDeletedEls.add(id);
      }
    }
    rung.branches = rung.branches.filter((b) => !removedBranchIds.has(b.id));
    rung.elements = rung.elements.filter(
      (e) => !deletedSet.has(e.id) && !cascadeDeletedEls.has(e.id)
    );
  } else {
    rung.elements = rung.elements.filter((e) => !deletedSet.has(e.id));
  }

  // Filter out any branch whose split & merge collapsed onto the exact same node
  rung.branches = rung.branches.filter((br) => {
    if (br.splitFromNodeId === br.mergeToNodeId) {
      warnings.push(`Removed collapsed branch "${br.id}" whose endpoints converged.`);
      return false;
    }
    return true;
  });

  const rebuilt = rebuildRungConnectivity(rung);
  const connErrors = validateRungConnectivity(rebuilt).filter((i) => i.severity === 'error');
  if (connErrors.length > 0) {
    return {
      ok: false,
      project,
      error: `Deletion blocked to prevent invalid connectivity: ${connErrors[0].message}`,
      warnings,
    };
  }

  next.programs[lookup.programIndex].networks[lookup.networkIndex].rungs[lookup.rungIndex] =
    rebuilt;
  touchProject(next);

  return {
    ok: true,
    project: next,
    changedRungId: rebuilt.id,
    warnings,
  };
}

/**
 * Reorders an element within its series path (mainPath or branch) or output bus.
 */
export function reorderElementInRung(
  project: PLCProject,
  elementId: string,
  direction: -1 | 1
): OperationResult {
  const loc = findElementInProject(project, elementId);
  if (!loc) {
    return { ok: false, project, error: 'Element not found.', warnings: [] };
  }

  const next = cloneUniversalProject(project);
  const rung = next.programs[loc.programIndex].networks[loc.networkIndex].rungs[loc.rungIndex];

  if (loc.container === 'mainPath') {
    const arr = rung.mainPath.elementIds;
    const idx = arr.indexOf(elementId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= arr.length) {
      return { ok: false, project, error: 'Element is already at the boundary of the series path.', warnings: [] };
    }
    const [moved] = arr.splice(idx, 1);
    arr.splice(targetIdx, 0, moved);
  } else if (loc.container === 'branch' && loc.branch) {
    const br = rung.branches.find((b) => b.id === loc.branch!.id);
    if (!br) return { ok: false, project, error: 'Branch not found.', warnings: [] };
    const idx = br.elementIds.indexOf(elementId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= br.elementIds.length) {
      return { ok: false, project, error: 'Element is already at the boundary of the branch.', warnings: [] };
    }
    const [moved] = br.elementIds.splice(idx, 1);
    br.elementIds.splice(targetIdx, 0, moved);
  } else {
    const idx = rung.outputInstructions.findIndex((o) => o.id === elementId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= rung.outputInstructions.length) {
      return { ok: false, project, error: 'Output is already at the boundary of the output bus.', warnings: [] };
    }
    const [moved] = rung.outputInstructions.splice(idx, 1);
    rung.outputInstructions.splice(targetIdx, 0, moved);
  }

  const rebuilt = rebuildRungConnectivity(rung);
  const connErrors = validateRungConnectivity(rebuilt).filter((i) => i.severity === 'error');
  if (connErrors.length > 0) {
    return {
      ok: false,
      project,
      error: `Reorder blocked because it would violate branch connectivity: ${connErrors[0].message}`,
      warnings: [],
    };
  }

  next.programs[loc.programIndex].networks[loc.networkIndex].rungs[loc.rungIndex] = rebuilt;
  touchProject(next);

  return {
    ok: true,
    project: next,
    changedRungId: rebuilt.id,
    changedElementId: elementId,
    warnings: [],
  };
}

/**
 * Computes a validated branch preview BEFORE committing a parallel branch edit.
 * Anchors around the selected element (or first mainPath element) to create a true parallel OR path.
 */
export function computeBranchPreview(
  project: PLCProject,
  rungId: string,
  options?: {
    anchorElementId?: string | null;
    splitFromNodeId?: string;
    mergeToNodeId?: string;
    parentBranchId?: string;
    elementSpec?: CatalogueItemSpec;
  }
): BranchPreviewSpec | null {
  const lookup = findRungInProject(project, rungId);
  if (!lookup) return null;
  const rung = lookup.rung;
  const spec = options?.elementSpec ?? CONTACT_CATALOGUE[0];

  let splitFromNodeId = options?.splitFromNodeId;
  let mergeToNodeId = options?.mergeToNodeId;
  let parentBranchId = options?.parentBranchId;

  if (!splitFromNodeId || !mergeToNodeId) {
    const anchorId = options?.anchorElementId ?? rung.mainPath.elementIds[0] ?? null;
    const mainIdx = anchorId ? rung.mainPath.elementIds.indexOf(anchorId) : -1;

    if (mainIdx >= 0) {
      // Branch parallel around rung.mainPath[mainIdx]:
      // Splits from predecessor (or left rail) and merges into successor (or first output)
      splitFromNodeId =
        splitFromNodeId ??
        (mainIdx > 0
          ? `node_${rung.mainPath.elementIds[mainIdx - 1]}`
          : rung.connectivity.leftRailNodeId);
      mergeToNodeId =
        mergeToNodeId ??
        (mainIdx < rung.mainPath.elementIds.length - 1
          ? `node_${rung.mainPath.elementIds[mainIdx + 1]}`
          : rung.outputInstructions[0]
            ? `node_${rung.outputInstructions[0].id}`
            : rung.connectivity.rightRailNodeId);
    } else if (anchorId) {
      // Check if anchor is inside an existing branch -> create a nested parallel branch
      const containingBranch = rung.branches.find((b) => b.elementIds.includes(anchorId));
      if (containingBranch) {
        parentBranchId = containingBranch.id;
        splitFromNodeId = splitFromNodeId ?? `${containingBranch.id}_split`;
        mergeToNodeId = mergeToNodeId ?? `${containingBranch.id}_merge`;
      }
    }

    if (!splitFromNodeId) {
      splitFromNodeId = rung.connectivity.leftRailNodeId;
    }
    if (!mergeToNodeId) {
      mergeToNodeId = rung.outputInstructions[0]
        ? `node_${rung.outputInstructions[0].id}`
        : rung.connectivity.rightRailNodeId;
    }
  }

  // Dry-run validation via createParallelBranchOnRung so preview guarantees valid connectivity
  const previewEl = createElementFromCatalogue(spec, project);
  const dryRun = createParallelBranchOnRung(project, rungId, {
    splitFromNodeId,
    mergeToNodeId,
    parentBranchId,
    branchElements: [previewEl],
  });

  return {
    rungId,
    splitFromNodeId,
    mergeToNodeId,
    parentBranchId,
    splitLabel: describeNodeAnchor(rung, splitFromNodeId),
    mergeLabel: describeNodeAnchor(rung, mergeToNodeId),
    elementSpec: spec,
    defaultAddress: previewEl.device.address,
    defaultSymbol: previewEl.symbol ?? previewEl.device.symbol ?? '',
    valid: dryRun.ok,
    validationMessage: dryRun.ok ? undefined : dryRun.error,
  };
}

/**
 * Returns selectable upstream split nodes and downstream merge nodes for interactive branch editing.
 */
export function listBranchAnchorOptions(rung: LadderRung): {
  splitOptions: Array<{ nodeId: string; label: string }>;
  mergeOptions: Array<{ nodeId: string; label: string }>;
} {
  const splitOptions: Array<{ nodeId: string; label: string }> = [
    { nodeId: rung.connectivity.leftRailNodeId, label: 'Left Power Rail' },
  ];
  for (const elId of rung.mainPath.elementIds) {
    splitOptions.push({
      nodeId: `node_${elId}`,
      label: `After ${describeNodeAnchor(rung, `node_${elId}`)}`,
    });
  }
  for (const br of rung.branches) {
    splitOptions.push({
      nodeId: `${br.id}_split`,
      label: `Inside Branch (${br.id.slice(-6)})`,
    });
  }

  const mergeOptions: Array<{ nodeId: string; label: string }> = [];
  for (const elId of rung.mainPath.elementIds) {
    mergeOptions.push({
      nodeId: `node_${elId}`,
      label: `Before ${describeNodeAnchor(rung, `node_${elId}`)}`,
    });
  }
  if (rung.outputInstructions[0]) {
    mergeOptions.push({
      nodeId: `node_${rung.outputInstructions[0].id}`,
      label: `Output Bus (${rung.outputInstructions[0].device.address})`,
    });
  }
  for (const br of rung.branches) {
    mergeOptions.push({
      nodeId: `${br.id}_merge`,
      label: `Branch Merge (${br.id.slice(-6)})`,
    });
  }

  return { splitOptions, mergeOptions };
}

/**
 * Creates a true parallel OR branch (or nested branch) on a rung.
 * Strictly validates that the resulting graph is acyclic, connected, and never collapses OR into AND.
 */
export function createParallelBranchOnRung(
  project: PLCProject,
  rungId: string,
  options: {
    splitFromNodeId: string;
    mergeToNodeId: string;
    branchElements: UniversalLadderElement[];
    parentBranchId?: string;
    comment?: string;
  }
): OperationResult {
  const lookup = findRungInProject(project, rungId);
  if (!lookup) {
    return { ok: false, project, error: 'Target rung not found.', warnings: [] };
  }
  if (options.branchElements.length === 0) {
    return {
      ok: false,
      project,
      error: 'A parallel branch must contain at least one condition element.',
      warnings: [],
    };
  }
  if (options.branchElements.some((el) => isOutputSideElement(el))) {
    return {
      ok: false,
      project,
      error: 'Output coils cannot be placed inside an input condition branch. Insert outputs onto the output bus instead.',
      warnings: [],
    };
  }
  if (options.splitFromNodeId === options.mergeToNodeId) {
    return {
      ok: false,
      project,
      error: 'Branch split and merge points cannot be the same node.',
      warnings: [],
    };
  }

  const next = cloneUniversalProject(project);
  const rung =
    next.programs[lookup.programIndex].networks[lookup.networkIndex].rungs[lookup.rungIndex];

  const validNodes = new Set(rung.connectivity.nodes.map((n) => n.id));
  if (!validNodes.has(options.splitFromNodeId) || !validNodes.has(options.mergeToNodeId)) {
    return {
      ok: false,
      project,
      error: 'Invalid branch split or merge anchor node.',
      warnings: [],
    };
  }

  // Prevent reverse-order merge that would create a cycle
  const mainOrder = new Map<string, number>();
  mainOrder.set(rung.connectivity.leftRailNodeId, -1);
  rung.mainPath.elementIds.forEach((id, idx) => mainOrder.set(`node_${id}`, idx));
  rung.outputInstructions.forEach((o) => mainOrder.set(`node_${o.id}`, rung.mainPath.elementIds.length + 1));
  mainOrder.set(rung.connectivity.rightRailNodeId, rung.mainPath.elementIds.length + 2);

  const splitRank = mainOrder.get(options.splitFromNodeId);
  const mergeRank = mainOrder.get(options.mergeToNodeId);
  if (splitRank !== undefined && mergeRank !== undefined && splitRank >= mergeRank) {
    return {
      ok: false,
      project,
      error: 'Branch merge point must be electrically downstream (to the right) of the split point.',
      warnings: [],
    };
  }

  const branchId = generateStableId('br');
  for (const el of options.branchElements) {
    if (rung.elements.some((existing) => existing.id === el.id)) {
      return {
        ok: false,
        project,
        error: `Duplicate element ID "${el.id}" in branch.`,
        warnings: [],
      };
    }
    rung.elements.push(el);
  }

  const newBranch: LadderBranch = {
    id: branchId,
    parentBranchId: options.parentBranchId,
    splitFromNodeId: options.splitFromNodeId,
    mergeToNodeId: options.mergeToNodeId,
    elementIds: options.branchElements.map((e) => e.id),
    nestedBranchIds: [],
    comment: options.comment,
  };

  rung.branches.push(newBranch);

  const rebuilt = rebuildRungConnectivity(rung);
  const connErrors = validateRungConnectivity(rebuilt).filter((i) => i.severity === 'error');
  if (connErrors.length > 0) {
    return {
      ok: false,
      project,
      error: `Branch rejected to preserve electrical integrity: ${connErrors[0].message}`,
      warnings: [],
    };
  }

  next.programs[lookup.programIndex].networks[lookup.networkIndex].rungs[lookup.rungIndex] =
    rebuilt;
  touchProject(next);

  return {
    ok: true,
    project: next,
    changedRungId: rebuilt.id,
    changedBranchId: branchId,
    changedElementId: options.branchElements[0].id,
    warnings: [],
  };
}

/**
 * Updates a branch's split and/or merge nodes (e.g., extending a parallel branch across more series contacts).
 */
export function updateBranchEndpoints(
  project: PLCProject,
  rungId: string,
  branchId: string,
  splitFromNodeId: string,
  mergeToNodeId: string
): OperationResult {
  const lookup = findRungInProject(project, rungId);
  if (!lookup) {
    return { ok: false, project, error: 'Rung not found.', warnings: [] };
  }
  if (splitFromNodeId === mergeToNodeId) {
    return {
      ok: false,
      project,
      error: 'Split and merge nodes cannot be identical.',
      warnings: [],
    };
  }

  const next = cloneUniversalProject(project);
  const rung =
    next.programs[lookup.programIndex].networks[lookup.networkIndex].rungs[lookup.rungIndex];
  const branch = rung.branches.find((b) => b.id === branchId);
  if (!branch) {
    return { ok: false, project, error: 'Branch not found.', warnings: [] };
  }

  branch.splitFromNodeId = splitFromNodeId;
  branch.mergeToNodeId = mergeToNodeId;

  const rebuilt = rebuildRungConnectivity(rung);
  const connErrors = validateRungConnectivity(rebuilt).filter((i) => i.severity === 'error');
  if (connErrors.length > 0) {
    return {
      ok: false,
      project,
      error: `Branch re-anchor rejected: ${connErrors[0].message}`,
      warnings: [],
    };
  }

  next.programs[lookup.programIndex].networks[lookup.networkIndex].rungs[lookup.rungIndex] =
    rebuilt;
  touchProject(next);

  return {
    ok: true,
    project: next,
    changedRungId: rebuilt.id,
    changedBranchId: branchId,
    warnings: [],
  };
}

/**
 * Explicitly merges a branch into another target branch (or merges two parallel branches sharing a common merge point)
 * OR appends a child branch's elements cleanly when an engineer chooses to merge branches.
 */
export function mergeBranchesOnRung(
  project: PLCProject,
  rungId: string,
  sourceBranchId: string,
  targetBranchId: string
): OperationResult {
  if (sourceBranchId === targetBranchId) {
    return { ok: false, project, error: 'Cannot merge a branch into itself.', warnings: [] };
  }
  const lookup = findRungInProject(project, rungId);
  if (!lookup) {
    return { ok: false, project, error: 'Rung not found.', warnings: [] };
  }

  const next = cloneUniversalProject(project);
  const rung =
    next.programs[lookup.programIndex].networks[lookup.networkIndex].rungs[lookup.rungIndex];
  const src = rung.branches.find((b) => b.id === sourceBranchId);
  const dst = rung.branches.find((b) => b.id === targetBranchId);
  if (!src || !dst) {
    return { ok: false, project, error: 'Source or target branch not found.', warnings: [] };
  }

  // Merge by aligning sourceBranch's merge point to targetBranch's merge point (combining parallel OR paths cleanly)
  // without ever converting OR into AND!
  src.mergeToNodeId = dst.mergeToNodeId;

  const rebuilt = rebuildRungConnectivity(rung);
  const connErrors = validateRungConnectivity(rebuilt).filter((i) => i.severity === 'error');
  if (connErrors.length > 0) {
    return {
      ok: false,
      project,
      error: `Branch merge rejected: ${connErrors[0].message}`,
      warnings: [],
    };
  }

  next.programs[lookup.programIndex].networks[lookup.networkIndex].rungs[lookup.rungIndex] =
    rebuilt;
  touchProject(next);

  return {
    ok: true,
    project: next,
    changedRungId: rebuilt.id,
    changedBranchId: src.id,
    warnings: [],
  };
}

/**
 * Deletes an entire parallel branch (and any nested child branches) from a rung.
 */
export function deleteBranchFromRung(
  project: PLCProject,
  rungId: string,
  branchId: string
): OperationResult {
  const lookup = findRungInProject(project, rungId);
  if (!lookup) {
    return { ok: false, project, error: 'Rung not found.', warnings: [] };
  }

  const next = cloneUniversalProject(project);
  const rung =
    next.programs[lookup.programIndex].networks[lookup.networkIndex].rungs[lookup.rungIndex];
  const target = rung.branches.find((b) => b.id === branchId);
  if (!target) {
    return { ok: false, project, error: 'Branch not found.', warnings: [] };
  }

  const toDelete = new Set<string>([branchId]);
  let growing = true;
  while (growing) {
    growing = false;
    for (const br of rung.branches) {
      if (!toDelete.has(br.id) && br.parentBranchId && toDelete.has(br.parentBranchId)) {
        toDelete.add(br.id);
        growing = true;
      }
    }
  }

  const deletedElementIds = new Set<string>();
  for (const br of rung.branches) {
    if (toDelete.has(br.id)) {
      for (const elId of br.elementIds) deletedElementIds.add(elId);
    }
  }

  rung.branches = rung.branches.filter((b) => !toDelete.has(b.id));
  rung.elements = rung.elements.filter((e) => !deletedElementIds.has(e.id));

  const rebuilt = rebuildRungConnectivity(rung);
  const connErrors = validateRungConnectivity(rebuilt).filter((i) => i.severity === 'error');
  if (connErrors.length > 0) {
    return {
      ok: false,
      project,
      error: `Branch deletion blocked: ${connErrors[0].message}`,
      warnings: [],
    };
  }

  next.programs[lookup.programIndex].networks[lookup.networkIndex].rungs[lookup.rungIndex] =
    rebuilt;
  touchProject(next);

  return {
    ok: true,
    project: next,
    changedRungId: rebuilt.id,
    warnings: [],
  };
}

/**
 * Updates editable properties of a selected contact, coil, or instruction.
 * Validates edited properties so invalid edits cannot silently corrupt the project.
 */
export function updateElementProperties(
  project: PLCProject,
  elementId: string,
  patch: ElementPropertyPatch
): OperationResult {
  const loc = findElementInProject(project, elementId);
  if (!loc) {
    return { ok: false, project, error: 'Selected element not found.', warnings: [] };
  }

  const next = cloneUniversalProject(project);
  const rung = next.programs[loc.programIndex].networks[loc.networkIndex].rungs[loc.rungIndex];
  const el = rung.elements.find((e) => e.id === elementId);
  if (!el) {
    return { ok: false, project, error: 'Selected element not found in rung.', warnings: [] };
  }

  const warnings: string[] = [];

  if (patch.address !== undefined) {
    const trimmed = patch.address.trim();
    if (!trimmed) {
      return {
        ok: false,
        project,
        error: 'Device address cannot be empty. Provide a symbolic or valid device reference.',
        warnings,
      };
    }
    if (/\s/.test(trimmed)) {
      return {
        ok: false,
        project,
        error: 'Device address cannot contain whitespace characters.',
        warnings,
      };
    }
    el.device = { ...el.device, address: trimmed };
  }

  if (patch.deviceFamily !== undefined) {
    if (el.kind === 'coil' && patch.deviceFamily === 'INPUT') {
      return {
        ok: false,
        project,
        error: 'An output coil cannot target an INPUT device family. Choose OUTPUT or INTERNAL_RELAY.',
        warnings,
      };
    }
    el.device = { ...el.device, deviceFamily: patch.deviceFamily };
  }

  if (patch.dataType !== undefined) {
    el.device = { ...el.device, dataType: patch.dataType };
  }

  if (patch.symbol !== undefined) {
    const trimmed = patch.symbol.trim();
    el.symbol = trimmed || undefined;
    el.device = { ...el.device, symbol: trimmed || undefined };
  }

  if (patch.comment !== undefined) {
    el.comment = patch.comment.trim() || undefined;
  }

  if (el.kind === 'contact' && patch.contactType !== undefined) {
    el.contactType = patch.contactType;
  }

  if (el.kind === 'coil' && patch.coilType !== undefined) {
    el.coilType = patch.coilType;
  }

  if (el.kind === 'instruction') {
    if (patch.opcode !== undefined) {
      const cleaned = patch.opcode.trim().toUpperCase();
      if (!cleaned) {
        return {
          ok: false,
          project,
          error: 'Instruction opcode cannot be empty.',
          warnings,
        };
      }
      el.opcode = cleaned;
    }
    if (patch.operands !== undefined) {
      if (patch.operands.length === 0) {
        return {
          ok: false,
          project,
          error: 'Instruction must keep at least one operand.',
          warnings,
        };
      }
      el.operands = patch.operands.map((op) => ({
        ...op,
        reference: {
          ...op.reference,
          address: op.reference.address.trim(),
        },
      }));
    }
  }

  if (patch.vendorMetadata !== undefined) {
    el.manufacturerMetadata = {
      ...(el.manufacturerMetadata ?? { manufacturer: next.manufacturer }),
      vendorAttributes: { ...patch.vendorMetadata },
    };
  }

  // Keep outputInstructions array synchronized when editing an output element
  const outIdx = rung.outputInstructions.findIndex((o) => o.id === el.id);
  if (outIdx >= 0 && (el.kind === 'coil' || el.kind === 'instruction')) {
    rung.outputInstructions[outIdx] = el;
  }

  touchProject(next);
  return {
    ok: true,
    project: next,
    changedRungId: rung.id,
    changedElementId: el.id,
    warnings,
  };
}

/**
 * Pastes copied elements into a rung with brand-new unique IDs and full connectivity rebuild.
 */
export function pasteElementsIntoRung(
  project: PLCProject,
  rungId: string,
  elements: UniversalLadderElement[],
  referenceElementId?: string | null
): OperationResult {
  if (elements.length === 0) {
    return { ok: false, project, error: 'Clipboard is empty.', warnings: [] };
  }

  let working = project;
  let lastInsertedId: string | undefined;
  let refId = referenceElementId ?? null;
  const warnings: string[] = [];

  for (const raw of elements) {
    const cloned = JSON.parse(JSON.stringify(raw)) as UniversalLadderElement;
    cloned.id = generateStableId(
      cloned.kind === 'contact' ? 'ct' : cloned.kind === 'coil' ? 'cl' : 'inst'
    );
    const res = insertElementIntoRung(working, rungId, cloned, {
      referenceElementId: refId,
      position: 'after',
    });
    if (!res.ok) {
      return {
        ok: false,
        project,
        error: res.error ?? 'Failed to paste element.',
        warnings,
      };
    }
    working = res.project;
    lastInsertedId = res.changedElementId;
    refId = res.changedElementId ?? refId;
    warnings.push(...res.warnings);
  }

  return {
    ok: true,
    project: working,
    changedRungId: rungId,
    changedElementId: lastInsertedId,
    warnings,
  };
}

/**
 * Extracts a deduplicated device directory across all programs/networks/rungs
 * for the Project Explorer Device List and Device Watch Table.
 */
export function extractProjectDevices(project: PLCProject): ProjectDeviceSummary[] {
  const byKey = new Map<string, ProjectDeviceSummary>();

  for (const prog of project.programs) {
    for (const net of prog.networks) {
      for (const rung of net.rungs) {
        for (const el of rung.elements) {
          const addr = el.device.address.trim();
          if (!addr) continue;
          const key = `${el.device.deviceFamily}:${addr.toUpperCase()}`;
          const existing = byKey.get(key);
          if (existing) {
            existing.usageCount += 1;
            if (!existing.symbol && (el.symbol || el.device.symbol)) {
              existing.symbol = el.symbol || el.device.symbol || '';
            }
          } else {
            byKey.set(key, {
              address: addr,
              symbol: el.symbol || el.device.symbol || '',
              deviceFamily: el.device.deviceFamily,
              dataType: el.device.dataType,
              usageCount: 1,
              firstRungId: rung.id,
              firstElementId: el.id,
              firstRungNumber: rung.rungNumber,
            });
          }
        }
      }
    }
  }

  return Array.from(byKey.values()).sort((a, b) => a.address.localeCompare(b.address));
}
