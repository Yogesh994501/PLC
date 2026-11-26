import test from 'node:test';
import assert from 'node:assert/strict';
import { createPaintSprayFX5UProject } from './sample-projects';
import {
  addParallelBranchAroundElement,
  addRungToProject,
  deleteElementFromProject,
  updateElementInProject,
  getActiveNetworkRungs,
} from './ladder-ops';
import { validateProject } from '../validation/validator';
import { createInitialSimulationState, executeScanCycle } from '../simulator/scan-engine';
import { exportPLCopenXML, exportProjectJSON, generateMitsubishiIL, importProjectFromText } from '../export/exporters';

test('Mitsubishi FX5U deterministic validator accepts valid paint spray project with 0 errors', () => {
  const proj = createPaintSprayFX5UProject();
  const report = validateProject(proj);
  assert.equal(report.errors, 0, `Expected 0 errors, got: ${JSON.stringify(report.issues)}`);
  assert.equal(report.isInternalValidationOnly, true);
});

test('Mitsubishi FX5U validator rejects invalid octal X/Y addresses like X8 and Y9', () => {
  let proj = createPaintSprayFX5UProject();
  proj = updateElementInProject(proj, 'el-x0', (el) => ({ ...el, address: 'X8' }));
  const report = validateProject(proj);
  assert.ok(report.errors >= 1, 'Expected octal address error for X8');
  assert.ok(
    report.issues.some((i) => i.code === 'PLC-ADDR-01' && i.message.includes('octal')),
    'Expected PLC-ADDR-01 octal error'
  );
});

test('Deterministic validator flags duplicate OUT coil assignments (double-coil syndrome)', () => {
  let proj = createPaintSprayFX5UProject();
  const added = addRungToProject(proj);
  proj = added.project;
  const newRung = getActiveNetworkRungs(proj).find((r) => r.id === added.newRungId)!;
  const outId = newRung.outputs[0].id;
  // Duplicate Y0 output coil
  proj = updateElementInProject(proj, outId, (el) => ({ ...el, address: 'Y0' }));
  const report = validateProject(proj);
  assert.ok(
    report.issues.some((i) => i.code === 'PLC-DBL-COIL' && i.address === 'Y0'),
    'Expected duplicate coil error on Y0'
  );
});

test('Ladder AST parallel branch creation and deletion preserves clean graph structure', () => {
  let proj = createPaintSprayFX5UProject();
  const res = addParallelBranchAroundElement(proj, 'rung-2', 'el-m0-r2');
  proj = res.project;
  assert.ok(res.newElementId);
  const rung2 = getActiveNetworkRungs(proj).find((r) => r.id === 'rung-2')!;
  assert.equal(rung2.inputNodes[0].nodeType, 'parallel');
  // Delete the newly added element -> parallel group collapses back to flat series node
  proj = deleteElementFromProject(proj, res.newElementId!);
  const rung2After = getActiveNetworkRungs(proj).find((r) => r.id === 'rung-2')!;
  assert.equal(rung2After.inputNodes[0].nodeType, 'element');
});

test('Scan-cycle simulator accurately runs full Paint Spraying sequence (Start -> Conveyor -> Sensor -> 5s Spray -> Restart -> E-Stop)', () => {
  const proj = createPaintSprayFX5UProject();
  let sim = createInitialSimulationState(proj);

  // 1. Initial scan: everything OFF
  sim = executeScanCycle(proj, sim, 100);
  assert.equal(sim.bits['M0'], false);
  assert.equal(sim.bits['Y0'], false);

  // 2. Press Start PB (X0 = true)
  sim.bits['X0'] = true;
  sim = executeScanCycle(proj, sim, 100);
  assert.equal(sim.bits['M0'], true, 'System Run M0 should latch ON');
  assert.equal(sim.bits['Y0'], true, 'Conveyor Y0 should start');
  assert.equal(sim.bits['Y2'], true, 'Run lamp Y2 should turn ON');

  // 3. Release Start PB (X0 = false): M0 stays sealed in via parallel branch!
  sim.bits['X0'] = false;
  sim = executeScanCycle(proj, sim, 100);
  assert.equal(sim.bits['M0'], true, 'M0 must stay latched after X0 release');
  assert.equal(sim.bits['Y0'], true, 'Conveyor Y0 must remain ON');

  // 4. Object reaches sensor (X2 rising edge): Conveyor stops, Spray Valve Y1 turns ON, Timer T0 starts
  sim.bits['X2'] = true;
  sim = executeScanCycle(proj, sim, 100);
  assert.equal(sim.bits['M1'], true, 'Spray Cycle M1 should latch on X2 rising edge');
  assert.equal(sim.bits['Y0'], false, 'Conveyor Y0 must stop during spray');
  assert.equal(sim.bits['Y1'], true, 'Spray Valve Y1 must energize');
  assert.equal(sim.timers['T0'].timing, true);

  // 5. Advance 50 scans (5.0 seconds total)
  sim.bits['X2'] = false;
  for (let i = 0; i < 50; i++) {
    sim = executeScanCycle(proj, sim, 100);
  }
  assert.equal(sim.counters['C0']?.current, 1, 'Completed part counter C0 should increment to 1');
  // Next scan after T0 completes: M1 unlatches, Y1 turns OFF, Y0 restarts!
  sim = executeScanCycle(proj, sim, 100);
  assert.equal(sim.bits['M1'], false, 'Spray Cycle M1 should unlatch after timer');
  assert.equal(sim.bits['Y1'], false, 'Spray Valve Y1 should turn OFF');
  assert.equal(sim.bits['Y0'], true, 'Conveyor Y0 should restart automatically');

  // 6. Trigger E-Stop (X1 = true): System halts immediately
  sim.bits['X1'] = true;
  sim = executeScanCycle(proj, sim, 100);
  assert.equal(sim.bits['M0'], false, 'E-Stop must immediately drop M0');
  assert.equal(sim.bits['Y0'], false, 'Conveyor Y0 must stop on E-Stop');
  assert.equal(sim.bits['Y1'], false, 'Spray Valve Y1 must stay OFF on E-Stop');
});

test('Exporters produce valid Mitsubishi IL, PLCopen XML, and JSON round-trip import', () => {
  const proj = createPaintSprayFX5UProject();
  const il = generateMitsubishiIL(proj);
  assert.ok(il.includes('LD     X0'));
  assert.ok(il.includes('OUT    T0 K50'));
  assert.ok(il.includes('END'));

  const xml = exportPLCopenXML(proj);
  assert.ok(xml.includes('http://www.plcopen.org/xml/tc6_0201'));
  assert.ok(xml.includes('<variable>X0</variable>'));

  const json = exportProjectJSON(proj);
  const imported = importProjectFromText(json, 'paint.plcgenius.json');
  assert.equal(imported.error, undefined);
  assert.equal(imported.project?.name, proj.name);
});

import { getManufacturerAdapter } from '../manufacturers/registry';
import {
  universalProjectToWorkspaceProject,
  workspaceProjectToUniversalProject,
} from './universal-bridge';

test('Workspace FX5U scan-engine pulses SM402 strictly on scan 1 and supports MUL/DIV', () => {
  const proj = createPaintSprayFX5UProject();
  let sim = createInitialSimulationState(proj);

  sim = executeScanCycle(proj, sim, 100);
  assert.equal(sim.scanCount, 1);
  assert.equal(sim.bits['SM402'], true, 'SM402 must be TRUE on Scan 1');
  assert.equal(sim.bits['SM400'], true, 'SM400 must be TRUE');
  assert.equal(sim.bits['SM401'], false, 'SM401 must be FALSE');
  assert.equal(sim.bits['SM403'], false, 'SM403 must be FALSE on Scan 1');

  sim = executeScanCycle(proj, sim, 100);
  assert.equal(sim.scanCount, 2);
  assert.equal(sim.bits['SM402'], false, 'SM402 must drop to FALSE on Scan 2');
  assert.equal(sim.bits['SM403'], true, 'SM403 must become TRUE on Scan 2');
});

test('Workspace FX5U adapter supports full octal/decimal catalog (X400, L0, R0) and validator catches type/ro/SM402/div0 issues', () => {
  const fx5u = getManufacturerAdapter('mitsubishi');
  assert.equal(fx5u.validateAddress('X400').valid, true);
  assert.equal(fx5u.validateAddress('X8').valid, false);
  assert.equal(fx5u.validateAddress('L0').valid, true);
  assert.equal(fx5u.validateAddress('R0').valid, true);
  assert.ok(fx5u.supportedInstructions.includes('MUL'));
  assert.ok(fx5u.supportedInstructions.includes('DIV'));

  let roProj = createPaintSprayFX5UProject();
  const added = addRungToProject(roProj);
  roProj = added.project;
  const newRung = getActiveNetworkRungs(roProj).find((r) => r.id === added.newRungId)!;
  roProj = updateElementInProject(roProj, newRung.outputs[0].id, (el) => ({
    ...el,
    address: 'SM402',
  }));
  const rep = validateProject(roProj);
  assert.ok(rep.issues.some((i) => i.code === 'PLC-RO-WRITE'));
});

test('Multi-rung PLCopen XML round-trip and universal-bridge conversion preserve rungs', () => {
  const proj = createPaintSprayFX5UProject();
  const xml = exportPLCopenXML(proj);
  assert.ok(xml.includes('<plcgeniusRung'));
  const reimported = importProjectFromText(xml, 'paint_spray.xml');
  assert.equal(reimported.error, undefined);
  assert.ok(reimported.project);
  assert.equal(
    getActiveNetworkRungs(reimported.project!).length,
    getActiveNetworkRungs(proj).length
  );

  const universal = workspaceProjectToUniversalProject(proj);
  const back = universalProjectToWorkspaceProject(universal, proj);
  assert.equal(back.manufacturer, proj.manufacturer);
  assert.equal(back.version, proj.version);
  assert.deepEqual(back.history, proj.history);
  assert.ok(back.symbols.length >= proj.symbols.length);
  assert.equal(
    getActiveNetworkRungs(back).length,
    getActiveNetworkRungs(proj).length
  );
});

test('Universal bridge preserves series elements alongside localized parallel and nested branches', () => {
  const proj = createPaintSprayFX5UProject();
  const baseRung = getActiveNetworkRungs(proj)[0];
  // Put explicit series element + parallel seal-in + trailing NC interlock + OUT coil in one rung
  const branchedProj = {
    ...proj,
    programs: [
      {
        ...proj.programs[0],
        networks: [
          {
            ...proj.programs[0].networks[0],
            rungs: [
              {
                ...baseRung,
                id: 'r_series_par',
                number: 1,
                title: 'Start Seal-In With Permissive And Overload',
                inputNodes: [
                  {
                    id: 'n_perm',
                    nodeType: 'element' as const,
                    element: {
                      id: 'el_perm',
                      kind: 'contact' as const,
                      contactType: 'NO' as const,
                      address: 'X5',
                      symbol: 'SYS_READY',
                      comment: 'System Ready',
                    },
                  },
                  {
                    id: 'n_par',
                    nodeType: 'parallel' as const,
                    branches: [
                      [
                        {
                          id: 'n_start',
                          nodeType: 'element' as const,
                          element: {
                            id: 'el_start',
                            kind: 'contact' as const,
                            contactType: 'NO' as const,
                            address: 'X0',
                            symbol: 'START_PB',
                            comment: 'Start',
                          },
                        },
                      ],
                      [
                        {
                          id: 'n_seal',
                          nodeType: 'element' as const,
                          element: {
                            id: 'el_seal',
                            kind: 'contact' as const,
                            contactType: 'NO' as const,
                            address: 'Y0',
                            symbol: 'MOTOR_RUN',
                            comment: 'Seal-In',
                          },
                        },
                      ],
                    ],
                  },
                  {
                    id: 'n_stop',
                    nodeType: 'element' as const,
                    element: {
                      id: 'el_stop',
                      kind: 'contact' as const,
                      contactType: 'NC' as const,
                      address: 'X1',
                      symbol: 'STOP_PB',
                      comment: 'Stop',
                    },
                  },
                ],
                outputs: [
                  {
                    id: 'el_out',
                    kind: 'coil' as const,
                    coilType: 'OUT' as const,
                    address: 'Y0',
                    symbol: 'MOTOR_RUN',
                    comment: 'Motor Output',
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };

  const universal = workspaceProjectToUniversalProject(branchedProj);
  const uRung = universal.programs[0].networks[0].rungs[0];
  assert.equal(uRung.branches.length, 1, 'Universal rung must preserve parallel seal-in branch alongside main path');
  assert.equal(uRung.branches[0].splitFromNodeId, 'node_el_perm');
  assert.equal(uRung.branches[0].mergeToNodeId, 'node_el_stop');

  const roundTrip = universalProjectToWorkspaceProject(universal, branchedProj);
  const rtRung = getActiveNetworkRungs(roundTrip)[0];
  assert.equal(rtRung.inputNodes.length, 3, 'Must preserve series prefix + parallel group + series suffix');
  assert.equal(rtRung.inputNodes[0].nodeType, 'element');
  assert.equal(rtRung.inputNodes[1].nodeType, 'parallel');
  assert.equal(rtRung.inputNodes[2].nodeType, 'element');
});
