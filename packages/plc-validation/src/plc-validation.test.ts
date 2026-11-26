import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePLCProject } from './index.ts';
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
import { SIMULATION_SCENARIOS } from '../../plc-simulator/src/scenarios.ts';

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

test('Phase 7 Scenarios A-E pass validatePLCProject with zero definite errors', () => {
  for (const sc of SIMULATION_SCENARIOS) {
    const project = sc.buildProject();
    const report = validatePLCProject(project);
    assert.equal(
      report.valid,
      true,
      `Scenario ${sc.code} (${sc.title}) failed validation: ${JSON.stringify(report.diagnostics)}`
    );
    assert.equal(report.summary.errors, 0);
  }
});

test('Detects contradictory NO and NC contacts on the same device in series', () => {
  const project = createProject({
    name: 'Contradiction_Test',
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
                label: 'Always impossible series',
                mainElements: [
                  createContact({ contactType: 'NO', device: fxDev('INPUT', 'X0', 'START') }),
                  createContact({ contactType: 'NC', device: fxDev('INPUT', 'X0', 'START') }),
                ],
                outputInstructions: [
                  createCoil({ coilType: 'NORMAL', device: fxDev('OUTPUT', 'Y0', 'MOTOR') }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const report = validatePLCProject(project);
  assert.ok(
    report.diagnostics.some(
      (d) => d.code.includes('CONTRADICT') || d.message.toLowerCase().includes('contradict')
    ),
    `Expected contradiction diagnostic, got ${JSON.stringify(report.diagnostics)}`
  );
});

test('Rejects read-only FX5U system relay writes (OUT SM400 / OUT SM402)', () => {
  const project = createProject({
    name: 'FX5U_RO_Relay_Write',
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
                label: 'Illegal SM402 write',
                mainElements: [createContact({ contactType: 'NO', device: fxDev('INPUT', 'X0') })],
                outputInstructions: [
                  createCoil({ coilType: 'NORMAL', device: fxDev('SPECIAL_RELAY', 'SM402') }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const report = validatePLCProject(project);
  assert.equal(report.valid, false);
  assert.ok(report.summary.errors >= 1);
});

test('Flags definite division by zero constant and unguarded DIV divisor warning', () => {
  const definiteDivZero = createProject({
    name: 'Div_Zero_Const',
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
                label: 'DIV by K0',
                mainElements: [createContact({ contactType: 'NO', device: fxDev('INPUT', 'X0') })],
                outputInstructions: [
                  createInstruction({
                    category: 'ARITHMETIC',
                    opcode: 'DIV',
                    device: fxDev('DATA_REGISTER', 'D10'),
                    operands: [
                      { name: 'SRC_A', direction: 'IN', reference: fxDev('DATA_REGISTER', 'D0') },
                      { name: 'SRC_B', direction: 'IN', reference: fxDev('CONSTANT', 'K0') },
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

  const constReport = validatePLCProject(definiteDivZero);
  assert.equal(constReport.valid, false);
  assert.ok(constReport.diagnostics.some((d) => d.code === 'VAL-LOGIC-DIV-ZERO-CONST'));

  const unguardedDiv = createProject({
    name: 'Div_Unguarded',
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

  const guardReport = validatePLCProject(unguardedDiv);
  assert.equal(guardReport.valid, true);
  assert.ok(guardReport.diagnostics.some((d) => d.code === 'VAL-LOGIC-DIV-ZERO-GUARD'));
});
