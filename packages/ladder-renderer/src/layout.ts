import type {
  LadderBranch,
  LadderNetwork,
  LadderRung,
  UniversalLadderElement,
} from '../../shared-types/src/index.ts';
import { validateRungConnectivity } from '../../ladder-core/src/connectivity.ts';
import { DEFAULT_LAYOUT_METRICS } from './themes.ts';
import type {
  FitTransformResult,
  JunctionDot,
  LayoutMetrics,
  NetworkLayout,
  PositionedElement,
  RenderErrorDetail,
  RungLayout,
  WireSegment,
} from './types.ts';

function getElementCellWidth(el: UniversalLadderElement, metrics: LayoutMetrics): number {
  if (el.kind === 'instruction') return metrics.instructionCellWidth;
  if (el.kind === 'coil') return metrics.coilCellWidth;
  return metrics.contactCellWidth;
}

function isDeviceMissing(el: UniversalLadderElement): boolean {
  return !el.device || !el.device.address || el.device.address.trim().length === 0;
}

interface BranchRowAssignment {
  rowByBranchId: Map<string, number>;
  totalLogicRows: number;
}

/**
 * Deterministically assigns horizontal lane (row) indices to all parallel and nested branches.
 * Row 0 is reserved for rung.mainPath.
 * Top-level branches are placed in ascending order beneath row 0; nested child branches
 * are allocated directly beneath their parent branch so vertical split/merge lines never cross.
 */
function assignBranchRows(
  branches: LadderBranch[],
  nodeColumns: Map<string, number>
): BranchRowAssignment {
  const rowByBranchId = new Map<string, number>();
  const branchById = new Map<string, LadderBranch>();
  for (const br of branches) {
    branchById.set(br.id, br);
  }

  const childrenMap = new Map<string, LadderBranch[]>();
  const topLevel: LadderBranch[] = [];

  for (const br of branches) {
    if (br.parentBranchId && branchById.has(br.parentBranchId)) {
      const list = childrenMap.get(br.parentBranchId) ?? [];
      list.push(br);
      childrenMap.set(br.parentBranchId, list);
    } else {
      topLevel.push(br);
    }
  }

  const sortBranches = (list: LadderBranch[]) =>
    [...list].sort((a, b) => {
      const splitDiff =
        (nodeColumns.get(a.splitFromNodeId) ?? -1) - (nodeColumns.get(b.splitFromNodeId) ?? -1);
      if (splitDiff !== 0) return splitDiff;
      const mergeDiff =
        (nodeColumns.get(a.mergeToNodeId) ?? 999) - (nodeColumns.get(b.mergeToNodeId) ?? 999);
      if (mergeDiff !== 0) return mergeDiff;
      return a.id.localeCompare(b.id);
    });

  let nextRow = 1;
  const visited = new Set<string>();

  const allocateSubtree = (br: LadderBranch) => {
    if (visited.has(br.id)) return;
    visited.add(br.id);
    rowByBranchId.set(br.id, nextRow);
    nextRow += 1;

    const childList = sortBranches(childrenMap.get(br.id) ?? []);
    for (const child of childList) {
      allocateSubtree(child);
    }
  };

  for (const br of sortBranches(topLevel)) {
    allocateSubtree(br);
  }

  // Fallback for any disconnected/cyclic branch reference already caught by validation
  for (const br of sortBranches(branches)) {
    if (!visited.has(br.id)) {
      allocateSubtree(br);
    }
  }

  return {
    rowByBranchId,
    totalLogicRows: Math.max(1, nextRow),
  };
}

interface InternalRungDraft {
  rung: LadderRung;
  renderErrors: RenderErrorDetail[];
  missingDeviceCount: number;
  logicElements: Array<{
    element: UniversalLadderElement;
    col: number;
    row: number;
    branchId?: string;
    missingDevice: boolean;
  }>;
  outputElements: Array<{
    element: UniversalLadderElement;
    row: number;
    missingDevice: boolean;
  }>;
  colWidths: number[];
  logicWidth: number;
  outputColWidth: number;
  rowCount: number;
  height: number;
  nodeColMap: Map<string, number>;
  rowByBranchId: Map<string, number>;
  elementRowMap: Map<string, number>;
}

/**
 * Computes deterministic topological columns and branch lanes for a single rung
 * purely from its structured connectivity graph.
 */
function draftRungLayout(rung: LadderRung, metrics: LayoutMetrics): InternalRungDraft {
  const connectivityIssues = validateRungConnectivity(rung);
  const renderErrors: RenderErrorDetail[] = connectivityIssues
    .filter((i) => i.severity === 'error')
    .map((i) => ({
      errorCode: i.errorCode,
      message: i.message,
      elementId: i.elementId,
      suggestions: i.suggestions,
    }));

  const elementById = new Map<string, UniversalLadderElement>();
  for (const el of rung.elements) {
    elementById.set(el.id, el);
  }

  // Verify every referenced element in mainPath, branches, and outputs exists
  for (const id of rung.mainPath.elementIds) {
    if (!elementById.has(id)) {
      renderErrors.push({
        errorCode: 'RENDER_MISSING_ELEMENT_REF',
        message: `Main path references missing element "${id}" on rung ${rung.rungNumber}.`,
        elementId: id,
        suggestions: ['Ensure all element IDs referenced in mainPath exist in rung.elements.'],
      });
    }
  }
  for (const br of rung.branches) {
    for (const id of br.elementIds) {
      if (!elementById.has(id)) {
        renderErrors.push({
          errorCode: 'RENDER_MISSING_BRANCH_ELEMENT',
          message: `Branch "${br.id}" references missing element "${id}" on rung ${rung.rungNumber}.`,
          elementId: id,
          suggestions: ['Ensure all branch element IDs exist in rung.elements.'],
        });
      }
    }
  }

  if (renderErrors.length > 0) {
    const errorHeight =
      metrics.rungHeaderHeight + Math.max(84, 52 + renderErrors.length * 22);
    return {
      rung,
      renderErrors,
      missingDeviceCount: 0,
      logicElements: [],
      outputElements: [],
      colWidths: [],
      logicWidth: metrics.contactCellWidth * 2,
      outputColWidth: metrics.coilCellWidth,
      rowCount: 1,
      height: errorHeight,
      nodeColMap: new Map(),
      rowByBranchId: new Map(),
      elementRowMap: new Map(),
    };
  }

  const outputIdSet = new Set(rung.outputInstructions.map((o) => o.id));
  const nodeKindMap = new Map(rung.connectivity.nodes.map((n) => [n.id, n]));
  const inDegree = new Map<string, number>();
  const outAdj = new Map<string, string[]>();

  for (const node of rung.connectivity.nodes) {
    inDegree.set(node.id, 0);
    outAdj.set(node.id, []);
  }
  for (const conn of rung.connectivity.connections) {
    const list = outAdj.get(conn.fromNodeId);
    if (list) list.push(conn.toNodeId);
    inDegree.set(conn.toNodeId, (inDegree.get(conn.toNodeId) ?? 0) + 1);
  }

  // Kahn's topological sort with deterministic lexicographical tie-breaking
  const queue: string[] = [];
  for (const [nodeId, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(nodeId);
  }
  queue.sort();

  const topoOrder: string[] = [];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    topoOrder.push(curr);
    for (const nxt of outAdj.get(curr) ?? []) {
      const nextDeg = (inDegree.get(nxt) ?? 1) - 1;
      inDegree.set(nxt, nextDeg);
      if (nextDeg === 0) {
        queue.push(nxt);
        queue.sort();
      }
    }
  }

  // Assign topological columns to every connectivity node:
  // - LEFT_POWER_RAIL is at -1
  // - Traversing from an ELEMENT node advances column by +1
  // - Traversing from LEFT_POWER_RAIL / BRANCH_SPLIT / BRANCH_MERGE preserves column boundary
  const nodeColMap = new Map<string, number>();
  nodeColMap.set(rung.connectivity.leftRailNodeId, -1);

  for (const nodeId of topoOrder) {
    const currentCol = nodeColMap.get(nodeId) ?? -1;
    const node = nodeKindMap.get(nodeId);
    const isLogicElement =
      node?.nodeKind === 'ELEMENT' && node.elementId && !outputIdSet.has(node.elementId);

    for (const nxtId of outAdj.get(nodeId) ?? []) {
      const nxtNode = nodeKindMap.get(nxtId);
      let candidateCol = currentCol;
      if (node?.nodeKind === 'LEFT_POWER_RAIL') {
        candidateCol = nxtNode?.nodeKind === 'ELEMENT' ? 0 : -1;
      } else if (isLogicElement) {
        candidateCol = currentCol + 1;
      } else if (node?.nodeKind === 'BRANCH_SPLIT' || node?.nodeKind === 'BRANCH_MERGE') {
        // Split/merge junctions represent vertical buses between column boundaries
        candidateCol = nxtNode?.nodeKind === 'ELEMENT' ? Math.max(0, currentCol) : currentCol;
      }
      const prev = nodeColMap.get(nxtId);
      if (prev === undefined || candidateCol > prev) {
        nodeColMap.set(nxtId, candidateCol);
      }
    }
  }

  const { rowByBranchId, totalLogicRows } = assignBranchRows(rung.branches, nodeColMap);
  const elementRowMap = new Map<string, number>();

  for (const elId of rung.mainPath.elementIds) {
    elementRowMap.set(elId, 0);
  }
  for (const br of rung.branches) {
    const row = rowByBranchId.get(br.id) ?? 1;
    for (const elId of br.elementIds) {
      elementRowMap.set(elId, row);
    }
  }

  let missingDeviceCount = 0;
  const logicElements: InternalRungDraft['logicElements'] = [];
  const colWidths: number[] = [];

  // Place mainPath elements
  for (const elId of rung.mainPath.elementIds) {
    if (outputIdSet.has(elId)) continue;
    const el = elementById.get(elId);
    if (!el) continue;
    const col = Math.max(0, nodeColMap.get(`node_${elId}`) ?? 0);
    const missing = isDeviceMissing(el);
    if (missing) missingDeviceCount += 1;
    const w = getElementCellWidth(el, metrics);
    colWidths[col] = Math.max(colWidths[col] ?? metrics.contactCellWidth, w);
    logicElements.push({
      element: el,
      col,
      row: 0,
      missingDevice: missing,
    });
  }

  // Place branch elements
  for (const br of rung.branches) {
    const row = rowByBranchId.get(br.id) ?? 1;
    for (const elId of br.elementIds) {
      if (outputIdSet.has(elId)) continue;
      const el = elementById.get(elId);
      if (!el) continue;
      const col = Math.max(0, nodeColMap.get(`node_${elId}`) ?? 0);
      const missing = isDeviceMissing(el);
      if (missing) missingDeviceCount += 1;
      const w = getElementCellWidth(el, metrics);
      colWidths[col] = Math.max(colWidths[col] ?? metrics.contactCellWidth, w);
      logicElements.push({
        element: el,
        col,
        row,
        branchId: br.id,
        missingDevice: missing,
      });
    }
  }

  // Fill any empty sparse column slot defensively
  for (let c = 0; c < colWidths.length; c += 1) {
    if (!colWidths[c]) colWidths[c] = metrics.contactCellWidth;
  }

  const outputElements: InternalRungDraft['outputElements'] = rung.outputInstructions.map(
    (outEl, idx) => {
      const missing = isDeviceMissing(outEl);
      if (missing) missingDeviceCount += 1;
      return {
        element: outEl,
        row: idx,
        missingDevice: missing,
      };
    }
  );

  const outputColWidth = Math.max(
    metrics.coilCellWidth,
    ...outputElements.map((o) => getElementCellWidth(o.element, metrics))
  );

  const logicWidth = Math.max(
    metrics.contactCellWidth,
    colWidths.reduce((sum, w) => sum + w, 0)
  );

  const rowCount = Math.max(totalLogicRows, outputElements.length, 1);
  const height =
    metrics.rungHeaderHeight +
    metrics.rungPadTop +
    rowCount * metrics.rowHeight +
    metrics.rungPadBottom;

  return {
    rung,
    renderErrors: [],
    missingDeviceCount,
    logicElements,
    outputElements,
    colWidths,
    logicWidth,
    outputColWidth,
    rowCount,
    height,
    nodeColMap,
    rowByBranchId,
    elementRowMap,
  };
}

/**
 * Computes complete deterministic SVG coordinates and wiring geometry for an entire LadderNetwork.
 * Identical input documents always yield identical output geometry.
 */
export function computeNetworkLayout(
  network: LadderNetwork,
  options?: {
    minCanvasWidth?: number;
    metrics?: Partial<LayoutMetrics>;
  }
): NetworkLayout {
  const metrics: LayoutMetrics = {
    ...DEFAULT_LAYOUT_METRICS,
    ...(options?.metrics ?? {}),
  };
  const minCanvasWidth = options?.minCanvasWidth ?? 960;

  const drafts = network.rungs.map((rung) => draftRungLayout(rung, metrics));

  const maxOutputColWidth = Math.max(
    metrics.coilCellWidth,
    ...drafts.map((d) => d.outputColWidth)
  );

  const maxRequiredRightRailX = Math.max(
    minCanvasWidth - metrics.rightMargin,
    ...drafts.map(
      (d) =>
        metrics.leftRailX +
        metrics.leadInWidth +
        d.logicWidth +
        metrics.outputBusGap +
        maxOutputColWidth +
        20
    )
  );

  const rightRailX = Math.ceil(maxRequiredRightRailX);
  const totalWidth = rightRailX + metrics.rightMargin;
  const outputBusX = rightRailX - maxOutputColWidth - 20;

  let cursorY = 16;
  const rungs: RungLayout[] = [];

  for (const draft of drafts) {
    const topY = cursorY;
    cursorY += draft.height;

    const baseWireY = topY + metrics.rungHeaderHeight + metrics.rungPadTop + metrics.rowHeight / 2;

    if (draft.renderErrors.length > 0) {
      rungs.push({
        rung: draft.rung,
        topY,
        height: draft.height,
        baseWireY,
        rowCount: 1,
        elements: [],
        wires: [],
        junctions: [],
        outputBusX,
        contentRightX: rightRailX,
        renderErrors: draft.renderErrors,
        missingDeviceCount: 0,
      });
      continue;
    }

    // Compute exact column start/end X coordinates
    const colStartX: number[] = [];
    const colEndX: number[] = [];
    let xCursor = metrics.leftRailX + metrics.leadInWidth;
    for (let c = 0; c < draft.colWidths.length; c += 1) {
      colStartX[c] = xCursor;
      xCursor += draft.colWidths[c];
      colEndX[c] = xCursor;
    }
    const logicEndX = draft.colWidths.length > 0 ? colEndX[colEndX.length - 1] : xCursor;

    const wires: WireSegment[] = [];
    const junctions: JunctionDot[] = [];
    const positionedElements: PositionedElement[] = [];
    const positionedById = new Map<string, PositionedElement>();

    const rowToY = (row: number) => baseWireY + row * metrics.rowHeight;

    // Position all logic elements (contacts & input instructions)
    for (const item of draft.logicElements) {
      const slotLeft = colStartX[item.col];
      const slotWidth = draft.colWidths[item.col];
      const y = rowToY(item.row);
      const pos: PositionedElement = {
        element: item.element,
        rungId: draft.rung.id,
        column: item.col,
        row: item.row,
        branchId: item.branchId,
        isOutput: false,
        x: slotLeft,
        y: y - metrics.rowHeight / 2,
        width: slotWidth,
        height: metrics.rowHeight,
        cx: slotLeft + slotWidth / 2,
        cy: y,
        missingDevice: item.missingDevice,
      };
      positionedElements.push(pos);
      positionedById.set(item.element.id, pos);
    }

    // Position output elements in the right-hand output column
    for (const outItem of draft.outputElements) {
      const y = rowToY(outItem.row);
      const outLeft = outputBusX + 10;
      const pos: PositionedElement = {
        element: outItem.element,
        rungId: draft.rung.id,
        column: draft.colWidths.length,
        row: outItem.row,
        isOutput: true,
        x: outLeft,
        y: y - metrics.rowHeight / 2,
        width: maxOutputColWidth,
        height: metrics.rowHeight,
        cx: outLeft + maxOutputColWidth / 2,
        cy: y,
        missingDevice: outItem.missingDevice,
      };
      positionedElements.push(pos);
      positionedById.set(outItem.element.id, pos);
    }

    // Wire 1: Main path horizontal continuity from Left Power Rail -> mainPath elements -> outputBusX
    let mainX = metrics.leftRailX;
    for (const elId of draft.rung.mainPath.elementIds) {
      const pos = positionedById.get(elId);
      if (!pos) continue;
      if (pos.x > mainX) {
        wires.push({
          id: `${draft.rung.id}_main_w_${elId}`,
          x1: mainX,
          y1: baseWireY,
          x2: pos.x,
          y2: baseWireY,
          rungId: draft.rung.id,
          wireKind: mainX === metrics.leftRailX ? 'rail-lead' : 'horizontal',
        });
      }
      mainX = pos.x + pos.width;
    }

    // Bridge wire from end of main path to output bus
    if (outputBusX > mainX) {
      wires.push({
        id: `${draft.rung.id}_main_to_outbus`,
        x1: mainX,
        y1: baseWireY,
        x2: outputBusX,
        y2: baseWireY,
        rungId: draft.rung.id,
        wireKind: 'horizontal',
      });
    }

    // Helper: resolve exact X and Y anchor for a splitFromNodeId or mergeToNodeId
    const nodeById = new Map(draft.rung.connectivity.nodes.map((n) => [n.id, n]));
    const outputIds = new Set(draft.rung.outputInstructions.map((o) => o.id));

    const resolveSplitAnchor = (
      branch: LadderBranch
    ): { x: number; y: number } => {
      const splitNode = nodeById.get(branch.splitFromNodeId);
      const parentRow = branch.parentBranchId
        ? (draft.rowByBranchId.get(branch.parentBranchId) ?? 0)
        : 0;

      if (!splitNode || splitNode.nodeKind === 'LEFT_POWER_RAIL') {
        return {
          x: metrics.leftRailX + Math.floor(metrics.leadInWidth * 0.45),
          y: rowToY(parentRow),
        };
      }
      if (splitNode.nodeKind === 'ELEMENT' && splitNode.elementId) {
        const pos = positionedById.get(splitNode.elementId);
        if (pos) {
          return { x: pos.x + pos.width, y: pos.cy };
        }
      }
      if (splitNode.nodeKind === 'BRANCH_SPLIT' && splitNode.branchId) {
        const refBr = draft.rung.branches.find((b) => b.id === splitNode.branchId);
        if (refBr && refBr.elementIds.length > 0) {
          const firstPos = positionedById.get(refBr.elementIds[0]);
          if (firstPos) {
            return { x: firstPos.x - 10, y: firstPos.cy };
          }
        }
      }
      const firstBrPos = positionedById.get(branch.elementIds[0]);
      return {
        x: firstBrPos ? firstBrPos.x - 10 : metrics.leftRailX + 12,
        y: rowToY(parentRow),
      };
    };

    const resolveMergeAnchor = (
      branch: LadderBranch
    ): { x: number; y: number } => {
      const mergeNode = nodeById.get(branch.mergeToNodeId);
      const parentRow = branch.parentBranchId
        ? (draft.rowByBranchId.get(branch.parentBranchId) ?? 0)
        : 0;

      if (!mergeNode || mergeNode.nodeKind === 'RIGHT_POWER_RAIL') {
        return { x: outputBusX, y: rowToY(parentRow) };
      }
      if (mergeNode.nodeKind === 'ELEMENT' && mergeNode.elementId) {
        if (outputIds.has(mergeNode.elementId)) {
          return { x: outputBusX, y: rowToY(parentRow) };
        }
        const pos = positionedById.get(mergeNode.elementId);
        if (pos) {
          return { x: pos.x, y: pos.cy };
        }
      }
      if (mergeNode.nodeKind === 'BRANCH_MERGE' && mergeNode.branchId) {
        const refBr = draft.rung.branches.find((b) => b.id === mergeNode.branchId);
        if (refBr && refBr.elementIds.length > 0) {
          const lastPos = positionedById.get(refBr.elementIds[refBr.elementIds.length - 1]);
          if (lastPos) {
            return { x: lastPos.x + lastPos.width + 10, y: lastPos.cy };
          }
        }
      }
      return { x: logicEndX, y: rowToY(parentRow) };
    };

    // Wire 2: Parallel and nested branches (vertical split + horizontal path + vertical merge)
    for (const br of draft.rung.branches) {
      const brRow = draft.rowByBranchId.get(br.id) ?? 1;
      const brY = rowToY(brRow);
      const splitAnchor = resolveSplitAnchor(br);
      const mergeAnchor = resolveMergeAnchor(br);

      const firstElPos = positionedById.get(br.elementIds[0]);
      const lastElPos = positionedById.get(br.elementIds[br.elementIds.length - 1]);
      if (!firstElPos || !lastElPos) continue;

      const splitX = Math.min(splitAnchor.x, firstElPos.x);
      const mergeX = Math.max(mergeAnchor.x, lastElPos.x + lastElPos.width);

      // Vertical split drop from upstream bus to branch row
      wires.push({
        id: `${draft.rung.id}_${br.id}_vsplit`,
        x1: splitX,
        y1: splitAnchor.y,
        x2: splitX,
        y2: brY,
        branchId: br.id,
        rungId: draft.rung.id,
        wireKind: 'vertical',
      });
      junctions.push({
        id: `${draft.rung.id}_${br.id}_jsplit`,
        x: splitX,
        y: splitAnchor.y,
        branchId: br.id,
      });

      // Horizontal wires along the branch elements
      let brX = splitX;
      for (const elId of br.elementIds) {
        const pos = positionedById.get(elId);
        if (!pos) continue;
        if (pos.x > brX) {
          wires.push({
            id: `${draft.rung.id}_${br.id}_w_${elId}`,
            x1: brX,
            y1: brY,
            x2: pos.x,
            y2: brY,
            branchId: br.id,
            rungId: draft.rung.id,
            wireKind: 'horizontal',
          });
        }
        brX = pos.x + pos.width;
      }

      // Horizontal tail wire from last branch element to mergeX
      if (mergeX > brX) {
        wires.push({
          id: `${draft.rung.id}_${br.id}_tail`,
          x1: brX,
          y1: brY,
          x2: mergeX,
          y2: brY,
          branchId: br.id,
          rungId: draft.rung.id,
          wireKind: 'horizontal',
        });
      }

      // Vertical merge rise back to target merge bus
      wires.push({
        id: `${draft.rung.id}_${br.id}_vmerge`,
        x1: mergeX,
        y1: brY,
        x2: mergeX,
        y2: mergeAnchor.y,
        branchId: br.id,
        rungId: draft.rung.id,
        wireKind: 'vertical',
      });
      junctions.push({
        id: `${draft.rung.id}_${br.id}_jmerge`,
        x: mergeX,
        y: mergeAnchor.y,
        branchId: br.id,
      });
    }

    // Wire 3: Output distribution vertical bus (for multiple outputs) + leads to right power rail
    if (draft.outputElements.length > 1) {
      const topOutY = rowToY(0);
      const botOutY = rowToY(draft.outputElements.length - 1);
      wires.push({
        id: `${draft.rung.id}_out_vbus`,
        x1: outputBusX,
        y1: topOutY,
        x2: outputBusX,
        y2: botOutY,
        rungId: draft.rung.id,
        wireKind: 'output-bus',
      });
      junctions.push({
        id: `${draft.rung.id}_out_jtop`,
        x: outputBusX,
        y: topOutY,
      });
    }

    for (const outItem of draft.outputElements) {
      const pos = positionedById.get(outItem.element.id);
      if (!pos) continue;
      wires.push(
        {
          id: `${draft.rung.id}_out_in_${outItem.element.id}`,
          x1: outputBusX,
          y1: pos.cy,
          x2: pos.x,
          y2: pos.cy,
          rungId: draft.rung.id,
          wireKind: 'output-bus',
        },
        {
          id: `${draft.rung.id}_out_rail_${outItem.element.id}`,
          x1: pos.x + pos.width,
          y1: pos.cy,
          x2: rightRailX,
          y2: pos.cy,
          rungId: draft.rung.id,
          wireKind: 'output-bus',
        }
      );
    }

    rungs.push({
      rung: draft.rung,
      topY,
      height: draft.height,
      baseWireY,
      rowCount: draft.rowCount,
      elements: positionedElements,
      wires,
      junctions,
      outputBusX,
      contentRightX: rightRailX,
      renderErrors: [],
      missingDeviceCount: draft.missingDeviceCount,
    });
  }

  const endRungY = cursorY + 14;
  const totalHeight = endRungY + 56;

  return {
    network,
    metrics,
    rungs,
    leftRailX: metrics.leftRailX,
    rightRailX,
    totalWidth,
    totalHeight,
    endRungY,
    hasErrors: rungs.some((r) => r.renderErrors.length > 0),
  };
}

/**
 * Deterministic Fit-to-Content calculation for Zoom & Pan controls.
 */
export function computeFitToContentTransform(
  layout: Pick<NetworkLayout, 'totalWidth' | 'totalHeight'>,
  viewportWidth: number,
  viewportHeight: number,
  padding = 24,
  minZoom = 0.35,
  maxZoom = 1.6
): FitTransformResult {
  const safeW = Math.max(100, viewportWidth - padding * 2);
  const safeH = Math.max(100, viewportHeight - padding * 2);
  const rawZoom = Math.min(safeW / Math.max(1, layout.totalWidth), safeH / Math.max(1, layout.totalHeight));
  const clamped = Math.min(maxZoom, Math.max(minZoom, rawZoom));
  const zoom = Number(clamped.toFixed(3));
  const scaledW = layout.totalWidth * zoom;
  const panX = Math.max(padding, Math.round((viewportWidth - scaledW) / 2));
  const panY = padding;
  return { zoom, panX, panY };
}
