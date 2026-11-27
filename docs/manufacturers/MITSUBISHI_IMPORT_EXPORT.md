# Mitsubishi FX5U Import & Export Architecture

## Export Pipeline (`manufacturers/mitsubishi/fx5u/export/`)

All export artifacts are generated deterministically from the single structured `PLCProject` source of truth (never scraped from SVG coordinates):

1. **Modular Export Architecture (`packages/plc-import-export/src/architecture/`)**:
   - `ExportManager`, `ExportFormatRegistry`, `ExportCompatibilityChecker`, `ExportReportGenerator`, and `MitsubishiFX5UExporter` operate directly on the single universal `PLCProject` model across all `programs[].networks[]`.
2. **Mitsubishi FX5U Intermediate Representation (`MitsubishiProgramIR`)**:
   - Compiled by `compileProjectToMitsubishiIR()` in `manufacturers/mitsubishi/fx5u/compiler/il-compiler.ts`.
   - Converts series elements, parallel branches (`OR` / `ORI` / `ORB`), comparison contacts, timers (`OUT T`), counters (`OUT C`), math/data instructions, and coils (`OUT` / `SET` / `RST`) across all networks into continuous step-numbered `MitsubishiILStep` records with source rung/element traceability.
3. **Instruction List (`.fx5u.il.txt`) & Structured Text Reference (`.fx5u.st.txt`)**:
   - Multi-network step-numbered IL (`formatMitsubishiInstructionList()`) and MELSEC iQ-F Structured Text (`compileProjectToStructuredText()`, marked `EXPERIMENTAL · NOT VERIFIED IN GX WORKS3`).
4. **GX Works3 Exchange Candidates (`.gx3.xml` & `.gx3.labels.csv`)**:
   - `gx3_iec61131_xml` emits strict IEC 61131-10 TC6 0201 XML (`EXPERIMENTAL · NOT VERIFIED IN GX WORKS3`); `gx3_label_csv` emits UTF-16LE BOM Tab-delimited CRLF Global Label CSV (`EXPERIMENTAL · NOT VERIFIED IN GX WORKS3`, excluding `SM*`).
5. **Human-Readable Engineering Report (`.report.txt`), Vector SVG, & PDF/HTML/CSV Documentation**:
   - Includes explicit safety/verification disclaimer (`Native GX Works3 (.gx3) Export: UNSUPPORTED`, `officialSoftwareTested: false`), device usage inventory, rung-by-rung breakdown, validation diagnostics, and IL listing.
6. **Universal Project JSON (`.plc.json`)**:
   - Serialized via `@plc-genius/ladder-core`'s `serializeProject()` (schema `v2.0.0`) with integrity checksum on the Advanced Backup tab.
7. **GX Works3 Compatibility Report (`GXWorks3CompatibilityReport`)**:
   - Structured report detailing validation counts, supported/unsupported mnemonics, device counts, warnings, and manual engineering steps. See [gx-works3-export-compatibility.md](file:///c:/Users/yy003/Downloads/plc-genius/docs/manufacturers/mitsubishi/gx-works3-export-compatibility.md) and [gx-works3-export-testing.md](file:///c:/Users\yy003\Downloads\plc-genius\docs\manufacturers\mitsubishi\gx-works3-export-testing.md).

## Import Architecture (`manufacturers/mitsubishi/fx5u/import/`)

`inspectAndImportMitsubishiFile(fileName, content)` provides deterministic format detection and safe non-destructive parsing:

- **`.plc.json` (`PLC_GENIUS_JSON`)**: Full lossless deserialization via `deserializeProject()` with schema version check and checksum validation.
- **`.il.txt` (`MITSUBISHI_IL_TEXT`)**: Parses FX5U mnemonic lines (`LD`, `LDI`, `AND`, `ANI`, `OR`, `ORI`, `LDP`, `LDF`, `OUT`, `SET`, `RST`, `MOV`, `ADD`, `SUB`, `MUL`, `DIV`, `INC`, `DEC`, comparisons, `END`) into a structured `PLCProject`.
  - **Unknown Instruction Preservation**: Any unrecognized mnemonic is **never silently dropped** — it is preserved as a structured instruction element with `manufacturerMetadata` and listed in `preservedUnknownElements` plus an import warning.
- **`.gx3` (`GX_WORKS3_NATIVE_BINARY`)**: Detected by extension or binary header and **explicitly rejected** (`FX5U-IMP-GX3-UNSUPPORTED`) with instructions to export reference text or PLCopen XML from GX Works3.
- **`.xml` (`PLCOPEN_XML`) & `.csv` (`GX_WORKS3_CSV`)**: Detected and inspected with clear partial-support diagnostics rather than silently failing or producing corrupted rungs.
