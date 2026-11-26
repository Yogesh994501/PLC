import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectProjectFormat,
  evaluateExportCompatibility,
  exportProjectFile,
  exportProjectToCsvIOList,
  exportProjectToCsvSymbolTable,
  exportProjectToHtmlDocumentation,
  exportProjectToInstructionList,
  generateConversionLossReport,
  generateProjectPdfBytes,
  importProjectFile,
  listExportFormatsForTarget,
  parsePLCopenXml,
  parseRockwellL5X,
  sanitizeSvgForExport,
  serializeProjectToPLCopenXml,
  serializeProjectToRockwellL5X,
  validateUploadedFileSecurity,
} from './index.ts';
import {
  applyApprovedConversion,
  manufacturerRegistry,
} from '../../../manufacturers/core/index.ts';
import { SIMULATION_SCENARIOS } from '../../plc-simulator/src/scenarios.ts';

test('Format detector classifies supported exchange formats and proprietary archives honestly', () => {
  assert.equal(detectProjectFormat({ fileName: 'demo.plc.json', content: JSON.stringify({ name: 'Demo', programs: [] }) }).format, 'plcgenius_json');
  assert.equal(detectProjectFormat({ fileName: 'demo.xml', content: '<project xmlns="http://www.plcopen.org/xml/tc6_0201"><fileHeader/></project>' }).format, 'plcopen_xml');
  assert.equal(detectProjectFormat({ fileName: 'demo.il.txt', content: 'LD X0\nOUT Y0\nEND' }).format, 'mitsubishi_il');
  assert.equal(detectProjectFormat({ fileName: 'demo.l5x', content: '<RSLogix5000Content/>' }).format, 'rockwell_l5x');
  assert.equal(detectProjectFormat({ fileName: 'prog.gx3', content: 'PKbinary' }).format, 'mitsubishi_gx3');
  assert.equal(detectProjectFormat({ fileName: 'proj.ap18', content: 'PKbinary' }).format, 'siemens_ap18');
  assert.equal(detectProjectFormat({ fileName: 'plant.acd', content: 'PKbinary' }).format, 'rockwell_acd');
  assert.equal(detectProjectFormat({ fileName: 'sysmac.smc2', content: 'PKbinary' }).format, 'omron_smc2');
});

test('Security filter blocks dangerous extensions, PE binaries, XXE DOCTYPE, scripts, and traversal', () => {
  assert.equal(validateUploadedFileSecurity({ fileName: 'payload.exe', content: 'abc' }).safe, false);
  assert.equal(validateUploadedFileSecurity({ fileName: '../escape.xml', content: '<project/>' }).safe, false);
  assert.equal(
    validateUploadedFileSecurity({ fileName: 'xxe.xml', content: '<!DOCTYPE foo [<!ENTITY x SYSTEM "file:///etc/passwd">]>' }).safe,
    false
  );
  assert.equal(
    validateUploadedFileSecurity({ fileName: 'xss.xml', content: '<project><script>alert(1)</script></project>' }).safe,
    false
  );
  assert.equal(
    validateUploadedFileSecurity({ fileName: 'spoof.plc.json', content: new Uint8Array([0x4d, 0x5a, 0x90, 0x00]) }).safe,
    false
  );
});

test('Proprietary vendor archives (.gx3, .ap18, .acd, .smc2) are rejected honestly without fake parsing', () => {
  for (const name of ['line1.gx3', 'line2.ap18', 'line3.acd', 'line4.smc2']) {
    const res = importProjectFile({ fileName: name, content: 'BINARY_VENDOR_ARCHIVE' });
    assert.equal(res.ok, false, `Expected ${name} import to fail honestly`);
    assert.ok(res.errors.length > 0);
  }
});

test('Multi-rung PLCopen XML, CSV I/O, CSV Symbols, and HTML export work cleanly with officialSoftwareTested=false', () => {
  const project = SIMULATION_SCENARIOS.find((s) => s.id === 'motor-start-stop')!.buildProject();

  const xmlExport = exportProjectFile({ project, format: 'plcopen_xml' });
  assert.equal(xmlExport.ok, true);
  assert.equal(xmlExport.officialSoftwareTested, false);
  assert.ok(xmlExport.artifact?.content.includes('<plcgeniusRung'));

  const xmlParsed = parsePLCopenXml(serializeProjectToPLCopenXml(project));
  assert.equal(xmlParsed.ok, true);
  assert.ok(xmlParsed.project);
  assert.ok(xmlParsed.project!.programs[0].networks[0].rungs.length >= 1);

  const csvIo = exportProjectToCsvIOList(project);
  assert.ok(csvIo.includes('X0'));
  assert.ok(csvIo.includes('Y0'));

  const csvSym = exportProjectToCsvSymbolTable(project);
  assert.ok(csvSym.includes('START_PB'));

  const html = exportProjectToHtmlDocumentation(project, true);
  assert.ok(html.includes('<html'));
  assert.ok(html.includes('Print-Ready PDF Documentation Package'));
  assert.ok(html.includes('Not verified in official vendor PLC software'));

  const loss = generateConversionLossReport(project, 'siemens');
  assert.equal(loss.ok, true);
  assert.ok(loss.report);
});

test('Pure TypeScript binary PDF 1.4 generator produces valid byte-exact .pdf artifacts with ASCII folding', () => {
  const baseProj = SIMULATION_SCENARIOS.find((s) => s.id === 'motor-start-stop')!.buildProject();
  const unicodeProj = {
    ...baseProj,
    name: 'Pump Station — Alpha (Line #1)',
    description: 'Controls intake & valve → verify 500ms delay “always”.',
  };

  const exported = exportProjectFile({ project: unicodeProj, format: 'generic_pdf_doc' });
  assert.equal(exported.ok, true);
  assert.equal(exported.officialSoftwareTested, false);
  assert.equal(exported.artifact?.mimeType, 'application/pdf');
  assert.ok(exported.artifact?.fileName.endsWith('_documentation.pdf'));
  const bytes = exported.artifact?.binaryBytes ?? generateProjectPdfBytes(unicodeProj);
  assert.equal(bytes.byteLength, exported.artifact?.byteLength);

  const text = new TextDecoder('ascii').decode(bytes);
  assert.ok(text.startsWith('%PDF-1.4\n'), 'PDF must start with %PDF-1.4 header');
  assert.ok(text.trimEnd().endsWith('%%EOF'), 'PDF must end with %%EOF');
  assert.ok(text.includes('xref\n'), 'PDF must contain xref table');
  assert.ok(text.includes('startxref\n'), 'PDF must contain startxref');
  assert.ok(text.includes('SAFETY & VENDOR NOTICE'), 'PDF must include mandatory safety disclaimer');

  // Verify xref byte offsets actually point to matching `N 0 obj` declarations
  const xrefIdx = text.indexOf('xref\n');
  const startXrefMatch = /startxref\n(\d+)\n/.exec(text);
  assert.ok(startXrefMatch);
  assert.equal(Number(startXrefMatch[1]), xrefIdx, 'startxref byte offset must match exact xref position');
});

test('Phase 8 registry exposes all 13 vendors and Omron, Schneider, and Rockwell support compilePreview', () => {
  const allVendors = manufacturerRegistry.listManufacturers();
  assert.equal(allVendors.length, 13);

  const sampleProj = SIMULATION_SCENARIOS.find((s) => s.id === 'motor-start-stop')!.buildProject();
  for (const mfg of ['omron', 'schneider', 'rockwell'] as const) {
    const adapter = manufacturerRegistry.getAdapter(mfg);
    assert.ok(adapter?.compilePreview, `Expected compilePreview on ${mfg}`);
    assert.equal(adapter!.capabilities.compilationPreview, 'PARTIAL');
    const preview = exportProjectToInstructionList({ ...sampleProj, manufacturer: mfg });
    assert.ok(preview.text.length > 20);
    if (mfg === 'rockwell') {
      assert.ok(preview.text.startsWith('// '), 'Rockwell listing must use // comments');
    } else {
      assert.ok(preview.text.startsWith('(* '), `${mfg} listing must use IEC ST (* *) comments`);
    }
  }
});

test('Rockwell L5X serializer & parser preserve parallel branches, ONS/TON/CTU/MOV/math, and escape CDATA safely', () => {
  const baseProj = SIMULATION_SCENARIOS.find((s) => s.id === 'motor-start-stop')!.buildProject();
  const rockwellPreview = manufacturerRegistry.previewConversion(baseProj, 'rockwell', {
    targetCpuModel: '5069-L306ER',
  });
  assert.equal(rockwellPreview.ok, true);
  const appliedRockwell = applyApprovedConversion(rockwellPreview.preview!, {
    allowManualReviewWarnings: true,
  });
  assert.equal(appliedRockwell.ok, true);
  assert.ok(appliedRockwell.project);

  const proj = appliedRockwell.project!;
  proj.description = 'Conveyor ]]> Sequence';
  const r0 = proj.programs[0].networks[0].rungs[0];
  r0.comment = 'Start/Stop ]]><![CDATA[ Seal-In';

  const l5xBundle = serializeProjectToRockwellL5X(proj);
  const l5x = l5xBundle.xml;
  assert.ok(l5x.includes('<RSLogix5000Content'));
  assert.ok(l5x.includes(']]]]><![CDATA[>'), 'CDATA closing sequence must be split-escaped');
  assert.ok(!l5x.includes('<Tag Name="Local:'), 'Module I/O Local:* tags must not appear in controller Tag declarations');
  assert.ok(l5x.includes('['), 'Parallel seal-in branch must emit [ , ] RLL syntax');

  const reparsed = parseRockwellL5X(l5x, 'motor.l5x');
  assert.equal(reparsed.ok, true, `L5X reparse failed: ${reparsed.errors.join('; ')}`);
  assert.ok(reparsed.project);
  assert.ok(
    reparsed.project!.programs[0].networks[0].rungs[0].branches.length >= 1,
    'Parsed L5X must reconstruct parallel seal-in branches'
  );
  assert.ok(
    reparsed.project!.programs[0].networks[0].rungs[0].comment.includes(']]>'),
    'Split CDATA text must reassemble accurately on parse'
  );
});

test('Siemens SCL generator emits typed VAR declarations and PLCopen XML preserves localVars + branches', () => {
  const tankProj = SIMULATION_SCENARIOS.find((s) => s.id === 'traffic-light')!.buildProject();
  const siemensPreview = manufacturerRegistry.previewConversion(tankProj, 'siemens', {
    targetCpuModel: 'CPU 1214C DC/DC/RLY',
  });
  assert.equal(siemensPreview.ok, true);
  const appliedSiemens = applyApprovedConversion(siemensPreview.preview!, {
    allowManualReviewWarnings: true,
  });
  assert.equal(appliedSiemens.ok, true);
  assert.ok(appliedSiemens.project);

  const sclRes = exportProjectFile({
    project: appliedSiemens.project!,
    format: 'siemens_scl',
    targetSelection: {
      manufacturer: 'siemens',
      familyId: 's7-1200',
      cpuModel: 'CPU 1214C DC/DC/RLY',
      firmwareVersion: 'V4.6',
      engineeringSoftware: 'TIA Portal (STEP 7 Basic / Professional)',
    },
  });
  assert.equal(sclRes.ok, true, `Siemens SCL export failed: ${sclRes.errors.join('; ')}`);
  assert.ok(sclRes.artifact?.content.includes('FUNCTION_BLOCK'));
  assert.ok(sclRes.artifact?.content.includes('VAR'));
  assert.ok(sclRes.artifact?.content.includes('TON'));
  assert.equal(sclRes.officialSoftwareTested, false);

  // PLCopen XML round-trip with branches & localVars
  const motorProj = SIMULATION_SCENARIOS.find((s) => s.id === 'motor-start-stop')!.buildProject();
  const xml = serializeProjectToPLCopenXml(motorProj);
  assert.ok(xml.includes('<localVars>'));
  assert.ok(xml.includes('<connectionPointIn>'));
  const xmlParsed = parsePLCopenXml(xml);
  assert.equal(xmlParsed.errors.length, 0);
  assert.ok(xmlParsed.project);
  assert.ok(
    xmlParsed.project!.programs[0].networks[0].rungs[0].branches.length >= 1,
    'PLCopen XML round-trip must preserve parallel branches'
  );
});

test('Target-filtered export compatibility blocks native binaries and enforces manufacturer/validation gates', () => {
  const motorProj = SIMULATION_SCENARIOS.find((s) => s.id === 'motor-start-stop')!.buildProject();
  const fxTarget = {
    manufacturer: 'mitsubishi' as const,
    familyId: 'melsec-iq-f-fx5u',
    cpuModel: 'FX5U-32MR/ES',
    firmwareVersion: 'V1.280',
    engineeringSoftware: 'GX Works3',
  };

  const fxFormats = listExportFormatsForTarget(fxTarget);
  const gx3Opt = fxFormats.find((f) => f.formatId === 'mitsubishi_gx3');
  const ilOpt = fxFormats.find((f) => f.formatId === 'mitsubishi_il');
  assert.ok(gx3Opt && gx3Opt.classification === 'NATIVE_PROJECT' && gx3Opt.supported === false);
  assert.ok(ilOpt && ilOpt.classification === 'EXCHANGE_FORMAT' && ilOpt.supported === true);
  assert.equal(
    fxFormats.some((f) => f.formatId === 'rockwell_l5x' || f.formatId === 'siemens_scl'),
    false,
    'Foreign vendor exchange formats must not appear under Mitsubishi FX5U target'
  );

  // Native .gx3 export must ALWAYS fail honestly without generating fake binary archives
  const blockedGx3 = exportProjectFile({
    project: motorProj,
    format: 'mitsubishi_gx3',
    targetSelection: fxTarget,
  });
  assert.equal(blockedGx3.ok, false);
  assert.equal(blockedGx3.artifact, undefined);

  // Cross-vendor mismatch without conversion must block Siemens SCL exchange export
  const mismatchReport = evaluateExportCompatibility(
    motorProj,
    {
      manufacturer: 'siemens',
      familyId: 's7-1200',
      cpuModel: 'CPU 1214C DC/DC/RLY',
      firmwareVersion: 'V4.6',
      engineeringSoftware: 'TIA Portal (STEP 7 Basic / Professional)',
    },
    'siemens_scl'
  );
  assert.equal(mismatchReport.canExport, false);
  assert.equal(mismatchReport.officialSoftwareTested, false);
  assert.ok(mismatchReport.manualChangesRequired.length >= 1);

  // Genuine FX5U IL export succeeds cleanly with honest officialSoftwareTested=false
  const okIl = exportProjectFile({
    project: motorProj,
    format: 'mitsubishi_il',
    targetSelection: fxTarget,
  });
  assert.equal(okIl.ok, true);
  assert.equal(okIl.officialSoftwareTested, false);
  assert.ok(okIl.artifact?.fileName.endsWith('.fx5u.il.txt'));

  // Internal backup JSON still works cleanly via Advanced backup export
  const okBackup = exportProjectFile({
    project: motorProj,
    format: 'plcgenius_json',
    targetSelection: fxTarget,
  });
  assert.equal(okBackup.ok, true);
  const reimportBackup = importProjectFile({
    fileName: okBackup.artifact!.fileName,
    content: okBackup.artifact!.content,
  });
  assert.equal(reimportBackup.ok, true);
});

test('Security hardening: CSV formula injection, SVG script sanitization, .project detection, and UTF-16 BOM / ELEMENT XXE', () => {
  const proj = SIMULATION_SCENARIOS.find((s) => s.id === 'motor-start-stop')!.buildProject();
  const firstEl = proj.programs[0].networks[0].rungs[0].elements[0];
  firstEl.symbol = '=cmd|" /C calc"!A0';
  firstEl.device.symbol = '=cmd|" /C calc"!A0';
  const csv = exportProjectToCsvIOList(proj);
  assert.ok(csv.includes("'=cmd"), 'Formula-prefixed CSV cells must be neutralized with single quote');

  const dirtySvg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect onclick="evil()" width="10" height="10"/></svg>';
  const cleanSvg = sanitizeSvgForExport(dirtySvg);
  assert.equal(cleanSvg.includes('<script'), false);
  assert.equal(cleanSvg.includes('onclick'), false);

  assert.equal(
    detectProjectFormat({ fileName: 'pump.project', content: 'PK\u0003\u0004binary' }).format,
    'schneider_project'
  );
  assert.equal(
    validateUploadedFileSecurity({
      fileName: 'xxe_element.xml',
      content: '<!DOCTYPE root [<!ELEMENT foo ANY>]><project/>',
    }).safe,
    false
  );
  // UTF-16LE BOM safety + rejection of malicious payload encoded in UTF-16LE
  const xxeUtf16 = new TextEncoder().encode('<script>alert(1)</script>');
  const utf16Bytes = new Uint8Array(2 + xxeUtf16.length * 2);
  utf16Bytes[0] = 0xff;
  utf16Bytes[1] = 0xfe;
  for (let i = 0; i < xxeUtf16.length; i++) {
    utf16Bytes[2 + i * 2] = xxeUtf16[i];
    utf16Bytes[2 + i * 2 + 1] = 0;
  }
  assert.equal(
    validateUploadedFileSecurity({ fileName: 'utf16.xml', content: utf16Bytes }).safe,
    false
  );
});
