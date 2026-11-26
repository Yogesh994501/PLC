import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  GitBranch,
  PanelRightClose,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  CoilType,
  ContactType,
  LadderElement,
  LadderRung,
  ManufacturerId,
  PLCProject,
} from '../core/types';
import { findElementById, getActiveNetworkRungs } from '../core/ladder-ops';
import { getManufacturerAdapter, MANUFACTURER_LIST } from '../manufacturers/registry';

interface RightInspectorPanelProps {
  project: PLCProject;
  selectedRungId: string | null;
  selectedElementId: string | null;
  width: number;
  isOverlay?: boolean;
  onHide: () => void;
  onUpdateElement: (elementId: string, updater: (el: LadderElement) => LadderElement) => void;
  onDeleteElement: () => void;
  onMoveElement: (dir: -1 | 1) => void;
  onAddParallelBranch: () => void;
  onUpdateRung: (rungId: string, patch: Partial<Pick<LadderRung, 'title' | 'comment'>>) => void;
  onDuplicateRung: (rungId: string) => void;
  onDeleteRung: (rungId: string) => void;
  onChangeManufacturer: (mfg: ManufacturerId) => void;
}

export const RightInspectorPanel: React.FC<RightInspectorPanelProps> = ({
  project,
  selectedRungId,
  selectedElementId,
  width,
  isOverlay = false,
  onHide,
  onUpdateElement,
  onDeleteElement,
  onMoveElement,
  onAddParallelBranch,
  onUpdateRung,
  onDuplicateRung,
  onDeleteRung,
  onChangeManufacturer,
}) => {
  const rungs = getActiveNetworkRungs(project);
  const adapter = getManufacturerAdapter(project.manufacturer);
  const found = selectedElementId ? findElementById(rungs, selectedElementId) : null;
  const selectedRung =
    found?.rung ?? rungs.find((r) => r.id === selectedRungId) ?? rungs[0] ?? null;

  const addrValidation = found ? adapter.validateAddress(found.element.address) : null;

  return (
    <aside
      aria-label="Properties Inspector"
      data-testid="right-inspector-panel"
      style={{ width }}
      className={`flex h-full min-h-0 min-w-0 shrink-0 flex-col bg-[#141B26] text-[#D7DEE8] ${
        isOverlay
          ? 'border-l border-white/[0.14] shadow-2xl'
          : 'border-l border-white/[0.08]'
      }`}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#0F141E] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2 text-xs font-semibold text-white">
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-blue-400" />
          <span className="truncate">Properties Inspector</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono text-[10px] text-[#7D899C]">
            {found ? found.element.kind.toUpperCase() : selectedRung ? `RUNG ${selectedRung.number}` : 'PLC'}
          </span>
          <button
            type="button"
            onClick={onHide}
            aria-label="Hide Properties Inspector"
            title="Hide Properties Inspector (Ctrl+Shift+P)"
            data-testid="right-panel-hide-btn"
            className="rounded p-1 text-[#8F9BAE] hover:bg-[#232A36] hover:text-white transition-colors"
          >
            <PanelRightClose className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
        {/* Selected Element Properties */}
        {found ? (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">
                {found.element.kind === 'contact'
                  ? 'Contact Element'
                  : found.element.kind === 'coil'
                    ? 'Coil Output'
                    : `Instruction (${found.element.op})`}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Move element left"
                  onClick={() => onMoveElement(-1)}
                  className="rounded p-1 text-[#9AA6B8] hover:bg-[#232A36] hover:text-white"
                  title="Move Left"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Move element right"
                  onClick={() => onMoveElement(1)}
                  className="rounded p-1 text-[#9AA6B8] hover:bg-[#232A36] hover:text-white"
                  title="Move Right"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Delete selected element"
                  onClick={onDeleteElement}
                  className="rounded p-1 text-[#9AA6B8] hover:bg-red-950/60 hover:text-red-400"
                  title="Delete Element"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Device Address */}
            <div>
              <label
                htmlFor="prop-address"
                className="mb-1 block text-[11px] font-medium text-[#9AA6B8]"
              >
                Device Address ({adapter.name})
              </label>
              <input
                id="prop-address"
                type="text"
                value={found.element.address}
                onChange={(e) => {
                  const val = e.target.value.toUpperCase();
                  onUpdateElement(found.element.id, (el) =>
                    el.kind === 'instruction'
                      ? { ...el, address: val, params: { ...el.params, target: val } }
                      : { ...el, address: val }
                  );
                }}
                className={`w-full rounded border bg-[#14171D] px-2.5 py-1.5 font-mono text-xs font-semibold text-white focus:outline-none ${
                  addrValidation && !addrValidation.valid
                    ? 'border-red-500 focus:border-red-400'
                    : 'border-[#2F3744] focus:border-blue-500'
                }`}
              />
              {addrValidation && !addrValidation.valid ? (
                <p className="mt-1 text-[11px] text-red-400 leading-snug">
                  {addrValidation.reason}
                </p>
              ) : (
                <p className="mt-1 text-[10.5px] text-[#7D899C]">
                  Valid {addrValidation?.category} address for {adapter.plcModel}
                </p>
              )}
            </div>

            {/* Symbol Name */}
            <div>
              <label
                htmlFor="prop-symbol"
                className="mb-1 block text-[11px] font-medium text-[#9AA6B8]"
              >
                Symbolic Label
              </label>
              <input
                id="prop-symbol"
                type="text"
                value={found.element.symbol ?? ''}
                placeholder="e.g. START_PB"
                onChange={(e) =>
                  onUpdateElement(found.element.id, (el) => ({
                    ...el,
                    symbol: e.target.value.toUpperCase(),
                  }))
                }
                className="w-full rounded border border-[#2F3744] bg-[#14171D] px-2.5 py-1.5 font-mono text-xs text-white placeholder-[#596578] focus:border-blue-500 focus:outline-none"
              />
            </div>

            {/* Contact Type */}
            {found.element.kind === 'contact' && (
              <div>
                <label
                  htmlFor="prop-contact-type"
                  className="mb-1 block text-[11px] font-medium text-[#9AA6B8]"
                >
                  Contact Semantics
                </label>
                <select
                  id="prop-contact-type"
                  value={found.element.contactType}
                  onChange={(e) =>
                    onUpdateElement(found.element.id, (el) =>
                      el.kind === 'contact'
                        ? { ...el, contactType: e.target.value as ContactType }
                        : el
                    )
                  }
                  className="w-full rounded border border-[#2F3744] bg-[#14171D] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                >
                  <option value="NO">Normally Open (-| |-)</option>
                  <option value="NC">Normally Closed (-|/|-)</option>
                  <option value="POS_EDGE">Positive Edge (-|↑|-)</option>
                  <option value="NEG_EDGE">Negative Edge (-|↓|-)</option>
                </select>
              </div>
            )}

            {/* Coil Type */}
            {found.element.kind === 'coil' && (
              <div>
                <label
                  htmlFor="prop-coil-type"
                  className="mb-1 block text-[11px] font-medium text-[#9AA6B8]"
                >
                  Coil Behavior
                </label>
                <select
                  id="prop-coil-type"
                  value={found.element.coilType}
                  onChange={(e) =>
                    onUpdateElement(found.element.id, (el) =>
                      el.kind === 'coil'
                        ? { ...el, coilType: e.target.value as CoilType }
                        : el
                    )
                  }
                  className="w-full rounded border border-[#2F3744] bg-[#14171D] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                >
                  <option value="OUT">Standard Output -( )-</option>
                  <option value="SET">Latch Set -(S)-</option>
                  <option value="RST">Unlatch Reset -(R)-</option>
                  <option value="NEG">Negated Output -(/)-</option>
                </select>
              </div>
            )}

            {/* Instruction Parameters */}
            {found.element.kind === 'instruction' && (
              <div className="space-y-2.5 border-t border-[#2A313C] pt-3">
                <div className="text-[11px] font-semibold text-[#9AA6B8]">
                  Instruction Parameters ({found.element.op})
                </div>
                <div>
                  <label
                    htmlFor="prop-preset"
                    className="mb-1 block text-[11px] text-[#8F9BAE]"
                  >
                    {found.element.op === 'TON' || found.element.op === 'TOF'
                      ? `Preset (${adapter.id === 'mitsubishi' ? 'K50 = 5.0s @ 100ms' : 'T#5000ms'})`
                      : found.element.op === 'CTU' || found.element.op === 'CTD'
                        ? 'Count Preset'
                        : 'Source A'}
                  </label>
                  <input
                    id="prop-preset"
                    type="text"
                    value={found.element.params.presetOrSrcA}
                    onChange={(e) =>
                      onUpdateElement(found.element.id, (el) =>
                        el.kind === 'instruction'
                          ? {
                              ...el,
                              params: { ...el.params, presetOrSrcA: e.target.value.toUpperCase() },
                            }
                          : el
                      )
                    }
                    className="w-full rounded border border-[#2F3744] bg-[#14171D] px-2.5 py-1.5 font-mono text-xs text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
                {['CMP_EQ', 'CMP_GT', 'CMP_LT', 'ADD', 'SUB'].includes(found.element.op) && (
                  <div>
                    <label
                      htmlFor="prop-srcb"
                      className="mb-1 block text-[11px] text-[#8F9BAE]"
                    >
                      Source B
                    </label>
                    <input
                      id="prop-srcb"
                      type="text"
                      value={found.element.params.srcB ?? ''}
                      onChange={(e) =>
                        onUpdateElement(found.element.id, (el) =>
                          el.kind === 'instruction'
                            ? {
                                ...el,
                                params: { ...el.params, srcB: e.target.value.toUpperCase() },
                              }
                            : el
                        )
                      }
                      className="w-full rounded border border-[#2F3744] bg-[#14171D] px-2.5 py-1.5 font-mono text-xs text-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Comment */}
            <div>
              <label
                htmlFor="prop-comment"
                className="mb-1 block text-[11px] font-medium text-[#9AA6B8]"
              >
                Engineering Comment
              </label>
              <textarea
                id="prop-comment"
                rows={2}
                value={found.element.comment ?? ''}
                onChange={(e) =>
                  onUpdateElement(found.element.id, (el) => ({
                    ...el,
                    comment: e.target.value,
                  }))
                }
                className="w-full rounded border border-[#2F3744] bg-[#14171D] px-2.5 py-1.5 text-xs text-white placeholder-[#596578] focus:border-blue-500 focus:outline-none"
              />
            </div>

            {/* Parallel Branch helper for input elements */}
            {!found.isOutput && (
              <button
                type="button"
                onClick={onAddParallelBranch}
                className="flex w-full items-center justify-center gap-1.5 rounded border border-[#323C4B] bg-[#212733] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] hover:border-blue-500 hover:bg-[#262F3F] transition-colors"
              >
                <GitBranch className="h-3.5 w-3.5 text-blue-400" />
                Add Parallel OR-Branch Here
              </button>
            )}
          </div>
        ) : (
          <div className="rounded border border-[#2A313C] bg-[#14171D] p-3 text-xs text-[#8F9BAE]">
            Click any contact, coil, or instruction block on the ladder canvas to inspect and edit
            its electrical parameters. Double-click an element for quick address editing.
          </div>
        )}

        {/* Selected Rung Properties */}
        {selectedRung && (
          <div className="space-y-3 border-t border-[#2A313C] pt-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">
                Rung {selectedRung.number} Metadata
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label={`Duplicate Rung ${selectedRung.number}`}
                  onClick={() => onDuplicateRung(selectedRung.id)}
                  className="rounded p-1 text-[#9AA6B8] hover:bg-[#232A36] hover:text-white"
                  title="Duplicate Rung"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Delete Rung ${selectedRung.number}`}
                  onClick={() => onDeleteRung(selectedRung.id)}
                  className="rounded p-1 text-[#9AA6B8] hover:bg-red-950/60 hover:text-red-400"
                  title="Delete Rung"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="rung-title"
                className="mb-1 block text-[11px] font-medium text-[#9AA6B8]"
              >
                Rung Title
              </label>
              <input
                id="rung-title"
                type="text"
                value={selectedRung.title}
                onChange={(e) => onUpdateRung(selectedRung.id, { title: e.target.value })}
                className="w-full rounded border border-[#2F3744] bg-[#14171D] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="rung-comment"
                className="mb-1 block text-[11px] font-medium text-[#9AA6B8]"
              >
                Rung Statement / Comment
              </label>
              <textarea
                id="rung-comment"
                rows={3}
                value={selectedRung.comment}
                onChange={(e) => onUpdateRung(selectedRung.id, { comment: e.target.value })}
                className="w-full rounded border border-[#2F3744] bg-[#14171D] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* PLC Target Hardware Configuration */}
        <div className="space-y-2.5 border-t border-[#2A313C] pt-4">
          <div className="text-xs font-semibold text-white">Target PLC Controller</div>
          <div>
            <label
              htmlFor="plc-target-select"
              className="mb-1 block text-[11px] text-[#9AA6B8]"
            >
              Manufacturer Adapter
            </label>
            <select
              id="plc-target-select"
              value={project.manufacturer}
              onChange={(e) => onChangeManufacturer(e.target.value as ManufacturerId)}
              className="w-full rounded border border-[#2F3744] bg-[#14171D] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
            >
              {MANUFACTURER_LIST.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} — {m.plcModel}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1 text-[11px] text-[#8F9BAE]">
            <div>
              Software: <span className="text-[#D7DEE8]">{adapter.engineeringSoftware}</span>
            </div>
            <div>
              Firmware: <span className="font-mono text-[#D7DEE8]">{adapter.firmwareRange}</span>
            </div>
            <div>
              Adapter Status:{' '}
              <span className="font-medium capitalize text-[#D7DEE8]">{adapter.status}</span>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
};
