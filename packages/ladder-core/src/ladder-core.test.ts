import test from 'node:test';
import assert from 'node:assert/strict';
import {
  UNIVERSAL_SCHEMA_VERSION,
  addParallelBranchToRung,
  attachOutputPathToRung,
  convertRungToLogicalExpressions,
  createBasicMotorControlUniversalProject,
  createCoil,
  createContact,
  createDeviceReference,
  createInstruction,
  createNetwork,
  createProgram,
  createProject,
  createRung,
  deserializeProject,
  evaluateLogicalExpression,
  formatLogicalExpression,
  resetIdCounterForTesting,
  serializeProject,
  validateRungConnectivity,
  validateUniversalProject,
} from './index.ts';
import { mapUniversalProjectToMitsubishiFX5U } from '../../../src/manufacturers/mitsubishi-mapper.ts';

test('Phase 2: Project, program, network, rung, contact, coil, and instruction factory creation', () => {
  resetIdCounterForTesting();
  const inDev = createDeviceReference({
    deviceFamily: 'INPUT',
    address: 'IN_SENSOR_A',
    symbol: 'SENSOR_A',
  });
  const timerDev = createDeviceReference({
    deviceFamily: 'TIMER',
    address: 'TMR_DWELL',
    symbol: 'DWELL_TMR',
  });
  const presetDev = createDeviceReference({
    deviceFamily: 'CONSTANT',
    address: '5000',
    dataType: 'TIME',
  });

  const c1 = createContact({ contactType: 'NO', device: inDev });
  const t1 = createInstruction({
    category: 'TIMER',
    opcode: 'TON',
    device: timerDev,
    operands: [{ name: 'PT', direction: 'IN', reference: presetDev }],
  });
  const rung = createRung({
    rungNumber: 1,
    label: 'Sensor Dwell Timer',
    mainElements: [c1],
    outputInstructions: [t1],
  });
  const net = createNetwork({ name: 'Main_Net', executionOrder: 0, rungs: [rung] });
  const prog = createProgram({ name: 'MAIN', executionOrder: 0, networks: [net] });
  const proj = createProject({ name: 'Factory_Test', programs: [prog] });

  assert.equal(proj.name, 'Factory_Test');
  assert.equal(proj.programs.length, 1);
  assert.equal(proj.programs[0].networks[0].rungs.length, 1);
  assert.equal(rung.connectivity.nodes.length, 4); // left rail, right rail, c1, t1
  const validation = validateUniversalProject(proj);
  assert.equal(validation.valid, true, JSON.stringify(validation.issues));
});

test('Phase 2: Series connections, parallel branches, branch merging, and nested branches evaluate accurately', () => {
  const devA = createDeviceReference({ deviceFamily: 'INPUT', address: 'A', symbol: 'A' });
  const devB = createDeviceReference({ deviceFamily: 'INPUT', address: 'B', symbol: 'B' });
  const devC = createDeviceReference({ deviceFamily: 'INPUT', address: 'C', symbol: 'C' });
  const devD = createDeviceReference({ deviceFamily: 'INPUT', address: 'D', symbol: 'D' });
  const devOut = createDeviceReference({ deviceFamily: 'OUTPUT', address: 'OUT1', symbol: 'OUT1' });

  const elA = createContact({ id: 'el_a', contactType: 'NO', device: devA });
  const elB = createContact({ id: 'el_b', contactType: 'NC', device: devB });
  const elC = createContact({ id: 'el_c', contactType: 'NO', device: devC });
  const elD = createContact({ id: 'el_d', contactType: 'POSITIVE_EDGE', device: devD });
  const elOut = createCoil({ id: 'el_out', coilType: 'NORMAL', device: devOut });

  const baseRung = createRung({
    id: 'rung_nested',
    rungNumber: 1,
    mainElements: [elA, elB],
    outputInstructions: [elOut],
  });

  // Parallel branch C around A, merging into B
  const { rung: withPar, branch: br1 } = addParallelBranchToRung(baseRung, {
    splitFromNodeId: baseRung.connectivity.leftRailNodeId,
    mergeToNodeId: `node_${elB.id}`,
    branchElements: [elC],
    comment: 'Parallel bypass branch C',
  });

  // Nested branch D inside branch 1 (splitting from br1 split junction, merging into br1 merge junction)
  const { rung: withNested } = addParallelBranchToRung(withPar, {
    splitFromNodeId: `${br1.id}_split`,
    mergeToNodeId: `${br1.id}_merge`,
    branchElements: [elD],
    parentBranchId: br1.id,
    comment: 'Nested rising-edge pulse branch D',
  });

  // Attach second output coil to test multiple output paths
  const out2 = createCoil({
    id: 'el_out2',
    coilType: 'SET',
    device: createDeviceReference({ deviceFamily: 'OUTPUT', address: 'OUT2', symbol: 'OUT2' }),
  });
  const finalRung = attachOutputPathToRung(withNested, out2);

  const connIssues = validateRungConnectivity(finalRung);
  assert.equal(connIssues.length, 0, JSON.stringify(connIssues));

  const logic = convertRungToLogicalExpressions(finalRung);
  assert.equal(logic.ok, true);
  if (logic.ok) {
    assert.equal(logic.outputs.length, 2);
    const formatted = formatLogicalExpression(logic.driveCondition);
    assert.ok(formatted.includes('OR'));
    assert.ok(formatted.includes('NOT(B)'));
    assert.ok(formatted.includes('R_TRIG(D)'));

    // Pure logical evaluation: (A OR C OR R_TRIG(D)) AND NOT(B)
    assert.equal(evaluateLogicalExpression(logic.driveCondition, { currentBits: { A: true, B: false } }), true);
    assert.equal(evaluateLogicalExpression(logic.driveCondition, { currentBits: { A: true, B: true } }), false);
    assert.equal(evaluateLogicalExpression(logic.driveCondition, { currentBits: { C: true, B: false } }), true);
    assert.equal(
      evaluateLogicalExpression(logic.driveCondition, {
        currentBits: { D: true, B: false },
        previousBits: { D: false, B: false },
      }),
      true
    );
    assert.equal(
      evaluateLogicalExpression(logic.driveCondition, {
        currentBits: { D: true, B: false },
        previousBits: { D: true, B: false },
      }),
      false
    );
  }
});

test('Phase 2: Invalid connections (dangling, missing endpoints, cycles, invalid branch merges) are caught deterministically', () => {
  const elA = createContact({
    id: 'el_bad_a',
    contactType: 'NO',
    device: createDeviceReference({ deviceFamily: 'INPUT', address: 'IN_0' }),
  });
  const elOut = createCoil({
    id: 'el_bad_out',
    coilType: 'NORMAL',
    device: createDeviceReference({ deviceFamily: 'OUTPUT', address: 'OUT_0' }),
  });
  const rung = createRung({
    id: 'rung_bad',
    rungNumber: 1,
    mainElements: [elA],
    outputInstructions: [elOut],
  });

  // Inject dangling missing endpoint + backward cycle
  rung.connectivity.connections.push(
    { id: 'conn_dangling', fromNodeId: 'node_el_bad_a', toNodeId: 'non_existent_node' },
    { id: 'conn_cycle', fromNodeId: 'node_el_bad_out', toNodeId: 'node_el_bad_a' }
  );

  const issues = validateRungConnectivity(rung);
  assert.ok(issues.some((i) => i.errorCode === 'CONN_MISSING_ENDPOINT'));
  assert.ok(issues.some((i) => i.errorCode === 'CONN_GRAPH_CYCLE'));

  // Safe logical converter refuses to guess on invalid connectivity
  const logic = convertRungToLogicalExpressions(rung);
  assert.equal(logic.ok, false);
});

test('Phase 2: Duplicate identifiers and structural validation errors are flagged', () => {
  const proj = createBasicMotorControlUniversalProject();
  // Inject duplicate ID and duplicate executionOrder
  proj.programs[0].networks[0].rungs[1].id = proj.programs[0].networks[0].rungs[0].id;
  proj.programs[0].networks[0].rungs[1].rungNumber = proj.programs[0].networks[0].rungs[0].rungNumber;

  const result = validateUniversalProject(proj);
  assert.equal(result.valid, false);
  assert.ok(result.issues.some((i) => i.errorCode === 'STRUCT_DUPLICATE_ID'));
  assert.ok(result.issues.some((i) => i.errorCode === 'STRUCT_DUPLICATE_RUNG_NUMBER'));
});

test('Phase 2: Basic Motor Control example passes universal validation, maps cleanly to FX5U adapter, and round-trips serialization with checksum verification', () => {
  const universalProj = createBasicMotorControlUniversalProject();
  const val = validateUniversalProject(universalProj);
  assert.equal(val.valid, true, JSON.stringify(val.issues));
  assert.equal(universalProj.programs[0].networks[0].rungs.length, 3);

  // Logical test of Rung 1 holding circuit: (START_PB OR MOTOR_RUN) AND NOT(STOP_PB) AND NOT(ESTOP_ACTIVE)
  const rung1Logic = convertRungToLogicalExpressions(universalProj.programs[0].networks[0].rungs[0]);
  assert.equal(rung1Logic.ok, true);
  if (rung1Logic.ok) {
    assert.equal(
      evaluateLogicalExpression(rung1Logic.driveCondition, {
        currentBits: { START_PB: true, STOP_PB: false, ESTOP_ACTIVE: false },
      }),
      true
    );
    assert.equal(
      evaluateLogicalExpression(rung1Logic.driveCondition, {
        currentBits: { START_PB: false, MOTOR_RUN: true, STOP_PB: false, ESTOP_ACTIVE: false },
      }),
      true
    );
    assert.equal(
      evaluateLogicalExpression(rung1Logic.driveCondition, {
        currentBits: { START_PB: false, MOTOR_RUN: true, STOP_PB: true, ESTOP_ACTIVE: false },
      }),
      false
    );
  }

  // Adapter mapping strictly outside universal core
  const fx5uProj = mapUniversalProjectToMitsubishiFX5U(universalProj);
  assert.equal(fx5uProj.manufacturer, 'mitsubishi');
  assert.equal(fx5uProj.programs[0].networks[0].rungs[0].elements[0].device.address, 'X0');
  assert.equal(fx5uProj.programs[0].networks[0].rungs[0].outputInstructions[0].device.address, 'Y0');

  // Serialization & Deserialization integrity
  const serialized = serializeProject(fx5uProj, '1.0.0');
  const parsedEnvelope = JSON.parse(serialized);
  assert.equal(parsedEnvelope.schemaVersion, UNIVERSAL_SCHEMA_VERSION);

  const loaded = deserializeProject(serialized);
  assert.equal(loaded.ok, true);
  assert.deepEqual(loaded.project, fx5uProj);

  // Tampering fails checksum integrity check
  const tampered = serialized.replace('Y0', 'Y7');
  const failed = deserializeProject(tampered);
  assert.equal(failed.ok, false);
  assert.ok(failed.error?.includes('integrity check failed'));

  // Backward-compatible legacy v1.0.0 migration
  const legacyV1 = JSON.stringify({
    schemaVersion: '1.0.0',
    project: { id: 'proj_old', name: 'Legacy Project', programs: [] },
  });
  const migrated = deserializeProject(legacyV1);
  assert.equal(migrated.ok, true);
  assert.equal(migrated.migratedFrom, '1.0.0');
  assert.equal(migrated.project?.projectSettings.scanCycleWatchdogMs, 200);
});
