import React from 'react';
import type { UniversalContactElement } from '../../../shared-types/src/index.ts';
import type { LadderThemeTokens } from '../types.ts';

export interface ContactSymbolProps {
  element: UniversalContactElement;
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

const PLATE_HALF_GAP = 12;
const PLATE_HALF_H = 13;

export const ContactSymbol: React.FC<ContactSymbolProps> = React.memo(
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
    const ariaLabel = `Contact ${element.contactType} ${addressText}${symbolText ? ` (${symbolText})` : ''}`;

    return (
      <g
        role="button"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-pressed={selected}
        data-testid={`renderer-el-${element.id}`}
        data-element-kind="contact"
        data-contact-type={element.contactType}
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
        {/* Selection / Hover / Energized Backdrop */}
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
          x2={cx - PLATE_HALF_GAP}
          y2={cy}
          stroke={wireStroke}
          strokeWidth={wireWidth}
        />
        <line
          x1={cx + PLATE_HALF_GAP}
          y1={cy}
          x2={rightX}
          y2={cy}
          stroke={wireStroke}
          strokeWidth={wireWidth}
        />

        {/* Active power-flow fill inside contact plates */}
        {energized && (
          <rect
            x={cx - PLATE_HALF_GAP}
            y={cy - PLATE_HALF_H}
            width={PLATE_HALF_GAP * 2}
            height={PLATE_HALF_H * 2}
            fill={theme.energizedFill}
            opacity={0.9}
          />
        )}

        {/* IEC 61131-3 Contact Vertical Plates */}
        <line
          x1={cx - PLATE_HALF_GAP}
          y1={cy - PLATE_HALF_H}
          x2={cx - PLATE_HALF_GAP}
          y2={cy + PLATE_HALF_H}
          stroke={stroke}
          strokeWidth={theme.symbolStrokeWidth}
        />
        <line
          x1={cx + PLATE_HALF_GAP}
          y1={cy - PLATE_HALF_H}
          x2={cx + PLATE_HALF_GAP}
          y2={cy + PLATE_HALF_H}
          stroke={stroke}
          strokeWidth={theme.symbolStrokeWidth}
        />

        {/* Normally Closed (NC) diagonal slash */}
        {element.contactType === 'NC' && (
          <line
            data-symbol-marker="nc-slash"
            x1={cx - PLATE_HALF_GAP + 2}
            y1={cy + PLATE_HALF_H - 2}
            x2={cx + PLATE_HALF_GAP - 2}
            y2={cy - PLATE_HALF_H + 2}
            stroke={stroke}
            strokeWidth={theme.symbolStrokeWidth - 0.2}
          />
        )}

        {/* Positive-Edge rising vector arrow */}
        {element.contactType === 'POSITIVE_EDGE' && (
          <g data-symbol-marker="pos-edge">
            <line
              x1={cx}
              y1={cy + 7}
              x2={cx}
              y2={cy - 7}
              stroke={stroke}
              strokeWidth={1.7}
            />
            <path
              d={`M ${cx - 4} ${cy - 2} L ${cx} ${cy - 7} L ${cx + 4} ${cy - 2}`}
              fill="none"
              stroke={stroke}
              strokeWidth={1.7}
              strokeLinejoin="round"
            />
          </g>
        )}

        {/* Negative-Edge falling vector arrow */}
        {element.contactType === 'NEGATIVE_EDGE' && (
          <g data-symbol-marker="neg-edge">
            <line
              x1={cx}
              y1={cy - 7}
              x2={cx}
              y2={cy + 7}
              stroke={stroke}
              strokeWidth={1.7}
            />
            <path
              d={`M ${cx - 4} ${cy + 2} L ${cx} ${cy + 7} L ${cx + 4} ${cy + 2}`}
              fill="none"
              stroke={stroke}
              strokeWidth={1.7}
              strokeLinejoin="round"
            />
          </g>
        )}

        {/* Device Address above symbol */}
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
            {addressText.length > 16 ? `${addressText.slice(0, 15)}…` : addressText}
          </text>
        )}

        {/* Symbol Name below contact */}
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
            {symbolText.length > 15 ? `${symbolText.slice(0, 14)}…` : symbolText}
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
            {commentText.length > 18 ? `${commentText.slice(0, 17)}…` : commentText}
          </text>
        )}
      </g>
    );
  }
);

ContactSymbol.displayName = 'ContactSymbol';
