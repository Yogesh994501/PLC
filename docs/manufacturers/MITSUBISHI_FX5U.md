# Mitsubishi Electric MELSEC iQ-F FX5U Integration

## Overview

PLC GENIUS Phase 5 implements a dedicated, manufacturer-specific adapter for **Mitsubishi Electric MELSEC iQ-F FX5U** programmable controllers using **GX Works3** engineering conventions.

All Mitsubishi-specific rules, device tables, instruction specifications, validation diagnostics, Instruction List (IL) compilation, and import/export pipelines are strictly isolated under `manufacturers/mitsubishi/`. The core universal ladder data model (`packages/ladder-core/` and `packages/shared-types/`) remains 100% manufacturer-independent.

## Architecture

```
manufacturers/mitsubishi/
├── shared/          # Shared FX5U TypeScript interfaces & adapter contract
├── fx5u/
│   ├── devices/     # Metadata-driven FX5U device catalogue, SM402 spec & radix parser
│   ├── instructions/# Verified FX5U instruction catalogue & universal mappings
│   ├── validation/  # FX5U operand, radix, bit/word, SM402, DIV-0, double-coil validator
│   ├── compiler/    # Deterministic Mitsubishi IR & Instruction List (IL) compiler
│   ├── renderer/    # Mitsubishi Engineering Mode vs Universal Modern Mode conventions
│   ├── project/     # 6 educational FX5U example projects (Demos A–F)
│   ├── export/      # IR, IL, Human-Readable Report, JSON & GX Works3 Compatibility Report
│   └── import/      # Format detector (.plc.json, .il.txt, .xml, .csv, .gx3 rejection)
├── tests/           # Automated FX5U verification suite
└── README.md
```

## Supported Features

- **FX5U Device Addressing**: Octal `X`/`Y`, decimal `M`/`L`/`F`/`SM`/`T`/`C`/`D`/`Z`/`R`, hexadecimal `B`/`W`/`SB`/`SW`, constants `K`/`H`, index register notation (`D100Z0`), and documented special relays (`SM400`, `SM401`, `SM402`, `SM403`, `SM412`).
- **Verified Instruction Set**: Basic logic (`LD`, `LDI`, `AND`, `ANI`, `OR`, `ORI`, `OUT`, `SET`, `RST`, `INV`, `LDP`, `LDF`, `ANDP`, `ANDF`, `ORP`, `ORF`), timers (`OUT T`, `RST T`), counters (`OUT C`, `RST C`), data movement (`MOV`, `DMOV`, `FMOV`, `BMOV`, `XCH`), arithmetic (`ADD`, `SUB`, `MUL`, `DIV`, `INC`, `DEC`), comparison (`LD=`, `LD>`, `LD<`, `LD>=`, `LD<>`, `AND=`, `AND>`, `AND<`, `AND>=`, `AND<>`, `OR=`, `OR>`, `OR<`), and bit shifts (`SFTL`, `SFTR`).
- **Synchronized Ladder & IL Views**: Both the visual SVG ladder diagram and the Mitsubishi FX5U Instruction List view are compiled live from the same structured `PLCProject` state.
- **Educational FX5U Demos (A–F)**:
  - **A**: Motor Start/Stop Holding Circuit (`X0`/`X1`/`Y0`/`Y1` + parallel latch)
  - **B**: Automatic Initialization (`SM402` 1-scan-only initial pulse)
  - **C**: Timer Example (`OUT T0 K50` = 5.0s + `RST T0`)
  - **D**: Counter Example (`LDP X0` + `OUT C0 K10` + `RST C0`)
  - **E**: Arithmetic Calculator (`ADD`, `SUB`, `MUL`, `DIV` with `AND<> D1 K0` division-by-zero protection)
  - **F**: Automatic Parking System (`INC`/`DEC`, `SUB`, `LD>=`/`LD<` capacity control)

## Engineering & Safety Disclaimer

All built-in FX5U examples and generated Instruction Lists are **educational engineering references only**. Standard PLC ladder logic is **not a certified functional safety circuit**. Always verify CPU parameters, I/O maps, and safety interlocks in official Mitsubishi Electric GX Works3 software before commissioning real machinery.

## Official Mitsubishi Electric Reference Manuals

- **MELSEC iQ-F FX5 Programming Manual (Program Design)** — `JY997D55401`
- **MELSEC iQ-F FX5 Programming Manual (Instructions, Standard Functions/Function Blocks)** — `JY997D55701`
- **MELSEC iQ-F FX5U User's Manual (Hardware)** — `JY997D55301`
- **GX Works3 Operating Manual** — `SH-081215ENG`
