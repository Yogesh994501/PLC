import type {
  DeviceFamily,
  DeviceReference,
  InstructionOperand,
  LadderRung as UniversalLadderRung,
  ManufacturerIdentifier,
  PLCProject as UniversalPLCProject,
  UniversalCoilVariant,
  UniversalContactVariant,
  UniversalInstructionCategory,
  UniversalLadderElement,
} from '../../packages/shared-types/src/index.ts';
import {
  addParallelBranchToRung,
  createCoil,
  createContact,
  createDeviceReference,
  createInstruction,
  createNetwork,
  createProgram,
  createProject as createUniversalProject,
  createRung as createUniversalRung,
} from '../../packages/ladder-core/src/index.ts';
import type {
  CoilType,
  ContactType,
  DeviceSymbolEntry,
  InstructionOp,
  LadderElement,
  LadderRung as WorkspaceLadderRung,
  LadderSeriesNode,
  ManufacturerId,
  PLCProject as WorkspacePLCProject,
} from './types.ts';

function inferDeviceFamily(address: string, fallback: DeviceFamily): DeviceFamily {
  const upper = address.trim().toUpperCase();
  if (/^(X|%I)/.test(upper)) return 'INPUT';
  if (/^(Y|%Q)/.test(upper)) return 'OUTPUT';
  if (/^(SM4\d+|S:)/.test(upper)) return 'SPECIAL_RELAY';
  if (/^(T\d+|TON)/.test(upper)) return 'TIMER';
  if (/^(C\d+|CTU)/.test(upper)) return 'COUNTER';
  if (/^(D\d+|R\d+|W[0-9A-F]+|SW[0-9A-F]+|Z\d+|%MW|%MD)/.test(upper)) return 'DATA_REGISTER';
  if (/^(M\d+|L\d+|F\d+|B[0-9A-F]+|SB[0-9A-F]+|%M)/.test(upper)) return 'INTERNAL_RELAY';
  if (/^(K-?\d+|H[0-9A-F]+|-?\d+(\.\d+)?|T#\d+)/.test(upper)) return 'CONSTANT';
  return fallback;
}

function mapContactToUniversal(ct: ContactType): UniversalContactVariant {
  switch (ct) {
    case 'NC':
      return 'NC';
    case 'POS_EDGE':
      return 'POSITIVE_EDGE';
    case 'NEG_EDGE':
      return 'NEGATIVE_EDGE';
    default:
      return 'NO';
  }
}

function mapContactToWorkspace(ct: UniversalContactVariant): ContactType {
  switch (ct) {
    case 'NC':
      return 'NC';
    case 'POSITIVE_EDGE':
      return 'POS_EDGE';
    case 'NEGATIVE_EDGE':
      return 'NEG_EDGE';
    default:
      return 'NO';
  }
}

function mapCoilToUniversal(coilType: CoilType): UniversalCoilVariant {
  switch (coilType) {
    case 'SET':
      return 'SET';
    case 'RST':
      return 'RESET';
    case 'NEG':
      return 'NEGATED';
    default:
      return 'NORMAL';
  }
}

function mapCoilToWorkspace(coilType: UniversalCoilVariant): CoilType {
  switch (coilType) {
    case 'SET':
      return 'SET';
    case 'RESET':
      return 'RST';
    case 'NEGATED':
      return 'NEG';
    default:
      return 'OUT';
  }
}

function mapInstructionCategory(op: InstructionOp): UniversalInstructionCategory {
  if (op === 'TON' || op === 'TOF') return 'TIMER';
  if (op === 'CTU' || op === 'CTD') return 'COUNTER';
  if (op === 'CMP_EQ' || op === 'CMP_GT' || op === 'CMP_LT') return 'COMPARE';
  if (op === 'MOV') return 'MOVE';
  return 'ARITHMETIC';
}

function makeOperand(
  name: string,
  address: string,
  manufacturer: ManufacturerIdentifier,
  direction: InstructionOperand['direction'],
  fallbackFamily: DeviceFamily
): InstructionOperand {
  const family = inferDeviceFamily(address, fallbackFamily);
  return {
    name,
    direction,
    reference: createDeviceReference({
      manufacturer,
      deviceFamily: family,
      dataType: family === 'CONSTANT' ? 'INT' : family === 'TIMER' ? 'TIME' : 'INT',
      address,
    }),
  };
}

function workspaceElementToUniversal(
  el: LadderElement,
  manufacturer: ManufacturerIdentifier
): UniversalLadderElement {
  if (el.kind === 'contact') {
    return createContact({
      id: el.id,
      contactType: mapContactToUniversal(el.contactType),
      comment: el.comment,
      device: createDeviceReference({
        manufacturer,
        deviceFamily: inferDeviceFamily(el.address, 'INPUT'),
        address: el.address,
        symbol: el.symbol,
        description: el.comment,
      }),
    });
  }

  if (el.kind === 'coil') {
    return createCoil({
      id: el.id,
      coilType: mapCoilToUniversal(el.coilType),
      comment: el.comment,
      device: createDeviceReference({
        manufacturer,
        deviceFamily: inferDeviceFamily(el.address, 'OUTPUT'),
        address: el.address,
        symbol: el.symbol,
        description: el.comment,
      }),
    });
  }

  const operands: InstructionOperand[] = [
    makeOperand('SRC_A', el.params.presetOrSrcA, manufacturer, 'IN', 'CONSTANT'),
  ];
  if (el.params.srcB) {
    operands.push(makeOperand('SRC_B', el.params.srcB, manufacturer, 'IN', 'DATA_REGISTER'));
  }
  operands.push(
    makeOperand('DST', el.params.target || el.address, manufacturer, 'OUT', 'DATA_REGISTER')
  );

  return createInstruction({
    id: el.id,
    category: mapInstructionCategory(el.op),
    opcode: el.op,
    device: createDeviceReference({
      manufacturer,
      deviceFamily: inferDeviceFamily(
        el.address,
        el.op === 'TON' || el.op === 'TOF'
          ? 'TIMER'
          : el.op === 'CTU' || el.op === 'CTD'
            ? 'COUNTER'
            : 'DATA_REGISTER'
      ),
      address: el.address,
      symbol: el.symbol,
      description: el.comment,
    }),
    operands,
    comment: el.comment,
  });
}

function flattenSeriesBranch(nodes: LadderSeriesNode[]): LadderElement[] {
  const result: LadderElement[] = [];
  for (const node of nodes) {
    if (node.nodeType === 'element') {
      result.push(node.element);
    } else if (node.branches[0]) {
      result.push(...flattenSeriesBranch(node.branches[0]));
    }
  }
  return result;
}

/**
 * Converts a Workspace AST PLCProject (`src/core/types.ts`) into a Phase 2 Universal PLCProject
 * (`packages/shared-types/src/index.ts`) so Phase 5/7/8/9 packages inspect or export it safely.
 */
export function workspaceProjectToUniversalProject(
  project: WorkspacePLCProject
): UniversalPLCProject {
  const manufacturer: ManufacturerIdentifier = project.manufacturer;
  const symbolLookup = new Map(project.symbols.map((s) => [s.address.toUpperCase(), s]));

  const universalPrograms = project.programs.map((prog, progIdx) => {
    const universalNetworks = prog.networks.map((net, netIdx) => {
      const universalRungs: UniversalLadderRung[] = net.rungs.map((rung) => {
        const mainEls: UniversalLadderElement[] = [];
        const pendingBranches: Array<{ anchorElId?: string; branchEls: UniversalLadderElement[] }> = [];

        for (const node of rung.inputNodes) {
          if (node.nodeType === 'element') {
            mainEls.push(workspaceElementToUniversal(node.element, manufacturer));
          } else {
            const firstBranch = node.branches[0] ? flattenSeriesBranch(node.branches[0]) : [];
            const mappedFirst = firstBranch.map((e) => workspaceElementToUniversal(e, manufacturer));
            const anchorId = mappedFirst[0]?.id;
            mainEls.push(...mappedFirst);

            for (let b = 1; b < node.branches.length; b += 1) {
              const branchEls = flattenSeriesBranch(node.branches[b]).map((e) =>
                workspaceElementToUniversal(e, manufacturer)
              );
              if (branchEls.length > 0) {
                pendingBranches.push({ anchorElId: anchorId, branchEls });
              }
            }
          }
        }

        const outputs = rung.outputs.map((out) => {
          const u = workspaceElementToUniversal(out, manufacturer);
          if (u.kind === 'contact') {
            return createCoil({
              id: u.id,
              coilType: 'NORMAL',
              device: u.device,
              comment: u.comment,
            });
          }
          return u;
        });

        let built = createUniversalRung({
          id: rung.id,
          rungNumber: rung.number,
          label: rung.title || `Rung ${rung.number}`,
          comment: rung.comment,
          mainElements: mainEls,
          outputInstructions: outputs,
        });

        for (const pb of pendingBranches) {
          if (pb.branchEls.length === 0) continue;
          const anchorNodeId = pb.anchorElId
            ? `node_${pb.anchorElId}`
            : built.connectivity.leftRailNodeId;
          const anchorIdx = mainEls.findIndex((e) => e.id === pb.anchorElId);
          const mergeNode =
            anchorIdx >= 0 && anchorIdx + 1 < mainEls.length
              ? `node_${mainEls[anchorIdx + 1].id}`
              : built.connectivity.rightRailNodeId;
          const splitFrom =
            anchorIdx > 0
              ? `node_${mainEls[anchorIdx - 1].id}`
              : built.connectivity.leftRailNodeId;
          const res = addParallelBranchToRung(built, {
            splitFromNodeId: built.connectivity.nodes.some((n) => n.id === splitFrom)
              ? splitFrom
              : anchorNodeId,
            mergeToNodeId: built.connectivity.nodes.some((n) => n.id === mergeNode)
              ? mergeNode
              : built.connectivity.rightRailNodeId,
            branchElements: pb.branchEls,
          });
          built = res.rung;
        }

        // Fill symbol metadata if missing on element
        for (const el of built.elements) {
          const sym = symbolLookup.get(el.device.address.toUpperCase());
          if (sym && !el.device.symbol) {
            el.device.symbol = sym.symbol;
          }
        }

        return built;
      });

      return createNetwork({
        id: net.id,
        name: net.name,
        description: net.description,
        executionOrder: netIdx,
        rungs: universalRungs,
      });
    });

    return createProgram({
      id: prog.id,
      name: prog.name,
      description: `${prog.programType} Program`,
      executionOrder: progIdx,
      networks: universalNetworks,
    });
  });

  return createUniversalProject({
    id: project.id,
    name: project.name,
    description: project.description,
    manufacturer,
    plcModel: project.plcModel,
    firmwareVersion: project.firmware,
    programs: universalPrograms,
    projectSettings: {
      educationalSafetyBanner:
        'EDUCATIONAL / DRAFT ENGINEERING ARTIFACT — Software logic and simulation never replace hardwired safety relays or certified safety PLCs.',
      defaultTimebaseMs: manufacturer === 'mitsubishi' ? 100 : 1,
    },
  });
}

export function isWorkspaceSupportedManufacturer(id?: string): id is ManufacturerId {
  return (
    id === 'mitsubishi' ||
    id === 'siemens' ||
    id === 'rockwell' ||
    id === 'omron' ||
    id === 'schneider'
  );
}

function normalizeManufacturer(
  raw: ManufacturerIdentifier | string,
  fallback: ManufacturerId = 'mitsubishi'
): ManufacturerId {
  return isWorkspaceSupportedManufacturer(raw) ? raw : fallback;
}

function universalElementToWorkspace(el: UniversalLadderElement): LadderElement {
  if (el.kind === 'contact') {
    return {
      id: el.id,
      kind: 'contact',
      contactType: mapContactToWorkspace(el.contactType),
      address: el.device.address || 'X0',
      symbol: el.device.symbol,
      comment: el.comment,
    };
  }
  if (el.kind === 'coil') {
    return {
      id: el.id,
      kind: 'coil',
      coilType: mapCoilToWorkspace(el.coilType),
      address: el.device.address || 'Y0',
      symbol: el.device.symbol,
      comment: el.comment,
    };
  }

  const upperOp = el.opcode.toUpperCase();
  const allowedOp: InstructionOp =
    upperOp === 'TON' ||
    upperOp === 'TOF' ||
    upperOp === 'CTU' ||
    upperOp === 'CTD' ||
    upperOp === 'CMP_EQ' ||
    upperOp === 'CMP_GT' ||
    upperOp === 'CMP_LT' ||
    upperOp === 'MOV' ||
    upperOp === 'ADD' ||
    upperOp === 'SUB' ||
    upperOp === 'MUL' ||
    upperOp === 'DIV'
      ? (upperOp as InstructionOp)
      : 'MOV';

  const srcA = el.operands[0]?.reference.address ?? 'K10';
  const srcB =
    el.operands.length >= 3
      ? el.operands[1]?.reference.address
      : undefined;

  return {
    id: el.id,
    kind: 'instruction',
    op: allowedOp,
    address: el.device.address || 'D0',
    symbol: el.device.symbol,
    comment: el.comment,
    params: {
      target: el.device.address || 'D0',
      presetOrSrcA: srcA,
      ...(srcB ? { srcB } : {}),
      ...(allowedOp === 'TON' || allowedOp === 'TOF' ? { timebaseMs: 100 } : {}),
    },
  };
}

/**
 * Converts a Phase 2 Universal PLCProject (`packages/shared-types`) into a Workspace
 * `PLCProject` (`src/core/types.ts`) preserving rungs, parallel branches, and symbols.
 */
export function universalProjectToWorkspaceProject(
  project: UniversalPLCProject,
  existingWorkspace?: WorkspacePLCProject
): WorkspacePLCProject {
  const manufacturer = existingWorkspace?.manufacturer
    ? normalizeManufacturer(project.manufacturer, existingWorkspace.manufacturer)
    : normalizeManufacturer(project.manufacturer);
  const symbolMap = new Map<string, DeviceSymbolEntry>(
    (existingWorkspace?.symbols ?? []).map((sym) => [sym.address.toUpperCase(), sym])
  );

  const programs = project.programs.map((prog) => ({
    id: prog.id,
    name: prog.name,
    programType: 'MAIN' as const,
    networks: prog.networks.map((net) => ({
      id: net.id,
      name: net.name,
      description: net.description || '',
      rungs: net.rungs.map((rung, idx) => {
        const byId = new Map(rung.elements.map((e) => [e.id, e]));
        for (const el of rung.elements) {
          const addr = el.device.address.trim().toUpperCase();
          if (addr && !symbolMap.has(addr)) {
            const fam = el.device.deviceFamily;
            symbolMap.set(addr, {
              address: addr,
              symbol: el.device.symbol || addr,
              category:
                fam === 'INPUT'
                  ? 'INPUT'
                  : fam === 'OUTPUT'
                    ? 'OUTPUT'
                    : fam === 'TIMER'
                      ? 'TIMER'
                      : fam === 'COUNTER'
                        ? 'COUNTER'
                        : fam === 'DATA_REGISTER'
                          ? 'DATA'
                          : 'INTERNAL',
              dataType: fam === 'DATA_REGISTER' ? 'INT' : fam === 'TIMER' ? 'TIME' : 'BOOL',
              comment: el.device.description || el.comment || '',
            });
          }
        }

        const inputNodes: LadderSeriesNode[] = [];
        const mainIds = rung.mainPath.elementIds;

        if (rung.branches.length > 0 && mainIds.length > 0) {
          const branchEls = rung.branches
            .map((br) =>
              br.elementIds
                .map((id) => byId.get(id))
                .filter((e): e is UniversalLadderElement => Boolean(e))
                .map((e) => ({
                  id: `node_${e.id}`,
                  nodeType: 'element' as const,
                  element: universalElementToWorkspace(e),
                }))
            )
            .filter((b) => b.length > 0);

          const primaryEls = mainIds
            .map((id) => byId.get(id))
            .filter((e): e is UniversalLadderElement => Boolean(e))
            .map((e) => ({
              id: `node_${e.id}`,
              nodeType: 'element' as const,
              element: universalElementToWorkspace(e),
            }));

          if (branchEls.length > 0 && primaryEls.length > 0) {
            inputNodes.push({
              id: `par_${rung.id}`,
              nodeType: 'parallel',
              branches: [primaryEls, ...branchEls],
            });
          } else {
            inputNodes.push(...primaryEls);
          }
        } else {
          for (const id of mainIds) {
            const el = byId.get(id);
            if (!el) continue;
            inputNodes.push({
              id: `node_${el.id}`,
              nodeType: 'element',
              element: universalElementToWorkspace(el),
            });
          }
        }

        const outputs: LadderElement[] = rung.outputInstructions.map((out) =>
          universalElementToWorkspace(out)
        );

        return {
          id: rung.id,
          number: typeof rung.rungNumber === 'number' ? rung.rungNumber : idx,
          title: rung.label || `Rung ${idx + 1}`,
          comment: rung.comment || '',
          inputNodes,
          outputs,
        } satisfies WorkspaceLadderRung;
      }),
    })),
  }));

  const fallbackModel =
    manufacturer === 'mitsubishi'
      ? 'MELSEC iQ-F FX5U-32MR/ES'
      : manufacturer === 'siemens'
        ? 'SIMATIC S7-1200 CPU 1214C'
        : project.plcModel || 'Universal Controller';

  return {
    id: project.id,
    name: project.name,
    description: project.description || existingWorkspace?.description || '',
    manufacturer,
    plcModel: project.plcModel || fallbackModel,
    firmware: project.firmwareVersion || existingWorkspace?.firmware || '1.0.0',
    version: existingWorkspace?.version || '1.0.0',
    createdAt: existingWorkspace?.createdAt || project.createdAt,
    updatedAt: project.updatedAt,
    programs,
    symbols: [...symbolMap.values()],
    history: existingWorkspace?.history ?? [],
  };
}

export function normalizeUniversalManufacturer(id?: string): ManufacturerIdentifier {
  if (
    id === 'mitsubishi' ||
    id === 'siemens' ||
    id === 'rockwell' ||
    id === 'omron' ||
    id === 'schneider'
  ) {
    return id;
  }
  return 'universal';
}
