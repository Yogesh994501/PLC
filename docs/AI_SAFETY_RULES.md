# PLC GENIUS — AI Engineering Safety & Honesty Rules

## Core Safety Principles

PLC GENIUS generates **educational and draft industrial ladder logic** only. The following engineering safety boundaries are enforced in both backend orchestration (`services/api/app/ai/safety/index.ts`) and UI workflows:

1. **No Certified Safety Function Claims**:
   - Every generated project embeds `MANDATORY_AI_SAFETY_DISCLAIMER` inside `projectSettings.educationalSafetyBanner` and displays it prominently in the AI Generator and Generation Preview.
   - Standard PLC ladder logic must **never** replace hardwired safety relays, emergency-stop circuits, or certified Safety PLCs (ISO 13849 / IEC 62061).
2. **No Silent Validation Bypass**:
   - All generated projects and AI editor proposals run through **Phase 2 deterministic structural validation** (`validateUniversalProject`) and, when targeting Mitsubishi Electric, **Phase 5 FX5U validation** (`validateFX5UProject`).
   - If any blocking structural error, invalid FX5U octal address (`X8`, `Y9`), read-only write (`SM402`, `X0` coil), duplicate I/O collision, or unsupported instruction exists, `canImport` / `canApply` is set to `false` and the **Accept & Import** / **Accept** button is disabled.
3. **No Silent Project Mutation**:
   - The in-editor AI Assistant (`EditorAIAssistantPanel`) always clones the active project before applying proposed operations and presents a structured preview with **Accept**, **Reject**, and **Regenerate**.
   - Accepting an edit pushes the previous document onto the Phase 4 Undo history stack (`APPLY_AI_PROPOSAL`) so `Ctrl+Z` reverts the edit cleanly.
4. **Explicit I/O Confirmation Gate**:
   - AI-extracted device addresses (`X0`, `Y0`, `M0`, `T0`, etc.) are explicitly marked `illustrativeOnly: true`.
   - `POST /api/v1/ai/generate-ladder` rejects requests unless `ioConfirmed: true` and all I/O rows pass `validateIOAssignments()`.
5. **Honest Mitsubishi FX5U / GX Works3 Representation**:
   - Unsupported instructions (such as custom `PID`, `DRVI`, or vendor-proprietary motion blocks) are surfaced in `unsupportedFeatures` and never silently fabricated.
   - `MANDATORY_GX3_HONESTY_NOTICE` explicitly states that generated FX5U logic follows documented GX Works3 conventions (`JY997D55401` / `JY997D55701`) and has **not** been compiled or verified inside official Mitsubishi Electric GX Works3 software.
