import type { PLCProject, UniversalLadderElement } from '../../../shared-types/src/index.ts';

interface PdfLine {
  style: 'h1' | 'h2' | 'meta' | 'banner' | 'code' | 'body';
  text: string;
}

const UNICODE_REPLACEMENTS: Array<[RegExp, string]> = [
  [/[\r\n\t]+/g, ' '],
  [/[\u2013\u2014\u2212]/g, '-'],
  [/[\u2018\u2019]/g, "'"],
  [/[\u201C\u201D]/g, '"'],
  [/[\u2022\u00B7]/g, '*'],
  [/\u2192/g, '->'],
  [/\u2265/g, '>='],
  [/\u2264/g, '<='],
  [/\u00D7/g, 'x'],
  [/\u00F7/g, '/'],
];

/**
 * Folds arbitrary Unicode strings strictly to 7-bit printable ASCII (0x20..0x7E)
 * so UTF-8 encoding equals exact 1-byte PDF string length and xref offsets never shift.
 */
export function toPrintableAscii(raw: string): string {
  let normalized = raw || '';
  for (const [pattern, replacement] of UNICODE_REPLACEMENTS) {
    normalized = normalized.replace(pattern, replacement);
  }
  let out = '';
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    if (code >= 0x20 && code <= 0x7e) {
      out += normalized[i];
    } else if (code >= 0x7f) {
      out += '?';
    }
  }
  return out;
}

function escapePdfLiteral(ascii: string): string {
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapAsciiLine(raw: string, maxChars = 84): string[] {
  const clean = toPrintableAscii(raw).trim();
  if (!clean) return [''];
  if (clean.length <= maxChars) return [clean];

  const lines: string[] = [];
  let remaining = clean;
  while (remaining.length > maxChars) {
    let splitIdx = remaining.lastIndexOf(' ', maxChars);
    if (splitIdx < Math.floor(maxChars * 0.45)) {
      splitIdx = maxChars;
    }
    lines.push(remaining.slice(0, splitIdx).trimEnd());
    remaining = remaining.slice(splitIdx).trimStart();
  }
  if (remaining) {
    lines.push(remaining);
  }
  return lines;
}

function describeUniversalElement(el: UniversalLadderElement): string {
  if (el.kind === 'contact') {
    const tag = el.device.symbol ? ` (${el.device.symbol})` : '';
    return `[${el.contactType} ${el.device.address}${tag}]`;
  }
  if (el.kind === 'coil') {
    const tag = el.device.symbol ? ` (${el.device.symbol})` : '';
    return `(${el.coilType} ${el.device.address}${tag})`;
  }
  const args = el.operands.map((o) => `${o.name}=${o.reference.address}`).join(', ');
  return `{${el.opcode} ${el.device.address}${args ? ` : ${args}` : ''}}`;
}

function collectDeviceSummaryLines(project: PLCProject): string[] {
  const devices = new Map<
    string,
    { address: string; family: string; dataType: string; symbol: string; comment: string }
  >();

  for (const program of project.programs) {
    for (const network of program.networks) {
      for (const rung of network.rungs) {
        for (const el of rung.elements) {
          const addr = (el.device.address || '').trim();
          if (!addr) continue;
          const key = addr.toUpperCase();
          if (!devices.has(key)) {
            devices.set(key, {
              address: addr,
              family: el.device.deviceFamily || 'UNKNOWN',
              dataType: el.device.dataType || 'BOOL',
              symbol: el.device.symbol || el.symbol || '',
              comment: el.comment || el.device.description || '',
            });
          }
        }
      }
    }
  }

  if (devices.size === 0) {
    return ['  (No addressed PLC devices defined in current networks)'];
  }

  return Array.from(devices.values())
    .sort((a, b) => a.address.localeCompare(b.address))
    .map((d) => {
      const sym = d.symbol ? ` | Tag: ${d.symbol}` : '';
      const cmt = d.comment ? ` | ${d.comment}` : '';
      return `  ${d.address.padEnd(14)} ${d.family.padEnd(16)} ${d.dataType.padEnd(6)}${sym}${cmt}`;
    });
}

function buildDocumentLines(project: PLCProject): PdfLine[] {
  const lines: PdfLine[] = [];
  const pushWrapped = (style: PdfLine['style'], text: string, maxChars = 84) => {
    for (const part of wrapAsciiLine(text, maxChars)) {
      lines.push({ style, text: part });
    }
  };

  pushWrapped('h1', `PLC GENIUS Engineering Report: ${project.name || 'Untitled Project'}`, 64);
  pushWrapped(
    'meta',
    `Target: ${project.manufacturer.toUpperCase()} | CPU Model: ${project.plcModel || 'Generic'} | Firmware: ${project.firmwareVersion || 'N/A'}`,
    86
  );
  pushWrapped(
    'meta',
    `Schema Version: ${project.schemaVersion || '2.0.0'} | Generated: ${new Date().toISOString()}`,
    86
  );
  lines.push({ style: 'body', text: '' });

  pushWrapped(
    'banner',
    'SAFETY & VENDOR NOTICE: Educational & engineering review documentation only. NOT compiled or verified in official vendor software (GX Works3, TIA Portal, Studio 5000). Never substitute software logic for hardwired E-Stop safety relays.',
    84
  );
  lines.push({ style: 'body', text: '' });

  if (project.description) {
    pushWrapped('h2', '1. Project Description', 74);
    pushWrapped('body', project.description, 88);
    lines.push({ style: 'body', text: '' });
  }

  pushWrapped('h2', '2. Device & I/O Reference Table', 74);
  for (const row of collectDeviceSummaryLines(project)) {
    pushWrapped('code', row, 88);
  }
  lines.push({ style: 'body', text: '' });

  pushWrapped('h2', '3. Program Networks & Ladder Rungs', 74);
  let rungCounter = 0;
  for (const program of project.programs) {
    pushWrapped('meta', `Program: ${program.name} (${program.networks.length} network(s))`, 84);
    for (const network of program.networks) {
      pushWrapped('body', `Network: ${network.name}${network.description ? ` - ${network.description}` : ''}`, 84);
      for (const rung of network.rungs) {
        rungCounter += 1;
        const label = rung.label ? ` - ${rung.label}` : '';
        pushWrapped('meta', `  Rung ${rung.rungNumber}${label}`, 84);
        if (rung.comment) {
          pushWrapped('body', `    Comment: ${rung.comment}`, 84);
        }
        const logic =
          rung.elements.length > 0
            ? rung.elements.map(describeUniversalElement).join(' -> ')
            : '(Empty rung)';
        pushWrapped('code', `    Logic: ${logic}`, 84);
      }
    }
  }

  if (rungCounter === 0) {
    pushWrapped('body', '  No ladder rungs defined in project.', 84);
  }

  return lines;
}

function renderPageStream(pageLines: PdfLine[], pageNum: number, totalPages: number): string {
  const cmds: string[] = ['BT'];
  let y = 748;

  for (const line of pageLines) {
    let font = 'F1';
    let size = 10;
    if (line.style === 'h1') {
      font = 'F2';
      size = 14;
    } else if (line.style === 'h2') {
      font = 'F2';
      size = 11;
    } else if (line.style === 'meta') {
      font = 'F2';
      size = 9.5;
    } else if (line.style === 'banner') {
      font = 'F2';
      size = 9;
    } else if (line.style === 'code') {
      font = 'F3';
      size = 8.5;
    }

    const safe = escapePdfLiteral(line.text);
    cmds.push(`/${font} ${size} Tf`);
    cmds.push(`1 0 0 1 42 ${y} Tm`);
    cmds.push(`(${safe}) Tj`);
    y -= line.style === 'h1' ? 18 : 14;
  }

  const footer = escapePdfLiteral(
    toPrintableAscii(`PLC GENIUS Documentation | Page ${pageNum} of ${totalPages} | Not vendor-verified`)
  );
  cmds.push('/F1 8 Tf');
  cmds.push('1 0 0 1 42 28 Tm');
  cmds.push(`(${footer}) Tj`);
  cmds.push('ET');
  return cmds.join('\n');
}

/**
 * Pure TypeScript zero-dependency binary PDF 1.4 writer (browser & Node safe, zero Buffer usage).
 * Computes exact byte-offset xref table strictly from 7-bit printable ASCII encodings.
 */
export function generateProjectPdfBytes(project: PLCProject): Uint8Array {
  const encoder = new TextEncoder();
  const docLines = buildDocumentLines(project);
  const linesPerPage = 48;
  const pages: PdfLine[][] = [];
  for (let i = 0; i < docLines.length; i += linesPerPage) {
    pages.push(docLines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) {
    pages.push([{ style: 'body', text: 'Empty PLC Project' }]);
  }

  const chunks: Uint8Array[] = [];
  let offset = 0;
  const pushAscii = (text: string) => {
    const bytes = encoder.encode(text);
    chunks.push(bytes);
    offset += bytes.byteLength;
  };

  pushAscii('%PDF-1.4\n');

  const offsets: number[] = [];
  const totalPages = pages.length;
  const pageObjectIds: number[] = [];
  for (let i = 0; i < totalPages; i++) {
    pageObjectIds.push(7 + i * 2);
  }

  const writeObject = (id: number, body: string) => {
    offsets[id] = offset;
    pushAscii(`${id} 0 obj\n${body}\nendobj\n`);
  };

  writeObject(1, '<< /Type /Catalog /Pages 2 0 R >>');
  writeObject(
    2,
    `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>`
  );
  writeObject(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  writeObject(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  writeObject(5, '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>');

  for (let i = 0; i < totalPages; i++) {
    const contentId = 6 + i * 2;
    const pageId = 7 + i * 2;
    const streamText = renderPageStream(pages[i], i + 1, totalPages);
    const streamByteLen = encoder.encode(streamText).byteLength;

    writeObject(
      contentId,
      `<< /Length ${streamByteLen} >>\nstream\n${streamText}\nendstream`
    );
    writeObject(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentId} 0 R >>`
    );
  }

  const totalObjects = 5 + totalPages * 2;
  const xrefOffset = offset;
  pushAscii(`xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`);
  for (let id = 1; id <= totalObjects; id++) {
    pushAscii(`${String(offsets[id] ?? 0).padStart(10, '0')} 00000 n \n`);
  }
  pushAscii(`trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const merged = new Uint8Array(offset);
  let cursor = 0;
  for (const part of chunks) {
    merged.set(part, cursor);
    cursor += part.byteLength;
  }
  return merged;
}
