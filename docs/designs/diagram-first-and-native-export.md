# PLC GENIUS — Diagram-First Output & Manufacturer-Aware Export Specification

**Status:** Approved for Implementation (Goldfish Findings Resolved)  
**Date:** 2026-11-26  
**Target Release:** v2.1 Diagram-First Generation & Unified Multi-Vendor Export  
**Primary Platforms:** Web Application + Modular Packages (`packages/plc-import-export`, `packages/ladder-editor`, `manufacturers/*`, `src/*`)

---

## 1. Summary & Motivation

Currently, several UX paths and serializers treat internal JSON as a user-facing export/output or expose uncategorized multi-vendor options without pre-export verification:

1. **AI Generator (`src/components/AIGeneratorPage.tsx`):**
   - Only offers `mitsubishi` (3 models) and `universal` in its target selector, omitting `FX5UC-32MT/D`, Siemens `S7-1200/S7-1500`, Rockwell `CompactLogix/ControlLogix`, Omron `NX/NJ`, and Schneider `Modicon M241/M251`.
   - Stage 2 exposes only `Edit Requirements`, `Regenerate`, and `Accept & Import into Editor`, lacking direct **Edit Diagram**, **Validate Logic**, interactive **Run Simulation**, **Export PLC Project**, **Export Ladder Documentation**, and **Advanced Export** actions.
2. **Fragmented, JSON-First Export Dialogs:**
   - `OpenProjectModal` (`packages/ladder-editor/src/components/ProjectModals.tsx`) presents *"Saved Projects & JSON Storage"* and a primary *"Download JSON"* CTA at the top of the modal.
   - `ExportSafetyModal` (`src/components/ExportSafetyModal.tsx`) lists `PLC GENIUS Workspace (.json)` and `Universal Project (.plc.json)` at the top of a flat grid that shows Mitsubishi IL even for non-Mitsubishi targets.
   - `Fx5uExportModal` (`packages/ladder-editor/src/components/Fx5uExportModal.tsx`) exposes `Universal JSON` as a primary top-level tab and hardcodes FX5U UX regardless of controller selection.
3. **Incomplete Bridge, Exchange Serializers, Validation & Verification:**
   - `src/core/universal-bridge.ts` drops multi-element parallel branch spans (`anchorIdx + 1` bug) and flattens series-then-parallel rungs back into one full-rung parallel group, and coerces `'universal'` to `'mitsubishi'`.
   - `rockwell_l5x` has an importer (`parseRockwellL5X`) that drops `[ , ]` parallel branches and skips `TOF`/`RTO`/`CTD`/`MOV`/math/compares, and lacks an L5X serializer (`serializeProjectToRockwellL5X`).
   - `manufacturers/siemens/compiler/index.ts` emits empty `VAR_TEMP`, comments out instruction boxes (`TON`/`CTU`/`MOV`/math), and emits unquoted/invalid inline expressions from `formatLogicalExpression`.
   - Pre-export target verification (`evaluateExportCompatibility`) is missing across Manufacturer -> Family -> CPU -> Firmware -> Engineering Software -> Format.

---

## 2. Canonical Architectural Decisions (Goldfish Review Resolutions)

### 2.1 Loss-Free Bridge & Canonical Project Handling (`src/core/universal-bridge.ts`)
- **Workspace -> Universal (`workspaceProjectToUniversalProject`):**
  - Track `splitAnchorMainIndex` and `mergeAnchorMainIndex` (the index in `mainElements` *after* all branches of a `ParallelGroup` are appended), resolving merge anchors *after* all sequential nodes are built (if `mergeAnchorMainIndex < mainElements.length`, merge to `node_${mainElements[mergeAnchorMainIndex].id}`, else `node_${outputInstructions[0].id}`, else `rightRailNodeId`).
  - Recursively compile nested `parallel` nodes rather than dropping `branches[1+]` inside `flattenSeriesBranch`.
  - Store `project.symbols` in `UniversalPLCProject.metadata.workspaceSymbols` so unplaced symbols round-trip faithfully.
- **Universal -> Workspace (`universalProjectToWorkspaceProject`):**
  - Preserve series-then-parallel topology by grouping `mainPath` elements according to branch `[splitFromNodeId, mergeToNodeId]` intervals instead of merging all `mainIds` into one rung-wide `ParallelGroup`.
  - Never coerce `'universal'` onto `'mitsubishi'` destructively in export paths: export actions in `ExportSafetyModal` convert once into read-only `UniversalPLCProject` for `UnifiedExportModal` (`onApplyConvertedProject` converts cleanly back when requested via **Apply Conversion**).
- **Retire Stale Duplicate Text Warnings in `src/manufacturers/registry.ts`:**
  - Keep `src/manufacturers/registry.ts` aligned with `manufacturers/core` so Workspace target capabilities match universal adapters without misleading JSON-first wording.

### 2.2 Canonical Instruction Operand Schema Across Engine, AI, Bridge & Exporters
All first-party modules standardize on positional + named operands on `UniversalInstructionElement`:
- `device.address`: Primary target/instance (`T0` / `Tmr_Delay` for Timer, `C0` / `Cnt_0` for Counter, `D10` / `Dest` for `MOV`/`ADD`/`SUB`/`MUL`/`DIV`, left source `D0` for `CMP_*`).
- `operands`:
  - `TON` / `TOF` / `RTO`: `[{ name: 'PT', direction: 'IN', reference: preset }]`
  - `CTU` / `CTD`: `[{ name: 'PV', direction: 'IN', reference: preset }]`
  - `MOV`: `[{ name: 'IN', direction: 'IN', reference: src }, { name: 'OUT', direction: 'OUT', reference: dst }]` (1-operand legacy `{ name: 'SRC_A'|'s' }` falls back to `el.device` for `DST`)
  - `ADD` / `SUB` / `MUL` / `DIV`: `[{ name: 'IN1'|'SRC_A', ... }, { name: 'IN2'|'SRC_B', ... }, { name: 'OUT'|'DST', ... }]` (2-operand form falls back to `el.device` for `DST`)
  - `CMP_EQ` / `CMP_NE` / `CMP_GT` / `CMP_GE` / `CMP_LT` / `CMP_LE`: `[{ name: 's1'|'SRC_A', ... }, { name: 's2'|'SRC_B', ... }]`
- `services/api/app/ai/agents/ladder-generator.ts`: Fix line 275 so numeric literals (`5000`, `10`) and IEC `T#...` literals map to `deviceFamily: 'CONSTANT'`, never `'DATA_REGISTER'`.

### 2.3 Rockwell Studio 5000 L5X XML Serializer & Parser Parity
- **New `packages/plc-import-export/src/serializers/rockwellL5x.ts`:**
  - Function: `serializeProjectToRockwellL5X(project: PLCProject, options?: { cpuModel?: string; softwareRevision?: string }): { xml: string; warnings: string[] }`.
  - Root: `<RSLogix5000Content SchemaRevision="1.0" SoftwareRevision="35.00" TargetName="..." TargetType="Controller" ContainsContext="true" ExportDate="...">`.
  - `<Controller Use="Target" Name="..." ProcessorType="..." MajorRev="35" MinorRev="11">`:
    - `<DataTypes />`
    - `<Tags>`: Declare base controller tags extracted from devices/operands:
      - Hardware I/O module tags (`^Local:\d+:(I|O)\.Data\.\d+$`) are **omitted** from `<Tags>` (hardware module-defined in `<Modules>`).
      - Timer/Counter member refs (`Tmr.DN`, `Tmr.ACC`, `Cnt.CU`) normalize to their base struct identifier (`Tmr`, `DataType="TIMER"` or `Cnt`, `DataType="COUNTER"`).
      - Sanitize identifiers to `[A-Za-z_][A-Za-z0-9_]{0,39}`; deduplicate sanitized names deterministically and emit explicit warnings if `%I0.0` or `X0` had to be mapped or flagged.
    - `<Programs><Program Name="MainProgram"><Routines><Routine Name="MainRoutine" Type="RLL"><RLLContent>`:
      - Emit `<Rung Number="idx" Type="N"><Comment><![CDATA[...]]></Comment><Text><![CDATA[...;]]></Text></Rung>` escaping `]]>` inside CDATA as `]]]]><![CDATA[>`.
      - Topology: reconstruct series + parallel `[br0,br1]` RLL neutral text directly from `connectivity` / `mainPath` / `branches` DAG.
      - Mapping: `NO`->`XIC(tag)`, `NC`->`XIO(tag)`, `POSITIVE_EDGE`->`XIC(tag) ONS(tag_ONS)` (declaring BOOL `tag_ONS` + warning), `NEGATIVE_EDGE`->warning + `XIO(tag) ONS(tag_ONS)`, `NORMAL`->`OTE(tag)`, `SET`->`OTL(tag)`, `RESET`->`OTU(tag)`, `NEGATED`->warning (unsupported native Logix coil, emitted with note), `TON`/`TOF`/`RTO`->`OP(tag,presetMs,0)`, `CTU`/`CTD`->`OP(tag,preset,0)`, `MOV(src,dst)`, `ADD/SUB/MUL/DIV(srcA,srcB,dst)`, `CMP_EQ/NE/GT/GE/LT/LE`->`EQU/NEQ/GRT/GEQ/LES/LEQ(a,b)`.
- **Upgrade `packages/plc-import-export/src/parsers/rockwellL5x.ts`:**
  - Combine consecutive CDATA chunks (`]]><![CDATA[` inside `Comment`/`Text`).
  - Parse `[ ... , ... ]` parallel branch neutral-text expressions with recursive descent into `addParallelBranchToRung`.
  - Support `XIC`, `XIO`, `ONS`, `OTE`, `OTL`, `OTU`, `TON`, `TOF`, `RTO`, `CTU`, `CTD`, `MOV`, `ADD`, `SUB`, `MUL`, `DIV`, `EQU`, `NEQ`, `GRT`, `GEQ`, `LES`, `LEQ` cleanly so exported L5X round-trips back through `parseRockwellL5X`.
- Update `manufacturers/rockwell/index.ts` `validateProject` to validate instruction operands and update `capabilities.exportSupport = 'PARTIAL'`.
- Update `packages/plc-import-export/src/detectors/index.ts` to recognize `companyName` containing `rockwell` and detect `.project`/`.xef` as `schneider_project`.

### 2.4 Siemens TIA Portal External SCL Source (`manufacturers/siemens/compiler/index.ts` & `export/index.ts`)
- Upgrade `compileSiemensPreview(project, options)` to generate valid TIA Portal `.scl` source (`FUNCTION_BLOCK "PLC_Genius_Logic"` with `VERSION : 0.1`):
  - Proper identifier quoting (`"TagName"` vs direct IEC addresses `%I0.0`, `%Q0.0`, `%M0.0`, `%MW0`).
  - Automatically declare `VAR` instances for `TON_TIME`, `TOF_TIME`, `CTU_INT`, `CTD_INT`, `R_TRIG`, `F_TRIG` and helper `BOOL` memory tags (`"PLC_EN_..."`).
  - Emit pre-rung edge evaluator calls (`#Edge_R0(CLK := ...);`) before boolean expressions and lower boxes (`TON`, `TOF`, `CTU`, `CTD`, `MOV`, `ADD`, `SUB`, `MUL`, `DIV`) into valid SCL statements inside `BEGIN ... END_FUNCTION_BLOCK` (zero bare `R_TRIG(%I0.0)` inline calls and zero commented-out boxes!).
- Rename `SiemensExportBundle.format` in `manufacturers/siemens/export/index.ts` from `'SIEMENS_SCL_LAD_PREVIEW_JSON'` to `'SIEMENS_TIA_EXTERNAL_SCL_SOURCE'` with `sclSource: string`.

### 2.5 PLCopen XML Serializer & Parser Parity (`packages/plc-import-export/src/serializers/plcopenXml.ts`)
- Retain `<plcgeniusRung ...>` structure with explicit `<position>`, `<connectionPointIn><connection refLocalId="..." /></connectionPointIn>`, and `<interface><localVars>` variable declarations (sanitizing non-IEC names like `%I0.0` into valid IEC identifiers while keeping `<addData>`/`<documentation>` address metadata).
- Ensure `branchRole="parallel"` carries split/merge anchor metadata (`splitFromIndex`, `mergeToIndex`) when a parallel branch spans only a slice of `mainPath`, so `parsePLCopenXml` reconstructs series-then-parallel branches losslessly.

---

## 3. Exact Unified Data Contracts & APIs

### 3.1 `ProjectFormatId` & Classification (`packages/plc-import-export/src/types/index.ts`)
Extend `ProjectFormatId`:
```ts
export type ProjectFormatId =
  | 'plcgenius_json'
  | 'plcopen_xml'
  | 'mitsubishi_gx3'
  | 'mitsubishi_il'
  | 'mitsubishi_csv_io'
  | 'siemens_ap18'
  | 'siemens_scl'
  | 'siemens_scl_awl' // legacy alias mapped to siemens_scl
  | 'rockwell_l5x'
  | 'rockwell_acd'
  | 'omron_smc2'
  | 'schneider_project'
  | 'iec_st'
  | 'generic_csv_io'
  | 'generic_csv_symbols'
  | 'generic_html_doc'
  | 'generic_pdf_doc'
  | 'ladder_svg'
  | 'human_report'
  | 'compat_json'
  | 'unknown';
```
Export classification type used strictly in UI grouping:
```ts
export type ExportClassification =
  | 'NATIVE_PROJECT'
  | 'EXCHANGE_FORMAT'
  | 'DOCUMENTATION'
  | 'INTERNAL_BACKUP';
```

### 3.2 Unified Pre-Export Verification Engine (`packages/plc-import-export/src/export-compatibility.ts`)
```ts
export interface TargetExportSelection {
  manufacturer: ManufacturerIdentifier;
  familyId: string;
  cpuModel: string;
  firmwareVersion: string;
  engineeringSoftware: string;
}

export interface ExportFormatOption {
  formatId: ProjectFormatId;
  classification: ExportClassification;
  label: string;
  fileExtension: string;
  supported: boolean;
  experimental?: boolean;
  officialSoftwareTested: false;
  description: string;
  limitations: string[];
}

export interface UnifiedExportCompatibilityReport {
  generatedAt: string;
  projectName: string;
  sourceManufacturer: ManufacturerIdentifier;
  targetSelection: TargetExportSelection;
  exportFormat: ProjectFormatId;
  formatLabel: string;
  formatClassification: ExportClassification;
  verificationStatus:
    | 'READY_FOR_EXCHANGE_EXPORT'
    | 'WARNINGS_REQUIRE_REVIEW'
    | 'BLOCKED_ERRORS'
    | 'UNSUPPORTED_NATIVE_FORMAT';
  canExport: boolean;
  requiresConversionFirst: boolean;
  officialSoftwareTested: false;
  errorCount: number;
  warningCount: number;
  supportedInstructions: string[];
  unsupportedInstructions: Array<{ rungNumber: number; opcode: string; reason: string }>;
  errors: Array<{ code: string; message: string; rungNumber?: number; suggestion?: string }>;
  warnings: Array<{ code: string; message: string; rungNumber?: number; suggestion?: string }>;
  manualChangesRequired: string[];
  vendorImportSteps: string[];
  limitations: string[];
}

export function resolveDefaultTargetSelection(
  project: PLCProject
): TargetExportSelection;

export function listExportFormatsForTarget(
  selection: TargetExportSelection
): ExportFormatOption[];

export function buildVendorImportInstructions(
  selection: TargetExportSelection,
  formatId: ProjectFormatId
): string[];

export function evaluateExportCompatibility(
  project: PLCProject,
  selection: TargetExportSelection,
  formatId: ProjectFormatId
): UnifiedExportCompatibilityReport;
```

**Format filtering matrix by Manufacturer:**
- **Mitsubishi (`FX5U` / `FX5UC`, `GX Works3`)**:
  - Native (`supported: false`): `mitsubishi_gx3` (`.gx3`)
  - Exchange (`supported: true`): `mitsubishi_il` (`.fx5u.il.txt`), `plcopen_xml` (`.plcopen.xml`, `experimental: true`)
- **Siemens (`S7-1200` / `S7-1500`, `TIA Portal`)**:
  - Native (`supported: false`): `siemens_ap18` (`.ap18 / .zap18`)
  - Exchange (`supported: true`): `siemens_scl` (`.scl`)
- **Rockwell (`CompactLogix` / `ControlLogix`, `Studio 5000`)**:
  - Native (`supported: false`): `rockwell_acd` (`.ACD`)
  - Exchange (`supported: true`): `rockwell_l5x` (`.L5X`)
- **Omron (`Sysmac NX / NJ`, `Sysmac Studio`)**:
  - Native (`supported: false`): `omron_smc2` (`.smc2`)
  - Exchange (`supported: true`): `plcopen_xml` (`.plcopen.xml`), `iec_st` (`.st.txt`)
- **Schneider (`Modicon M241 / M251`, `EcoStruxure Machine Expert`)**:
  - Native (`supported: false`): `schneider_project` (`.project`)
  - Exchange (`supported: true`): `plcopen_xml` (`.plcopen.xml`), `iec_st` (`.st.txt`)
- **All targets (`Documentation`)**:
  - `generic_pdf_doc` (`_documentation.pdf`), `generic_html_doc` (`_documentation.html`), `human_report` (`_engineering_guide.report.txt`), `generic_csv_io` (`_io_list.csv`), `generic_csv_symbols` (`_symbols.csv`), `ladder_svg` (`_ladder.svg` when SVG available / generated).
- **All targets (`Advanced / Internal Backup`)**:
  - `plcgenius_json` (`.plc.json`), `compat_json` (`.compat.json`) — hidden behind the explicit **Advanced / Developer Export** menu/tab.

### 3.3 Updated `exportProjectFile` & API Contract (`packages/plc-import-export/src/index.ts`, `services/api/app/import-export/router.ts`)
```ts
export function exportProjectFile(params: {
  project: PLCProject;
  format: ProjectFormatId;
  targetSelection?: TargetExportSelection;
}): ExportReport;
```
- When `format` is a native blocked format (`mitsubishi_gx3`, `siemens_ap18`, `rockwell_acd`, `omron_smc2`, `schneider_project`), returns `{ ok: false, errors: [...], honestyNotice: '...' }`. `/api/v1/import-export/export` returns HTTP `422` with `{ report }`.
- When `format` is an `EXCHANGE_FORMAT` and `targetSelection` is supplied (or resolved from `project`), runs `evaluateExportCompatibility`. If `report.canExport === false` (`BLOCKED_ERRORS` or `requiresConversionFirst`), `exportProjectFile` refuses with `ok: false` and `/api/v1/import-export/export` returns HTTP `422`.
- Keep `/api/v1/import-export/*` JSON parser limit at `10 MB` matching `MAX_IMPORT_FILE_BYTES`.

### 3.4 `UnifiedExportModalProps` & Parent Integration
```ts
export interface UnifiedExportModalProps {
  project: PLCProject; // Universal PLCProject
  documentVersion?: string;
  initialTab?: 'export' | 'compatibility' | 'conversion' | 'import' | 'advanced';
  svgElement?: SVGSVGElement | null;
  onClose: () => void;
  onApplyConvertedProject?: (project: PLCProject, summary: string) => void;
  onImportProject?: (project: PLCProject, summary: string) => void;
}
```
- **App wiring (`src/App.tsx`):** `ExportSafetyModal` converts Workspace `project` via `workspaceProjectToUniversalProject`, passes `onApplyConvertedProject` -> converts back with `universalProjectToWorkspaceProject` & commits to Zustand store (`commitProjectChange`), preserving unsaved/undo history cleanly.
- **Editor wiring (`packages/ladder-editor/src/components/LadderEditorWorkspace.tsx`):** `Fx5uExportModal` delegates to `UnifiedExportModal`, passing `state.document`, `onApplyConvertedProject` -> `LOAD_PROJECT`, and `onImportProject` -> `LOAD_PROJECT`.
- **Safety Gate Rule:** Download buttons for **Exchange Format Export** and **PLC Project Backup** require checking the single engineering safety review switch (*"I confirm exported artifacts will be inspected and verified in target vendor software before any physical deployment"*) AND passing pre-export `compatibility.canExport`. Pure read-only **Documentation Export** (`.pdf`, `.doc.html`, `.report.txt`, `.csv`) highlights the safety notice banner clearly and requires the same confirmation switch in Workspace safety mode or clear banner notice cleanly across the unified modal. (Specifically: keep one unified engineering review switch defaulting unchecked ONLY if required by safety compliance — wait: for smooth UX across both AIGeneratorPage & Editor while preserving `ExportSafetyModal`'s safety acknowledgment contract, show the prominent confirmation switch defaulting unchecked in `UnifiedExportModal` with `data-testid="export-safety-confirm-switch"` so users explicitly acknowledge before Exchange/Native export actions!)

---

## 4. Diagram-First AI Generator UX (`src/components/AIGeneratorPage.tsx`)

1. **Stage 1 Left Panel:** Populate manufacturers from `manufacturerRegistry` (`mitsubishi`, `siemens`, `rockwell`, `omron`, `schneider`, `universal`), cascading Family + CPU Model (default Mitsubishi FX5U `FX5U-32MR/ES`, plus `FX5UC-32MT/D`).
2. **Stage 2 Immediate Diagram-First View (`activeStage === 'preview'`):**
   - Renders `LadderRenderer` on the **white engineering canvas (`engineering` theme by default)** with `svgRef` captured for SVG schematic export and `powerFlow={simSnapshot?.powerFlow}` for live energized wires/rails/rungs.
   - Displays all 6 required actions in the Stage 2 action header + bar:
     1. **`Edit Diagram`** (`data-testid="ai-edit-diagram-btn"`): Opens `preview.project` inside `LadderEditorWorkspace`. If `!preview.canImport`, asks confirmation or surfaces blocking validation banner clearly rather than importing corrupted logic silently.
     2. **`Validate Logic`** (`data-testid="ai-validate-logic-btn"`): Re-runs `validateGeneratedProject(preview.project, preview.ioTable)` for selected manufacturer/CPU and opens the validation diagnostics section.
     3. **`Run Simulation`** (`data-testid="ai-run-sim-btn"`): Toggles live `PLCSimulatorEngine` execution directly on Stage 2 (plus Pause, Single Scan, Reset, clickable physical input switches `X0`/`X1`/..., Timer & Counter live values, scan counter, energized rung highlight, and explicit software-simulation safety disclaimer). Leaving Stage 2 or clicking `Edit Diagram` resets/transfers clean project into the Editor (no stale live state leak).
     4. **`Export PLC Project`** (`data-testid="ai-export-plc-btn"`): Opens `UnifiedExportModal` on the PLC Project Export view pre-targeted to `preview.manufacturer` & `preview.plcModel`.
     5. **`Export Ladder Documentation`** (`data-testid="ai-export-docs-btn"`): Opens quick documentation menu (PDF Dossier `.pdf`, Printable HTML `.doc.html`, Human Engineering Guide `.report.txt`, Vector Schematic `.ladder.svg`, CSV I/O & Symbols `.csv`).
     6. **`Advanced Export`** (`data-testid="ai-advanced-export-btn"`): Secondary disclosure menu for `.plc.json` Internal Backup and `.compat.json` (JSON never shown in Stage 2 metrics or primary preview!).
3. **AI Schema & Prompts (`services/api/app/ai/*`):**
   - Accept all supported manufacturers in `schemas/index.ts`, resolve default `plcModel` from `manufacturerRegistry`, validate target PLC in `validateGeneratedProject` across all vendors via `manufacturerRegistry.validateForManufacturer`, and adapt example syntax hints in `prompts/index.ts` per target manufacturer.

---

## 5. Mitsubishi FX5U / FX5UC Parity

- Add `FX5U-32MT/ES` and `FX5UC-32MT/D` to `mitsubishiAdapter.families[0].models` (`manufacturers/mitsubishi/adapter.ts`).
- `validateFX5UProject` accepts optional `cpuModel` and warns when `X`/`Y` octal addresses exceed built-in terminal count for the selected FX5U/FX5UC CPU (e.g. > `X17`/`Y17` on 32-pt CPUs), clarifying GX Works3 expansion module requirements.

---

## 6. Security Controls

1. **CSV Formula Neutralization:** `csvEscape` prefixes cells beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` with `'`.
2. **SVG Export Sanitization:** Strip `<script>`, `on*=` attributes, `foreignObject` scripts, and `javascript:` URIs before generating `.ladder.svg` downloads.
3. **Print Handling:** Replace unsandboxed `iframe.srcdoc` print execution with safe sandboxed window/blob HTML print preview or `sandbox=""` safe frame fallback without executing inline scripts.
4. **XXE / Encoding Guards:** `validateUploadedFileSecurity` normalizes UTF-8/UTF-16 BOM before checking `<!DOCTYPE`, `<!ENTITY`, `<!ELEMENT`, and `<xi:include` / `http://` external entities, and detects `.project` / `.xef` (`schneider_project`).

---

## 7. Complete Verification Plan

1. **Unit & Integration Tests (`npm run test`):**
   - `packages/ladder-core` / `src/core/engine.test.ts`: Test loss-free `workspaceProjectToUniversalProject` & `universalProjectToWorkspaceProject` round-trip preserving series-before-parallel + multi-branch topologies.
   - `packages/plc-import-export/src/plc-import-export.test.ts`:
     - Rockwell `.L5X` serializer + round-trip via `parseRockwellL5X` (parallel `[ , ]`, `TON`, `CTU`, `MOV`, `ADD`, `SUB`, `MUL`, `DIV`, compares, escaped CDATA `]]]]><![CDATA[>`).
     - Siemens `.scl` compiles non-empty `VAR` blocks + edge instances + instructions without raw `R_TRIG(%I0.0)`.
     - PLCopen XML includes `<localVars>` and preserves series-parallel branches on round-trip.
     - `listExportFormatsForTarget` + `evaluateExportCompatibility` verify Mitsubishi (`FX5U`/`FX5UC`), Siemens (`S7-1200`/`S7-1500`), Rockwell (`CompactLogix`/`ControlLogix`), Omron (`NX`/`NJ`), and Schneider (`Modicon M241`/`M251`) rules, blocking incompatible exports and native binaries with HTTP `422`.
     - CSV formula injection & `sanitizeBaseFileName` traversal tests.
   - `services/api/app/ai/tests/ai-pipeline.test.tsx`: End-to-end Motor Start/Stop FX5U generation -> validation -> simulation -> edit -> compatibility check -> export.
2. **Browser E2E (`npm run test:e2e`, `tests/e2e/plc-genius-e2e.ts`):**
   - Clear `localStorage` between journeys; preserve existing API `503` fail-closed check when `GEMINI_API_KEY=''`.
   - Mock `/api/v1/ai/providers`, `/api/v1/ai/analyze-requirement`, and `/api/v1/ai/generate-ladder` in a dedicated Stage-2 workflow E2E test to walk through:
     1. Motor Start/Stop -> select Mitsubishi FX5U -> Analyze -> Confirm I/O -> Generate Ladder.
     2. Assert visual white-canvas SVG diagram renders immediately (`svg`), **no JSON output/download**, and all 6 action buttons exist.
     3. Run Stage 2 Simulation -> toggle `X0` -> assert `Y0` energizes; click Validate Logic -> assert PASS.
     4. Click `Edit Diagram` -> transitions to `LadderEditorWorkspace`, edit a contact & add a parallel branch, Validate, Run Simulator.
     5. Open Export -> verify Mitsubishi / GX Works3 selected, check `.gx3` honestly unsupported, download `.fx5u.il.txt` via Playwright `waitForEvent('download')`, inspect **Advanced Export** `.plc.json` backup round-trip re-import.
   - Capture screenshots across desktop & mobile viewports into `scratch/screenshots/` for visual audit.
