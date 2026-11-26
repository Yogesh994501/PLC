# Mitsubishi FX5U Import & Export Architecture

## Export Pipeline (`manufacturers/mitsubishi/fx5u/export/`)

All export artifacts are generated deterministically from the single structured `PLCProject` source of truth (never scraped from SVG coordinates):

1. **Mitsubishi FX5U Intermediate Representation (`MitsubishiProgramIR`)**:
   - Compiled by `compileProjectToMitsubishiIR()` in `manufacturers/mitsubishi/fx5u/compiler/il-compiler.ts`.
   - Converts series elements, parallel branches (`OR` / `ORI` / `ORB`), comparison contacts, timers (`OUT T`), counters (`OUT C`), math/data instructions, and coils (`OUT` / `SET` / `RST`) into ordered `MitsubishiILStep` records with source rung/element traceability.
2. **Instruction List Text (`.il.txt`)**:
   - Formatted via `formatMitsubishiInstructionList()` with header metadata, CPU model, step numbers, mnemonics, operands, and `END`.
3. **Human-Readable Engineering Report (`.report.txt`)**:
   - Includes explicit educational/safety disclaimer, compatibility statement (`Native GX Works3 (.gx3) Export: UNSUPPORTED`), device usage inventory, rung-by-rung breakdown, validation diagnostics, and IL listing.
4. **Universal Project JSON (`.plc.json`)**:
   - Serialized via `@plc-genius/ladder-core`'s `serializeProject()` (schema `v2.0.0`) with integrity checksum and preserved Mitsubishi metadata.
5. **GX Works3 Compatibility Report (`GXWorks3CompatibilityReport`)**:
   - Structured JSON report detailing validation counts, verified mnemonics used, unsupported universal instructions, special relays used, and honest format capability flags.

## Import Architecture (`manufacturers/mitsubishi/fx5u/import/`)

`inspectAndImportMitsubishiFile(fileName, content)` provides deterministic format detection and safe non-destructive parsing:

- **`.plc.json` (`PLC_GENIUS_JSON`)**: Full lossless deserialization via `deserializeProject()` with schema version check and checksum validation.
- **`.il.txt` (`MITSUBISHI_IL_TEXT`)**: Parses FX5U mnemonic lines (`LD`, `LDI`, `AND`, `ANI`, `OR`, `ORI`, `LDP`, `LDF`, `OUT`, `SET`, `RST`, `MOV`, `ADD`, `SUB`, `MUL`, `DIV`, `INC`, `DEC`, comparisons, `END`) into a structured `PLCProject`.
  - **Unknown Instruction Preservation**: Any unrecognized mnemonic is **never silently dropped** — it is preserved as a structured instruction element with `manufacturerMetadata` and listed in `preservedUnknownElements` plus an import warning.
- **`.gx3` (`GX_WORKS3_NATIVE_BINARY`)**: Detected by extension or binary header and **explicitly rejected** (`FX5U-IMP-GX3-UNSUPPORTED`) with instructions to export reference text or PLCopen XML from GX Works3.
- **`.xml` (`PLCOPEN_XML`) & `.csv` (`GX_WORKS3_CSV`)**: Detected and inspected with clear partial-support diagnostics rather than silently failing or producing corrupted rungs.
