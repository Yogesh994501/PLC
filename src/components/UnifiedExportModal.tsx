import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  FileCode2,
  FileText,
  Printer,
  ShieldAlert,
  Table2,
  Upload,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ManufacturerIdentifier,
  PLCProject,
} from '../../packages/shared-types/src/index';
import {
  applyApprovedConversion,
  buildProjectConversionPreview,
  manufacturerRegistry,
} from '../../manufacturers/core/index';
import {
  buildVendorImportInstructions,
  defaultExportManager,
  evaluateExportCompatibility,
  exportProjectFile,
  generateConversionLossReport,
  importProjectFile,
  listExportFormatsForTarget,
  resolveDefaultTargetSelection,
  sanitizeSvgForExport,
  type ExportFormatOption,
  type ImportReport,
  type ProjectFormatId,
  type TargetExportSelection,
} from '../../packages/plc-import-export/src/index';
import { useModalFocusTrap } from '../utils/useModalFocusTrap';
import { SpecularButton, SquishSwitch } from './ui/MicroButtons';

export interface UnifiedExportModalProps {
  project: PLCProject;
  documentVersion?: string;
  initialTab?: 'export' | 'compatibility' | 'conversion' | 'import' | 'advanced';
  svgElement?: SVGSVGElement | null;
  onClose: () => void;
  onApplyConvertedProject?: (project: PLCProject, summary: string) => void;
  onImportProject?: (project: PLCProject, summary: string) => void;
}

type ModalTab = 'export' | 'compatibility' | 'conversion' | 'import' | 'advanced';

export function triggerDownload(
  filename: string,
  content: string | Uint8Array,
  mime = 'text/plain;charset=utf-8'
) {
  try {
    const payload =
      content instanceof Uint8Array
        ? new Blob([content.slice()], { type: mime })
        : new Blob([content], { type: mime });
    const url = URL.createObjectURL(payload);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    // Ignore downloads cleanly in headless/restricted environments
  }
}

export function printHtmlSafely(html: string): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-same-origin allow-modals');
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
        // Fallback handled gracefully
      } finally {
        cleanup();
      }
    };
    return true;
  } catch {
    return false;
  }
}

export const UnifiedExportModal: React.FC<UnifiedExportModalProps> = ({
  project,
  initialTab = 'export',
  svgElement = null,
  onClose,
  onApplyConvertedProject,
  onImportProject,
}) => {
  const [activeTab, setActiveTab] = useState<ModalTab>(initialTab);
  const [confirmedSafety, setConfirmedSafety] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [previewFormat, setPreviewFormat] = useState<ProjectFormatId | null>(null);
  const [copiedPreview, setCopiedPreview] = useState(false);

  const [targetSelection, setTargetSelection] = useState<TargetExportSelection>(() =>
    resolveDefaultTargetSelection(project)
  );

  const selectableManufacturers = useMemo(
    () => manufacturerRegistry.listManufacturers().filter((m) => m.families.length > 0),
    []
  );

  const activeAdapter = useMemo(
    () =>
      manufacturerRegistry.getAdapter(targetSelection.manufacturer) ?? selectableManufacturers[0],
    [targetSelection.manufacturer, selectableManufacturers]
  );

  const activeFamily = useMemo(
    () =>
      activeAdapter?.families.find((f) => f.id === targetSelection.familyId) ??
      activeAdapter?.families[0],
    [activeAdapter, targetSelection.familyId]
  );

  const activeModel = useMemo(
    () =>
      activeFamily?.models.find((m) => m.id === targetSelection.cpuModel) ??
      activeFamily?.models[0],
    [activeFamily, targetSelection.cpuModel]
  );

  const formatOptions = useMemo(
    () => listExportFormatsForTarget(targetSelection),
    [targetSelection]
  );

  const nativeOptions = useMemo(
    () => formatOptions.filter((f) => f.classification === 'NATIVE_PROJECT'),
    [formatOptions]
  );
  const exchangeOptions = useMemo(
    () => formatOptions.filter((f) => f.classification === 'EXCHANGE_FORMAT'),
    [formatOptions]
  );
  const docOptions = useMemo(
    () => formatOptions.filter((f) => f.classification === 'DOCUMENTATION'),
    [formatOptions]
  );
  const backupOptions = useMemo(
    () => formatOptions.filter((f) => f.classification === 'INTERNAL_BACKUP'),
    [formatOptions]
  );

  const [selectedCompatFormat, setSelectedCompatFormat] = useState<ProjectFormatId>(() => {
    const def = resolveDefaultTargetSelection(project);
    if (def.manufacturer === 'mitsubishi') return 'gx3_iec61131_xml';
    const firstEx = listExportFormatsForTarget(def).find(
      (f) => f.classification === 'EXCHANGE_FORMAT'
    );
    return firstEx?.formatId ?? 'plcopen_xml';
  });
  const [selectedExportFormat, setSelectedExportFormat] = useState<ProjectFormatId>(() => {
    const def = resolveDefaultTargetSelection(project);
    if (def.manufacturer === 'mitsubishi') return 'gx3_iec61131_xml';
    const firstEx = listExportFormatsForTarget(def).find(
      (f) => f.classification === 'EXCHANGE_FORMAT'
    );
    return firstEx?.formatId ?? 'plcopen_xml';
  });
  const [validationSnapshot, setValidationSnapshot] = useState<{
    checkedAt: string;
    formatId: ProjectFormatId;
    canExport: boolean;
    errorCount: number;
    warningCount: number;
  } | null>(null);

  const activeCompatFormat: ProjectFormatId = useMemo(() => {
    if (formatOptions.some((o) => o.formatId === selectedCompatFormat)) {
      return selectedCompatFormat;
    }
    return exchangeOptions[0]?.formatId ?? docOptions[0]?.formatId ?? 'plcopen_xml';
  }, [formatOptions, selectedCompatFormat, exchangeOptions, docOptions]);

  const activeExportFormat: ProjectFormatId = useMemo(() => {
    if (formatOptions.some((o) => o.formatId === selectedExportFormat)) {
      return selectedExportFormat;
    }
    return (
      exchangeOptions.find((o) => o.formatId === 'gx3_iec61131_xml')?.formatId ??
      exchangeOptions[0]?.formatId ??
      docOptions[0]?.formatId ??
      'plcopen_xml'
    );
  }, [formatOptions, selectedExportFormat, exchangeOptions, docOptions]);

  const selectedExportOption = useMemo(
    () =>
      formatOptions.find((o) => o.formatId === activeExportFormat) ??
      exchangeOptions[0] ??
      docOptions[0] ??
      null,
    [formatOptions, activeExportFormat, exchangeOptions, docOptions]
  );

  const exportPreview = useMemo(
    () => defaultExportManager.checker.summarize(project, targetSelection, activeExportFormat),
    [project, targetSelection, activeExportFormat]
  );

  const compatibilityReport = useMemo(
    () => evaluateExportCompatibility(project, targetSelection, activeCompatFormat),
    [project, targetSelection, activeCompatFormat]
  );

  const serializedSvg = useMemo(() => {
    if (!svgElement) return undefined;
    return sanitizeSvgForExport(new XMLSerializer().serializeToString(svgElement));
  }, [svgElement]);

  const previewArtifact = useMemo(() => {
    if (!previewFormat) return null;
    return exportProjectFile({
      project,
      format: previewFormat,
      targetSelection,
      svgMarkup: serializedSvg,
    });
  }, [project, previewFormat, targetSelection, serializedSvg]);

  // Conversion preview state
  const [convTargetMfg, setConvTargetMfg] = useState<ManufacturerIdentifier>(
    project.manufacturer === 'mitsubishi' ? 'siemens' : 'mitsubishi'
  );
  const [allowManualWarnings, setAllowManualWarnings] = useState(false);

  const conversionData = useMemo(() => {
    const convAdapter =
      manufacturerRegistry.getAdapter(convTargetMfg) ??
      manufacturerRegistry.listManufacturers()[0];
    if (!convAdapter) return null;
    const preview = buildProjectConversionPreview(project, convAdapter);
    const loss = generateConversionLossReport(project, convAdapter.id);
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
      adapter: convAdapter,
      preview,
      lossReport: loss.report ?? null,
      compatPercent,
    };
  }, [project, convTargetMfg]);

  // Import inspection state
  const [importFileName, setImportFileName] = useState('reference_program.il.txt');
  const [importContent, setImportContent] = useState('LD SM402\nMOV K100 D0\nLD X0\nOUT Y0\nEND');
  const [importReport, setImportReport] = useState<ImportReport | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(dialogRef, true, onClose);

  const handleManufacturerSelect = (mfgId: ManufacturerIdentifier) => {
    const adapter = manufacturerRegistry.getAdapter(mfgId);
    const fam = adapter?.families[0];
    const mod = fam?.models[0];
    const fw = mod?.defaultFirmware ?? mod?.firmwareVersions[0]?.version ?? '1.0';
    const nextSel: TargetExportSelection = {
      manufacturer: mfgId,
      familyId: fam?.id ?? 'generic',
      cpuModel: mod?.id ?? 'Generic',
      firmwareVersion: fw,
      engineeringSoftware: fam?.engineeringSoftware ?? adapter?.engineeringSoftware ?? 'IEC IDE',
    };
    setTargetSelection(nextSel);
    const nextFmt =
      mfgId === 'mitsubishi'
        ? 'gx3_iec61131_xml'
        : listExportFormatsForTarget(nextSel).find((f) => f.classification === 'EXCHANGE_FORMAT')
            ?.formatId;
    if (nextFmt) {
      setSelectedCompatFormat(nextFmt);
      setSelectedExportFormat(nextFmt);
    }
    setValidationSnapshot(null);
    setPreviewFormat(null);
    setErrorBanner(null);
  };

  const handleFamilySelect = (familyId: string) => {
    const fam = activeAdapter?.families.find((f) => f.id === familyId);
    const mod = fam?.models[0];
    setTargetSelection((prev) => ({
      ...prev,
      familyId: fam?.id ?? familyId,
      cpuModel: mod?.id ?? prev.cpuModel,
      firmwareVersion: mod?.defaultFirmware ?? prev.firmwareVersion,
      engineeringSoftware: fam?.engineeringSoftware ?? prev.engineeringSoftware,
    }));
    setPreviewFormat(null);
  };

  const handleCpuSelect = (cpuModel: string) => {
    const mod = activeFamily?.models.find((m) => m.id === cpuModel);
    setTargetSelection((prev) => ({
      ...prev,
      cpuModel,
      firmwareVersion: mod?.defaultFirmware ?? mod?.firmwareVersions[0]?.version ?? prev.firmwareVersion,
    }));
  };

  const handleDownloadOption = (opt: ExportFormatOption) => {
    setErrorBanner(null);
    if (!opt.supported) {
      setErrorBanner(
        `${opt.label} is unsupported because native vendor binary containers are not fabricated. Follow the vendor recreation steps or export a supported format instead.`
      );
      return;
    }
    if (opt.classification !== 'DOCUMENTATION' && !confirmedSafety) {
      setErrorBanner(
        `Confirm the engineering safety review checkbox above before exporting PLC project or exchange files for ${targetSelection.engineeringSoftware}.`
      );
      return;
    }

    const res = exportProjectFile({
      project,
      format: opt.formatId,
      targetSelection,
      svgMarkup: serializedSvg,
    });

    if (!res.ok || !res.artifact) {
      setErrorBanner(res.errors[0] || res.honestyNotice || 'Export blocked by compatibility checks.');
      return;
    }

    triggerDownload(
      res.artifact.fileName,
      res.artifact.binaryBytes ?? res.artifact.content,
      res.artifact.mimeType
    );
    setStatusMessage(
      `Exported ${res.artifact.fileName} (${opt.label}) — Official software verified: NO.`
    );
  };

  const handlePrintHtml = () => {
    setErrorBanner(null);
    const htmlRes = exportProjectFile({
      project,
      format: 'generic_html_doc',
      targetSelection,
    });
    if (!htmlRes.ok || !htmlRes.artifact) return;
    if (!printHtmlSafely(htmlRes.artifact.content)) {
      triggerDownload(htmlRes.artifact.fileName, htmlRes.artifact.content, 'text/html');
    }
    setStatusMessage('Opened printable ladder engineering documentation frame.');
  };

  const handleConvertToSelectedTarget = () => {
    if (!onApplyConvertedProject) {
      setConvTargetMfg(targetSelection.manufacturer);
      setActiveTab('conversion');
      return;
    }
    const conv = manufacturerRegistry.previewConversion(project, targetSelection.manufacturer, {
      targetFamilyId: targetSelection.familyId,
      targetCpuModel: targetSelection.cpuModel,
      targetFirmware: targetSelection.firmwareVersion,
    });
    if (!conv.ok || !conv.preview) {
      setErrorBanner(conv.error || 'Unable to prepare conversion for selected target.');
      return;
    }
    const applied = applyApprovedConversion(conv.preview, { allowManualReviewWarnings: true });
    if (!applied.ok || !applied.project) {
      setErrorBanner(applied.error || 'Conversion failed.');
      return;
    }
    onApplyConvertedProject(
      applied.project,
      `Converted project to ${targetSelection.manufacturer.toUpperCase()} (${targetSelection.cpuModel})`
    );
    setStatusMessage(
      `Converted project to ${targetSelection.manufacturer.toUpperCase()} ${targetSelection.cpuModel}. Re-checking compatibility now.`
    );
    setErrorBanner(null);
  };

  const handleCopyPreview = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPreview(true);
      window.setTimeout(() => setCopiedPreview(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleValidateBeforeExport = () => {
    setErrorBanner(null);
    const result = defaultExportManager.previewExport(
      project,
      targetSelection,
      activeExportFormat
    );
    const compat = result.compatibility;
    setValidationSnapshot({
      checkedAt: new Date().toLocaleTimeString([], { hour12: false }),
      formatId: activeExportFormat,
      canExport: compat.canExport,
      errorCount: compat.errorCount,
      warningCount: compat.warningCount,
    });
    if (!compat.canExport) {
      setErrorBanner(
        compat.errors[0]?.message ||
          `Pre-export validation found ${compat.errorCount} blocking issue(s) for ${targetSelection.cpuModel}.`
      );
      setStatusMessage(null);
      return;
    }
    setStatusMessage(
      `Validation PASSED for ${targetSelection.cpuModel} (${selectedExportOption?.label ?? activeExportFormat}): ${compat.errorCount} error(s), ${compat.warningCount} warning(s). Official IDE verified: NO.`
    );
  };

  const handlePreviewSelectedFormat = () => {
    setErrorBanner(null);
    setPreviewFormat((prev) => (prev === activeExportFormat ? null : activeExportFormat));
  };

  const handleInspectImport = (overrideName?: string, overrideBody?: string | Uint8Array) => {
    const fileName = overrideName ?? importFileName;
    const content = overrideBody ?? importContent;
    setImportReport(importProjectFile({ fileName, content }));
  };

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        const bytes = new Uint8Array(reader.result);
        const textPreview =
          bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe
            ? new TextDecoder('utf-16le', { fatal: false }).decode(bytes.subarray(2))
            : new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        setImportContent(textPreview);
        handleInspectImport(file.name, bytes);
        return;
      }
      const raw = typeof reader.result === 'string' ? reader.result : '';
      setImportContent(raw);
      handleInspectImport(file.name, raw);
    };
    reader.readAsArrayBuffer(file);
  };

  const vendorSteps = useMemo(
    () => buildVendorImportInstructions(targetSelection, activeCompatFormat),
    [targetSelection, activeCompatFormat]
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="unified-export-modal-title"
      data-testid="unified-export-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/[0.12] bg-[#10151F] text-[#E6ECF5] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0B0F17] px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 id="unified-export-modal-title" className="truncate text-sm font-bold text-white">
              {targetSelection.manufacturer === 'mitsubishi'
                ? 'MITSUBISHI FX5U — EXPORT CENTER'
                : 'PLC Project Export, Verification & Conversion'}
            </h2>
            <p className="truncate text-[11px] text-[#8F9BAE]">
              Project: <span className="text-white font-medium">{project.name}</span> · Target:{' '}
              <span className="font-mono text-blue-300">
                {targetSelection.manufacturer.toUpperCase()} {targetSelection.cpuModel}
              </span>{' '}
              ({targetSelection.engineeringSoftware})
            </p>
          </div>
          <button
            type="button"
            data-testid="close-export-modal-btn"
            aria-label="Close export dialog"
            onClick={onClose}
            className="rounded p-1.5 text-[#9AA6B8] hover:bg-[#1E2736] hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Cascading Target PLC Selector Bar */}
        <div className="grid grid-cols-1 gap-2 border-b border-white/[0.08] bg-[#141B26] px-4 py-2.5 text-[11px] sm:grid-cols-2 lg:grid-cols-5 sm:px-5">
          <label className="space-y-1">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#8F9BAE]">
              1. Manufacturer
            </span>
            <select
              data-testid="export-target-manufacturer"
              aria-label="Target PLC Manufacturer"
              value={targetSelection.manufacturer}
              onChange={(e) => handleManufacturerSelect(e.target.value as ManufacturerIdentifier)}
              className="w-full rounded border border-[#2F3947] bg-[#0B0F17] px-2 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
            >
              {selectableManufacturers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#8F9BAE]">
              2. PLC Family
            </span>
            <select
              data-testid="export-target-family"
              aria-label="Target PLC Family"
              value={activeFamily?.id ?? ''}
              onChange={(e) => handleFamilySelect(e.target.value)}
              className="w-full rounded border border-[#2F3947] bg-[#0B0F17] px-2 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
            >
              {(activeAdapter?.families ?? []).map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#8F9BAE]">
              3. CPU Model
            </span>
            <select
              data-testid="export-target-cpu"
              aria-label="Target CPU Model"
              value={activeModel?.id ?? targetSelection.cpuModel}
              onChange={(e) => handleCpuSelect(e.target.value)}
              className="w-full rounded border border-[#2F3947] bg-[#0B0F17] px-2 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
            >
              {(activeFamily?.models ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#8F9BAE]">
              4. Firmware
            </span>
            <select
              data-testid="export-target-firmware"
              aria-label="Target Firmware Version"
              value={targetSelection.firmwareVersion}
              onChange={(e) =>
                setTargetSelection((prev) => ({ ...prev, firmwareVersion: e.target.value }))
              }
              className="w-full rounded border border-[#2F3947] bg-[#0B0F17] px-2 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
            >
              {(activeModel?.firmwareVersions.length
                ? activeModel.firmwareVersions
                : [{ version: targetSelection.firmwareVersion, releaseNotes: '', supportedFeatures: [], limitations: [] }]
              ).map((fw) => (
                <option key={fw.version} value={fw.version}>
                  {fw.version}
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-1">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#8F9BAE]">
              5. Engineering IDE
            </span>
            <div className="flex h-[30px] items-center rounded border border-blue-500/30 bg-blue-950/25 px-2.5 font-mono text-[11px] font-semibold text-blue-300 truncate">
              {targetSelection.engineeringSoftware}
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Export Sections"
          className="flex flex-wrap items-center gap-1 border-b border-white/[0.08] bg-[#10151F] px-4 py-1.5 text-xs sm:px-5"
        >
          {(
            [
              { id: 'export', label: 'PLC Project Export', icon: Download },
              { id: 'compatibility', label: 'Compatibility Report', icon: AlertTriangle },
              { id: 'conversion', label: 'Convert Manufacturer', icon: ArrowRightLeft },
              { id: 'import', label: 'Import File', icon: Upload },
              { id: 'advanced', label: 'Advanced / Internal Backup', icon: Wrench },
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
                    ? 'bg-[#212B3D] text-white'
                    : 'text-[#8F9BAE] hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 text-blue-400" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
          {errorBanner && (
            <div
              role="alert"
              className="flex items-start justify-between gap-2 rounded border border-red-700/70 bg-red-950/50 px-3 py-2 text-xs text-red-200"
            >
              <div className="flex items-start gap-2">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <span>{errorBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="font-semibold text-red-100 hover:underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {statusMessage && (
            <div className="flex items-center justify-between gap-2 rounded border border-emerald-700/60 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>{statusMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusMessage(null)}
                className="text-emerald-100 hover:underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeTab === 'export' && (
            <div className="space-y-4">
              {/* Engineering Safety Review Gate */}
              <div className="rounded-md border border-amber-700/50 bg-amber-950/25 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 font-semibold text-amber-300">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    Pre-Export Engineering &amp; Software Honesty Gate
                  </div>
                  <span className="rounded border border-white/[0.1] bg-[#0B0F17] px-2 py-0.5 font-mono text-[10px] text-[#C2CBD8]">
                    Official {targetSelection.engineeringSoftware} Verified: NO
                  </span>
                </div>
                <p className="text-amber-100/90 leading-relaxed">
                  PLC GENIUS never fabricates fake vendor binary files or renames JSON to{' '}
                  <code>.gx3</code> / <code>.ap18</code> / <code>.ACD</code>. Every exported
                  program must be inspected and compiled inside{' '}
                  <strong>{targetSelection.engineeringSoftware}</strong> before machine commissioning.
                </p>
                <SquishSwitch
                  testId="export-safety-confirm-switch"
                  checked={confirmedSafety}
                  onChange={setConfirmedSafety}
                  accentColor="emerald"
                  className="pt-1 text-white"
                  label={
                    <span className="font-medium leading-snug">
                      I confirm exported PLC files will undergo engineering review and compilation in{' '}
                      {targetSelection.engineeringSoftware}.
                    </span>
                  }
                />
              </div>

              {/* Cross-Manufacturer Mismatch Alert */}
              {compatibilityReport.requiresConversionFirst && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-600/60 bg-amber-950/35 p-3 text-amber-100">
                  <div>
                    <div className="font-semibold text-amber-200">
                      Target Mismatch: Project is currently formatted for{' '}
                      {project.manufacturer.toUpperCase()} ({project.plcModel})
                    </div>
                    <p className="mt-0.5 text-[11px] text-amber-100/80">
                      Convert device addresses and instructions to{' '}
                      {targetSelection.manufacturer.toUpperCase()} ({targetSelection.cpuModel})
                      before exporting exchange files.
                    </p>
                  </div>
                  <SpecularButton
                    variant="primary"
                    size="xs"
                    onClick={handleConvertToSelectedTarget}
                    className="font-semibold"
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    Convert Project to {targetSelection.manufacturer.toUpperCase()}
                  </SpecularButton>
                </div>
              )}

              {/* Export Preview Telemetry & Action Center */}
              <section
                data-testid="export-preview-summary"
                className="rounded-lg border border-blue-500/30 bg-[#121925] p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-blue-300">
                      Export Preview &amp; Pre-Flight Check
                    </div>
                    <div className="text-[11px] text-[#B8C4D4]">
                      Selected Format:{' '}
                      <span className="font-semibold text-white">
                        {selectedExportOption?.label ?? activeExportFormat}
                      </span>{' '}
                      <span className="font-mono text-[#8F9BAE]">
                        ({selectedExportOption?.fileExtension ?? ''})
                      </span>
                    </div>
                  </div>
                  {validationSnapshot && validationSnapshot.formatId === activeExportFormat && (
                    <span
                      data-testid="export-validation-status"
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        validationSnapshot.canExport
                          ? 'border-emerald-600/60 bg-emerald-950/40 text-emerald-300'
                          : 'border-red-600/60 bg-red-950/40 text-red-300'
                      }`}
                    >
                      {validationSnapshot.canExport ? 'VALIDATED' : 'BLOCKED'} ·{' '}
                      {validationSnapshot.errorCount}E / {validationSnapshot.warningCount}W (
                      {validationSnapshot.checkedAt})
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 font-mono text-[10.5px] sm:grid-cols-5 lg:grid-cols-9">
                  <div className="rounded border border-white/[0.07] bg-[#0B0F17] p-2">
                    <div className="text-[9px] text-[#7F8CA1]">PLC MODEL</div>
                    <div className="truncate font-semibold text-white">{exportPreview.plcModel}</div>
                  </div>
                  <div className="rounded border border-white/[0.07] bg-[#0B0F17] p-2">
                    <div className="text-[9px] text-[#7F8CA1]">CPU TYPE</div>
                    <div className="truncate font-semibold text-blue-300">{exportPreview.cpuType}</div>
                  </div>
                  <div className="rounded border border-white/[0.07] bg-[#0B0F17] p-2">
                    <div className="text-[9px] text-[#7F8CA1]">IDE VERSION</div>
                    <div className="truncate font-semibold text-white">
                      {exportPreview.softwareVersion}
                    </div>
                  </div>
                  <div className="rounded border border-white/[0.07] bg-[#0B0F17] p-2">
                    <div className="text-[9px] text-[#7F8CA1]">NETWORKS</div>
                    <div className="font-bold text-white tabular-nums">{exportPreview.networkCount}</div>
                  </div>
                  <div className="rounded border border-white/[0.07] bg-[#0B0F17] p-2">
                    <div className="text-[9px] text-[#7F8CA1]">RUNGS</div>
                    <div className="font-bold text-white tabular-nums">{exportPreview.rungCount}</div>
                  </div>
                  <div className="rounded border border-white/[0.07] bg-[#0B0F17] p-2">
                    <div className="text-[9px] text-[#7F8CA1]">INSTRUCTIONS</div>
                    <div className="font-bold text-white tabular-nums">
                      {exportPreview.instructionCount}
                    </div>
                  </div>
                  <div className="rounded border border-white/[0.07] bg-[#0B0F17] p-2">
                    <div className="text-[9px] text-[#7F8CA1]">DEVICES</div>
                    <div className="font-bold text-white tabular-nums">{exportPreview.deviceCount}</div>
                  </div>
                  <div className="rounded border border-white/[0.07] bg-[#0B0F17] p-2">
                    <div className="text-[9px] text-[#7F8CA1]">UNSUPPORTED</div>
                    <div
                      className={`font-bold tabular-nums ${
                        exportPreview.unsupportedInstructions.length > 0
                          ? 'text-red-300'
                          : 'text-emerald-300'
                      }`}
                    >
                      {exportPreview.unsupportedInstructions.length}
                    </div>
                  </div>
                  <div className="rounded border border-white/[0.07] bg-[#0B0F17] p-2">
                    <div className="text-[9px] text-[#7F8CA1]">WARNINGS</div>
                    <div className="font-bold text-amber-300 tabular-nums">
                      {exportPreview.compatibilityWarnings.length}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    data-testid="export-validate-btn"
                    onClick={handleValidateBeforeExport}
                    className="inline-flex items-center gap-1.5 rounded border border-[#2F3947] bg-[#182130] px-2.5 py-1.5 text-[11px] font-medium text-white hover:border-blue-500 transition-colors"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    Validate Before Export
                  </button>
                  <button
                    type="button"
                    data-testid="export-preview-selected-btn"
                    onClick={handlePreviewSelectedFormat}
                    className="inline-flex items-center gap-1.5 rounded border border-[#2F3947] bg-[#182130] px-2.5 py-1.5 text-[11px] font-medium text-white hover:border-blue-500 transition-colors"
                  >
                    <Code2 className="h-3.5 w-3.5 text-blue-400" />
                    {previewFormat === activeExportFormat ? 'Hide Preview' : 'Preview Export'}
                  </button>
                  <SpecularButton
                    size="xs"
                    variant="primary"
                    data-testid="export-execute-btn"
                    disabled={
                      !selectedExportOption ||
                      !selectedExportOption.supported ||
                      (selectedExportOption.classification !== 'DOCUMENTATION' && !confirmedSafety) ||
                      exportPreview.blockingErrors.length > 0
                    }
                    onClick={() => selectedExportOption && handleDownloadOption(selectedExportOption)}
                    className="font-semibold"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export File ({selectedExportOption?.fileExtension ?? ''})
                  </SpecularButton>
                  <button
                    type="button"
                    data-testid="export-view-report-btn"
                    onClick={() => {
                      setSelectedCompatFormat(activeExportFormat);
                      setActiveTab('compatibility');
                    }}
                    className="inline-flex items-center gap-1.5 rounded border border-[#2F3947] bg-[#182130] px-2.5 py-1.5 text-[11px] font-medium text-blue-300 hover:border-blue-500 transition-colors"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    View Export Report
                  </button>
                </div>
              </section>

              {/* Category 1: Native Project Export (Honest Status) */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#9AA6B8]">
                    1. Native Vendor Project Export ({targetSelection.engineeringSoftware})
                  </h3>
                </div>
                <div className="space-y-2">
                  {nativeOptions.map((opt) => (
                    <div
                      key={opt.formatId}
                      data-testid={`native-format-${opt.formatId}`}
                      className="rounded-lg border border-red-800/40 bg-[#17141A] p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <XCircle className="h-4 w-4 text-red-400 shrink-0" />
                          <span className="font-semibold text-white">{opt.label}</span>
                          <span className="rounded border border-red-700/50 bg-red-950/50 px-1.5 py-0.5 font-mono text-[10px] text-red-300">
                            UNSUPPORTED NATIVE BINARY
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCompatFormat(opt.formatId);
                            setActiveTab('compatibility');
                          }}
                          className="text-[11px] font-medium text-blue-300 hover:underline"
                        >
                          View {targetSelection.engineeringSoftware} Steps
                        </button>
                      </div>
                      <p className="text-[11px] text-[#C2CBD8]">{opt.limitations[0]}</p>
                    </div>
                  ))}
                  {nativeOptions.length === 0 && (
                    <div className="rounded border border-white/[0.08] bg-[#131823] p-3 text-[11px] text-[#9AA6B8]">
                      Universal IEC 61131-3 target uses open standards exchange formats below.
                    </div>
                  )}
                </div>
              </section>

              {/* Category 2: Supported Exchange Formats for Selected Target */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#9AA6B8]">
                    2. Exchange Format Export ({targetSelection.manufacturer.toUpperCase()} ·{' '}
                    {targetSelection.cpuModel})
                  </h3>
                  <span
                    className={`font-mono text-[10.5px] font-semibold ${
                      compatibilityReport.canExport ? 'text-emerald-400' : 'text-red-300'
                    }`}
                  >
                    Pre-Check: {compatibilityReport.errorCount}E / {compatibilityReport.warningCount}W
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {exchangeOptions.map((opt) => {
                    const fmtCompat = evaluateExportCompatibility(
                      project,
                      targetSelection,
                      opt.formatId
                    );
                    const blocked = !fmtCompat.canExport;
                    const isSelected = activeExportFormat === opt.formatId;
                    const statusBadgeText = blocked
                      ? 'BLOCKED'
                      : targetSelection.manufacturer === 'mitsubishi'
                        ? opt.experimental
                          ? 'EXPERIMENTAL · NOT VERIFIED IN GX WORKS3'
                          : 'AVAILABLE · NOT VERIFIED IN GX WORKS3'
                        : opt.experimental
                          ? 'EXPERIMENTAL · NOT VERIFIED IN IDE'
                          : 'NOT VERIFIED IN IDE';
                    return (
                      <div
                        key={opt.formatId}
                        data-testid={`exchange-format-${opt.formatId}`}
                        onClick={() => setSelectedExportFormat(opt.formatId)}
                        className={`flex cursor-pointer flex-col justify-between rounded-lg border p-3.5 space-y-2.5 transition-colors ${
                          blocked
                            ? 'border-red-800/50 bg-[#18141A]'
                            : isSelected
                              ? 'border-blue-500 bg-[#172233] ring-1 ring-blue-500/60'
                              : 'border-[#2D3849] bg-[#141B26] hover:border-blue-500/50'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="font-semibold text-white">{opt.label}</div>
                            <span
                              className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] ${
                                blocked
                                  ? 'border-red-600/60 bg-red-950/40 text-red-300'
                                  : opt.experimental
                                    ? 'border-amber-600/50 bg-amber-950/40 text-amber-300'
                                    : 'border-sky-600/50 bg-sky-950/40 text-sky-300'
                              }`}
                            >
                              {statusBadgeText}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#9AA6B8] leading-snug">
                            {opt.description}
                          </p>
                          <p className="text-[10.5px] text-amber-200/80 leading-snug">
                            {opt.limitations[0]}
                          </p>
                          {blocked && fmtCompat.errors[0] && (
                            <p className="text-[10.5px] text-red-300 font-medium">
                              Blocked: {fmtCompat.errors[0].message}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedExportFormat(opt.formatId);
                              setPreviewFormat(
                                previewFormat === opt.formatId ? null : opt.formatId
                              );
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-300 hover:underline"
                          >
                            <Code2 className="h-3.5 w-3.5" />
                            {previewFormat === opt.formatId ? 'Hide Preview' : 'Preview Output'}
                          </button>

                          <SpecularButton
                            size="xs"
                            variant={blocked || !confirmedSafety ? 'surface' : 'primary'}
                            disabled={blocked || !confirmedSafety}
                            data-testid={`download-${opt.formatId}-btn`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedExportFormat(opt.formatId);
                              handleDownloadOption(opt);
                            }}
                            className="font-semibold"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Download {opt.fileExtension}
                          </SpecularButton>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Live Exchange Source Preview Drawer */}
                {previewFormat && previewArtifact && (
                  <div className="rounded-lg border border-white/[0.1] bg-[#0B0F17] overflow-hidden">
                    <div className="flex items-center justify-between border-b border-white/[0.08] px-3 py-2">
                      <span className="font-mono text-[11px] text-blue-300">
                        {previewArtifact.artifact?.fileName || previewArtifact.formatName}
                      </span>
                      {previewArtifact.artifact?.content && (
                        <button
                          type="button"
                          onClick={() => void handleCopyPreview(previewArtifact.artifact!.content)}
                          className="inline-flex items-center gap-1 rounded border border-[#2F3947] bg-[#141B26] px-2 py-0.5 text-[10.5px] text-[#E2E8F0] hover:border-blue-500"
                        >
                          {copiedPreview ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedPreview ? 'Copied' : 'Copy'}
                        </button>
                      )}
                    </div>
                    {previewArtifact.ok && previewArtifact.artifact ? (
                      <pre className="max-h-60 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-[#D7E3F4]">
                        {previewArtifact.artifact.content}
                      </pre>
                    ) : (
                      <div className="p-3 text-xs text-red-300">
                        {previewArtifact.errors.join(' ')}
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Category 3: Engineering Documentation Exports */}
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#9AA6B8]">
                    3. Ladder Documentation &amp; Schematic Export
                  </h3>
                  <span className="rounded border border-emerald-700/40 bg-emerald-950/30 px-1.5 py-0.5 font-mono text-[9.5px] text-emerald-300">
                    AVAILABLE (DOCS ONLY)
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {docOptions.map((opt) => (
                    <button
                      key={opt.formatId}
                      type="button"
                      data-testid={`doc-export-${opt.formatId}`}
                      onClick={() => handleDownloadOption(opt)}
                      className="flex items-center justify-between rounded-md border border-[#2B3442] bg-[#131823] px-3 py-2.5 text-left hover:border-blue-500 hover:bg-[#192232] transition-colors"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="truncate text-xs font-semibold text-white">{opt.label}</div>
                        <div className="truncate text-[10.5px] text-[#8F9BAE]">{opt.description}</div>
                      </div>
                      <Download className="h-4 w-4 shrink-0 text-blue-400" />
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={handlePrintHtml}
                    className="flex items-center justify-between rounded-md border border-[#2B3442] bg-[#131823] px-3 py-2.5 text-left hover:border-blue-500 hover:bg-[#192232] transition-colors"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="truncate text-xs font-semibold text-white">
                        Print / Save-as-PDF
                      </div>
                      <div className="truncate text-[10.5px] text-[#8F9BAE]">
                        Formatted print ladder package
                      </div>
                    </div>
                    <Printer className="h-4 w-4 shrink-0 text-blue-400" />
                  </button>
                </div>
              </section>
            </div>
          )}

          {activeTab === 'compatibility' && (
            <div className="space-y-4" data-testid="export-compatibility-report">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#141B26] p-3">
                <div>
                  <div className="text-[10.5px] text-[#8F9BAE]">Verification Scope</div>
                  <div className="font-semibold text-white">
                    {targetSelection.manufacturer.toUpperCase()} · {targetSelection.cpuModel} (FW{' '}
                    {targetSelection.firmwareVersion}) — {targetSelection.engineeringSoftware}
                  </div>
                </div>
                <label className="flex items-center gap-2 text-[11px] text-[#C2CBD8]">
                  <span>Check Format:</span>
                  <select
                    aria-label="Compatibility Format Check"
                    value={activeCompatFormat}
                    onChange={(e) => setSelectedCompatFormat(e.target.value as ProjectFormatId)}
                    className="rounded border border-[#2F3947] bg-[#0B0F17] px-2 py-1 text-xs text-white"
                  >
                    {formatOptions.map((o) => (
                      <option key={o.formatId} value={o.formatId}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 font-mono">
                <div className="rounded border border-[#262D38] bg-[#12151B] p-2.5">
                  <div className="text-[10px] text-[#8F9BAE]">VERIFICATION STATUS</div>
                  <div
                    className={`mt-0.5 text-xs font-bold ${
                      compatibilityReport.canExport ? 'text-emerald-300' : 'text-red-300'
                    }`}
                  >
                    {compatibilityReport.verificationStatus}
                  </div>
                </div>
                <div className="rounded border border-[#262D38] bg-[#12151B] p-2.5">
                  <div className="text-[10px] text-[#8F9BAE]">ERRORS / WARNINGS</div>
                  <div className="mt-0.5 text-sm font-bold text-white tabular-nums">
                    {compatibilityReport.errorCount}E / {compatibilityReport.warningCount}W
                  </div>
                </div>
                <div className="rounded border border-[#262D38] bg-[#12151B] p-2.5">
                  <div className="text-[10px] text-[#8F9BAE]">UNSUPPORTED INST</div>
                  <div className="mt-0.5 text-sm font-bold text-amber-300 tabular-nums">
                    {compatibilityReport.unsupportedInstructions.length}
                  </div>
                </div>
                <div className="rounded border border-[#262D38] bg-[#12151B] p-2.5">
                  <div className="text-[10px] text-[#8F9BAE]">OFFICIAL IDE TESTED</div>
                  <div className="mt-0.5 text-sm font-bold text-[#9AA6B8]">No</div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded border border-[#262D38] bg-[#12151B] p-3 space-y-1.5">
                  <div className="font-semibold text-white">Supported Instructions Used</div>
                  <div className="font-mono text-[11px] text-blue-300">
                    {compatibilityReport.supportedInstructions.join(', ') || 'None'}
                  </div>
                </div>
                <div className="rounded border border-[#262D38] bg-[#12151B] p-3 space-y-1.5">
                  <div className="font-semibold text-white">
                    Steps for {targetSelection.engineeringSoftware}
                  </div>
                  <ol className="list-decimal pl-4 space-y-1 text-[11px] text-[#CBD5E1]">
                    {vendorSteps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                </div>
              </div>

              {(compatibilityReport.errors.length > 0 || compatibilityReport.warnings.length > 0) && (
                <div className="space-y-1.5">
                  <div className="font-semibold text-white">Diagnostics &amp; Limitations</div>
                  {compatibilityReport.errors.map((err, i) => (
                    <div
                      key={`e-${i}`}
                      className="rounded border border-red-700/60 bg-red-950/35 px-3 py-2 text-[11px] text-red-200"
                    >
                      <span className="font-mono font-bold">[{err.code}]</span> {err.message}
                    </div>
                  ))}
                  {compatibilityReport.warnings.map((w, i) => (
                    <div
                      key={`w-${i}`}
                      className="rounded border border-amber-700/50 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-200"
                    >
                      <span className="font-mono font-bold">[{w.code}]</span> {w.message}
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded border border-[#262D38] bg-[#12151B] p-3 space-y-1">
                <div className="font-semibold text-white">Manual Engineering Actions Required</div>
                <ul className="list-disc pl-4 space-y-1 text-[11px] text-[#C2CBD8]">
                  {compatibilityReport.manualChangesRequired.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {activeTab === 'conversion' && conversionData && (
            <div className="space-y-3" data-testid="cross-mfg-conversion-preview">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#262D38] bg-[#12151B] p-3">
                <div>
                  <div className="text-[10.5px] text-[#8F9BAE]">Source Controller</div>
                  <div className="font-semibold text-white">
                    {project.manufacturer.toUpperCase()} ({project.plcModel})
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="conv-target-mfg" className="text-[11px] text-[#C2CBD8]">
                    Target Manufacturer:
                  </label>
                  <select
                    id="conv-target-mfg"
                    aria-label="Target conversion manufacturer"
                    value={convTargetMfg}
                    onChange={(e) => {
                      setConvTargetMfg(e.target.value as ManufacturerIdentifier);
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
                </div>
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
                        <span className="text-[#7C889C]">-&gt;</span>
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
                      • [{l.severity.toUpperCase()}] {l.source} -&gt; {l.target}: {l.explanation}
                    </div>
                  ))}
                </div>
              )}

              {onApplyConvertedProject && (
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
                        onApplyConvertedProject(
                          applied.project,
                          `Converted to ${conversionData.adapter.name} (${conversionData.preview.targetModel})`
                        );
                        onClose();
                      }
                    }}
                    className="rounded bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
                  >
                    Apply Conversion to Project
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'import' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11.5px] text-[#B8C4D4]">
                  Import FX5U Instruction List (.il.txt), PLCopen XML (.xml), Rockwell L5X (.L5X),
                  or PLC GENIUS Backup (.plc.json). Proprietary binaries (.gx3/.ap18/.ACD/.smc2/.project)
                  are explicitly rejected.
                </p>
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,.xml,.il,.txt,.l5x,.gx3,.ap18,.acd,.smc2,.project"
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
                <span className="text-[11px] text-[#9AA6B8]">File Contents (IL, XML, L5X, or Backup JSON)</span>
                <textarea
                  rows={6}
                  value={importContent}
                  onChange={(e) => setImportContent(e.target.value)}
                  className="w-full rounded-md border border-white/[0.1] bg-[#0B0F17] px-3 py-2 font-mono text-[11px] text-white focus:border-blue-500 focus:outline-none"
                />
              </label>

              {importReport && (
                <div className="rounded-md border border-white/[0.08] bg-[#141B26] p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-white">
                      Detected Format:{' '}
                      <span className="font-mono text-blue-300">{importReport.detection.format}</span>{' '}
                      · Manufacturer:{' '}
                      <span className="font-mono text-emerald-300">
                        {importReport.detection.manufacturer}
                      </span>
                    </div>
                    {importReport.ok && importReport.project && onImportProject && (
                      <SpecularButton
                        variant="emerald"
                        size="xs"
                        onClick={() => {
                          onImportProject(importReport.project!, importReport.honestyNotice);
                          onClose();
                        }}
                        className="font-semibold"
                      >
                        Load into Editor
                      </SpecularButton>
                    )}
                  </div>
                  <div className="text-[11px] text-[#C2CBD8]">{importReport.honestyNotice}</div>
                  {importReport.errors.map((err, i) => (
                    <div key={`err-${i}`} className="text-[11px] text-red-300">
                      [ERROR] {err}
                    </div>
                  ))}
                  {importReport.warnings.map((w, i) => (
                    <div key={`warn-${i}`} className="text-[11px] text-amber-200">
                      [WARN] {w}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'advanced' && (
            <div className="space-y-4" data-testid="advanced-developer-export">
              <div className="rounded-md border border-white/[0.1] bg-[#141B26] p-3.5 text-xs text-[#C2CBD8]">
                <div className="font-semibold text-white">
                  Internal Backup &amp; Developer Diagnostics
                </div>
                <p className="mt-1 text-[11px] text-[#8F9BAE] leading-relaxed">
                  Internal JSON backup files preserve lossless PLC GENIUS ladder state for
                  reopening projects later or automated QA audits. They are NOT PLC vendor project
                  files and cannot be opened directly in GX Works3, TIA Portal, or Studio 5000.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {backupOptions.map((opt) => (
                  <div
                    key={opt.formatId}
                    className="flex flex-col justify-between rounded-lg border border-[#2B3442] bg-[#12161E] p-3.5 space-y-2.5"
                  >
                    <div>
                      <div className="font-semibold text-white">{opt.label}</div>
                      <p className="mt-1 text-[11px] text-[#8F9BAE]">{opt.description}</p>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="font-mono text-[10px] text-[#7D899C]">INTERNAL ONLY</span>
                      <SpecularButton
                        variant="surface"
                        size="xs"
                        disabled={!confirmedSafety}
                        data-testid={`advanced-download-${opt.formatId}`}
                        onClick={() => handleDownloadOption(opt)}
                      >
                        <Download className="h-3.5 w-3.5 text-blue-400" />
                        Download {opt.fileExtension}
                      </SpecularButton>
                    </div>
                  </div>
                ))}
              </div>
              {!confirmedSafety && (
                <p className="text-[11px] text-amber-300">
                  Enable the confirmation switch on the PLC Project Export tab before downloading
                  internal archive files.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
