import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  GitBranch,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { LadderNetwork, LadderRung } from '../../../shared-types/src/index.ts';
import {
  LadderRenderer,
  type ExternalPowerFlowState,
  type NetworkLayout,
} from '../../../ladder-renderer/src/index.ts';
import { CONTACT_CATALOGUE } from '../catalogue.ts';
import { listBranchAnchorOptions } from '../operations.ts';
import type {
  BranchPreviewSpec,
  CanvasViewportState,
  CatalogueItemSpec,
  ContextMenuState,
  EditingOperation,
  EditorSelectionState,
  SeriesInsertPosition,
} from '../types.ts';

export interface EditorCanvasProps {
  network: LadderNetwork;
  safetyBanner?: string;
  viewport: CanvasViewportState;
  selection: EditorSelectionState;
  operation: EditingOperation;
  contextMenu: ContextMenuState | null;
  statusBanner: { level: 'info' | 'warning' | 'error' | 'success'; text: string } | null;
  canPaste: boolean;
  powerFlow?: ExternalPowerFlowState;
  isFullscreen?: boolean;
  onExitFullscreen?: () => void;
  onZoomChange: (zoom: number) => void;
  onPanChange: (panX: number, panY: number) => void;
  onSelectRung: (rungId: string | null) => void;
  onSelectElement: (rungId: string, elementId: string, additive: boolean) => void;
  onOpenContextMenu: (menu: ContextMenuState | null) => void;
  onLayoutComputed: (layout: NetworkLayout) => void;
  onDropCatalogueItem: (itemId: string, rungId: string, referenceElementId?: string) => void;
  onInsertCatalogueItem: (
    itemId: string,
    options?: {
      rungId?: string;
      referenceElementId?: string;
      position?: SeriesInsertPosition;
    }
  ) => void;
  onUpdateBranchPreview: (patch: {
    splitFromNodeId?: string;
    mergeToNodeId?: string;
    elementSpec?: CatalogueItemSpec;
    defaultAddress?: string;
    defaultSymbol?: string;
  }) => void;
  onCommitBranchPreview: () => void;
  onCancelOperation: () => void;
  onBeginBranchPreview: (rungId: string, anchorElementId?: string | null) => void;
  onReorderElement: (elementId: string, dir: -1 | 1) => void;
  onCopySelection: () => void;
  onPasteClipboard: (rungId?: string) => void;
  onDeleteSelection: () => void;
  onDuplicateRung: (rungId: string) => void;
  onToggleRungEnabled: (rungId: string, enabled: boolean) => void;
  onDeleteRung: (rungId: string) => void;
  onDismissBanner: () => void;
  canvasHostRef: React.RefObject<HTMLDivElement | null>;
}

function resolvePreviewAnchorX(
  rungLayout: NetworkLayout['rungs'][number],
  nodeId: string,
  kind: 'split' | 'merge',
  leftRailX: number,
  leadInWidth: number
): { x: number; y: number } {
  const { rung, baseWireY, outputBusX, elements } = rungLayout;
  if (nodeId === rung.connectivity.leftRailNodeId) {
    return { x: leftRailX + Math.floor(leadInWidth * 0.45), y: baseWireY };
  }
  if (nodeId === rung.connectivity.rightRailNodeId) {
    return { x: outputBusX, y: baseWireY };
  }
  const node = rung.connectivity.nodes.find((n) => n.id === nodeId);
  if (node?.elementId) {
    const pos = elements.find((e) => e.element.id === node.elementId);
    if (pos) {
      if (pos.isOutput) {
        return { x: outputBusX, y: baseWireY };
      }
      return {
        x: kind === 'split' ? pos.x + pos.width : pos.x,
        y: pos.cy,
      };
    }
  }
  return {
    x: kind === 'split' ? leftRailX + 18 : outputBusX,
    y: baseWireY,
  };
}

export const EditorCanvas: React.FC<EditorCanvasProps> = ({
  network,
  safetyBanner,
  viewport,
  selection,
  operation,
  contextMenu,
  statusBanner,
  canPaste,
  powerFlow,
  isFullscreen = false,
  onExitFullscreen,
  onZoomChange,
  onPanChange,
  onSelectRung,
  onSelectElement,
  onOpenContextMenu,
  onLayoutComputed,
  onDropCatalogueItem,
  onInsertCatalogueItem,
  onUpdateBranchPreview,
  onCommitBranchPreview,
  onCancelOperation,
  onBeginBranchPreview,
  onReorderElement,
  onCopySelection,
  onPasteClipboard,
  onDeleteSelection,
  onDuplicateRung,
  onToggleRungEnabled,
  onDeleteRung,
  onDismissBanner,
  canvasHostRef,
}) => {
  const latestLayoutRef = useRef<NetworkLayout | null>(null);
  const [layoutSnapshot, setLayoutSnapshot] = useState<NetworkLayout | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const handleLayout = (nextLayout: NetworkLayout) => {
    latestLayoutRef.current = nextLayout;
    setLayoutSnapshot(nextLayout);
    onLayoutComputed(nextLayout);
  };

  const displayOptions = useMemo(
    () => ({
      theme: viewport.theme,
      showGrid: viewport.showGrid,
      showDeviceLabels: viewport.showDeviceLabels,
      showComments: viewport.showComments,
      showRightRail: true,
      minCanvasWidth: 880,
    }),
    [viewport.theme, viewport.showGrid, viewport.showDeviceLabels, viewport.showComments]
  );

  const previewSpec: BranchPreviewSpec | null =
    operation.type === 'branch-preview' ? operation.preview : null;

  const previewRung: LadderRung | null = useMemo(() => {
    if (!previewSpec) return null;
    return network.rungs.find((r) => r.id === previewSpec.rungId) ?? null;
  }, [network.rungs, previewSpec]);

  const previewAnchors = useMemo(
    () => (previewRung ? listBranchAnchorOptions(previewRung) : null),
    [previewRung]
  );

  // SVG overlay for Parallel Branch Connection Preview (drawn in exact diagram SVG coordinates)
  const overlaySvg = useMemo(() => {
    if (!previewSpec || !layoutSnapshot) return null;
    const rungLayout = layoutSnapshot.rungs.find((r) => r.rung.id === previewSpec.rungId);
    if (!rungLayout) return null;

    const splitPt = resolvePreviewAnchorX(
      rungLayout,
      previewSpec.splitFromNodeId,
      'split',
      layoutSnapshot.leftRailX,
      layoutSnapshot.metrics.leadInWidth
    );
    const mergePt = resolvePreviewAnchorX(
      rungLayout,
      previewSpec.mergeToNodeId,
      'merge',
      layoutSnapshot.leftRailX,
      layoutSnapshot.metrics.leadInWidth
    );

    const desiredY =
      rungLayout.baseWireY +
      Math.max(1, rungLayout.rowCount) * layoutSnapshot.metrics.rowHeight -
      22;
    const maxSafeY = rungLayout.topY + rungLayout.height - 16;
    const previewY = Math.min(desiredY, maxSafeY);
    const minX = Math.min(splitPt.x, mergePt.x - 90);
    const maxX = Math.max(mergePt.x, minX + 110);
    const midX = (minX + maxX) / 2;
    const stroke = previewSpec.valid ? '#2563EB' : '#DC2626';

    return (
      <g data-testid="branch-preview-svg-overlay" style={{ pointerEvents: 'none' }}>
        <line
          x1={minX}
          y1={splitPt.y}
          x2={minX}
          y2={previewY}
          stroke={stroke}
          strokeWidth={2}
          strokeDasharray="5 3"
        />
        <line
          x1={minX}
          y1={previewY}
          x2={maxX}
          y2={previewY}
          stroke={stroke}
          strokeWidth={2}
          strokeDasharray="5 3"
        />
        <line
          x1={maxX}
          y1={previewY}
          x2={maxX}
          y2={mergePt.y}
          stroke={stroke}
          strokeWidth={2}
          strokeDasharray="5 3"
        />
        <circle cx={minX} cy={splitPt.y} r={4.5} fill={stroke} />
        <circle cx={maxX} cy={mergePt.y} r={4.5} fill={stroke} />
        <rect
          x={midX - 52}
          y={previewY - 11}
          width={104}
          height={22}
          rx={4}
          fill={previewSpec.valid ? '#EFF6FF' : '#FEF2F2'}
          stroke={stroke}
          strokeWidth={1.5}
        />
        <text
          x={midX}
          y={previewY + 3.5}
          textAnchor="middle"
          fill={stroke}
          fontFamily="ui-monospace, monospace"
          fontSize={9.5}
          fontWeight={700}
        >
          {previewSpec.elementSpec.shortCode} {previewSpec.defaultAddress.slice(0, 10)}
        </text>
      </g>
    );
  }, [previewSpec, layoutSnapshot]);

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (
      e.dataTransfer.types.includes('application/x-plc-catalogue') ||
      operation.type === 'dragging-catalogue'
    ) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!isDragOver) setIsDragOver(true);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const itemId =
      e.dataTransfer.getData('application/x-plc-catalogue') ||
      (operation.type === 'dragging-catalogue' ? operation.itemId : '');
    if (!itemId) return;

    const host = canvasHostRef.current;
    const layout = latestLayoutRef.current;
    if (!host || !layout || layout.rungs.length === 0) return;

    const rect = host.getBoundingClientRect();
    const svgX = (e.clientX - rect.left - viewport.panX) / viewport.zoom;
    const svgY = (e.clientY - rect.top - viewport.panY) / viewport.zoom;

    // Identify target rung and nearest element at drop coordinates
    const targetRungLayout =
      layout.rungs.find((r) => svgY >= r.topY && svgY <= r.topY + r.height) ??
      layout.rungs.find((r) => r.rung.id === selection.rungId) ??
      layout.rungs[0];

    const nearestEl = targetRungLayout.elements.find(
      (el) => svgX >= el.x && svgX <= el.x + el.width && svgY >= el.y && svgY <= el.y + el.height
    );

    onDropCatalogueItem(itemId, targetRungLayout.rung.id, nearestEl?.element.id);
  };

  const contextRung = contextMenu
    ? network.rungs.find((r) => r.id === contextMenu.rungId) ?? null
    : null;

  return (
    <div
      ref={canvasHostRef}
      className={`${
        isFullscreen
          ? 'fixed inset-0 z-50 h-screen w-screen bg-[#14171D]'
          : 'relative flex min-w-0 flex-1'
      } flex flex-col overflow-hidden`}
      onDragLeave={() => setIsDragOver(false)}
    >
      {isFullscreen && onExitFullscreen && (
        <button
          type="button"
          onClick={onExitFullscreen}
          className="fixed right-4 top-4 z-50 rounded-md border border-slate-700 bg-slate-900/90 px-3 py-1.5 text-xs font-semibold text-white shadow-lg hover:bg-slate-800"
        >
          Exit Fullscreen (Esc)
        </button>
      )}
      {/* Educational Safety Disclaimer Bar */}
      {safetyBanner && (
        <div className="flex items-center gap-2 border-b border-amber-500/30 bg-[#1B1F27] px-4 py-1.5 text-[11px] text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>{safetyBanner}</span>
        </div>
      )}

      {/* Transient Operation Status Banner (hidden while Branch Preview bar is already open) */}
      {statusBanner && !previewSpec && (
        <div
          role="status"
          data-testid="editor-status-banner"
          className={`flex items-center justify-between border-b px-4 py-1.5 text-xs ${
            statusBanner.level === 'error'
              ? 'border-red-700/70 bg-red-950/70 text-red-100'
              : statusBanner.level === 'warning'
                ? 'border-amber-600/60 bg-amber-950/60 text-amber-100'
                : statusBanner.level === 'success'
                  ? 'border-emerald-600/60 bg-emerald-950/60 text-emerald-100'
                  : 'border-blue-600/60 bg-[#1B2538] text-blue-100'
          }`}
        >
          <span>{statusBanner.text}</span>
          <button
            type="button"
            onClick={onDismissBanner}
            className="ml-3 text-[11px] font-semibold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Parallel Branch Connection Preview Bar (shown before committing) */}
      {previewSpec && previewAnchors && (
        <div
          data-testid="branch-preview-bar"
          className="flex items-center justify-between gap-2 border-b border-blue-500/60 bg-[#172133] px-3 py-1.5 text-xs text-white overflow-x-auto"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1 font-semibold text-blue-300 whitespace-nowrap shrink-0">
              <GitBranch className="h-3.5 w-3.5" />
              Branch Preview
            </span>

            <label className="flex items-center gap-1 text-[11px] text-[#B8C4D4] shrink-0">
              <span>Split:</span>
              <select
                aria-label="Preview Branch Split Node"
                value={previewSpec.splitFromNodeId}
                onChange={(e) => onUpdateBranchPreview({ splitFromNodeId: e.target.value })}
                className="max-w-[140px] rounded border border-[#334155] bg-[#0F141D] px-1.5 py-1 text-[11px] text-white"
              >
                {previewAnchors.splitOptions.map((opt) => (
                  <option key={opt.nodeId} value={opt.nodeId}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1 text-[11px] text-[#B8C4D4] shrink-0">
              <span>Merge:</span>
              <select
                aria-label="Preview Branch Merge Node"
                value={previewSpec.mergeToNodeId}
                onChange={(e) => onUpdateBranchPreview({ mergeToNodeId: e.target.value })}
                className="max-w-[160px] rounded border border-[#334155] bg-[#0F141D] px-1.5 py-1 text-[11px] text-white"
              >
                {previewAnchors.mergeOptions.map((opt) => (
                  <option key={opt.nodeId} value={opt.nodeId}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1 text-[11px] text-[#B8C4D4] shrink-0">
              <span>Type:</span>
              <select
                aria-label="Preview Branch Contact Type"
                value={previewSpec.elementSpec.id}
                onChange={(e) => {
                  const found = CONTACT_CATALOGUE.find((c) => c.id === e.target.value);
                  if (found) onUpdateBranchPreview({ elementSpec: found });
                }}
                className="max-w-[110px] rounded border border-[#334155] bg-[#0F141D] px-1.5 py-1 text-[11px] text-white"
              >
                {CONTACT_CATALOGUE.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.shortCode} · {c.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1 text-[11px] text-[#B8C4D4] shrink-0">
              <span>Addr:</span>
              <input
                type="text"
                aria-label="Preview Branch Address"
                value={previewSpec.defaultAddress}
                onChange={(e) => onUpdateBranchPreview({ defaultAddress: e.target.value })}
                className="w-24 rounded border border-[#334155] bg-[#0F141D] px-1.5 py-1 font-mono text-[11px] text-white"
              />
            </label>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={!previewSpec.valid}
              onClick={onCommitBranchPreview}
              className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40 whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" />
              Confirm Branch
            </button>
            <button
              type="button"
              onClick={onCancelOperation}
              className="inline-flex items-center gap-1 rounded border border-[#334155] bg-[#1E293B] px-2.5 py-1 text-[11px] text-[#D7DEE8] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Drag Drop Indicator */}
      {isDragOver && (
        <div className="pointer-events-none absolute inset-x-4 top-14 z-30 rounded border-2 border-dashed border-blue-500 bg-blue-50/90 px-4 py-2 text-center text-xs font-semibold text-blue-900">
          Drop instruction onto a rung to insert it into the structured ladder model
        </div>
      )}

      {/* Universal Phase 3 SVG Renderer Canvas */}
      <LadderRenderer
        network={network}
        display={displayOptions}
        selection={{
          selectedRungId: selection.rungId,
          selectedElementId: selection.elementId,
          selectedElementIds: selection.selectedElementIds,
        }}
        powerFlow={powerFlow}
        zoom={viewport.zoom}
        panX={viewport.panX}
        panY={viewport.panY}
        onZoomChange={onZoomChange}
        onPanChange={onPanChange}
        onSelectRung={(rungId) => {
          onOpenContextMenu(null);
          onSelectRung(rungId);
        }}
        onSelectElement={(rungId, elementId, evt) => {
          onOpenContextMenu(null);
          const additive = Boolean(evt?.shiftKey || evt?.ctrlKey || evt?.metaKey);
          onSelectElement(rungId, elementId, additive);
        }}
        onContextMenuRung={(rungId, evt) => {
          onSelectRung(rungId);
          onOpenContextMenu({
            x: evt.clientX,
            y: evt.clientY,
            targetKind: 'rung',
            rungId,
          });
        }}
        onContextMenuElement={(rungId, elementId, evt) => {
          onSelectElement(rungId, elementId, false);
          onOpenContextMenu({
            x: evt.clientX,
            y: evt.clientY,
            targetKind: 'element',
            rungId,
            elementId,
          });
        }}
        onLayoutComputed={handleLayout}
        overlaySvg={overlaySvg}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
      />

      {/* Interactive Context Menu */}
      {contextMenu && (
        <div
          role="menu"
          aria-label="Ladder Context Menu"
          style={{
            position: 'fixed',
            left: Math.min(contextMenu.x, typeof window !== 'undefined' ? window.innerWidth - 230 : contextMenu.x),
            top: Math.min(contextMenu.y, typeof window !== 'undefined' ? window.innerHeight - 320 : contextMenu.y),
          }}
          className="z-50 w-56 rounded border border-[#343E4E] bg-[#161B24] py-1 text-xs text-[#E2E8F0] shadow-2xl"
        >
          {contextMenu.targetKind === 'element' && contextMenu.elementId ? (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onInsertCatalogueItem('contact_no', {
                    rungId: contextMenu.rungId,
                    referenceElementId: contextMenu.elementId,
                    position: 'before',
                  });
                  onOpenContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#252D3B]"
              >
                <Plus className="h-3.5 w-3.5 text-blue-400" />
                Insert NO Contact Before
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onInsertCatalogueItem('contact_no', {
                    rungId: contextMenu.rungId,
                    referenceElementId: contextMenu.elementId,
                    position: 'after',
                  });
                  onOpenContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#252D3B]"
              >
                <Plus className="h-3.5 w-3.5 text-blue-400" />
                Insert NO Contact After
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onBeginBranchPreview(contextMenu.rungId, contextMenu.elementId);
                  onOpenContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#252D3B]"
              >
                <GitBranch className="h-3.5 w-3.5 text-blue-400" />
                Create Parallel Branch
              </button>
              <div className="my-1 border-t border-[#262D38]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onReorderElement(contextMenu.elementId!, -1);
                  onOpenContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#252D3B]"
              >
                Move Earlier
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onReorderElement(contextMenu.elementId!, 1);
                  onOpenContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#252D3B]"
              >
                Move Later
              </button>
              <div className="my-1 border-t border-[#262D38]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onCopySelection();
                  onOpenContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#252D3B]"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy (Ctrl+C)
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!canPaste}
                onClick={() => {
                  onPasteClipboard(contextMenu.rungId);
                  onOpenContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#252D3B] disabled:opacity-40"
              >
                Paste After (Ctrl+V)
              </button>
              <div className="my-1 border-t border-[#262D38]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onDeleteSelection();
                  onOpenContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-red-300 hover:bg-red-950/60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Element
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onInsertCatalogueItem('contact_no', { rungId: contextMenu.rungId, position: 'end' });
                  onOpenContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#252D3B]"
              >
                <Plus className="h-3.5 w-3.5 text-blue-400" />
                Append NO Contact
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onInsertCatalogueItem('coil_normal', { rungId: contextMenu.rungId, position: 'end' });
                  onOpenContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#252D3B]"
              >
                <Plus className="h-3.5 w-3.5 text-blue-400" />
                Append Output Coil
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onBeginBranchPreview(contextMenu.rungId, null);
                  onOpenContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#252D3B]"
              >
                <GitBranch className="h-3.5 w-3.5 text-blue-400" />
                Add Parallel Branch
              </button>
              <div className="my-1 border-t border-[#262D38]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onDuplicateRung(contextMenu.rungId);
                  onOpenContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#252D3B]"
              >
                Duplicate Rung
              </button>
              {contextRung && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onToggleRungEnabled(contextRung.id, !contextRung.enabled);
                    onOpenContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#252D3B]"
                >
                  {contextRung.enabled ? 'Disable Rung' : 'Enable Rung'}
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onDeleteRung(contextMenu.rungId);
                  onOpenContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-red-300 hover:bg-red-950/60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Rung
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
