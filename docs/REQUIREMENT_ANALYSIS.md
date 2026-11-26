# PLC GENIUS — Requirement Analysis & Clarification Engine

## Purpose

Before generating a single ladder rung, PLC GENIUS converts natural-language or voice-dictated machine descriptions into a structured engineering specification (`RequirementAnalysis`) and surfaces ambiguities that could cause unsafe or inverted PLC logic.

## Structured Requirement Output

`POST /api/v1/ai/analyze-requirement` extracts:

- **Project Metadata**: Suggested project name, machine description, automation objective.
- **Operating Sequence**: Numbered, ordered operational steps.
- **I/O Assignments (Illustrative)**:
  - Inputs (`INPUT`)
  - Outputs (`OUTPUT`)
  - Internal Relays (`INTERNAL_RELAY`)
  - Timers (`TIMER`), Counters (`COUNTER`), and Data Registers (`DATA_REGISTER`)
- **Control Conditions**: Interlocks, operating modes, reset conditions, fault conditions, comparisons, and arithmetic operations.
- **Safety Considerations & Assumptions**: Explicit engineering boundaries and educational disclaimers.
- **Missing Information & Clarification Questions**: Targeted questions with `required` vs `optional` priority, `whyItMatters`, and quick-pick `suggestedOptions`.

## Deterministic Safety Clarification Enforcement

Even if an LLM omits critical wiring questions, `enforceClarificationSafetyChecks()` in `services/api/app/ai/safety/index.ts` deterministically inspects the requirement text and injects mandatory clarification questions when relevant:

1. **Stop Pushbutton Polarity (`WIRING_POLARITY`)**: When stop controls are mentioned without specifying NC vs NO wiring, asks whether the stop button is wired Normally Closed (fail-safe) or Normally Open.
2. **Sensor Polarity & Conflict Behavior (`SENSOR_CONFLICT`)**: When level, float, proximity, or limit sensors are mentioned, asks how contradictory states (e.g., Low + High level both active) should behave.
3. **Power-Loss Recovery (`POWER_RECOVERY`)**: Always confirms whether outputs should remain OFF on power restoration (requiring manual restart) or resume automatically.

## Iterative Clarification Workflow

Engineers can answer or edit clarification answers directly in the **AI Generator** workspace and click **Re-analyze with Answers**, which feeds `previousAnswers` back into `/api/v1/ai/analyze-requirement` to refine the operating sequence and I/O mapping before ladder generation.
