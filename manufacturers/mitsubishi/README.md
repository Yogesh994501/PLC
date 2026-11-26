# Mitsubishi Electric FX5U Manufacturer Integration (`manufacturers/mitsubishi/`)

Phase 5 manufacturer-specific adapter for **Mitsubishi Electric MELSEC iQ-F FX5U** programmable controllers using **GX Works3** engineering conventions.

## Architecture Boundaries

- Consumes the manufacturer-independent universal ladder data model from `packages/shared-types/` and `packages/ladder-core/`.
- Keeps all Mitsubishi device addressing rules, special relays (`SM402`), instruction catalogues, validation checks, IL compilation, and GX Works3 compatibility reporting isolated inside `manufacturers/mitsubishi/`.
- Never places Mitsubishi-specific logic inside `packages/ladder-core/`.

## Package Structure

- `shared/types.ts` — Strongly typed Mitsubishi adapter, device, instruction, diagnostic, IR, export, import, and compatibility contracts.
- `fx5u/devices/` — Metadata-driven FX5U device catalogue (`X`, `Y`, `M`, `L`, `F`, `SM`, `T`, `C`, `D`, `Z`, `B`, `W`, `SB`, `SW`, `R`, `K`, `H`), strict radix/range parser, and dedicated `SM402` specification.
- `fx5u/instructions/` — Verified FX5U instruction catalogue (Basic Logic, Timers, Counters, Data Operations, Arithmetic, Comparison, Bit Shift).
- `fx5u/validation/` — FX5U manufacturer-specific validation engine (address syntax, octal/decimal/hex radix, ranges, bit/word checks, `SM402` write guard, division-by-zero protection, double-coil warnings, unsupported instructions).
- `fx5u/compiler/` — Deterministic Mitsubishi FX5U Intermediate Representation and Instruction List (IL) generator derived directly from the structured `PLCProject`.
- `fx5u/project/` — Six educational FX5U demonstration projects (A–F).
- `fx5u/renderer/` — Mitsubishi Engineering Mode vs Universal Modern Mode display conventions.
- `fx5u/export/` — Mitsubishi IR, IL listing export, Human-Readable Ladder Report, JSON export, and honest GX Works3 Compatibility Report.
- `fx5u/import/` — Format detection, JSON/IL import with unknown-instruction preservation, and explicit `.gx3` proprietary rejection.
- `tests/fx5u.test.tsx` — Comprehensive automated test suite.

## GX Works3 Compatibility Notice

PLC GENIUS **does not** generate or reverse-engineer native Mitsubishi `.gx3` binary project files and has **not** been compiled or verified inside official Mitsubishi Electric GX Works3 software. Always verify logic, CPU parameters, and certified hardwired safety circuits (ISO 13849 / IEC 62061) in official GX Works3 prior to field commissioning.
