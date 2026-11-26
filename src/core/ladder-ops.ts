import {
  CoilType,
  ContactType,
  DeviceSymbolEntry,
  ElementNode,
  InstructionOp,
  LadderElement,
  LadderRung,
  LadderSeriesNode,
  ManufacturerId,
  ParallelGroup,
  PLCProject,
} from './types';
import { getManufacturerAdapter, INSTRUCTION_CATALOG } from '../manufacturers/registry';

let uidSeq = 1;
export function nextId(prefix = 'id'): string {
  uidSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${uidSeq}`;
}

export function cloneProject(project: PLCProject): PLCProject {
  return JSON.parse(JSON.stringify(project)) as PLCProject;
}

export function getActiveNetworkRungs(project: PLCProject): LadderRung[] {
  return project.programs[0]?.networks[0]?.rungs ?? [];
}

/** Collect all LadderElement nodes inside a series chain recursively */
export function collectSeriesElements(nodes: LadderSeriesNode[]): LadderElement[] {
  const result: LadderElement[] = [];
  for (const node of nodes) {
    if (node.nodeType === 'element') {
      result.push(node.element);
    } else {
      for (const branch of node.branches) {
        result.push(...collectSeriesElements(branch));
      }
    }
  }
  return result;
}

export function collectRungElements(rung: LadderRung): LadderElement[] {
  return [...collectSeriesElements(rung.inputNodes), ...rung.outputs];
}

/** Compute Mitsubishi GX Works3-style step numbers for each rung */
export function computeRungStepNumbers(rungs: LadderRung[]): Record<string, number> {
  const map: Record<string, number> = {};
  let step = 0;
  for (const rung of rungs) {
    map[rung.id] = step;
    const countSeriesSteps = (nodes: LadderSeriesNode[]): number => {
      let c = 0;
      for (const n of nodes) {
        if (n.nodeType === 'element') {
          c += n.element.kind === 'instruction' ? 3 : 1;
        } else {
          c += n.branches.reduce((acc, br) => acc + countSeriesSteps(br), 0) + 1;
        }
      }
      return c;
    };
    const inputSteps = Math.max(1, countSeriesSteps(rung.inputNodes));
    const outputSteps = rung.outputs.reduce(
      (acc, el) => acc + (el.kind === 'instruction' ? 3 : 1),
      0
    );
    step += inputSteps + Math.max(1, outputSteps);
  }
  return map;
}

export function findElementById(
  rungs: LadderRung[],
  elementId: string
): { rung: LadderRung; element: LadderElement; isOutput: boolean } | null {
  for (const rung of rungs) {
    const out = rung.outputs.find((o) => o.id === elementId);
    if (out) return { rung, element: out, isOutput: true };
    const found = findInSeries(rung.inputNodes, elementId);
    if (found) return { rung, element: found, isOutput: false };
  }
  return null;
}

function findInSeries(nodes: LadderSeriesNode[], elementId: string): LadderElement | null {
  for (const n of nodes) {
    if (n.nodeType === 'element') {
      if (n.element.id === elementId) return n.element;
    } else {
      for (const br of n.branches) {
        const f = findInSeries(br, elementId);
        if (f) return f;
      }
    }
  }
  return null;
}

export function renumberRungs(rungs: LadderRung[]): LadderRung[] {
  return rungs.map((r, idx) => ({ ...r, number: idx }));
}

export function createEmptyRung(
  manufacturer: ManufacturerId,
  number: number
): LadderRung {
  const defaultInput =
    manufacturer === 'mitsubishi'
      ? 'X0'
      : manufacturer === 'siemens'
        ? '%I0.0'
        : manufacturer === 'rockwell'
          ? 'Local:1:I.Data.0'
          : manufacturer === 'schneider'
            ? '%IX0.0'
            : 'I_Input0';
  const defaultOutput =
    manufacturer === 'mitsubishi'
      ? 'Y0'
      : manufacturer === 'siemens'
        ? '%Q0.0'
        : manufacturer === 'rockwell'
          ? 'Local:2:O.Data.0'
          : manufacturer === 'schneider'
            ? '%QX0.0'
            : 'Q_Output0';
  return {
    id: nextId('rung'),
    number,
    title: `Rung ${number}`,
    comment: 'New ladder logic rung',
    inputNodes: [
      {
        id: nextId('node'),
        nodeType: 'element',
        element: {
          id: nextId('el'),
          kind: 'contact',
          contactType: 'NO',
          address: defaultInput,
          symbol: 'NEW_IN',
        },
      },
    ],
    outputs: [
      {
        id: nextId('el'),
        kind: 'coil',
        coilType: 'OUT',
        address: defaultOutput,
        symbol: 'NEW_OUT',
      },
    ],
  };
}

export function addRungToProject(project: PLCProject, afterRungId?: string): { project: PLCProject; newRungId: string } {
  const next = cloneProject(project);
  const net = next.programs[0].networks[0];
  const insertIdx = afterRungId
    ? Math.max(0, net.rungs.findIndex((r) => r.id === afterRungId) + 1)
    : net.rungs.length;
  const rung = createEmptyRung(next.manufacturer, insertIdx);
  net.rungs.splice(insertIdx, 0, rung);
  net.rungs = renumberRungs(net.rungs);
  next.updatedAt = new Date().toISOString();
  return { project: next, newRungId: rung.id };
}

export function duplicateRungInProject(project: PLCProject, rungId: string): { project: PLCProject; newRungId: string } {
  const next = cloneProject(project);
  const net = next.programs[0].networks[0];
  const idx = net.rungs.findIndex((r) => r.id === rungId);
  if (idx === -1) return { project: next, newRungId: rungId };

  const cloneNodes = (nodes: LadderSeriesNode[]): LadderSeriesNode[] =>
    nodes.map((n) => {
      if (n.nodeType === 'element') {
        return {
          id: nextId('node'),
          nodeType: 'element',
          element: { ...JSON.parse(JSON.stringify(n.element)), id: nextId('el') },
        };
      }
      return {
        id: nextId('par'),
        nodeType: 'parallel',
        branches: n.branches.map((br) => cloneNodes(br)),
      };
    });

  const src = net.rungs[idx];
  const dup: LadderRung = {
    id: nextId('rung'),
    number: idx + 1,
    title: `${src.title} (Copy)`,
    comment: src.comment,
    inputNodes: cloneNodes(src.inputNodes),
    outputs: src.outputs.map((o) => ({ ...JSON.parse(JSON.stringify(o)), id: nextId('el') })),
  };
  net.rungs.splice(idx + 1, 0, dup);
  net.rungs = renumberRungs(net.rungs);
  next.updatedAt = new Date().toISOString();
  return { project: next, newRungId: dup.id };
}

export function deleteRungFromProject(project: PLCProject, rungId: string): PLCProject {
  const next = cloneProject(project);
  const net = next.programs[0].networks[0];
  if (net.rungs.length <= 1) return next;
  net.rungs = renumberRungs(net.rungs.filter((r) => r.id !== rungId));
  next.updatedAt = new Date().toISOString();
  return next;
}

export function createContactElement(
  manufacturer: ManufacturerId,
  contactType: ContactType,
  address?: string
): LadderElement {
  const addr =
    address ??
    (manufacturer === 'mitsubishi'
      ? 'M10'
      : manufacturer === 'siemens'
        ? '%M0.0'
        : manufacturer === 'rockwell'
          ? 'Aux_Bit'
          : manufacturer === 'schneider'
            ? '%MX0.0'
            : 'W0.00');
  return {
    id: nextId('el'),
    kind: 'contact',
    contactType,
    address: addr,
    symbol: '',
  };
}

export function createCoilElement(
  manufacturer: ManufacturerId,
  coilType: CoilType,
  address?: string
): LadderElement {
  const addr =
    address ??
    (manufacturer === 'mitsubishi'
      ? 'Y10'
      : manufacturer === 'siemens'
        ? '%Q0.2'
        : manufacturer === 'rockwell'
          ? 'Local:2:O.Data.2'
          : manufacturer === 'schneider'
            ? '%QX0.2'
            : 'Q_Out2');
  return {
    id: nextId('el'),
    kind: 'coil',
    coilType,
    address: addr,
    symbol: '',
  };
}

export function createInstructionElement(
  manufacturer: ManufacturerId,
  op: InstructionOp
): LadderElement {
  const spec = INSTRUCTION_CATALOG.find((i) => i.op === op) ?? INSTRUCTION_CATALOG[0];
  const adapter = getManufacturerAdapter(manufacturer);
  const target = spec.defaultTarget[manufacturer];
  const presetOrSrcA = spec.defaultPresetOrSrcA[manufacturer];
  return {
    id: nextId('el'),
    kind: 'instruction',
    op,
    address: target,
    symbol: '',
    params: {
      target,
      presetOrSrcA,
      srcB: spec.defaultSrcB,
      timebaseMs: op === 'TON' || op === 'TOF' ? adapter.timerTimebaseMs : undefined,
    },
  };
}

/** Insert an element into a rung (either into inputNodes right after selectedElementId, or into outputs) */
export function insertElementIntoProject(
  project: PLCProject,
  rungId: string,
  element: LadderElement,
  afterElementId?: string | null
): { project: PLCProject; insertedId: string } {
  const next = cloneProject(project);
  const rung = next.programs[0].networks[0].rungs.find((r) => r.id === rungId);
  if (!rung) return { project: next, insertedId: element.id };

  const isOutputOp =
    element.kind === 'coil' ||
    (element.kind === 'instruction' &&
      !['CMP_EQ', 'CMP_GT', 'CMP_LT'].includes(element.op));

  if (isOutputOp) {
    rung.outputs.push(element);
  } else {
    const node: ElementNode = {
      id: nextId('node'),
      nodeType: 'element',
      element,
    };
    if (!afterElementId || !insertAfterInSeries(rung.inputNodes, afterElementId, node)) {
      rung.inputNodes.push(node);
    }
  }
  next.updatedAt = new Date().toISOString();
  return { project: next, insertedId: element.id };
}

function insertAfterInSeries(
  nodes: LadderSeriesNode[],
  targetElementId: string,
  newNode: ElementNode
): boolean {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.nodeType === 'element' && n.element.id === targetElementId) {
      nodes.splice(i + 1, 0, newNode);
      return true;
    }
    if (n.nodeType === 'parallel') {
      for (const br of n.branches) {
        if (insertAfterInSeries(br, targetElementId, newNode)) return true;
      }
    }
  }
  return false;
}

/** Wrap a selected contact/element in a parallel OR-branch (or append a new branch if already in parallel) */
export function addParallelBranchAroundElement(
  project: PLCProject,
  rungId: string,
  targetElementId: string
): { project: PLCProject; newElementId: string | null } {
  const next = cloneProject(project);
  const rung = next.programs[0].networks[0].rungs.find((r) => r.id === rungId);
  if (!rung) return { project: next, newElementId: null };

  const newContact = createContactElement(next.manufacturer, 'NO');
  const newNode: ElementNode = {
    id: nextId('node'),
    nodeType: 'element',
    element: newContact,
  };

  const attachBranch = (nodes: LadderSeriesNode[]): boolean => {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.nodeType === 'element' && n.element.id === targetElementId) {
        const parallel: ParallelGroup = {
          id: nextId('par'),
          nodeType: 'parallel',
          branches: [[n], [newNode]],
        };
        nodes.splice(i, 1, parallel);
        return true;
      }
      if (n.nodeType === 'parallel') {
        for (const br of n.branches) {
          if (br.some((bn) => bn.nodeType === 'element' && bn.element.id === targetElementId)) {
            n.branches.push([newNode]);
            return true;
          }
          if (attachBranch(br)) return true;
        }
      }
    }
    return false;
  };

  const attached = attachBranch(rung.inputNodes);
  if (!attached) {
    // If no input element selected, wrap the first input node or create a parallel branch at start
    if (rung.inputNodes.length > 0 && rung.inputNodes[0].nodeType === 'element') {
      const first = rung.inputNodes[0];
      rung.inputNodes[0] = {
        id: nextId('par'),
        nodeType: 'parallel',
        branches: [[first], [newNode]],
      };
    } else if (rung.inputNodes.length > 0 && rung.inputNodes[0].nodeType === 'parallel') {
      rung.inputNodes[0].branches.push([newNode]);
    } else {
      rung.inputNodes.push(newNode);
    }
  }
  next.updatedAt = new Date().toISOString();
  return { project: next, newElementId: newContact.id };
}

export function deleteElementFromProject(project: PLCProject, elementId: string): PLCProject {
  const next = cloneProject(project);
  for (const rung of next.programs[0].networks[0].rungs) {
    const outIdx = rung.outputs.findIndex((o) => o.id === elementId);
    if (outIdx !== -1) {
      rung.outputs.splice(outIdx, 1);
      next.updatedAt = new Date().toISOString();
      return next;
    }
    if (removeFromSeries(rung.inputNodes, elementId)) {
      next.updatedAt = new Date().toISOString();
      return next;
    }
  }
  return next;
}

function removeFromSeries(nodes: LadderSeriesNode[], elementId: string): boolean {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.nodeType === 'element' && n.element.id === elementId) {
      nodes.splice(i, 1);
      return true;
    }
    if (n.nodeType === 'parallel') {
      for (let b = 0; b < n.branches.length; b++) {
        if (removeFromSeries(n.branches[b], elementId)) {
          // Prune empty branches
          n.branches = n.branches.filter((br) => br.length > 0);
          // Collapse single-branch parallel group back into flat series
          if (n.branches.length === 1) {
            nodes.splice(i, 1, ...n.branches[0]);
          } else if (n.branches.length === 0) {
            nodes.splice(i, 1);
          }
          return true;
        }
      }
    }
  }
  return false;
}

export function updateElementInProject(
  project: PLCProject,
  elementId: string,
  updater: (el: LadderElement) => LadderElement
): PLCProject {
  const next = cloneProject(project);
  for (const rung of next.programs[0].networks[0].rungs) {
    for (let i = 0; i < rung.outputs.length; i++) {
      if (rung.outputs[i].id === elementId) {
        rung.outputs[i] = updater(rung.outputs[i]);
        syncSymbolTable(next, rung.outputs[i]);
        next.updatedAt = new Date().toISOString();
        return next;
      }
    }
    if (updateInSeries(rung.inputNodes, elementId, (el) => {
      const updated = updater(el);
      syncSymbolTable(next, updated);
      return updated;
    })) {
      next.updatedAt = new Date().toISOString();
      return next;
    }
  }
  return next;
}

function updateInSeries(
  nodes: LadderSeriesNode[],
  elementId: string,
  updater: (el: LadderElement) => LadderElement
): boolean {
  for (const n of nodes) {
    if (n.nodeType === 'element' && n.element.id === elementId) {
      n.element = updater(n.element);
      return true;
    }
    if (n.nodeType === 'parallel') {
      for (const br of n.branches) {
        if (updateInSeries(br, elementId, updater)) return true;
      }
    }
  }
  return false;
}

function syncSymbolTable(project: PLCProject, el: LadderElement) {
  const addr = el.address.trim().toUpperCase();
  if (!addr) return;
  const existing = project.symbols.find((s) => s.address.toUpperCase() === addr);
  if (existing) {
    if (el.symbol && el.symbol.trim()) existing.symbol = el.symbol.trim();
    if (el.comment && el.comment.trim()) existing.comment = el.comment.trim();
  } else if (el.symbol && el.symbol.trim()) {
    const adapter = getManufacturerAdapter(project.manufacturer);
    const check = adapter.validateAddress(addr);
    const entry: DeviceSymbolEntry = {
      address: addr,
      symbol: el.symbol.trim(),
      category: check.category ?? 'INTERNAL',
      dataType: check.category === 'TIMER' ? 'TIME' : check.category === 'COUNTER' || check.category === 'DATA' ? 'INT' : 'BOOL',
      comment: el.comment ?? '',
    };
    project.symbols.push(entry);
  }
}

/** Move an element left (-1) or right (+1) within its containing series list */
export function moveElementInProject(
  project: PLCProject,
  elementId: string,
  direction: -1 | 1
): PLCProject {
  const next = cloneProject(project);
  for (const rung of next.programs[0].networks[0].rungs) {
    const outIdx = rung.outputs.findIndex((o) => o.id === elementId);
    if (outIdx !== -1) {
      const target = outIdx + direction;
      if (target >= 0 && target < rung.outputs.length) {
        const [item] = rung.outputs.splice(outIdx, 1);
        rung.outputs.splice(target, 0, item);
        next.updatedAt = new Date().toISOString();
      }
      return next;
    }
    if (moveInSeries(rung.inputNodes, elementId, direction)) {
      next.updatedAt = new Date().toISOString();
      return next;
    }
  }
  return next;
}

function moveInSeries(
  nodes: LadderSeriesNode[],
  elementId: string,
  direction: -1 | 1
): boolean {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.nodeType === 'element' && n.element.id === elementId) {
      const target = i + direction;
      if (target >= 0 && target < nodes.length) {
        const [item] = nodes.splice(i, 1);
        nodes.splice(target, 0, item);
      }
      return true;
    }
    if (n.nodeType === 'parallel') {
      for (const br of n.branches) {
        if (moveInSeries(br, elementId, direction)) return true;
      }
    }
  }
  return false;
}

export function updateRungMeta(
  project: PLCProject,
  rungId: string,
  patch: Partial<Pick<LadderRung, 'title' | 'comment'>>
): PLCProject {
  const next = cloneProject(project);
  const rung = next.programs[0].networks[0].rungs.find((r) => r.id === rungId);
  if (rung) {
    if (patch.title !== undefined) rung.title = patch.title;
    if (patch.comment !== undefined) rung.comment = patch.comment;
    next.updatedAt = new Date().toISOString();
  }
  return next;
}

export const MAX_PROJECT_SNAPSHOTS = 20;

export function saveProjectVersionSnapshot(project: PLCProject, note: string): PLCProject {
  const next = cloneProject(project);
  const parts = next.version.split('.').map((p) => parseInt(p, 10) || 0);
  const nextVer = `${parts[0] || 1}.${parts[1] || 0}.${(parts[2] || 0) + 1}`;
  next.version = nextVer;
  const now = new Date().toISOString();
  next.updatedAt = now;
  next.history.unshift({
    version: nextVer,
    timestamp: now,
    note,
    programs: JSON.parse(JSON.stringify(next.programs)),
    symbols: JSON.parse(JSON.stringify(next.symbols)),
  });
  if (next.history.length > MAX_PROJECT_SNAPSHOTS) {
    next.history = next.history.slice(0, MAX_PROJECT_SNAPSHOTS);
  }
  return next;
}
