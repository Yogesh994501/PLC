import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  createCoil,
  createContact,
  createDeviceReference,
  createInstruction,
  createNetwork,
  createProgram,
  createProject,
  createRung,
  deserializeProject,
} from '../../../packages/ladder-core/src/index.ts';
import { LadderRenderer } from '../../../packages/ladder-renderer/src/index.ts';
import {
  FX5U_DEMO_PROJECTS,
  FX5U_DEVICE_CATALOGUE,
  FX5U_INSTRUCTION_CATALOGUE,
  FX5U_SPECIAL_RELAYS,
  buildGXWorks3CompatibilityReport,
  buildMitsubishiRendererDisplayOptions,
  compileProjectToMitsubishiIR,
  createFX5UArithmeticCalculatorDemo,
  createFX5UCounterDemo,
  createFX5UInitializationDemo,
  createFX5UMotorHoldingDemo,
  createFX5UParkingSystemDemo,
  createFX5UTimerDemo,
  createMitsubishiDisplayConventions,
  detectMitsubishiImportFormat,
  exportMitsubishiFX5UBundle,
  findFX5UInstruction,
  formatMitsubishiInstructionList,
  getSpecialRelayDefinition,
  inspectAndImportMitsubishiFile,
  isBitCompatibleFX5UDevice,
  isWritableFX5UDevice,
  listFX5UInstructions,
  mitsubishiFX5UAdapter,
  parseFX5UDeviceAddress,
  validateFX5UProject,
} from '../index.ts';

function mkDev(address: string, dataType: 'BOOL' | 'INT' = 'BOOL') {
  const parsed = parseFX5UDeviceAddress(address);
  return createDeviceReference({
    manufacturer: 'mitsubishi',
    deviceFamily: parsed.spec?.universalFamily ?? 'MEMORY_AREA',
    address,
    dataType: parsed.spec?.defaultDataType ?? dataType,
    symbol: `SYM_${address}`,
  });
}

function wrapSingleRungProject(rung: ReturnType<typeof createRung>) {
  return createProject({
    id: 'test_fx5u_proj',
    name: 'Test FX5U Project',
    description: 'Unit test fixture',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    programs: [
      createProgram({
        id: 'test_prog',
        name: 'MAIN',
        executionOrder: 1,
        networks: [
          createNetwork({
            id: 'test_net',
            name: 'NET_1',
            executionOrder: 1,
            rungs: [rung],
          }),
        ],
      }),
    ],
  });
}

// 1. Device Addressing: Octal X/Y
test('FX5U Device Addressing: parses octal X and Y inputs/outputs and rejects invalid octal digits 8/9', () => {
  const x0 = parseFX5UDeviceAddress('X0');
  assert.equal(x0.valid, true);
  assert.equal(x0.code, 'X');
  assert.equal(x0.radix, 'octal');
  assert.equal(x0.numericValue, 0);
  assert.equal(isWritableFX5UDevice(x0), false);
  assert.equal(isBitCompatibleFX5UDevice(x0), true);

  const x17 = parseFX5UDeviceAddress('X17');
  assert.equal(x17.valid, true);
  assert.equal(x17.numericValue, 0o17);

  const y1777 = parseFX5UDeviceAddress('Y1777');
  assert.equal(y1777.valid, true);
  assert.equal(y1777.numericValue, 0o1777);
  assert.equal(isWritableFX5UDevice(y1777), true);

  // Invalid octal digits
  const x8 = parseFX5UDeviceAddress('X8');
  assert.equal(x8.valid, false);
  assert.equal(x8.errorCode, 'FX5U-DEV-INVALID-OCTAL');

  const y9 = parseFX5UDeviceAddress('Y19');
  assert.equal(y9.valid, false);
  assert.equal(y9.errorCode, 'FX5U-DEV-INVALID-OCTAL');

  // Out of FX5U range (> 1777 octal)
  const x2000 = parseFX5UDeviceAddress('X2000');
  assert.equal(x2000.valid, false);
  assert.equal(x2000.errorCode, 'FX5U-DEV-OUT-OF-RANGE');
});

// 2. Device Addressing: All documented FX5U families (M, L, F, SM, T, C, D, Z, B, W, SB, SW, R, K, H)
test('FX5U Device Addressing: validates decimal, hexadecimal, index-modified, and constant families', () => {
  const expectedFamilies = ['X', 'Y', 'M', 'L', 'F', 'SM', 'T', 'C', 'D', 'Z', 'B', 'W', 'SB', 'SW', 'R', 'K', 'H'];
  for (const fam of expectedFamilies) {
    assert.ok(FX5U_DEVICE_CATALOGUE[fam as keyof typeof FX5U_DEVICE_CATALOGUE], `Missing device spec ${fam}`);
  }

  assert.equal(parseFX5UDeviceAddress('M0').valid, true);
  assert.equal(parseFX5UDeviceAddress('M7679').withinDefaultRange, true);
  assert.equal(parseFX5UDeviceAddress('M9000').withinDefaultRange, false);
  assert.equal(parseFX5UDeviceAddress('M9000').withinConfigurableRange, true);

  assert.equal(parseFX5UDeviceAddress('L100').valid, true);
  assert.equal(parseFX5UDeviceAddress('F127').valid, true);
  assert.equal(parseFX5UDeviceAddress('T511').valid, true);
  assert.equal(parseFX5UDeviceAddress('C255').valid, true);
  assert.equal(parseFX5UDeviceAddress('D7999').valid, true);
  assert.equal(parseFX5UDeviceAddress('D100Z0').valid, true);
  assert.equal(parseFX5UDeviceAddress('D100Z0').indexRegister, 'Z0');
  assert.equal(parseFX5UDeviceAddress('Z19').valid, true);
  assert.equal(parseFX5UDeviceAddress('R32767').valid, true);

  // Hexadecimal link devices
  const b1f = parseFX5UDeviceAddress('B1F');
  assert.equal(b1f.valid, true);
  assert.equal(b1f.radix, 'hexadecimal');
  assert.equal(b1f.numericValue, 0x1f);

  assert.equal(parseFX5UDeviceAddress('WFF').valid, true);
  assert.equal(parseFX5UDeviceAddress('SB1FF').valid, true);
  assert.equal(parseFX5UDeviceAddress('SW1FF').valid, true);

  // Constants K (signed decimal) & H (hex)
  const kNeg = parseFX5UDeviceAddress('K-125');
  assert.equal(kNeg.valid, true);
  assert.equal(kNeg.numericValue, -125);
  assert.equal(isWritableFX5UDevice(kNeg), false);

  const hFF = parseFX5UDeviceAddress('H00FF');
  assert.equal(hFF.valid, true);
  assert.equal(hFF.numericValue, 0xff);
});

// 3. SM402 Special Relay Recognition & Behavior Rules
test('FX5U SM402: recognized as 1-scan-only read-only initial pulse, write-protected, warns on non-latched OUT', () => {
  const sm402Def = getSpecialRelayDefinition('SM402');
  assert.ok(sm402Def);
  assert.equal(sm402Def.initialScanOnly, true);
  assert.equal(sm402Def.remainsContinuouslyOn, false);
  assert.equal(sm402Def.accessMode, 'READ_ONLY');
  assert.equal(sm402Def.fx3uLegacyEquivalent, 'M8002');
  assert.ok(FX5U_SPECIAL_RELAYS['SM402']);

  // Attempting to drive SM402 as an output coil MUST fail validation
  const badWriteProj = wrapSingleRungProject(
    createRung({
      id: 'r_bad_sm402',
      rungNumber: 1,
      mainElements: [createContact({ id: 'c_x0', contactType: 'NO', device: mkDev('X0') })],
      outputInstructions: [createCoil({ id: 'o_sm402', coilType: 'NORMAL', device: mkDev('SM402') })],
    })
  );
  const badRes = validateFX5UProject(badWriteProj);
  assert.equal(badRes.valid, false);
  assert.ok(badRes.diagnostics.some((d) => d.errorCode === 'FX5U-SM402-WRITE-PROHIBITED'));

  // Using SM402 to drive a non-latched OUT coil MUST emit an educational warning
  const nonLatchProj = wrapSingleRungProject(
    createRung({
      id: 'r_nonlatch_sm402',
      rungNumber: 1,
      mainElements: [createContact({ id: 'c_sm402', contactType: 'NO', device: mkDev('SM402') })],
      outputInstructions: [createCoil({ id: 'o_m0', coilType: 'NORMAL', device: mkDev('M0') })],
    })
  );
  const warnRes = validateFX5UProject(nonLatchProj);
  assert.equal(warnRes.valid, true);
  assert.ok(warnRes.diagnostics.some((d) => d.errorCode === 'FX5U-SM402-NONLATCH-COIL'));
});

// 4. Instruction Catalogue Completeness
test('FX5U Instruction Catalogue: includes verified basic logic, timers, counters, data ops, math, compare, and bit ops', () => {
  const requiredMnemonics = [
    'LD', 'LDI', 'AND', 'ANI', 'OR', 'ORI', 'OUT', 'SET', 'RST', 'INV',
    'LDP', 'LDF', 'ANDP', 'ANDF', 'ORP', 'ORF',
    'OUT T', 'OUT C',
    'MOV', 'DMOV', 'FMOV', 'BMOV', 'XCH',
    'ADD', 'SUB', 'MUL', 'DIV', 'INC', 'DEC',
    'LD=', 'LD>', 'LD<', 'AND=', 'AND>', 'AND<', 'OR=', 'OR>', 'OR<',
    'SFTL', 'SFTR',
  ];
  for (const m of requiredMnemonics) {
    assert.ok(findFX5UInstruction(m), `Missing FX5U instruction ${m}`);
  }
  assert.ok(listFX5UInstructions().length >= requiredMnemonics.length);
  assert.ok(Object.keys(FX5U_INSTRUCTION_CATALOGUE).length >= requiredMnemonics.length);
  // Universal aliases map cleanly
  assert.equal(findFX5UInstruction('TON')?.mnemonic, 'OUT T');
  assert.equal(findFX5UInstruction('CTU')?.mnemonic, 'OUT C');
  assert.equal(findFX5UInstruction('UNKNOWN_VENDOR_OP'), undefined);
});

// 5. Validation: Bit vs Word Mismatch & Read-Only Input Coil
test('FX5U Validation: rejects word device as bit contact, read-only X as coil, and wrong operand types', () => {
  const badProj = wrapSingleRungProject(
    createRung({
      id: 'r_bit_word',
      rungNumber: 1,
      mainElements: [
        createContact({ id: 'c_d0', contactType: 'NO', device: mkDev('D0', 'INT') }),
      ],
      outputInstructions: [
        createCoil({ id: 'o_x0', coilType: 'NORMAL', device: mkDev('X0') }),
      ],
    })
  );
  const res = validateFX5UProject(badProj);
  assert.equal(res.valid, false);
  assert.ok(res.diagnostics.some((d) => d.errorCode === 'FX5U-CONTACT-NOT-BIT'));
  assert.ok(res.diagnostics.some((d) => d.errorCode === 'FX5U-COIL-READ-ONLY'));
});

// 6. Validation: Timer & Counter Rules
test('FX5U Validation: validates timer presets (K >= 0) and counter presets (K >= 1) and rejects invalid device types', () => {
  const badTimerProj = wrapSingleRungProject(
    createRung({
      id: 'r_bad_tmr',
      rungNumber: 1,
      mainElements: [createContact({ id: 'c_x0', contactType: 'NO', device: mkDev('X0') })],
      outputInstructions: [
        createInstruction({
          id: 'i_bad_t',
          category: 'TIMER',
          opcode: 'TON',
          device: mkDev('T0'),
          operands: [{ name: 'PT', direction: 'IN', reference: mkDev('K-5', 'INT') }],
        }),
      ],
    })
  );
  const tmrRes = validateFX5UProject(badTimerProj);
  assert.equal(tmrRes.valid, false);
  assert.ok(tmrRes.diagnostics.some((d) => d.errorCode === 'FX5U-OP-CONST-MIN'));

  const badCounterProj = wrapSingleRungProject(
    createRung({
      id: 'r_bad_cnt',
      rungNumber: 1,
      mainElements: [createContact({ id: 'c_x0', contactType: 'NO', device: mkDev('X0') })],
      outputInstructions: [
        createInstruction({
          id: 'i_bad_c',
          category: 'COUNTER',
          opcode: 'CTU',
          device: mkDev('C0'),
          operands: [{ name: 'PV', direction: 'IN', reference: mkDev('K0', 'INT') }],
        }),
      ],
    })
  );
  const cntRes = validateFX5UProject(badCounterProj);
  assert.equal(cntRes.valid, false);
  assert.ok(cntRes.diagnostics.some((d) => d.errorCode === 'FX5U-OP-CONST-MIN'));
});

// 7. Validation: Division by Zero (Constant Error, Unguarded Warning, Guarded Clean)
test('FX5U Validation: flags DIV by constant K0 as error, unguarded register divisor as warning, and passes guarded DIV', () => {
  // Case A: Constant K0 divisor -> ERROR
  const constZeroProj = wrapSingleRungProject(
    createRung({
      id: 'r_div_k0',
      rungNumber: 1,
      mainElements: [createContact({ id: 'c_x0', contactType: 'NO', device: mkDev('X0') })],
      outputInstructions: [
        createInstruction({
          id: 'i_div_k0',
          category: 'ARITHMETIC',
          opcode: 'DIV',
          device: mkDev('D10', 'INT'),
          operands: [
            { name: 's1', direction: 'IN', reference: mkDev('D0', 'INT') },
            { name: 's2', direction: 'IN', reference: mkDev('K0', 'INT') },
            { name: 'd', direction: 'OUT', reference: mkDev('D10', 'INT') },
          ],
        }),
      ],
    })
  );
  const resConst = validateFX5UProject(constZeroProj);
  assert.equal(resConst.valid, false);
  assert.ok(resConst.diagnostics.some((d) => d.errorCode === 'FX5U-DIV-BY-ZERO-CONST'));

  // Case B: Unguarded register divisor D1 -> WARNING
  const unguardedProj = wrapSingleRungProject(
    createRung({
      id: 'r_div_ung',
      rungNumber: 1,
      mainElements: [createContact({ id: 'c_x0', contactType: 'NO', device: mkDev('X0') })],
      outputInstructions: [
        createInstruction({
          id: 'i_div_ung',
          category: 'ARITHMETIC',
          opcode: 'DIV',
          device: mkDev('D10', 'INT'),
          operands: [
            { name: 's1', direction: 'IN', reference: mkDev('D0', 'INT') },
            { name: 's2', direction: 'IN', reference: mkDev('D1', 'INT') },
            { name: 'd', direction: 'OUT', reference: mkDev('D10', 'INT') },
          ],
        }),
      ],
    })
  );
  const resUnguarded = validateFX5UProject(unguardedProj);
  assert.equal(resUnguarded.valid, true);
  assert.ok(resUnguarded.diagnostics.some((d) => d.errorCode === 'FX5U-DIV-BY-ZERO-UNGUARDED'));

  // Case C: Guarded with AND<> D1 K0 -> Clean (0 errors, 0 div warnings)
  const calcDemo = createFX5UArithmeticCalculatorDemo();
  const resGuarded = validateFX5UProject(calcDemo);
  assert.equal(resGuarded.valid, true);
  assert.equal(resGuarded.errorCount, 0);
  assert.equal(
    resGuarded.diagnostics.some((d) => d.errorCode.startsWith('FX5U-DIV-BY-ZERO')),
    false
  );
});

// 8. Validation: SFTL/SFTR shift count rule & Unsupported universal instruction reporting
test('FX5U Validation: enforces SFTL n2 <= n1 and reports unsupported universal instructions explicitly', () => {
  const badShiftAndUnsupported = wrapSingleRungProject(
    createRung({
      id: 'r_shift_unsup',
      rungNumber: 1,
      mainElements: [createContact({ id: 'c_x0', contactType: 'NO', device: mkDev('X0') })],
      outputInstructions: [
        createInstruction({
          id: 'i_sftl',
          category: 'SHIFT',
          opcode: 'SFTL',
          device: mkDev('M0'),
          operands: [
            { name: 's', direction: 'IN', reference: mkDev('X1') },
            { name: 'd', direction: 'OUT', reference: mkDev('M0') },
            { name: 'n1', direction: 'IN', reference: mkDev('K4', 'INT') },
            { name: 'n2', direction: 'IN', reference: mkDev('K8', 'INT') },
          ],
        }),
        createInstruction({
          id: 'i_unsup',
          category: 'FUNCTION_BLOCK',
          opcode: 'PID_CUSTOM_FB',
          device: mkDev('D100', 'INT'),
          operands: [],
        }),
      ],
    })
  );

  const res = validateFX5UProject(badShiftAndUnsupported);
  assert.equal(res.valid, false);
  assert.ok(res.diagnostics.some((d) => d.errorCode === 'FX5U-SHIFT-COUNT-EXCEEDS-LEN'));
  assert.ok(res.diagnostics.some((d) => d.errorCode === 'FX5U-INST-UNSUPPORTED'));
  assert.equal(res.unsupportedInstructions.length, 1);
  assert.equal(res.unsupportedInstructions[0].opcode, 'PID_CUSTOM_FB');
});

// 9. Mitsubishi IL Compiler & Synchronized IR
test('FX5U IL Compiler: compiles Motor Holding parallel branch, SM402, Timer, Counter, and Parking System deterministically', () => {
  const motor = createFX5UMotorHoldingDemo();
  const motorIR = compileProjectToMitsubishiIR(motor);
  assert.ok(motorIR.steps.some((s) => s.instruction === 'LD' && s.operandText === 'X0'));
  assert.ok(motorIR.steps.some((s) => s.instruction === 'OR' && s.operandText === 'Y0'));
  assert.ok(motorIR.steps.some((s) => s.instruction === 'ANI' && s.operandText === 'X1'));
  assert.ok(motorIR.steps.some((s) => s.instruction === 'OUT' && s.operandText === 'Y0'));
  assert.equal(motorIR.steps[motorIR.steps.length - 1].instruction, 'END');

  const formatted = formatMitsubishiInstructionList(motorIR);
  assert.ok(formatted.includes('Mitsubishi MELSEC iQ-F FX5U Instruction List'));
  assert.ok(formatted.includes('END'));

  const parking = createFX5UParkingSystemDemo();
  const parkingIR = compileProjectToMitsubishiIR(parking);
  assert.ok(parkingIR.steps.some((s) => s.instruction === 'LDP' && s.operandText === 'X0'));
  assert.ok(parkingIR.steps.some((s) => s.instruction === 'INC' && s.operandText === 'D1'));
  assert.ok(parkingIR.steps.some((s) => s.instruction === 'DEC' && s.operandText === 'D1'));
  assert.ok(parkingIR.steps.some((s) => s.instruction === 'LD>=' && s.operandText === 'D1 D0'));
  assert.ok(parkingIR.steps.some((s) => s.instruction === 'SUB' && s.operandText === 'D0 D1 D2'));
});

// 10. Mitsubishi Diagram Rendering (Engineering vs Modern Mode)
test('FX5U Renderer Adapter: renders identical structured FX5U network in Mitsubishi Engineering Mode and Universal Modern Mode', () => {
  const initProj = createFX5UInitializationDemo();
  const network = initProj.programs[0].networks[0];

  const engConv = createMitsubishiDisplayConventions('mitsubishi-engineering');
  const modConv = createMitsubishiDisplayConventions('universal-modern');
  assert.equal(engConv.showStepNumbers, true);
  assert.equal(modConv.showStepNumbers, false);
  assert.ok(engConv.getSpecialRelayTooltip('SM402')?.toLowerCase().includes('1 scan'));

  const noop = () => undefined;
  const engDisplay = {
    theme: 'engineering' as const,
    showGrid: true,
    showDeviceLabels: true,
    showComments: true,
    showRightRail: true,
    showEnergizedPaths: false,
    ...buildMitsubishiRendererDisplayOptions('mitsubishi-engineering'),
  };
  const modDisplay = {
    theme: 'modern' as const,
    showGrid: true,
    showDeviceLabels: true,
    showComments: true,
    showRightRail: true,
    showEnergizedPaths: false,
    ...buildMitsubishiRendererDisplayOptions('universal-modern'),
  };
  const emptySel = { selectedRungId: null, selectedElementId: null };

  const engHtml = renderToStaticMarkup(
    React.createElement(LadderRenderer, {
      network,
      display: engDisplay,
      selection: emptySel,
      zoom: 1,
      panX: 0,
      panY: 0,
      onZoomChange: noop,
      onPanChange: noop,
      onSelectRung: noop,
      onSelectElement: noop,
    })
  );
  const modHtml = renderToStaticMarkup(
    React.createElement(LadderRenderer, {
      network,
      display: modDisplay,
      selection: emptySel,
      zoom: 1,
      panX: 0,
      panY: 0,
      onZoomChange: noop,
      onPanChange: noop,
      onSelectRung: noop,
      onSelectElement: noop,
    })
  );

  assert.ok(engHtml.includes('<svg'));
  assert.ok(modHtml.includes('<svg'));
  assert.ok(engHtml.includes('SM402'));
  assert.ok(modHtml.includes('SM402'));
  assert.ok(engHtml.includes('MOV'));
  assert.ok(modHtml.includes('MOV'));
});

// 11. Export Bundle, JSON Round-Trip & Honest GX Works3 Compatibility Report
test('FX5U Exporter & Compatibility Report: exports IL, report, JSON round-trip, and never claims native .gx3 verification', () => {
  const timerProj = createFX5UTimerDemo();
  const bundle = exportMitsubishiFX5UBundle(timerProj);

  assert.ok(bundle.instructionListText.includes('OUT T0 K50') || bundle.instructionListText.includes('OUT'));
  assert.ok(bundle.humanReadableReport.includes('MITSUBISHI FX5U HUMAN-READABLE LADDER ENGINEERING REPORT'));
  assert.ok(bundle.humanReadableReport.includes('Native GX Works3 (.gx3) Export: UNSUPPORTED') || bundle.humanReadableReport.includes('.gx3'));

  // JSON round-trip preserves exact project structure
  const parsed = deserializeProject(bundle.jsonExport);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.project?.name, timerProj.name);
  assert.equal(parsed.project?.manufacturer, 'mitsubishi');

  // Compatibility report honesty invariants
  const compat = buildGXWorks3CompatibilityReport(timerProj);
  assert.equal(compat.nativeGx3ExportSupported, false);
  assert.equal(compat.verifiedInOfficialSoftware, false);
  const gx3Cap = compat.formatCapabilities.find((c) => c.fileExtension === '.gx3');
  assert.ok(gx3Cap);
  assert.equal(gx3Cap.supportLevel, 'UNSUPPORTED_PROPRIETARY');
  assert.equal(gx3Cap.canExportHere, false);
  assert.equal(gx3Cap.verifiedInOfficialGXWorks3, false);
});

// 12. Importer Format Detection, .gx3 Rejection & Unknown Instruction Preservation
test('FX5U Importer: detects formats, rejects proprietary .gx3 honestly, imports IL, and preserves unknown instructions', () => {
  assert.equal(detectMitsubishiImportFormat('line1.gx3', 'PK\x03\x04').format, 'GX_WORKS3_NATIVE_BINARY');
  assert.equal(detectMitsubishiImportFormat('prog.il.txt', 'LD X0\nOUT Y0\nEND').format, 'MITSUBISHI_IL_TEXT');
  assert.equal(detectMitsubishiImportFormat('plcopen.xml', '<?xml version="1.0"?><project></project>').format, 'PLCOPEN_XML');

  // Proprietary .gx3 rejected explicitly without crashing
  const gx3Res = inspectAndImportMitsubishiFile('factory.gx3', 'BINARY_DATA');
  assert.equal(gx3Res.ok, false);
  assert.equal(gx3Res.detectedFormat, 'GX_WORKS3_NATIVE_BINARY');
  assert.ok(gx3Res.diagnostics.some((d) => d.code === 'FX5U-IMP-GX3-UNSUPPORTED'));

  // IL import preserves unknown instructions as metadata instead of silently dropping them
  const ilSource = [
    'LD SM402',
    'MOV K100 D0',
    'LD X0',
    'CUSTOM_EXOTIC D10 D20',
    'OUT Y0',
    'END',
  ].join('\n');
  const ilRes = inspectAndImportMitsubishiFile('sample.il.txt', ilSource);
  assert.equal(ilRes.ok, true);
  assert.ok(ilRes.project);
  assert.equal(ilRes.preservedUnknownElements.length, 1);
  assert.equal(ilRes.preservedUnknownElements[0].rawInstruction, 'CUSTOM_EXOTIC');
  assert.equal(ilRes.project.programs[0].networks[0].rungs.length, 2);
});

// 13. All 6 FX5U Educational Demo Projects (A–F) Pass FX5U Validation with 0 Errors
test('FX5U Demo Projects (A–F): all 6 educational projects build cleanly and pass FX5U validation with 0 errors', () => {
  assert.equal(FX5U_DEMO_PROJECTS.length, 6);
  const factories = [
    createFX5UMotorHoldingDemo,
    createFX5UInitializationDemo,
    createFX5UTimerDemo,
    createFX5UCounterDemo,
    createFX5UArithmeticCalculatorDemo,
    createFX5UParkingSystemDemo,
  ];

  for (const build of factories) {
    const project = build();
    assert.equal(project.manufacturer, 'mitsubishi');
    assert.ok(project.projectSettings.educationalSafetyBanner?.includes('EDUCATIONAL'));
    const val = mitsubishiFX5UAdapter.validateProject(project);
    assert.equal(
      val.errorCount,
      0,
      `Expected 0 FX5U validation errors in "${project.name}", got: ${JSON.stringify(val.diagnostics.filter((d) => d.severity === 'error'))}`
    );
    const ir = mitsubishiFX5UAdapter.compileNetworkToIR(project);
    assert.ok(ir.steps.length >= 3, `Expected compiled IL steps for ${project.name}`);
  }
});
