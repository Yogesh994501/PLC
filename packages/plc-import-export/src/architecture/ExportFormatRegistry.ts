import {
  FORMAT_COMPATIBILITY_REGISTRY,
  getFormatCapability,
} from '../compatibility/index.ts';
import type {
  ExportClassification,
  ExportFormatOption,
  FormatCapabilityDescriptor,
  ProjectFormatId,
  TargetExportSelection,
} from '../types/index.ts';

const NATIVE_BLOCKED_FORMATS = new Set<ProjectFormatId>([
  'mitsubishi_gx3',
  'siemens_ap18',
  'rockwell_acd',
  'omron_smc2',
  'schneider_project',
]);

const EXCHANGE_FORMATS = new Set<ProjectFormatId>([
  'gx3_iec61131_xml',
  'gx3_label_csv',
  'mitsubishi_il',
  'mitsubishi_st',
  'siemens_scl',
  'siemens_scl_awl',
  'rockwell_l5x',
  'plcopen_xml',
  'iec_st',
]);

const INTERNAL_BACKUP_FORMATS = new Set<ProjectFormatId>([
  'plcgenius_json',
  'compat_json',
]);

const NATIVE_FORMAT_BY_MFG: Record<
  string,
  { id: ProjectFormatId; label: string; ext: string; reason: string }
> = {
  mitsubishi: {
    id: 'mitsubishi_gx3',
    label: 'GX Works3 Native Project Archive (.gx3)',
    ext: '.gx3',
    reason:
      'Proprietary binary Mitsubishi Electric format requiring GX Works3 or NDA Open Interface API. PLC GENIUS never fabricates fake .gx3 archives.',
  },
  siemens: {
    id: 'siemens_ap18',
    label: 'TIA Portal Project Archive (.ap18 / .zap18)',
    ext: '.ap18',
    reason:
      'Proprietary binary TIA Portal format (requires Siemens TIA Openness on Windows).',
  },
  rockwell: {
    id: 'rockwell_acd',
    label: 'Studio 5000 Binary Project (.ACD)',
    ext: '.ACD',
    reason: 'Proprietary Studio 5000 binary container. Use Studio 5000 L5X XML (.L5X) instead.',
  },
  omron: {
    id: 'omron_smc2',
    label: 'Sysmac Studio Native Project (.smc2)',
    ext: '.smc2',
    reason: 'Proprietary Sysmac Studio binary archive. Use PLCopen XML (.plcopen.xml) instead.',
  },
  schneider: {
    id: 'schneider_project',
    label: 'EcoStruxure Machine Expert Project (.project)',
    ext: '.project',
    reason: 'Proprietary EcoStruxure binary archive. Use PLCopen XML (.plcopen.xml) instead.',
  },
};

export class ExportFormatRegistry {
  public getFormat(formatId: ProjectFormatId): FormatCapabilityDescriptor | undefined {
    return getFormatCapability(formatId);
  }

  public listAllFormats(): FormatCapabilityDescriptor[] {
    return [...FORMAT_COMPATIBILITY_REGISTRY];
  }

  public classifyFormat(formatId: ProjectFormatId): ExportClassification {
    if (NATIVE_BLOCKED_FORMATS.has(formatId)) return 'NATIVE_PROJECT';
    if (EXCHANGE_FORMATS.has(formatId)) return 'EXCHANGE_FORMAT';
    if (INTERNAL_BACKUP_FORMATS.has(formatId)) return 'INTERNAL_BACKUP';
    return 'DOCUMENTATION';
  }

  public listForTarget(selection: TargetExportSelection): ExportFormatOption[] {
    const options: ExportFormatOption[] = [];

    // 1. Native Project Status (Honest — never fabricated)
    const nativeSpec = NATIVE_FORMAT_BY_MFG[selection.manufacturer];
    if (nativeSpec) {
      options.push({
        formatId: nativeSpec.id,
        classification: 'NATIVE_PROJECT',
        label: nativeSpec.label,
        fileExtension: nativeSpec.ext,
        supported: false,
        officialSoftwareTested: false,
        description: `Direct ${selection.engineeringSoftware} native binary archive is currently unsupported.`,
        limitations: [nativeSpec.reason],
      });
    }

    // 2. Manufacturer-Filtered Exchange Formats
    if (selection.manufacturer === 'mitsubishi') {
      options.push(
        {
          formatId: 'gx3_iec61131_xml',
          classification: 'EXCHANGE_FORMAT',
          label: 'GX Works3 IEC 61131-10 XML (.gx3.xml)',
          fileExtension: '.gx3.xml',
          supported: true,
          experimental: true,
          officialSoftwareTested: false,
          description:
            'Standards-compliant IEC 61131-10 (TC6 0201) XML formatted for GX Works3 [Import File -> IEC61131-10 XML Format] with GlobalVars, ExternalVars, and connected LD nodes.',
          limitations: [
            'EXPERIMENTAL — Not verified inside a live Mitsubishi GX Works3 installation.',
            'Configure CPU module tree and memory parameters manually inside GX Works3.',
          ],
        },
        {
          formatId: 'gx3_label_csv',
          classification: 'EXCHANGE_FORMAT',
          label: 'GX Works3 Global Label CSV (.gx3.labels.csv)',
          fileExtension: '.gx3.labels.csv',
          supported: true,
          experimental: true,
          officialSoftwareTested: false,
          description:
            'UTF-16LE (BOM 0xFF 0xFE), Tab-delimited, quoted Global Label table formatted for GX Works3 [Global Label -> Read from CSV File].',
          limitations: [
            'EXPERIMENTAL — Exports FX5U symbols, data types, and device assignments (X/Y/M/L/F/T/C/D) only; contains no ladder rung logic.',
            'Excludes built-in SM system relays and literal constants.',
          ],
        },
        {
          formatId: 'mitsubishi_il',
          classification: 'EXCHANGE_FORMAT',
          label: 'Mitsubishi FX5U Instruction List (.fx5u.il.txt)',
          fileExtension: '.fx5u.il.txt',
          supported: true,
          experimental: true,
          officialSoftwareTested: false,
          description:
            'Step-numbered GX Works3 FX5U mnemonic reference covering all networks, series/parallel logic, edges, timers, counters, moves, math, compares, and shifts.',
          limitations: [
            'Reference mnemonic blueprint for manual ladder entry/step checking; GX Works3 does not import raw FX5U IL text files directly.',
          ],
        },
        {
          formatId: 'mitsubishi_st',
          classification: 'EXCHANGE_FORMAT',
          label: 'MELSEC iQ-F Structured Text Reference (.fx5u.st.txt)',
          fileExtension: '.fx5u.st.txt',
          supported: true,
          experimental: true,
          officialSoftwareTested: false,
          description:
            'Deterministic MELSEC iQ-F ST representation with unique R_TRIG/F_TRIG edge instances and unconditional TON/CTU blocks for GX Works3 ST POU pasting.',
          limitations: [
            'EXPERIMENTAL — Not verified inside GX Works3 F4 Convert.',
          ],
        }
      );
    } else if (selection.manufacturer === 'siemens') {
      options.push({
        formatId: 'siemens_scl',
        classification: 'EXCHANGE_FORMAT',
        label: 'Siemens TIA Portal External SCL Source (.scl)',
        fileExtension: '.scl',
        supported: true,
        experimental: true,
        officialSoftwareTested: false,
        description:
          'IEC 61131-3 External Source (.scl) importable via TIA Portal "External sources -> Generate blocks from source".',
        limitations: [
          'Compiles to an SCL Function Block in TIA Portal rather than graphical LAD network objects; call the generated FB from OB1.',
        ],
      });
    } else if (selection.manufacturer === 'rockwell') {
      options.push({
        formatId: 'rockwell_l5x',
        classification: 'EXCHANGE_FORMAT',
        label: 'Rockwell Studio 5000 L5X XML (.L5X)',
        fileExtension: '.L5X',
        supported: true,
        experimental: true,
        officialSoftwareTested: false,
        description:
          'Documented RSLogix5000Content XML v1.0 with Controller tags and RLL neutral-text rungs (XIC/XIO/OTE/OTL/OTU/TON/CTU/MOV/Math).',
        limitations: [
          'Covers RLL routines and base Controller tags; configure hardware I/O modules (Local:1:I / Local:2:O) inside Studio 5000 before import.',
        ],
      });
    } else if (selection.manufacturer === 'omron' || selection.manufacturer === 'schneider') {
      options.push(
        {
          formatId: 'plcopen_xml',
          classification: 'EXCHANGE_FORMAT',
          label:
            selection.manufacturer === 'schneider'
              ? 'PLCopen XML for EcoStruxure Machine Expert (.plcopen.xml)'
              : 'PLCopen XML for Sysmac Studio (.plcopen.xml)',
          fileExtension: '.plcopen.xml',
          supported: true,
          experimental: true,
          officialSoftwareTested: false,
          description: `IEC 61131-10 TC6 0201 exchange XML compatible with ${selection.engineeringSoftware} PLCopen import workflows.`,
          limitations: [
            `Software logic POU/variables only; physical I/O bus and EtherCAT/Modbus mappings must be assigned inside ${selection.engineeringSoftware}.`,
          ],
        },
        {
          formatId: 'iec_st',
          classification: 'EXCHANGE_FORMAT',
          label: 'IEC 61131-3 Structured Text Listing (.st.txt)',
          fileExtension: '.st.txt',
          supported: true,
          experimental: true,
          officialSoftwareTested: false,
          description: `Structured Text equivalent for reference or pasting into an ST POU inside ${selection.engineeringSoftware}.`,
          limitations: ['Reference IEC ST listing only.'],
        }
      );
    } else {
      options.push(
        {
          formatId: 'plcopen_xml',
          classification: 'EXCHANGE_FORMAT',
          label: 'IEC 61131-10 PLCopen XML (.plcopen.xml)',
          fileExtension: '.plcopen.xml',
          supported: true,
          experimental: true,
          officialSoftwareTested: false,
          description: 'Vendor-neutral IEC 61131-10 TC6 0201 ladder interchange XML.',
          limitations: ['Generic IEC subset; vendor I/O configuration is separate.'],
        },
        {
          formatId: 'iec_st',
          classification: 'EXCHANGE_FORMAT',
          label: 'IEC 61131-3 Structured Text (.st.txt)',
          fileExtension: '.st.txt',
          supported: true,
          experimental: true,
          officialSoftwareTested: false,
          description: 'Portable IEC 61131-3 Structured Text representation.',
          limitations: ['Reference text only.'],
        }
      );
    }

    // 3. Engineering Documentation (Clearly separate from PLC project/exchange formats)
    options.push(
      {
        formatId: 'generic_pdf_doc',
        classification: 'DOCUMENTATION',
        label: 'Ladder Diagram PDF Dossier (.pdf)',
        fileExtension: '.pdf',
        supported: true,
        officialSoftwareTested: false,
        description: 'Printable engineering package with CPU target, device table, rungs, and safety notices.',
        limitations: ['Documentation only — not an executable PLC project file.'],
      },
      {
        formatId: 'ladder_svg',
        classification: 'DOCUMENTATION',
        label: 'Ladder Diagram Vector SVG (.ladder.svg)',
        fileExtension: '.ladder.svg',
        supported: true,
        officialSoftwareTested: false,
        description: 'Multi-network vector ladder schematic rendered from the universal model.',
        limitations: ['Visual graphic only — not an executable PLC project file.'],
      },
      {
        formatId: 'generic_csv_io',
        classification: 'DOCUMENTATION',
        label: 'Device Assignment & I/O Table (.io.csv)',
        fileExtension: '.io.csv',
        supported: true,
        officialSoftwareTested: false,
        description: 'All addressed inputs, outputs, relays, timers, counters, registers, and rung references.',
        limitations: ['Documentation table only.'],
      },
      {
        formatId: 'generic_csv_symbols',
        classification: 'DOCUMENTATION',
        label: 'Symbol & Tag Report (.symbols.csv)',
        fileExtension: '.symbols.csv',
        supported: true,
        officialSoftwareTested: false,
        description: 'Spreadsheet-safe symbol/tag dictionary for design review.',
        limitations: ['Documentation table only.'],
      },
      {
        formatId: 'human_report',
        classification: 'DOCUMENTATION',
        label: `${selection.engineeringSoftware} Export Compatibility & Recreation Report (.report.txt)`,
        fileExtension: '.report.txt',
        supported: true,
        officialSoftwareTested: false,
        description: `Rung-by-rung logic summary, pre-export diagnostics, instruction compatibility, and ${selection.engineeringSoftware} import steps.`,
        limitations: ['Documentation guide only.'],
      },
      {
        formatId: 'generic_html_doc',
        classification: 'DOCUMENTATION',
        label: 'Printable HTML Engineering Report (.doc.html)',
        fileExtension: '.doc.html',
        supported: true,
        officialSoftwareTested: false,
        description: 'Standalone HTML dossier suitable for printing or browser Save-as-PDF.',
        limitations: ['Documentation artifact only.'],
      }
    );

    // 4. Internal Backups / Developer Menu
    options.push(
      {
        formatId: 'plcgenius_json',
        classification: 'INTERNAL_BACKUP',
        label: 'PLC GENIUS Project Archive (.plc.json)',
        fileExtension: '.plc.json',
        supported: true,
        officialSoftwareTested: false,
        description: 'Lossless internal backup & restore format for PLC GENIUS (Schema v2.0.0).',
        limitations: ['For backing up/reopening inside PLC GENIUS only — not opened by vendor PLC software.'],
      },
      {
        formatId: 'compat_json',
        classification: 'INTERNAL_BACKUP',
        label: 'Verification & Compatibility Record (.compat.json)',
        fileExtension: '.compat.json',
        supported: true,
        officialSoftwareTested: false,
        description: 'Structured JSON snapshot of pre-export checks and vendor compatibility metadata.',
        limitations: ['QA / developer inspection artifact only.'],
      }
    );

    return options;
  }
}

export const defaultExportFormatRegistry = new ExportFormatRegistry();
