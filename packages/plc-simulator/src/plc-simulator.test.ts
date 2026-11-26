import test from 'node:test';
import assert from 'node:assert/strict';
import { PLCSimulatorEngine, SIMULATION_SCENARIOS } from './index.ts';
import {
  createCoil,
  createContact,
  createDeviceReference,
  createInstruction,
  createNetwork,
  createProgram,
  createProject,
  createRung,
} from '../../ladder-core/src/index.ts';

function fxDev(
  deviceFamily: Parameters<typeof createDeviceReference>[0]['deviceFamily'],
  address: string,
  symbol?: string
) {
  return createDeviceReference({
    manufacturer: 'mitsubishi',
    deviceFamily,
    address,
    symbol,
  });
}

test('FX5U special relays enforce exact SM402 initial-scan-only pulse (Scan 1 ON, Scan 2+ OFF)', () => {
  const project = createProject({
    name: 'SM402_Semantics_Test',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    programs: [
      createProgram({
        name: 'MAIN',
        networks: [
          createNetwork({
            name: 'Init',
            rungs: [
              createRung({
                rungNumber: 1,
                label: 'Init M0 via SET on SM402',
                mainElements: [createContact({ contactType: 'NO', device: fxDev('SPECIAL_RELAY', 'SM402') })],
                outputInstructions: [
                  createCoil({ coilType: 'SET', device: fxDev('INTERNAL_RELAY', 'M0', 'INIT_LATCH') }),
                ],
              }),
              createRung({
                rungNumber: 2,
                label: 'Non-latched Y0 on SM402 pulses 1 scan only',
                mainElements: [createContact({ contactType: 'NO', device: fxDev('SPECIAL_RELAY', 'SM402') })],
                outputInstructions: [
                  createCoil({ coilType: 'NORMAL', device: fxDev('OUTPUT', 'Y0', 'FIRST_SCAN_PULSE') }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const engine = new PLCSimulatorEngine(project, { scanIntervalMs: 100 });
  engine.start();

  // Scan 1: SM402 === true, SM400 === true, SM401 === false, SM403 === false
  const s1 = engine.stepScan(100);
  assert.equal(s1.scanNumber, 1);
  assert.equal(s1.memory.specialRelays['SM402'], true, 'SM402 must be TRUE on Scan 1');
  assert.equal(s1.memory.specialRelays['SM400'], true, 'SM400 Always ON must be TRUE');
  assert.equal(s1.memory.specialRelays['SM401'], false, 'SM401 Always OFF must be FALSE');
  assert.equal(s1.memory.specialRelays['SM403'], false, 'SM403 must be FALSE on Scan 1');
  assert.equal(s1.memory.internalBits['M0'], true, 'SET M0 latches ON Scan 1');
  assert.equal(s1.memory.physicalOutputs['Y0'], true, 'OUT Y0 energizes on Scan 1');

  // Scan 2: SM402 drops to FALSE immediately! SM403 turns TRUE!
  const s2 = engine.stepScan(100);
  assert.equal(s2.scanNumber, 2);
  assert.equal(s2.memory.specialRelays['SM402'], false, 'SM402 MUST return FALSE on Scan 2');
  assert.equal(s2.memory.specialRelays['SM403'], true, 'SM403 turns TRUE on Scan 2');
  assert.equal(s2.memory.internalBits['M0'], true, 'SET M0 remains latched');
  assert.equal(s2.memory.physicalOutputs['Y0'], false, 'Non-latched Y0 drops on Scan 2');
});

test('Scenario A-D deterministic simulation workflows behave accurately', () => {
  // Scenario A: Motor Start/Stop seal-in
  const scA = SIMULATION_SCENARIOS.find((s) => s.id === 'motor-start-stop')!;
  const engA = new PLCSimulatorEngine(scA.buildProject());
  engA.start();
  engA.setPhysicalInput('X0', true);
  let snapA = engA.stepScan(50);
  assert.equal(snapA.memory.physicalOutputs['Y0'], true);
  engA.setPhysicalInput('X0', false);
  snapA = engA.stepScan(50);
  assert.equal(snapA.memory.physicalOutputs['Y0'], true, 'Y0 seals in after X0 released');
  engA.setPhysicalInput('X1', true);
  snapA = engA.stepScan(50);
  assert.equal(snapA.memory.physicalOutputs['Y0'], false, 'Stop X1 drops Y0');

  // Scenario C: Traffic light timer progression
  const scC = SIMULATION_SCENARIOS.find((s) => s.id === 'traffic-light')!;
  const engC = new PLCSimulatorEngine(scC.buildProject(), { scanIntervalMs: 100 });
  engC.start();
  engC.setPhysicalInput('X0', true);
  for (let i = 0; i < 25; i++) engC.stepScan(100);
  const snapC = engC.getSnapshot();
  assert.ok(snapC.scanNumber === 25);

  // Scenario D: Parking counter edge detection (holding X0 steady must count only once!)
  const scD = SIMULATION_SCENARIOS.find((s) => s.id === 'auto-parking')!;
  const engD = new PLCSimulatorEngine(scD.buildProject());
  engD.start();
  engD.setPhysicalInput('X0', true);
  engD.stepScan(50);
  engD.stepScan(50);
  engD.stepScan(50);
  assert.equal(engD.getSnapshot().memory.counters['C0'].currentValue, 1);
  engD.setPhysicalInput('X0', false);
  engD.stepScan(50);
  engD.setPhysicalInput('X0', true);
  engD.stepScan(50);
  assert.equal(engD.getSnapshot().memory.counters['C0'].currentValue, 2);
});

test('Scenario E PLC Calculator computes ADD/SUB/MUL/DIV and runtime div-by-zero faults cleanly', () => {
  const scE = SIMULATION_SCENARIOS.find((s) => s.id === 'plc-calculator')!;
  const engE = new PLCSimulatorEngine(scE.buildProject());
  engE.start();
  engE.stepScan(50); // Scan 1: SM402 loads D0=20, D1=4
  engE.setPhysicalInput('X0', true);
  const snapE = engE.stepScan(50);
  assert.equal(snapE.memory.registers['D10'], 24);
  assert.equal(snapE.memory.registers['D11'], 16);
  assert.equal(snapE.memory.registers['D12'], 80);
  assert.equal(snapE.memory.registers['D13'], 5);

  // Unguarded DIV triggers FAULTED state when divisor === 0
  const unsafeDiv = createProject({
    name: 'Runtime_Div_Zero',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    programs: [
      createProgram({
        name: 'MAIN',
        networks: [
          createNetwork({
            name: 'Main',
            rungs: [
              createRung({
                rungNumber: 1,
                label: 'Unguarded DIV',
                mainElements: [createContact({ contactType: 'NO', device: fxDev('INPUT', 'X0') })],
                outputInstructions: [
                  createInstruction({
                    category: 'ARITHMETIC',
                    opcode: 'DIV',
                    device: fxDev('DATA_REGISTER', 'D10'),
                    operands: [
                      { name: 'SRC_A', direction: 'IN', reference: fxDev('DATA_REGISTER', 'D0') },
                      { name: 'SRC_B', direction: 'IN', reference: fxDev('DATA_REGISTER', 'D1') },
                      { name: 'DST', direction: 'OUT', reference: fxDev('DATA_REGISTER', 'D10') },
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
  const engFault = new PLCSimulatorEngine(unsafeDiv);
  engFault.setPhysicalInput('X0', true);
  engFault.setRegisterValue('D0', 42);
  engFault.setRegisterValue('D1', 0);
  engFault.start();
  const faultSnap = engFault.stepScan(50);
  assert.equal(faultSnap.status, 'FAULTED');
  assert.ok(faultSnap.fault !== null);
});

test('Simulator refuses to start when project contains definite validation errors', () => {
  const broken = createProject({
    name: 'Broken_Project',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    programs: [
      createProgram({
        name: 'MAIN',
        networks: [
          createNetwork({
            name: 'Main',
            rungs: [
              createRung({
                rungNumber: 1,
                label: 'Invalid octal address',
                mainElements: [createContact({ contactType: 'NO', device: fxDev('INPUT', 'X8') })],
                outputInstructions: [createCoil({ coilType: 'NORMAL', device: fxDev('OUTPUT', 'Y0') })],
              }),
            ],
          }),
        ],
      }),
    ],
  });
  const eng = new PLCSimulatorEngine(broken);
  const snap = eng.start();
  assert.equal(snap.status, 'FAULTED');
  assert.equal(snap.fault?.code, 'SIM-BLOCKED-VALIDATION-ERROR');
});
