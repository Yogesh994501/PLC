import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  addParallelBranchToRung,
  attachOutputPathToRung,
  createCoil,
  createContact,
  createDeviceReference,
  createInstruction,
  createNetwork,
  createRung,
} from '../../ladder-core/src/index.ts';
import {
  computeFitToContentTransform,
  computeNetworkLayout,
  createAdvancedElementsRendererDemo,
  createMotorControlRendererDemo,
  ENGINEERING_THEME,
  LadderDiagramSvg,
  MODERN_THEME,
  type LadderDisplayOptions,
} from './index.ts';

const DEFAULT_DISPLAY: LadderDisplayOptions = {
  theme: 'engineering',
  showGrid: true,
  showDeviceLabels: true,
  showComments: true,
  showRightRail: true,
  minCanvasWidth: 960,
};

function renderNetworkToSvg(
  network: Parameters<typeof computeNetworkLayout>[0],
  display: Partial<LadderDisplayOptions> = {},
  extraProps: Partial<React.ComponentProps<typeof LadderDiagramSvg>> = {}
): string {
  return renderToStaticMarkup(
    React.createElement(LadderDiagramSvg, {
      network,
      display: { ...DEFAULT_DISPLAY, ...display },
      ...extraProps,
    })
  );
}

test('Phase 3: Renders NO, NC, Positive-Edge, and Negative-Edge contacts accurately in SVG', () => {
  const dev = (addr: string) =>
    createDeviceReference({
      manufacturer: 'universal',
      deviceFamily: 'INPUT',
      address: addr,
      symbol: addr,
    });
  const outDev = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'OUTPUT',
    address: 'OUT_1',
    symbol: 'OUT_1',
  });

  const rung = createRung({
    id: 'r_contacts',
    rungNumber: 1,
    label: 'All Contact Variants',
    mainElements: [
      createContact({ id: 'c_no', contactType: 'NO', device: dev('IN_NO') }),
      createContact({ id: 'c_nc', contactType: 'NC', device: dev('IN_NC') }),
      createContact({ id: 'c_pos', contactType: 'POSITIVE_EDGE', device: dev('IN_POS') }),
      createContact({ id: 'c_neg', contactType: 'NEGATIVE_EDGE', device: dev('IN_NEG') }),
    ],
    outputInstructions: [createCoil({ id: 'q_1', coilType: 'NORMAL', device: outDev })],
  });
  const net = createNetwork({ id: 'n_contacts', name: 'Contacts', rungs: [rung] });
  const svg = renderNetworkToSvg(net);

  assert.match(svg, /data-contact-type="NO"/);
  assert.match(svg, /data-contact-type="NC"/);
  assert.match(svg, /data-symbol-marker="nc-slash"/);
  assert.match(svg, /data-contact-type="POSITIVE_EDGE"/);
  assert.match(svg, /data-symbol-marker="pos-edge"/);
  assert.match(svg, /data-contact-type="NEGATIVE_EDGE"/);
  assert.match(svg, /data-symbol-marker="neg-edge"/);
  assert.match(svg, />IN_NO</);
  assert.match(svg, />IN_NC</);
  assert.match(svg, />IN_POS</);
  assert.match(svg, />IN_NEG</);
});

test('Phase 3: Renders Normal, Set, Reset, and Negated coils accurately in SVG', () => {
  const inDev = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'INPUT',
    address: 'IN_EN',
  });
  const mkCoil = (id: string, coilType: 'NORMAL' | 'SET' | 'RESET' | 'NEGATED', addr: string) =>
    createCoil({
      id,
      coilType,
      device: createDeviceReference({
        manufacturer: 'universal',
        deviceFamily: 'OUTPUT',
        address: addr,
      }),
    });

  let rung = createRung({
    id: 'r_coils',
    rungNumber: 1,
    label: 'All Coil Variants',
    mainElements: [createContact({ id: 'c_en', contactType: 'NO', device: inDev })],
    outputInstructions: [mkCoil('q_norm', 'NORMAL', 'OUT_NORM')],
  });
  rung = attachOutputPathToRung(rung, mkCoil('q_set', 'SET', 'OUT_SET'));
  rung = attachOutputPathToRung(rung, mkCoil('q_rst', 'RESET', 'OUT_RST'));
  rung = attachOutputPathToRung(rung, mkCoil('q_neg', 'NEGATED', 'OUT_NEG'));

  const net = createNetwork({ id: 'n_coils', name: 'Coils', rungs: [rung] });
  const layout = computeNetworkLayout(net);
  const svg = renderNetworkToSvg(net);

  // Verify multiple outputs are vertically stacked on separate non-overlapping rows with output bus
  const outputs = layout.rungs[0].elements.filter((e) => e.isOutput);
  assert.equal(outputs.length, 4);
  for (let i = 1; i < outputs.length; i += 1) {
    assert.ok(outputs[i].cy > outputs[i - 1].cy, 'Multiple outputs must stack cleanly downward');
  }
  assert.ok(
    layout.rungs[0].wires.some((w) => w.wireKind === 'output-bus' && w.x1 === w.x2),
    'Multiple outputs must render a vertical output distribution bus'
  );

  assert.match(svg, /data-coil-type="NORMAL"/);
  assert.match(svg, /data-coil-type="SET"/);
  assert.match(svg, /data-symbol-marker="coil-mod-set"/);
  assert.match(svg, /data-coil-type="RESET"/);
  assert.match(svg, /data-symbol-marker="coil-mod-reset"/);
  assert.match(svg, /data-coil-type="NEGATED"/);
  assert.match(svg, /data-symbol-marker="coil-mod-negated"/);
});

test('Phase 3: Series layout orders elements left-to-right with zero horizontal overlap', () => {
  const mkContact = (id: string, addr: string) =>
    createContact({
      id,
      contactType: 'NO',
      device: createDeviceReference({
        manufacturer: 'universal',
        deviceFamily: 'INPUT',
        address: addr,
      }),
    });
  const rung = createRung({
    id: 'r_series',
    rungNumber: 1,
    label: 'Series Chain',
    mainElements: [mkContact('s1', 'A'), mkContact('s2', 'B'), mkContact('s3', 'C')],
    outputInstructions: [
      createCoil({
        id: 's_out',
        coilType: 'NORMAL',
        device: createDeviceReference({
          manufacturer: 'universal',
          deviceFamily: 'OUTPUT',
          address: 'Y_OUT',
        }),
      }),
    ],
  });

  const layout = computeNetworkLayout(createNetwork({ id: 'n_ser', name: 'Series', rungs: [rung] }));
  const els = layout.rungs[0].elements;
  const s1 = els.find((e) => e.element.id === 's1')!;
  const s2 = els.find((e) => e.element.id === 's2')!;
  const s3 = els.find((e) => e.element.id === 's3')!;
  const out = els.find((e) => e.element.id === 's_out')!;

  assert.equal(s1.row, 0);
  assert.equal(s2.row, 0);
  assert.equal(s3.row, 0);
  assert.ok(s1.x + s1.width <= s2.x);
  assert.ok(s2.x + s2.width <= s3.x);
  assert.ok(s3.x + s3.width < out.x);
  assert.equal(s1.cy, s2.cy);
  assert.equal(s2.cy, s3.cy);
});

test('Phase 3: Parallel branches & branch merging align accurately on Motor Control Demo', () => {
  const motorProj = createMotorControlRendererDemo();
  const net = motorProj.programs[0].networks[0];
  const layout = computeNetworkLayout(net);
  const svg = renderNetworkToSvg(net);

  assert.equal(layout.hasErrors, false);
  assert.equal(layout.rungs.length, 3);

  const rung1 = layout.rungs[0];
  const startPos = rung1.elements.find((e) => e.element.id === 'el_start_pb')!;
  const holdPos = rung1.elements.find((e) => e.element.id === 'el_motor_hold')!;
  const stopPos = rung1.elements.find((e) => e.element.id === 'el_stop_pb')!;

  assert.equal(startPos.row, 0);
  assert.equal(holdPos.row, 1, 'Holding branch must sit in row 1 beneath main path');
  assert.ok(holdPos.cy > startPos.cy);
  assert.ok(stopPos.x >= startPos.x + startPos.width);

  // Check vertical split & merge wires exist and connect to exact rows
  const vSplit = rung1.wires.find((w) => w.id.endsWith('_vsplit'))!;
  const vMerge = rung1.wires.find((w) => w.id.endsWith('_vmerge'))!;
  assert.ok(vSplit, 'Parallel branch must have vertical split wire');
  assert.ok(vMerge, 'Parallel branch must have vertical merge wire');
  assert.equal(vSplit.x1, vSplit.x2);
  assert.equal(vMerge.x1, vMerge.x2);
  assert.equal(vMerge.x1, stopPos.x, 'Holding branch must merge directly into upstream Stop PB node');
  assert.equal(vMerge.y1, holdPos.cy);
  assert.equal(vMerge.y2, stopPos.cy);

  assert.match(svg, /R1/);
  assert.match(svg, /R2/);
  assert.match(svg, /R3/);
  assert.match(svg, /SYM_START_PB/);
  assert.match(svg, /SYM_MOTOR_CMD/);
});

test('Phase 3: Nested parallel branches, Timer (TON), Counter (CTU), and Set/Reset render cleanly', () => {
  const advProj = createAdvancedElementsRendererDemo();
  const mainNet = advProj.programs[0].networks[0];
  const layout = computeNetworkLayout(mainNet);
  const svg = renderNetworkToSvg(mainNet);

  assert.equal(layout.hasErrors, false);
  const rung1 = layout.rungs[0];
  const autoPos = rung1.elements.find((e) => e.element.id === 'adv_c_auto')!;
  const manualPos = rung1.elements.find((e) => e.element.id === 'adv_c_manual')!;
  const remotePos = rung1.elements.find((e) => e.element.id === 'adv_c_remote')!;

  assert.equal(autoPos.row, 0);
  assert.equal(manualPos.row, 1);
  assert.equal(remotePos.row, 2, 'Nested branch must occupy non-overlapping row 2 below parent branch');
  assert.ok(remotePos.cy > manualPos.cy && manualPos.cy > autoPos.cy);

  // Verify Timer & Counter instruction blocks and Set/Reset coils appear in SVG
  assert.match(svg, /data-instruction-category="TIMER"/);
  assert.match(svg, /data-opcode="TON"/);
  assert.match(svg, /data-instruction-category="COUNTER"/);
  assert.match(svg, /data-opcode="CTU"/);
  assert.match(svg, /data-coil-type="SET"/);
  assert.match(svg, /data-coil-type="RESET"/);
});

test('Phase 3: Long rungs expand canvas width dynamically with zero symbol overlap', () => {
  const contacts = Array.from({ length: 10 }, (_, idx) =>
    createContact({
      id: `long_c_${idx}`,
      contactType: idx % 2 === 0 ? 'NO' : 'NC',
      device: createDeviceReference({
        manufacturer: 'universal',
        deviceFamily: 'INPUT',
        address: `IN_SER_${idx}`,
      }),
    })
  );
  const rung = createRung({
    id: 'r_long',
    rungNumber: 1,
    label: 'Long 10-Contact Series Rung',
    mainElements: contacts,
    outputInstructions: [
      createCoil({
        id: 'long_out',
        coilType: 'NORMAL',
        device: createDeviceReference({
          manufacturer: 'universal',
          deviceFamily: 'OUTPUT',
          address: 'OUT_LONG',
        }),
      }),
    ],
  });

  const layout = computeNetworkLayout(createNetwork({ id: 'n_long', name: 'Long', rungs: [rung] }), {
    minCanvasWidth: 960,
  });

  assert.ok(layout.totalWidth > 1400, 'Long rung must dynamically expand totalWidth beyond 960px');
  const sorted = [...layout.rungs[0].elements].sort((a, b) => a.x - b.x);
  for (let i = 1; i < sorted.length; i += 1) {
    assert.ok(
      sorted[i - 1].x + sorted[i - 1].width <= sorted[i].x,
      'No two elements on a long rung may overlap horizontally'
    );
  }
});

test('Phase 3: Missing device addresses render clear warning marker without crashing', () => {
  const rung = createRung({
    id: 'r_missing_dev',
    rungNumber: 1,
    label: 'Missing Device Rung',
    mainElements: [
      createContact({
        id: 'c_blank',
        contactType: 'NO',
        device: createDeviceReference({
          manufacturer: 'universal',
          deviceFamily: 'INPUT',
          address: '   ',
        }),
      }),
    ],
    outputInstructions: [
      createCoil({
        id: 'q_ok',
        coilType: 'NORMAL',
        device: createDeviceReference({
          manufacturer: 'universal',
          deviceFamily: 'OUTPUT',
          address: 'OUT_OK',
        }),
      }),
    ],
  });

  const net = createNetwork({ id: 'n_missing', name: 'MissingDev', rungs: [rung] });
  const layout = computeNetworkLayout(net);
  const svg = renderNetworkToSvg(net);

  assert.equal(layout.rungs[0].missingDeviceCount, 1);
  assert.match(svg, /data-missing-device="true"/);
  assert.match(svg, /MISSING DEV/);
});

test('Phase 3: Invalid connectivity produces explicit rendering error banner and never silently alters logic', () => {
  const advProj = createAdvancedElementsRendererDemo();
  const diagNet = advProj.programs[0].networks[1]; // Contains intentional dangling orphan node
  const layout = computeNetworkLayout(diagNet);
  const svg = renderNetworkToSvg(diagNet);

  assert.equal(layout.hasErrors, true);
  assert.ok(layout.rungs[0].renderErrors.length > 0);
  assert.equal(
    layout.rungs[0].elements.length,
    0,
    'Unsafe rung must not silently render fabricated geometry'
  );
  assert.match(svg, /data-rung-has-error="true"/);
  assert.match(svg, /RENDER ERROR — UNSAFE LADDER CONNECTIVITY/);
  assert.match(svg, /CONN_DANGLING_SOURCE/);
});

test('Phase 3: Engineering vs Modern themes and selection states render accurately in SVG', () => {
  const motorProj = createMotorControlRendererDemo();
  const net = motorProj.programs[0].networks[0];

  const engSvg = renderNetworkToSvg(
    net,
    { theme: 'engineering', showGrid: true },
    { selection: { selectedRungId: 'rung_motor_latch', selectedElementId: 'el_start_pb' } }
  );
  const modSvg = renderNetworkToSvg(
    net,
    { theme: 'modern', showGrid: false },
    { selection: { selectedRungId: 'rung_motor_latch', selectedElementId: 'el_motor_coil' } }
  );

  assert.match(engSvg, /data-theme="engineering"/);
  assert.ok(engSvg.includes(ENGINEERING_THEME.canvasBg));
  assert.match(engSvg, /data-testid="ladder-grid-layer"/);
  assert.match(engSvg, /data-testid="renderer-el-el_start_pb"[^>]*data-selected="true"/);
  assert.match(engSvg, /data-testid="renderer-rung-rung_motor_latch"[^>]*data-rung-selected="true"/);

  assert.match(modSvg, /data-theme="modern"/);
  assert.ok(modSvg.includes(MODERN_THEME.canvasBg));
  assert.ok(!modSvg.includes('data-testid="ladder-grid-layer"'), 'Grid must hide when showGrid=false');
  assert.match(modSvg, /data-testid="renderer-el-el_motor_coil"[^>]*data-selected="true"/);
});

test('Phase 3: Zoom and fit-to-content calculation is deterministic and clamps cleanly', () => {
  const motorProj = createMotorControlRendererDemo();
  const layout = computeNetworkLayout(motorProj.programs[0].networks[0]);

  const fitDesktop = computeFitToContentTransform(layout, 1200, 760, 24);
  const fitSmall = computeFitToContentTransform(layout, 500, 320, 24);

  assert.ok(fitDesktop.zoom > fitSmall.zoom, 'Smaller viewport must produce smaller fit zoom');
  assert.ok(fitSmall.zoom >= 0.35 && fitDesktop.zoom <= 1.6);
  assert.ok(fitDesktop.panX >= 24 && fitDesktop.panY === 24);
});

test('Phase 3: Identical structured ladder documents produce byte-identical layout & SVG output', () => {
  const motorA = createMotorControlRendererDemo();
  const motorB = JSON.parse(JSON.stringify(motorA)) as typeof motorA;

  const layoutA = computeNetworkLayout(motorA.programs[0].networks[0]);
  const layoutB = computeNetworkLayout(motorB.programs[0].networks[0]);
  assert.deepEqual(
    {
      totalWidth: layoutA.totalWidth,
      totalHeight: layoutA.totalHeight,
      rightRailX: layoutA.rightRailX,
      wires: layoutA.rungs.map((r) => r.wires),
      coords: layoutA.rungs.map((r) =>
        r.elements.map((e) => ({ id: e.element.id, x: e.x, y: e.y, cx: e.cx, cy: e.cy, w: e.width }))
      ),
    },
    {
      totalWidth: layoutB.totalWidth,
      totalHeight: layoutB.totalHeight,
      rightRailX: layoutB.rightRailX,
      wires: layoutB.rungs.map((r) => r.wires),
      coords: layoutB.rungs.map((r) =>
        r.elements.map((e) => ({ id: e.element.id, x: e.x, y: e.y, cx: e.cx, cy: e.cy, w: e.width }))
      ),
    }
  );

  const svgA = renderNetworkToSvg(motorA.programs[0].networks[0]);
  const svgB = renderNetworkToSvg(motorB.programs[0].networks[0]);
  assert.equal(svgA, svgB, 'Identical documents must render byte-identical SVG output');
});

test('Phase 3: Supports instruction categories (Compare, Arithmetic, Move, Function Block)', () => {
  const d0 = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'DATA_REGISTER',
    address: 'REG_VAL',
    dataType: 'INT',
  });
  const k5 = createDeviceReference({
    manufacturer: 'universal',
    deviceFamily: 'CONSTANT',
    address: '5',
    dataType: 'INT',
  });
  const rung = createRung({
    id: 'r_insts',
    rungNumber: 1,
    label: 'Instruction Showcase',
    mainElements: [
      createInstruction({
        id: 'i_cmp',
        category: 'COMPARE',
        opcode: 'GT',
        device: d0,
        operands: [
          { name: 'IN1', direction: 'IN', reference: d0 },
          { name: 'IN2', direction: 'IN', reference: k5 },
        ],
      }),
    ],
    outputInstructions: [
      createInstruction({
        id: 'i_mov',
        category: 'MOVE',
        opcode: 'MOV',
        device: d0,
        operands: [
          { name: 'SRC', direction: 'IN', reference: k5 },
          { name: 'DST', direction: 'OUT', reference: d0 },
        ],
      }),
    ],
  });
  const rung2 = attachOutputPathToRung(
    rung,
    createInstruction({
      id: 'i_add',
      category: 'ARITHMETIC',
      opcode: 'ADD',
      device: d0,
      operands: [
        { name: 'A', direction: 'IN', reference: d0 },
        { name: 'B', direction: 'IN', reference: k5 },
      ],
    })
  );
  const rung3 = attachOutputPathToRung(
    rung2,
    createInstruction({
      id: 'i_fb',
      category: 'FUNCTION_BLOCK',
      opcode: 'PID_CTRL',
      device: d0,
      operands: [{ name: 'PV', direction: 'IN', reference: d0 }],
    })
  );

  const svg = renderNetworkToSvg(createNetwork({ id: 'n_insts', name: 'Insts', rungs: [rung3] }));
  assert.match(svg, /data-instruction-category="COMPARE"/);
  assert.match(svg, /data-instruction-category="MOVE"/);
  assert.match(svg, /data-instruction-category="ARITHMETIC"/);
  assert.match(svg, /data-instruction-category="FUNCTION_BLOCK"/);
});
