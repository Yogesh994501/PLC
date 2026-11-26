import React, { useMemo } from 'react';
import type { LadderNetwork } from '../../shared-types/src/index.ts';
import { computeNetworkLayout } from './layout.ts';
import { resolveLadderTheme } from './themes.ts';
import { ContactSymbol } from './symbols/ContactSymbol.tsx';
import { CoilSymbol } from './symbols/CoilSymbol.tsx';
import { InstructionSymbol } from './symbols/InstructionSymbol.tsx';
import type {
  ExternalPowerFlowState,
  LadderDisplayOptions,
  LadderSelectionState,
  LadderThemeTokens,
  NetworkLayout,
  RungLayout,
} from './types.ts';

export interface LadderDiagramSvgProps {
  network: LadderNetwork;
  /** Optional precomputed layout (if omitted, computed deterministically from network) */
  layout?: NetworkLayout;
  display: LadderDisplayOptions;
  selection?: LadderSelectionState;
  powerFlow?: ExternalPowerFlowState;
  /** Optional vertical scroll window for virtualizing very large ladder programs */
  visibleRange?: { startY: number; endY: number };
  onSelectRung?: (rungId: string) => void;
  onSelectElement?: (rungId: string, elementId: string, event?: React.MouseEvent) => void;
  onHoverElement?: (elementId: string | null) => void;
  onContextMenuRung?: (rungId: string, event: React.MouseEvent) => void;
  onContextMenuElement?: (rungId: string, elementId: string, event: React.MouseEvent) => void;
  /** Optional SVG overlay rendered in diagram coordinate space (e.g., branch connection preview, drop zones) */
  overlaySvg?: React.ReactNode;
  svgRef?: React.RefObject<SVGSVGElement | null>;
}

interface RungViewProps {
  rungLayout: RungLayout;
  leftRailX: number;
  rightRailX: number;
  gutterWidth: number;
  totalWidth: number;
  theme: LadderThemeTokens;
  display: LadderDisplayOptions;
  selectedRungId: string | null;
  selectedElementId: string | null;
  selectedElementIds: string[];
  hoveredElementId: string | null;
  powerFlow?: ExternalPowerFlowState;
  onSelectRung?: (rungId: string) => void;
  onSelectElement?: (rungId: string, elementId: string, event?: React.MouseEvent) => void;
  onHoverElement?: (elementId: string | null) => void;
  onContextMenuRung?: (rungId: string, event: React.MouseEvent) => void;
  onContextMenuElement?: (rungId: string, elementId: string, event: React.MouseEvent) => void;
}

const RungSvgGroup: React.FC<RungViewProps> = React.memo(
  ({
    rungLayout,
    leftRailX,
    rightRailX,
    gutterWidth,
    totalWidth,
    theme,
    display,
    selectedRungId,
    selectedElementId,
    selectedElementIds,
    hoveredElementId,
    powerFlow,
    onSelectRung,
    onSelectElement,
    onHoverElement,
    onContextMenuRung,
    onContextMenuElement,
  }) => {
    const { rung, topY, height, renderErrors } = rungLayout;
    const isRungSelected = selectedRungId === rung.id;
    const isDisabled = !rung.enabled;
    const isPowerActive = Boolean(powerFlow?.active) && !isDisabled;
    const isRungEnergized = isPowerActive && Boolean(powerFlow?.energizedRungIds?.[rung.id]);

    const headerWidth = rightRailX - leftRailX - 20;
    const titleWidthEst = Math.max(180, Math.min(340, rung.label.length * 7.2 + 24));
    const commentX = leftRailX + 20 + titleWidthEst;
    const remainingPx = Math.max(0, rightRailX - 22 - commentX);
    const maxCommentChars = Math.max(0, Math.floor(remainingPx / 6.1));
    const clippedComment =
      maxCommentChars > 8 && rung.comment.length > maxCommentChars
        ? `${rung.comment.slice(0, maxCommentChars - 1)}…`
        : rung.comment;

    return (
      <g
        data-testid={`renderer-rung-${rung.id}`}
        data-rung-number={rung.rungNumber}
        data-rung-selected={isRungSelected ? 'true' : 'false'}
        data-rung-disabled={isDisabled ? 'true' : 'false'}
        data-rung-has-error={renderErrors.length > 0 ? 'true' : 'false'}
        onClick={(e) => {
          e.stopPropagation();
          onSelectRung?.(rung.id);
        }}
        onContextMenu={(e) => {
          if (onContextMenuRung) {
            e.preventDefault();
            e.stopPropagation();
            onContextMenuRung(rung.id, e);
          }
        }}
      >
        {/* Selected rung highlight band */}
        {isRungSelected && (
          <rect
            x={gutterWidth + 1}
            y={topY}
            width={totalWidth - gutterWidth - 1}
            height={height}
            fill={theme.selectionFill}
            opacity={0.45}
          />
        )}

        {/* Horizontal rung divider */}
        <line
          x1={0}
          y1={topY + height}
          x2={totalWidth}
          y2={topY + height}
          stroke={theme.rungDividerColor}
          strokeWidth={1}
        />

        {/* Left Rung Number Gutter Cell */}
        <g
          role="button"
          tabIndex={0}
          aria-label={`Rung ${rung.rungNumber}: ${rung.label}`}
          style={{ cursor: 'pointer' }}
        >
          <rect
            x={0}
            y={topY}
            width={gutterWidth}
            height={height}
            fill={
              renderErrors.length > 0
                ? theme.errorBg
                : isRungSelected
                  ? theme.rungHeaderSelectedBg
                  : 'transparent'
            }
          />
          <text
            x={gutterWidth - 12}
            y={rungLayout.baseWireY + 4}
            textAnchor="end"
            fill={renderErrors.length > 0 ? theme.errorText : theme.rungNumberColor}
            fontFamily={theme.fontMono}
            fontSize={12}
            fontWeight={700}
            style={{ userSelect: 'none' }}
          >
            R{rung.rungNumber}
          </text>
          {isDisabled && (
            <text
              x={gutterWidth - 12}
              y={rungLayout.baseWireY + 18}
              textAnchor="end"
              fill={theme.commentColor}
              fontFamily={theme.fontMono}
              fontSize={8.5}
              fontWeight={600}
              style={{ userSelect: 'none' }}
            >
              OFF
            </text>
          )}
        </g>

        {/* Rung Header Bar (Title + Optional Comment) */}
        <rect
          x={leftRailX + 10}
          y={topY + 5}
          width={headerWidth}
          height={23}
          rx={theme.name === 'modern' ? 4 : 1.5}
          fill={
            renderErrors.length > 0
              ? theme.errorBg
              : isRungSelected
                ? theme.rungHeaderSelectedBg
                : theme.rungHeaderBg
          }
          stroke={renderErrors.length > 0 ? theme.errorBorder : theme.rungHeaderBorder}
          strokeWidth={1}
        />
        <text
          x={leftRailX + 20}
          y={topY + 20}
          fill={renderErrors.length > 0 ? theme.errorText : theme.rungNumberColor}
          fontFamily={theme.fontSans}
          fontSize={11}
          fontWeight={700}
          style={{ userSelect: 'none' }}
        >
          {rung.label}
          {isDisabled ? ' [DISABLED]' : ''}
        </text>
        {display.showComments && rung.comment && maxCommentChars > 8 && (
          <text
            x={commentX}
            y={topY + 20}
            fill={theme.commentColor}
            fontFamily={theme.fontSans}
            fontSize={10.5}
            style={{ userSelect: 'none' }}
          >
            {clippedComment}
          </text>
        )}

        {/* Explicit Rendering Error Card if Rung Connectivity Cannot Be Safely Rendered */}
        {renderErrors.length > 0 ? (
          <g data-testid={`renderer-error-${rung.id}`}>
            <rect
              x={leftRailX + 16}
              y={topY + 38}
              width={rightRailX - leftRailX - 32}
              height={Math.max(54, 34 + renderErrors.length * 20)}
              rx={4}
              fill={theme.errorBg}
              stroke={theme.errorBorder}
              strokeWidth={1.5}
              strokeDasharray="6 3"
            />
            <text
              x={leftRailX + 28}
              y={topY + 57}
              fill={theme.errorText}
              fontFamily={theme.fontMono}
              fontSize={11}
              fontWeight={700}
            >
              RENDER ERROR — UNSAFE LADDER CONNECTIVITY ({renderErrors.length})
            </text>
            {renderErrors.map((err, idx) => (
              <text
                key={`${err.errorCode}-${idx}`}
                x={leftRailX + 28}
                y={topY + 76 + idx * 19}
                fill={theme.errorText}
                fontFamily={theme.fontSans}
                fontSize={10.5}
              >
                [{err.errorCode}] {err.message}
              </text>
            ))}
          </g>
        ) : (
          <g opacity={isDisabled ? theme.disabledOpacity : 1}>
            {/* Electrical Wire Segments */}
            {rungLayout.wires.map((wire) => {
              const wireEnergized =
                isPowerActive &&
                (Boolean(powerFlow?.energizedWireKeys?.[wire.id]) ||
                  (wire.branchId
                    ? Boolean(powerFlow?.energizedBranchIds?.[wire.branchId])
                    : wire.wireKind === 'rail-lead' || isRungEnergized));
              const stroke = wireEnergized
                ? theme.energizedStroke
                : isPowerActive
                  ? theme.inactiveStroke
                  : theme.wireStroke;
              const strokeWidth = wireEnergized ? theme.energizedWidth : theme.wireWidth;
              return (
                <line
                  key={wire.id}
                  data-wire-kind={wire.wireKind}
                  data-branch-id={wire.branchId}
                  x1={wire.x1}
                  y1={wire.y1}
                  x2={wire.x2}
                  y2={wire.y2}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                  strokeLinecap="square"
                />
              );
            })}

            {/* Branch Split / Merge Electrical Junction Dots */}
            {rungLayout.junctions.map((dot) => {
              const dotHot =
                isPowerActive &&
                (dot.branchId
                  ? Boolean(powerFlow?.energizedBranchIds?.[dot.branchId]) || isRungEnergized
                  : isRungEnergized);
              return (
                <circle
                  key={dot.id}
                  data-junction-dot="true"
                  cx={dot.x}
                  cy={dot.y}
                  r={3}
                  fill={dotHot ? theme.energizedStroke : theme.wireStroke}
                />
              );
            })}

            {/* Positioned Contacts, Coils & Instructions */}
            {rungLayout.elements.map((pos) => {
              const el = pos.element;
              const isSelected =
                selectedElementId === el.id || selectedElementIds.includes(el.id);
              const isHovered = hoveredElementId === el.id;
              const isEnergized =
                isPowerActive && Boolean(powerFlow?.energizedElementIds?.[el.id]);

              if (el.kind === 'contact') {
                return (
                  <ContactSymbol
                    key={el.id}
                    element={el}
                    x={pos.x}
                    cx={pos.cx}
                    cy={pos.cy}
                    width={pos.width}
                    theme={theme}
                    selected={isSelected}
                    hovered={isHovered}
                    disabled={isDisabled}
                    energized={isEnergized}
                    missingDevice={pos.missingDevice}
                    showDeviceLabels={display.showDeviceLabels}
                    showComments={display.showComments}
                    onSelect={(id, evt) => onSelectElement?.(rung.id, id, evt)}
                    onHover={onHoverElement}
                    onContextMenu={
                      onContextMenuElement
                        ? (id, evt) => onContextMenuElement(rung.id, id, evt)
                        : undefined
                    }
                  />
                );
              }

              if (el.kind === 'coil') {
                return (
                  <CoilSymbol
                    key={el.id}
                    element={el}
                    x={pos.x}
                    cx={pos.cx}
                    cy={pos.cy}
                    width={pos.width}
                    theme={theme}
                    selected={isSelected}
                    hovered={isHovered}
                    disabled={isDisabled}
                    energized={isEnergized}
                    missingDevice={pos.missingDevice}
                    showDeviceLabels={display.showDeviceLabels}
                    showComments={display.showComments}
                    onSelect={(id, evt) => onSelectElement?.(rung.id, id, evt)}
                    onHover={onHoverElement}
                    onContextMenu={
                      onContextMenuElement
                        ? (id, evt) => onContextMenuElement(rung.id, id, evt)
                        : undefined
                    }
                  />
                );
              }

              const liveTimer = powerFlow?.liveTimerValues?.[el.device.address];
              const liveCounter = powerFlow?.liveCounterValues?.[el.device.address];
              const liveReadout = isPowerActive
                ? liveTimer
                  ? `${liveTimer.elapsed} / ${liveTimer.preset}${liveTimer.done ? ' DN' : ''}`
                  : liveCounter
                    ? `CV ${liveCounter.current} / ${liveCounter.preset}${liveCounter.done ? ' DN' : ''}`
                    : undefined
                : undefined;

              return (
                <InstructionSymbol
                  key={el.id}
                  element={el}
                  x={pos.x}
                  cx={pos.cx}
                  cy={pos.cy}
                  width={pos.width}
                  theme={theme}
                  selected={isSelected}
                  hovered={isHovered}
                  disabled={isDisabled}
                  energized={isEnergized}
                  missingDevice={pos.missingDevice}
                  showDeviceLabels={display.showDeviceLabels}
                  showComments={display.showComments}
                  liveReadout={liveReadout}
                  onSelect={(id, evt) => onSelectElement?.(rung.id, id, evt)}
                  onHover={onHoverElement}
                  onContextMenu={
                    onContextMenuElement
                      ? (id, evt) => onContextMenuElement(rung.id, id, evt)
                      : undefined
                  }
                />
              );
            })}
          </g>
        )}
      </g>
    );
  }
);

RungSvgGroup.displayName = 'RungSvgGroup';

export const LadderDiagramSvg: React.FC<LadderDiagramSvgProps> = React.memo(
  ({
    network,
    layout: providedLayout,
    display,
    selection,
    powerFlow,
    visibleRange,
    onSelectRung,
    onSelectElement,
    onHoverElement,
    onContextMenuRung,
    onContextMenuElement,
    overlaySvg,
    svgRef,
  }) => {
    const theme = useMemo(() => resolveLadderTheme(display.theme), [display.theme]);
    const layout = useMemo(
      () =>
        providedLayout ??
        computeNetworkLayout(network, { minCanvasWidth: display.minCanvasWidth ?? 960 }),
      [providedLayout, network, display.minCanvasWidth]
    );

    const renderedRungs = useMemo(() => {
      if (!visibleRange) return layout.rungs;
      const buffer = 280;
      return layout.rungs.filter(
        (r) =>
          r.topY + r.height >= visibleRange.startY - buffer &&
          r.topY <= visibleRange.endY + buffer
      );
    }, [layout.rungs, visibleRange]);

    const leftRailStroke = powerFlow?.active ? theme.energizedStroke : theme.railStroke;
    const gridPatternId = `ladder-grid-${theme.name}-${network.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;

    return (
      <svg
        ref={svgRef}
        xmlns="http://www.w3.org/2000/svg"
        width={layout.totalWidth}
        height={layout.totalHeight}
        viewBox={`0 0 ${layout.totalWidth} ${layout.totalHeight}`}
        role="img"
        aria-label={`Ladder diagram for network ${network.name}`}
        data-testid="universal-ladder-svg"
        data-theme={theme.name}
        data-network-id={network.id}
        style={{ display: 'block', background: theme.canvasBg }}
      >
        <defs>
          <pattern id={gridPatternId} width="24" height="24" patternUnits="userSpaceOnUse">
            <path
              d="M 24 0 L 0 0 0 24"
              fill="none"
              stroke={theme.gridColor}
              strokeWidth="1"
            />
          </pattern>
        </defs>

        {/* Canvas Sheet Background */}
        <rect
          x={0}
          y={0}
          width={layout.totalWidth}
          height={layout.totalHeight}
          fill={theme.canvasBg}
        />

        {/* Optional Subtle Engineering Grid */}
        {display.showGrid && (
          <rect
            data-testid="ladder-grid-layer"
            x={layout.metrics.gutterWidth}
            y={0}
            width={layout.totalWidth - layout.metrics.gutterWidth}
            height={layout.totalHeight}
            fill={`url(#${gridPatternId})`}
          />
        )}

        {/* Left Rung Number Gutter */}
        <rect
          x={0}
          y={0}
          width={layout.metrics.gutterWidth}
          height={layout.totalHeight}
          fill={theme.gutterBg}
        />
        <line
          x1={layout.metrics.gutterWidth}
          y1={0}
          x2={layout.metrics.gutterWidth}
          y2={layout.totalHeight}
          stroke={theme.gutterBorder}
          strokeWidth={1}
        />

        {/* Left Vertical Power Rail */}
        <line
          data-testid="left-power-rail"
          x1={layout.leftRailX}
          y1={12}
          x2={layout.leftRailX}
          y2={layout.endRungY + 34}
          stroke={leftRailStroke}
          strokeWidth={theme.railWidth}
        />

        {/* Right Vertical Power Rail */}
        {display.showRightRail && (
          <line
            data-testid="right-power-rail"
            x1={layout.rightRailX}
            y1={12}
            x2={layout.rightRailX}
            y2={layout.endRungY + 34}
            stroke={theme.railStroke}
            strokeWidth={theme.railWidth}
          />
        )}

        {/* Rendered Rungs */}
        {renderedRungs.map((rungLayout) => (
          <RungSvgGroup
            key={rungLayout.rung.id}
            rungLayout={rungLayout}
            leftRailX={layout.leftRailX}
            rightRailX={layout.rightRailX}
            gutterWidth={layout.metrics.gutterWidth}
            totalWidth={layout.totalWidth}
            theme={theme}
            display={display}
            selectedRungId={selection?.selectedRungId ?? null}
            selectedElementId={selection?.selectedElementId ?? null}
            selectedElementIds={selection?.selectedElementIds ?? []}
            hoveredElementId={selection?.hoveredElementId ?? null}
            powerFlow={powerFlow}
            onSelectRung={onSelectRung}
            onSelectElement={onSelectElement}
            onHoverElement={onHoverElement}
            onContextMenuRung={onContextMenuRung}
            onContextMenuElement={onContextMenuElement}
          />
        ))}

        {/* Optional Editor Overlay Layer (Branch Connection Previews / Drop Targets) */}
        {overlaySvg}

        {/* Standard END Rung Termination */}
        <g data-testid="end-rung">
          <text
            x={layout.metrics.gutterWidth - 12}
            y={layout.endRungY + 22}
            textAnchor="end"
            fill={theme.commentColor}
            fontFamily={theme.fontMono}
            fontSize={11}
            fontWeight={700}
            style={{ userSelect: 'none' }}
          >
            END
          </text>
          <line
            x1={layout.leftRailX}
            y1={layout.endRungY + 18}
            x2={layout.rightRailX - 114}
            y2={layout.endRungY + 18}
            stroke={theme.commentColor}
            strokeWidth={1.5}
          />
          <rect
            x={layout.rightRailX - 114}
            y={layout.endRungY + 5}
            width={74}
            height={26}
            rx={theme.name === 'modern' ? 3 : 1.5}
            fill={theme.rungHeaderBg}
            stroke={theme.railStroke}
            strokeWidth={1.5}
          />
          <text
            x={layout.rightRailX - 77}
            y={layout.endRungY + 22}
            textAnchor="middle"
            fill={theme.rungNumberColor}
            fontFamily={theme.fontMono}
            fontSize={11}
            fontWeight={700}
            style={{ userSelect: 'none' }}
          >
            END
          </text>
          <line
            x1={layout.rightRailX - 40}
            y1={layout.endRungY + 18}
            x2={layout.rightRailX}
            y2={layout.endRungY + 18}
            stroke={theme.commentColor}
            strokeWidth={1.5}
          />
        </g>
      </svg>
    );
  }
);

LadderDiagramSvg.displayName = 'LadderDiagramSvg';
