# PLC GENIUS — AI-Powered Structured Ladder Generation

## End-to-End Generation Pipeline

```text
Natural Language / Voice Transcript
        ↓
1. Requirement Analysis & I/O Extraction  (POST /api/v1/ai/analyze-requirement)
        ↓
2. Clarification Questions & Interactive I/O Editing
        ↓
3. Real-Time I/O Validation & Explicit User Confirmation Gate
        ↓
4. Structured Blueprint Generation        (POST /api/v1/ai/generate-ladder)
        ↓
5. Deterministic Compilation -> Phase 2 Universal PLCProject (@plc-genius/ladder-core)
        ↓
6. Phase 2 Structural Validation + Phase 5 Mitsubishi FX5U Validation & IL Compilation
        ↓
7. Full Generation Preview (Phase 3 SVG Ladder Renderer + FX5U Instruction List)
        ↓
8. Accept & Import into Phase 4 Interactive Ladder Editor
```

## Structured Blueprint Compilation

The LLM does **not** draw SVG shapes or raw coordinates. Instead, it emits a strict `StructuredLadderBlueprint` JSON object containing:

- Ordered rungs with labels and comments
- Series input steps (`contact`, `compare`) and `parallel` OR-branch groups
- Output steps (`coil` with `NORMAL`/`SET`/`RESET`/`NEGATED`, or `instruction` with category, opcode, target device, and typed operands)
- Explicit `assumptions`, `safetyNotes`, and `unsupportedRequestedFeatures`

`compileBlueprintToUniversalProject()` in `services/api/app/ai/agents/ladder-generator.ts` deterministically compiles this blueprint into genuine Phase 2 `PLCProject`, `PLCProgram`, `LadderNetwork`, `LadderRung`, and explicit electrical connectivity (`addParallelBranchToRung`).

## Editor AI Assistant (In-Place Structured Edits)

Inside the **Phase 4 Interactive Ladder Editor**, engineers can open the collapsible **Editor AI Assistant** panel to:

- Explain the currently selected rung (`POST /api/v1/ai/explain-rung`)
- Propose context-aware edits (`POST /api/v1/ai/suggest-edit`), such as inserting an NO contact before an output coil, adding a 5-second delay timer, adding a parallel holding branch, changing an output address, adding a running indicator lamp, or generating a second operating mode.

Proposed edits are compiled onto a **deep clone** of the project, validated deterministically, and shown in an approval-first preview card with **Accept**, **Reject**, and **Regenerate** controls. Accepting an edit dispatches `APPLY_AI_PROPOSAL`, pushing the prior document onto the Phase 4 Undo stack so `Ctrl+Z` reverts the AI edit cleanly.
