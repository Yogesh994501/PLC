# Electrical Connectivity Model

## Principles

Electrical continuity in PLC GENIUS is represented as an explicit directed acyclic graph (DAG) stored in `rung.connectivity`. Visual renderers derive SVG coordinates from this graph — the model never infers electrical connections from x/y screen positions.

## Graph Primitives

- **Nodes (`ConnectivityNode`)**:
  - `LEFT_POWER_RAIL`: Single energized entry bus for the rung.
  - `RIGHT_POWER_RAIL`: Return bus terminating all valid output paths.
  - `ELEMENT`: Wraps a contact, coil, or instruction (`elementId`).
  - `BRANCH_SPLIT` / `BRANCH_MERGE`: Explicit electrical junction nodes for parallel and nested branches (`branchId`).
- **Connections (`ElectricalConnection`)**:
  - Directed edges (`fromNodeId -> toNodeId`) modeling left-to-right electrical power flow.

## Supported Connectivity Rules

1. Every rung has exactly one `LEFT_POWER_RAIL` and one `RIGHT_POWER_RAIL`.
2. Series elements form a linear directed chain (`node_A -> node_B -> node_C`).
3. Parallel branches split from a valid upstream node (`splitFromNodeId`) through a `BRANCH_SPLIT` node, traverse one or more series elements, pass through a `BRANCH_MERGE` node, and merge into a downstream node (`mergeToNodeId`).
4. Nested branches attach to a parent branch's `split` / `merge` junctions (`parentBranchId`).
5. Multiple output paths branch from the driving node into separate output nodes, each terminating at `RIGHT_POWER_RAIL`.

## Prohibited Topologies (Deterministically Rejected)

- Dangling nodes unreachable from `LEFT_POWER_RAIL` or unable to reach `RIGHT_POWER_RAIL`.
- Connections referencing missing node endpoints or self-loops.
- Duplicate node or edge identifiers.
- Empty branches (unintended electrical shorts).
- Cycles (backward wiring edges); state feedback must use relay contacts across scans.
