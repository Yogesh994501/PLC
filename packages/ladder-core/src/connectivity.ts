import type {
  ConnectivityNode,
  ElectricalConnection,
  LadderBranch,
  LadderRung,
  StructuralValidationIssue,
  UniversalCoilElement,
  UniversalInstructionElement,
  UniversalLadderElement,
} from '../../shared-types/src/index.ts';
import { createBranch, generateStableId } from './factories.ts';

function cloneRung(rung: LadderRung): LadderRung {
  return JSON.parse(JSON.stringify(rung)) as LadderRung;
}

export interface AddParallelBranchOptions {
  /** Upstream connectivity node ID where branch splits (defaults to left power rail) */
  splitFromNodeId?: string;
  /** Downstream connectivity node ID where branch merges back (e.g. `node_<elId>`) */
  mergeToNodeId: string;
  /** Ordered elements placed in series along this parallel branch */
  branchElements: UniversalLadderElement[];
  /** Optional parent branch ID when creating a nested branch */
  parentBranchId?: string;
  comment?: string;
}

/**
 * Adds an explicit parallel OR-branch (or nested branch) to a rung's connectivity graph.
 * Never infers electrical connectivity from screen coordinates.
 */
export function addParallelBranchToRung(
  rung: LadderRung,
  options: AddParallelBranchOptions
): { rung: LadderRung; branch: LadderBranch } {
  const next = cloneRung(rung);
  const splitFrom = options.splitFromNodeId ?? next.connectivity.leftRailNodeId;
  const mergeTo = options.mergeToNodeId;

  const nodeIds = new Set(next.connectivity.nodes.map((n) => n.id));
  if (!nodeIds.has(splitFrom)) {
    throw new Error(`Invalid splitFromNodeId "${splitFrom}": node does not exist in rung "${rung.id}".`);
  }
  if (!nodeIds.has(mergeTo)) {
    throw new Error(`Invalid mergeToNodeId "${mergeTo}": node does not exist in rung "${rung.id}".`);
  }
  if (splitFrom === mergeTo) {
    throw new Error('Invalid parallel branch: splitFromNodeId and mergeToNodeId cannot be identical.');
  }
  if (options.branchElements.length === 0) {
    throw new Error('Parallel branch must contain at least one ladder element to avoid a direct short.');
  }

  const branchId = generateStableId('br');
  const existingElementIds = new Set(next.elements.map((e) => e.id));
  const branchElementIds: string[] = [];

  for (const rawEl of options.branchElements) {
    if (existingElementIds.has(rawEl.id)) {
      throw new Error(`Duplicate element ID "${rawEl.id}" inside rung "${rung.id}".`);
    }
    const el: UniversalLadderElement = {
      ...rawEl,
      sequencePosition: next.elements.length,
    };
    next.elements.push(el);
    existingElementIds.add(el.id);
    branchElementIds.push(el.id);
  }

  const splitJunctionId = `${branchId}_split`;
  const mergeJunctionId = `${branchId}_merge`;

  const newNodes: ConnectivityNode[] = [
    { id: splitJunctionId, nodeKind: 'BRANCH_SPLIT', branchId },
    ...branchElementIds.map((elId): ConnectivityNode => ({
      id: `node_${elId}`,
      nodeKind: 'ELEMENT',
      elementId: elId,
      branchId,
    })),
    { id: mergeJunctionId, nodeKind: 'BRANCH_MERGE', branchId },
  ];

  next.connectivity.nodes.push(...newNodes);

  const newConnections: ElectricalConnection[] = [];
  newConnections.push({
    id: generateStableId('conn'),
    fromNodeId: splitFrom,
    toNodeId: splitJunctionId,
    branchId,
  });

  let prevId = splitJunctionId;
  for (const elId of branchElementIds) {
    const elNodeId = `node_${elId}`;
    newConnections.push({
      id: generateStableId('conn'),
      fromNodeId: prevId,
      toNodeId: elNodeId,
      branchId,
    });
    prevId = elNodeId;
  }

  newConnections.push({
    id: generateStableId('conn'),
    fromNodeId: prevId,
    toNodeId: mergeJunctionId,
    branchId,
  });

  newConnections.push({
    id: generateStableId('conn'),
    fromNodeId: mergeJunctionId,
    toNodeId: mergeTo,
    branchId,
  });

  next.connectivity.connections.push(...newConnections);

  const branch = createBranch({
    id: branchId,
    parentBranchId: options.parentBranchId,
    splitFromNodeId: splitFrom,
    mergeToNodeId: mergeTo,
    elementIds: branchElementIds,
    nestedBranchIds: [],
    comment: options.comment,
  });

  if (options.parentBranchId) {
    const parent = next.branches.find((b) => b.id === options.parentBranchId);
    if (!parent) {
      throw new Error(`Invalid parentBranchId "${options.parentBranchId}": parent branch not found.`);
    }
    parent.nestedBranchIds.push(branch.id);
  }

  next.branches.push(branch);
  return { rung: next, branch };
}

/**
 * Adds an additional parallel output coil or output instruction wired from a given
 * upstream driving node to the right power rail.
 */
export function attachOutputPathToRung(
  rung: LadderRung,
  output: UniversalCoilElement | UniversalInstructionElement,
  driveFromNodeId?: string
): LadderRung {
  const next = cloneRung(rung);
  if (next.elements.some((e) => e.id === output.id)) {
    throw new Error(`Duplicate output element ID "${output.id}" in rung "${rung.id}".`);
  }

  const lastMainElId = next.mainPath.elementIds[next.mainPath.elementIds.length - 1];
  const fromNode =
    driveFromNodeId ??
    (lastMainElId ? `node_${lastMainElId}` : next.connectivity.leftRailNodeId);

  if (!next.connectivity.nodes.some((n) => n.id === fromNode)) {
    throw new Error(`Invalid driveFromNodeId "${fromNode}": node does not exist in rung "${rung.id}".`);
  }

  const outEl = { ...output, sequencePosition: next.elements.length };
  next.elements.push(outEl);
  next.outputInstructions.push(outEl);

  const outNodeId = `node_${outEl.id}`;
  next.connectivity.nodes.push({
    id: outNodeId,
    nodeKind: 'ELEMENT',
    elementId: outEl.id,
  });
  next.connectivity.connections.push(
    {
      id: generateStableId('conn'),
      fromNodeId: fromNode,
      toNodeId: outNodeId,
    },
    {
      id: generateStableId('conn'),
      fromNodeId: outNodeId,
      toNodeId: next.connectivity.rightRailNodeId,
    }
  );

  return next;
}

/**
 * Deterministic connectivity graph checker:
 * Prevents dangling connections, missing endpoints, duplicate node IDs,
 * invalid branch merges, cycles, and disconnected output paths.
 */
export function validateRungConnectivity(rung: LadderRung): StructuralValidationIssue[] {
  const issues: StructuralValidationIssue[] = [];
  const { connectivity } = rung;

  const nodeMap = new Map<string, ConnectivityNode>();
  for (const node of connectivity.nodes) {
    if (nodeMap.has(node.id)) {
      issues.push({
        severity: 'error',
        errorCode: 'CONN_DUPLICATE_NODE_ID',
        message: `Duplicate connectivity node ID "${node.id}" on rung ${rung.rungNumber}.`,
        rungId: rung.id,
        elementId: node.elementId,
        suggestions: ['Ensure every connectivity node has a unique identifier.'],
      });
    } else {
      nodeMap.set(node.id, node);
    }
  }

  if (!nodeMap.has(connectivity.leftRailNodeId)) {
    issues.push({
      severity: 'error',
      errorCode: 'CONN_MISSING_LEFT_RAIL',
      message: `Rung ${rung.rungNumber} is missing its left power rail node "${connectivity.leftRailNodeId}".`,
      rungId: rung.id,
      suggestions: ['Restore the LEFT_POWER_RAIL node in rung connectivity.'],
    });
  }

  if (!nodeMap.has(connectivity.rightRailNodeId)) {
    issues.push({
      severity: 'error',
      errorCode: 'CONN_MISSING_RIGHT_RAIL',
      message: `Rung ${rung.rungNumber} is missing its right power rail node "${connectivity.rightRailNodeId}".`,
      rungId: rung.id,
      suggestions: ['Restore the RIGHT_POWER_RAIL node in rung connectivity.'],
    });
  }

  const adj = new Map<string, string[]>();
  const revAdj = new Map<string, string[]>();
  const connIds = new Set<string>();

  for (const conn of connectivity.connections) {
    if (connIds.has(conn.id)) {
      issues.push({
        severity: 'error',
        errorCode: 'CONN_DUPLICATE_EDGE_ID',
        message: `Duplicate electrical connection ID "${conn.id}" on rung ${rung.rungNumber}.`,
        rungId: rung.id,
        suggestions: ['Generate unique connection IDs for every electrical edge.'],
      });
    }
    connIds.add(conn.id);

    const hasFrom = nodeMap.has(conn.fromNodeId);
    const hasTo = nodeMap.has(conn.toNodeId);
    if (!hasFrom || !hasTo) {
      issues.push({
        severity: 'error',
        errorCode: 'CONN_MISSING_ENDPOINT',
        message: `Connection "${conn.id}" on rung ${rung.rungNumber} references missing endpoint(s) (${conn.fromNodeId} -> ${conn.toNodeId}).`,
        rungId: rung.id,
        suggestions: ['Reconnect or remove dangling connections referencing non-existent nodes.'],
      });
      continue;
    }

    if (conn.fromNodeId === conn.toNodeId) {
      issues.push({
        severity: 'error',
        errorCode: 'CONN_SELF_LOOP',
        message: `Self-loop connection detected on node "${conn.fromNodeId}" in rung ${rung.rungNumber}.`,
        rungId: rung.id,
        suggestions: ['Remove connections whose source and target are identical.'],
      });
      continue;
    }

    const outList = adj.get(conn.fromNodeId) ?? [];
    outList.push(conn.toNodeId);
    adj.set(conn.fromNodeId, outList);

    const inList = revAdj.get(conn.toNodeId) ?? [];
    inList.push(conn.fromNodeId);
    revAdj.set(conn.toNodeId, inList);
  }

  // Forward reachability from left rail & backward reachability from right rail
  const forwardReachable = new Set<string>();
  const queue: string[] = [connectivity.leftRailNodeId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (forwardReachable.has(curr)) continue;
    forwardReachable.add(curr);
    for (const nxt of adj.get(curr) ?? []) {
      if (!forwardReachable.has(nxt)) queue.push(nxt);
    }
  }

  const backwardReachable = new Set<string>();
  const rQueue: string[] = [connectivity.rightRailNodeId];
  while (rQueue.length > 0) {
    const curr = rQueue.shift()!;
    if (backwardReachable.has(curr)) continue;
    backwardReachable.add(curr);
    for (const prev of revAdj.get(curr) ?? []) {
      if (!backwardReachable.has(prev)) rQueue.push(prev);
    }
  }

  // Check for dangling nodes (unreachable from left rail or dead-ending before right rail)
  for (const node of connectivity.nodes) {
    if (node.nodeKind === 'LEFT_POWER_RAIL' || node.nodeKind === 'RIGHT_POWER_RAIL') continue;
    if (!forwardReachable.has(node.id)) {
      issues.push({
        severity: 'error',
        errorCode: 'CONN_DANGLING_SOURCE',
        message: `Node "${node.id}" on rung ${rung.rungNumber} is not electrically connected to the left power rail.`,
        rungId: rung.id,
        elementId: node.elementId,
        suggestions: ['Connect the node upstream to the left power rail or a reachable upstream contact.'],
      });
    }
    if (!backwardReachable.has(node.id)) {
      issues.push({
        severity: 'error',
        errorCode: 'CONN_DANGLING_TERMINATION',
        message: `Node "${node.id}" on rung ${rung.rungNumber} has a dangling output path not reaching the right power rail.`,
        rungId: rung.id,
        elementId: node.elementId,
        suggestions: ['Connect the node downstream to an output coil/instruction and the right power rail.'],
      });
    }
  }

  // Check every output instruction is connected to both left rail and right rail
  for (const out of rung.outputInstructions) {
    const outNodeId = `node_${out.id}`;
    if (!nodeMap.has(outNodeId) || !forwardReachable.has(outNodeId) || !backwardReachable.has(outNodeId)) {
      issues.push({
        severity: 'error',
        errorCode: 'CONN_DISCONNECTED_OUTPUT',
        message: `Output "${out.device.address}" (${out.id}) on rung ${rung.rungNumber} is disconnected from the power rails.`,
        rungId: rung.id,
        elementId: out.id,
        suggestions: ['Attach the output instruction cleanly between the driving logic path and the right power rail.'],
      });
    }
  }

  // Validate branch definitions and merge points
  const branchIds = new Set(rung.branches.map((b) => b.id));
  for (const br of rung.branches) {
    if (!nodeMap.has(br.splitFromNodeId) || !nodeMap.has(br.mergeToNodeId)) {
      issues.push({
        severity: 'error',
        errorCode: 'CONN_INVALID_BRANCH_MERGE',
        message: `Branch "${br.id}" on rung ${rung.rungNumber} references an invalid split or merge node.`,
        rungId: rung.id,
        suggestions: ['Ensure splitFromNodeId and mergeToNodeId refer to valid nodes in the rung graph.'],
      });
    }
    if (br.splitFromNodeId === br.mergeToNodeId) {
      issues.push({
        severity: 'error',
        errorCode: 'CONN_INVALID_BRANCH_MERGE',
        message: `Branch "${br.id}" on rung ${rung.rungNumber} splits and merges at the same node.`,
        rungId: rung.id,
        suggestions: ['Merge the branch into a downstream node.'],
      });
    }
    if (br.parentBranchId && !branchIds.has(br.parentBranchId)) {
      issues.push({
        severity: 'error',
        errorCode: 'CONN_INVALID_PARENT_BRANCH',
        message: `Nested branch "${br.id}" references missing parent branch "${br.parentBranchId}".`,
        rungId: rung.id,
        suggestions: ['Attach nested branches only to existing parent branches in the same rung.'],
      });
    }
    if (br.elementIds.length === 0) {
      issues.push({
        severity: 'error',
        errorCode: 'CONN_EMPTY_BRANCH',
        message: `Branch "${br.id}" on rung ${rung.rungNumber} has no elements (creates an unintended electrical bypass).`,
        rungId: rung.id,
        suggestions: ['Add at least one contact/condition element to the branch or delete the empty branch.'],
      });
    }
  }

  // Detect electrical feedback cycles (ladder rungs must be acyclic left-to-right DAGs)
  const visitState = new Map<string, 0 | 1 | 2>();
  const hasCycle = (nodeId: string): boolean => {
    visitState.set(nodeId, 1);
    for (const nxt of adj.get(nodeId) ?? []) {
      const st = visitState.get(nxt) ?? 0;
      if (st === 1) return true;
      if (st === 0 && hasCycle(nxt)) return true;
    }
    visitState.set(nodeId, 2);
    return false;
  };
  for (const node of connectivity.nodes) {
    if ((visitState.get(node.id) ?? 0) === 0 && hasCycle(node.id)) {
      issues.push({
        severity: 'error',
        errorCode: 'CONN_GRAPH_CYCLE',
        message: `Electrical cycle detected in connectivity graph on rung ${rung.rungNumber}. Ladder power flow must be strictly acyclic left-to-right.`,
        rungId: rung.id,
        suggestions: ['Remove backward electrical connections; use latching internal relay contacts for feedback instead.'],
      });
      break;
    }
  }

  return issues;
}
