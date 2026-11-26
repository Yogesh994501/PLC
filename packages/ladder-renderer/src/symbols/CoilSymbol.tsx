import React from 'react';
import type { UniversalCoilElement } from '../../../shared-types/src/index.ts';
import type { LadderThemeTokens } from '../types.ts';

export interface CoilSymbolProps {
  element: UniversalCoilElement;
  x: number;
  cx: number;
  cy: number;
  width: number;
  theme: LadderThemeTokens;
  selected: boolean;
  hovered: boolean;
  disabled: boolean;
  energized: boolean;
  missingDevice: boolean;
  showDeviceLabels: boolean;
  showComments: boolean;
  onSelect?: (elementId: string, event?: React.MouseEvent) => void;
  onHover?: (elementId: string | null) => void;
  onContextMenu?: (elementId: string, event: React.MouseEvent) => void;
}

const ARC_HALF_H = 13;
const COIL_WIRE_GAP = 18;

export const CoilSymbol: React.FC<CoilSymbolProps> = React.memo(
  ({
    element,
    x,
    cx,
    cy,
    width,
    theme,
    selected,
    hovered,
    disabled,
    energized,
    missingDevice,
    showDeviceLabels,
    showComments,
    onSelect,
    onHover,
    onContextMenu,
  }) => {
    const leftX = x;
    const rightX = x + width;
    const stroke = missingDevice
      ? theme.missingDeviceColor
      : energized
        ? theme.energizedStroke
        : theme.symbolStroke;
    const wireStroke = missingDevice
      ? theme.missingDeviceColor
      : energized
        ? theme.energizedStroke
        : theme.wireStroke;
    const wireWidth = energized ? theme.energizedWidth : theme.wireWidth;

    const addressText = missingDevice ? 'MISSING DEV' : element.device.address;
    const symbolText = element.symbol || element.device.symbol || '';
    const commentText = element.comment || element.device.description || '';
    const modifierText =
      element.coilType === 'SET'
        ? 'S'
        : element.coilType === 'RESET'
          ? 'R'
          : element.coilType === 'NEGATED'
            ? '/'
            : '';

    const ariaLabel = `Coil ${element.coilType} ${addressText}${symbolText ? ` (${symbolText})` : ''}`;

    return (
      <g
        role="button"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-pressed={selected}
        data-testid={`renderer-el-${element.id}`}
        data-element-kind="coil"
        data-coil-type={element.coilType}
        data-selected={selected ? 'true' : 'false'}
        data-energized={energized ? 'true' : 'false'}
        data-missing-device={missingDevice ? 'true' : 'false'}
        opacity={disabled ? theme.disabledOpacity : 1}
        style={{ cursor: 'pointer', outline: 'none' }}
        onClick={(e) => {
          e.stopPropagation();
          onSelect?.(element.id, e);
        }}
        onContextMenu={(e) => {
          if (onContextMenu) {
            e.preventDefault();
            e.stopPropagation();
            onContextMenu(element.id, e);
          }
        }}
        onMouseEnter={() => onHover?.(element.id)}
        onMouseLeave={() => onHover?.(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect?.(element.id);
          }
        }}
      >
        {/* Backdrop */}
        <rect
          x={leftX + 5}
          y={cy - 31}
          width={width - 10}
          height={showComments && commentText ? 70 : 60}
          rx={theme.name === 'modern' ? 6 : 2}
          fill={
            selected
              ? theme.selectionFill
              : energized
                ? theme.energizedFill
                : hovered
                  ? theme.hoverFill
                  : 'transparent'
          }
          stroke={
            selected
              ? theme.selectionStroke
              : missingDevice
                ? theme.missingDeviceColor
                : hovered
                  ? theme.hoverStroke
                  : 'transparent'
          }
          strokeWidth={selected || missingDevice ? 1.6 : 1}
          strokeDasharray={selected && theme.name === 'engineering' ? '4 2' : undefined}
        />

        {/* Lead wires */}
        <line
          x1={leftX}
          y1={cy}
          x2={cx - COIL_WIRE_GAP}
          y2={cy}
          stroke={wireStroke}
          strokeWidth={wireWidth}
        />
        <line
          x1={cx + COIL_WIRE_GAP}
          y1={cy}
          x2={rightX}
          y2={cy}
          stroke={wireStroke}
          strokeWidth={wireWidth}
        />

        {/* Active coil highlight */}
        {energized && (
          <ellipse cx={cx} cy={cy} rx={15} ry={12} fill={theme.energizedFill} opacity={0.95} />
        )}

        {/* IEC 61131-3 Coil Arcs ( ) */}
        <path
          data-symbol-marker="coil-left-arc"
          d={`M ${cx - 11} ${cy - ARC_HALF_H} Q ${cx - 22} ${cy} ${cx - 11} ${cy + ARC_HALF_H}`}
          fill="none"
          stroke={stroke}
          strokeWidth={theme.symbolStrokeWidth}
        />
        <path
          data-symbol-marker="coil-right-arc"
          d={`M ${cx + 11} ${cy - ARC_HALF_H} Q ${cx + 22} ${cy} ${cx + 11} ${cy + ARC_HALF_H}`}
          fill="none"
          stroke={stroke}
          strokeWidth={theme.symbolStrokeWidth}
        />

        {/* Modifier letter: S (Set), R (Reset), / (Negated) */}
        {modifierText && (
          <text
            data-symbol-marker={`coil-mod-${element.coilType.toLowerCase()}`}
            x={cx}
            y={cy + 4}
            textAnchor="middle"
            fill={stroke}
            fontFamily={theme.fontMono}
            fontSize={12}
            fontWeight={700}
            style={{ userSelect: 'none' }}
          >
            {modifierText}
          </text>
        )}

        {/* Device Address above coil */}
        {showDeviceLabels && (
          <text
            x={cx}
            y={cy - 17}
            textAnchor="middle"
            fill={missingDevice ? theme.missingDeviceColor : theme.addressColor}
            fontFamily={theme.fontMono}
            fontSize={theme.name === 'engineering' ? 10.5 : 11.5}
            fontWeight={700}
            style={{ userSelect: 'none' }}
          >
            {addressText.length > 18 ? `${addressText.slice(0, 17)}…` : addressText}
          </text>
        )}

        {/* Symbol Name below coil */}
        {showDeviceLabels && symbolText && (
          <text
            x={cx}
            y={cy + 24}
            textAnchor="middle"
            fill={theme.symbolLabelColor}
            fontFamily={theme.fontSans}
            fontSize={theme.name === 'engineering' ? 9.5 : 10}
            fontWeight={600}
            style={{ userSelect: 'none' }}
          >
            {symbolText.length > 17 ? `${symbolText.slice(0, 16)}…` : symbolText}
          </text>
        )}

        {/* Optional Element Comment */}
        {showComments && commentText && (
          <text
            x={cx}
            y={cy + 34}
            textAnchor="middle"
            fill={theme.commentColor}
            fontFamily={theme.fontSans}
            fontSize={8.5}
            style={{ userSelect: 'none' }}
          >
            {commentText.length > 20 ? `${commentText.slice(0, 19)}…` : commentText}
          </text>
        )}
      </g>
    );
  }
);

CoilSymbol.displayName = 'CoilSymbol';
