# Mitsubishi GX Works3 FX5U Export Testing & Verification Protocol

**Last Updated:** 2026-11-27
**GX Works3 Workstation Verification Status:** `NOT VERIFIED IN GX WORKS3` (`officialSoftwareTested: false`)

> [!IMPORTANT]
> **Truthfulness & Safety Disclosure**
> Mitsubishi Electric **GX Works3 is NOT installed** on the development/CI environment (`C:\Program Files (x86)\MELSOFT`, `C:\Program Files\MELSOFT`, `C:\MELSOFT`, and Windows registry checked). Consequently, every automated check below validates structural conformance, encoding, round-trip parsing, FX5U instruction legality, and device-range rules inside PLC GENIUS only. **No generated file has been opened or compiled inside official GX Works3 software yet (`officialSoftwareTested: false`).**

---

## 1. Canonical 8-Feature FX5U Verification Fixture

`createFx5uExportVerificationProject()` in `manufacturers/mitsubishi/fx5u/project/examples.ts` constructs a deterministic two-network **FX5U-32MR/ES** test project (`FX5U_Export_Verification_Suite`) containing 7 rungs across `Motor_Control_Sequence` (Rungs 1–5) and `Data_Math_Compare_Sequence` (Rungs 6–7) without register overlap:

| # | Logic Feature | Network / Rung | Instructions Exercised | Key Devices Used |
|---|---------------|----------------|------------------------|------------------|
| 1 | Start/Stop seal-in motor circuit | N1 / Rung 1 | `LD`, `OR`, `ANI`, `OUT` (with parallel branch) | `X0`, `X1`, `Y0` |
| 2 | Timer (`TON`) | N1 / Rung 2 | `LD`, `OUT T0 K50` | `Y0`, `T0` (5.0 s @ 100 ms base) |
| 3 | Edge contact (`LDP`) + Counter (`CTU`) | N1 / Rung 3 | `LDP`, `OUT C0 K10` | `X3`, `C0` |
| 4 | Timer indicator & batch latch (`SET`) | N1 / Rung 4 | `LD`, `AND`, `OUT`, `SET` | `T0`, `C0`, `Y3`, `Y1` |
| 5 | Counter & Latch Reset (`RST`) | N1 / Rung 5 | `LD`, `RST` | `X4`, `C0`, `Y1`, `Y2` |
| 6 | 16-bit & 32-bit Move (`MOV`/`DMOV`) + `ADD` | N2 / Rung 6 | `LD`, `MOV K100 D0`, `DMOV D0 D2`, `ADD D0 K5 D6` | `Y0`, `D0`, `D2` (`D2..D3`), `D6` |
| 7 | Comparison + Guarded Arithmetic (`LD>=`/`AND<>`/`DIV`) | N2 / Rung 7 | `LD>= D6 K105`, `AND<> D6 K0`, `DIV D6 K2 D10`, `SET Y2` | `D6`, `D10` (Q), `D11` (R), `Y2` |

---

## 2. Automated Verification Matrix (Executed in PLC GENIUS CI)

| Export Format | Extension | Status Label | Automated Checks Verified | GX Works3 Import Status |
|---|---|---|---|---|
| GX Works3 Native Project Archive | `.gx3` | `UNSUPPORTED NATIVE BINARY` | Blocked cleanly (`ok: false`, no artifact, no fake JSON/ZIP binary) | Blocked (Requires GX Works3 / COM `GXW3Call.dll`) |
| GX Works3 IEC 61131-10 XML | `.gx3.xml` | `EXPERIMENTAL · NOT VERIFIED IN GX WORKS3` | Strict TC6 0201 ordering (`<position>` -> `<connectionPointIn>` -> `<connectionPointOut>` -> `<variable>`), distinct `TON_T0`/`CTU_C0` local FB instances, `<globalVars>` & `<externalVars>`, round-trip parse | **NOT VERIFIED IN GX WORKS3** |
| GX Works3 Global Label CSV | `.gx3.labels.csv` | `EXPERIMENTAL · NOT VERIFIED IN GX WORKS3` | UTF-16LE with `0xFF 0xFE` BOM, Tab-delimited, CRLF line endings, 6 quoted columns, excludes `SM*` and literals, comment CSV formula escaping | **NOT VERIFIED IN GX WORKS3** |
| Mitsubishi FX5U Instruction List | `.fx5u.il.txt` | `AVAILABLE (NOT VERIFIED IN GX WORKS3)` | Multi-network compilation (`N1` + `N2`), continuous step numbering (`0000..`), `END` statement, IL round-trip import | Reference Only (Read-only IL view in GX Works3) |
| Mitsubishi FX5U Structured Text | `.fx5u.st.txt` | `EXPERIMENTAL · NOT VERIFIED IN GX WORKS3` | Multi-network ST generation, unique unconditional `R_TRIG`/`F_TRIG`, unconditional `TON`/`CTU` + `RST`, `(* *)` comment sanitization | **NOT VERIFIED IN GX WORKS3** |
| Multi-Network Ladder SVG | `.svg` | `AVAILABLE (DOCS ONLY)` | Renders all networks (`N1`, `N2`) stacked vertically; sanitized via `sanitizeSvgForExport` | Documentation Only |
| Engineering Documentation / Backup | `.pdf`, `.html`, `.csv`, `.report.txt`, `.plc.json` | `AVAILABLE (DOCS ONLY)` / `INTERNAL BACKUP` | Generated without mutating workspace model; JSON separated onto Advanced tab | Documentation / PLC GENIUS Backup Only |

---

## 3. Manual GX Works3 Workstation Verification Procedure

To elevate any experimental exchange format (`gx3_iec61131_xml`, `gx3_label_csv`, `mitsubishi_st`) from `EXPERIMENTAL` to verified on a Windows engineering PC with GX Works3 installed:

1. Generate the 8-feature project (`createFx5uExportVerificationProject()` or equivalent in PLC GENIUS) and open **Export PLC Project**.
2. Inspect **Export Preview** (`PLC Model`, `CPU Type`, `Networks = 2`, `Rungs`, `Instructions`, `Devices`, `Unsupported Instructions = 0`) and click **Validate Before Export**.
3. Export:
   - `FX5U_Export_Verification.gx3.labels.csv`
   - `FX5U_Export_Verification.gx3.xml`
   - `FX5U_Export_Verification.fx5u.il.txt`
4. In **GX Works3 (>= Ver.1.070Y)** (`FX5U` project):
   - Import `.gx3.labels.csv` via **Navigation -> Label -> Global Label -> Edit -> Read from CSV File**.
   - Import `.gx3.xml` via **Project -> Import File -> IEC61131-10 XML Format** (requires IEC 61131-3/10 XML license where applicable).
   - Run **Convert -> Rebuild All** and verify zero compile errors, timer/counter `TON_T0`/`CTU_C0` bindings, and rung comments.
   - Save as native `.gx3` inside GX Works3.
5. Record the tested GX Works3 version, CPU firmware, and any manual import adjustments before changing `officialSoftwareTested` or removing `EXPERIMENTAL`.
