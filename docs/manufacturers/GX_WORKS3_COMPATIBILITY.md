# Mitsubishi GX Works3 Compatibility Statement

PLC GENIUS enforces honest vendor boundary reporting for **Mitsubishi Electric MELSEC iQ-F (FX5U / FX5UC)** and **GX Works3**:

1. **GX Works3 Native Project Archive (`.gx3`) — `UNSUPPORTED NATIVE BINARY`**
   - `.gx3` is a proprietary, undocumented Mitsubishi Electric MELSOFT project archive format. Creating native `.gx3` files programmatically requires GX Works3 or an NDA-protected MELSOFT COM Open Interface (`GXW3Call.dll`).
   - PLC GENIUS **strictly refuses** to generate fake `.gx3` binaries or rename JSON/XML files with a `.gx3` extension.
2. **IEC 61131-10 XML Exchange (`gx3_iec61131_xml`, `.gx3.xml`) — `EXPERIMENTAL · NOT VERIFIED IN GX WORKS3`**
   - Emits strict IEC 61131-10 TC6 0201 XML (`globalVars`, `externalVars`, `TON_T0`/`CTU_C0` local FB instances, valid element ordering) intended for `[Project] -> [Import File] -> [IEC61131-10 XML Format]` in GX Works3 >= Ver.1.070Y.
3. **GX Works3 Global Label CSV (`gx3_label_csv`, `.gx3.labels.csv`) — `EXPERIMENTAL · NOT VERIFIED IN GX WORKS3`**
   - Emits UTF-16LE with BOM (`0xFF 0xFE`), Tab-delimited, CRLF, all-quoted Global Label CSV (`Read from CSV File`), automatically excluding `SM*` special relays and constants.
4. **Mitsubishi FX5U Instruction List (`mitsubishi_il`, `.fx5u.il.txt`) & Structured Text (`mitsubishi_st`, `.fx5u.st.txt`)**
   - Multi-network step-numbered FX5U mnemonic Instruction List (`LD`/`LDI`/`AND`/`ANI`/`OR`/`ORI`/`LDP`/`LDF`/`OUT`/`SET`/`RST`/`MOV`/`DMOV`/`ADD`/`SUB`/`MUL`/`DIV`/`CMP`, comparisons, `END`) plus FX5U Structured Text reference (`EXPERIMENTAL · NOT VERIFIED IN GX WORKS3`).
5. **Engineering Documentation & Internal Backup**
   - Multi-network vector Ladder SVG, PDF 1.4 dossier, I/O CSV, Symbol CSV, HTML dossier, Human Engineering Report, and PLC GENIUS internal `.plc.json` backup (kept on the Advanced tab).
6. **Vendor Verification Status (`officialSoftwareTested: false`)**
   - GX Works3 is not installed in the build/CI host. Every generated artifact carries `officialSoftwareTested: false` until verified in official GX Works3 on an engineering workstation.

See detailed compatibility research and testing protocols:
- [GX Works3 Official Compatibility Research](file:///c:/Users/yy003/Downloads/plc-genius/docs/manufacturers/mitsubishi/gx-works3-export-compatibility.md)
- [FX5U Export Testing & Verification Protocol](file:///c:/Users/yy003/Downloads/plc-genius/docs/manufacturers/mitsubishi/gx-works3-export-testing.md)
- [Mitsubishi FX5U Import & Export Architecture](file:///c:/Users/yy003/Downloads/plc-genius/docs/manufacturers/MITSUBISHI_IMPORT_EXPORT.md)
