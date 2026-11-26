import type {
  DeviceFamily,
  ManufacturerIdentifier as ManufacturerId,
  PLCProject,
  StructuralValidationResult,
  UniversalCoilVariant,
  UniversalContactVariant,
  UniversalDataType,
  UniversalInstructionCategory,
} from '../../../../../packages/shared-types/src/index.ts';
import type {
  FX5UValidationResult,
  GXWorks3CompatibilityReport,
  MitsubishiProgramIR,
} from '../../../../../manufacturers/mitsubishi/index.ts';

export type AIProviderId = 'gemini' | 'openai' | 'groq';

export interface ProviderDescriptor {
  id: AIProviderId;
  name: string;
  defaultModel: string;
  configured: boolean;
  envVarName: string;
  supportsStructuredJson: boolean;
  supportsVoiceTranscription: boolean;
  statusMessage: string;
}

export interface SchemaValidationError {
  path: string;
  message: string;
}

export type SchemaParseResult<T> =
  | { ok: true; data: T }
  | { ok: false; errors: SchemaValidationError[] };

// ---------------- Requirement Analysis Schema ----------------

export interface ExtractedIOItem {
  id: string;
  symbol: string;
  description: string;
  ioType: 'INPUT' | 'OUTPUT' | 'INTERNAL_RELAY' | 'TIMER' | 'COUNTER' | 'DATA_REGISTER';
  deviceFamily: DeviceFamily;
  dataType: UniversalDataType;
  suggestedAddress: string;
  illustrativeOnly: boolean;
  polarityNote?: string;
}

export interface ClarificationQuestion {
  id: string;
  category:
    | 'WIRING_POLARITY'
    | 'SAFETY_INTERLOCK'
    | 'POWER_RECOVERY'
    | 'OPERATING_MODE'
    | 'SENSOR_CONFLICT'
    | 'TIMING_COUNT'
    | 'GENERAL';
  question: string;
  whyItMatters: string;
  required: boolean;
  suggestedOptions: string[];
  answer?: string;
  answeredAt?: string;
}

export interface RequirementAnalysis {
  projectName: string;
  machineDescription: string;
  automationObjective: string;
  operatingSequence: string[];
  inputs: ExtractedIOItem[];
  outputs: ExtractedIOItem[];
  internalRelays: ExtractedIOItem[];
  timers: Array<{ symbol: string; description: string; preset?: string; timeBase?: string }>;
  counters: Array<{ symbol: string; description: string; preset?: string }>;
  comparisons: string[];
  arithmeticOperations: string[];
  interlocks: string[];
  operatingModes: string[];
  resetConditions: string[];
  faultConditions: string[];
  safetyConsiderations: string[];
  missingInformation: string[];
  assumptions: string[];
  clarificationQuestions: ClarificationQuestion[];
  readyForGeneration: boolean;
  educationalDisclaimer: string;
}

// ---------------- Structured Ladder Blueprint Schema ----------------

export interface BlueprintContactNode {
  kind: 'contact';
  contactType: UniversalContactVariant;
  address: string;
  symbol: string;
  comment?: string;
}

export interface BlueprintCompareNode {
  kind: 'compare';
  opcode: string;
  leftAddress: string;
  rightAddress: string;
  symbol?: string;
  comment?: string;
}

export interface BlueprintParallelGroup {
  kind: 'parallel';
  branches: Array<Array<BlueprintContactNode | BlueprintCompareNode>>;
  comment?: string;
}

export type BlueprintInputStep =
  | BlueprintContactNode
  | BlueprintCompareNode
  | BlueprintParallelGroup;

export interface BlueprintCoilOutput {
  kind: 'coil';
  coilType: UniversalCoilVariant;
  address: string;
  symbol: string;
  comment?: string;
}

export interface BlueprintInstructionOutput {
  kind: 'instruction';
  category: UniversalInstructionCategory;
  opcode: string;
  targetAddress: string;
  symbol: string;
  operands: Array<{
    name: string;
    direction: 'IN' | 'OUT' | 'IN_OUT';
    address: string;
    dataType?: UniversalDataType;
  }>;
  comment?: string;
}

export type BlueprintOutputStep = BlueprintCoilOutput | BlueprintInstructionOutput;

export interface BlueprintRung {
  rungNumber: number;
  label: string;
  comment: string;
  inputSteps: BlueprintInputStep[];
  outputs: BlueprintOutputStep[];
}

export interface StructuredLadderBlueprint {
  projectName: string;
  description: string;
  programName: string;
  networkName: string;
  manufacturer: ManufacturerId;
  plcModel: string;
  assumptions: string[];
  safetyNotes: string[];
  unsupportedRequestedFeatures: string[];
  rungs: BlueprintRung[];
}

// ---------------- Generation Preview & Validation Output ----------------

export interface IOValidationIssue {
  itemId?: string;
  symbol?: string;
  address?: string;
  severity: 'error' | 'warning';
  code: string;
  message: string;
  suggestion: string;
}

export interface GenerationPreviewResponse {
  generationId: string;
  generatedAt: string;
  providerUsed: AIProviderId;
  modelUsed: string;
  requirementSummary: string;
  operatingSequence: string[];
  ioTable: ExtractedIOItem[];
  assumptions: string[];
  safetyNotes: string[];
  clarificationStatus: {
    totalQuestions: number;
    answeredQuestions: number;
    unansweredRequired: number;
  };
  rungCount: number;
  manufacturer: ManufacturerId;
  plcModel: string;
  unsupportedFeatures: string[];
  project: PLCProject;
  structuralValidation: StructuralValidationResult;
  mitsubishiValidation?: FX5UValidationResult;
  mitsubishiIR?: MitsubishiProgramIR;
  mitsubishiILText?: string;
  compatibilityReport?: GXWorks3CompatibilityReport;
  manufacturerValidationErrorCount?: number;
  manufacturerValidationWarningCount?: number;
  manufacturerValidationMessages?: Array<{
    code: string;
    severity: 'error' | 'warning' | 'info';
    message: string;
    suggestion?: string;
  }>;
  canImport: boolean;
  blockingReasons: string[];
  educationalDisclaimer: string;
}

// ---------------- Editor Assistant Schemas ----------------

export interface RungExplanationResponse {
  rungId: string;
  rungNumber: number;
  summary: string;
  stepByStepLogic: string[];
  devicesReferenced: Array<{ address: string; symbol?: string; role: string }>;
  potentialIssues: string[];
  safetyReminders: string[];
  providerUsed: AIProviderId;
  modelUsed: string;
}

export type ProposedEditOperation =
  | {
      type: 'INSERT_CONTACT';
      rungId: string;
      contactType: UniversalContactVariant;
      address: string;
      symbol: string;
      comment?: string;
      position: 'before_output' | 'start' | 'end';
    }
  | {
      type: 'INSERT_COIL';
      rungId: string;
      coilType: UniversalCoilVariant;
      address: string;
      symbol: string;
      comment?: string;
    }
  | {
      type: 'INSERT_TIMER';
      rungId: string;
      timerAddress: string;
      presetAddress: string;
      symbol: string;
      comment?: string;
    }
  | {
      type: 'ADD_PARALLEL_BRANCH';
      rungId: string;
      anchorElementId?: string;
      contactType: UniversalContactVariant;
      address: string;
      symbol: string;
      comment?: string;
    }
  | {
      type: 'UPDATE_ADDRESS';
      elementId: string;
      newAddress: string;
      newSymbol?: string;
      comment?: string;
    }
  | {
      type: 'APPEND_RUNG';
      rung: BlueprintRung;
    };

export interface AIEditProposalResponse {
  proposalId: string;
  command: string;
  summary: string;
  changeDescriptions: string[];
  assumptions: string[];
  safetyWarnings: string[];
  operations: ProposedEditOperation[];
  previewProject: PLCProject;
  structuralValidation: StructuralValidationResult;
  mitsubishiValidation?: FX5UValidationResult;
  canApply: boolean;
  blockingReasons: string[];
  providerUsed: AIProviderId;
  modelUsed: string;
}

// ---------------- Request Validators (Strict Pydantic-Equivalent Runtime Checks) ----------------

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asNonEmptyString(v: unknown, maxLen = 8000): string | null {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  return trimmed;
}

export interface AnalyzeRequirementRequest {
  requirement: string;
  manufacturer: ManufacturerId;
  plcModel: string;
  provider?: AIProviderId;
  projectId?: string;
  previousAnswers?: Array<{ questionId: string; question: string; answer: string }>;
}

const VALID_MANUFACTURERS: ManufacturerId[] = [
  'universal',
  'mitsubishi',
  'siemens',
  'rockwell',
  'omron',
  'schneider',
  'delta',
  'ls-electric',
  'keyence',
  'panasonic',
  'abb',
  'beckhoff',
  'phoenix-contact',
  'wago',
];

function defaultPlcModelForManufacturer(mfg: ManufacturerId): string {
  switch (mfg) {
    case 'mitsubishi':
      return 'FX5U-32MR/ES';
    case 'siemens':
      return 'CPU 1214C DC/DC/RLY';
    case 'rockwell':
      return '5069-L306ER';
    case 'omron':
      return 'NX1P2-9024DT';
    case 'schneider':
      return 'TM241CE24R';
    default:
      return 'Universal IEC 61131-3';
  }
}

export function parseAnalyzeRequirementRequest(
  body: unknown
): SchemaParseResult<AnalyzeRequirementRequest> {
  const errors: SchemaValidationError[] = [];
  if (!isRecord(body)) {
    return { ok: false, errors: [{ path: 'body', message: 'Request body must be a JSON object.' }] };
  }
  const requirement = asNonEmptyString(body.requirement, 10000);
  if (!requirement) {
    errors.push({
      path: 'requirement',
      message: 'Requirement description is required and must be under 10,000 characters.',
    });
  }
  const manufacturerRaw = typeof body.manufacturer === 'string' ? body.manufacturer : 'mitsubishi';
  const manufacturer = VALID_MANUFACTURERS.includes(manufacturerRaw as ManufacturerId)
    ? (manufacturerRaw as ManufacturerId)
    : 'mitsubishi';

  const plcModel =
    typeof body.plcModel === 'string' && body.plcModel.trim()
      ? body.plcModel.trim().slice(0, 80)
      : defaultPlcModelForManufacturer(manufacturer);

  const provider =
    body.provider === 'gemini' || body.provider === 'openai' || body.provider === 'groq'
      ? body.provider
      : undefined;

  const previousAnswers: Array<{ questionId: string; question: string; answer: string }> = [];
  if (Array.isArray(body.previousAnswers)) {
    for (const item of body.previousAnswers.slice(0, 30)) {
      if (
        isRecord(item) &&
        typeof item.questionId === 'string' &&
        typeof item.question === 'string' &&
        typeof item.answer === 'string' &&
        item.answer.trim()
      ) {
        previousAnswers.push({
          questionId: item.questionId.slice(0, 80),
          question: item.question.slice(0, 500),
          answer: item.answer.trim().slice(0, 1000),
        });
      }
    }
  }

  if (errors.length > 0 || !requirement) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    data: {
      requirement,
      manufacturer,
      plcModel,
      provider,
      projectId: typeof body.projectId === 'string' ? body.projectId.slice(0, 100) : undefined,
      previousAnswers,
    },
  };
}

export interface GenerateLadderRequest {
  requirement: string;
  manufacturer: ManufacturerId;
  plcModel: string;
  provider?: AIProviderId;
  analysis?: RequirementAnalysis;
  ioTable: ExtractedIOItem[];
  ioConfirmed: boolean;
  clarifications: Array<{ questionId: string; question: string; answer: string; required?: boolean }>;
  allowUnansweredOptional?: boolean;
}

export function parseGenerateLadderRequest(
  body: unknown
): SchemaParseResult<GenerateLadderRequest> {
  const errors: SchemaValidationError[] = [];
  if (!isRecord(body)) {
    return { ok: false, errors: [{ path: 'body', message: 'Request body must be a JSON object.' }] };
  }
  const requirement = asNonEmptyString(body.requirement, 10000);
  if (!requirement) {
    errors.push({ path: 'requirement', message: 'Requirement text is required.' });
  }
  const manufacturer: ManufacturerId =
    typeof body.manufacturer === 'string' &&
    VALID_MANUFACTURERS.includes(body.manufacturer as ManufacturerId)
      ? (body.manufacturer as ManufacturerId)
      : 'mitsubishi';

  const plcModel =
    typeof body.plcModel === 'string' && body.plcModel.trim()
      ? body.plcModel.trim().slice(0, 80)
      : defaultPlcModelForManufacturer(manufacturer);

  if (!Array.isArray(body.ioTable) || body.ioTable.length === 0) {
    errors.push({
      path: 'ioTable',
      message: 'At least one confirmed I/O assignment is required before generating ladder logic.',
    });
  }

  if (body.ioConfirmed !== true) {
    errors.push({
      path: 'ioConfirmed',
      message: 'User must explicitly confirm I/O assignments before ladder generation.',
    });
  }

  const ioTable: ExtractedIOItem[] = [];
  if (Array.isArray(body.ioTable)) {
    for (let i = 0; i < Math.min(body.ioTable.length, 100); i++) {
      const row = body.ioTable[i];
      if (!isRecord(row)) continue;
      const symbol = typeof row.symbol === 'string' ? row.symbol.trim().slice(0, 40) : '';
      const address = typeof row.suggestedAddress === 'string' ? row.suggestedAddress.trim().slice(0, 32) : '';
      if (!symbol || !address) {
        errors.push({
          path: `ioTable[${i}]`,
          message: `I/O row ${i + 1} must specify both a symbol and a device address.`,
        });
        continue;
      }
      ioTable.push({
        id: typeof row.id === 'string' ? row.id : `io_${i + 1}`,
        symbol,
        description:
          typeof row.description === 'string' ? row.description.trim().slice(0, 200) : symbol,
        ioType:
          row.ioType === 'INPUT' ||
          row.ioType === 'OUTPUT' ||
          row.ioType === 'INTERNAL_RELAY' ||
          row.ioType === 'TIMER' ||
          row.ioType === 'COUNTER' ||
          row.ioType === 'DATA_REGISTER'
            ? row.ioType
            : 'INPUT',
        deviceFamily: (typeof row.deviceFamily === 'string'
          ? row.deviceFamily
          : 'INPUT') as DeviceFamily,
        dataType: (typeof row.dataType === 'string' ? row.dataType : 'BOOL') as UniversalDataType,
        suggestedAddress: address,
        illustrativeOnly: row.illustrativeOnly !== false,
        polarityNote: typeof row.polarityNote === 'string' ? row.polarityNote.slice(0, 120) : undefined,
      });
    }
  }

  const clarifications: GenerateLadderRequest['clarifications'] = [];
  if (Array.isArray(body.clarifications)) {
    for (const q of body.clarifications.slice(0, 30)) {
      if (isRecord(q) && typeof q.question === 'string') {
        clarifications.push({
          questionId: typeof q.questionId === 'string' ? q.questionId : `q_${clarifications.length}`,
          question: q.question.slice(0, 400),
          answer: typeof q.answer === 'string' ? q.answer.trim().slice(0, 1000) : '',
          required: Boolean(q.required),
        });
      }
    }
  }

  if (errors.length > 0 || !requirement) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    data: {
      requirement,
      manufacturer,
      plcModel,
      provider:
        body.provider === 'gemini' || body.provider === 'openai' || body.provider === 'groq'
          ? body.provider
          : undefined,
      analysis: isRecord(body.analysis) ? (body.analysis as unknown as RequirementAnalysis) : undefined,
      ioTable,
      ioConfirmed: true,
      clarifications,
      allowUnansweredOptional: body.allowUnansweredOptional !== false,
    },
  };
}

export interface ExplainRungRequest {
  project: PLCProject;
  rungId: string;
  provider?: AIProviderId;
}

export function parseExplainRungRequest(body: unknown): SchemaParseResult<ExplainRungRequest> {
  if (!isRecord(body)) {
    return { ok: false, errors: [{ path: 'body', message: 'Request body must be a JSON object.' }] };
  }
  if (!isRecord(body.project) || !Array.isArray(body.project.programs)) {
    return { ok: false, errors: [{ path: 'project', message: 'Valid structured PLCProject is required.' }] };
  }
  const rungId = asNonEmptyString(body.rungId, 120);
  if (!rungId) {
    return { ok: false, errors: [{ path: 'rungId', message: 'Target rungId is required.' }] };
  }
  return {
    ok: true,
    data: {
      project: body.project as unknown as PLCProject,
      rungId,
      provider:
        body.provider === 'gemini' || body.provider === 'openai' || body.provider === 'groq'
          ? body.provider
          : undefined,
    },
  };
}

export interface SuggestEditRequest {
  project: PLCProject;
  command: string;
  selectedRungId?: string | null;
  selectedElementId?: string | null;
  provider?: AIProviderId;
}

export function parseSuggestEditRequest(body: unknown): SchemaParseResult<SuggestEditRequest> {
  const errors: SchemaValidationError[] = [];
  if (!isRecord(body)) {
    return { ok: false, errors: [{ path: 'body', message: 'Request body must be a JSON object.' }] };
  }
  if (!isRecord(body.project) || !Array.isArray(body.project.programs)) {
    errors.push({ path: 'project', message: 'Valid structured PLCProject is required.' });
  }
  const command = asNonEmptyString(body.command, 2000);
  if (!command) {
    errors.push({ path: 'command', message: 'Engineering edit instruction is required.' });
  }
  if (errors.length > 0 || !command) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    data: {
      project: body.project as unknown as PLCProject,
      command,
      selectedRungId: typeof body.selectedRungId === 'string' ? body.selectedRungId : null,
      selectedElementId: typeof body.selectedElementId === 'string' ? body.selectedElementId : null,
      provider:
        body.provider === 'gemini' || body.provider === 'openai' || body.provider === 'groq'
          ? body.provider
          : undefined,
    },
  };
}

export interface ValidateGenerationRequest {
  project: PLCProject;
  ioTable?: ExtractedIOItem[];
}

export function parseValidateGenerationRequest(
  body: unknown
): SchemaParseResult<ValidateGenerationRequest> {
  if (!isRecord(body) || !isRecord(body.project) || !Array.isArray(body.project.programs)) {
    return {
      ok: false,
      errors: [{ path: 'project', message: 'Valid structured PLCProject is required.' }],
    };
  }
  return {
    ok: true,
    data: {
      project: body.project as unknown as PLCProject,
      ioTable: Array.isArray(body.ioTable) ? (body.ioTable as ExtractedIOItem[]) : undefined,
    },
  };
}

export function parseStructuredJsonSafely<T>(rawText: string): { ok: true; data: T } | { ok: false; error: string } {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) {
    return { ok: false, error: 'AI provider returned an empty response.' };
  }
  try {
    return { ok: true, data: JSON.parse(cleaned) as T };
  } catch (err) {
    // Attempt to locate outermost JSON object
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return { ok: true, data: JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T };
      } catch {
        // fall through
      }
    }
    return {
      ok: false,
      error: `Failed to parse structured JSON from AI response: ${(err as Error).message}`,
    };
  }
}
