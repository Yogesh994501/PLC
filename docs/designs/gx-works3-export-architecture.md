# Design Spec: Mitsubishi GX Works3 Export Architecture & Export Center

**Status:** Approved for Implementation (Goldfish Review Triaged & Resolved — `97b8a68a-4fe2-455a-b36b-4004ad846b63`)  
**Scope:** Mitsubishi MELSEC iQ-F (`FX5U` / `FX5UC`) export pipeline, modular `packages/plc-import-export` architecture, honest GX Works3 exchange formats, Export Center UI, repeatable verification harness, and regression tests.  
**Parent Spec:** [diagram-first-and-native-export.md](file:///c:/Users/yy003/Downloads/plc-genius/docs/designs/diagram-first-and-native-export.md)  
**Research Record:** [gx-works3-export-compatibility.md](file:///c:/Users/yy003/Downloads/plc-genius/docs/manufacturers/mitsubishi/gx-works3-export-compatibility.md)

---

## 1. Phase 1 Audit Summary & Identified Gaps

Inspecting the existing codebase revealed:
1. **Internal Representation:** `packages/shared-types/src/index.ts` defines `PLCProject -> programs[] -> networks[] -> rungs[] -> { elements, mainPath, branches, connectivity, outputInstructions }`.
2. **Mitsubishi Instruction Mapping, Compiler, Validation & Simulator Gaps:**
   - `manufacturers/mitsubishi/fx5u/instructions/catalogue.ts` lacks 5 documented companion comparisons (`LD<=`, `AND<=`, `OR<=`, `OR>=`, `OR<>`), causing false `unsupported` markings.
   - `manufacturers/mitsubishi/fx5u/compiler/il-compiler.ts` line 356 only compiles `program?.networks[0]` (`const network = targetNetwork ?? program?.networks[0]`), dropping `networks[1+]` and `programs[1+]`. `MitsubishiRungIR` lacks `programName`/`networkId`/`networkName`, `MitsubishiProgramIR` needs `networkCount`, and operand extraction at line 313 must match `validator.ts` (`device + PT/PV` for timers/counters; `operands` falling back to `el.device` for single-operand ops).
   - `packages/plc-validation/src/logicDiagnostics.ts` (`SUPPORTED_SIMULATOR_OPCODES`) and `packages/plc-simulator/src/engine.ts` lack `DMOV`, `FMOV`, `BMOV`, `XCH`, `AND*`/`OR*` compare mnemonics (`AND=..OR<>`), and 4-operand `(s, d, n1, n2)` `SFTL`/`SFTR`, which would falsely fail pre-export validation/simulation on the 8-feature FX5U fixture.
   - `validateUniversalProject` (`packages/ladder-core/src/validation.ts:82-95`), `validateFX5UProject` (`validator.ts:534-565`), and `evaluateExportCompatibility` (`export-compatibility.ts:555-573`) lack null/array guards for corrupted/incomplete projects (e.g. `programs: undefined` or null `el.device`).
3. **Exchange Formats & Multi-Network SVG Bugs:**
   - `packages/plc-import-export/src/serializers/plcopenXml.ts` emits non-standard `<plcgeniusRung>` wrappers inside `<LD>`, puts `<variable>` before `<connectionPointOut />`, puts `<expression>` inside `<block><inputVariables>` instead of separate `<inVariable>` nodes, lacks `<configurations><configuration><globalVars>`, and misses `el.operands` during variable harvesting.
   - No **GX Works3 Global Label CSV** serializer (`UTF-16LE` with `0xFF 0xFE` BOM, `\t`, `\r\n`, quoted 6 columns excluding `SM`/`K`/`H`).
   - No **MELSEC iQ-F Structured Text (`mitsubishi_st`)** serializer, and `case 'iec_st'` in `packages/plc-import-export/src/index.ts:483` currently emits Mitsubishi IL instead of IEC Structured Text.
   - `ladder_svg` inside `packages/plc-import-export/src/index.ts:512` emits a dummy `<text>PLC GENIUS Diagram</text>` placeholder when `svgMarkup` is omitted (which happens in `LadderEditorWorkspace` / `Fx5uExportModal` and multi-network diagrams).
   - `collectInstructionsSummary` (`export-compatibility.ts:440`) wrongly classifies unknown opcodes as `supported`, instead of resolving `findFX5UInstruction` and marking unknown opcodes unsupported.
   - `POST /api/v1/import-export/export` (`services/api/app/import-export/router.ts:63`) uses `res.json({ report })`, corrupting `Uint8Array` `binaryBytes` (`pdf`, UTF-16LE CSV) unless `binaryBase64` / download transport is supported; `server.ts` needs `largeJsonParser` (`15mb`) on new `/preview` & `/report` endpoints.
4. **Module Architecture & UI Gaps:**
   - `packages/plc-import-export/src/` lacks the requested modular classes (`ExportFormatRegistry`, `ExportCompatibilityChecker`, `ExportReportGenerator`, `ManufacturerExportAdapter`, `MitsubishiFX5UExporter`, `ExportManager`).
   - `UnifiedExportModal.tsx` needs the **MITSUBISHI FX5U — EXPORT CENTER** telemetry preview card, selected-format tracking, and the 4 explicit actions (`Validate Before Export`, `Preview Export`, `Export File`, `View Export Report`) alongside preserved existing E2E hooks (`native-format-mitsubishi_gx3`, `download-mitsubishi_il-btn`, etc.).

---

## 2. Exact File Layout & Module Architecture (Phase 3)

Keep existing exports in `packages/plc-import-export/src/index.ts` working cleanly while adding structured modules:

```
c:\Users\yy003\Downloads\plc-genius\packages\plc-import-export\src\
├── architecture/
│   ├── ExportFormatRegistry.ts       # Registers formats with honest classifications & officialSoftwareTested: false
│   ├── ExportCompatibilityChecker.ts # Evaluates universal + FX5U CPU/FW/devices/instructions & preview summary
│   ├── ExportReportGenerator.ts      # Structured & formatted export/compatibility reports
│   ├── ManufacturerExportAdapter.ts  # Interface + Mitsubishi & Generic vendor adapters
│   ├── MitsubishiFX5UExporter.ts     # Mitsubishi FX5U exporter built over Universal PLCProject + FX5U IR
│   └── ExportManager.ts              # Orchestrator: validate -> preview -> export -> report
├── serializers/
│   ├── gx3IecXml.ts                  # Strict IEC 61131-10 TC6 0201 XML serializer for GX Works3 (.gx3.xml)
│   ├── gx3LabelCsv.ts                # UTF-16LE BOM Tab-delimited GX Works3 Global Label CSV (.gx3.labels.csv)
│   ├── fx5uStructuredText.ts         # MELSEC iQ-F Structured Text (.fx5u.st.txt) + portable IEC ST (.st.txt)
│   ├── ladderSvg.ts                  # Deterministic multi-network SVG generator for ladder_svg
│   ├── plcopenXml.ts                 # Standards-compliant base serializer/helpers
│   └── rockwellL5x.ts
```

### 2.1 Public Types & Contracts (`packages/plc-import-export/src/types/index.ts`)

Extend `ProjectFormatId` (and clean up dead `'mitsubishi_csv_io'` unless aliased cleanly — remove unused or alias safely in compatibility lookup; standardize `compat_json` classification as `'INTERNAL_BACKUP'` across both `export-compatibility.ts` and `compatibility/index.ts`):
- `'gx3_iec61131_xml'` -> Extension: `.gx3.xml`, Classification: `'EXCHANGE_FORMAT'`, `experimental: true`, `officialSoftwareTested: false`.
- `'gx3_label_csv'` -> Extension: `.gx3.labels.csv`, Classification: `'EXCHANGE_FORMAT'`, `experimental: true`, `officialSoftwareTested: false` (`Uint8Array` UTF-16LE + BOM `0xFF, 0xFE`).
- `'mitsubishi_st'` -> Extension: `.fx5u.st.txt`, Classification: `'EXCHANGE_FORMAT'`, `experimental: true`, `officialSoftwareTested: false`.

Standardize honesty flag across all types: **`officialSoftwareTested: false`** (reserving `verifiedInOfficialSoftware: false` strictly inside legacy `GXWorks3CompatibilityReport`).

Define concrete TypeScript interfaces & method signatures:

```ts
export interface ExportPreviewSummary {
  plcModel: string;
  cpuType: string;
  engineeringSoftware: string;
  softwareVersion: string;
  networkCount: number;
  rungCount: number;
  instructionCount: number; // total contacts + coils + instructions across all networks
  deviceCount: number;      // unique non-constant (excl. K/H) device addresses referenced across elements + operands
  supportedInstructions: string[];
  unsupportedInstructions: Array<{ rungNumber: number; opcode: string; reason: string }>;
  compatibilityWarnings: Array<{ code: string; message: string; rungNumber?: number }>;
  blockingErrors: Array<{ code: string; message: string; rungNumber?: number }>;
  readyForExport: boolean;
}

export interface StructuredExportReport {
  generatedAt: string;
  projectName: string;
  formatId: ProjectFormatId;
  formatName: string;
  classification: ExportClassification;
  officialSoftwareTested: false;
  targetSelection: TargetExportSelection;
  preview: ExportPreviewSummary;
  compatibility: UnifiedExportCompatibilityReport;
  artifactSummary?: { fileName: string; mimeType: string; byteLength: number };
  warnings: string[];
  errors: string[];
  honestyNotice: string;
}

export interface ManufacturerExportAdapter {
  readonly manufacturerId: ManufacturerIdentifier | 'generic';
  supportsFormat(formatId: ProjectFormatId, selection: TargetExportSelection): boolean;
  validateTarget(
    project: PLCProject,
    selection: TargetExportSelection,
    formatId: ProjectFormatId
  ): UnifiedExportCompatibilityReport;
  buildPreview(
    project: PLCProject,
    selection: TargetExportSelection,
    formatId: ProjectFormatId
  ): ExportPreviewSummary;
  exportArtifact(params: {
    project: PLCProject;
    selection: TargetExportSelection;
    formatId: ProjectFormatId;
    svgMarkup?: string;
    compat: UnifiedExportCompatibilityReport;
    steps: ExportPipelineStep[];
    warnings: string[];
  }): ExportReport;
}
```

And concrete class signatures:
- `ExportFormatRegistry`:
  - `getFormat(formatId: ProjectFormatId): FormatCapabilityDescriptor | undefined`
  - `listAllFormats(): FormatCapabilityDescriptor[]`
  - `listForTarget(selection: TargetExportSelection): ExportFormatOption[]`
  - `classifyFormat(formatId: ProjectFormatId): ExportClassification`
- `ExportCompatibilityChecker`:
  - `check(project: PLCProject, selection: TargetExportSelection, formatId: ProjectFormatId): UnifiedExportCompatibilityReport`
  - `summarize(project: PLCProject, selection: TargetExportSelection, formatId: ProjectFormatId): ExportPreviewSummary`
- `ExportReportGenerator`:
  - `generateStructuredReport(params: { project: PLCProject; selection: TargetExportSelection; formatId: ProjectFormatId; compatibility: UnifiedExportCompatibilityReport; preview: ExportPreviewSummary; artifact?: ExportArtifact; errors?: string[]; warnings?: string[] }): StructuredExportReport`
  - `formatTextReport(project: PLCProject, compatibility: UnifiedExportCompatibilityReport, structured?: StructuredExportReport): string`
- `MitsubishiFX5UExporter implements ManufacturerExportAdapter`:
  - `serializeToGx3IecXml(project: PLCProject, selection: TargetExportSelection): { xml: string; warnings: string[] }`
  - `serializeToGx3GlobalLabelCsv(project: PLCProject): { utf8Preview: string; utf16leBytes: Uint8Array; warnings: string[] }`
  - `serializeToFx5uStructuredText(project: PLCProject, selection: TargetExportSelection): { text: string; warnings: string[] }`
  - `serializeToFx5uInstructionList(project: PLCProject, selection: TargetExportSelection): { text: string; warnings: string[] }`
- `ExportManager`:
  - `validateBeforeExport(project: PLCProject, selection: TargetExportSelection, formatId: ProjectFormatId): UnifiedExportCompatibilityReport`
  - `previewExport(project: PLCProject, selection: TargetExportSelection, formatId: ProjectFormatId): { summary: ExportPreviewSummary; compatibility: UnifiedExportCompatibilityReport; previewReport: ExportReport }`
  - `exportProject(params: { project: PLCProject; format: ProjectFormatId; targetSelection?: TargetExportSelection; svgMarkup?: string }): ExportReport`
  - `buildReport(params: { project: PLCProject; format: ProjectFormatId; targetSelection?: TargetExportSelection; svgMarkup?: string }): StructuredExportReport`

*Documentation Gating Rule:* `EXCHANGE_FORMAT` exports (`gx3_iec61131_xml`, `gx3_label_csv`, `mitsubishi_il`, `mitsubishi_st`, `plcopen_xml`, `siemens_scl`, `rockwell_l5x`, `iec_st`) are strictly **blocked** (`canExport: false`) when errors or unsupported instructions exist. `DOCUMENTATION` and `INTERNAL_BACKUP` exports remain exportable on invalid projects so engineers can print/inspect diagnostics, while embedding explicit error notices inside the generated artifacts.

---

## 3. Exact Exchange Format Specifications (Phase 4)

### 3.1 `gx3_iec61131_xml` — Strict IEC 61131-10 TC6 0201 XML (`SH-081215ENG`)
Target GX Works3 import path: `[Project] -> [Import File] -> [IEC61131-10 XML Format]`.
Exact XSD-aligned structure:
- XML comment header sanitizing any `--` sequence cleanly.
- `<project xmlns="http://www.plcopen.org/xml/tc6_0201">`
  - `<fileHeader companyName="Mitsubishi Electric (Target)" productName="<cpuModel>" productVersion="1.0" creationDateTime="..." />`
  - `<contentHeader name="<safeProjectName>" modificationDateTime="...">` with `<coordinateInfo><fbd>...</fbd><ld><scaling x="1" y="1" /></ld><sfc>...</sfc></coordinateInfo>`
  - `<types><dataTypes />`
    - `<pous>` — one `<pou name="<safePouName>_N<idx>" pouType="program">` per non-empty network (ensuring unique IEC identifiers via `toSafeIecVarName` + index suffix when needed!):
      - `<interface><externalVars>` declaring each non-constant, non-SM variable used in that network (matching configuration `<globalVars>`), excluding duplicate names (`Map` keyed by normalized device address + unique IEC identifier resolution).
      - `<body><LD>`:
        - ONLY valid TC6 0201 LD child elements inside `<LD>` (NEVER `<plcgeniusRung>` directly inside `<LD>`!):
        - `<leftPowerRail localId="1" width="10" height="..."><position x="0" y="0" /><connectionPointOut formalParameter="none" /></leftPowerRail>`
        - Per rung (`!rung.enabled` emitted cleanly as an IEC `<comment>` explaining disabled rung or skipped logic; never silent):
          - Standard IEC `<comment localId="..." width="680" height="24"><position .../><content><xhtml xmlns="http://www.w3.org/1999/xhtml">Rung N: Label — Comment</xhtml></content></comment>`
          - Child element order inside `<contact>` and `<coil>` strictly follows TC6 0201 sequence: `<position /> -> <connectionPointIn><connection refLocalId="..." />...</connectionPointIn> -> <connectionPointOut /> -> <variable>`!
          - Branch splits/merges use real `connectionPointIn` fan-in (`refLocalId` referencing upstream node or `leftPowerRail`, and merge node collecting `<connection refLocalId="..." />` from BOTH primary path tail AND parallel branch tail!).
          - `<block>` elements (`MOV`, `DMOV`, `ADD`, `SUB`, `MUL`, `DIV`, `INC`, `DEC`, `TON`, `CTU`, compares, `SFTL`, `SFTR`):
            - Separate `<inVariable localId="..."><position .../><connectionPointOut /><expression>...</expression></inVariable>` nodes OUTSIDE `<block>`, connected via `<inputVariables><variable formalParameter="..."><connectionPointIn><connection refLocalId="..." /></connectionPointIn></variable></inputVariables>`, and `<outputVariables>` / `<outVariable>` when writing registers (`EN`/`ENO` power rail connectivity preserved via `refLocalId`!).
          - **Timer/Counter naming rule:** Declare FB instances as `TON_T0` (`TON`) / `CTU_C0` (`CTU`) separately from bit/word variable `T0` / `C0` (`BOOL` / `INT`) — never collide identical identifier as both `<TIME />` variable and `TON` instance name!
          - Type mapping uses valid IEC 61131-10 tags only (`BOOL`, `INT`, `DINT`, `WORD`, `DWORD`, `REAL`, `TIME`, `STRING` -> `<string length="32" />` or valid derived type — never non-standard `<STRUCT />` tag directly).
        - `<rightPowerRail localId="..." width="10" height="..."><position .../><connectionPointIn><connection refLocalId="finalCoilOrEndId" />...</connectionPointIn></rightPowerRail>`
  - `<instances><configurations><configuration name="FX5U_Config"><resource name="<safeCpu>">`
    - `<globalVars>` holding all project non-constant, non-`SM` tags collected across BOTH `el.device` AND `el.operands`, with Mitsubishi AT address (`AT %` / `address="X0"` attribute / `<address>`).
    - `<task>` / `<pouInstance>` binding the program POUs cleanly.
- **`parsePLCopenXml` Backward Compatibility:** Upgrade `parsers/plcopenXml.ts` so it parses BOTH legacy `<plcgeniusRung>` AND standard `<comment>` + `connectionPointIn` `refLocalId` fan-in/parallel graphs smoothly!

### 3.2 `gx3_label_csv` — GX Works3 Global Label CSV (UTF-16LE + BOM + Tab TSV)
Target GX Works3 import path: Right-click **Global Label -> Global -> Read from CSV File** (`SH-081215ENG`).
- **Pure JS UTF-16LE + BOM Encoder:** Build `Uint8Array(2 + str.length * 2)` starting with `[0xff, 0xfe]`, then for each code unit `str.charCodeAt(i)`: write `[code & 0xff, (code >> 8) & 0xff]`. Works identically in Browser and Node (no `Buffer` dependency).
- **HTTP Transport (`router.ts`):** Include `binaryBase64?: string` on JSON export responses when `artifact.binaryBytes` exists AND support `?download=raw` if needed, while UI executes `ExportManager` directly client-side.
- **Exact Schema & Device Rules:**
  - Collect unique devices from BOTH `el.device` and `el.operands` across all programs/networks/rungs.
  - **Exclude `SM` special relays** (fixed system labels in GX Works3) and **exclude constants (`K`, `H`, numeric, `T#`)**.
  - Quote **ALL 6 columns** on every row, separated by `\t`, terminated with `\r\n`, escaping `"` as `""`:
    `"Class"\t"Label Name"\t"Data Type"\t"Constant"\t"Device"\t"Comment"`
  - Row values:
    - `Class`: `"VAR_GLOBAL"`
    - `Label Name`: IEC/GXW3-safe unique symbol (`START_PB`, fallback `DEV_X0`, deduped if empty/reused across distinct devices)
    - `Data Type`: Mapped cleanly to GX Works3 standard strings (`BOOL` -> `"Bit"`, `INT` -> `"Word [Signed]"`, `DINT` -> `"Double Word [Signed]"`, `WORD` -> `"Word [Unsigned]/Bit String [16-bit]"`, `TIME` -> `"Timer"`/`"Time"`, etc.) — using documented GX Works3 CSV types (`"Bit"`, `"Word [Signed]"`, `"Double Word [Signed]"`, `"Word [Unsigned]/Bit String [16-bit]"`, `"Timer"`, `"Counter"`, `"STRING(32)"`).
    - `Constant`: `""`
    - `Device`: Normalized FX5U address (`X0`, `Y0`, `M0`, `L0`, `F0`, `T0`, `C0`, `D0`) — **never** altered by formula prefixing!
    - `Comment`: Comment string (formula-neutralized `'` ONLY inside `"Comment"` if starting with `=+\-@\t`).

### 3.3 `mitsubishi_st` (`fx5uStructuredText.ts`) & Fixing `iec_st`
- Emits deterministic MELSEC iQ-F FX5U Structured Text derived from `LogicalExpression` trees across ALL `programs[].networks[].rungs[]`:
  - **Edges (`LDP`/`LDF`/`ANDP`/`ANDF`/`ORP`/`ORF`):** Allocate a **unique** `R_TRIG` / `F_TRIG` instance per edge element occurrence (`Trig_R1_E2(CLK := X0);`), called **unconditionally once per scan** at the top of the POU before IF logic so `Q` is valid throughout the scan even if shared across branches!
  - **Timers (`OUT T`) & Counters (`OUT C`) + `RST T`/`RST C`:** Emit unconditional IEC/FX5U FB calls (`TON_T0(IN := <cond>, PT := T#5000MS);` using `timebaseMs * preset`, mapping `T0` done bit to `TON_T0.Q`, and `CTU_C0(CU := <cond>, RESET := <rstCond>, PV := 10);` wiring any `RST C0` rung directly into `RESET` or explicit reset state) — never conditional `IF cond THEN TON(...)`!
  - **Constants & Operations:** Convert `K100 -> 100`, `HFF -> 16#FF`, `DMOV`/`MOV`, arithmetic `+`/`-`/`*`/`/` (noting FX5U `DIV` quotient/remainder behavior in ST comments), comparisons, `SET`/`RST` (`IF <cond> THEN Y1 := TRUE; END_IF;`), `SFTL`/`SFTR` mapped cleanly or explicitly commented as MELSEC bit-shift helpers.
  - Sanitize `*)` inside ST comments (`(* ... *)`).
- Fix existing `case 'iec_st'` in `ExportManager` / `index.ts:483` so it emits genuine portable IEC 61131-3 ST (NOT Mitsubishi IL!).

### 3.4 Multi-Network SVG (`ladderSvg.ts`) + Format Registry & Detector Cleanup
- Implement `serializeProjectToLadderSvg(project)` rendering ALL `programs[].networks[]` stacked vertically in engineering style (left/right power rails, rung headers, contacts, coils, instruction boxes, parallel branches, comments), sanitized via `sanitizeSvgForExport`. Used automatically by `ExportManager` for `ladder_svg` whenever `svgMarkup` is absent or multi-network rendering is required, AND pass `svgElement` cleanly through `LadderEditorWorkspace -> Fx5uExportModal -> UnifiedExportModal` when available.
- Fix `collectInstructionsSummary` to use `findFX5UInstruction` (for Mitsubishi) and mark unknown opcodes explicitly inside `unsupported` (never in `supported`).
- Upgrade `detectors/index.ts` to decode UTF-16LE BOM bytes cleanly and recognize `.gx3.labels.csv` (`gx3_label_csv`), `.fx5u.st.txt` (`mitsubishi_st`), and `.gx3.xml` (`gx3_iec61131_xml` / `plcopen_xml`).

---

## 4. FX5U Compiler, Instruction Catalogue, Validation & Simulator Upgrades

1. **`manufacturers/mitsubishi/shared/types.ts` & `il-compiler.ts`:**
   - Add `networkCount: number` and `networks: Array<{ programId: string; programName: string; networkId: string; networkName: string; rungCount: number }>` to `MitsubishiProgramIR`; add `programName`, `networkId`, `networkName` to `MitsubishiRungIR`.
   - Iterate ALL `project.programs` and ALL `program.networks` (when `targetNetwork` is omitted) preserving exact rung ordering and continuous `stepNumber`, emitting network separator comments `; --- Program: ... | Network: ... ---` when more than 1 network exists.
   - Align `il-compiler.ts` operand extraction with `validator.ts:26-59`.
2. **`manufacturers/mitsubishi/fx5u/instructions/catalogue.ts`:**
   - Add missing `LD<=` (`aliases: ['CMP_LE', 'LE']`, `universalMapping.universalOpcode: 'LD<='`), `AND<=`, `OR<=`, `OR>=`, `OR<>` with complete `JY997D55701` metadata.
3. **`packages/plc-validation/src/logicDiagnostics.ts` & `packages/plc-simulator/src/engine.ts`:**
   - Add `DMOV`, `FMOV`, `BMOV`, `XCH`, and `AND=/AND<>/AND>/AND>=/AND</AND<=`, `OR=/OR<>/OR>/OR>=/OR</OR<=` to `SUPPORTED_SIMULATOR_OPCODES`, `isOutputInstruction`, and comparator/instruction execution (and support `AND<>` / `OR<>` as valid `DIV` zero-guards).
   - Handle 4-operand FX5U `SFTL`/`SFTR` gracefully alongside 3-operand `SHL`/`SHR`.
4. **Corrupted-Project Defensive Guards:**
   - Guard `project.programs`, `program.networks`, `network.rungs`, `rung.elements`, `rung.branches`, `rung.outputInstructions`, and `el.device` across `validateUniversalProject`, `validateFX5UProject`, `collectInstructionsSummary`, and `ExportCompatibilityChecker` so incomplete/malformed project JSONs return clean structured error diagnostics instead of throwing `TypeError`.
5. **Server Routes (`server.ts` & `services/api/app/import-export/router.ts`):**
   - Mount `largeJsonParser` (`15mb`) on `/api/v1/import-export/preview` and `/api/v1/import-export/report` in `server.ts`.
   - Add `POST /api/v1/import-export/preview` and `POST /api/v1/import-export/report` in `router.ts`, and include `binaryBase64` whenever `report.artifact?.binaryBytes` is populated.

---

## 5. Export Center UI (`MITSUBISHI FX5U — EXPORT CENTER`)

Inside `src/components/UnifiedExportModal.tsx` (opened via Workspace Export, Editor `Fx5uExportModal`, and AI Stage 2 `Export PLC Project`):
- Keep existing `data-testid`s intact (`export-target-manufacturer`, `export-safety-confirm-switch`, `native-format-mitsubishi_gx3` preserving badge text **`UNSUPPORTED NATIVE BINARY`**, `download-mitsubishi_il-btn`, `advanced-download-plcgenius_json`, `close-export-modal-btn`, `#conv-target-mfg`).
- Add `selectedExportFormat: ProjectFormatId` state (default `'gx3_iec61131_xml'` when Mitsubishi, first exchange format otherwise) so card selection works cleanly alongside per-card download buttons.
- When `targetSelection.manufacturer === 'mitsubishi'`:
  - Render heading **`MITSUBISHI FX5U — EXPORT CENTER`** and **Export Preview & Telemetry Card** displaying:
    - **PLC Model**: `MELSEC iQ-F`
    - **CPU Type**: `targetSelection.cpuModel`
    - **Software / FW**: `GX Works3 · FW <version>`
    - **Networks** | **Rungs** | **Instructions** | **Devices**
    - **Unsupported Instructions** & **Compatibility Warnings**
  - Render the 4 explicit Export Center action controls powered synchronously client-side by `ExportManager`:
    1. **`Validate Before Export`** (`data-testid="export-validate-btn"`)
    2. **`Preview Export`** (`data-testid="export-preview-selected-btn"`)
    3. **`Export File`** (`data-testid="export-execute-btn"`)
    4. **`View Export Report`** (`data-testid="export-view-report-btn"`)
  - Show explicit honest format badges on cards (`UNSUPPORTED NATIVE BINARY` for `.gx3`, `EXPERIMENTAL · NOT VERIFIED IN GX WORKS3` / `BLOCKED` for exchange formats, `AVAILABLE (DOCS ONLY)` for PDF/SVG/CSV/Report).
  - Do **not** list duplicate IL entries inside Documentation; keep PDF, Vector SVG, Device Assignment Report CSV, and Export Compatibility Report strictly inside **3. Engineering Documentation** (`AVAILABLE (DOCS ONLY)`), keep `.plc.json` + `.compat.json` separated on the **Advanced / Internal Backup** tab.

---

## 6. Verification Fixture & Testing Plan (Phases 6–8)

1. **8-Feature Mitsubishi FX5U Sample Project (`createFx5uExportVerificationProject()` in `manufacturers/mitsubishi/fx5u/project/examples.ts`, re-exported from `packages/plc-import-export/src/index.ts`):**
   - **2 Networks** covering all 8 required elements without overlapping 32-bit pairs:
     - **Network 1 (`Motor_Control_Sequence`):** Rung 1 Start/Stop (`X0`/`X1`) + Seal-In (`Y0`) + Parallel bypass (`X2`), Rung 2 Delay Timer (`OUT T0 K50` = 5.0s) & Timer done lamp (`Y3`), Rung 3 Counter (`X3` pulse -> `OUT C0 K10`) + Batch Set/Reset (`SET Y1`, `X4` -> `RST C0` + `RST Y1`).
     - **Network 2 (`Data_Math_Compare_Sequence`):** Rung 4 Data ops (`MOV K100 D0`, `DMOV D0 D2`, `ADD D0 K5 D6`), Rung 5 Guarded Division (`AND<> D6 K0`, `DIV D6 K2 D10` using `D10` quotient / `D11` remainder cleanly), Rung 6 Comparison (`LD>= D6 K105` -> `SET Y2`).
2. **Real Verification Doc (`docs/manufacturers/mitsubishi/gx-works3-export-testing.md`) + `docs/manufacturers/GX_WORKS3_COMPATIBILITY.md` update:**
   - Document local check showing GX Works3 is not installed, explicitly mark **NOT VERIFIED IN GX WORKS3**, and provide exact verification steps for every single feature when opened on a Windows engineering workstation with GX Works3.
3. **Automated Tests:**
   - Unit & architecture tests (`ExportManager`, `ExportFormatRegistry`, `ExportCompatibilityChecker`, `ExportReportGenerator`, `MitsubishiFX5UExporter`, multi-network preservation, all FX5U instructions & devices `X/Y/M/L/F/SM/T/C/D`, strict `.gx3.xml` `<LD>` schema without `<plcgeniusRung>`, UTF-16LE BOM `0xFF 0xFE` Global Label CSV, FX5U ST + `R_TRIG`/unconditional timers, corrupted/incomplete project safety, unsupported instruction blocking).
   - Frontend React SSR/DOM Export Center test covering all 4 actions, telemetry preview counts, honest badges, and `.gx3` protection.
   - Playwright E2E full workflow test: Generate Motor/Timer/Counter FX5U diagram -> Edit -> Validate -> Open Export Center -> Select FX5U format -> Preview -> Export -> Verify real downloaded file content & integrity.
