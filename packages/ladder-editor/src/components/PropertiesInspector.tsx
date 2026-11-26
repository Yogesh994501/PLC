import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  GitBranch,
  GitMerge,
  PanelRightClose,
  Plus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type {
  DeviceFamily,
  InstructionOperand,
  LadderBranch,
  LadderRung,
  PLCProject,
  UniversalCoilVariant,
  UniversalContactVariant,
  UniversalDataType,
  UniversalLadderElement,
} from '../../../shared-types/src/index.ts';
import { listBranchAnchorOptions } from '../operations.ts';
import type { ElementPropertyPatch, RungPropertyPatch } from '../types.ts';
import {
  getSpecialRelayDefinition,
  parseFX5UDeviceAddress,
} from '../../../../manufacturers/mitsubishi/index.ts';

export interface PropertiesInspectorProps {
  project: PLCProject;
  selectedRung: LadderRung | null;
  selectedElement: UniversalLadderElement | null;
  selectedBranch: LadderBranch | null;
  selectedCount: number;
  width?: number;
  isOverlay?: boolean;
  onCollapse?: () => void;
  onUpdateElement: (elementId: string, patch: ElementPropertyPatch) => void;
  onUpdateRung: (rungId: string, patch: RungPropertyPatch) => void;
  onDeleteSelection: () => void;
  onDuplicateRung: (rungId: string) => void;
  onDeleteRung: (rungId: string) => void;
  onReorderElement: (elementId: string, dir: -1 | 1) => void;
  onBeginBranchPreview: (anchorElementId?: string | null) => void;
  onInsertIntoBranch: (branchId: string, itemId: string) => void;
  onUpdateBranchEndpoints: (
    rungId: string,
    branchId: string,
    splitFromNodeId: string,
    mergeToNodeId: string
  ) => void;
  onMergeBranches: (rungId: string, sourceBranchId: string, targetBranchId: string) => void;
  onDeleteBranch: (rungId: string, branchId: string) => void;
  onUpdateProjectMeta: (patch: { name?: string; description?: string; plcModel?: string }) => void;
}

const DEVICE_FAMILIES: DeviceFamily[] = [
  'INPUT',
  'OUTPUT',
  'INTERNAL_RELAY',
  'TIMER',
  'COUNTER',
  'DATA_REGISTER',
  'SPECIAL_RELAY',
  'CONSTANT',
  'MEMORY_AREA',
];

const DATA_TYPES: UniversalDataType[] = [
  'BOOL',
  'INT',
  'DINT',
  'REAL',
  'WORD',
  'DWORD',
  'TIME',
  'STRING',
  'STRUCT',
];

export const PropertiesInspector: React.FC<PropertiesInspectorProps> = ({
  project,
  selectedRung,
  selectedElement,
  selectedBranch,
  selectedCount,
  width = 280,
  isOverlay = false,
  onCollapse,
  onUpdateElement,
  onUpdateRung,
  onDeleteSelection,
  onDuplicateRung,
  onDeleteRung,
  onReorderElement,
  onBeginBranchPreview,
  onInsertIntoBranch,
  onUpdateBranchEndpoints,
  onMergeBranches,
  onDeleteBranch,
  onUpdateProjectMeta,
}) => {
  const [addressDraft, setAddressDraft] = useState('');
  const [symbolDraft, setSymbolDraft] = useState('');
  const [commentDraft, setCommentDraft] = useState('');
  const [opcodeDraft, setOpcodeDraft] = useState('');
  const [operandsDraft, setOperandsDraft] = useState<InstructionOperand[]>([]);
  const [rungLabelDraft, setRungLabelDraft] = useState('');
  const [rungCommentDraft, setRungCommentDraft] = useState('');
  const [mergeTargetBranchId, setMergeTargetBranchId] = useState('');

  const selectedElId = selectedElement?.id ?? null;
  const selectedElAddr = selectedElement?.device.address ?? '';
  const selectedElSymbol = selectedElement?.symbol ?? selectedElement?.device.symbol ?? '';
  const selectedElComment = selectedElement?.comment ?? '';
  const selectedElOpcode = selectedElement?.kind === 'instruction' ? selectedElement.opcode : '';
  const selectedElOperandsKey =
    selectedElement?.kind === 'instruction' ? JSON.stringify(selectedElement.operands) : '';

  useEffect(() => {
    if (selectedElement) {
      setAddressDraft(selectedElement.device.address);
      setSymbolDraft(selectedElement.symbol ?? selectedElement.device.symbol ?? '');
      setCommentDraft(selectedElement.comment ?? '');
      if (selectedElement.kind === 'instruction') {
        setOpcodeDraft(selectedElement.opcode);
        setOperandsDraft(
          selectedElement.operands.map((o) => ({ ...o, reference: { ...o.reference } }))
        );
      }
    }
    // Only sync text drafts when the selected element or its persisted text fields change,
    // so changing Contact/Coil Type or Family never wipes out unsaved typed text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedElId,
    selectedElAddr,
    selectedElSymbol,
    selectedElComment,
    selectedElOpcode,
    selectedElOperandsKey,
  ]);

  useEffect(() => {
    if (selectedRung) {
      setRungLabelDraft(selectedRung.label);
      setRungCommentDraft(selectedRung.comment);
    }
  }, [selectedRung]);

  const activeBranch =
    selectedBranch ??
    (selectedRung && selectedElement
      ? selectedRung.branches.find((b) => b.elementIds.includes(selectedElement.id)) ?? null
      : null);

  const fx5uParsedAddress =
    project.manufacturer === 'mitsubishi' && selectedElement
      ? parseFX5UDeviceAddress(addressDraft || selectedElement.device.address)
      : null;

  const specialRelayInfo =
    selectedElement
      ? getSpecialRelayDefinition(addressDraft || selectedElement.device.address)
      : undefined;

  const commitElementFields = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedElement) return;
    const patch: ElementPropertyPatch = {
      address: addressDraft,
      symbol: symbolDraft,
      comment: commentDraft,
    };
    if (selectedElement.kind === 'instruction') {
      patch.opcode = opcodeDraft;
      patch.operands = operandsDraft;
    }
    onUpdateElement(selectedElement.id, patch);
  };

  const updateOperandAddress = (idx: number, nextAddr: string) => {
    setOperandsDraft((prev) =>
      prev.map((op, i) =>
        i === idx ? { ...op, reference: { ...op.reference, address: nextAddr } } : op
      )
    );
  };

  const renderBranchControls = (rung: LadderRung, branch: LadderBranch) => {
    const anchors = listBranchAnchorOptions(rung);
    const otherBranches = rung.branches.filter((b) => b.id !== branch.id);
    const chosenMergeTarget =
      mergeTargetBranchId && otherBranches.some((b) => b.id === mergeTargetBranchId)
        ? mergeTargetBranchId
        : otherBranches[0]?.id ?? '';

    return (
      <div className="space-y-2.5 border-t border-[#262D38] pt-3">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-blue-300">
            Parallel Branch ({branch.elementIds.length} el)
          </span>
          <button
            type="button"
            onClick={() => onDeleteBranch(rung.id, branch.id)}
            className="inline-flex items-center gap-1 rounded border border-red-800/70 bg-red-950/40 px-2 py-0.5 text-[10.5px] text-red-200 hover:bg-red-900/60"
          >
            <Trash2 className="h-3 w-3" />
            Delete Branch
          </button>
        </div>

        <div className="space-y-2">
          <label className="block space-y-1">
            <span className="text-[10.5px] text-[#9AA6B8]">Split From Node</span>
            <select
              aria-label="Branch Split From Node"
              value={branch.splitFromNodeId}
              onChange={(e) =>
                onUpdateBranchEndpoints(rung.id, branch.id, e.target.value, branch.mergeToNodeId)
              }
              className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2 py-1.5 text-[11px] text-white focus:border-blue-500 focus:outline-none"
            >
              {anchors.splitOptions.map((opt) => (
                <option key={opt.nodeId} value={opt.nodeId}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[10.5px] text-[#9AA6B8]">Merge To Node</span>
            <select
              aria-label="Branch Merge To Node"
              value={branch.mergeToNodeId}
              onChange={(e) =>
                onUpdateBranchEndpoints(rung.id, branch.id, branch.splitFromNodeId, e.target.value)
              }
              className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2 py-1.5 text-[11px] text-white focus:border-blue-500 focus:outline-none"
            >
              {anchors.mergeOptions.map((opt) => (
                <option key={opt.nodeId} value={opt.nodeId}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <button
          type="button"
          onClick={() => onInsertIntoBranch(branch.id, 'contact_no')}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded border border-[#2E3744] bg-[#1E2430] px-2.5 py-1.5 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-500"
        >
          <Plus className="h-3.5 w-3.5 text-blue-400" />
          Add Contact in Branch
        </button>

        {otherBranches.length > 0 && (
          <div className="flex items-center gap-1.5">
            <select
              aria-label="Target branch to merge with"
              value={chosenMergeTarget}
              onChange={(e) => setMergeTargetBranchId(e.target.value)}
              className="min-w-0 flex-1 rounded border border-[#2E3744] bg-[#12151B] px-2 py-1 text-[11px] text-white"
            >
              {otherBranches.map((ob) => (
                <option key={ob.id} value={ob.id}>
                  Branch {ob.id.slice(-6)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => onMergeBranches(rung.id, branch.id, chosenMergeTarget)}
              className="inline-flex items-center gap-1 rounded border border-[#2E3744] bg-[#1E2430] px-2 py-1 text-[11px] text-[#E2E8F0] hover:border-blue-500 whitespace-nowrap"
            >
              <GitMerge className="h-3 w-3 text-blue-400" />
              Merge
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      aria-label="Properties Inspector"
      style={{ width }}
      className={`flex shrink-0 flex-col border-l border-white/[0.08] bg-[#141B26] overflow-hidden ${
        isOverlay ? 'h-full shadow-2xl' : ''
      }`}
    >
      <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0F141E] px-3 py-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
          <SlidersHorizontal className="h-3.5 w-3.5 text-blue-400" />
          Properties Inspector
        </div>
        <div className="flex items-center gap-1.5">
          {selectedCount > 1 && (
            <span className="font-mono text-[10.5px] text-blue-300 tabular-nums">
              {selectedCount} sel
            </span>
          )}
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              aria-label="Collapse Properties Inspector"
              title="Collapse Properties Inspector (Ctrl+Shift+P)"
              className="rounded p-1 text-[#8F9BAE] hover:bg-[#232A36] hover:text-white"
            >
              <PanelRightClose className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
        {/* Case 1: Element Selected */}
        {selectedElement && selectedRung ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] text-[#8F9BAE]">
                  {selectedElement.kind === 'contact'
                    ? 'Contact Element'
                    : selectedElement.kind === 'coil'
                      ? 'Output Coil'
                      : `Instruction · ${selectedElement.category}`}
                </div>
                <div className="font-mono text-sm font-bold text-blue-300">
                  {selectedElement.device.address}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Move element left"
                  title="Move Earlier in Sequence"
                  onClick={() => onReorderElement(selectedElement.id, -1)}
                  className="rounded border border-[#2E3744] bg-[#1E2430] p-1 text-[#D7DEE8] hover:border-blue-500"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Move element right"
                  title="Move Later in Sequence"
                  onClick={() => onReorderElement(selectedElement.id, 1)}
                  className="rounded border border-[#2E3744] bg-[#1E2430] p-1 text-[#D7DEE8] hover:border-blue-500"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <form onSubmit={commitElementFields} className="space-y-3">
              {/* Contact Type Switcher */}
              {selectedElement.kind === 'contact' && (
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9AA6B8]">Contact Type</span>
                  <select
                    aria-label="Contact Type"
                    value={selectedElement.contactType}
                    onChange={(e) =>
                      onUpdateElement(selectedElement.id, {
                        contactType: e.target.value as UniversalContactVariant,
                      })
                    }
                    className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                  >
                    <option value="NO">Normally Open (NO)</option>
                    <option value="NC">Normally Closed (NC)</option>
                    <option value="POSITIVE_EDGE">Positive Edge (P↑)</option>
                    <option value="NEGATIVE_EDGE">Negative Edge (N↓)</option>
                  </select>
                </label>
              )}

              {/* Coil Type Switcher */}
              {selectedElement.kind === 'coil' && (
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9AA6B8]">Coil Type</span>
                  <select
                    aria-label="Coil Type"
                    value={selectedElement.coilType}
                    onChange={(e) =>
                      onUpdateElement(selectedElement.id, {
                        coilType: e.target.value as UniversalCoilVariant,
                      })
                    }
                    className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                  >
                    <option value="NORMAL">Normal Coil ( )</option>
                    <option value="SET">Set / Latch Coil (S)</option>
                    <option value="RESET">Reset / Unlatch Coil (R)</option>
                    <option value="NEGATED">Negated Coil (/)</option>
                  </select>
                </label>
              )}

              {/* Instruction Opcode */}
              {selectedElement.kind === 'instruction' && (
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9AA6B8]">Operation / Opcode</span>
                  <input
                    type="text"
                    aria-label="Instruction Opcode"
                    value={opcodeDraft}
                    onChange={(e) => setOpcodeDraft(e.target.value)}
                    className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2.5 py-1.5 font-mono text-xs text-white focus:border-blue-500 focus:outline-none"
                  />
                </label>
              )}

              {/* Device Address */}
              <label className="block space-y-1">
                <span className="text-[11px] text-[#9AA6B8]">
                  {selectedElement.kind === 'coil'
                    ? 'Output Address (Symbolic or Reference)'
                    : selectedElement.kind === 'instruction' && selectedElement.category === 'TIMER'
                      ? 'Timer Address'
                      : selectedElement.kind === 'instruction' && selectedElement.category === 'COUNTER'
                        ? 'Counter Address'
                        : 'Device Address (Symbolic or Reference)'}
                </span>
                <input
                  type="text"
                  aria-label="Device Address"
                  value={addressDraft}
                  onChange={(e) => setAddressDraft(e.target.value)}
                  className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2.5 py-1.5 font-mono text-xs text-white focus:border-blue-500 focus:outline-none"
                />
                {fx5uParsedAddress && (
                  <div
                    data-testid="fx5u-address-meta"
                    className={`text-[10.5px] leading-snug ${
                      fx5uParsedAddress.valid ? 'text-[#8F9BAE]' : 'text-red-300'
                    }`}
                  >
                    {fx5uParsedAddress.valid && fx5uParsedAddress.spec
                      ? `FX5U ${fx5uParsedAddress.spec.name} · ${fx5uParsedAddress.spec.radix} · ${fx5uParsedAddress.spec.bitWordClass} · ${fx5uParsedAddress.spec.accessMode.replace(/_/g, ' ')}`
                      : fx5uParsedAddress.errorMessage}
                  </div>
                )}
              </label>

              {/* Documented FX5U Special Relay Guidance (e.g. SM402 First-Scan Pulse) */}
              {specialRelayInfo && (
                <div
                  data-testid="fx5u-special-relay-card"
                  className="rounded border border-amber-500/40 bg-[#1C1B15] p-2.5 space-y-1.5 text-[11px]"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-amber-300">
                      {specialRelayInfo.address}
                    </span>
                    <span className="text-[10px] text-amber-200/90">
                      {specialRelayInfo.accessMode === 'READ_ONLY' ? 'Read-Only System Relay' : 'System Relay'}
                    </span>
                  </div>
                  <div className="font-semibold text-amber-100">{specialRelayInfo.name}</div>
                  <p className="text-[#D4CCB8] leading-snug">{specialRelayInfo.behaviorSummary}</p>
                  <p className="text-[10.5px] text-[#B8B1A0] leading-snug">
                    {specialRelayInfo.differenceFromOrdinaryRelays}
                  </p>
                  {specialRelayInfo.fx3uLegacyEquivalent && (
                    <div className="text-[10px] font-mono text-amber-300/90">
                      FX3U legacy equivalent: {specialRelayInfo.fx3uLegacyEquivalent}
                    </div>
                  )}
                  <div className="text-[10px] text-red-300/95 leading-snug">
                    Prohibited: {specialRelayInfo.prohibitedUsage[0]}
                  </div>
                </div>
              )}

              {/* Device Family + Data Type */}
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9AA6B8]">Device Family</span>
                  <select
                    aria-label="Device Family"
                    value={selectedElement.device.deviceFamily}
                    onChange={(e) =>
                      onUpdateElement(selectedElement.id, {
                        deviceFamily: e.target.value as DeviceFamily,
                      })
                    }
                    className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2 py-1.5 text-[11px] text-white focus:border-blue-500 focus:outline-none"
                  >
                    {DEVICE_FAMILIES.map((fam) => (
                      <option key={fam} value={fam}>
                        {fam}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9AA6B8]">Data Type</span>
                  <select
                    aria-label="Data Type"
                    value={selectedElement.device.dataType}
                    onChange={(e) =>
                      onUpdateElement(selectedElement.id, {
                        dataType: e.target.value as UniversalDataType,
                      })
                    }
                    className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2 py-1.5 text-[11px] text-white focus:border-blue-500 focus:outline-none"
                  >
                    {DATA_TYPES.map((dt) => (
                      <option key={dt} value={dt}>
                        {dt}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Symbol Name */}
              <label className="block space-y-1">
                <span className="text-[11px] text-[#9AA6B8]">Symbol Name</span>
                <input
                  type="text"
                  aria-label="Symbol Name"
                  value={symbolDraft}
                  onChange={(e) => setSymbolDraft(e.target.value)}
                  placeholder="e.g. START_PB"
                  className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                />
              </label>

              {/* Dynamic Instruction Operands (Timer PT/TB, Counter PV/Reset, Compare/Math Src/Dst) */}
              {selectedElement.kind === 'instruction' && operandsDraft.length > 0 && (
                <div className="space-y-2 border-t border-[#262D38] pt-2.5">
                  <div className="text-[11px] font-semibold text-[#C2CBD8]">
                    Instruction Parameters
                  </div>
                  {operandsDraft.map((op, idx) => (
                    <label key={`${op.name}-${idx}`} className="block space-y-1">
                      <span className="flex items-center justify-between text-[10.5px] text-[#9AA6B8]">
                        <span>
                          {op.name === 'PT'
                            ? 'Preset Value (PT)'
                            : op.name === 'TB'
                              ? 'Time Base (TB)'
                              : op.name === 'PV'
                                ? 'Preset Count (PV)'
                                : op.name === 'R'
                                  ? 'Reset Condition (R)'
                                  : `${op.name} (${op.direction})`}
                        </span>
                        <span className="font-mono text-[9.5px] text-[#7C889C]">
                          {op.reference.dataType}
                        </span>
                      </span>
                      <input
                        type="text"
                        aria-label={`Operand ${op.name}`}
                        value={op.reference.address}
                        onChange={(e) => updateOperandAddress(idx, e.target.value)}
                        className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2.5 py-1.5 font-mono text-[11px] text-white focus:border-blue-500 focus:outline-none"
                      />
                    </label>
                  ))}
                </div>
              )}

              {/* Comment */}
              <label className="block space-y-1">
                <span className="text-[11px] text-[#9AA6B8]">Comment</span>
                <textarea
                  rows={2}
                  aria-label="Element Comment"
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  placeholder="Engineering description..."
                  className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                />
              </label>

              <button
                type="submit"
                className="w-full rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
              >
                Apply Property Changes
              </button>
            </form>

            {/* Quick Connectivity Actions */}
            <div className="grid grid-cols-2 gap-2 border-t border-[#262D38] pt-3">
              {selectedElement.kind !== 'coil' && (
                <button
                  type="button"
                  onClick={() => onBeginBranchPreview(selectedElement.id)}
                  className="inline-flex items-center justify-center gap-1 rounded border border-[#2E3744] bg-[#1E2430] px-2 py-1.5 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-500"
                >
                  <GitBranch className="h-3.5 w-3.5 text-blue-400" />
                  Parallel Branch
                </button>
              )}
              <button
                type="button"
                onClick={onDeleteSelection}
                className={`inline-flex items-center justify-center gap-1 rounded border border-red-800/70 bg-red-950/40 px-2 py-1.5 text-[11px] font-medium text-red-200 hover:bg-red-900/60 ${
                  selectedElement.kind === 'coil' ? 'col-span-2' : ''
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Element
              </button>
            </div>

            {activeBranch && renderBranchControls(selectedRung, activeBranch)}
          </>
        ) : selectedRung ? (
          /* Case 2: Rung Selected */
          <>
            <div>
              <div className="text-[11px] text-[#8F9BAE]">Selected Rung</div>
              <div className="font-mono text-sm font-bold text-white">
                Rung {selectedRung.rungNumber}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                onUpdateRung(selectedRung.id, {
                  label: rungLabelDraft,
                  comment: rungCommentDraft,
                });
              }}
              className="space-y-3"
            >
              <label className="block space-y-1">
                <span className="text-[11px] text-[#9AA6B8]">Rung Label</span>
                <input
                  type="text"
                  aria-label="Rung Label"
                  value={rungLabelDraft}
                  onChange={(e) => setRungLabelDraft(e.target.value)}
                  className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-[#9AA6B8]">Rung Comment</span>
                <textarea
                  rows={4}
                  aria-label="Rung Comment"
                  value={rungCommentDraft}
                  onChange={(e) => setRungCommentDraft(e.target.value)}
                  className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                />
              </label>

              <label className="flex items-center justify-between rounded border border-[#262D38] bg-[#12151B] px-2.5 py-2">
                <span className="text-[11px] text-[#D7DEE8]">Rung Enabled</span>
                <input
                  type="checkbox"
                  checked={selectedRung.enabled}
                  onChange={(e) =>
                    onUpdateRung(selectedRung.id, { enabled: e.target.checked })
                  }
                  className="h-4 w-4 accent-blue-600"
                />
              </label>

              <button
                type="submit"
                className="w-full rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Save Rung Properties
              </button>
            </form>

            <div className="grid grid-cols-2 gap-2 border-t border-[#262D38] pt-3">
              <button
                type="button"
                onClick={() => onDuplicateRung(selectedRung.id)}
                className="inline-flex items-center justify-center gap-1 rounded border border-[#2E3744] bg-[#1E2430] px-2 py-1.5 text-[11px] text-[#E2E8F0] hover:border-blue-500"
              >
                <Copy className="h-3.5 w-3.5 text-blue-400" />
                Duplicate
              </button>
              <button
                type="button"
                onClick={() => onDeleteRung(selectedRung.id)}
                className="inline-flex items-center justify-center gap-1 rounded border border-red-800/70 bg-red-950/40 px-2 py-1.5 text-[11px] text-red-200 hover:bg-red-900/60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Rung
              </button>
            </div>

            {selectedRung.branches.length > 0 && (
              <div className="space-y-2 border-t border-[#262D38] pt-3">
                <div className="text-[11px] font-semibold text-[#C2CBD8]">
                  Branches on Rung ({selectedRung.branches.length})
                </div>
                {selectedRung.branches.map((br) => (
                  <div
                    key={br.id}
                    className="rounded border border-[#262D38] bg-[#12151B] p-2 space-y-2"
                  >
                    {renderBranchControls(selectedRung, br)}
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          /* Case 3: Project Overview */
          <div className="space-y-3">
            <div className="text-[11px] text-[#8F9BAE]">Project Settings</div>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#9AA6B8]">Project Name</span>
              <input
                type="text"
                aria-label="Project Name"
                defaultValue={project.name}
                onBlur={(e) => {
                  if (e.target.value.trim() && e.target.value.trim() !== project.name) {
                    onUpdateProjectMeta({ name: e.target.value.trim() });
                  }
                }}
                className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#9AA6B8]">Target Model Label</span>
              <input
                type="text"
                aria-label="PLC Model"
                defaultValue={project.plcModel}
                onBlur={(e) => {
                  if (e.target.value.trim() !== project.plcModel) {
                    onUpdateProjectMeta({ plcModel: e.target.value.trim() });
                  }
                }}
                className="w-full rounded border border-[#2E3744] bg-[#12151B] px-2.5 py-1.5 font-mono text-xs text-white focus:border-blue-500 focus:outline-none"
              />
            </label>
            <p className="text-[11px] text-[#8F9BAE] leading-relaxed">
              Select a rung or element on the canvas to edit its structured properties, device
              address, symbol, or parallel branch connections.
            </p>
          </div>
        )}
      </div>
    </aside>
  );
};
