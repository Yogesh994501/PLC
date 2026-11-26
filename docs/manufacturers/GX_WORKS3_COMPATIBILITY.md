# GX Works3 Compatibility & Verification Boundaries

## Honest Compatibility Statement

- **Native GX Works3 Binary Export (`.gx3`)**: **UNSUPPORTED (`nativeGx3ExportSupported: false`)**.
- **Official Software Verification**: **NOT VERIFIED (`verifiedInOfficialSoftware: false`)**.
- **No Fabricated Binaries**: PLC GENIUS never generates fake, renamed, or reverse-engineered `.gx3` project archives.

The `.gx3` file format is a proprietary binary container owned by Mitsubishi Electric Corporation with undocumented internal checksums, CPU parameter blobs, and compiled bytecode tables. Fabricating `.gx3` files would risk corrupting projects or misleading control engineers.

## Exchange Format Support Matrix

| Format | Extension | Status | Exportable in PLC GENIUS | Verified in Official GX Works3 | Engineering Notes & Limitations |
| :--- | :--- | :--- | :--- | :--- | :--- |
| PLC GENIUS Universal Project | `.plc.json` | **Supported** | Yes | No | Full lossless round-trip of structured rungs, branches, comments, symbols, and FX5U metadata with SHA/FNV checksum. |
| Mitsubishi FX5U Instruction List | `.il.txt` | **Supported (Reference)** | Yes | No | Deterministic GX Works3-style mnemonics, operands, and estimated step counts for manual review or reference entry. |
| Human-Readable Ladder Engineering Report | `.report.txt` | **Supported** | Yes | No | Structured engineering review sheet with rung comments, device table, IL listing, and validation diagnostics. |
| PLCopen XML | `.xml` | **Partial / Reference Only** | Inspection only | No | GX Works3 supports only a restricted subset of PLCopen XML; CPU hardware parameters and proprietary FB libraries do not round-trip. |
| GX Works3 Native Project | `.gx3` | **Unsupported (Proprietary)** | **No** | **No** | Proprietary Mitsubishi Electric binary format. Explicitly rejected on import with clear diagnostic (`FX5U-IMP-GX3-UNSUPPORTED`). |

## Recommended Engineering Workflow with GX Works3

1. Design, edit, and structurally validate the ladder diagram in **PLC GENIUS** using FX5U device addressing and instruction rules.
2. Inspect the live **Instruction List (IL)** view and resolve all FX5U validation errors and warnings (including division-by-zero guards, double-coil warnings, and `SM402` usage).
3. Open **Export → GX Works3 Compatibility** to review the compatibility report, download the `.il.txt` reference listing, `.report.txt` engineering sheet, or `.plc.json` archive.
4. Recreate or transcribe the verified logic inside **official Mitsubishi Electric GX Works3**, configure physical CPU/I/O parameters, run GX Works3 **Rebuild All / Convert**, and test in **GX Simulator3** before deploying to hardware.
