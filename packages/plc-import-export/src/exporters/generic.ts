import type { PLCProject } from '../../../shared-types/src/index.ts';
import { manufacturerRegistry } from '../../../../manufacturers/core/index.ts';
import { serializeProjectToPLCopenXml } from '../serializers/plcopenXml.ts';

function csvEscape(val: string | undefined): string {
  let s = (val ?? '').replace(/\r?\n/g, ' ');
  // Neutralize CSV / spreadsheet formula injection (=, +, -, @, leading tab)
  if (/^[=+\-@\t]/.test(s)) {
    s = `'${s}`;
  }
  if (s.includes(',') || s.includes('"')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function htmlEscape(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeBaseFileName(name: string): string {
  const clean = name
    .replace(/\.\./g, '_')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || 'plc_genius_project';
}

export function exportProjectToNativeJson(project: PLCProject): string {
  return JSON.stringify(
    {
      format: 'plcgenius-universal-project',
      schemaVersion: project.schemaVersion || '2.0.0',
      exportedAt: new Date().toISOString(),
      officialSoftwareTested: false,
      honestyNotice:
        'PLC GENIUS generic universal JSON exchange format. Not a native vendor PLC binary archive.',
      project,
    },
    null,
    2
  );
}

export function exportProjectToCsvIOList(project: PLCProject): string {
  const seen = new Map<
    string,
    { address: string; family: string; dataType: string; symbol: string; comment: string; rungRefs: Set<number> }
  >();

  for (const program of project.programs) {
    for (const network of program.networks) {
      for (const rung of network.rungs) {
        for (const el of rung.elements) {
          const addr = (el.device.address || '').trim();
          if (!addr) continue;
          const key = addr.toUpperCase();
          const existing = seen.get(key);
          if (existing) {
            existing.rungRefs.add(rung.rungNumber);
            if (!existing.symbol && (el.symbol || el.device.symbol)) {
              existing.symbol = el.symbol || el.device.symbol || '';
            }
          } else {
            seen.set(key, {
              address: addr,
              family: el.device.deviceFamily,
              dataType: el.device.dataType,
              symbol: el.symbol || el.device.symbol || '',
              comment: el.comment || el.device.description || '',
              rungRefs: new Set([rung.rungNumber]),
            });
          }
        }
      }
    }
  }

  const rows: string[] = [
    '# PLC GENIUS Generic CSV I/O & Device List (Not Verified in Official Vendor Software)',
    'Address,DeviceFamily,DataType,Symbol,Comment,UsedInRungs',
  ];

  for (const item of seen.values()) {
    rows.push(
      [
        csvEscape(item.address),
        csvEscape(item.family),
        csvEscape(item.dataType),
        csvEscape(item.symbol),
        csvEscape(item.comment),
        csvEscape(Array.from(item.rungRefs).sort((a, b) => a - b).join('; ')),
      ].join(',')
    );
  }
  return rows.join('\n');
}

export function exportProjectToCsvSymbolTable(project: PLCProject): string {
  const seen = new Map<string, { symbol: string; address: string; dataType: string; comment: string }>();
  for (const program of project.programs) {
    for (const network of program.networks) {
      for (const rung of network.rungs) {
        for (const el of rung.elements) {
          const addr = (el.device.address || '').trim();
          if (!addr) continue;
          const key = addr.toUpperCase();
          if (!seen.has(key)) {
            seen.set(key, {
              symbol: el.symbol || el.device.symbol || addr,
              address: addr,
              dataType: el.device.dataType,
              comment: el.comment || el.device.description || '',
            });
          }
        }
      }
    }
  }
  const rows: string[] = [
    '# PLC GENIUS Generic CSV Symbol Table',
    'Symbol,Address,DataType,Comment',
  ];
  for (const s of seen.values()) {
    rows.push([csvEscape(s.symbol), csvEscape(s.address), csvEscape(s.dataType), csvEscape(s.comment)].join(','));
  }
  return rows.join('\n');
}

export function exportProjectToInstructionList(
  project: PLCProject,
  options?: { cpuModel?: string }
): {
  text: string;
  warnings: string[];
} {
  const cpuModel = options?.cpuModel || project.plcModel;
  const adapter = manufacturerRegistry.getAdapter(project.manufacturer);
  if (adapter?.compilePreview) {
    const res = adapter.compilePreview(project, { cpuModel });
    const upperFmt = res.format.toUpperCase();
    const isStLike =
      /\b(ST|SCL)\b/.test(upperFmt) ||
      upperFmt.includes('STRUCTURED TEXT') ||
      project.manufacturer === 'omron' ||
      project.manufacturer === 'schneider' ||
      project.manufacturer === 'siemens';
    const isRockwell = project.manufacturer === 'rockwell';
    const commentLine = (body: string) =>
      isRockwell ? `// ${body}` : isStLike ? `(* ${body} *)` : `; ${body}`;
    const header = [
      commentLine(`PLC GENIUS — ${res.format}`),
      commentLine(
        `Project: ${project.name} | Target: ${project.manufacturer.toUpperCase()} ${cpuModel}`
      ),
      commentLine(
        'HONESTY NOTICE: Reference engineering listing only — NOT verified in official vendor software.'
      ),
      '',
    ].join('\n');
    return { text: header + res.text, warnings: res.warnings };
  }

  // Generic IEC IL summary fallback
  const lines: string[] = [
    `; PLC GENIUS Generic Instruction List Summary`,
    `; Project: ${project.name} (${project.manufacturer} / ${project.plcModel})`,
    `; HONESTY NOTICE: Reference text only — NOT verified in official vendor software.`,
    '',
  ];
  for (const p of project.programs) {
    for (const n of p.networks) {
      for (const r of n.rungs) {
        lines.push(`; Rung ${r.rungNumber}: ${r.label}`);
        for (const e of r.elements) {
          if (e.kind === 'contact') lines.push(`  ${e.contactType} ${e.device.address} ; ${e.symbol || ''}`);
          else if (e.kind === 'coil') lines.push(`  COIL_${e.coilType} ${e.device.address} ; ${e.symbol || ''}`);
          else lines.push(`  ${e.opcode} ${e.device.address} ${e.operands.map((o) => o.reference.address).join(' ')}`);
        }
      }
    }
  }
  return { text: lines.join('\n'), warnings: ['Generated generic reference instruction list.'] };
}

export function exportProjectToHtmlDocumentation(
  project: PLCProject,
  printPdfMode = false
): string {
  const rungRows: string[] = [];
  for (const p of project.programs) {
    for (const n of p.networks) {
      for (const r of n.rungs) {
        const elDesc = r.elements
          .map((e) => {
            if (e.kind === 'contact') return `[${e.contactType} ${e.device.address}]`;
            if (e.kind === 'coil') return `(${e.coilType} ${e.device.address})`;
            return `{${e.opcode} ${e.device.address} ${e.operands.map((o) => o.reference.address).join(', ')}}`;
          })
          .join(' -> ');
        rungRows.push(
          `<tr><td>${r.rungNumber}</td><td><strong>${htmlEscape(r.label || `Rung ${r.rungNumber}`)}</strong><br/><small>${htmlEscape(r.comment || '')}</small></td><td><code>${htmlEscape(elDesc)}</code></td></tr>`
        );
      }
    }
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${htmlEscape(project.name)} — PLC GENIUS Engineering Documentation</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 32px; line-height: 1.5; }
  .banner { background: #fffbeb; border: 1px solid #f59e0b; padding: 12px 16px; border-radius: 6px; font-size: 13px; margin-bottom: 20px; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; vertical-align: top; }
  th { background: #f8fafc; font-weight: 600; }
  code { font-family: ui-monospace, Menlo, monospace; font-size: 12px; }
  @media print { body { margin: 16px; } .no-print { display: none; } }
</style>
</head>
<body>
  <h1>${htmlEscape(project.name)}</h1>
  <p><strong>Manufacturer:</strong> ${htmlEscape(project.manufacturer)} &middot; <strong>CPU Model:</strong> ${htmlEscape(project.plcModel)} &middot; <strong>Exported:</strong> ${htmlEscape(new Date().toISOString())}</p>
  <div class="banner">
    <strong>Engineering &amp; Safety Notice:</strong> ${
      printPdfMode ? 'Print-Ready PDF Documentation Package' : 'HTML Engineering Dossier'
    }. Generated by PLC GENIUS for educational &amp; engineering documentation. Not verified in official vendor PLC software and never a substitute for certified hardwired safety relays or safety PLCs.
  </div>
  <h2>Program Rung Summary</h2>
  <table>
    <thead><tr><th>Rung</th><th>Label &amp; Comment</th><th>Structured Logic Elements</th></tr></thead>
    <tbody>${rungRows.join('\n') || '<tr><td colspan="3">No rungs defined.</td></tr>'}</tbody>
  </table>
</body>
</html>`;
}

export { serializeProjectToPLCopenXml };
export { generateProjectPdfBytes, toPrintableAscii } from './pdf.ts';
