# PLC GENIUS

> Describe the Machine. Generate the Ladder. Engineer with Confidence.

PLC GENIUS is a diagram-first, AI-powered universal PLC ladder diagram engineering environment.

## Architecture Overview

- `src/core/`: Universal structured PLC Ladder Diagram AST (`types.ts`), immutable graph editing operations (`ladder-ops.ts`), deterministic sample projects (`sample-projects.ts`), and unit tests (`engine.test.ts`).
- `src/manufacturers/`: Independent PLC manufacturer adapter registry (`registry.ts`) led by **Mitsubishi Electric MELSEC iQ-F FX5U (GX Works3)**, plus adapters for Siemens S7-1200, Rockwell CompactLogix 5380, Omron NX1P2, and Schneider Modicon M241.
- `src/renderer/`: Scalable vector SVG ladder renderer (`LadderCanvas.tsx`) supporting both **Engineering View** (GX Works3-inspired white engineering grid) and **Design View**, with live power-flow highlighting and validation overlays.
- `src/validation/`: Deterministic PLC validation engine (`validator.ts`) enforcing manufacturer device addressing (including Mitsubishi FX5U octal X/Y checks), duplicate output coil detection, branch integrity, instruction rules, and industrial safety reminders.
- `src/simulator/`: Deterministic PLC scan-cycle simulator (`scan-engine.ts`) with series/parallel electrical continuity, rising/falling edge detection, TON/TOF timers, CTU/CTD counters, and watch-table monitoring.
- `src/export/`: Exporters & importers (`exporters.ts`) for PLC GENIUS JSON, PLCopen XML 2.01, Mitsubishi IL mnemonics, IEC 61131-3 Structured Text, and Vector SVG.
- `server.ts`: Express full-stack server providing `/api/health` and server-side `/api/ai/ladder` structured diagram synthesis via `@google/genai`.

## Commands

- `npm run dev` — Start the Express + Vite development server on port 3000.
- `npm run test` — Run deterministic core PLC engine unit tests (`node:test`).
- `npm run lint` — Run TypeScript strict type-checking.
- `npm run build` — Build the production frontend bundle.

## Industrial Safety Notice

PLC GENIUS is an engineering design and simulation platform and is **not** a certified safety PLC tool. All generated or edited ladder logic must be reviewed, imported, compiled, and tested by a qualified controls engineer in the official manufacturer software prior to commissioning on physical equipment. Standard PLC logic must never replace a hardwired Emergency Stop safety relay or certified safety PLC.
