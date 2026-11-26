import React, { useMemo, useRef, useState } from 'react';
import { SpecularButton } from '../../../../src/components/ui/MicroButtons.tsx';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FileJson,
  FileText,
  Printer,
  ShieldAlert,
  Table2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type { ManufacturerIdentifier, PLCProject } from '../../../shared-types/src/index.ts';
import {
  applyApprovedConversion,
  buildProjectConversionPreview,
  manufacturerRegistry,
} from '../../../../manufacturers/core/index.ts';
import {
  exportMitsubishiFX5UBundle,
  inspectAndImportMitsubishiFile,
  type FX5UCpuModel,
  type MitsubishiImportResult,
} from '../../../../manufacturers/mitsubishi/index.ts';
import {
  exportProjectFile,
  exportProjectToCsvIOList,
  exportProjectToCsvSymbolTable,
  exportProjectToHtmlDocumentation,
  generateConversionLossReport,
  importProjectFile,
  serializeProjectToPLCopenXml,
  validateUploadedFileSecurity,
  type ImportReport,
} from '../../../plc-import-export/src/index.ts';
import { useModalFocusTrap } from '../../../../src/utils/useModalFocusTrap.ts';

export interface Fx5uExportModalProps {
  project: PLCProject;
  documentVersion: string;
  onClose: () => void;
  onImportProject?: (project: PLCProject, summary: string) => void;
}

type ExportModalTab =
  | 'compatibility'
  | 'conversion'
  | 'il'
  | 'xml'
  | 'csv'
  | 'report'
  | 'json'
  | 'import';

function triggerDownload(
  fileName: string,
  payload: string | Uint8Array,
  mime = 'text/plain;charset=utf-8'
) {
  try {
    const blob =
      payload instanceof Uint8Array
        ? new Blob([payload.slice()], { type: mime })
        : new Blob([payload], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    // Ignore download errors in headless environments
  }
}

const triggerTextDownload = triggerDownload;

function printHtmlViaHiddenFrame(html: string): boolean {
  if (typeof document === 'undefined') return false;
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.srcdoc = html;
  document.body.appendChild(iframe);
  const cleanup = () => {
    window.setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1500);
  };
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      // Fallback handled by caller
    } finally {
      cleanup();
    }
  };
  return true;
}

export const Fx5uExportModal: React.FC<Fx5uExportModalProps> = ({
  project,
  documentVersion,
  onClose,
  onImportProject,
}) => {
  const [activeTab, setActiveTab] = useState<ExportModalTab>('compatibility');
  const [copiedTab, setCopiedTab] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const availableTargets = useMemo(
    () => manufacturerRegistry.listManufacturers().filter((m) => m.id !== project.manufacturer),
    [project.manufacturer]
  );
  const [targetMfg, setTargetMfg] = useState<ManufacturerIdentifier>(
    () => availableTargets[0]?.id ?? 'siemens'
  );
  const [allowManualWarnings, setAllowManualWarnings] = useState(false);

  const [importFileName, setImportFileName] = useState('reference_program.il.txt');
  const [importContent, setImportContent] = useState(
    'LD SM402\nMOV K100 D0\nLD X0\nOUT Y0\nEND'
  );
  const [importInspectResult, setImportInspectResult] = useState<MitsubishiImportResult | null>(
    null
  );
  const [universalImportReport, setUniversalImportReport] = useState<ImportReport | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(dialogRef, true, onClose);

  const bundle = useMemo(() => {
    const validCpuModels: FX5UCpuModel[] = [
      'FX5U-32MR/ES',
      'FX5U-32MT/ES',
      'FX5U-64MR/ES',
      'FX5U-80MR/ES',
      'FX5UC-32MT/D',
      'FX5U_SERIES',
    ];
    const targetCpu: FX5UCpuModel = validCpuModels.includes(project.plcModel as FX5UCpuModel)
      ? (project.plcModel as FX5UCpuModel)
      : 'FX5U-32MR/ES';
    return exportMitsubishiFX5UBundle(project, targetCpu, documentVersion);
  }, [project, documentVersion]);

  const plcopenXmlText = useMemo(() => serializeProjectToPLCopenXml(project), [project]);
  const csvIoText = useMemo(() => exportProjectToCsvIOList(project), [project]);
  const csvSymbolText = useMemo(() => exportProjectToCsvSymbolTable(project), [project]);
  const htmlDocText = useMemo(() => exportProjectToHtmlDocumentation(project, false), [project]);
  const printHtmlDocText = useMemo(() => exportProjectToHtmlDocumentation(project, true), [project]);

  const conversionData = useMemo(() => {
    const adapter =
      manufacturerRegistry.getAdapter(targetMfg) ?? manufacturerRegistry.listManufacturers()[0];
    if (!adapter) return null;
    const preview = buildProjectConversionPreview(project, adapter);
    const loss = generateConversionLossReport(project, adapter.id);
    const total =
      preview.compatibleElements.length +
      preview.convertedElements.length +
      preview.manualReviewElements.length +
      preview.unsupportedElements.length;
    const compatPercent =
      total === 0
        ? 100
        : Math.round(
            ((preview.compatibleElements.length + preview.convertedElements.length) / total) * 100
          );
    return {
      adapter,
      preview,
      lossReport: loss.report ?? null,
      compatPercent,
    };
  }, [project, targetMfg]);

  const safeBaseName =
    project.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'fx5u_project';

  const handleCopy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTab(label);
      window.setTimeout(() => setCopiedTab(null), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  const handleInspectImport = (overrideName?: string, overrideBody?: string) => {
    const fileName = overrideName ?? importFileName;
    const content = overrideBody ?? importContent;
    const security = validateUploadedFileSecurity({ fileName, content });
    if (!security.safe) {
      setImportInspectResult(null);
      setUniversalImportReport(importProjectFile({ fileName, content }));
      return;
    }

    const report = importProjectFile({ fileName, content });
    setUniversalImportReport(report);

    const lower = fileName.toLowerCase();
    if (lower.endsWith('.il') || lower.endsWith('.il.txt') || lower.endsWith('.txt') || lower.endsWith('.gx3')) {
      setImportInspectResult(inspectAndImportMitsubishiFile(fileName, content));
    } else {
      setImportInspectResult(null);
    }
  };

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      setImportContent(raw);
      handleInspectImport(file.name, raw);
    };
    reader.readAsText(file);
  };

  const report = bundle.compatibilityReport;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export, Compatibility & Cross-Manufacturer Conversion"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 sm:p-4"
    >
      <div
        ref={dialogRef}
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/[0.12] bg-[#10151F] text-[#E6ECF5] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0B0F17] px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] sm:px-5">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-white">
              Export, Compatibility &amp; Conversion
            </h2>
            <p className="truncate text-[11px] text-[#8F9BAE]">
              {report.projectName} · Target: {project.plcModel || report.targetCpuModel} · Software:{' '}
              {report.targetSoftware}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close FX5U Export Modal"
            onClick={onClose}
            className="rounded p-1.5 text-[#9AA6B8] hover:bg-[#1E2736] hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Honest GX Works3 Boundary Banner */}
        <div className="flex items-start gap-2.5 border-b border-amber-500/35 bg-[#1E1C17] px-4 py-2 text-[11px] text-amber-200 sm:px-5">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <span className="font-semibold text-amber-100">
              Native GX Works3 (.gx3) export is unsupported.
            </span>{' '}
            PLC GENIUS never fabricates proprietary .gx3 binaries and has not compiled this project
            in official Mitsubishi Electric GX Works3, Siemens TIA Portal, or Rockwell Studio 5000.
          </div>
        </div>

        {/* Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Export and Conversion Sections"
          className="flex flex-wrap items-center gap-1 border-b border-[#262D38] bg-[#13171F] px-4 py-2 text-xs sm:px-5"
        >
          {(
            [
              { id: 'compatibility', label: 'Compatibility', icon: AlertTriangle },
              { id: 'conversion', label: 'Convert Manufacturer', icon: ArrowRightLeft },
              { id: 'il', label: 'FX5U IL', icon: FileCode2 },
              { id: 'xml', label: 'PLCopen XML', icon: FileCode2 },
              { id: 'csv', label: 'CSV Tables', icon: Table2 },
              { id: 'report', label: 'Docs & PDF', icon: FileText },
              { id: 'json', label: 'Universal JSON', icon: FileJson },
              { id: 'import', label: 'Import File', icon: Upload },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={activeTab === t.id}
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  activeTab === t.id
                    ? 'bg-[#252D3B] text-white'
                    : 'text-[#8F9BAE] hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 text-blue-400" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-4 text-xs">
          {statusMessage && (
            <div className="mb-3 rounded border border-emerald-600/50 bg-emerald-950/40 px-3 py-1.5 text-[11px] text-emerald-200">
              {statusMessage}
            </div>
          )}

          {activeTab === 'compatibility' && (
            <div className="space-y-3">
              {/* Quantitative Summary Strip */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded border border-[#262D38] bg-[#12151B] px-3 py-2">
                  <div className="text-[10.5px] text-[#8F9BAE]">Validation Errors</div>
                  <div
                    className={`mt-0.5 font-mono text-base font-bold tabular-nums ${
                      report.validationSummary.errorCount > 0
                        ? 'text-red-400'
                        : 'text-emerald-400'
                    }`}
                  >
                    {report.validationSummary.errorCount}
                  </div>
                </div>
                <div className="rounded border border-[#262D38] bg-[#12151B] px-3 py-2">
                  <div className="text-[10.5px] text-[#8F9BAE]">Warnings</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-amber-300 tabular-nums">
                    {report.validationSummary.warningCount}
                  </div>
                </div>
                <div className="rounded border border-[#262D38] bg-[#12151B] px-3 py-2">
                  <div className="text-[10.5px] text-[#8F9BAE]">Unsupported Instructions</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-white tabular-nums">
                    {report.validationSummary.unsupportedInstructionCount}
                  </div>
                </div>
                <div className="rounded border border-[#262D38] bg-[#12151B] px-3 py-2">
                  <div className="text-[10.5px] text-[#8F9BAE]">Estimated IL Steps</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-blue-300 tabular-nums">
                    {bundle.ir.totalSteps}
                  </div>
                </div>
              </div>

              {/* Devices & Instructions Used */}
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                <div className="rounded border border-[#262D38] bg-[#12151B] px-3 py-2 space-y-1">
                  <div className="text-[11px] font-semibold text-white">
                    FX5U Device Families &amp; Special Relays Used
                  </div>
                  <div className="text-[11px] text-[#C2CBD8]">
                    Families:{' '}
                    <span className="font-mono text-blue-300">
                      {report.deviceFamiliesUsed.join(', ') || 'None'}
                    </span>
                    {' · '}Special:{' '}
                    <span className="font-mono text-amber-300">
                      {report.specialRelaysUsed.join(', ') || 'None'}
                    </span>
                  </div>
                </div>
                <div className="rounded border border-[#262D38] bg-[#12151B] px-3 py-2 space-y-1">
                  <div className="text-[11px] font-semibold text-white">
                    Verified Mnemonics Emitted
                  </div>
                  <div className="font-mono text-[11px] text-blue-300 leading-snug">
                    {report.supportedInstructionMnemonicsUsed.join(', ') || 'None'}
                  </div>
                </div>
              </div>

              {/* Format Capability Matrix */}
              <div>
                <h3 className="mb-1.5 text-xs font-semibold text-white">
                  Exchange Format Capabilities &amp; Limitations
                </h3>
                <div className="overflow-x-auto rounded border border-[#262D38]">
                  <table className="w-full border-collapse text-left text-[11px]">
                    <thead className="border-b border-[#262D38] bg-[#12151B] text-[10.5px] text-[#8F9BAE]">
                      <tr>
                        <th className="px-3 py-1.5">Format</th>
                        <th className="px-3 py-1.5">Status</th>
                        <th className="px-3 py-1.5">Vendor Verified</th>
                        <th className="px-3 py-1.5">Engineering Notes &amp; Limitations</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#222936]">
                      {report.formatCapabilities.map((cap) => (
                        <tr key={cap.formatId} className="bg-[#161A22]">
                          <td className="px-3 py-1.5 font-medium text-white whitespace-nowrap">
                            {cap.formatName}{' '}
                            <span className="font-mono text-[10px] text-[#8F9BAE]">
                              ({cap.fileExtension})
                            </span>
                          </td>
                          <td className="px-3 py-1.5 whitespace-nowrap">
                            {cap.supportLevel === 'SUPPORTED' ? (
                              <span className="inline-flex items-center gap-1 text-emerald-300">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Supported
                              </span>
                            ) : cap.supportLevel === 'PARTIAL_REFERENCE_ONLY' ? (
                              <span className="inline-flex items-center gap-1 text-amber-300">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                Partial / Reference
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-red-300">
                                <XCircle className="h-3.5 w-3.5" />
                                Unsupported (.gx3)
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-1.5 font-mono text-[11px] text-[#9AA6B8]">
                            No
                          </td>
                          <td className="px-3 py-1.5 text-[#C2CBD8] leading-snug">
                            <div>{cap.summary}</div>
                            {cap.limitations[0] && (
                              <div className="mt-0.5 text-[10px] text-[#8F9BAE]">
                                Limitation: {cap.limitations[0]}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'conversion' && conversionData && (
            <div className="space-y-3" data-testid="fx5u-conversion-preview">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#262D38] bg-[#12151B] p-3">
                <div>
                  <div className="text-[10.5px] text-[#8F9BAE]">Source Project</div>
                  <div className="font-semibold text-white">
                    {project.manufacturer.toUpperCase()} ({project.plcModel})
                  </div>
                </div>
                <label className="flex items-center gap-2 text-[11px] text-[#C2CBD8]">
                  <span>Target Manufacturer:</span>
                  <select
                    aria-label="Target conversion manufacturer"
                    value={targetMfg}
                    onChange={(e) => {
                      setTargetMfg(e.target.value as ManufacturerIdentifier);
                      setAllowManualWarnings(false);
                    }}
                    className="rounded border border-[#2E3744] bg-[#181C24] px-2.5 py-1 text-xs text-white"
                  >
                    {manufacturerRegistry.listManufacturers().map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} — {m.families[0]?.models[0]?.id ?? m.shortName}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2 text-center font-mono sm:grid-cols-4">
                <div className="rounded border border-[#262D38] bg-[#12151B] p-2">
                  <div className="text-[10px] text-[#8F9BAE]">COMPATIBILITY</div>
                  <div className="text-base font-bold text-blue-300">
                    {conversionData.compatPercent}%
                  </div>
                </div>
                <div className="rounded border border-[#262D38] bg-[#12151B] p-2">
                  <div className="text-[10px] text-[#8F9BAE]">CONVERTED</div>
                  <div className="text-base font-bold text-emerald-300">
                    {conversionData.preview.convertedElements.length +
                      conversionData.preview.compatibleElements.length}
                  </div>
                </div>
                <div className="rounded border border-[#262D38] bg-[#12151B] p-2">
                  <div className="text-[10px] text-[#8F9BAE]">MANUAL REVIEW</div>
                  <div className="text-base font-bold text-amber-300">
                    {conversionData.preview.manualReviewElements.length}
                  </div>
                </div>
                <div className="rounded border border-[#262D38] bg-[#12151B] p-2">
                  <div className="text-[10px] text-[#8F9BAE]">UNSUPPORTED</div>
                  <div className="text-base font-bold text-red-300">
                    {conversionData.preview.unsupportedElements.length}
                  </div>
                </div>
              </div>

              {conversionData.preview.addressMapping.length > 0 && (
                <div className="overflow-hidden rounded border border-[#262D38] bg-[#12151B]">
                  <div className="border-b border-[#262D38] px-3 py-1.5 font-semibold text-white">
                    Address Conversion Mapping ({conversionData.adapter.name})
                  </div>
                  <div className="max-h-40 overflow-y-auto divide-y divide-[#202631] font-mono text-[11px]">
                    {conversionData.preview.addressMapping.map((m, idx) => (
                      <div key={idx} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
                        <span className="text-[#C2CBD8]">{m.sourceAddress}</span>
                        <span className="text-[#7C889C]">→</span>
                        <span className="font-semibold text-blue-300">{m.targetAddress}</span>
                        <span className="text-[10px] text-[#8F9BAE]">{m.note}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(conversionData.lossReport?.losses.length ?? 0) > 0 && (
                <div className="rounded border border-amber-700/50 bg-amber-950/30 p-3 space-y-1 text-[11px] text-amber-200">
                  <div className="font-semibold">Conversion Loss Report</div>
                  {conversionData.lossReport?.losses.map((l, i) => (
                    <div key={i}>
                      • [{l.severity.toUpperCase()}] {l.source} → {l.target}: {l.explanation}
                    </div>
                  ))}
                </div>
              )}

              {onImportProject && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#262D38] bg-[#12151B] px-3 py-2.5">
                  <label className="flex items-center gap-2 text-[11px] text-[#D7DEE8]">
                    <input
                      type="checkbox"
                      checked={allowManualWarnings}
                      onChange={(e) => setAllowManualWarnings(e.target.checked)}
                    />
                    Acknowledge manual-review conversion notes before applying
                  </label>
                  <button
                    type="button"
                    disabled={
                      !conversionData.preview.canApply ||
                      (conversionData.preview.manualReviewElements.length > 0 && !allowManualWarnings)
                    }
                    onClick={() => {
                      const applied = applyApprovedConversion(conversionData.preview, {
                        allowManualReviewWarnings: allowManualWarnings,
                      });
                      if (applied.ok && applied.project) {
                        onImportProject(
                          applied.project,
                          `Converted to ${conversionData.adapter.name} (${conversionData.preview.targetModel})`
                        );
                        onClose();
                      }
                    }}
                    className="rounded bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
                  >
                    Apply Conversion to Editor
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'il' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#9AA6B8]">
                  Mitsubishi FX5U reference Instruction List ({bundle.ir.steps.length} statements,{' '}
                  {bundle.ir.totalSteps} estimated steps)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy('il', bundle.instructionListText)}
                    className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#212733] px-2.5 py-1 text-[11px] text-white hover:border-blue-500"
                  >
                    {copiedTab === 'il' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedTab === 'il' ? 'Copied' : 'Copy IL'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerTextDownload(`${safeBaseName}.il.txt`, bundle.instructionListText);
                      setStatusMessage(`Exported ${safeBaseName}.il.txt`);
                    }}
                    className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download .il.txt
                  </button>
                </div>
              </div>
              <pre className="max-h-96 overflow-auto rounded border border-[#262D38] bg-[#0F1218] p-3.5 font-mono text-[11px] leading-relaxed text-[#D7DEE8]">
                {bundle.instructionListText}
              </pre>
            </div>
          )}

          {activeTab === 'xml' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#9AA6B8]">
                  PLCopen TC6 XML v2.01 Interchange Subset (generic vendor-neutral exchange)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy('xml', plcopenXmlText)}
                    className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#212733] px-2.5 py-1 text-[11px] text-white hover:border-blue-500"
                  >
                    {copiedTab === 'xml' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedTab === 'xml' ? 'Copied' : 'Copy XML'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerTextDownload(`${safeBaseName}.plcopen.xml`, plcopenXmlText, 'application/xml;charset=utf-8');
                      setStatusMessage(`Exported ${safeBaseName}.plcopen.xml`);
                    }}
                    className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download .plcopen.xml
                  </button>
                </div>
              </div>
              <pre className="max-h-96 overflow-auto rounded border border-[#262D38] bg-[#0F1218] p-3.5 font-mono text-[11px] leading-relaxed text-[#D7DEE8]">
                {plcopenXmlText}
              </pre>
            </div>
          )}

          {activeTab === 'csv' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#9AA6B8]">
                  I/O Address List &amp; Symbol Table CSV Exports
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      triggerTextDownload(`${safeBaseName}.io.csv`, csvIoText, 'text/csv;charset=utf-8');
                      setStatusMessage(`Exported ${safeBaseName}.io.csv`);
                    }}
                    className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download I/O CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerTextDownload(`${safeBaseName}.symbols.csv`, csvSymbolText, 'text/csv;charset=utf-8');
                      setStatusMessage(`Exported ${safeBaseName}.symbols.csv`);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#212733] px-2.5 py-1 text-[11px] font-semibold text-white hover:border-blue-500"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Symbols CSV
                  </button>
                </div>
              </div>
              <pre className="max-h-48 overflow-auto rounded border border-[#262D38] bg-[#0F1218] p-3 font-mono text-[11px] text-[#D7DEE8]">
                {csvIoText}
              </pre>
              <pre className="max-h-48 overflow-auto rounded border border-[#262D38] bg-[#0F1218] p-3 font-mono text-[11px] text-[#D7DEE8]">
                {csvSymbolText}
              </pre>
            </div>
          )}

          {activeTab === 'report' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#9AA6B8]">
                  Human-Readable Engineering Report, HTML Package &amp; Printable PDF
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy('report', bundle.humanReadableReport)}
                    className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#212733] px-2.5 py-1 text-[11px] text-white hover:border-blue-500"
                  >
                    {copiedTab === 'report' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedTab === 'report' ? 'Copied' : 'Copy Text'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerTextDownload(`${safeBaseName}.report.txt`, bundle.humanReadableReport);
                      setStatusMessage(`Exported ${safeBaseName}.report.txt`);
                    }}
                    className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    .report.txt
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerTextDownload(`${safeBaseName}.doc.html`, htmlDocText, 'text/html;charset=utf-8');
                      setStatusMessage(`Exported ${safeBaseName}.doc.html`);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#212733] px-2.5 py-1 text-[11px] text-white hover:border-blue-500"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download .doc.html
                  </button>
                  <SpecularButton
                    variant="emerald"
                    size="xs"
                    onClick={() => {
                      const res = exportProjectFile({ project, format: 'generic_pdf_doc' });
                      if (res.ok && res.artifact) {
                        triggerDownload(
                          res.artifact.fileName,
                          res.artifact.binaryBytes ?? res.artifact.content,
                          res.artifact.mimeType
                        );
                        setStatusMessage(`Exported ${res.artifact.fileName}`);
                      }
                    }}
                    className="font-semibold"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download PDF (.pdf)
                  </SpecularButton>
                  <SpecularButton
                    variant="primary"
                    size="xs"
                    onClick={() => {
                      if (!printHtmlViaHiddenFrame(printHtmlDocText)) {
                        triggerDownload(`${safeBaseName}_print_pdf.html`, printHtmlDocText, 'text/html');
                      }
                      setStatusMessage('Triggered browser Print / Save-as-PDF documentation frame.');
                    }}
                    className="font-semibold"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print / Save PDF
                  </SpecularButton>
                </div>
              </div>
              <pre className="max-h-96 overflow-auto rounded-md border border-white/[0.08] bg-[#0B0F17] p-3.5 font-mono text-[11px] leading-relaxed text-[#D7DEE8]">
                {bundle.humanReadableReport}
              </pre>
            </div>
          )}

          {activeTab === 'json' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#9AA6B8]">
                  Universal Ladder Project JSON (Schema v2.0.0 with checksum &amp; metadata)
                </span>
                <div className="flex items-center gap-2">
                  <SpecularButton
                    variant="surface"
                    size="xs"
                    onClick={() => void handleCopy('json', bundle.jsonExport)}
                    className="font-medium"
                  >
                    {copiedTab === 'json' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedTab === 'json' ? 'Copied' : 'Copy JSON'}
                  </SpecularButton>
                  <SpecularButton
                    variant="primary"
                    size="xs"
                    onClick={() => {
                      triggerTextDownload(
                        `${safeBaseName}.plc.json`,
                        bundle.jsonExport,
                        'application/json;charset=utf-8'
                      );
                      setStatusMessage(`Exported ${safeBaseName}.plc.json`);
                    }}
                    className="font-semibold"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download .plc.json
                  </SpecularButton>
                </div>
              </div>
              <pre className="max-h-96 overflow-auto rounded border border-[#262D38] bg-[#0F1218] p-3.5 font-mono text-[11px] leading-relaxed text-[#D7DEE8]">
                {bundle.jsonExport}
              </pre>
            </div>
          )}

          {activeTab === 'import' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11.5px] text-[#B8C4D4]">
                  Inspect and import FX5U Instruction List (.il.txt), PLCopen XML (.xml), Rockwell
                  L5X (.l5x), or PLC GENIUS JSON (.plc.json). Proprietary binaries (.gx3/.ap18/.acd)
                  are explicitly rejected.
                </p>
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,.xml,.il,.txt,.l5x,.gx3,.ap18,.acd,.smc2"
                    onChange={handleUploadFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded border border-[#2E3744] bg-[#212733] px-3 py-1.5 text-[11px] font-medium text-white hover:border-blue-500"
                  >
                    <Upload className="h-3.5 w-3.5 text-blue-400" />
                    Choose Local File
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="sm:col-span-2 block space-y-1">
                  <span className="text-[11px] text-[#9AA6B8]">Source File Name</span>
                  <input
                    type="text"
                    value={importFileName}
                    onChange={(e) => setImportFileName(e.target.value)}
                    className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2.5 py-1.5 font-mono text-xs text-white focus:border-blue-500 focus:outline-none"
                  />
                </label>
                <div className="flex items-end">
                  <SpecularButton
                    variant="primary"
                    size="sm"
                    onClick={() => handleInspectImport()}
                    className="w-full font-semibold"
                  >
                    Inspect &amp; Parse
                  </SpecularButton>
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] text-[#9AA6B8]">File Contents (IL, XML, L5X, or JSON)</span>
                <textarea
                  rows={6}
                  value={importContent}
                  onChange={(e) => setImportContent(e.target.value)}
                  className="w-full rounded-md border border-white/[0.1] bg-[#0B0F17] px-3 py-2 font-mono text-[11px] text-white focus:border-blue-500 focus:outline-none"
                />
              </label>

              {universalImportReport && (
                <div className="rounded-md border border-white/[0.08] bg-[#141B26] p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-white">
                      Detected Format:{' '}
                      <span className="font-mono text-blue-300">
                        {universalImportReport.detection.format}
                      </span>{' '}
                      · Manufacturer:{' '}
                      <span className="font-mono text-emerald-300">
                        {universalImportReport.detection.manufacturer}
                      </span>
                    </div>
                    {(universalImportReport.ok || importInspectResult?.ok) &&
                      (universalImportReport.project || importInspectResult?.project) &&
                      onImportProject && (
                        <SpecularButton
                          variant="emerald"
                          size="xs"
                          onClick={() => {
                            const proj = importInspectResult?.project ?? universalImportReport.project;
                            if (proj) {
                              onImportProject(
                                proj,
                                importInspectResult?.summary ?? universalImportReport.honestyNotice
                              );
                              onClose();
                            }
                          }}
                          className="font-semibold"
                        >
                          Load into Editor
                        </SpecularButton>
                      )}
                  </div>
                  <div className="text-[11px] text-[#C2CBD8]">
                    {universalImportReport.honestyNotice}
                  </div>
                  {universalImportReport.errors.map((err, i) => (
                    <div key={`err-${i}`} className="text-[11px] text-red-300">
                      [ERROR] {err}
                    </div>
                  ))}
                  {universalImportReport.warnings.map((w, i) => (
                    <div key={`warn-${i}`} className="text-[11px] text-amber-200">
                      [WARN] {w}
                    </div>
                  ))}
                  {importInspectResult?.diagnostics.map((d, i) => (
                    <div
                      key={`diag-${i}`}
                      className={`text-[11px] ${
                        d.severity === 'error'
                          ? 'text-red-300'
                          : d.severity === 'warning'
                            ? 'text-amber-200'
                            : 'text-blue-200'
                      }`}
                    >
                      [{d.code}] {d.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
