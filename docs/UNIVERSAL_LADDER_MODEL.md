# Universal PLC Ladder Logic Data Model

## Overview

The `@plc-genius/ladder-core` and `@plc-genius/shared-types` packages implement a strictly typed, manufacturer-independent PLC ladder logic document model. The model represents real electrical connectivity, execution order, logical expressions, and symbolic device references without coupling the core engine to visual screen coordinates or vendor-specific addressing rules.

## Document Hierarchy

```text
PLCProject
 ├── projectSettings
 └── programs: PLCProgram[] (ordered by executionOrder)
      ├── tasks: ProgramTask[]
      └── networks: LadderNetwork[] (ordered by executionOrder)
           └── rungs: LadderRung[] (ordered by rungNumber)
                ├── mainPath: LadderPath
                ├── branches: LadderBranch[] (parallel & nested)
                ├── outputInstructions: (UniversalCoilElement | UniversalInstructionElement)[]
                ├── elements: UniversalLadderElement[]
                └── connectivity: RungConnectivityGraph
```

## Supported Generic Elements

- **Contacts**: `NO` (Normally Open), `NC` (Normally Closed), `POSITIVE_EDGE`, `NEGATIVE_EDGE`
- **Coils**: `NORMAL`, `SET`, `RESET`, `NEGATED`
- **Instructions**: `TIMER`, `COUNTER`, `COMPARE`, `ARITHMETIC`, `MOVE`, `SHIFT`, `DATA_CONVERSION`, `FUNCTION_BLOCK`

## Example Minimal Project JSON

```json
{
  "id": "proj_basic_motor_universal",
  "name": "Mitsubishi FX5U — Basic Motor Control",
  "manufacturer": "universal",
  "plcModel": "GENERIC_IEC_61131_3",
  "firmwareVersion": "1.0.0",
  "programs": [
    {
      "id": "prog_motor_main",
      "name": "MAIN_MOTOR_CTRL",
      "executionOrder": 0,
      "tasks": [{ "id": "task_1", "name": "MAIN_CYCLIC", "taskType": "CYCLIC", "intervalMs": 10, "priority": 1 }],
      "networks": [
        {
          "id": "net_basic_motor",
          "name": "Basic_Motor_Control",
          "executionOrder": 0,
          "rungs": []
        }
      ]
    }
  ]
}
```
