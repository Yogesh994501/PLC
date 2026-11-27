# Mitsubishi GX Works3 Export Compatibility Research & Analysis

**Document Status:** Technical Research & Engineering Honesty Record (Phase 2)  
**Target PLC Series:** Mitsubishi Electric MELSEC iQ-F (`FX5U`, `FX5UC`)  
**Target Engineering Software:** Mitsubishi Electric **GX Works3** (Ver.1 / V1.060N+ through current releases)  
**Local Official GX Works3 Verification Status:** **NOT VERIFIED** (GX Works3 desktop application is not installed on this verification host; inspected `C:\Program Files (x86)\MELSOFT`, `C:\Program Files\MELSOFT`, `C:\MELSOFT`, and `HKLM:\SOFTWARE\*\MITSUBISHI` — none present).

---

## 1. Executive Summary

PLC GENIUS enforces strict truthfulness in industrial PLC exports: **native `.gx3` project archives are NEVER fabricated from JSON or reverse-engineered binary payloads.**

Based on official Mitsubishi Electric MELSEC iQ-F / GX Works3 engineering manuals:

1. **Native `.gx3` Project Archive Generation — UNSUPPORTED (Proprietary Binary / NDA COM API):**
   - `.gx3` is a proprietary Mitsubishi Electric workspace container with undocumented internal binary tables, checksums, compiled POU caches, and hardware/CPU parameter blobs.
   - Mitsubishi Electric does **not** publish an open `.gx3` file specification or open cross-platform SDK for generating `.gx3` files offline.
   - Programmatic `.gx3` manipulation on Windows uses the NDA-restricted **GX Works3 Open Interface API (`GXW3Call.dll` COM interface)**, which requires an active licensed Windows installation of GX Works3 and distributor-approved Open Interface documentation/agreement.
2. **IEC 61131-10 XML Format (`[Project] -> [Import File] -> [IEC61131-10 XML Format]`, `.gx3.xml`) — EXPERIMENTAL Exchange Path:**
   - Officially documented in **GX Works3 Operating Manual (`SH-081215ENG`) Section 3 (Project Management — Importing Data)** across supported families including **MELSEC iQ-F (`FX5U` / `FX5UC`)**.
   - Requires strict compliance with the IEC 61131-10 (TC6 0201) schema: `<instances><configurations><configuration><globalVars>` for global tags/device mappings, `<pou><interface><externalVars>` per program POU, valid `<LD>` children ONLY (`<leftPowerRail>`, `<rightPowerRail>`, `<comment>`, `<contact>`, `<coil>`, `<block>`, `<inVariable>`, `<outVariable>` with strict child sequence `<position> -> <connectionPointIn> -> <connectionPointOut> -> <variable>`), separate FB instance names (`TON_T0` / `CTU_C0`) distinct from timer/counter data variables, and no custom wrapper elements directly inside `<LD>`.
   - **Current Verification Status:** **Experimental — Not Verified in Official GX Works3 Software (`officialSoftwareTested: false`)**.
3. **GX Works3 Global Label CSV (`Read from CSV File`, `.gx3.labels.csv`) — EXPERIMENTAL Companion Export:**
   - Officially documented in `SH-081215ENG` and Mitsubishi Support documentation.
   - Requires **UTF-16 Little Endian encoding with LE BOM (`0xFF 0xFE`)**, **Tab (`\t`) delimiters**, **`\r\n` (CRLF) line breaks**, **all fields double-quoted (`"`)** with `""` escaping, and 6 columns: `"Class"`, `"Label Name"`, `"Data Type"`, `"Constant"`, `"Device"`, `"Comment"`.
   - Declares user-assignable FX5U devices (`X`, `Y`, `M`, `L`, `F`, `T`, `C`, `D`). System special relays (`SM`, e.g., `SM400`, `SM402`) and literal constants (`K`, `H`) are **excluded** because `SM` flags are fixed system devices inside GX Works3 rather than editable `VAR_GLOBAL` label rows.
   - **Current Verification Status:** **Experimental — Not Verified in Official GX Works3 Software (`officialSoftwareTested: false`)**.
4. **MELSEC iQ-F Structured Text (`ST`, `.fx5u.st.txt`) (`JY997D55701` / `SH-081215ENG`) — EXPERIMENTAL Reference:**
   - GX Works3 natively compiles IEC 61131-3 Structured Text (`F4` Convert) inside FX5U CPU projects. Edge contacts (`R_TRIG`/`F_TRIG`) require unique instances per contact occurrence called unconditionally per scan, timers/counters (`TON`/`CTU`) require unconditional calls with `RST` wired cleanly, and `K`/`H` constants map to integer / `16#...` literals.
5. **Mitsubishi FX5U Step-Numbered Instruction List (`.fx5u.il.txt`) (`JY997D55701`) — Reference Entry Artifact:**
   - GX Works3 (unlike GX Developer / GX Works2 Simple Ladder) centers on graphical Ladder (`LD`), `FBD/LD`, and Structured Text (`ST`) editors rather than importing raw text IL files. The multi-network deterministic step-numbered IL listing (`LD/LDI/AND/ANI/OR/ORI/ORB/ANB/MPS/MRD/MPP/LDP/LDF/ANDP/ANDF/ORP/ORF/OUT/SET/RST/OUT T/OUT C/MOV/DMOV/ADD/SUB/MUL/DIV/INC/DEC/CMP(all =, <>, >, >=, <, <=)/SFTL/SFTR/END`) serves as an accurate mnemonic blueprint for ladder entry and step verification.

---

## 2. Official Mitsubishi Electric Documentation References

| Manual Title | Manual No. | Relevance to FX5U / GX Works3 Export |
| :--- | :--- | :--- |
| **GX Works3 Operating Manual** | `SH-081215ENG` | Project structure (`.gx3`), Section 3 `[Import File] -> [IEC61131-10 XML Format]`, Global/Local Label CSV export/import (`UTF-16LE`, Tab-delimited), `Simulink PLC Coder XML Format`, sample path `MELSOFT\GPPW3\SampleData\IEC61131-10XML`. |
| **MELSEC iQ-F FX5 User's Manual (Application)** | `JY997D55401` | Device architecture & defaults: Octal `X0–X1777` / `Y0–Y1777`, Decimal `M0–M7679`, Retentive `L0–L7679`, Annunciator `F0–F127`, System Special Relays `SM` (`SM400`, `SM401`, `SM402`, `SM403`, `SM412`), Timers `T0–T511` (`100ms` low-speed default), Counters `C0–C255` (16-bit), Registers `D0–D7999`. |
| **MELSEC iQ-F FX5 Programming Manual (Instructions, Standard Functions/Function Blocks)** | `JY997D55701` | Mnemonics, operand types, step sizes, bit/word class rules, 32-bit `D(n)/D(n+1)` footprints, comparison companions, and execution semantics. |
| **MELSEC iQ-F FX5 Programming Manual (Program Design)** | `JY997D55801` | POU organization (`Program`, `FB`, `FUN`), Ladder vs ST compilation (`F4` / `Shift+Alt+F4`), and global/local label device binding. |

---

## 3. Evaluation Matrix by Export Method

| Method / Format | File Extension | Classification | Supported CPUs | Supported Instructions / Scope | Known Limitations | Official Software Tested |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **GX Works3 Native Project** | `.gx3` | Native Project (`UNSUPPORTED`) | `FX5U`, `FX5UC` (in GXW3 only) | N/A | Proprietary binary format; Open Interface COM API (`GXW3Call.dll`) requires NDA + local GX Works3 install. Never fabricated offline. | **No (`officialSoftwareTested: false`)** |
| **GX Works3 IEC 61131-10 XML** | `.gx3.xml` | Exchange (`EXPERIMENTAL`) | `FX5U-32MR/ES`, `FX5U-32MT/ES`, `FX5UC-32MT/D`, `FX5U-64MR/ES`, `FX5U-80MR/ES` | Multi-network POUs, `<configuration><globalVars>` + `<externalVars>` labels mapped to FX5U devices (`X/Y/M/L/F/T/C/D`), contacts, coils (`NORMAL`/`SET`/`RST`/`NEG`), parallel branches via `refLocalId`, `<block>` calls | Does not import CPU module parameters, Ethernet/CC-Link settings, or password config; requires testing inside GX Works3 (`[Import File] -> [IEC61131-10 XML Format]`). | **No (`officialSoftwareTested: false`)** |
| **GX Works3 Global Label CSV** | `.gx3.labels.csv` | Companion Exchange (`EXPERIMENTAL`) | All FX5U / FX5UC CPUs in GX Works3 | Global label dictionary (`VAR_GLOBAL`), FX5U devices (`X`, `Y`, `M`, `L`, `F`, `T`, `C`, `D`), GXW3 data types, comments in UTF-16LE BOM + Tab format | Tabular tag/device mapping only (contains no ladder rung logic); excludes fixed `SM` system relays and `K`/`H` constants. | **No (`officialSoftwareTested: false`)** |
| **FX5U Step-Numbered IL Listing** | `.fx5u.il.txt` | Reference Exchange | All FX5U / FX5UC CPUs | Multi-network IL across all basic logic, edges, `OUT T`, `OUT C`, `MOV/DMOV/FMOV/BMOV/XCH`, arithmetic (`ADD/SUB/MUL/DIV/INC/DEC`), all compares (`LD/AND/OR` with `=/<>/<=/<=/>/>=`), shifts (`SFTL/SFTR`) | GX Works3 does not import standalone raw text IL files; engineering template & step verification reference only. | **No (`officialSoftwareTested: false`)** |
| **FX5U Structured Text Reference** | `.fx5u.st.txt` | Reference Exchange (`EXPERIMENTAL`) | All FX5U / FX5UC CPUs | Multi-network ST with unique `R_TRIG`/`F_TRIG` instances, unconditional `TON`/`CTU` blocks, `SET`/`RST`, `MOV`/`DMOV`, arithmetic, compares | Reference text for pasting into a GX Works3 ST POU (`F4` Convert); requires matching Global/Local Labels in GX Works3. | **No (`officialSoftwareTested: false`)** |
| **Engineering Docs (PDF / SVG / Device CSV / Guides)** | `.pdf`, `.ladder.svg`, `.io.csv`, `.symbols.csv`, `.report.txt`, `.doc.html` | Documentation (`AVAILABLE`) | All FX5U / FX5UC CPUs | Full multi-network visual ladder diagram, device map, compatibility report | Documentation and engineering review artifacts only — NOT executable GX Works3 project files. | **N/A (Docs only)** |

---

## 4. FX5U Addressing, Program Organization & Metadata Rules

1. **Octal Input/Output Numbering:** `X` and `Y` addresses strictly follow octal digits (`0–7`; `X8`, `Y9` rejected). Built-in limits depend on CPU (`FX5U-32M*` / `FX5UC-32MT/D`: `X0–X17` / `Y0–Y17`; `FX5U-64MR/ES`: `X0–X37` / `Y0–Y37`; `FX5U-80MR/ES`: `X0–X47` / `Y0–Y47`). Higher addresses up to `X1777`/`Y1777` emit expansion-module warnings (`FX5U-EXPANSION-IO`).
2. **Decimal / Extended Ranges:** Defaults (`M0–M7679`, `L0–L7679`, `F0–F127`, `T0–T511`, `C0–C255`, `D0–D7999`) vs configurable extended limits (`FX5U-DEV-EXTENDED-RANGE`).
3. **FX5U Special Relays:** `SM400` (Always ON), `SM401` (Always OFF), `SM402` (RUN 1-scan pulse), `SM403` (inverted `SM402`), `SM412` (1s clock) — read-only system bits excluded from Global Label CSV `VAR_GLOBAL` output and blocked on `OUT`/`SET`/`RST` writes.
4. **32-bit Pair Overlap & `DIV` Zero Guards:** `DMOV`, `MUL`, and `DIV` write `D(n)` and `D(n+1)`; non-constant divisors `s2 = K0` fail validation cleanly, and variable divisors without `LD<>` / `AND<>` / `OR<>` non-zero guards trigger explicit warnings.
5. **Unsupported Features:** Unknown instructions fail compatibility gating (`canExport: false`) on FX5U exchange formats with explicit diagnostic messages and are never silently replaced.
