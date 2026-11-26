import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import {
  AIProviderError,
  AIProviderRegistry,
  GeminiProviderAdapter,
  PLCAIGenerationOrchestrator,
  createPhase6AIRouter,
  parseStructuredJsonSafely,
  resolveGeminiModel,
  runExplainRungAgent,
  runLadderGenerationAgent,
  runRequirementAnalysisAgent,
  runSuggestEditAgent,
  validateGeneratedProject,
  validateIOAssignments,
  type AIJsonGenerationRequest,
  type AIJsonGenerationResult,
  type AIProviderAdapter,
  type AIProviderId,
  type ExtractedIOItem,
  type ProviderDescriptor,
} from '../index.ts';
import {
  createInitialEditorState,
  editorReducer,
} from '../../../../../packages/ladder-editor/src/store.ts';
import { PLCSimulatorEngine } from '../../../../../packages/plc-simulator/src/index.ts';
import {
  evaluateExportCompatibility,
  exportProjectFile,
} from '../../../../../packages/plc-import-export/src/index.ts';
import {
  applyTranscriptToRequirement,
  createVoiceTranscriptDraft,
  editVoiceTranscriptDraft,
} from '../../../../../src/utils/voiceTranscript.ts';

class MockAIProviderAdapter implements AIProviderAdapter {
  public readonly id: AIProviderId;
  public readonly name: string;
  public readonly defaultModel: string;
  public readonly envVarName: string;
  private readonly configured: boolean;
  private readonly responder: (req: AIJsonGenerationRequest) => Promise<string> | string;

  constructor(options: {
    id?: AIProviderId;
    configured?: boolean;
    responder: (req: AIJsonGenerationRequest) => Promise<string> | string;
  }) {
    this.id = options.id ?? 'gemini';
    this.name = 'Mock Engineering AI Provider';
    this.defaultModel = 'mock-ladder-model-v1';
    this.envVarName = 'GEMINI_API_KEY';
    this.configured = options.configured ?? true;
    this.responder = options.responder;
  }

  public isConfigured(): boolean {
    return this.configured;
  }

  public describe(): ProviderDescriptor {
    return {
      id: this.id,
      name: this.name,
      defaultModel: this.defaultModel,
      configured: this.configured,
      envVarName: this.envVarName,
      supportsStructuredJson: true,
      supportsVoiceTranscription: false,
      statusMessage: this.configured ? 'Ready (mock)' : 'Not configured',
    };
  }

  public async generateStructuredJson(
    request: AIJsonGenerationRequest
  ): Promise<AIJsonGenerationResult> {
    if (!this.configured) {
      throw new AIProviderError(
        this.id,
        'PROVIDER_NOT_CONFIGURED',
        `Provider ${this.id} is not configured.`,
        503,
        false
      );
    }
    const text = await this.responder(request);
    return {
      text,
      providerId: this.id,
      model: this.defaultModel,
      latencyMs: 5,
    };
  }
}

const WATER_TANK_IO: ExtractedIOItem[] = [
  {
    id: 'io_1',
    symbol: 'LEVEL_LOW_SW',
    description: 'Low water level float switch',
    ioType: 'INPUT',
    deviceFamily: 'INPUT',
    dataType: 'BOOL',
    suggestedAddress: 'X0',
    illustrativeOnly: true,
  },
  {
    id: 'io_2',
    symbol: 'LEVEL_HIGH_SW',
    description: 'High water level float switch (full tank)',
    ioType: 'INPUT',
    deviceFamily: 'INPUT',
    dataType: 'BOOL',
    suggestedAddress: 'X1',
    illustrativeOnly: true,
  },
  {
    id: 'io_3',
    symbol: 'MANUAL_START_PB',
    description: 'Manual pump start pushbutton',
    ioType: 'INPUT',
    deviceFamily: 'INPUT',
    dataType: 'BOOL',
    suggestedAddress: 'X2',
    illustrativeOnly: true,
  },
  {
    id: 'io_4',
    symbol: 'MANUAL_STOP_PB',
    description: 'Manual pump stop pushbutton (NC fail-safe)',
    ioType: 'INPUT',
    deviceFamily: 'INPUT',
    dataType: 'BOOL',
    suggestedAddress: 'X3',
    illustrativeOnly: true,
  },
  {
    id: 'io_5',
    symbol: 'PUMP_MOTOR',
    description: 'Water filling pump contactor output',
    ioType: 'OUTPUT',
    deviceFamily: 'OUTPUT',
    dataType: 'BOOL',
    suggestedAddress: 'Y0',
    illustrativeOnly: true,
  },
];

const WATER_TANK_ANALYSIS_JSON = JSON.stringify({
  projectName: 'Automatic_Water_Tank_Filling',
  machineDescription: 'Automatic water tank filling pump with low/high level switches and manual controls.',
  automationObjective: 'Maintain tank water level automatically while supporting manual start/stop.',
  operatingSequence: [
    'When water level drops to LOW (X0), energize pump contactor Y0 and latch.',
    'Keep pump running until water level reaches FULL (X1) or Manual Stop (X3) is pressed.',
    'Manual Start (X2) starts the pump when tank is not full and stop is not active.',
  ],
  inputs: WATER_TANK_IO.filter((i) => i.ioType === 'INPUT'),
  outputs: WATER_TANK_IO.filter((i) => i.ioType === 'OUTPUT'),
  internalRelays: [],
  timers: [],
  counters: [],
  comparisons: [],
  arithmeticOperations: [],
  interlocks: ['High-level switch X1 stops pump to prevent overflow'],
  operatingModes: ['Automatic Level Control', 'Manual Start/Stop'],
  resetConditions: ['High level reached or Manual Stop pressed'],
  faultConditions: ['Simultaneous Low and High sensor fault'],
  safetyConsiderations: ['Hardwired E-Stop relay required outside standard PLC logic'],
  missingInformation: ['Manual Stop wiring polarity (NO vs NC) not explicitly specified'],
  assumptions: ['Illustrative FX5U X/Y addresses assigned; verify against panel schematic'],
  clarificationQuestions: [
    {
      id: 'q_mode_switch',
      category: 'OPERATING_MODE',
      question: 'Should a dedicated Auto/Manual selector switch isolate automatic and manual modes?',
      whyItMatters: 'Prevents automatic level starts during manual maintenance.',
      required: false,
      suggestedOptions: ['Combined Auto/Manual start', 'Dedicated Auto/Manual selector'],
    },
  ],
});

const WATER_TANK_BLUEPRINT_JSON = JSON.stringify({
  projectName: 'Automatic_Water_Tank_Filling',
  description: 'Automatic water tank filling pump control for Mitsubishi FX5U.',
  programName: 'MAIN_TANK',
  networkName: 'Pump_Fill_Control',
  manufacturer: 'mitsubishi',
  plcModel: 'FX5U-32MR/ES',
  assumptions: ['X3 Manual Stop wired NC (TRUE when healthy)'],
  safetyNotes: ['Verify hardwired dry-run and overflow protection independently of PLC.'],
  unsupportedRequestedFeatures: [],
  rungs: [
    {
      rungNumber: 1,
      label: 'Pump Fill Latch Control',
      comment: 'Start on Low Level (X0) or Manual Start (X2), seal-in with Y0, stop on Full (X1) or Manual Stop (X3).',
      inputSteps: [
        {
          kind: 'parallel',
          comment: 'Start / Seal-In OR Branch',
          branches: [
            [{ kind: 'contact', contactType: 'NO', address: 'X0', symbol: 'LEVEL_LOW_SW' }],
            [{ kind: 'contact', contactType: 'NO', address: 'X2', symbol: 'MANUAL_START_PB' }],
            [{ kind: 'contact', contactType: 'NO', address: 'Y0', symbol: 'PUMP_MOTOR' }],
          ],
        },
        { kind: 'contact', contactType: 'NC', address: 'X1', symbol: 'LEVEL_HIGH_SW' },
        { kind: 'contact', contactType: 'NO', address: 'X3', symbol: 'MANUAL_STOP_PB' },
      ],
      outputs: [{ kind: 'coil', coilType: 'NORMAL', address: 'Y0', symbol: 'PUMP_MOTOR' }],
    },
  ],
});

describe('Phase 6 — AI-Powered PLC Ladder Generation Pipeline', () => {
  it('1-4. analyzes requirements, extracts I/O, detects missing info, and enforces safety clarifications', async () => {
    const provider = new MockAIProviderAdapter({
      responder: () => WATER_TANK_ANALYSIS_JSON,
    });

    const result = await runRequirementAnalysisAgent(provider, {
      requirement:
        'Create an automatic water tank filling system. When the water level becomes low, start the pump. Stop the pump when the tank becomes full. Include manual start and stop controls.',
      manufacturer: 'mitsubishi',
      plcModel: 'FX5U-32MR/ES',
    });

    assert.equal(result.analysis.projectName, 'Automatic_Water_Tank_Filling');
    assert.equal(result.analysis.operatingSequence.length, 3);
    assert.equal(result.ioTable.length, 5);
    assert.ok(result.analysis.missingInformation.length >= 1);

    // Safety engine must inject mandatory clarification questions (stop polarity, sensor conflict, power recovery)
    const categories = new Set(result.analysis.clarificationQuestions.map((q) => q.category));
    assert.ok(categories.has('WIRING_POLARITY'), 'Must ask stop button wiring polarity');
    assert.ok(categories.has('SENSOR_CONFLICT'), 'Must ask sensor polarity/conflict question');
    assert.ok(categories.has('POWER_RECOVERY'), 'Must ask power-loss recovery behavior');
    assert.equal(result.ioValidationIssues.filter((i) => i.severity === 'error').length, 0);
  });

  it('5-6. catches duplicate addresses, duplicate symbols, non-octal FX5U X8/Y9, and read-only output writes', () => {
    const badIO: ExtractedIOItem[] = [
      { ...WATER_TANK_IO[0], id: 'dup1', suggestedAddress: 'X0', symbol: 'START_A' },
      { ...WATER_TANK_IO[1], id: 'dup2', suggestedAddress: 'X0', symbol: 'START_A' },
      { ...WATER_TANK_IO[2], id: 'octal_bad', suggestedAddress: 'X8', symbol: 'BAD_OCTAL' },
      {
        id: 'ro_out',
        symbol: 'BAD_OUT',
        description: 'Attempting to drive an input address as an output',
        ioType: 'OUTPUT',
        deviceFamily: 'OUTPUT',
        dataType: 'BOOL',
        suggestedAddress: 'X1',
        illustrativeOnly: true,
      },
      {
        id: 'sm_out',
        symbol: 'BAD_SM',
        description: 'Attempting to drive read-only SM402',
        ioType: 'OUTPUT',
        deviceFamily: 'OUTPUT',
        dataType: 'BOOL',
        suggestedAddress: 'SM402',
        illustrativeOnly: true,
      },
    ];

    const issues = validateIOAssignments(badIO, 'mitsubishi');
    const codes = new Set(issues.map((i) => i.code));
    assert.ok(codes.has('AI-IO-DUPLICATE-ADDRESS'), 'Must detect duplicate address X0');
    assert.ok(codes.has('AI-IO-DUPLICATE-SYMBOL'), 'Must detect duplicate symbol START_A');
    assert.ok(
      issues.some((i) => i.address === 'X8' && i.severity === 'error'),
      'Must reject non-octal FX5U address X8'
    );
    assert.ok(codes.has('AI-IO-READONLY-OUTPUT'), 'Must reject read-only X1/SM402 output');
  });

  it('7. safely parses fenced JSON and rejects malformed JSON cleanly', () => {
    const fenced = parseStructuredJsonSafely<{ ok: boolean; rungs: number[] }>(
      '```json\n{"ok": true, "rungs": [1]}\n```'
    );
    assert.equal(fenced.ok, true);
    if (fenced.ok) {
      assert.equal(fenced.data.ok, true);
    }

    const malformed = parseStructuredJsonSafely('{ "rungs": [ unclosed');
    assert.equal(malformed.ok, false);
  });

  it('8-9. generates a valid Phase 2 universal PLCProject with parallel branches and compiles Mitsubishi FX5U IL', async () => {
    const provider = new MockAIProviderAdapter({
      responder: () => WATER_TANK_BLUEPRINT_JSON,
    });

    const preview = await runLadderGenerationAgent(provider, {
      requirement: 'Automatic water tank filling system',
      manufacturer: 'mitsubishi',
      plcModel: 'FX5U-32MR/ES',
      ioTable: WATER_TANK_IO,
      clarifications: [
        {
          questionId: 'safety_stop_polarity',
          question: 'Stop polarity?',
          answer: 'Normally Closed (NC) fail-safe',
          required: true,
        },
      ],
    });

    assert.equal(preview.canImport, true);
    assert.equal(preview.rungCount, 1);
    assert.equal(preview.structuralValidation.valid, true);
    assert.equal(preview.mitsubishiValidation?.valid, true);

    const rung1 = preview.project.programs[0].networks[0].rungs[0];
    assert.equal(rung1.branches.length, 2, 'Parallel OR branches for X2 and Y0 seal-in must exist');
    assert.match(preview.mitsubishiILText ?? '', /\bOUT\s*\|\s*Y0\b/);
    assert.match(preview.mitsubishiILText ?? '', /\bANI\s*\|\s*X1\b/);
    assert.ok(preview.compatibilityReport, 'Must generate GX Works3 compatibility report');
  });

  it('10-11. flags unsupported instructions and blocks import when deterministic validation fails', async () => {
    const unsupportedBlueprint = JSON.stringify({
      projectName: 'Unsupported_PID_Demo',
      description: 'Contains an unsupported FX5U instruction opcode',
      programName: 'MAIN',
      networkName: 'Main',
      manufacturer: 'mitsubishi',
      plcModel: 'FX5U-32MR/ES',
      assumptions: [],
      safetyNotes: [],
      unsupportedRequestedFeatures: ['Closed-loop PID autotuning'],
      rungs: [
        {
          rungNumber: 1,
          label: 'Unsupported PID',
          comment: 'Should be flagged and blocked',
          inputSteps: [{ kind: 'contact', contactType: 'NO', address: 'X0', symbol: 'EN_PID' }],
          outputs: [
            {
              kind: 'instruction',
              category: 'FUNCTION_BLOCK',
              opcode: 'PID_CUSTOM',
              targetAddress: 'D100',
              symbol: 'PID_OUT',
              operands: [{ name: 's1', direction: 'IN', address: 'D10' }],
            },
          ],
        },
      ],
    });

    const provider = new MockAIProviderAdapter({
      responder: () => unsupportedBlueprint,
    });

    const preview = await runLadderGenerationAgent(provider, {
      requirement: 'Run custom PID loop',
      manufacturer: 'mitsubishi',
      plcModel: 'FX5U-32MR/ES',
      ioTable: WATER_TANK_IO,
      clarifications: [],
    });

    assert.equal(preview.canImport, false, 'Unsupported instruction must block import');
    assert.ok(preview.unsupportedFeatures.length >= 1);
    assert.ok(preview.blockingReasons.length >= 1);
  });

  it('12. supports reviewing and editing voice transcripts before applying to requirement', () => {
    const draft = createVoiceTranscriptDraft(
      '  start the   pump when tank level is low  ',
      'speech-recognition'
    );
    assert.equal(draft.rawTranscript, 'start the pump when tank level is low');
    assert.equal(draft.hasUserEdits, false);

    const edited = editVoiceTranscriptDraft(
      draft,
      'Start pump Y0 when low level X0 is ON, stop when full X1 is ON.'
    );
    assert.equal(edited.hasUserEdits, true);

    const replaced = applyTranscriptToRequirement('Old requirement', edited, 'replace');
    assert.equal(replaced, 'Start pump Y0 when low level X0 is ON, stop when full X1 is ON.');

    const appended = applyTranscriptToRequirement('Base spec.', edited, 'append');
    assert.equal(
      appended,
      'Base spec.\nStart pump Y0 when low level X0 is ON, stop when full X1 is ON.'
    );
  });

  it('13-14. proposes non-mutating AI edits, supports explain-rung, and allows Accept/Reject/Undo in Phase 4 editor', async () => {
    // First generate a valid water tank project
    const genProvider = new MockAIProviderAdapter({
      responder: () => WATER_TANK_BLUEPRINT_JSON,
    });
    const generated = await runLadderGenerationAgent(genProvider, {
      requirement: 'Water tank pump',
      manufacturer: 'mitsubishi',
      plcModel: 'FX5U-32MR/ES',
      ioTable: WATER_TANK_IO,
      clarifications: [],
    });
    const originalProject = generated.project;
    const targetRung = originalProject.programs[0].networks[0].rungs[0];
    const originalElementCount = targetRung.elements.length;

    // Explain selected rung
    const explainProvider = new MockAIProviderAdapter({
      responder: () =>
        JSON.stringify({
          summary: 'Latches pump motor Y0 on low level X0 or manual start X2 until full X1 or stop X3.',
          stepByStepLogic: ['OR branch evaluates X0, X2, or Y0', 'Series NC X1 stops pump when full'],
          devicesReferenced: [{ address: 'Y0', symbol: 'PUMP_MOTOR', role: 'Pump output coil' }],
          potentialIssues: [],
          safetyReminders: ['Hardware E-stop required'],
        }),
    });
    const explanation = await runExplainRungAgent(explainProvider, {
      project: originalProject,
      rungId: targetRung.id,
    });
    assert.equal(explanation.rungNumber, 1);
    assert.ok(explanation.summary.includes('Y0'));

    // Propose edit (Insert NO contact X4 before output coil Y0)
    const editProvider = new MockAIProviderAdapter({
      responder: () =>
        JSON.stringify({
          summary: 'Add thermal overload contact X4 before output coil Y0',
          changeDescriptions: ['Inserted NO contact X4 (THERMAL_OK) before output coil Y0 on Rung 1'],
          assumptions: ['X4 is wired NC externally so contact is TRUE when healthy'],
          safetyWarnings: [],
          operations: [
            {
              type: 'INSERT_CONTACT',
              rungId: targetRung.id,
              contactType: 'NO',
              address: 'X4',
              symbol: 'THERMAL_OK',
              position: 'before_output',
            },
          ],
        }),
    });

    const proposal = await runSuggestEditAgent(editProvider, {
      project: originalProject,
      command: 'Add NO contact X4 before output coil Y0',
      selectedRungId: targetRung.id,
    });

    // Original project MUST NOT be mutated before approval
    assert.equal(
      originalProject.programs[0].networks[0].rungs[0].elements.length,
      originalElementCount,
      'Original project must never be mutated silently'
    );
    assert.equal(proposal.canApply, true);
    assert.equal(
      proposal.previewProject.programs[0].networks[0].rungs[0].elements.length,
      originalElementCount + 1
    );

    // Accept proposal in Phase 4 editorReducer -> verify applied -> Undo -> verify exact revert
    const initialState = createInitialEditorState(originalProject);
    const afterAccept = editorReducer(initialState, {
      type: 'APPLY_AI_PROPOSAL',
      project: proposal.previewProject,
      summary: proposal.summary,
    });
    assert.equal(
      afterAccept.document.programs[0].networks[0].rungs[0].elements.length,
      originalElementCount + 1
    );
    assert.equal(afterAccept.history.past.length, 1);

    const afterUndo = editorReducer(afterAccept, { type: 'UNDO' });
    assert.equal(
      afterUndo.document.programs[0].networks[0].rungs[0].elements.length,
      originalElementCount,
      'Undo must cleanly revert accepted AI edit'
    );
  });

  it('15. handles provider failures, unconfigured providers, and malformed LLM outputs gracefully', async () => {
    const unconfigured = new MockAIProviderAdapter({
      id: 'gemini',
      configured: false,
      responder: () => '{}',
    });

    await assert.rejects(
      () =>
        runRequirementAnalysisAgent(unconfigured, {
          requirement: 'Start motor',
          manufacturer: 'mitsubishi',
          plcModel: 'FX5U-32MR/ES',
        }),
      (err: unknown) => err instanceof AIProviderError && err.code === 'PROVIDER_NOT_CONFIGURED'
    );

    const brokenJsonProvider = new MockAIProviderAdapter({
      responder: () => 'NOT VALID JSON AT ALL',
    });

    await assert.rejects(
      () =>
        runLadderGenerationAgent(brokenJsonProvider, {
          requirement: 'Start motor',
          manufacturer: 'mitsubishi',
          plcModel: 'FX5U-32MR/ES',
          ioTable: WATER_TANK_IO,
          clarifications: [],
        }),
      (err: unknown) => err instanceof AIProviderError && err.code === 'INVALID_JSON_OUTPUT'
    );
  });

  it('16. enforces API rate limits (429) and never exposes API keys on /api/v1/ai endpoints', async () => {
    const mockProvider = new MockAIProviderAdapter({
      id: 'gemini',
      responder: () => WATER_TANK_ANALYSIS_JSON,
    });
    const registry = new AIProviderRegistry([mockProvider]);
    const orchestrator = new PLCAIGenerationOrchestrator({ registry });

    const app = express();
    app.use(express.json());
    app.use(
      '/api/v1/ai',
      createPhase6AIRouter({
        orchestrator,
        rateLimit: { windowMs: 60_000, maxRequests: 2 },
      })
    );

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // Providers endpoint never leaks secrets
      const provRes = await fetch(`${baseUrl}/api/v1/ai/providers`);
      assert.equal(provRes.status, 200);
      const provText = await provRes.text();
      assert.ok(!provText.includes('AIza'), 'Must never leak API key values');
      const provJson = JSON.parse(provText) as { providers: ProviderDescriptor[] };
      assert.equal(provJson.providers[0].id, 'gemini');

      // Validate generation endpoint works synchronously
      const valCheck = validateGeneratedProject(
        createInitialEditorState().document
      );
      assert.equal(valCheck.structuralValidation.valid, true);

      // Rate limit: 2 requests succeed, 3rd returns 429 RATE_LIMIT_EXCEEDED
      const payload = JSON.stringify({
        requirement: 'Start pump when tank level is low',
        manufacturer: 'mitsubishi',
        plcModel: 'FX5U-32MR/ES',
      });

      const r1 = await fetch(`${baseUrl}/api/v1/ai/analyze-requirement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });
      assert.equal(r1.status, 200);

      const r2 = await fetch(`${baseUrl}/api/v1/ai/analyze-requirement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });
      assert.equal(r2.status, 200);

      const r3 = await fetch(`${baseUrl}/api/v1/ai/analyze-requirement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });
      assert.equal(r3.status, 429);
      const r3Body = (await r3.json()) as { code: string };
      assert.equal(r3Body.code, 'RATE_LIMIT_EXCEEDED');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('17. validates GEMINI_MODEL strictly and never leaks API keys or invalid env values in provider metadata', () => {
    assert.equal(resolveGeminiModel(undefined), 'gemini-4-hydrogen');
    assert.equal(resolveGeminiModel('gemini-4-hydrogen'), 'gemini-4-hydrogen');
    assert.equal(resolveGeminiModel('models/gemini-3.1-flash-lite'), 'gemini-3.1-flash-lite');
    assert.equal(resolveGeminiModel('gemini-1.5-flash'), 'gemini-4-hydrogen');
    assert.equal(resolveGeminiModel('gemini-2.0-flash'), 'gemini-4-hydrogen');
    assert.equal(resolveGeminiModel('gemini-3.5-transcribe'), 'gemini-4-hydrogen');
    assert.equal(resolveGeminiModel('AQ.FakeSecretTokenValue1234567890'), 'gemini-4-hydrogen');
    assert.equal(resolveGeminiModel('AIzaSyFakeKeyValue1234567890'), 'gemini-4-hydrogen');

    const prevModel = process.env.GEMINI_MODEL;
    try {
      process.env.GEMINI_MODEL = 'AQ.FakeSecretTokenValue1234567890';
      const adapter = new GeminiProviderAdapter();
      const desc = adapter.describe();
      assert.equal(adapter.defaultModel, 'gemini-4-hydrogen');
      assert.equal(desc.defaultModel, 'gemini-4-hydrogen');
      assert.ok(!desc.statusMessage.includes('AQ.FakeSecretTokenValue'));
    } finally {
      if (prevModel === undefined) {
        delete process.env.GEMINI_MODEL;
      } else {
        process.env.GEMINI_MODEL = prevModel;
      }
    }
  });

  it('18. handles variant or missing LLM JSON fields in generate-ladder without crashing on undefined.trim()', async () => {
    const variantBlueprint = {
      projectName: 'Variant_Field_Timer_Test',
      description: 'Tests resilient parsing when LLM omits targetAddress/opcode/operand address',
      rungs: [
        {
          rungNumber: 1,
          label: 'Timer Start',
          inputSteps: [
            { kind: 'contact', contactType: 'NO', device: { address: 'X0' } },
          ],
          outputs: [
            {
              kind: 'instruction',
              category: 'TIMER',
              op: 'TON',
              address: 'T0',
              operands: [{ name: 'PT', value: 'K50' }],
            },
            {
              kind: 'coil',
              coilType: 'NORMAL',
              targetAddress: 'Y0',
            },
          ],
        },
      ],
    };

    const provider = new MockAIProviderAdapter({
      id: 'gemini',
      responder: () => JSON.stringify(variantBlueprint),
    });
    const result = await runLadderGenerationAgent(provider, {
      requirement: 'Start 5s timer T0 and coil Y0 when X0 is ON',
      manufacturer: 'mitsubishi',
      plcModel: 'FX5U-32MR/ES',
      ioTable: [
        { id: '1', symbol: 'START_PB', ioType: 'INPUT', deviceFamily: 'INPUT', suggestedAddress: 'X0', description: 'Start', dataType: 'BOOL', illustrativeOnly: true },
        { id: '2', symbol: 'OUT_1', ioType: 'OUTPUT', deviceFamily: 'OUTPUT', suggestedAddress: 'Y0', description: 'Output', dataType: 'BOOL', illustrativeOnly: true },
        { id: '3', symbol: 'TMR_1', ioType: 'TIMER', deviceFamily: 'TIMER', suggestedAddress: 'T0', description: 'Timer', dataType: 'TIME', illustrativeOnly: true },
      ],
      clarifications: [{ questionId: 'q1', question: 'Confirm stop?', answer: undefined as unknown as string, required: false }],
    });

    assert.equal(result.rungCount, 1);
    const rung = result.project.programs[0].networks[0].rungs[0];
    assert.equal(rung.elements[0].device.address, 'X0');
    assert.equal(rung.outputInstructions.length, 2);
    assert.equal(rung.outputInstructions[0].device.address, 'T0');
    assert.equal(rung.outputInstructions[1].device.address, 'Y0');
  });

  it('19. rejects empty and placeholder API keys while allowing valid keys', async () => {
    const { isValidConfiguredApiKey } = await import('../providers/key-utils.ts');
    assert.equal(isValidConfiguredApiKey(undefined), false);
    assert.equal(isValidConfiguredApiKey(''), false);
    assert.equal(isValidConfiguredApiKey('   '), false);
    assert.equal(isValidConfiguredApiKey('MY_GEMINI_API_KEY'), false);
    assert.equal(isValidConfiguredApiKey('YOUR_OPENAI_API_KEY'), false);
    assert.equal(isValidConfiguredApiKey('AIzaSy_TestNonPlaceholderKeyValue'), true);
  });

  it('20. analyzes, requests clarification, generates, and deterministically validates all 8 core PLC prompts', async () => {
    const prompts = [
      { title: 'Motor Start Stop', text: 'Motor start/stop control with Pushbuttons', targetCoil: 'Y0' },
      { title: 'Forward Reverse', text: 'Forward/reverse motor control with interlocking', targetCoil: 'Y0' },
      { title: 'Water Tank', text: 'Automatic water tank pump fill control', targetCoil: 'Y0' },
      { title: 'Traffic Light', text: 'Traffic light controller green yellow red', targetCoil: 'Y0' },
      { title: 'Auto Parking', text: 'Automatic parking counter capacity lot full', targetCoil: 'Y0' },
      { title: 'Conveyor Belt', text: 'Conveyor belt sensor package stopper control', targetCoil: 'Y0' },
      { title: 'Paint Spraying', text: 'Paint spraying sequence 5s spray conveyor', targetCoil: 'Y0' },
      { title: 'PLC Calculator', text: 'Calculator using PLC arithmetic ADD SUB MUL DIV', targetCoil: 'Y0' },
    ];

    for (const p of prompts) {
      const provider = new MockAIProviderAdapter({
        id: 'gemini',
        responder: (req) => {
          if (req.systemInstruction.toLowerCase().includes('requirement')) {
            return JSON.stringify({
              projectName: p.title.replace(/\s+/g, '_'),
              machineDescription: p.text,
              automationObjective: `Control logic for ${p.title}`,
              operatingSequence: [`Energize ${p.targetCoil} when X0 starts cleanly`],
              inputs: [
                {
                  id: 'io_in',
                  symbol: 'START_CMD',
                  ioType: 'INPUT',
                  deviceFamily: 'INPUT',
                  suggestedAddress: 'X0',
                  description: `${p.title} primary start/sensor`,
                  dataType: 'BOOL',
                  illustrativeOnly: true,
                },
              ],
              outputs: [
                {
                  id: 'io_out',
                  symbol: 'MAIN_OUT',
                  ioType: 'OUTPUT',
                  deviceFamily: 'OUTPUT',
                  suggestedAddress: p.targetCoil,
                  description: `${p.title} main actuator`,
                  dataType: 'BOOL',
                  illustrativeOnly: true,
                },
              ],
              internalRelays: [],
              timers: [],
              counters: [],
              comparisons: [],
              arithmeticOperations: [],
              interlocks: ['Confirm hardwired E-Stop circuit'],
              operatingModes: ['Auto'],
              resetConditions: ['Stop input'],
              faultConditions: ['Overload'],
              safetyConsiderations: ['Hardwired E-Stop required outside PLC logic'],
              missingInformation: ['Confirm NO vs NC stop button wiring polarity'],
              assumptions: ['Illustrative FX5U X0/Y0 addresses until electrical drawing confirmed'],
              clarificationQuestions: [
                {
                  id: 'q_stop',
                  category: 'WIRING_POLARITY',
                  question: 'Confirm normal STOP contact polarity (NC hardwired vs NO input) and overload relay trip contact.',
                  whyItMatters: 'Prevents inverted stop semantics.',
                  required: true,
                  suggestedOptions: ['Assume X1 NC stop contact'],
                },
              ],
            });
          }
          return JSON.stringify({
            projectName: p.title.replace(/\s+/g, '_'),
            description: p.text,
            programName: 'MAIN',
            networkName: 'Control_Network',
            manufacturer: 'mitsubishi',
            plcModel: 'FX5U-32MR/ES',
            assumptions: ['Illustrative X0/Y0'],
            safetyNotes: ['Hardwired E-Stop mandatory'],
            unsupportedRequestedFeatures: [],
            rungs: [
              {
                rungNumber: 1,
                label: p.title,
                comment: 'Generated deterministically for verification',
                inputSteps: [
                  { kind: 'contact', contactType: 'NO', address: 'X0', symbol: 'START_CMD' },
                ],
                outputs: [
                  { kind: 'coil', coilType: 'NORMAL', targetAddress: p.targetCoil, symbol: 'MAIN_OUT' },
                ],
              },
            ],
          });
        },
      });

      const analysisRes = await runRequirementAnalysisAgent(provider, {
        requirement: p.text,
        manufacturer: 'mitsubishi',
        plcModel: 'FX5U-32MR/ES',
      });
      assert.ok(analysisRes.analysis.clarificationQuestions.length >= 1);
      assert.ok(analysisRes.analysis.missingInformation.length >= 1);

      const gen = await runLadderGenerationAgent(provider, {
        requirement: p.text,
        manufacturer: 'mitsubishi',
        plcModel: 'FX5U-32MR/ES',
        ioTable: analysisRes.ioTable,
        clarifications: [
          {
            questionId: analysisRes.analysis.clarificationQuestions[0].id,
            question: analysisRes.analysis.clarificationQuestions[0].question,
            answer: 'Confirmed X1 NC stop',
            required: true,
          },
        ],
      });
      const detValidation = validateGeneratedProject(gen.project);
      assert.equal(detValidation.structuralValidation.valid, true, `Generated ${p.title} failed structural validation`);
      assert.equal(detValidation.mitsubishiValidation?.valid, true, `Generated ${p.title} failed FX5U validation`);
    }
  });

  it('21. redacts API secrets safely without corrupting normal identifiers and prunes rate-limiter buckets', async () => {
    const { redactSecrets } = await import('../providers/key-utils.ts');
    const { SlidingWindowRateLimiter } = await import('../orchestration/rate-limit.ts');

    const raw =
      'Bearer tok_abc12345 failed with AIzaSySecretKey12345678, sk-openaiSecretKey1234, gsk_groqSecretKey1234, AQ.SecretToken123456, url?key=my_secret_query&ok=1; keep task-12345678 and disk-storage intact.';
    const safe = redactSecrets(raw);

    assert.ok(!safe.includes('tok_abc12345'));
    assert.ok(!safe.includes('AIzaSySecretKey12345678'));
    assert.ok(!safe.includes('sk-openaiSecretKey1234'));
    assert.ok(!safe.includes('gsk_groqSecretKey1234'));
    assert.ok(!safe.includes('AQ.SecretToken123456'));
    assert.ok(!safe.includes('my_secret_query'));
    assert.ok(safe.includes('Bearer [REDACTED]'));
    assert.ok(safe.includes('?key=[REDACTED]'));
    assert.ok(safe.includes('task-12345678'), 'Hyphenated word task- must not be corrupted');
    assert.ok(safe.includes('disk-storage'), 'Hyphenated word disk- must not be corrupted');

    const limiter = new SlidingWindowRateLimiter({ windowMs: 1000, maxRequests: 2 });
    const t0 = 10_000;
    for (let i = 0; i < 510; i++) {
      limiter.check(`old-ip-${i}`, t0);
    }
    const fresh = limiter.check('active-ip', t0 + 5000);
    assert.equal(fresh.allowed, true);
    assert.equal(fresh.remaining, 1);
    const second = limiter.check('active-ip', t0 + 5100);
    assert.equal(second.allowed, true);
    assert.equal(second.remaining, 0);
    const blocked = limiter.check('active-ip', t0 + 5200);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds >= 1);
  });

  it('22. end-to-end Motor Start/Stop FX5U pipeline: diagram model -> edit -> simulate -> honest compatibility & export', async () => {
    const motorIO: ExtractedIOItem[] = [
      {
        id: 'io_start',
        symbol: 'START_PB',
        description: 'Motor Start Pushbutton (NO)',
        ioType: 'INPUT',
        deviceFamily: 'INPUT',
        dataType: 'BOOL',
        suggestedAddress: 'X0',
        illustrativeOnly: true,
      },
      {
        id: 'io_stop',
        symbol: 'STOP_PB',
        description: 'Motor Stop Pushbutton (NC)',
        ioType: 'INPUT',
        deviceFamily: 'INPUT',
        dataType: 'BOOL',
        suggestedAddress: 'X1',
        illustrativeOnly: true,
      },
      {
        id: 'io_motor',
        symbol: 'MOTOR_RUN',
        description: 'Main Motor Contactor',
        ioType: 'OUTPUT',
        deviceFamily: 'OUTPUT',
        dataType: 'BOOL',
        suggestedAddress: 'Y0',
        illustrativeOnly: true,
      },
    ];

    const provider = new MockAIProviderAdapter({
      responder: () =>
        JSON.stringify({
          projectName: 'Motor_Start_Stop_FX5U',
          description: 'Motor start/stop seal-in control on Mitsubishi FX5U',
          programName: 'MAIN',
          networkName: 'Motor_Control',
          manufacturer: 'mitsubishi',
          plcModel: 'FX5U-32MR/ES',
          assumptions: ['Illustrative X0/X1 inputs and Y0 motor output'],
          safetyNotes: ['Hardwired E-Stop external to PLC'],
          unsupportedRequestedFeatures: [],
          rungs: [
            {
              rungNumber: 1,
              label: 'Motor Seal-In Latch',
              comment: 'Start X0 latches Y0; NC stop X1 breaks latch',
              inputSteps: [
                {
                  kind: 'parallel',
                  branches: [
                    [{ kind: 'contact', contactType: 'NO', address: 'X0', symbol: 'START_PB' }],
                    [{ kind: 'contact', contactType: 'NO', address: 'Y0', symbol: 'MOTOR_RUN' }],
                  ],
                },
                { kind: 'contact', contactType: 'NC', address: 'X1', symbol: 'STOP_PB' },
              ],
              outputs: [
                { kind: 'coil', coilType: 'NORMAL', targetAddress: 'Y0', symbol: 'MOTOR_RUN' },
              ],
            },
          ],
        }),
    });

    // 1-4. Generate structured universal diagram (not raw JSON export)
    const preview = await runLadderGenerationAgent(provider, {
      requirement: 'Create a motor start/stop circuit with X0 start, X1 stop, and Y0 motor latch',
      manufacturer: 'mitsubishi',
      plcModel: 'FX5U-32MR/ES',
      ioTable: motorIO,
      clarifications: [
        {
          questionId: 'q_stop',
          question: 'Confirm STOP polarity',
          answer: 'Normally closed X1 stop',
          required: true,
        },
      ],
    });
    assert.equal(preview.canImport, true);
    assert.equal(preview.structuralValidation.valid, true);
    assert.equal(preview.mitsubishiValidation?.valid, true);

    // 5-6. Open in editor, insert an NC permissive contact, validate
    let editorState = createInitialEditorState(preview.project);
    const rungId = editorState.document.programs[0].networks[0].rungs[0].id;
    const stopEl = editorState.document.programs[0].networks[0].rungs[0].elements.find(
      (el) => el.device.address === 'X1'
    )!;
    editorState = editorReducer(editorState, {
      type: 'SELECT_ELEMENT',
      rungId,
      elementId: stopEl.id,
    });
    editorState = editorReducer(editorState, {
      type: 'INSERT_CATALOGUE_ITEM',
      itemId: 'contact_nc',
      rungId,
      referenceElementId: stopEl.id,
      position: 'before',
      overrides: { address: 'X2', symbol: 'OVERLOAD_OK', comment: 'Thermal Overload Interlock' },
    });

    const revalidated = validateGeneratedProject(editorState.document, motorIO);
    assert.equal(revalidated.structuralValidation.valid, true);
    assert.equal(revalidated.mitsubishiValidation?.valid, true);

    // 7. Run deterministic simulator against edited diagram (Start -> Seal-In -> Stop)
    const sim = new PLCSimulatorEngine(editorState.document);
    sim.start();
    sim.togglePhysicalInput('X0');
    let snap = sim.stepScan();
    assert.equal(snap.memory.physicalOutputs['Y0'], true, 'Motor Y0 must energize when Start X0 closes');
    sim.togglePhysicalInput('X0');
    snap = sim.stepScan();
    assert.equal(snap.memory.physicalOutputs['Y0'], true, 'Motor Y0 must stay latched via seal-in contact');
    sim.togglePhysicalInput('X1');
    snap = sim.stepScan();
    assert.equal(snap.memory.physicalOutputs['Y0'], false, 'Motor Y0 must de-energize when Stop X1 opens');

    // 8. Export compatibility verification & GX Works3 honesty
    const fxTarget = {
      manufacturer: 'mitsubishi' as const,
      familyId: 'melsec-iq-f-fx5u',
      cpuModel: 'FX5U-32MR/ES',
      firmwareVersion: 'V1.280',
      engineeringSoftware: 'GX Works3',
    };
    const gx3Compat = evaluateExportCompatibility(editorState.document, fxTarget, 'mitsubishi_gx3');
    assert.equal(gx3Compat.canExport, false, 'Native .gx3 export must never fake compatibility');
    assert.equal(gx3Compat.officialSoftwareTested, false);

    const ilExport = exportProjectFile({
      project: editorState.document,
      format: 'mitsubishi_il',
      targetSelection: fxTarget,
    });
    assert.equal(ilExport.ok, true);
    assert.equal(ilExport.officialSoftwareTested, false);
    assert.ok(ilExport.artifact?.fileName.endsWith('.fx5u.il.txt'));
    assert.match(ilExport.artifact?.content ?? '', /\bOUT\s+Y0\b/);
  });
});
