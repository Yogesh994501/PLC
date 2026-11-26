import React, { useMemo, useRef, useState } from 'react';
import { ArrowRightLeft, Download, FileText, Printer, ShieldAlert, X } from 'lucide-react';
import { ManufacturerId, PLCProject } from '../core/types';
import { useModalFocusTrap } from '../utils/useModalFocusTrap';
import { SpecularButton, SquishSwitch } from './ui/MicroButtons';
import {
  exportPLCopenXML,
  exportProjectJSON,
  generateMitsubishiIL,
  generateStructuredText,
} from '../export/exporters';
import { workspaceProjectToUniversalProject } from '../core/universal-bridge';
import {
  exportProjectFile,
  exportProjectToCsvIOList,
  exportProjectToCsvSymbolTable,
  exportProjectToHtmlDocumentation,
  generateConversionLossReport,
} from '../../packages/plc-import-export/src/index';
import { buildProjectConversionPreview, manufacturerRegistry } from '../../manufacturers/core/index';
import { serializeProject } from '../../packages/ladder-core/src/index';
import { getManufacturerAdapter, MANUFACTURER_LIST } from '../manufacturers/registry';

interface ExportSafetyModalProps {
  project: PLCProject;
  svgElement: SVGSVGElement | null;
  onClose: () => void;
}

function triggerDownload(filename: string, content: string | Uint8Array, mime: string) {
  const payload = content instanceof Uint8Array ? new Blob([content.slice()], { type: mime }) : new Blob([content], { type: mime });
  const url = URL.createObjectURL(payload);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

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
    setTimeout(() => {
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

export const ExportSafetyModal: React.FC<ExportSafetyModalProps> = ({
  project,
  svgElement,
  onClose,
}) => {
  const [confirmed, setConfirmed] = useState(false);
  const [activeTab, setActiveTab] = useState<'export' | 'conversion'>('export');
  const [targetMfg, setTargetMfg] = useState<ManufacturerId>(
    project.manufacturer === 'mitsubishi' ? 'siemens' : 'mitsubishi'
  );
  const [downloadedNote, setDownloadedNote] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(dialogRef, true, onClose);
  const adapter = getManufacturerAdapter(project.manufacturer);
  const safeBase = project.name.replace(/[^A-Za-z0-9_-]/g, '_');

  const universalProject = useMemo(() => workspaceProjectToUniversalProject(project), [project]);

  const conversionPreview = useMemo(() => {
    const targetAdapter =
      manufacturerRegistry.getAdapter(targetMfg) ??
      manufacturerRegistry.listManufacturers()[0];
    if (!targetAdapter) return null;
    const preview = buildProjectConversionPreview(universalProject, targetAdapter);
    const lossReport = generateConversionLossReport(universalProject, targetAdapter.id);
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
      preview,
      lossReport: lossReport.report ?? null,
      compatPercent,
    };
  }, [universalProject, targetMfg]);

  const handleExport = (
    kind: 'json' | 'universal_json' | 'xml' | 'svg' | 'il' | 'st' | 'csv_io' | 'csv_sym' | 'html' | 'pdf_binary' | 'pdf_print' | 'compat'
  ) => {
    if (!confirmed) return;
    if (kind === 'json') {
      triggerDownload(`${safeBase}.plcgenius.json`, exportProjectJSON(project), 'application/json');
      setDownloadedNote(`Exported ${safeBase}.plcgenius.json`);
    } else if (kind === 'universal_json') {
      triggerDownload(`${safeBase}.plc.json`, serializeProject(universalProject, project.version), 'application/json');
      setDownloadedNote(`Exported ${safeBase}.plc.json (Universal Schema v2.0.0)`);
    } else if (kind === 'xml') {
      triggerDownload(`${safeBase}.plcopen.xml`, exportPLCopenXML(project), 'application/xml');
      setDownloadedNote(`Exported ${safeBase}.plcopen.xml (PLCopen XML 2.01)`);
    } else if (kind === 'il') {
      triggerDownload(`${safeBase}.il.txt`, generateMitsubishiIL(project), 'text/plain');
      setDownloadedNote(`Exported ${safeBase}.il.txt (Mitsubishi IL Mnemonics)`);
    } else if (kind === 'st') {
      triggerDownload(`${safeBase}.st.txt`, generateStructuredText(project), 'text/plain');
      setDownloadedNote(`Exported ${safeBase}.st.txt (IEC 61131-3 ST)`);
    } else if (kind === 'csv_io') {
      triggerDownload(`${safeBase}.io.csv`, exportProjectToCsvIOList(universalProject), 'text/csv');
      setDownloadedNote(`Exported ${safeBase}.io.csv (I/O & Address Table)`);
    } else if (kind === 'csv_sym') {
      triggerDownload(`${safeBase}.symbols.csv`, exportProjectToCsvSymbolTable(universalProject), 'text/csv');
      setDownloadedNote(`Exported ${safeBase}.symbols.csv (Symbol Table)`);
    } else if (kind === 'html') {
      triggerDownload(`${safeBase}.doc.html`, exportProjectToHtmlDocumentation(universalProject, false), 'text/html');
      setDownloadedNote(`Exported ${safeBase}.doc.html (HTML Engineering Report)`);
    } else if (kind === 'pdf_binary') {
      const res = exportProjectFile({ project: universalProject, format: 'generic_pdf_doc' });
      if (res.ok && res.artifact) {
        triggerDownload(
          res.artifact.fileName,
          res.artifact.binaryBytes ?? res.artifact.content,
          res.artifact.mimeType
        );
        setDownloadedNote(`Exported ${res.artifact.fileName} (PDF 1.4 Engineering Dossier)`);
      }
    } else if (kind === 'pdf_print') {
      const html = exportProjectToHtmlDocumentation(universalProject, true);
      const ok = printHtmlViaHiddenFrame(html);
      if (!ok) {
        triggerDownload(`${safeBase}.doc.html`, html, 'text/html');
      }
      setDownloadedNote('Opened browser Print / Save-as-PDF documentation dialog.');
    } else if (kind === 'compat') {
      const report = {
        generatedAt: new Date().toISOString(),
        projectName: project.name,
        targetManufacturer: project.manufacturer,
        targetModel: project.plcModel,
        officialSoftwareTested: false,
        nativeBinaryGx3Supported: false,
        notice:
          'Generated artifacts follow documented conventions and have NOT been compiled or verified in official Mitsubishi GX Works3 or Siemens TIA Portal software.',
      };
      triggerDownload(`${safeBase}.compat.json`, JSON.stringify(report, null, 2), 'application/json');
      setDownloadedNote(`Exported ${safeBase}.compat.json (Honest Compatibility Report)`);
    } else if (kind === 'svg') {
      const serialized = svgElement
        ? new XMLSerializer().serializeToString(svgElement)
        : '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
      triggerDownload(`${safeBase}.ladder.svg`, serialized, 'image/svg+xml');
      setDownloadedNote(`Exported ${safeBase}.ladder.svg (Vector Diagram)`);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-white/[0.12] bg-[#10151F] text-[#D7DEE8] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0B0F17] px-5 py-3.5">
          <div>
            <h2 id="export-modal-title" className="text-sm font-bold text-white">
              Export Artifacts & Manufacturer Conversion Preview
            </h2>
            <p className="text-xs text-[#8F9BAE]">
              {project.name} · {adapter.name} {adapter.plcModel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            className="rounded p-1 text-[#8F9BAE] hover:bg-[#252D3B] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex border-b border-[#262D38] bg-[#14171D] px-5 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('export')}
            className={`px-3 py-2 font-semibold transition-colors ${
              activeTab === 'export'
                ? 'border-b-2 border-blue-500 text-white'
                : 'text-[#8F9BAE] hover:text-white'
            }`}
          >
            Export Formats & Documentation
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('conversion')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 font-semibold transition-colors ${
              activeTab === 'conversion'
                ? 'border-b-2 border-blue-500 text-white'
                : 'text-[#8F9BAE] hover:text-white'
            }`}
          >
            <ArrowRightLeft className="h-3.5 w-3.5" />
            Cross-Manufacturer Conversion Preview
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {activeTab === 'export' ? (
            <>
              {/* Mandatory Industrial Safety Gate */}
              <div className="rounded-md border border-amber-700/50 bg-amber-950/30 p-3.5 space-y-2.5 text-xs">
                <div className="flex items-center gap-2 font-semibold text-amber-300">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  Mandatory Engineering & Industrial Safety Review
                </div>
                <p className="text-amber-100/90 leading-relaxed">
                  PLC GENIUS is not a certified safety engineering tool. Native proprietary binary files
                  (.gx3, .ap18, .acd) are never fabricated. All exported artifacts must be reviewed and
                  tested in <strong>{adapter.engineeringSoftware}</strong> by a qualified engineer.
                </p>
                <SquishSwitch
                  checked={confirmed}
                  onChange={setConfirmed}
                  accentColor="emerald"
                  className="pt-1 text-white"
                  label={
                    <span className="font-medium leading-snug">
                      I confirm this artifact will undergo qualified engineering review prior to machine deployment.
                    </span>
                  }
                />
              </div>

              {/* Export Options */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    ['json', 'PLC GENIUS Workspace (.json)', 'Full editable workspace & history'],
                    ['universal_json', 'Universal Project (.plc.json)', 'IEC 61131-3 schema v2.0.0'],
                    ['xml', 'PLCopen XML (.xml)', 'IEC 61131-10 multi-rung LD exchange'],
                    ['il', 'Mitsubishi IL (.il.txt)', 'FX5U instruction mnemonics'],
                    ['st', 'Structured Text (.st.txt)', 'IEC 61131-3 ST representation'],
                    ['svg', 'Vector Ladder (.svg)', 'Scalable schematic diagram'],
                    ['csv_io', 'CSV I/O List (.io.csv)', 'All addressed I/O & devices'],
                    ['csv_sym', 'CSV Symbol Table (.symbols.csv)', 'Tag names & comments'],
                    ['html', 'HTML Engineering Package (.html)', 'Complete portable documentation'],
                    ['compat', 'Compatibility Report (.compat.json)', 'Honest vendor support audit'],
                  ] as const
                ).map(([kind, title, desc]) => (
                  <button
                    key={kind}
                    type="button"
                    disabled={!confirmed}
                    onClick={() => handleExport(kind)}
                    className={`flex items-center justify-between rounded-md border px-3.5 py-2.5 text-left transition-colors ${
                      confirmed
                        ? 'border-[#323C4B] bg-[#1F2530] hover:border-blue-500 hover:bg-[#262E3D] text-white'
                        : 'border-[#252C37] bg-[#151921] text-[#667285] cursor-not-allowed'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold">{title}</div>
                      <div className="text-[11px] text-[#8F9BAE]">{desc}</div>
                    </div>
                    <Download className="h-4 w-4 shrink-0 text-blue-400" />
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <SpecularButton
                    variant="emerald"
                    size="md"
                    disabled={!confirmed}
                    onClick={() => handleExport('pdf_binary')}
                  >
                    <FileText className="h-4 w-4" />
                    Download PDF (.pdf)
                  </SpecularButton>
                  <SpecularButton
                    variant="surface"
                    size="md"
                    disabled={!confirmed}
                    onClick={() => handleExport('pdf_print')}
                  >
                    <Printer className="h-4 w-4 text-blue-400" />
                    Print / Save PDF
                  </SpecularButton>
                </div>
                {downloadedNote && (
                  <p className="text-xs font-medium text-emerald-400">{downloadedNote}</p>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-[#2A313C] bg-[#12151B] p-3">
                <div>
                  <div className="text-[11px] text-[#8F9BAE]">Source Controller</div>
                  <div className="font-semibold text-white">
                    {adapter.name} ({adapter.plcModel})
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="conv-target-mfg" className="text-[11px] text-[#9AA6B8]">
                    Target Manufacturer:
                  </label>
                  <select
                    id="conv-target-mfg"
                    value={targetMfg}
                    onChange={(e) => setTargetMfg(e.target.value as ManufacturerId)}
                    className="rounded border border-[#2F3744] bg-[#181C24] px-2.5 py-1 text-xs text-white"
                  >
                    {MANUFACTURER_LIST.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} — {m.plcModel}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!conversionPreview ? (
                <div className="rounded border border-amber-700/50 bg-amber-950/30 p-3 text-amber-200">
                  Conversion adapter unavailable for selected manufacturer.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2 text-center font-mono">
                    <div className="rounded border border-[#262D38] bg-[#12151B] p-2.5">
                      <div className="text-[10px] text-[#8F9BAE]">COMPATIBILITY</div>
                      <div className="mt-0.5 text-base font-bold text-blue-300">
                        {conversionPreview.compatPercent}%
                      </div>
                    </div>
                    <div className="rounded border border-[#262D38] bg-[#12151B] p-2.5">
                      <div className="text-[10px] text-[#8F9BAE]">CONVERTED</div>
                      <div className="mt-0.5 text-base font-bold text-emerald-300">
                        {conversionPreview.preview.convertedElements.length +
                          conversionPreview.preview.compatibleElements.length}
                      </div>
                    </div>
                    <div className="rounded border border-[#262D38] bg-[#12151B] p-2.5">
                      <div className="text-[10px] text-[#8F9BAE]">MANUAL REVIEW</div>
                      <div className="mt-0.5 text-base font-bold text-amber-300">
                        {conversionPreview.preview.manualReviewElements.length +
                          conversionPreview.preview.unsupportedElements.length}
                      </div>
                    </div>
                  </div>

                  {conversionPreview.preview.addressMapping.length > 0 && (
                    <div className="rounded border border-[#262D38] bg-[#12151B] overflow-hidden">
                      <div className="border-b border-[#262D38] px-3 py-1.5 font-semibold text-white">
                        Device Address Mapping Preview
                      </div>
                      <div className="max-h-40 overflow-y-auto divide-y divide-[#202631] font-mono text-[11px]">
                        {conversionPreview.preview.addressMapping.map((m, idx) => (
                          <div key={idx} className="flex items-center justify-between px-3 py-1.5">
                            <span className="text-[#C2CBD8]">{m.sourceAddress}</span>
                            <span className="text-[#6F7C91]">-&gt;</span>
                            <span className="text-blue-300 font-semibold">{m.targetAddress}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {(conversionPreview.preview.warnings.length > 0 ||
                    (conversionPreview.lossReport?.losses.length ?? 0) > 0) && (
                    <div className="rounded border border-amber-700/50 bg-amber-950/30 p-3 space-y-1 text-[11px] text-amber-200">
                      <div className="font-semibold">Conversion Warnings &amp; Loss Report</div>
                      {conversionPreview.lossReport?.losses.map((loss, i) => (
                        <div key={`loss-${i}`}>
                          • [{loss.severity.toUpperCase()}] {loss.source} → {loss.target}: {loss.explanation}
                        </div>
                      ))}
                      {conversionPreview.preview.warnings.map((w, i) => (
                        <div key={`warn-${i}`}>• {w}</div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
