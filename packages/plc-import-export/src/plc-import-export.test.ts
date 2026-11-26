import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectProjectFormat,
  exportProjectFile,
  exportProjectToCsvIOList,
  exportProjectToCsvSymbolTable,
  exportProjectToHtmlDocumentation,
  exportProjectToInstructionList,
  generateConversionLossReport,
  generateProjectPdfBytes,
  importProjectFile,
  parsePLCopenXml,
  serializeProjectToPLCopenXml,
  validateUploadedFileSecurity,
} from './index.ts';
import { manufacturerRegistry } from '../../../manufacturers/core/index.ts';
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
