# Manufacturer-Independent Device Address Model

## Design Separation

The universal core (`@plc-genius/ladder-core`) uses `DeviceReference` objects without hardcoding any vendor addressing rules (such as Mitsubishi FX5U octal `X`/`Y` limits or Siemens `%I0.0` byte.bit notation). Vendor validation and symbolic-to-physical mapping live strictly inside manufacturer adapters (e.g., `src/manufacturers/registry.ts` and `src/manufacturers/mitsubishi-mapper.ts`).

## DeviceReference Schema

```json
{
  "manufacturer": "universal",
  "deviceFamily": "INPUT",
  "address": "SYM_START_PB",
  "dataType": "BOOL",
  "symbol": "START_PB",
  "description": "Momentary Start Pushbutton (NO)"
}
```

## Supported Device Families

- `INPUT`
- `OUTPUT`
- `INTERNAL_RELAY`
- `TIMER`
- `COUNTER`
- `DATA_REGISTER`
- `SPECIAL_RELAY`
- `CONSTANT`
- `MEMORY_AREA`

## Adapter Mapping Example (Mitsubishi FX5U)

When targeting a Mitsubishi MELSEC iQ-F FX5U controller, `mapUniversalProjectToMitsubishiFX5U()` translates symbolic core references (`SYM_START_PB -> X0`, `SYM_MOTOR_CMD -> Y0`) and validates each target address against FX5U octal/decimal device limits.
