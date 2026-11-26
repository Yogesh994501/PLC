# Siemens SIMATIC S7-1200 / S7-1500 Adapter

## Implementation Status
- **SIMATIC S7-1200**: `TESTED` (automated unit tests passing; NOT verified in official Siemens TIA Portal software).
- **SIMATIC S7-1500**: `IMPLEMENTED` (core LAD addressing, validation, and preview; Motion/GRAPH/F-CPU out of scope).

## Supported Addressing
- Process Image Inputs: `%I0.0`–`%I0.7`, `%IB`, `%IW`, `%ID` (read-only for coils; bit offsets strictly `0..7`).
- Process Image Outputs: `%Q0.0`–`%Q0.7`, `%QB`, `%QW`, `%QD`.
- Bit Memory: `%M0.0`–`%M4095.7` (S7-1200) / `%M16383.7` (S7-1500), `%MB`, `%MW`, `%MD`.
- Data Blocks: `DB1.DBX0.0`, `DB1.DBW0`, `DB1.DBD0`, plus quoted symbolic tags `"Motor_Run"`.
- IEC Timers & Counters: `TON_DB0`, `TOF_DB0`, `TONR_DB0`, `CTU_DB0`, `CTD_DB0` with IEC literals (`T#5000ms`, `16#FF`, integer `5`).

## Semantic Differences from Mitsubishi FX5U
- Byte.bit addressing (`%I0.0..%I0.7`) instead of FX5U octal (`X0..X7, X10..X17`).
- Native `TOF` off-delay IEC timer supported (FX5U has no native basic `TOF` coil).
- `TON`/`TOF`/`TONR` use 1 ms `TIME` literals (`T#5000ms`) and instance DBs rather than 100 ms `K` integer counts.
- `P_TRIG`/`N_TRIG` edge detection requires an explicit persistent BOOL edge memory bit.

## Authoritative References
- Siemens SIMATIC S7-1200 System Manual (`A5E02486680`)
- Siemens SIMATIC S7-1500 Automation System Manual (`A5E03461182`)
