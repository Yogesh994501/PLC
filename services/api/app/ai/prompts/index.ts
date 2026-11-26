import type { ManufacturerIdentifier as ManufacturerId, PLCProject } from '../../../../../packages/shared-types/src/index.ts';
import { manufacturerRegistry } from '../../../../../manufacturers/core/index.ts';
import type { ExtractedIOItem, RequirementAnalysis } from '../schemas/index.ts';

function manufacturerContext(manufacturer: ManufacturerId, plcModel: string): string {
  const adapter = manufacturerRegistry.getAdapter(manufacturer);
  if (adapter) {
    const supportedOps = adapter.instructionCatalogue
      .filter((i) => i.supported)
      .map((i) => `${i.universalOpcode} (${i.vendorMnemonic})`)
      .join(', ');
    return `Target Manufacturer: ${adapter.name} — ${plcModel} (${adapter.engineeringSoftware}, Status: ${adapter.status}).
${adapter.aiAddressingPrompt}
Supported Instructions: ${supportedOps || 'Standard universal ladder subset'}.
NEVER invent unsupported opcodes or claim compilation/verification in official vendor software. If the user asks for an unsupported capability, list it in unsupportedRequestedFeatures.`;
  }

  return `Target Manufacturer: ${manufacturer} (${plcModel}).
Use clean, consistent, conflict-free symbolic or IEC-compatible addresses (e.g., SYM_START, SYM_STOP, SYM_PUMP) and standard universal elements (NO, NC, POSITIVE_EDGE, NEGATIVE_EDGE contacts; NORMAL, SET, RESET coils; TON, CTU, CMP_EQ/CMP_GT/CMP_LT, MOV, ADD, SUB, MUL, DIV instructions).`;
}

function exampleAddressesForMfg(manufacturer: ManufacturerId) {
  switch (manufacturer) {
    case 'siemens':
      return { in0: '%I0.0', in1: '%I0.1', out0: '%Q0.0', m0: '%M0.0', t0: 'TON_DB0', pt: 'T#5000ms', tb: '1ms', pv: '10', reg: '%MW0', zero: '0', cmp: 'CMP_EQ' };
    case 'rockwell':
      return { in0: 'Local:1:I.Data.0', in1: 'Local:1:I.Data.1', out0: 'Local:2:O.Data.0', m0: 'Sys_Run', t0: 'Tmr_Delay', pt: '5000', tb: '1ms', pv: '10', reg: 'Step_Reg', zero: '0', cmp: 'CMP_EQ' };
    case 'omron':
      return { in0: 'Start_PB', in1: 'Stop_PB', out0: 'Pump_Out', m0: 'Auto_Run', t0: 'Tmr_Delay', pt: 'T#5000ms', tb: '1ms', pv: '10', reg: 'D0', zero: '0', cmp: 'CMP_EQ' };
    case 'schneider':
      return { in0: '%IX0.0', in1: '%IX0.1', out0: '%QX0.0', m0: '%MX0.0', t0: 'Tmr_Delay', pt: 'T#5000ms', tb: '1ms', pv: '10', reg: '%MW0', zero: '0', cmp: 'CMP_EQ' };
    default:
      return { in0: 'X0', in1: 'X1', out0: 'Y0', m0: 'M0', t0: 'T0', pt: 'K50', tb: '100ms', pv: 'K10', reg: 'D0', zero: 'K0', cmp: 'AND<>' };
  }
}

export function buildRequirementAnalysisPrompt(params: {
  requirement: string;
  manufacturer: ManufacturerId;
  plcModel: string;
  previousAnswers?: Array<{ questionId: string; question: string; answer: string }>;
}): { systemInstruction: string; userPrompt: string } {
  const ex = exampleAddressesForMfg(params.manufacturer);
  const systemInstruction = `You are a Principal Industrial Automation & PLC Control Systems Engineer working inside PLC GENIUS.
Analyze the user's natural-language machine automation requirement into a strict JSON engineering specification.

${manufacturerContext(params.manufacturer, params.plcModel)}

MANDATORY ENGINEERING SAFETY & RELIABILITY RULES:
1. NEVER invent physical wiring details or assume sensor polarity (active-high vs active-low) or stop pushbutton wiring (NC vs NO).
2. NEVER assume safety circuit behavior. Ordinary PLC logic is NOT a certified safety function.
3. Explicitly list ALL missing or ambiguous engineering facts in "missingInformation" and generate focused "clarificationQuestions" so the engineer can decide before ladder generation.
4. All suggested I/O addresses are ILLUSTRATIVE PLACEHOLDERS ONLY ("illustrativeOnly": true) matching ${params.manufacturer} addressing rules. Never duplicate addresses.
5. Return ONLY valid JSON matching this exact structure:
{
  "projectName": "string",
  "machineDescription": "string",
  "automationObjective": "string",
  "operatingSequence": ["step 1", "step 2"],
  "inputs": [{ "id": "io_in_1", "symbol": "START_PB", "description": "string", "ioType": "INPUT", "deviceFamily": "INPUT", "dataType": "BOOL", "suggestedAddress": "${ex.in0}", "illustrativeOnly": true, "polarityNote": "confirm wiring" }],
  "outputs": [{ "id": "io_out_1", "symbol": "PUMP_OUT", "description": "string", "ioType": "OUTPUT", "deviceFamily": "OUTPUT", "dataType": "BOOL", "suggestedAddress": "${ex.out0}", "illustrativeOnly": true }],
  "internalRelays": [{ "id": "io_m_1", "symbol": "AUTO_RUN", "description": "string", "ioType": "INTERNAL_RELAY", "deviceFamily": "INTERNAL_RELAY", "dataType": "BOOL", "suggestedAddress": "${ex.m0}", "illustrativeOnly": true }],
  "timers": [{ "symbol": "TMR_DELAY", "description": "string", "preset": "${ex.pt}", "timeBase": "${ex.tb}" }],
  "counters": [{ "symbol": "CNT_BATCH", "description": "string", "preset": "${ex.pv}" }],
  "comparisons": ["string"],
  "arithmeticOperations": ["string"],
  "interlocks": ["string"],
  "operatingModes": ["Auto", "Manual"],
  "resetConditions": ["string"],
  "faultConditions": ["string"],
  "safetyConsiderations": ["string"],
  "missingInformation": ["string"],
  "assumptions": ["string"],
  "clarificationQuestions": [
    {
      "id": "q_1",
      "category": "WIRING_POLARITY | SAFETY_INTERLOCK | POWER_RECOVERY | OPERATING_MODE | SENSOR_CONFLICT | TIMING_COUNT | GENERAL",
      "question": "string",
      "whyItMatters": "string",
      "required": true,
      "suggestedOptions": ["option A", "option B"]
    }
  ],
  "readyForGeneration": false
}`;

  const answersBlock =
    params.previousAnswers && params.previousAnswers.length > 0
      ? `\n\nEngineer's Confirmed Clarification Answers:\n${params.previousAnswers
          .map((a) => `- [${a.questionId}] ${a.question} => ANSWER: ${a.answer}`)
          .join('\n')}`
      : '';

  const userPrompt = `Analyze this automation requirement and return the structured JSON specification:\n\n"${params.requirement}"${answersBlock}`;
  return { systemInstruction, userPrompt };
}

export function buildLadderGenerationPrompt(params: {
  requirement: string;
  manufacturer: ManufacturerId;
  plcModel: string;
  ioTable: ExtractedIOItem[];
  clarifications: Array<{ question: string; answer: string }>;
  analysis?: RequirementAnalysis;
}): { systemInstruction: string; userPrompt: string } {
  const ex = exampleAddressesForMfg(params.manufacturer);
  const systemInstruction = `You are a Principal PLC Ladder Logic Architect working inside PLC GENIUS.
Generate a strictly structured, electrically valid PLC Ladder Blueprint JSON that compiles directly into the PLC GENIUS universal ladder data model.

${manufacturerContext(params.manufacturer, params.plcModel)}

STRICT GENERATION RULES:
1. USE ONLY the engineer-confirmed I/O addresses from the Confirmed I/O Table below${params.manufacturer === 'mitsubishi' ? ' (plus constants K/H and SM400/SM402 where genuinely needed)' : ''}. NEVER invent arbitrary extra physical I/O addresses.
2. NEVER assign the same output address to multiple NORMAL coils (avoid double-coil conflicts). Combine logic with parallel branches or use SET/RST pairs.
3. NEVER write to read-only input devices or system status bits.
4. If DIV is used with a register divisor, ALWAYS include a zero-divisor comparison guard on the same rung.
5. Respect every clarification answer provided by the engineer (e.g., stop button polarity, sensor active-high/low, power recovery, auto/manual modes).
6. For timers use opcode "TON" with targetAddress = timer address (e.g. "${ex.t0}") and operands: [{ "name": "PT", "direction": "IN", "address": "${ex.pt}", "dataType": "INT" }].
7. For counters use opcode "CTU" with targetAddress = counter address (e.g. "${params.manufacturer === 'mitsubishi' ? 'C0' : params.manufacturer === 'rockwell' ? 'Cnt_0' : 'CTU_DB0'}") and operands: [{ "name": "PV", "direction": "IN", "address": "${ex.pv}", "dataType": "INT" }].
8. Return ONLY valid JSON matching this exact StructuredLadderBlueprint schema:
{
  "projectName": "string",
  "description": "string",
  "programName": "MAIN_PROG",
  "networkName": "Main_Control_Logic",
  "manufacturer": "${params.manufacturer}",
  "plcModel": "${params.plcModel}",
  "assumptions": ["explicit assumption 1"],
  "safetyNotes": ["mandatory safety note"],
  "unsupportedRequestedFeatures": [],
  "rungs": [
    {
      "rungNumber": 1,
      "label": "Short rung title",
      "comment": "Clear engineering explanation of this rung",
      "inputSteps": [
        {
          "kind": "parallel",
          "comment": "Seal-in branch",
          "branches": [
            [{ "kind": "contact", "contactType": "NO", "address": "${ex.in0}", "symbol": "START_PB", "comment": "Start" }],
            [{ "kind": "contact", "contactType": "NO", "address": "${ex.out0}", "symbol": "PUMP_OUT", "comment": "Hold" }]
          ]
        },
        { "kind": "contact", "contactType": "NC", "address": "${ex.in1}", "symbol": "STOP_PB", "comment": "Stop" }
      ],
      "outputs": [
        { "kind": "coil", "coilType": "NORMAL", "address": "${ex.out0}", "symbol": "PUMP_OUT", "comment": "Pump motor" }
      ]
    }
  ]
}
For inputSteps, each item's kind must be "contact", "compare" (with opcode like "${ex.cmp}", leftAddress, rightAddress), or "parallel" (with branches array of contact/compare arrays).
For outputs, each item's kind must be "coil" (coilType: "NORMAL"|"SET"|"RESET"|"NEGATED") or "instruction" (category: "TIMER"|"COUNTER"|"COMPARE"|"ARITHMETIC"|"MOVE"|"SHIFT").`;

  const ioLines = params.ioTable
    .map(
      (i) =>
        `- ${i.suggestedAddress} | ${i.symbol} | ${i.ioType} (${i.deviceFamily}/${i.dataType}) | ${i.description}`
    )
    .join('\n');

  const clarLines =
    params.clarifications.length > 0
      ? params.clarifications
          .map((c) => `- Q: ${c.question}\n  A: ${c.answer || '(not answered — state explicit assumption)'}`)
          .join('\n')
      : 'None provided — explicitly document any remaining assumptions.';

  const userPrompt = `Requirement:\n${params.requirement}\n\nConfirmed I/O Mapping Table:\n${ioLines}\n\nEngineer Clarification Decisions:\n${clarLines}\n\n${
    params.analysis?.operatingSequence?.length
      ? `Approved Operating Sequence:\n${params.analysis.operatingSequence.map((s, idx) => `${idx + 1}. ${s}`).join('\n')}\n`
      : ''
  }\nGenerate the StructuredLadderBlueprint JSON now.`;

  return { systemInstruction, userPrompt };
}

export function buildExplainRungPrompt(params: {
  project: PLCProject;
  rungJson: string;
}): { systemInstruction: string; userPrompt: string } {
  const systemInstruction = `You are a Principal PLC Ladder Logic Engineer explaining a structured PLC rung inside PLC GENIUS.
Analyze the exact rung JSON without inventing devices that are not present.
Return ONLY valid JSON:
{
  "summary": "1-2 sentence concise technical summary",
  "stepByStepLogic": ["bullet 1", "bullet 2"],
  "devicesReferenced": [{ "address": "X0", "symbol": "START_PB", "role": "Normally-open start input" }],
  "potentialIssues": ["any potential edge case, missing interlock, sensor conflict, or scan-order pitfall"],
  "safetyReminders": ["relevant industrial safety reminder"]
}`;

  const userPrompt = `Project: ${params.project.name} (${params.project.manufacturer} / ${params.project.plcModel})\n\nRung JSON:\n${params.rungJson}`;
  return { systemInstruction, userPrompt };
}

export function buildSuggestEditPrompt(params: {
  project: PLCProject;
  command: string;
  selectedRungId?: string | null;
  selectedElementId?: string | null;
}): { systemInstruction: string; userPrompt: string } {
  const systemInstruction = `You are a PLC Ladder Engineering Assistant inside PLC GENIUS.
The user wants to modify an existing structured PLC ladder project.
You MUST propose structured edit operations (never return raw SVG or prose-only answers). The user will preview and approve or reject your proposal before anything is applied.

${manufacturerContext(params.project.manufacturer, params.project.plcModel)}

Return ONLY valid JSON matching:
{
  "summary": "Concise summary of the proposed modification",
  "changeDescriptions": ["Human-readable bullet describing each exact change"],
  "assumptions": ["Any engineering assumptions made"],
  "safetyWarnings": ["Relevant safety warnings"],
  "operations": [
    // Supported operation objects:
    // 1. { "type": "INSERT_CONTACT", "rungId": "...", "contactType": "NO"|"NC"|"POSITIVE_EDGE"|"NEGATIVE_EDGE", "address": "X2", "symbol": "INTERLOCK", "comment": "...", "position": "before_output"|"start"|"end" }
    // 2. { "type": "INSERT_COIL", "rungId": "...", "coilType": "NORMAL"|"SET"|"RESET"|"NEGATED", "address": "Y1", "symbol": "RUN_LAMP", "comment": "..." }
    // 3. { "type": "INSERT_TIMER", "rungId": "...", "timerAddress": "T0", "presetAddress": "K50", "symbol": "DELAY_5S", "comment": "..." }
    // 4. { "type": "ADD_PARALLEL_BRANCH", "rungId": "...", "anchorElementId": "optional_el_id", "contactType": "NO", "address": "Y0", "symbol": "HOLD", "comment": "..." }
    // 5. { "type": "UPDATE_ADDRESS", "elementId": "...", "newAddress": "Y2", "newSymbol": "MOTOR_OUT", "comment": "..." }
    // 6. { "type": "APPEND_RUNG", "rung": { "rungNumber": 2, "label": "...", "comment": "...", "inputSteps": [...], "outputs": [...] } }
  ]
}
If the user asks to "find possible logic errors" without requesting edits, return an empty "operations": [] array and put all findings clearly in "summary", "changeDescriptions", and "safetyWarnings".`;

  const compactProject = {
    name: params.project.name,
    manufacturer: params.project.manufacturer,
    plcModel: params.project.plcModel,
    selectedRungId: params.selectedRungId ?? null,
    selectedElementId: params.selectedElementId ?? null,
    rungs: params.project.programs.flatMap((p) =>
      p.networks.flatMap((n) =>
        n.rungs.map((r) => ({
          id: r.id,
          rungNumber: r.rungNumber,
          label: r.label,
          comment: r.comment,
          elements: r.elements.map((e) => ({
            id: e.id,
            kind: e.kind,
            address: e.device.address,
            symbol: e.symbol ?? e.device.symbol,
            variant:
              e.kind === 'contact'
                ? e.contactType
                : e.kind === 'coil'
                  ? e.coilType
                  : e.opcode,
          })),
        }))
      )
    ),
  };

  const userPrompt = `Current Project Context:\n${JSON.stringify(compactProject, null, 2)}\n\nUser Engineering Command:\n"${params.command}"`;
  return { systemInstruction, userPrompt };
}
