import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LadderNetwork } from '../../shared-types/src/index.ts';
import { computeFitToContentTransform, computeNetworkLayout } from './layout.ts';
import { LadderDiagramSvg } from './LadderDiagramSvg.tsx';
import { resolveLadderTheme } from './themes.ts';
import type {
  ExternalPowerFlowState,
  LadderDisplayOptions,
  LadderSelectionState,
  NetworkLayout,
} from './types.ts';

export interface LadderRendererProps {
  network: LadderNetwork;
  display: LadderDisplayOptions;
  selection: LadderSelectionState;
  powerFlow?: ExternalPowerFlowState;
  zoom: number;
  panX: number;
  panY: number;
  onZoomChange: (nextZoom: number) => void;
  onPanChange: (nextPanX: number, nextPanY: number) => void;
  onSelectRung: (rungId: string | null) => void;
  onSelectElement: (rungId: string, elementId: string, event?: React.MouseEvent) => void;
  onContextMenuRung?: (rungId: string, event: React.MouseEvent) => void;
  onContextMenuElement?: (rungId: string, elementId: string, event: React.MouseEvent) => void;
  onLayoutComputed?: (layout: NetworkLayout) => void;
  overlaySvg?: React.ReactNode;
  svgRef?: React.RefObject<SVGSVGElement | null>;
  onDragOver?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDrop?: (e: React.DragEvent<HTMLDivElement>) => void;
  virtualizeThreshold?: number;
  className?: string;
}

/**
 * Interactive framework-agnostic React viewport wrapper for LadderDiagramSvg.
 * Supports smooth zoom, pointer-drag panning, fit-to-content, hover tracking,
 * and automatic virtualization for large ladder networks without mutating PLC logic.
 */
export const LadderRenderer: React.FC<LadderRendererProps> = ({
  network,
  display,
  selection,
  powerFlow,
  zoom,
  panX,
  panY,
  onZoomChange,
  onPanChange,
  onSelectRung,
  onSelectElement,
  onContextMenuRung,
  onContextMenuElement,
  onLayoutComputed,
  overlaySvg,
  svgRef,
  onDragOver,
  onDrop,
  virtualizeThreshold = 40,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredElementId, setHoveredElementId] = useState<string | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const panOriginRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 1000, height: 640 });

  const theme = useMemo(() => resolveLadderTheme(display.theme), [display.theme]);
  const layout = useMemo(
    () =>
      computeNetworkLayout(network, {
        minCanvasWidth: display.minCanvasWidth ?? 960,
      }),
    [network, display.minCanvasWidth]
  );

  useEffect(() => {
    onLayoutComputed?.(layout);
  }, [layout, onLayoutComputed]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) {
        setViewportSize({ width: rect.width, height: rect.height });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // Only start canvas pan when clicking background/wires (not interactive element buttons)
      const target = e.target as HTMLElement | null;
      if (target?.closest('[role="button"]') && e.button === 0 && !e.shiftKey) {
        return;
      }
      setIsPanning(true);
      panOriginRef.current = {
        x: e.clientX,
        y: e.clientY,
        panX,
        panY,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [panX, panY]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isPanning || !panOriginRef.current) return;
      const dx = e.clientX - panOriginRef.current.x;
      const dy = e.clientY - panOriginRef.current.y;
      onPanChange(Math.round(panOriginRef.current.panX + dx), Math.round(panOriginRef.current.panY + dy));
    },
    [isPanning, onPanChange]
  );

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (isPanning) {
      setIsPanning(false);
      panOriginRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if capture already released
      }
    }
  }, [isPanning]);

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.1 : -0.1;
        const next = Math.min(2.0, Math.max(0.35, Number((zoom + delta).toFixed(2))));
        onZoomChange(next);
      } else {
        onPanChange(Math.round(panX - e.deltaX * 0.6), Math.round(panY - e.deltaY * 0.6));
      }
    },
    [zoom, panX, panY, onZoomChange, onPanChange]
  );

  const visibleRange = useMemo(() => {
    if (layout.rungs.length <= virtualizeThreshold) return undefined;
    const startY = Math.max(0, (-panY) / zoom);
    const endY = startY + viewportSize.height / zoom;
    return { startY, endY };
  }, [layout.rungs.length, virtualizeThreshold, panY, zoom, viewportSize.height]);

  const mergedSelection: LadderSelectionState = useMemo(
    () => ({
      selectedRungId: selection.selectedRungId,
      selectedElementId: selection.selectedElementId,
      selectedElementIds: selection.selectedElementIds,
      hoveredElementId,
    }),
    [selection.selectedRungId, selection.selectedElementId, selection.selectedElementIds, hoveredElementId]
  );

  return (
    <div
      ref={containerRef}
      data-testid="ladder-renderer-viewport"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onClick={() => onSelectRung(null)}
      className={`relative flex-1 overflow-hidden select-none ${
        isPanning ? 'cursor-grabbing' : 'cursor-grab'
      } ${className}`}
      style={{ background: theme.canvasBg }}
    >
      <div
        data-testid="ladder-renderer-transform"
        style={{
          transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
          transformOrigin: '0 0',
          width: layout.totalWidth,
          height: layout.totalHeight,
        }}
      >
        <LadderDiagramSvg
          network={network}
          layout={layout}
          display={display}
          selection={mergedSelection}
          powerFlow={powerFlow}
          visibleRange={visibleRange}
          onSelectRung={onSelectRung}
          onSelectElement={onSelectElement}
          onHoverElement={setHoveredElementId}
          onContextMenuRung={onContextMenuRung}
          onContextMenuElement={onContextMenuElement}
          overlaySvg={overlaySvg}
          svgRef={svgRef}
        />
      </div>
    </div>
  );
};

export { computeFitToContentTransform };
