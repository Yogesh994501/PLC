import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Cpu,
  FolderTree,
  GripVertical,
  PanelLeftClose,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { PLCProject } from '../../../shared-types/src/index.ts';
import {
  COIL_CATALOGUE,
  CONTACT_CATALOGUE,
  INSTRUCTION_CATALOGUE,
} from '../catalogue.ts';
import { extractProjectDevices } from '../operations.ts';
import type { CatalogueItemSpec, EditorLeftTab, EditorSelectionState } from '../types.ts';

export interface ProjectExplorerSidebarProps {
  project: PLCProject;
  selection: EditorSelectionState;
  activeTab: EditorLeftTab;
  width?: number;
  isOverlay?: boolean;
  onCollapse?: () => void;
  onChangeTab: (tab: EditorLeftTab) => void;
  onSelectNetwork: (programId: string, networkId: string) => void;
  onSelectRung: (rungId: string) => void;
  onFocusElement: (rungId: string, elementId: string) => void;
  onCreateRung: (afterRungId?: string) => void;
  onDeleteRung: (rungId: string) => void;
  onAddNetwork: (programId: string, name: string) => void;
  onInsertCatalogueItem: (itemId: string) => void;
  onDragStartCatalogueItem: (itemId: string) => void;
  onDragEndCatalogueItem: () => void;
}

export const ProjectExplorerSidebar: React.FC<ProjectExplorerSidebarProps> = ({
  project,
  selection,
  activeTab,
  width = 248,
  isOverlay = false,
  onCollapse,
  onChangeTab,
  onSelectNetwork,
  onSelectRung,
  onFocusElement,
  onCreateRung,
  onDeleteRung,
  onAddNetwork,
  onInsertCatalogueItem,
  onDragStartCatalogueItem,
  onDragEndCatalogueItem,
}) => {
  const [expandedPrograms, setExpandedPrograms] = useState<Record<string, boolean>>({});
  const [deviceQuery, setDeviceQuery] = useState('');
  const [addingNetForProg, setAddingNetForProg] = useState<string | null>(null);
  const [newNetName, setNewNetName] = useState('');

  const devices = useMemo(() => extractProjectDevices(project), [project]);
  const filteredDevices = useMemo(() => {
    const q = deviceQuery.trim().toLowerCase();
    if (!q) return devices;
    return devices.filter(
      (d) =>
        d.address.toLowerCase().includes(q) ||
        d.symbol.toLowerCase().includes(q) ||
        d.deviceFamily.toLowerCase().includes(q)
    );
  }, [devices, deviceQuery]);

  const toggleProgram = (progId: string) => {
    setExpandedPrograms((prev) => ({
      ...prev,
      [progId]: prev[progId] === undefined ? false : !prev[progId],
    }));
  };

  const renderCatalogueGroup = (title: string, items: readonly CatalogueItemSpec[]) => (
    <div className="space-y-1.5">
      <div className="text-[11px] font-semibold text-[#9AA6B8]">{title}</div>
      <div className="space-y-1">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('application/x-plc-catalogue', item.id);
              e.dataTransfer.effectAllowed = 'copy';
              onDragStartCatalogueItem(item.id);
            }}
            onDragEnd={onDragEndCatalogueItem}
            onClick={() => onInsertCatalogueItem(item.id)}
            title={`${item.description} Click to insert or drag onto canvas.`}
            className="group flex w-full items-center justify-between gap-2 rounded border border-[#262D38] bg-[#12151B] px-2.5 py-2 text-left text-xs text-[#DCE3ED] hover:border-blue-500 hover:bg-[#1C2330] transition-colors"
          >
            <div className="flex items-center gap-2 min-w-0">
              <GripVertical className="h-3.5 w-3.5 shrink-0 text-[#606C80] group-hover:text-blue-400" />
              <div className="min-w-0">
                <div className="truncate font-medium text-[#E8EDF5]">{item.label}</div>
                <div className="truncate text-[10px] text-[#8A96A8]">{item.description}</div>
              </div>
            </div>
            <span className="font-mono text-[10.5px] font-semibold text-blue-300 shrink-0">
              {item.shortCode}
            </span>
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <aside
      aria-label="Project Explorer and Instruction Catalogue"
      style={{ width }}
      className={`flex shrink-0 flex-col border-r border-white/[0.08] bg-[#141B26] overflow-hidden ${
        isOverlay ? 'h-full shadow-2xl' : ''
      }`}
    >
      {/* Header Strip with Collapse Control + Tabs */}
      <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0F141E] px-2.5 py-1.5">
        <span className="text-[11px] font-semibold text-white">Explorer</span>
        {onCollapse && (
          <button
            type="button"
            onClick={onCollapse}
            aria-label="Collapse Project Explorer"
            title="Collapse Project Explorer (Ctrl+Shift+E)"
            className="rounded p-1 text-[#8F9BAE] hover:bg-[#232A36] hover:text-white"
          >
            <PanelLeftClose className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div
        role="tablist"
        aria-label="Explorer Sections"
        className="grid grid-cols-3 border-b border-[#262D38] bg-[#12151B] p-1 gap-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'explorer'}
          onClick={() => onChangeTab('explorer')}
          className={`rounded py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
            activeTab === 'explorer'
              ? 'bg-[#252D3B] text-white'
              : 'text-[#8F9BAE] hover:text-white'
          }`}
        >
          Project
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'catalogue'}
          onClick={() => onChangeTab('catalogue')}
          className={`rounded py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
            activeTab === 'catalogue'
              ? 'bg-[#252D3B] text-white'
              : 'text-[#8F9BAE] hover:text-white'
          }`}
        >
          Catalogue
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'devices'}
          onClick={() => onChangeTab('devices')}
          className={`rounded py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
            activeTab === 'devices'
              ? 'bg-[#252D3B] text-white'
              : 'text-[#8F9BAE] hover:text-white'
          }`}
        >
          Devices ({devices.length})
        </button>
      </div>

      {/* Tab 1: Project Hierarchy Explorer */}
      {activeTab === 'explorer' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
          <div className="border-b border-[#262D38] pb-2.5">
            <div className="flex items-center gap-1.5 font-semibold text-white">
              <FolderTree className="h-3.5 w-3.5 text-blue-400 shrink-0" />
              <span className="truncate">{project.name}</span>
            </div>
            <div className="mt-1 flex items-center gap-1.5 font-mono text-[10.5px] text-[#8F9BAE]">
              <span>{project.plcModel}</span>
              <span aria-hidden="true">·</span>
              <span>{project.manufacturer}</span>
            </div>
          </div>

          {project.programs.map((program) => {
            const isExpanded = expandedPrograms[program.id] ?? true;
            return (
              <div key={program.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => toggleProgram(program.id)}
                    className="flex flex-1 items-center gap-1.5 rounded px-1.5 py-1 text-left font-medium text-[#E2E8F0] hover:bg-[#1E242F]"
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5 text-[#8F9BAE]" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-[#8F9BAE]" />
                    )}
                    <Cpu className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                    <span className="truncate font-mono text-[11px]">{program.name}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Add network to ${program.name}`}
                    title="Add Network"
                    onClick={() => {
                      setAddingNetForProg(program.id);
                      setNewNetName(`Network_${program.networks.length + 1}`);
                    }}
                    className="rounded p-1 text-[#8F9BAE] hover:bg-[#252D3B] hover:text-white"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>

                {addingNetForProg === program.id && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      onAddNetwork(program.id, newNetName);
                      setAddingNetForProg(null);
                      setNewNetName('');
                    }}
                    className="ml-4 flex items-center gap-1 rounded border border-[#2E3744] bg-[#12151B] p-1.5"
                  >
                    <input
                      type="text"
                      aria-label="New network name"
                      value={newNetName}
                      onChange={(e) => setNewNetName(e.target.value)}
                      className="min-w-0 flex-1 bg-transparent px-1 text-[11px] text-white focus:outline-none"
                      placeholder="Network name"
                    />
                    <button
                      type="submit"
                      className="rounded bg-blue-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-blue-700"
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddingNetForProg(null)}
                      className="rounded px-1.5 py-0.5 text-[10px] text-[#8F9BAE] hover:text-white"
                    >
                      Cancel
                    </button>
                  </form>
                )}

                {isExpanded && (
                  <div className="ml-3 space-y-2 border-l border-[#262D38] pl-2.5">
                    {program.networks.map((network) => {
                      const isActiveNet = selection.networkId === network.id;
                      return (
                        <div key={network.id} className="space-y-1">
                          <div className="flex items-center justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => onSelectNetwork(program.id, network.id)}
                              className={`flex-1 truncate rounded px-2 py-1 text-left font-mono text-[11px] font-semibold transition-colors ${
                                isActiveNet
                                  ? 'bg-blue-600/20 text-blue-200 border border-blue-500/50'
                                  : 'text-[#B8C4D4] hover:bg-[#1E242F]'
                              }`}
                            >
                              {network.name}
                            </button>
                            {isActiveNet && (
                              <button
                                type="button"
                                aria-label={`Add rung to ${network.name}`}
                                title="Add Rung"
                                onClick={() => onCreateRung()}
                                className="rounded p-1 text-blue-400 hover:bg-[#252D3B]"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            )}
                          </div>

                          {isActiveNet && (
                            <div className="ml-2 space-y-0.5">
                              {network.rungs.map((rung) => {
                                const isSel = selection.rungId === rung.id;
                                return (
                                  <div
                                    key={rung.id}
                                    className={`group flex items-center justify-between gap-1 rounded px-1.5 py-1 transition-colors ${
                                      isSel
                                        ? 'bg-[#252D3B] text-white'
                                        : 'text-[#A8B4C4] hover:bg-[#1E242F]'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => onSelectRung(rung.id)}
                                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                                    >
                                      <span className="font-mono text-[10.5px] font-bold text-blue-400 tabular-nums shrink-0">
                                        R{rung.rungNumber}
                                      </span>
                                      <span className="truncate text-[11px]">
                                        {rung.label}
                                      </span>
                                      {!rung.enabled && (
                                        <span className="font-mono text-[9.5px] text-amber-400 shrink-0">
                                          OFF
                                        </span>
                                      )}
                                    </button>
                                    {network.rungs.length > 1 && (
                                      <button
                                        type="button"
                                        aria-label={`Delete Rung ${rung.rungNumber}`}
                                        onClick={() => onDeleteRung(rung.id)}
                                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 rounded p-0.5 text-[#8F9BAE] hover:text-red-400"
                                      >
                                        <Trash2 className="h-3 w-3" />
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Tab 2: Instruction Catalogue (Click or Drag into Canvas) */}
      {activeTab === 'catalogue' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
          <p className="text-[11px] text-[#9AA6B8] leading-relaxed">
            Click any element to insert into the selected rung, or drag it onto a rung on the
            canvas.
          </p>
          {renderCatalogueGroup('Contacts', CONTACT_CATALOGUE)}
          {renderCatalogueGroup('Coils', COIL_CATALOGUE)}
          {renderCatalogueGroup('Instructions', INSTRUCTION_CATALOGUE)}
        </div>
      )}

      {/* Tab 3: Device List */}
      {activeTab === 'devices' && (
        <div className="flex flex-1 flex-col overflow-hidden p-3 space-y-2.5 text-xs">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#7C889C]" />
            <input
              type="text"
              aria-label="Filter devices"
              value={deviceQuery}
              onChange={(e) => setDeviceQuery(e.target.value)}
              placeholder="Filter address or symbol..."
              className="w-full rounded border border-[#2E3744] bg-[#12151B] py-1.5 pl-8 pr-2.5 text-[11px] text-white placeholder:text-[#6E7A8E] focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex-1 overflow-y-auto space-y-1">
            {filteredDevices.length === 0 ? (
              <p className="py-4 text-center text-[11px] text-[#7C889C]">
                No matching device references found.
              </p>
            ) : (
              filteredDevices.map((dev) => (
                <button
                  key={`${dev.deviceFamily}:${dev.address}`}
                  type="button"
                  onClick={() => onFocusElement(dev.firstRungId, dev.firstElementId)}
                  className="w-full rounded border border-[#262D38] bg-[#12151B] px-2.5 py-2 text-left hover:border-blue-500 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-blue-300 truncate">
                      {dev.address}
                    </span>
                    <span className="font-mono text-[10px] text-[#8F9BAE] tabular-nums shrink-0">
                      R{dev.firstRungNumber} · {dev.usageCount}x
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2 text-[10.5px] text-[#B8C4D4]">
                    <span className="truncate">{dev.symbol || 'Unnamed'}</span>
                    <span className="font-mono text-[9.5px] text-[#7C889C] shrink-0">
                      {dev.deviceFamily}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
