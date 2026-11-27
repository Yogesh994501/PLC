import type { PLCProject, UniversalDataType } from '../../../shared-types/src/index.ts';

function sanitizeCommentForSpreadsheet(raw: string): string {
  const flat = (raw ?? '').replace(/\r?\n/g, ' ').trim();
  if (/^[=+\-@\t]/.test(flat)) {
    return `'${flat}`;
  }
  return flat;
}

function quoteTsvField(val: string): string {
  return `"${val.replace(/"/g, '""')}"`;
}

function toSafeGx3Label(raw: string, fallback: string): string {
  const clean = (raw || fallback).trim().replace(/[^A-Za-z0-9_]/g, '_');
  const prefixed = /^[A-Za-z_]/.test(clean) ? clean : `L_${clean}`;
  return prefixed.replace(/_+/g, '_').slice(0, 32) || fallback;
}

function mapDataTypeToGx3LabelType(dataType: UniversalDataType | string, device: string): string {
  const upperDev = device.toUpperCase();
  if (upperDev.startsWith('T') && !upperDev.startsWith('TS')) return 'Timer';
  if (upperDev.startsWith('C')) return 'Counter';
  switch (dataType) {
    case 'BOOL':
      return 'Bit';
    case 'INT':
      return 'Word [Signed]';
    case 'DINT':
      return 'Double Word [Signed]';
    case 'WORD':
      return 'Word [Unsigned]/Bit String [16-bit]';
    case 'DWORD':
      return 'Double Word [Unsigned]/Bit String [32-bit]';
    case 'REAL':
      return 'FLOAT [Single Precision]';
    case 'TIME':
      return 'Timer';
    case 'STRING':
      return 'String(32)';
    default:
      return 'Bit';
  }
}

function isConstantOrSm(addr: string): boolean {
  const norm = addr.trim().toUpperCase();
  return (
    !norm ||
    /^SM\d+$/.test(norm) ||
    /^K-?\d+$/.test(norm) ||
    /^H[0-9A-F]+$/.test(norm) ||
    /^-?\d+(\.\d+)?$/.test(norm) ||
    /^T#\d+(MS|S)$/i.test(norm)
  );
}

/**
 * Pure JavaScript UTF-16LE encoder with LE BOM (`0xFF 0xFE`).
 * Runs identically in both Browser and Node.js without needing Node `Buffer`.
 */
export function encodeUtf16LeWithBom(text: string): Uint8Array {
  const out = new Uint8Array(2 + text.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[2 + i * 2] = code & 0xff;
    out[2 + i * 2 + 1] = (code >> 8) & 0xff;
  }
  return out;
}

/**
 * Generates Mitsubishi GX Works3 Global Label CSV formatted for
 * `[Global Label] -> Read from CSV File` (`SH-081215ENG`):
 * - Encoding: UTF-16 Little Endian with BOM (`0xFF 0xFE`)
 * - Delimiter: Tab (`\t`), Line Ending: CRLF (`\r\n`)
 * - All 6 fields quoted with internal quotes doubled (`""`)
 * - Excludes read-only system relays (`SM*`) and literal constants (`K*`, `H*`)
 */
export function serializeToGx3GlobalLabelCsv(project: PLCProject): {
  utf8Preview: string;
  utf16leBytes: Uint8Array;
  warnings: string[];
} {
  const warnings: string[] = [
    'EXPERIMENTAL: Formatted per GX Works3 Global Label CSV schema (UTF-16LE + BOM, Tab-delimited) — NOT verified in official GX Works3.',
    'Global Label CSV imports device/label declarations only; import .gx3.xml or recreate ladder rungs inside GX Works3.',
  ];

  const byAddr = new Map<
    string,
    { labelName: string; dataType: string; device: string; comment: string }
  >();
  const usedLabelNames = new Set<string>();
  let skippedSmCount = 0;

  const recordDevice = (
    rawAddr: string | undefined,
    symbol: string | undefined,
    dataType: UniversalDataType | string,
    comment: string
  ) => {
    const addr = (rawAddr ?? '').trim().toUpperCase();
    if (!addr) return;
    if (/^SM\d+$/.test(addr)) {
      skippedSmCount++;
      return;
    }
    if (isConstantOrSm(addr)) return;
    if (byAddr.has(addr)) return;

    const baseName = toSafeGx3Label(symbol || addr, `LBL_${addr}`);
    let unique = baseName;
    let n = 1;
    while (usedLabelNames.has(unique.toUpperCase())) {
      unique = `${baseName.slice(0, 28)}_${n++}`;
    }
    usedLabelNames.add(unique.toUpperCase());

    byAddr.set(addr, {
      labelName: unique,
      dataType: mapDataTypeToGx3LabelType(dataType, addr),
      device: addr,
      comment: sanitizeCommentForSpreadsheet(comment),
    });
  };

  for (const prog of project.programs ?? []) {
    for (const net of prog?.networks ?? []) {
      for (const rung of net?.rungs ?? []) {
        for (const el of rung?.elements ?? []) {
          if (!el?.device) continue;
          recordDevice(
            el.device.address,
            el.symbol || el.device.symbol,
            el.device.dataType || 'BOOL',
            el.comment || el.device.description || ''
          );
          if (el.kind === 'instruction') {
            for (const op of el.operands ?? []) {
              recordDevice(
                op?.reference?.address,
                op?.reference?.symbol,
                op?.reference?.dataType || 'INT',
                op?.reference?.description || ''
              );
            }
          }
        }
      }
    }
  }

  if (skippedSmCount > 0) {
    warnings.push(
      `Omitted ${skippedSmCount} reference(s) to fixed FX5U system relays (SM*); SM devices are built-in system tags in GX Works3.`
    );
  }

  const rows: string[] = [
    ['Class', 'Label Name', 'Data Type', 'Constant', 'Device', 'Comment']
      .map(quoteTsvField)
      .join('\t'),
  ];

  for (const entry of byAddr.values()) {
    rows.push(
      [
        quoteTsvField('VAR_GLOBAL'),
        quoteTsvField(entry.labelName),
        quoteTsvField(entry.dataType),
        quoteTsvField(''),
        quoteTsvField(entry.device),
        quoteTsvField(entry.comment),
      ].join('\t')
    );
  }

  const utf8Preview = `${rows.join('\r\n')}\r\n`;
  const utf16leBytes = encodeUtf16LeWithBom(utf8Preview);
  return { utf8Preview, utf16leBytes, warnings };
}
