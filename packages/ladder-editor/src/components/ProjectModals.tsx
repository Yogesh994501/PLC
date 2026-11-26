import React, { useRef, useState } from 'react';
import { SpecularButton } from '../../../../src/components/ui/MicroButtons.tsx';
import {
  AlertTriangle,
  Download,
  FileJson,
  FolderOpen,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { PLCProject } from '../../../shared-types/src/index.ts';
import {
  createBlankUniversalProject,
  createInteractiveFX5UMotorControlDemo,
} from '../demo.ts';
import { exportProjectToJson, importProjectFromJson } from '../storage.ts';
import {
  importProjectFile,
  validateUploadedFileSecurity,
} from '../../../plc-import-export/src/index.ts';
import type { SavedProjectRecord } from '../types.ts';
import { useModalFocusTrap } from '../../../../src/utils/useModalFocusTrap.ts';

export interface NewProjectModalProps {
  onClose: () => void;
  onCreate: (project: PLCProject) => void;
}

export const NewProjectModal: React.FC<NewProjectModalProps> = ({ onClose, onCreate }) => {
  const [name, setName] = useState('Conveyor_Interlock_Project');
  const [plcModel, setPlcModel] = useState('GENERIC_IEC_61131_3');
  const [description, setDescription] = useState(
    'Manufacturer-independent ladder control program.'
  );
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(dialogRef, true, onClose);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create New Universal PLC Project"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
    >
      <div
        ref={dialogRef}
        className="w-full max-w-md overflow-hidden rounded-xl border border-white/[0.12] bg-[#10151F] text-xs text-[#E2E8F0] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0B0F17] px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
          <h2 className="text-sm font-semibold text-white">New Universal PLC Project</h2>
          <button
            type="button"
            aria-label="Close new project dialog"
            onClick={onClose}
            className="rounded p-1 text-[#8F9BAE] hover:bg-[#1E2736] hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const proj = createBlankUniversalProject({ name, plcModel, description });
            onCreate(proj);
            onClose();
          }}
          className="space-y-3.5 p-4"
        >
          <label className="block space-y-1">
            <span className="text-[11px] text-[#9AA6B8]">Project Name</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded border border-[#2E3744] bg-[#12151B] px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] text-[#9AA6B8]">Target PLC Model Label</span>
            <input
              type="text"
              value={plcModel}
              onChange={(e) => setPlcModel(e.target.value)}
              className="w-full rounded border border-[#2E3744] bg-[#12151B] px-3 py-2 font-mono text-xs text-white focus:border-blue-500 focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] text-[#9AA6B8]">Description</span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded border border-[#2E3744] bg-[#12151B] px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
            />
          </label>

          <div className="flex items-center justify-between border-t border-white/[0.08] pt-3">
            <SpecularButton
              variant="surface"
              size="xs"
              onClick={() => {
                onCreate(createInteractiveFX5UMotorControlDemo());
                onClose();
              }}
              className="font-medium text-blue-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Load FX5U Educational Demo
            </SpecularButton>
            <div className="flex items-center gap-2">
              <SpecularButton
                variant="ghost"
                size="xs"
                onClick={onClose}
              >
                Cancel
              </SpecularButton>
              <SpecularButton
                type="submit"
                variant="primary"
                size="xs"
                className="font-semibold"
              >
                Create Project
              </SpecularButton>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export interface OpenProjectModalProps {
  activeProject: PLCProject;
  documentVersion: string;
  savedProjects: SavedProjectRecord[];
  onClose: () => void;
  onOpenSaved: (projectId: string) => void;
  onDeleteSaved: (projectId: string) => void;
  onImportProject: (project: PLCProject, documentVersion: string, warnings: string[]) => void;
}

export const OpenProjectModal: React.FC<OpenProjectModalProps> = ({
  activeProject,
  documentVersion,
  savedProjects,
  onClose,
  onOpenSaved,
  onDeleteSaved,
  onImportProject,
}) => {
  const [jsonInput, setJsonInput] = useState('');
  const [pasteFileName, setPasteFileName] = useState('imported_project.plcopen.xml');
  const [showInternalBackup, setShowInternalBackup] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SavedProjectRecord | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const openDialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(openDialogRef, true, onClose);

  const handleImportPayload = (raw: string, fileName = pasteFileName || 'imported_project.plcopen.xml') => {
    setImportError(null);
    const security = validateUploadedFileSecurity({ fileName, content: raw });
    if (!security.safe) {
      const firstFinding = security.findings.find((f) => f.severity === 'error');
      setImportError(firstFinding?.message ?? 'Uploaded file rejected by security checks.');
      return;
    }

    const pkg = importProjectFile({ fileName, content: raw });
    if (pkg.ok && pkg.project) {
      onImportProject(pkg.project, '1.0.0', pkg.warnings);
      onClose();
      return;
    }

    if (raw.trim().startsWith('{')) {
      const result = importProjectFromJson(raw);
      if (result.ok && result.project) {
        onImportProject(result.project, result.documentVersion, result.warnings);
        onClose();
        return;
      }
      setImportError(result.error ?? pkg.errors[0] ?? 'Could not import project backup.');
      return;
    }

    setImportError(
      pkg.errors[0] ?? 'Could not import project package. Supported: .xml (PLCopen), .L5X (Rockwell), .il/.txt (FX5U IL), or .plc.json backup.'
    );
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPasteFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      handleImportPayload(content, file.name);
    };
    reader.onerror = () => {
      setImportError('Failed to read selected file.');
    };
    reader.readAsText(file);
  };

  const handleDownloadCurrent = () => {
    const exported = exportProjectToJson(activeProject, documentVersion);
    const blob = new Blob([exported.json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = exported.fileName;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Open, Import, or Export PLC Project"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
    >
      <div
        ref={openDialogRef}
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-white/[0.12] bg-[#10151F] text-xs text-[#E2E8F0] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0B0F17] px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
          <div className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-blue-400" />
            <h2 className="text-sm font-semibold text-white">Open &amp; Import PLC Project</h2>
          </div>
          <button
            type="button"
            aria-label="Close open project dialog"
            onClick={onClose}
            className="rounded p-1 text-[#8F9BAE] hover:bg-[#1E2736] hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* Advanced Internal Backup Disclosure (relegated below project opening & exchange import) */}
          <div className="rounded-lg border border-white/[0.08] bg-[#141B26] px-3 py-2.5">
            <button
              type="button"
              onClick={() => setShowInternalBackup((prev) => !prev)}
              className="flex w-full items-center justify-between text-left text-[11px] font-medium text-[#9AA6B8] hover:text-white"
            >
              <span>Advanced: Internal Project Backup (.plc.json)</span>
              <span>{showInternalBackup ? 'Hide' : 'Show'}</span>
            </button>
            {showInternalBackup && (
              <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-white/[0.08] pt-2.5">
                <div>
                  <div className="font-semibold text-white">Save Internal Project Backup File</div>
                  <div className="mt-0.5 text-[11px] text-[#8F9BAE]">
                    {activeProject.name} · v{documentVersion} (for reopening inside PLC GENIUS)
                  </div>
                </div>
                <SpecularButton
                  variant="surface"
                  size="xs"
                  onClick={handleDownloadCurrent}
                  className="whitespace-nowrap font-semibold"
                >
                  <Download className="h-3.5 w-3.5 text-blue-400" />
                  Save Backup (.plc.json)
                </SpecularButton>
              </div>
            )}
          </div>

          {/* Locally Saved Projects */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-[#C2CBD8]">
              Saved in Browser Storage ({savedProjects.length})
            </div>
            {savedProjects.length === 0 ? (
              <p className="rounded border border-[#262D38] bg-[#12151B] p-3 text-[#8F9BAE]">
                No projects saved yet. Click Save (Ctrl+S) in the editor toolbar to persist your
                work.
              </p>
            ) : (
              <div className="space-y-1.5">
                {savedProjects.map((rec) => (
                  <div
                    key={rec.id}
                    className="flex items-center justify-between gap-3 rounded border border-[#262D38] bg-[#12151B] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-white">{rec.name}</div>
                      <div className="mt-0.5 font-mono text-[10.5px] text-[#8F9BAE]">
                        {rec.plcModel} · v{rec.documentVersion} · Saved{' '}
                        {new Date(rec.savedAt).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onOpenSaved(rec.id);
                          onClose();
                        }}
                        className="rounded border border-blue-500/70 bg-blue-600/20 px-2.5 py-1 text-[11px] font-medium text-blue-200 hover:bg-blue-600 hover:text-white"
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete saved project ${rec.name}`}
                        onClick={() => setPendingDelete(rec)}
                        className="rounded border border-[#2E3744] p-1 text-[#8F9BAE] hover:border-red-500 hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {pendingDelete && (
              <div
                role="alertdialog"
                aria-label="Confirm saved project deletion"
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-red-700/70 bg-red-950/50 px-3 py-2 text-[11px] text-red-100"
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 text-red-400 shrink-0" />
                  <span>Delete saved project &ldquo;{pendingDelete.name}&rdquo;?</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <SpecularButton
                    variant="surface"
                    size="xs"
                    onClick={() => setPendingDelete(null)}
                  >
                    Cancel
                  </SpecularButton>
                  <SpecularButton
                    variant="danger"
                    size="xs"
                    onClick={() => {
                      onDeleteSaved(pendingDelete.id);
                      setPendingDelete(null);
                    }}
                    className="font-semibold"
                  >
                    Confirm Delete
                  </SpecularButton>
                </div>
              </div>
            )}
          </div>

          {/* Import JSON / XML / IL / L5X */}
          <div className="space-y-2 border-t border-[#262D38] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#C2CBD8]">
                <FileJson className="h-3.5 w-3.5 text-blue-400" />
                Import Project (.json, PLCopen .xml, FX5U .il, Rockwell .l5x)
              </div>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.xml,.il,.txt,.l5x,.gx3,.ap18,.acd,.smc2"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded border border-[#2E3744] bg-[#1E2430] px-2.5 py-1 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-500"
                >
                  <Upload className="h-3.5 w-3.5 text-blue-400" />
                  Choose File
                </button>
              </div>
            </div>

            {importError && (
              <div
                role="alert"
                className="rounded border border-red-700/70 bg-red-950/60 px-3 py-2 text-[11px] text-red-200"
              >
                {importError}
              </div>
            )}

            <input
              type="text"
              aria-label="Source file name for pasted content"
              value={pasteFileName}
              onChange={(e) => setPasteFileName(e.target.value)}
              placeholder="source_filename.plc.json or program.xml"
              className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2.5 py-1.5 font-mono text-[11px] text-white focus:border-blue-500 focus:outline-none"
            />

            <textarea
              rows={4}
              aria-label="Paste serialized PLC project JSON"
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              placeholder='Paste PLC GENIUS JSON (v2.0.0), PLCopen XML, FX5U IL, or Rockwell L5X...'
              className="w-full rounded border border-[#2E3744] bg-[#12151B] p-2.5 font-mono text-[11px] text-white placeholder:text-[#657287] focus:border-blue-500 focus:outline-none"
            />
            <div className="flex justify-end">
              <SpecularButton
                variant="primary"
                size="sm"
                onClick={() => handleImportPayload(jsonInput, pasteFileName)}
                className="font-semibold"
              >
                Validate &amp; Import Package
              </SpecularButton>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
