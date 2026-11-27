import type { FormatDetectionResult } from '../types/index.ts';

function getExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx).toLowerCase() : '';
}

function decodeTextSample(rawBytes: Uint8Array): string {
  const slice = rawBytes.subarray(0, 16384);
  if (slice.byteLength >= 2 && slice[0] === 0xff && slice[1] === 0xfe) {
    return new TextDecoder('utf-16le', { fatal: false }).decode(slice.subarray(2));
  }
  if (slice.byteLength >= 2 && slice[0] === 0xfe && slice[1] === 0xff) {
    return new TextDecoder('utf-16be', { fatal: false }).decode(slice.subarray(2));
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(slice);
}

/**
 * Inspects file extension, magic bytes, and structured metadata headers
 * without executing any content. Returns honest detection confidence and
 * explicitly flags proprietary binary vendor archives.
 */
export function detectProjectFormat(params: {
  fileName: string;
  content: string | Uint8Array;
}): FormatDetectionResult {
  const lowerName = params.fileName.toLowerCase();
  const ext = getExtension(params.fileName);
  const rawBytes =
    typeof params.content === 'string'
      ? new TextEncoder().encode(params.content)
      : params.content;
  const isZip = rawBytes.byteLength >= 2 && rawBytes[0] === 0x50 && rawBytes[1] === 0x4b;
  const textSample =
    typeof params.content === 'string'
      ? params.content.slice(0, 8192)
      : decodeTextSample(rawBytes);

  // Proprietary binary archives (honest detection — NEVER pretend to parse unsupported binary!)
  if (ext === '.gx3' || ext === '.gxw') {
    return {
      format: 'mitsubishi_gx3',
      category: 'NATIVE_VENDOR',
      manufacturer: 'mitsubishi',
      family: 'MELSEC iQ-F (FX5U / FX5UC)',
      confidence: isZip ? 'HIGH' : 'MEDIUM',
      requiresManualSelection: false,
      isBinaryArchive: true,
      notes: [
        'Detected Mitsubishi GX Works3/GX Works2 native project file.',
        'Proprietary binary .gx3/.gxw archives are NOT directly imported or exported here. Export CSV / Instruction List or PLCopen XML for supported interchange.',
      ],
    };
  }

  if (/^\.ap\d{2}$/.test(ext) || ext === '.zap18' || ext === '.zap17') {
    return {
      format: 'siemens_ap18',
      category: 'NATIVE_VENDOR',
      manufacturer: 'siemens',
      family: 'SIMATIC S7-1200 / S7-1500',
      confidence: 'HIGH',
      requiresManualSelection: false,
      isBinaryArchive: true,
      notes: [
        'Detected Siemens TIA Portal native archive.',
        'Proprietary TIA Portal binary archives cannot be imported directly; export PLCopen XML or use PLC GENIUS JSON.',
      ],
    };
  }

  if (ext === '.acd') {
    return {
      format: 'rockwell_acd',
      category: 'NATIVE_VENDOR',
      manufacturer: 'rockwell',
      family: 'CompactLogix / ControlLogix',
      confidence: 'HIGH',
      requiresManualSelection: false,
      isBinaryArchive: true,
      notes: [
        'Detected Rockwell Studio 5000 binary .ACD project.',
        'Please save as Studio 5000 XML (.L5X) inside Studio 5000 to import the documented XML subset.',
      ],
    };
  }

  if (ext === '.smc2') {
    return {
      format: 'omron_smc2',
      category: 'NATIVE_VENDOR',
      manufacturer: 'omron',
      family: 'Sysmac NX / NJ',
      confidence: 'HIGH',
      requiresManualSelection: false,
      isBinaryArchive: true,
      notes: [
        'Detected Omron Sysmac Studio .smc2 archive.',
        'Proprietary .smc2 binary import is not implemented; export PLCopen XML for interchange.',
      ],
    };
  }

  if (ext === '.project' || ext === '.xef') {
    return {
      format: 'schneider_project',
      category: 'NATIVE_VENDOR',
      manufacturer: 'schneider',
      family: 'Modicon M241 / M251',
      confidence: 'HIGH',
      requiresManualSelection: false,
      isBinaryArchive: true,
      notes: [
        'Detected Schneider EcoStruxure native project file (.project / .xef).',
        'Proprietary EcoStruxure binary archives cannot be imported or exported directly; use PLCopen XML inside Machine Expert.',
      ],
    };
  }

  // PLC GENIUS Universal JSON (or wrapped Phase 4 saved JSON)
  if (ext === '.json' || textSample.trimStart().startsWith('{')) {
    try {
      const parsed = JSON.parse(
        typeof params.content === 'string'
          ? params.content
          : new TextDecoder('utf-8').decode(rawBytes)
      ) as Record<string, unknown>;
      const proj = (parsed.project && typeof parsed.project === 'object'
        ? parsed.project
        : parsed) as Record<string, unknown>;

      if (Array.isArray(proj.programs) && typeof proj.name === 'string') {
        const mfg = typeof proj.manufacturer === 'string' ? proj.manufacturer : 'universal';
        return {
          format: 'plcgenius_json',
          category: 'GENERIC_EXCHANGE',
          manufacturer: mfg as FormatDetectionResult['manufacturer'],
          cpuModel: typeof proj.plcModel === 'string' ? proj.plcModel : undefined,
          projectVersion:
            typeof parsed.schemaVersion === 'string'
              ? parsed.schemaVersion
              : typeof proj.schemaVersion === 'string'
                ? proj.schemaVersion
                : '1.0.0',
          confidence: 'HIGH',
          requiresManualSelection: false,
          isBinaryArchive: false,
          notes: ['Recognized PLC GENIUS structured universal ladder JSON project.'],
        };
      }
    } catch {
      // Fall through to unknown
    }
  }

  // Rockwell Studio 5000 L5X XML
  if (ext === '.l5x' || /<RSLogix5000Content\b/i.test(textSample)) {
    const cpuMatch = /ProcessorType="([^"]+)"/i.exec(textSample);
    const revMatch = /MajorRev="([^"]+)"/i.exec(textSample);
    return {
      format: 'rockwell_l5x',
      category: 'NATIVE_VENDOR',
      manufacturer: 'rockwell',
      family: 'CompactLogix / ControlLogix',
      cpuModel: cpuMatch?.[1] || '1769-L33ER',
      projectVersion: revMatch ? `v${revMatch[1]}` : undefined,
      confidence: /<RSLogix5000Content\b/i.test(textSample) ? 'HIGH' : 'MEDIUM',
      requiresManualSelection: false,
      isBinaryArchive: false,
      notes: [
        'Detected Rockwell Studio 5000 L5X XML file.',
        'L5X import is In Development: imports documented tags and standard XIC/XIO/OTE/OTL/OTU/TON/CTU ladder rungs; complex AOIs/instructions are preserved as unresolved records.',
      ],
    };
  }

  // PLCopen XML TC6 0201
  if (
    ext === '.xml' ||
    /plcopen\.org\/xml\/tc6/i.test(textSample) ||
    /<project\b[^>]*>/i.test(textSample)
  ) {
    const isPlcopen =
      /plcopen\.org\/xml\/tc6/i.test(textSample) ||
      (/<project\b/i.test(textSample) && /<fileHeader\b/i.test(textSample));
    if (isPlcopen) {
      const companyMatch = /companyName="([^"]+)"/i.exec(textSample);
      const productMatch = /productName="([^"]+)"/i.exec(textSample);
      const companyLower = (companyMatch?.[1] ?? '').toLowerCase();
      const detectedMfg: FormatDetectionResult['manufacturer'] = companyLower.includes('siemens')
        ? 'siemens'
        : companyLower.includes('mitsubishi')
          ? 'mitsubishi'
          : companyLower.includes('rockwell')
            ? 'rockwell'
            : companyLower.includes('omron')
              ? 'omron'
              : companyLower.includes('schneider')
                ? 'schneider'
                : 'universal';
      return {
        format: lowerName.endsWith('.gx3.xml') || detectedMfg === 'mitsubishi'
          ? 'gx3_iec61131_xml'
          : 'plcopen_xml',
        category: 'GENERIC_EXCHANGE',
        manufacturer: detectedMfg,
        cpuModel: productMatch?.[1],
        projectVersion: 'TC6 0201',
        confidence: 'HIGH',
        requiresManualSelection: detectedMfg === 'universal',
        isBinaryArchive: false,
        notes: [
          'Detected IEC 61131-10 / PLCopen XML TC6 0201 exchange file.',
          'PLCopen XML is a generic standards exchange format — verify in official vendor software before hardware commissioning.',
        ],
      };
    }
  }

  // GX Works3 Global Label CSV (UTF-16LE BOM + Tab)
  if (
    lowerName.endsWith('.gx3.labels.csv') ||
    (/^"Class"\t"Label Name"/i.test(textSample) && /\tVAR_GLOBAL\t/i.test(textSample))
  ) {
    return {
      format: 'gx3_label_csv',
      category: 'GENERIC_EXCHANGE',
      manufacturer: 'mitsubishi',
      family: 'MELSEC iQ-F (FX5U / FX5UC)',
      cpuModel: 'FX5U-32MR/ES',
      confidence: 'HIGH',
      requiresManualSelection: false,
      isBinaryArchive: false,
      notes: [
        'Detected GX Works3 Global Label CSV (UTF-16LE Tab-Delimited) table.',
        'Contains label/device declarations only (no executable ladder logic rungs).',
      ],
    };
  }

  // MELSEC iQ-F Structured Text Reference (.fx5u.st.txt / .st.txt)
  if (lowerName.endsWith('.fx5u.st.txt') || lowerName.endsWith('.st.txt') || ext === '.st') {
    const isFx5u = lowerName.endsWith('.fx5u.st.txt') || /MELSEC iQ-F|GX Works3/i.test(textSample);
    return {
      format: isFx5u ? 'mitsubishi_st' : 'iec_st',
      category: 'GENERIC_EXCHANGE',
      manufacturer: isFx5u ? 'mitsubishi' : 'universal',
      family: isFx5u ? 'MELSEC iQ-F (FX5U / FX5UC)' : undefined,
      cpuModel: isFx5u ? 'FX5U-32MR/ES' : undefined,
      confidence: 'MEDIUM',
      requiresManualSelection: !isFx5u,
      isBinaryArchive: false,
      notes: [
        isFx5u
          ? 'Detected Mitsubishi FX5U Structured Text reference file (ST POU pasting template).'
          : 'Detected IEC 61131-3 Structured Text file.',
      ],
    };
  }

  // Mitsubishi FX5U Instruction List (.il / .txt)
  if (
    ext === '.il' ||
    ext === '.txt' ||
    /^\s*(LD|LDI|AND|ANI|OR|ORI|OUT|SET|RST)\s+[XYMTCD]\d+/im.test(textSample)
  ) {
    if (/^\s*(LD|LDI|OUT)\s+[XYMTCD]\d+/im.test(textSample)) {
      return {
        format: 'mitsubishi_il',
        category: 'GENERIC_EXCHANGE',
        manufacturer: 'mitsubishi',
        family: 'MELSEC iQ-F (FX5U / FX5UC)',
        cpuModel: 'FX5U-32MR/ES',
        confidence: 'MEDIUM',
        requiresManualSelection: false,
        isBinaryArchive: false,
        notes: ['Detected Mitsubishi FX5U-style Instruction List (IL) text.'],
      };
    }
  }

  return {
    format: 'unknown',
    category: 'GENERIC_EXCHANGE',
    manufacturer: 'unknown',
    confidence: 'LOW',
    requiresManualSelection: true,
    isBinaryArchive: isZip,
    notes: [
      `Could not automatically identify "${params.fileName}" as a supported PLC project format.`,
      'Supported import formats: PLC GENIUS JSON (.json), PLCopen XML (.xml), Rockwell L5X XML subset (.l5x), and Mitsubishi FX5U Instruction List (.il/.txt).',
    ],
  };
}
