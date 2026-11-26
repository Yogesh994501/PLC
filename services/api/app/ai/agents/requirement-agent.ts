import type { DeviceFamily, ManufacturerIdentifier as ManufacturerId, UniversalDataType } from '../../../../../packages/shared-types/src/index.ts';
import type { AIProviderAdapter } from '../providers/types.ts';
import { AIProviderError } from '../providers/types.ts';
import { buildRequirementAnalysisPrompt } from '../prompts/index.ts';
import {
  enforceClarificationSafetyChecks,
  MANDATORY_AI_SAFETY_DISCLAIMER,
  validateIOAssignments,
} from '../safety/index.ts';
import {
  parseStructuredJsonSafely,
  type ClarificationQuestion,
  type ExtractedIOItem,
  type IOValidationIssue,
  type RequirementAnalysis,
} from '../schemas/index.ts';

function normalizeIOArray(
  rawList: unknown,
  defaultType: ExtractedIOItem['ioType'],
  defaultFamily: DeviceFamily,
  defaultDataType: UniversalDataType
): ExtractedIOItem[] {
  if (!Array.isArray(rawList)) return [];
  const out: ExtractedIOItem[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const r = rawList[i] as Record<string, unknown> | null;
    if (!r || typeof r !== 'object') continue;
    const symbol = typeof r.symbol === 'string' && r.symbol.trim()
      ? r.symbol.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 24)
      : `${defaultType}_${i + 1}`;
    const addr = typeof r.suggestedAddress === 'string' && r.suggestedAddress.trim()
      ? r.suggestedAddress.trim().toUpperCase()
      : '';
    if (!addr) continue;
    out.push({
      id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `io_${defaultType.toLowerCase()}_${i + 1}`,
      symbol,
      description: typeof r.description === 'string' && r.description.trim() ? r.description.trim() : symbol,
      ioType:
        r.ioType === 'INPUT' ||
        r.ioType === 'OUTPUT' ||
        r.ioType === 'INTERNAL_RELAY' ||
        r.ioType === 'TIMER' ||
        r.ioType === 'COUNTER' ||
        r.ioType === 'DATA_REGISTER'
          ? r.ioType
          : defaultType,
      deviceFamily: (typeof r.deviceFamily === 'string' ? r.deviceFamily : defaultFamily) as DeviceFamily,
      dataType: (typeof r.dataType === 'string' ? r.dataType : defaultDataType) as UniversalDataType,
      suggestedAddress: addr,
      illustrativeOnly: true,
      polarityNote: typeof r.polarityNote === 'string' ? r.polarityNote : undefined,
    });
  }
  return out;
}

function normalizeStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((s) => s.trim());
}

function normalizeQuestions(v: unknown, answeredMap: Map<string, string>): ClarificationQuestion[] {
  if (!Array.isArray(v)) return [];
  const validCategories: ClarificationQuestion['category'][] = [
    'WIRING_POLARITY',
    'SAFETY_INTERLOCK',
    'POWER_RECOVERY',
    'OPERATING_MODE',
    'SENSOR_CONFLICT',
    'TIMING_COUNT',
    'GENERAL',
  ];
  const out: ClarificationQuestion[] = [];
  for (let i = 0; i < v.length; i++) {
    const q = v[i] as Record<string, unknown> | null;
    if (!q || typeof q !== 'object' || typeof q.question !== 'string' || !q.question.trim()) {
      continue;
    }
    const id = typeof q.id === 'string' && q.id.trim() ? q.id.trim() : `q_${i + 1}`;
    const cat = validCategories.includes(q.category as ClarificationQuestion['category'])
      ? (q.category as ClarificationQuestion['category'])
      : 'GENERAL';
    const prevAnswer = answeredMap.get(id);
    out.push({
      id,
      category: cat,
      question: q.question.trim(),
      whyItMatters:
        typeof q.whyItMatters === 'string' && q.whyItMatters.trim()
          ? q.whyItMatters.trim()
          : 'Important engineering parameter required for safe, unambiguous ladder logic.',
      required: Boolean(q.required),
      suggestedOptions: normalizeStringArray(q.suggestedOptions),
      answer: prevAnswer,
      answeredAt: prevAnswer ? new Date().toISOString() : undefined,
    });
  }
  return out;
}

export interface RequirementAnalysisAgentResult {
  analysis: RequirementAnalysis;
  ioTable: ExtractedIOItem[];
  ioValidationIssues: IOValidationIssue[];
  providerUsed: AIProviderAdapter['id'];
  modelUsed: string;
}

/**
 * Analyzes a natural-language automation requirement into structured engineering data,
 * extracts illustrative I/O assignments, and enforces mandatory engineering clarifications.
 */
export async function runRequirementAnalysisAgent(
  provider: AIProviderAdapter,
  params: {
    requirement: string;
    manufacturer: ManufacturerId;
    plcModel: string;
    previousAnswers?: Array<{ questionId: string; question: string; answer: string }>;
  }
): Promise<RequirementAnalysisAgentResult> {
  const prompt = buildRequirementAnalysisPrompt(params);
  const rawResult = await provider.generateStructuredJson({
    systemInstruction: prompt.systemInstruction,
    userPrompt: prompt.userPrompt,
  });

  const parsed = parseStructuredJsonSafely<Record<string, unknown>>(rawResult.text);
  if (!parsed.ok) {
    throw new AIProviderError(
      provider.id,
      'INVALID_JSON_OUTPUT',
      `Requirement analysis returned invalid JSON: ${parsed.error}`,
      502,
      true
    );
  }

  const d = parsed.data;
  const answeredMap = new Map<string, string>();
  for (const a of params.previousAnswers ?? []) {
    if (a.answer.trim()) answeredMap.set(a.questionId, a.answer.trim());
  }

  const inputs = normalizeIOArray(d.inputs, 'INPUT', 'INPUT', 'BOOL');
  const outputs = normalizeIOArray(d.outputs, 'OUTPUT', 'OUTPUT', 'BOOL');
  const internalRelays = normalizeIOArray(d.internalRelays, 'INTERNAL_RELAY', 'INTERNAL_RELAY', 'BOOL');

  const timers = Array.isArray(d.timers)
    ? d.timers
        .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
        .map((t, idx) => ({
          symbol: typeof t.symbol === 'string' ? t.symbol.trim().toUpperCase() : `T${idx}`,
          description: typeof t.description === 'string' ? t.description.trim() : 'Timer',
          preset: typeof t.preset === 'string' ? t.preset.trim() : undefined,
          timeBase: typeof t.timeBase === 'string' ? t.timeBase.trim() : '100ms',
        }))
    : [];

  const counters = Array.isArray(d.counters)
    ? d.counters
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .map((c, idx) => ({
          symbol: typeof c.symbol === 'string' ? c.symbol.trim().toUpperCase() : `C${idx}`,
          description: typeof c.description === 'string' ? c.description.trim() : 'Counter',
          preset: typeof c.preset === 'string' ? c.preset.trim() : undefined,
        }))
    : [];

  const baseAnalysis: RequirementAnalysis = {
    projectName:
      typeof d.projectName === 'string' && d.projectName.trim()
        ? d.projectName.trim().slice(0, 100)
        : 'AI Generated PLC Project',
    machineDescription:
      typeof d.machineDescription === 'string' && d.machineDescription.trim()
        ? d.machineDescription.trim()
        : params.requirement,
    automationObjective:
      typeof d.automationObjective === 'string' && d.automationObjective.trim()
        ? d.automationObjective.trim()
        : 'Automate the described industrial process safely and deterministically.',
    operatingSequence: normalizeStringArray(d.operatingSequence),
    inputs,
    outputs,
    internalRelays,
    timers,
    counters,
    comparisons: normalizeStringArray(d.comparisons),
    arithmeticOperations: normalizeStringArray(d.arithmeticOperations),
    interlocks: normalizeStringArray(d.interlocks),
    operatingModes: normalizeStringArray(d.operatingModes),
    resetConditions: normalizeStringArray(d.resetConditions),
    faultConditions: normalizeStringArray(d.faultConditions),
    safetyConsiderations: normalizeStringArray(d.safetyConsiderations),
    missingInformation: normalizeStringArray(d.missingInformation),
    assumptions: normalizeStringArray(d.assumptions),
    clarificationQuestions: normalizeQuestions(d.clarificationQuestions, answeredMap),
    readyForGeneration: Boolean(d.readyForGeneration),
    educationalDisclaimer: MANDATORY_AI_SAFETY_DISCLAIMER,
  };

  // Enforce deterministic engineering safety & missing-info guardrails
  const enforced = enforceClarificationSafetyChecks(
    params.requirement,
    baseAnalysis,
    new Set(answeredMap.keys())
  );

  // Combine extracted I/O table (including timers & counters as editable device rows)
  const defaultTimerAddr = (idx: number) =>
    params.manufacturer === 'mitsubishi'
      ? `T${idx}`
      : params.manufacturer === 'rockwell'
        ? `Tmr_${idx}`
        : params.manufacturer === 'siemens'
          ? `TON_DB${idx}`
          : `SYM_T${idx}`;
  const defaultCounterAddr = (idx: number) =>
    params.manufacturer === 'mitsubishi'
      ? `C${idx}`
      : params.manufacturer === 'rockwell'
        ? `Cnt_${idx}`
        : params.manufacturer === 'siemens'
          ? `CTU_DB${idx}`
          : `SYM_C${idx}`;

  const timerRows: ExtractedIOItem[] = enforced.timers.map((t, idx) => ({
    id: `io_timer_${idx + 1}`,
    symbol: t.symbol,
    description: `${t.description}${t.preset ? ` (Preset ${t.preset})` : ''}`,
    ioType: 'TIMER',
    deviceFamily: 'TIMER',
    dataType: 'TIME',
    suggestedAddress: defaultTimerAddr(idx),
    illustrativeOnly: true,
  }));

  const counterRows: ExtractedIOItem[] = enforced.counters.map((c, idx) => ({
    id: `io_counter_${idx + 1}`,
    symbol: c.symbol,
    description: `${c.description}${c.preset ? ` (Preset ${c.preset})` : ''}`,
    ioType: 'COUNTER',
    deviceFamily: 'COUNTER',
    dataType: 'INT',
    suggestedAddress: defaultCounterAddr(idx),
    illustrativeOnly: true,
  }));

  const ioTable: ExtractedIOItem[] = [
    ...enforced.inputs,
    ...enforced.outputs,
    ...enforced.internalRelays,
    ...timerRows,
    ...counterRows,
  ];

  const ioValidationIssues = validateIOAssignments(ioTable, params.manufacturer);

  return {
    analysis: enforced,
    ioTable,
    ioValidationIssues,
    providerUsed: rawResult.providerId,
    modelUsed: rawResult.model,
  };
}
