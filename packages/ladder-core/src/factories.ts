import type {
  DeviceFamily,
  DeviceReference,
  InstructionOperand,
  LadderBranch,
  LadderNetwork,
  LadderRung,
  ManufacturerIdentifier,
  ManufacturerMetadata,
  PLCProgram,
  PLCProject,
  ProgramTask,
  ProjectSettings,
  UniversalCoilElement,
  UniversalCoilVariant,
  UniversalContactElement,
  UniversalContactVariant,
  UniversalDataType,
  UniversalInstructionCategory,
  UniversalInstructionElement,
  UniversalLadderElement,
} from '../../shared-types/src/index.ts';

let idCounter = 0;

export function generateStableId(prefix: string): string {
  idCounter += 1;
  const seq = String(idCounter).padStart(4, '0');
  const stamp = Date.now().toString(36);
  return `${prefix}_${stamp}_${seq}`;
}

export function resetIdCounterForTesting(): void {
  idCounter = 0;
}

export interface CreateDeviceReferenceInput {
  manufacturer?: ManufacturerIdentifier;
  deviceFamily: DeviceFamily;
  address: string;
  dataType?: UniversalDataType;
  symbol?: string;
  description?: string;
  metadata?: Record<string, string | number | boolean>;
}

export function createDeviceReference(input: CreateDeviceReferenceInput): DeviceReference {
  const defaultType: UniversalDataType =
    input.deviceFamily === 'TIMER'
      ? 'TIME'
      : input.deviceFamily === 'COUNTER' ||
          input.deviceFamily === 'DATA_REGISTER' ||
          input.deviceFamily === 'CONSTANT'
        ? 'INT'
        : 'BOOL';

  return {
    manufacturer: input.manufacturer ?? 'universal',
    deviceFamily: input.deviceFamily,
    address: input.address.trim(),
    dataType: input.dataType ?? defaultType,
    symbol: input.symbol?.trim() || undefined,
    description: input.description?.trim() || undefined,
    metadata: input.metadata ? { ...input.metadata } : undefined,
  };
}

export interface CreateContactInput {
  id?: string;
  contactType?: UniversalContactVariant;
  device: DeviceReference;
  symbol?: string;
  comment?: string;
  sequencePosition?: number;
  manufacturerMetadata?: ManufacturerMetadata;
}

export function createContact(input: CreateContactInput): UniversalContactElement {
  return {
    id: input.id ?? generateStableId('ct'),
    kind: 'contact',
    contactType: input.contactType ?? 'NO',
    device: input.device,
    symbol: input.symbol ?? input.device.symbol,
    comment: input.comment,
    sequencePosition: input.sequencePosition ?? 0,
    manufacturerMetadata: input.manufacturerMetadata,
  };
}

export interface CreateCoilInput {
  id?: string;
  coilType?: UniversalCoilVariant;
  device: DeviceReference;
  symbol?: string;
  comment?: string;
  sequencePosition?: number;
  manufacturerMetadata?: ManufacturerMetadata;
}

export function createCoil(input: CreateCoilInput): UniversalCoilElement {
  return {
    id: input.id ?? generateStableId('cl'),
    kind: 'coil',
    coilType: input.coilType ?? 'NORMAL',
    device: input.device,
    symbol: input.symbol ?? input.device.symbol,
    comment: input.comment,
    sequencePosition: input.sequencePosition ?? 0,
    manufacturerMetadata: input.manufacturerMetadata,
  };
}

export interface CreateInstructionInput {
  id?: string;
  category: UniversalInstructionCategory;
  opcode: string;
  device: DeviceReference;
  operands: InstructionOperand[];
  symbol?: string;
  comment?: string;
  sequencePosition?: number;
  manufacturerMetadata?: ManufacturerMetadata;
}

export function createInstruction(input: CreateInstructionInput): UniversalInstructionElement {
  return {
    id: input.id ?? generateStableId('inst'),
    kind: 'instruction',
    category: input.category,
    opcode: input.opcode.trim().toUpperCase(),
    device: input.device,
    operands: input.operands.map((op) => ({ ...op })),
    symbol: input.symbol ?? input.device.symbol,
    comment: input.comment,
    sequencePosition: input.sequencePosition ?? 0,
    manufacturerMetadata: input.manufacturerMetadata,
  };
}

export interface CreateBranchInput {
  id?: string;
  parentBranchId?: string;
  splitFromNodeId: string;
  mergeToNodeId: string;
  elementIds?: string[];
  nestedBranchIds?: string[];
  comment?: string;
}

export function createBranch(input: CreateBranchInput): LadderBranch {
  return {
    id: input.id ?? generateStableId('br'),
    parentBranchId: input.parentBranchId,
    splitFromNodeId: input.splitFromNodeId,
    mergeToNodeId: input.mergeToNodeId,
    elementIds: [...(input.elementIds ?? [])],
    nestedBranchIds: [...(input.nestedBranchIds ?? [])],
    comment: input.comment,
  };
}

export interface CreateRungInput {
  id?: string;
  rungNumber: number;
  label?: string;
  comment?: string;
  enabled?: boolean;
  mainElements?: UniversalLadderElement[];
  outputInstructions?: Array<UniversalCoilElement | UniversalInstructionElement>;
}

export function createRung(input: CreateRungInput): LadderRung {
  const id = input.id ?? generateStableId('rung');
  const leftRailNodeId = `${id}_rail_left`;
  const rightRailNodeId = `${id}_rail_right`;

  const mainElements = (input.mainElements ?? []).map((el, idx) => ({
    ...el,
    sequencePosition: idx,
  }));
  const outputs = (input.outputInstructions ?? []).map((el, idx) => ({
    ...el,
    sequencePosition: mainElements.length + idx,
  }));

  const allElements: UniversalLadderElement[] = [...mainElements, ...outputs];
  const nodes: LadderRung['connectivity']['nodes'] = [
    { id: leftRailNodeId, nodeKind: 'LEFT_POWER_RAIL' },
    { id: rightRailNodeId, nodeKind: 'RIGHT_POWER_RAIL' },
  ];
  const connections: LadderRung['connectivity']['connections'] = [];

  // Build explicit series electrical connections for mainPath -> outputs -> right rail
  let prevNodeId = leftRailNodeId;
  for (const el of mainElements) {
    const nodeId = `node_${el.id}`;
    nodes.push({ id: nodeId, nodeKind: 'ELEMENT', elementId: el.id });
    connections.push({
      id: generateStableId('conn'),
      fromNodeId: prevNodeId,
      toNodeId: nodeId,
    });
    prevNodeId = nodeId;
  }

  for (const outEl of outputs) {
    const outNodeId = `node_${outEl.id}`;
    nodes.push({ id: outNodeId, nodeKind: 'ELEMENT', elementId: outEl.id });
    connections.push({
      id: generateStableId('conn'),
      fromNodeId: prevNodeId,
      toNodeId: outNodeId,
    });
    connections.push({
      id: generateStableId('conn'),
      fromNodeId: outNodeId,
      toNodeId: rightRailNodeId,
    });
  }

  return {
    id,
    rungNumber: input.rungNumber,
    label: input.label ?? `Rung ${input.rungNumber}`,
    comment: input.comment ?? '',
    enabled: input.enabled ?? true,
    mainPath: {
      id: `${id}_main`,
      elementIds: mainElements.map((e) => e.id),
    },
    branches: [],
    outputInstructions: outputs,
    elements: allElements,
    connectivity: {
      leftRailNodeId,
      rightRailNodeId,
      nodes,
      connections,
    },
  };
}

export interface CreateNetworkInput {
  id?: string;
  name: string;
  description?: string;
  executionOrder?: number;
  rungs?: LadderRung[];
}

export function createNetwork(input: CreateNetworkInput): LadderNetwork {
  return {
    id: input.id ?? generateStableId('net'),
    name: input.name.trim(),
    description: input.description ?? '',
    executionOrder: input.executionOrder ?? 0,
    rungs: [...(input.rungs ?? [])],
  };
}

export interface CreateProgramInput {
  id?: string;
  name: string;
  description?: string;
  executionOrder?: number;
  tasks?: ProgramTask[];
  networks?: LadderNetwork[];
}

export function createProgram(input: CreateProgramInput): PLCProgram {
  const defaultTask: ProgramTask = {
    id: generateStableId('task'),
    name: 'MAIN_CYCLIC',
    taskType: 'CYCLIC',
    intervalMs: 10,
    priority: 1,
  };

  return {
    id: input.id ?? generateStableId('prog'),
    name: input.name.trim(),
    description: input.description ?? '',
    executionOrder: input.executionOrder ?? 0,
    tasks: input.tasks && input.tasks.length > 0 ? [...input.tasks] : [defaultTask],
    networks: [...(input.networks ?? [])],
  };
}

export interface CreateProjectInput {
  id?: string;
  name: string;
  description?: string;
  manufacturer?: ManufacturerIdentifier;
  plcModel?: string;
  firmwareVersion?: string;
  programs?: PLCProgram[];
  projectSettings?: Partial<ProjectSettings>;
  metadata?: Record<string, unknown>;
}

export function createProject(input: CreateProjectInput): PLCProject {
  const now = new Date().toISOString();
  return {
    id: input.id ?? generateStableId('proj'),
    name: input.name.trim(),
    description: input.description ?? '',
    manufacturer: input.manufacturer ?? 'universal',
    plcModel: input.plcModel ?? 'GENERIC_IEC_61131_3',
    firmwareVersion: input.firmwareVersion ?? '1.0.0',
    createdAt: now,
    updatedAt: now,
    programs: [...(input.programs ?? [])],
    projectSettings: {
      scanCycleWatchdogMs: input.projectSettings?.scanCycleWatchdogMs ?? 200,
      strictStructuralValidation: input.projectSettings?.strictStructuralValidation ?? true,
      defaultTimebaseMs: input.projectSettings?.defaultTimebaseMs ?? 100,
      educationalSafetyBanner: input.projectSettings?.educationalSafetyBanner,
      customProperties: input.projectSettings?.customProperties,
    },
    ...(input.metadata ? { metadata: input.metadata } : {}),
  };
}
