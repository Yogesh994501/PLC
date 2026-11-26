import React from 'react';
import type { UniversalInstructionElement } from '../../../shared-types/src/index.ts';
import type { LadderThemeTokens } from '../types.ts';

export interface InstructionSymbolProps {
  element: UniversalInstructionElement;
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
  liveReadout?: string;
  onSelect?: (elementId: string, event?: React.MouseEvent) => void;
  onHover?: (elementId: string | null) => void;
  onContextMenu?: (elementId: string, event: React.MouseEvent) => void;
}

const CATEGORY_SHORT_TAG: Record<UniversalInstructionElement['category'], string> = {
  TIMER: 'TMR',
  COUNTER: 'CNT',
  COMPARE: 'CMP',
  ARITHMETIC: 'MATH',
  MOVE: 'MOV',
  SHIFT: 'SHF',
  DATA_CONVERSION: 'CONV',
  FUNCTION_BLOCK: 'FB',
};

export const InstructionSymbol: React.FC<InstructionSymbolProps> = React.memo(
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
    liveReadout,
    onSelect,
    onHover,
    onContextMenu,
  }) => {
    const leftX = x;
    const rightX = x + width;
    const boxW = Math.max(118, width - 26);
    const boxH = 44;
    const boxLeft = cx - boxW / 2;
    const boxTop = cy - boxH / 2;
    const headerH = 17;

    const stroke = missingDevice
      ? theme.missingDeviceColor
      : selected
        ? theme.selectionStroke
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
    const operandSummary =
      element.operands.length > 0
        ? element.operands
            .slice(0, 2)
            .map((op) => `${op.name}:${op.reference.address}`)
            .join('  ')
        : addressText;

    const ariaLabel = `Instruction ${element.category} ${element.opcode} ${addressText}`;

    return (
      <g
        role="button"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-pressed={selected}
        data-testid={`renderer-el-${element.id}`}
        data-element-kind="instruction"
        data-instruction-category={element.category}
        data-opcode={element.opcode}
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
        {/* Selection / Hover outer halo */}
        {(selected || hovered) && (
          <rect
            x={boxLeft - 4}
            y={boxTop - 4}
            width={boxW + 8}
            height={boxH + 8}
            rx={theme.name === 'modern' ? 6 : 2}
            fill={selected ? theme.selectionFill : theme.hoverFill}
            stroke={selected ? theme.selectionStroke : theme.hoverStroke}
            strokeWidth={selected ? 1.5 : 1}
            strokeDasharray={selected && theme.name === 'engineering' ? '4 2' : undefined}
          />
        )}

        {/* Lead wires */}
        <line
          x1={leftX}
          y1={cy}
          x2={boxLeft}
          y2={cy}
          stroke={wireStroke}
          strokeWidth={wireWidth}
        />
        <line
          x1={boxLeft + boxW}
          y1={cy}
          x2={rightX}
          y2={cy}
          stroke={wireStroke}
          strokeWidth={wireWidth}
        />

        {/* Instruction Block Container */}
        <rect
          x={boxLeft}
          y={boxTop}
          width={boxW}
          height={boxH}
          rx={theme.name === 'modern' ? 4 : 1.5}
          fill={energized ? theme.energizedFill : theme.instructionBg}
          stroke={stroke}
          strokeWidth={selected || energized ? 2 : 1.5}
        />

        {/* Instruction Header Strip */}
        <rect
          x={boxLeft + 0.75}
          y={boxTop + 0.75}
          width={boxW - 1.5}
          height={headerH}
          rx={theme.name === 'modern' ? 3 : 1}
          fill={energized ? theme.energizedFill : theme.instructionHeaderBg}
        />
        <line
          x1={boxLeft}
          y1={boxTop + headerH}
          x2={boxLeft + boxW}
          y2={boxTop + headerH}
          stroke={stroke}
          strokeWidth={1}
        />

        {/* Opcode (left) + Category tag (right) */}
        <text
          x={boxLeft + 7}
          y={boxTop + 12.5}
          fill={theme.symbolStroke}
          fontFamily={theme.fontMono}
          fontSize={10.5}
          fontWeight={700}
          style={{ userSelect: 'none' }}
        >
          {element.opcode}
        </text>
        <text
          x={boxLeft + boxW - 7}
          y={boxTop + 12.5}
          textAnchor="end"
          fill={theme.commentColor}
          fontFamily={theme.fontMono}
          fontSize={8.5}
          fontWeight={600}
          style={{ userSelect: 'none' }}
        >
          {CATEGORY_SHORT_TAG[element.category]}
        </text>

        {/* Device & Operands Row */}
        {showDeviceLabels && (
          <text
            x={cx}
            y={boxTop + headerH + 17}
            textAnchor="middle"
            fill={missingDevice ? theme.missingDeviceColor : theme.addressColor}
            fontFamily={theme.fontMono}
            fontSize={9.5}
            fontWeight={600}
            style={{ userSelect: 'none' }}
          >
            {operandSummary.length > 22 ? `${operandSummary.slice(0, 21)}…` : operandSummary}
          </text>
        )}

        {/* Live external timer/counter readout OR Symbol Name below block */}
        {liveReadout ? (
          <text
            x={cx}
            y={boxTop + boxH + 12}
            textAnchor="middle"
            fill={theme.energizedStroke}
            fontFamily={theme.fontMono}
            fontSize={9.5}
            fontWeight={700}
            style={{ userSelect: 'none' }}
          >
            {liveReadout}
          </text>
        ) : (
          showDeviceLabels &&
          symbolText && (
            <text
              x={cx}
              y={boxTop + boxH + 12}
              textAnchor="middle"
              fill={theme.symbolLabelColor}
              fontFamily={theme.fontSans}
              fontSize={9.5}
              fontWeight={600}
              style={{ userSelect: 'none' }}
            >
              {symbolText.length > 20 ? `${symbolText.slice(0, 19)}…` : symbolText}
            </text>
          )
        )}

        {/* Optional Comment */}
        {showComments && commentText && (
          <text
            x={cx}
            y={boxTop + boxH + 22}
            textAnchor="middle"
            fill={theme.commentColor}
            fontFamily={theme.fontSans}
            fontSize={8.5}
            style={{ userSelect: 'none' }}
          >
            {commentText.length > 24 ? `${commentText.slice(0, 23)}…` : commentText}
          </text>
        )}
      </g>
    );
  }
);

InstructionSymbol.displayName = 'InstructionSymbol';
