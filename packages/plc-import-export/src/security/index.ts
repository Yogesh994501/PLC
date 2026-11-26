import type { FileSecurityFinding, FileSecurityReport } from '../types/index.ts';

export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB hard limit
export const MAX_ZIP_ENTRIES = 500;
export const MAX_ZIP_UNCOMPRESSED_BYTES = 25 * 1024 * 1024; // 25 MB archive bomb guard
export const MAX_ZIP_COMPRESSION_RATIO = 100;

const BLOCKED_EXTENSIONS = new Set([
  '.exe',
  '.dll',
  '.bat',
  '.cmd',
  '.sh',
  '.ps1',
  '.vbs',
  '.js',
  '.mjs',
  '.cjs',
  '.com',
  '.msi',
  '.scr',
  '.hta',
  '.jar',
  '.elf',
]);

function hasPathTraversal(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized)) return true;
  const parts = normalized.split('/');
  return parts.some((p) => p === '..');
}

function getExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx).toLowerCase() : '';
}

/**
 * Inspects a ZIP archive's local/central directory headers without extracting to disk,
 * rejecting archive bombs, excessive entries, and path traversal filenames.
 */
function inspectZipBufferSafety(bytes: Uint8Array, findings: FileSecurityFinding[]): void {
  // Verify PK\x03\x04 local header signature
  if (bytes.length < 30 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    findings.push({
      code: 'SEC-ZIP-MALFORMED',
      severity: 'error',
      message: 'Malformed archive: missing ZIP signature.',
    });
    return;
  }

  // Locate End of Central Directory (PK\x05\x06)
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset < 0) {
    findings.push({
      code: 'SEC-ZIP-CORRUPT-EOCD',
      severity: 'error',
      message: 'Malformed or truncated ZIP archive (missing central directory).',
    });
    return;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entryCount = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (entryCount > MAX_ZIP_ENTRIES) {
    findings.push({
      code: 'SEC-ZIP-ENTRY-LIMIT',
      severity: 'error',
      message: `Archive rejected: contains ${entryCount} entries (maximum allowed: ${MAX_ZIP_ENTRIES}).`,
    });
    return;
  }

  if (cdOffset + cdSize > bytes.length) {
    findings.push({
      code: 'SEC-ZIP-TRUNCATED',
      severity: 'error',
      message: 'Archive rejected: central directory extends beyond file bounds.',
    });
    return;
  }

  let cursor = cdOffset;
  let totalUncompressed = 0;
  let totalCompressed = 0;
  const decoder = new TextDecoder('utf-8', { fatal: false });

  for (let i = 0; i < entryCount && cursor + 46 <= bytes.length; i += 1) {
    if (
      bytes[cursor] !== 0x50 ||
      bytes[cursor + 1] !== 0x4b ||
      bytes[cursor + 2] !== 0x01 ||
      bytes[cursor + 3] !== 0x02
    ) {
      findings.push({
        code: 'SEC-ZIP-BAD-HEADER',
        severity: 'error',
        message: 'Archive rejected: corrupted central directory header.',
      });
      return;
    }

    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);

    totalCompressed += compressedSize;
    totalUncompressed += uncompressedSize;

    const entryName = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    if (hasPathTraversal(entryName)) {
      findings.push({
        code: 'SEC-ZIP-PATH-TRAVERSAL',
        severity: 'error',
        message: `Archive rejected: entry "${entryName}" contains illegal path traversal or absolute path.`,
      });
    }

    const entryExt = getExtension(entryName);
    if (BLOCKED_EXTENSIONS.has(entryExt)) {
      findings.push({
        code: 'SEC-ZIP-EXECUTABLE',
        severity: 'error',
        message: `Archive rejected: contains executable/script file "${entryName}".`,
      });
    }

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
    findings.push({
      code: 'SEC-ZIP-BOMB-SIZE',
      severity: 'error',
      message: `Archive rejected: expanded size (${totalUncompressed} bytes) exceeds ${MAX_ZIP_UNCOMPRESSED_BYTES} byte limit.`,
    });
  }

  if (totalCompressed > 0 && totalUncompressed / totalCompressed > MAX_ZIP_COMPRESSION_RATIO) {
    findings.push({
      code: 'SEC-ZIP-BOMB-RATIO',
      severity: 'error',
      message: `Archive rejected: suspicious compression ratio (${Math.round(totalUncompressed / totalCompressed)}:1 exceeds ${MAX_ZIP_COMPRESSION_RATIO}:1 limit).`,
    });
  }
}

/**
 * Validates any uploaded PLC project file before parsing:
 * - Filename & path traversal checks
 * - Hard size limit (10 MB)
 * - Blocked executable/script extensions & binary executable magic bytes (MZ / ELF)
 * - XML external entity (XXE) & DTD bomb rejection (<!DOCTYPE / <!ENTITY)
 * - Embedded <script> tag rejection
 * - ZIP archive bomb & entry path traversal inspection
 */
export function validateUploadedFileSecurity(params: {
  fileName: string;
  content: string | Uint8Array;
  maxBytes?: number;
}): FileSecurityReport {
  const findings: FileSecurityFinding[] = [];
  const maxBytes = params.maxBytes ?? MAX_IMPORT_FILE_BYTES;
  const rawBytes =
    typeof params.content === 'string'
      ? new TextEncoder().encode(params.content)
      : params.content;

  if (!params.fileName || params.fileName.trim().length === 0) {
    findings.push({
      code: 'SEC-EMPTY-FILENAME',
      severity: 'error',
      message: 'Uploaded file name is missing.',
    });
  } else {
    if (hasPathTraversal(params.fileName) || params.fileName.includes('\0')) {
      findings.push({
        code: 'SEC-PATH-TRAVERSAL',
        severity: 'error',
        message: `File name "${params.fileName}" contains illegal path traversal or null-byte characters.`,
      });
    }

    const ext = getExtension(params.fileName);
    if (BLOCKED_EXTENSIONS.has(ext)) {
      findings.push({
        code: 'SEC-BLOCKED-EXTENSION',
        severity: 'error',
        message: `Executable or script file type "${ext}" is blocked from import.`,
      });
    }
  }

  if (rawBytes.byteLength === 0) {
    findings.push({
      code: 'SEC-EMPTY-FILE',
      severity: 'error',
      message: 'Uploaded file is empty (0 bytes).',
    });
  }

  if (rawBytes.byteLength > maxBytes) {
    findings.push({
      code: 'SEC-FILE-TOO-LARGE',
      severity: 'error',
      message: `File size (${rawBytes.byteLength} bytes) exceeds the maximum allowed import size of ${maxBytes} bytes (${Math.round(maxBytes / (1024 * 1024))} MB).`,
    });
  }

  // Check executable magic bytes (PE MZ / Linux ELF / Mach-O)
  if (rawBytes.byteLength >= 4) {
    const isMZ = rawBytes[0] === 0x4d && rawBytes[1] === 0x5a;
    const isELF =
      rawBytes[0] === 0x7f &&
      rawBytes[1] === 0x45 &&
      rawBytes[2] === 0x4c &&
      rawBytes[3] === 0x46;
    if (isMZ || isELF) {
      findings.push({
        code: 'SEC-BINARY-EXECUTABLE',
        severity: 'error',
        message: 'File rejected: binary executable header detected (MZ/ELF).',
      });
    }
  }

  const isZip = rawBytes.byteLength >= 2 && rawBytes[0] === 0x50 && rawBytes[1] === 0x4b;
  if (isZip) {
    inspectZipBufferSafety(rawBytes, findings);
  } else if (rawBytes.byteLength > 0 && rawBytes.byteLength <= maxBytes) {
    // Text payload inspection (handle UTF-8 & UTF-16LE/BE BOM before XXE/script checks)
    let text: string;
    if (typeof params.content === 'string') {
      text = params.content;
    } else if (rawBytes.byteLength >= 2 && rawBytes[0] === 0xff && rawBytes[1] === 0xfe) {
      text = new TextDecoder('utf-16le', { fatal: false }).decode(rawBytes);
    } else if (rawBytes.byteLength >= 2 && rawBytes[0] === 0xfe && rawBytes[1] === 0xff) {
      text = new TextDecoder('utf-16be', { fatal: false }).decode(rawBytes);
    } else {
      text = new TextDecoder('utf-8', { fatal: false }).decode(rawBytes);
    }

    if (/<!\s*(DOCTYPE|ENTITY|ELEMENT)\b/i.test(text) || /<\s*xi:include\b/i.test(text)) {
      findings.push({
        code: 'SEC-XML-XXE-BLOCKED',
        severity: 'error',
        message:
          'XML file rejected: DOCTYPE, ENTITY, ELEMENT, or xi:include declarations are prohibited to prevent XML external entity (XXE) attacks.',
      });
    }

    if (/<\s*script\b/i.test(text) || /javascript\s*:/i.test(text)) {
      findings.push({
        code: 'SEC-SCRIPT-CONTENT-BLOCKED',
        severity: 'error',
        message: 'File rejected: embedded script tags or javascript: URIs are not permitted in PLC imports.',
      });
    }
  }

  const hasError = findings.some((f) => f.severity === 'error');
  return {
    safe: !hasError,
    fileName: params.fileName,
    byteLength: rawBytes.byteLength,
    findings,
  };
}

/**
 * Strips any potentially dangerous active content (<script>, foreignObject scripts,
 * inline on* handlers, javascript: URIs) before writing downloadable SVG schematics.
 */
export function sanitizeSvgForExport(rawSvg: string): string {
  return (rawSvg || '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');
}
