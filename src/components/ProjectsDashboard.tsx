import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  FileUp,
  FolderOpen,
  History,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ManufacturerId, PLCProject } from '../core/types';
import { getManufacturerAdapter, MANUFACTURER_LIST } from '../manufacturers/registry';
import { getActiveNetworkRungs } from '../core/ladder-ops';
import { importProjectFromText } from '../export/exporters';
import { useModalFocusTrap } from '../utils/useModalFocusTrap';
import { FuseActionButton, SpecularButton } from './ui/MicroButtons';

interface ProjectsDashboardProps {
  projects: PLCProject[];
  activeProject?: PLCProject;
  hasUnsavedChanges?: boolean;
  userEmail: string | null;
  userDisplayName: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenProject: (id: string) => void;
  onOpenInEditor?: (id: string) => void;
  onCreateProject: (params: {
    name: string;
    manufacturer: ManufacturerId;
    description: string;
  }) => void;
  onRenameProject?: (id: string, nextName: string) => void;
  onDuplicateProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onRestoreDemos?: () => void;
  onImportProject: (project: PLCProject, warnings: string[]) => void;
  onSaveSnapshot: (note: string) => void;
  onRestoreSnapshot: (version: string) => void;
}

export const ProjectsDashboard: React.FC<ProjectsDashboardProps> = ({
  projects,
  activeProject,
  hasUnsavedChanges = false,
  userEmail,
  userDisplayName,
  onSignIn,
  onSignOut,
  onOpenProject,
  onOpenInEditor,
  onCreateProject,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
  onRestoreDemos,
  onImportProject,
  onSaveSnapshot,
  onRestoreSnapshot,
}) => {
  const [name, setName] = useState('');
  const [manufacturer, setManufacturer] = useState<ManufacturerId>('mitsubishi');
  const [description, setDescription] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [snapshotNote, setSnapshotNote] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [mfgFilter, setMfgFilter] = useState<'all' | ManufacturerId>('all');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<PLCProject | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const deleteDialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(deleteDialogRef, Boolean(confirmDeleteTarget), () =>
    setConfirmDeleteTarget(null)
  );

  const stats = useMemo(() => {
    const totalRungs = projects.reduce((sum, p) => sum + getActiveNetworkRungs(p).length, 0);
    const fx5uCount = projects.filter((p) => p.manufacturer === 'mitsubishi').length;
    return {
      totalProjects: projects.length,
      totalRungs,
      fx5uCount,
      otherTargets: projects.length - fx5uCount,
    };
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (mfgFilter !== 'all' && p.manufacturer !== mfgFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.plcModel.toLowerCase().includes(q)
      );
    });
  }, [projects, searchQuery, mfgFilter]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setCreateError('Please enter a project name.');
      return;
    }
    setCreateError(null);
    onCreateProject({ name: name.trim(), manufacturer, description });
    setName('');
    setDescription('');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    const text = await file.text();
    const res = importProjectFromText(text, file.name);
    if (res.error || !res.project) {
      setImportError(res.error || 'Could not import project file.');
    } else {
      onImportProject(res.project, res.warnings);
    }
    e.target.value = '';
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#0B0F17] p-6 text-[#D7DEE8]">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Top Row: Heading + Account & Import */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">
              PLC Engineering Projects
            </h1>
            <p className="mt-1 text-sm text-[#8F9BAE]">
              Manage projects, switch PLC targets, import PLCopen XML or PLC GENIUS archives,
              and restore revision snapshots.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {userEmail ? (
              <div className="flex items-center gap-2 rounded-md border border-white/[0.1] bg-[#141B26] px-3 py-1.5 text-xs">
                <span className="text-[#D7DEE8] font-medium">
                  {userDisplayName || userEmail}
                </span>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-[#8F9BAE] hover:bg-[#1E2736] hover:text-white"
                >
                  <LogOut className="h-3 w-3" />
                  Sign out
                </button>
              </div>
            ) : (
              <SpecularButton variant="surface" size="md" onClick={onSignIn}>
                <LogIn className="h-4 w-4 text-blue-400" />
                Sign in with Google
              </SpecularButton>
            )}
            <input
              ref={fileInputRef}
              type="file"
              aria-label="Import PLC project file"
              accept=".json,.xml,.il,.txt,.l5x,.gx3,.ap18,.acd,.smc2"
              className="hidden"
              onChange={handleFileUpload}
            />
            <SpecularButton
              variant="surface"
              size="md"
              onClick={() => fileInputRef.current?.click()}
            >
              <FileUp className="h-4 w-4 text-blue-400" />
              Import (.json / .xml / .il / .l5x)
            </SpecularButton>
          </div>
        </div>

        {/* Summary Dashboard Statistics */}
        <div
          data-testid="dashboard-stats"
          className="grid grid-cols-2 gap-3 sm:grid-cols-4"
        >
          <div className="rounded-lg border border-white/[0.08] bg-gradient-to-b from-[#161D2B] to-[#111722] px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
            <div className="text-[11px] font-medium text-[#8F9BAE]">Total Projects</div>
            <div className="mt-1 font-mono text-xl font-bold text-white tabular-nums">
              {stats.totalProjects}
            </div>
          </div>
          <div className="rounded-lg border border-white/[0.08] bg-gradient-to-b from-[#161D2B] to-[#111722] px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
            <div className="text-[11px] font-medium text-[#8F9BAE]">Total Ladder Rungs</div>
            <div className="mt-1 font-mono text-xl font-bold text-blue-300 tabular-nums">
              {stats.totalRungs}
            </div>
          </div>
          <div className="rounded-lg border border-white/[0.08] bg-gradient-to-b from-[#161D2B] to-[#111722] px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
            <div className="text-[11px] font-medium text-[#8F9BAE]">Mitsubishi FX5U</div>
            <div className="mt-1 font-mono text-xl font-bold text-emerald-300 tabular-nums">
              {stats.fx5uCount}
            </div>
          </div>
          <div className="rounded-lg border border-white/[0.08] bg-gradient-to-b from-[#161D2B] to-[#111722] px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
            <div className="text-[11px] font-medium text-[#8F9BAE]">Active Target</div>
            <div className="mt-1 truncate text-xs font-semibold text-white">
              {activeProject ? activeProject.name : 'None'}
            </div>
            <div className="mt-0.5 text-[10.5px] text-[#8F9BAE]">
              {activeProject
                ? hasUnsavedChanges
                  ? 'Unsaved edits pending snapshot'
                  : `v${activeProject.version} synced locally`
                : 'Create or restore a project'}
            </div>
          </div>
        </div>

        {importError && (
          <div
            role="alert"
            className="rounded border border-red-800/60 bg-red-950/40 px-4 py-3 text-xs text-red-200"
          >
            {importError}
          </div>
        )}

        {/* Main 2-Column Split: Create New + Recent Projects */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Create New Project Form */}
          <form
            onSubmit={handleCreate}
            className="lg:col-span-4 rounded-lg border border-white/[0.08] bg-[#141B26] p-5 space-y-4 self-start shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Plus className="h-4 w-4 text-blue-400" />
              Create New PLC Project
            </div>

            <div>
              <label
                htmlFor="new-proj-name"
                className="mb-1 block text-xs font-medium text-[#9AA6B8]"
              >
                Project Name
              </label>
              <input
                id="new-proj-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Packaging_Line_01"
                className="w-full rounded border border-[#2F3744] bg-[#12151B] px-3 py-2 text-xs text-white placeholder-[#596578] focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="new-proj-mfg"
                className="mb-1 block text-xs font-medium text-[#9AA6B8]"
              >
                Manufacturer & PLC Model
              </label>
              <select
                id="new-proj-mfg"
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value as ManufacturerId)}
                className="w-full rounded border border-[#2F3744] bg-[#12151B] px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
              >
                {MANUFACTURER_LIST.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} — {m.plcModel} ({m.status})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="new-proj-desc"
                className="mb-1 block text-xs font-medium text-[#9AA6B8]"
              >
                Machine Description
              </label>
              <textarea
                id="new-proj-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Conveyor interlocks, pneumatic actuators, sensors..."
                className="w-full rounded border border-[#2F3744] bg-[#12151B] px-3 py-2 text-xs text-white placeholder-[#596578] focus:border-blue-500 focus:outline-none"
              />
            </div>

            {createError && <p className="text-xs text-red-400">{createError}</p>}

            <SpecularButton type="submit" variant="primary" size="md" className="w-full">
              Create &amp; Open Workspace
            </SpecularButton>
          </form>

          {/* Recent Projects Table */}
          <div className="lg:col-span-8 space-y-6">
            <div className="rounded-lg border border-white/[0.08] bg-[#141B26] overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <div className="border-b border-white/[0.08] px-5 py-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-white">
                    Workspace Projects ({filteredProjects.length} of {projects.length})
                  </h2>
                  <span className="text-xs text-[#8F9BAE]">
                    {userEmail ? 'Synced to your account' : 'Saved locally in browser'}
                  </span>
                </div>

                {/* Search & Manufacturer Filter Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6F7C91]" />
                    <input
                      type="search"
                      aria-label="Search projects"
                      placeholder="Search project name, PLC model, or description..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full rounded border border-[#2F3744] bg-[#12151B] py-1.5 pl-8 pr-3 text-xs text-white placeholder-[#596578] focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <select
                    aria-label="Filter projects by manufacturer"
                    value={mfgFilter}
                    onChange={(e) => setMfgFilter(e.target.value as 'all' | ManufacturerId)}
                    className="rounded border border-[#2F3744] bg-[#12151B] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                  >
                    <option value="all">All Manufacturers</option>
                    {MANUFACTURER_LIST.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="divide-y divide-[#232A36]">
                {projects.length === 0 ? (
                  <div className="p-6 text-center space-y-3">
                    <p className="text-sm font-medium text-white">No PLC projects in your workspace</p>
                    <p className="text-xs text-[#8F9BAE]">
                      Create a blank project using the form, import a supported file, or restore the sample FX5U projects.
                    </p>
                    {onRestoreDemos && (
                      <SpecularButton variant="primary" size="sm" onClick={onRestoreDemos}>
                        Restore Sample Projects
                      </SpecularButton>
                    )}
                  </div>
                ) : filteredProjects.length === 0 ? (
                  <div className="p-6 text-center space-y-2.5">
                    <p className="text-xs text-[#9AA6B8]">
                      No projects match &ldquo;{searchQuery}&rdquo; ({mfgFilter === 'all' ? 'All manufacturers' : mfgFilter}).
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setMfgFilter('all');
                      }}
                      className="rounded border border-[#2E3744] bg-[#212733] px-3 py-1 text-xs font-medium text-[#E2E8F0] hover:border-blue-500"
                    >
                      Clear Search & Filter
                    </button>
                  </div>
                ) : (
                  filteredProjects.map((p) => {
                    const adapter = getManufacturerAdapter(p.manufacturer);
                    const isActive = activeProject ? p.id === activeProject.id : false;
                    const rungCount = getActiveNetworkRungs(p).length;
                    const isRenaming = renamingId === p.id;
                    return (
                      <div
                        key={p.id}
                        className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 hover:bg-[#1E242F]/70 transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          {isRenaming ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (renameDraft.trim() && onRenameProject) {
                                  onRenameProject(p.id, renameDraft.trim());
                                }
                                setRenamingId(null);
                              }}
                              className="flex flex-wrap items-center gap-1.5"
                            >
                              <input
                                type="text"
                                autoFocus
                                aria-label={`New name for ${p.name}`}
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                className="rounded border border-blue-500 bg-[#12151B] px-2 py-1 text-xs font-semibold text-white focus:outline-none"
                              />
                              <button
                                type="submit"
                                aria-label="Save project rename"
                                className="inline-flex items-center gap-1 rounded bg-blue-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-blue-700"
                              >
                                <Check className="h-3 w-3" />
                                Save
                              </button>
                              <button
                                type="button"
                                aria-label="Cancel project rename"
                                onClick={() => setRenamingId(null)}
                                className="inline-flex items-center rounded border border-[#2F3744] px-2 py-1 text-[11px] text-[#9AA6B8] hover:text-white"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </form>
                          ) : (
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-white">{p.name}</span>
                              {isActive && (
                                <span className="font-mono text-[11px] font-medium text-blue-400">
                                  Active
                                </span>
                              )}
                            </div>
                          )}
                          <p className="mt-0.5 text-xs text-[#9AA6B8] line-clamp-1">
                            {p.description}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#7D899C] font-mono tabular-nums">
                            <span>{adapter.name}</span>
                            <span>·</span>
                            <span>{p.plcModel}</span>
                            <span>·</span>
                            <span>{rungCount} rungs</span>
                            <span>·</span>
                            <span>v{p.version}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <SpecularButton
                            variant="primary"
                            size="sm"
                            onClick={() => onOpenProject(p.id)}
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                            Open
                          </SpecularButton>
                          {onOpenInEditor && (
                            <SpecularButton
                              variant="surface"
                              size="sm"
                              aria-label={`Open ${p.name} in Ladder Editor`}
                              onClick={() => onOpenInEditor(p.id)}
                            >
                              Open in Ladder Editor
                            </SpecularButton>
                          )}
                          {onRenameProject && (
                            <button
                              type="button"
                              aria-label={`Rename ${p.name}`}
                              onClick={() => {
                                setRenamingId(p.id);
                                setRenameDraft(p.name);
                              }}
                              className="rounded border border-[#2F3744] p-1.5 text-[#9AA6B8] hover:bg-[#252D3B] hover:text-white"
                              title="Rename Project"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Duplicate ${p.name}`}
                            onClick={() => onDuplicateProject(p.id)}
                            className="rounded border border-[#2F3744] p-1.5 text-[#9AA6B8] hover:bg-[#252D3B] hover:text-white"
                            title="Duplicate Project"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${p.name}`}
                            onClick={() => setConfirmDeleteTarget(p)}
                            className="rounded border border-[#2F3744] p-1.5 text-[#9AA6B8] hover:border-red-800 hover:bg-red-950/50 hover:text-red-400"
                            title="Delete Project"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Active Project Version History & Checkpoints */}
            {activeProject && (
              <div className="rounded-lg border border-[#2A313C] bg-[#181C24] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <History className="h-4 w-4 text-blue-400" />
                    Version History · {activeProject.name} (v{activeProject.version})
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      placeholder="Checkpoint note..."
                      aria-label="Version snapshot note"
                      value={snapshotNote}
                      onChange={(e) => setSnapshotNote(e.target.value)}
                      className="rounded border border-[#2F3744] bg-[#12151B] px-2.5 py-1 text-xs text-white placeholder-[#596578] focus:border-blue-500 focus:outline-none"
                    />
                    <FuseActionButton
                      variant="surface"
                      size="xs"
                      onClick={() => {
                        onSaveSnapshot(snapshotNote);
                        setSnapshotNote('');
                      }}
                    >
                      <Save className="h-3.5 w-3.5 text-blue-400" />
                      Save Snapshot
                    </FuseActionButton>
                  </div>
                </div>

                <div className="divide-y divide-[#232A36]">
                  {activeProject.history.length === 0 ? (
                    <p className="py-2 text-xs text-[#7D899C]">No saved snapshots yet.</p>
                  ) : (
                    activeProject.history.map((snap) => (
                      <div
                        key={`${snap.version}-${snap.timestamp}`}
                        className="flex items-center justify-between py-2.5 text-xs"
                      >
                        <div>
                          <span className="font-mono font-semibold text-blue-300">
                            v{snap.version}
                          </span>
                          <span className="mx-2 text-[#596578]">·</span>
                          <span className="text-[#E2E8F0]">{snap.note}</span>
                          <div className="mt-0.5 font-mono text-[10.5px] text-[#7D899C] tabular-nums">
                            {new Date(snap.timestamp).toLocaleString()}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRestoreSnapshot(snap.version)}
                          className="inline-flex items-center gap-1 rounded border border-[#2F3744] px-2.5 py-1 text-[11px] font-medium text-[#C2CBD8] hover:border-blue-500 hover:text-white whitespace-nowrap"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Restore
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Delete Confirmation Modal (Prevents accidental 1-click deletion) */}
      {confirmDeleteTarget && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setConfirmDeleteTarget(null)}
        >
          <div
            ref={deleteDialogRef}
            className="w-full max-w-md rounded-lg border border-red-800/60 bg-[#181C24] p-5 text-xs text-[#D7DEE8] shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
              <div className="space-y-1">
                <h3 id="delete-confirm-title" className="text-sm font-bold text-white">
                  Delete PLC Project?
                </h3>
                <p className="text-[#9AA6B8] leading-relaxed">
                  Are you sure you want to permanently delete{' '}
                  <strong className="text-white">{confirmDeleteTarget.name}</strong> (
                  {getActiveNetworkRungs(confirmDeleteTarget).length} rungs ·{' '}
                  {confirmDeleteTarget.plcModel})? This cannot be undone.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDeleteTarget(null)}
                className="rounded border border-[#2E3744] bg-[#212733] px-3.5 py-1.5 text-xs font-medium text-[#D7DEE8] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-delete-project-btn"
                onClick={() => {
                  onDeleteProject(confirmDeleteTarget.id);
                  setConfirmDeleteTarget(null);
                }}
                className="rounded bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
