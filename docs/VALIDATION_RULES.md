# Deterministic Structural Validation Rules

Validation in `@plc-genius/ladder-core` (`validateUniversalProject`) is 100% deterministic and never relies on AI responses.

## Severity Levels

- `error`: Structural defect that prevents safe logical conversion or execution.
- `warning`: Potential engineering defect (e.g., conflicting standard coils or empty program).
- `info`: Advisory notices (including educational/safety banners).

## Rule Catalog

| Error Code | Severity | Description |
| :--- | :--- | :--- |
| `STRUCT_EMPTY_ID` / `STRUCT_DUPLICATE_ID` | error | Missing or colliding IDs across projects, programs, networks, rungs, branches, or elements. |
| `STRUCT_MISSING_PROJECT_NAME` / `STRUCT_MISSING_PROGRAM_NAME` | error | Required hierarchy names missing. |
| `STRUCT_INVALID_EXECUTION_ORDER` / `STRUCT_DUPLICATE_EXECUTION_ORDER` | error | Non-integer, negative, or duplicated scan execution order on programs or networks. |
| `STRUCT_DUPLICATE_RUNG_NUMBER` | error | Two rungs share the same rungNumber inside a network. |
| `STRUCT_MISSING_OUTPUT` | error | Rung has no output coil or instruction. |
| `STRUCT_COIL_DRIVES_INPUT` | error | Output coil targets an `INPUT` device family. |
| `STRUCT_MISSING_OPCODE` / `STRUCT_MISSING_OPERANDS` | error | Instruction lacks an opcode or required operand list. |
| `STRUCT_CONFLICTING_COIL_ASSIGNMENT` | warning | Multiple `NORMAL`/`NEGATED` coils write to the same device address. |
| `CONN_MISSING_ENDPOINT` / `CONN_SELF_LOOP` | error | Invalid electrical connection endpoints. |
| `CONN_DANGLING_SOURCE` / `CONN_DANGLING_TERMINATION` | error | Node disconnected from left or right power rail. |
| `CONN_DISCONNECTED_OUTPUT` | error | Output instruction is not wired between power rails. |
| `CONN_INVALID_BRANCH_MERGE` / `CONN_EMPTY_BRANCH` | error | Malformed branch split/merge or empty bypass branch. |
| `CONN_GRAPH_CYCLE` | error | Cyclic backward electrical connection inside a rung. |
