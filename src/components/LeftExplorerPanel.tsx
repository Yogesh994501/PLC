import React, { useState } from 'react';
import {
  Cpu,
  FolderTree,
  Library,
  PanelLeftClose,
  Plus,
  Table2,
  Trash2,
} from 'lucide-react';
import {
  CoilType,
  ContactType,
  DeviceCategory,
  DeviceSymbolEntry,
  InstructionOp,
  PLCProject,
  ValidationIssue,
} from '../core/types';
import { computeRungStepNumbers, getActiveNetworkRungs } from '../core/ladder-ops';
import { getManufacturerAdapter, INSTRUCTION_CATALOG } from '../manufacturers/registry';

import { LeftPanelTab } from '../store/workspaceLayout';

interface LeftExplorerPanelProps {
  project: PLCProject;
  selectedRungId: string | null;
  validationIssues: ValidationIssue[];
  width: number;
  activeTab: LeftPanelTab;
  isOverlay?: boolean;
  onChangeTab: (tab: LeftPanelTab) => void;
  onCollapse: () => void;
  onSelectRung: (rungId: string) => void;
  onAddRung: () => void;
  onInsertContact: (type: ContactType) => void;
  onInsertCoil: (type: CoilType) => void;
  onInsertInstruction: (op: InstructionOp) => void;
  onUpsertSymbol: (entry: DeviceSymbolEntry) => void;
  onDeleteSymbol: (address: string) => void;
}

export const LeftExplorerPanel: React.FC<LeftExplorerPanelProps> = ({
  project,
  selectedRungId,
  validationIssues,
  width,
  activeTab,
  isOverlay = false,
  onChangeTab,
  onCollapse,
  onSelectRung,
  onAddRung,
  onInsertContact,
  onInsertCoil,
  onInsertInstruction,
  onUpsertSymbol,
  onDeleteSymbol,
}) => {
  const tab = activeTab;
  const setTab = onChangeTab;
  const [newAddr, setNewAddr] = useState('');
  const [newSym, setNewSym] = useState('');
  const [newCat, setNewCat] = useState<DeviceCategory>('INPUT');
  const [newComment, setNewComment] = useState('');
  const [symError, setSymError] = useState<string | null>(null);

  const rungs = getActiveNetworkRungs(project);
  const stepMap = computeRungStepNumbers(rungs);
  const adapter = getManufacturerAdapter(project.manufacturer);

  const handleAddSymbol = (e: React.FormEvent) => {
    e.preventDefault();
    const addr = newAddr.trim().toUpperCase();
    const sym = newSym.trim().toUpperCase();
    if (!addr || !sym) {
      setSymError('Address and symbol are required.');
      return;
    }
    const check = adapter.validateAddress(addr);
    if (!check.valid) {
      setSymError(check.reason ?? 'Invalid address for target PLC.');
      return;
    }
    setSymError(null);
    onUpsertSymbol({
      address: addr,
      symbol: sym,
      category: check.category ?? newCat,
      dataType:
        (check.category ?? newCat) === 'TIMER'
          ? 'TIME'
          : (check.category ?? newCat) === 'COUNTER' || (check.category ?? newCat) === 'DATA'
            ? 'INT'
            : 'BOOL',
      comment: newComment.trim(),
    });
    setNewAddr('');
    setNewSym('');
    setNewComment('');
  };

  return (
    <aside
      aria-label="Project Explorer, Devices, and Instruction Library"
      data-testid="left-explorer-panel"
      style={{ width }}
      className={`flex h-full min-h-0 min-w-0 shrink-0 flex-col bg-[#141B26] text-[#D7DEE8] ${
        isOverlay
          ? 'border-r border-white/[0.14] shadow-2xl'
          : 'border-r border-white/[0.08]'
      }`}
    >
      {/* Panel Header with Clear Collapse Button */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#0F141E] px-3 py-2">
        <span className="truncate text-xs font-semibold text-white">
          {tab === 'explorer'
            ? 'Project Explorer'
            : tab === 'devices'
              ? 'Device Table'
              : 'Instruction Library'}
        </span>
        <button
          type="button"
          onClick={onCollapse}
          aria-label="Collapse Explorer panel"
          title="Collapse Explorer (Ctrl+Shift+E)"
          data-testid="left-panel-collapse-btn"
          className="shrink-0 rounded p-1 text-[#8F9BAE] hover:bg-[#232A36] hover:text-white transition-colors"
        >
          <PanelLeftClose className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Section Tabs */}
      <div className="flex shrink-0 border-b border-white/[0.08] bg-[#0B0F17]">
        <button
          type="button"
          onClick={() => setTab('explorer')}
          className={`flex flex-1 items-center justify-center gap-1 py-2 px-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
            tab === 'explorer'
              ? 'border-b-2 border-blue-500 text-white bg-[#141B26]'
              : 'text-[#8F9BAE] hover:text-white'
          }`}
        >
          <FolderTree className="h-3 w-3 shrink-0" />
          Explorer
        </button>
        <button
          type="button"
          onClick={() => setTab('devices')}
          className={`flex flex-1 items-center justify-center gap-1 py-2 px-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
            tab === 'devices'
              ? 'border-b-2 border-blue-500 text-white bg-[#141B26]'
              : 'text-[#8F9BAE] hover:text-white'
          }`}
        >
          <Table2 className="h-3 w-3 shrink-0" />
          Devices
        </button>
        <button
          type="button"
          onClick={() => setTab('library')}
          className={`flex flex-1 items-center justify-center gap-1 py-2 px-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
            tab === 'library'
              ? 'border-b-2 border-blue-500 text-white bg-[#141B26]'
              : 'text-[#8F9BAE] hover:text-white'
          }`}
        >
          <Library className="h-3 w-3 shrink-0" />
          Library
        </button>
      </div>

      {/* Explorer Tab */}
      {tab === 'explorer' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {/* Controller summary */}
          <div className="border-b border-[#2A313C] pb-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Cpu className="h-3.5 w-3.5 text-blue-400 shrink-0" />
              <span className="truncate">{project.name}</span>
            </div>
            <p className="mt-1 text-[11px] text-[#8F9BAE]">
              {adapter.name} · {adapter.plcModel}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-[#7D899C] tabular-nums">
              v{project.version} · {rungs.length} rungs
            </p>
          </div>

          {/* Program Tree */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#8F9BAE]">
                Program · {project.programs[0]?.name}
              </span>
              <button
                type="button"
                onClick={onAddRung}
                aria-label="Add new rung"
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-blue-400 hover:bg-[#232A36] hover:text-blue-300"
              >
                <Plus className="h-3 w-3" />
                Rung
              </button>
            </div>
            <div className="space-y-1">
              {rungs.map((r) => {
                const hasErr = validationIssues.some(
                  (i) => i.rungId === r.id && i.severity === 'error'
                );
                const selected = selectedRungId === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onSelectRung(r.id)}
                    className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs transition-colors ${
                      selected
                        ? 'bg-blue-600/20 text-white ring-1 ring-blue-500/40'
                        : 'text-[#C2CBD8] hover:bg-[#222833]'
                    }`}
                  >
                    <span className="truncate">
                      <span className="mr-1.5 font-mono text-[11px] text-[#7D899C] tabular-nums">
                        R{r.number}
                      </span>
                      {r.title}
                    </span>
                    <span className="ml-2 shrink-0 font-mono text-[10px] tabular-nums">
                      {hasErr ? (
                        <span className="font-semibold text-red-400">ERR</span>
                      ) : (
                        <span className="text-[#6F7C91]">S{stepMap[r.id] ?? 0}</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Addressing Quick Reference */}
          <div className="border-t border-[#2A313C] pt-3">
            <h4 className="mb-2 text-[11px] font-semibold text-[#8F9BAE]">
              {adapter.name} Device Ranges
            </h4>
            <div className="space-y-1.5">
              {adapter.deviceRanges.map((dr) => (
                <div
                  key={dr.prefix}
                  className="flex items-baseline justify-between text-[11px]"
                >
                  <span className="font-mono font-semibold text-blue-300">
                    {dr.prefix}
                  </span>
                  <span className="truncate px-2 text-[#8F9BAE]">{dr.description}</span>
                  <span className="shrink-0 font-mono text-[10px] text-[#7D899C]">
                    {dr.radix === 'octal' ? 'OCT' : dr.radix === 'decimal' ? 'DEC' : 'IEC'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Devices / Symbol Table Tab */}
      {tab === 'devices' && (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-3">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-[#2A313C] text-[#7D899C]">
                  <th className="pb-1.5 font-medium">Addr</th>
                  <th className="pb-1.5 font-medium">Symbol</th>
                  <th className="pb-1.5 text-right font-medium">Cat</th>
                  <th className="pb-1.5 w-6" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#232A36]">
                {project.symbols.map((s) => (
                  <tr key={s.address} className="hover:bg-[#202631]">
                    <td className="py-1.5 font-mono font-semibold text-blue-300">
                      {s.address}
                    </td>
                    <td className="py-1.5 truncate max-w-[100px] text-[#E2E8F0]" title={s.comment}>
                      {s.symbol}
                    </td>
                    <td className="py-1.5 text-right font-mono text-[10px] text-[#8F9BAE]">
                      {s.category.slice(0, 3)}
                    </td>
                    <td className="py-1.5 text-right">
                      <button
                        type="button"
                        aria-label={`Delete symbol ${s.address}`}
                        onClick={() => onDeleteSymbol(s.address)}
                        className="text-[#6F7C91] hover:text-red-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Add Symbol Form */}
          <form
            onSubmit={handleAddSymbol}
            className="border-t border-[#2A313C] bg-[#14171D] p-3 space-y-2"
          >
            <div className="text-[11px] font-semibold text-[#A0ACC0]">Add Device Symbol</div>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                placeholder={adapter.id === 'mitsubishi' ? 'X5' : '%I0.3'}
                aria-label="New device address"
                value={newAddr}
                onChange={(e) => setNewAddr(e.target.value)}
                className="rounded border border-[#2F3744] bg-[#1C212B] px-2 py-1 font-mono text-xs text-white placeholder-[#667285] focus:border-blue-500 focus:outline-none"
              />
              <input
                type="text"
                placeholder="SENSOR_2"
                aria-label="New device symbol"
                value={newSym}
                onChange={(e) => setNewSym(e.target.value)}
                className="rounded border border-[#2F3744] bg-[#1C212B] px-2 py-1 font-mono text-xs text-white placeholder-[#667285] focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div className="flex gap-1.5">
              <select
                aria-label="Device category"
                value={newCat}
                onChange={(e) => setNewCat(e.target.value as DeviceCategory)}
                className="flex-1 rounded border border-[#2F3744] bg-[#1C212B] px-2 py-1 text-xs text-white focus:border-blue-500 focus:outline-none"
              >
                <option value="INPUT">Input</option>
                <option value="OUTPUT">Output</option>
                <option value="INTERNAL">Internal</option>
                <option value="TIMER">Timer</option>
                <option value="COUNTER">Counter</option>
                <option value="DATA">Data</option>
              </select>
              <button
                type="submit"
                className="rounded bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap"
              >
                Add
              </button>
            </div>
            {symError && <p className="text-[11px] text-red-400">{symError}</p>}
          </form>
        </div>
      )}

      {/* Instruction Library Tab */}
      {tab === 'library' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          <div>
            <h4 className="mb-1.5 text-[11px] font-semibold text-[#8F9BAE]">Contacts</h4>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['NO', '-| |- NO'],
                  ['NC', '-|/|- NC'],
                  ['POS_EDGE', '-|↑|- Pos Edge'],
                  ['NEG_EDGE', '-|↓|- Neg Edge'],
                ] as Array<[ContactType, string]>
              ).map(([type, label]) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => onInsertContact(type)}
                  className="rounded border border-[#2D3542] bg-[#1D222C] px-2 py-1.5 text-left font-mono text-[11px] text-[#E2E8F0] hover:border-blue-500 hover:bg-[#232B38] transition-colors"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <h4 className="mb-1.5 text-[11px] font-semibold text-[#8F9BAE]">Coils</h4>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['OUT', '-( )- OUT'],
                  ['SET', '-(S)- SET'],
                  ['RST', '-(R)- RST'],
                  ['NEG', '-(/)- NEG'],
                ] as Array<[CoilType, string]>
              ).map(([type, label]) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => onInsertCoil(type)}
                  className="rounded border border-[#2D3542] bg-[#1D222C] px-2 py-1.5 text-left font-mono text-[11px] text-[#E2E8F0] hover:border-blue-500 hover:bg-[#232B38] transition-colors"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <h4 className="mb-1.5 text-[11px] font-semibold text-[#8F9BAE]">
              Function & Instruction Blocks
            </h4>
            <div className="space-y-1.5">
              {INSTRUCTION_CATALOG.map((item) => {
                const supported = adapter.supportedInstructions.includes(item.op);
                return (
                  <button
                    key={item.op}
                    type="button"
                    disabled={!supported}
                    onClick={() => onInsertInstruction(item.op)}
                    className={`w-full rounded border px-2.5 py-2 text-left transition-colors ${
                      supported
                        ? 'border-[#2D3542] bg-[#1D222C] hover:border-blue-500 hover:bg-[#232B38]'
                        : 'border-[#242A34] bg-[#161A21] opacity-45 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] font-semibold text-blue-300">
                        {item.label}
                      </span>
                      <span className="text-[10px] text-[#7D899C]">{item.category}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#8F9BAE] leading-snug">
                      {item.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
