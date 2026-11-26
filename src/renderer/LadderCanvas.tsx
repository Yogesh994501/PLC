import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LadderElement,
  LadderRung,
  LadderSeriesNode,
  PLCProject,
  SimulationState,
  ValidationIssue,
} from '../core/types';
import { computeRungStepNumbers, getActiveNetworkRungs } from '../core/ladder-ops';
import { getManufacturerAdapter } from '../manufacturers/registry';
import { DiagramViewMode } from '../store/usePlcStore';

interface LadderCanvasProps {
  project: PLCProject;
  viewMode: DiagramViewMode;
  zoom: number;
  showGrid?: boolean;
  fitWidthSignal?: number;
  fitHeightSignal?: number;
  centerSignal?: number;
  isFullscreen?: boolean;
  onExitFullscreen?: () => void;
  onAutoZoom?: (nextZoom: number) => void;
  selectedRungId: string | null;
  selectedElementId: string | null;
  simulation: SimulationState;
  validationIssues: ValidationIssue[];
  onSelectRung: (rungId: string) => void;
  onSelectElement: (rungId: string, elementId: string) => void;
  onUpdateElementAddress: (elementId: string, newAddress: string) => void;
  onToggleSimInput: (address: string) => void;
  onAddRung: (afterRungId?: string) => void;
  svgRef?: React.RefObject<SVGSVGElement | null>;
}

const CELL_W = 112;
const INST_W = 148;
const BRANCH_ROW_H = 68;
const RUNG_HEADER_H = 34;
const RUNG_PAD_TOP = 26;
const RUNG_PAD_BOTTOM = 26;
const GUTTER_W = 60;
const LEFT_RAIL_X = 72;
const OUTPUT_COL_W = 152;
const MIN_CANVAS_W = 860;

interface NodeLayout {
  width: number;
  height: number;
  rowCount: number;
}

function measureSeries(nodes: LadderSeriesNode[]): NodeLayout {
  if (nodes.length === 0) return { width: CELL_W, height: BRANCH_ROW_H, rowCount: 1 };
  let totalW = 0;
  let maxRows = 1;
  for (const n of nodes) {
    if (n.nodeType === 'element') {
      totalW += n.element.kind === 'instruction' ? INST_W : CELL_W;
    } else {
      let maxBranchW = CELL_W;
      let sumRows = 0;
      for (const br of n.branches) {
        const m = measureSeries(br);
        if (m.width > maxBranchW) maxBranchW = m.width;
        sumRows += m.rowCount;
      }
      totalW += maxBranchW + 32; // padding for left/right branch vertical rails
      if (sumRows > maxRows) maxRows = sumRows;
    }
  }
  return {
    width: Math.max(CELL_W, totalW),
    height: maxRows * BRANCH_ROW_H,
    rowCount: maxRows,
  };
}

export const LadderCanvas: React.FC<LadderCanvasProps> = ({
  project,
  viewMode,
  zoom,
  showGrid = true,
  fitWidthSignal = 0,
  fitHeightSignal = 0,
  centerSignal = 0,
  isFullscreen = false,
  onExitFullscreen,
  onAutoZoom,
  selectedRungId,
  selectedElementId,
  simulation,
  validationIssues,
  onSelectRung,
  onSelectElement,
  onUpdateElementAddress,
  onToggleSimInput,
  onAddRung,
  svgRef,
}) => {
  const internalSvgRef = useRef<SVGSVGElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeSvgRef = svgRef ?? internalSvgRef;
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef({ x: 0, y: 0, scrollLeft: 0, scrollTop: 0 });
  const [inlineEdit, setInlineEdit] = useState<{
    elementId: string;
    value: string;
    x: number;
    y: number;
  } | null>(null);

  // Track live canvas container size whenever sidebars/bottom panels collapse, expand, or resize
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const updateSize = () => {
      setContainerSize({ width: el.clientWidth, height: el.clientHeight });
    };
    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => updateSize());
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  const adapter = getManufacturerAdapter(project.manufacturer);
  const rungs = getActiveNetworkRungs(project);
  const stepNumbers = useMemo(() => computeRungStepNumbers(rungs), [rungs]);
  const symbolMap = useMemo(
    () => new Map(project.symbols.map((s) => [s.address.toUpperCase(), s])),
    [project.symbols]
  );

  const issueByElement = useMemo(() => {
    const map = new Map<string, ValidationIssue>();
    for (const issue of validationIssues) {
      if (issue.elementId) {
        const existing = map.get(issue.elementId);
        if (!existing || issue.severity === 'error') {
          map.set(issue.elementId, issue);
        }
      }
    }
    return map;
  }, [validationIssues]);

  const issueByRung = useMemo(() => {
    const map = new Map<string, ValidationIssue[]>();
    for (const issue of validationIssues) {
      if (issue.rungId) {
        const arr = map.get(issue.rungId) ?? [];
        arr.push(issue);
        map.set(issue.rungId, arr);
      }
    }
    return map;
  }, [validationIssues]);

  // Compute full deterministic SVG geometry for all rungs
  const layout = useMemo(() => {
    let maxInputW = 0;
    const rungMetas = rungs.map((rung) => {
      const seriesMetrics = measureSeries(rung.inputNodes);
      if (seriesMetrics.width > maxInputW) maxInputW = seriesMetrics.width;
      const outRows = Math.max(1, rung.outputs.length);
      const totalRows = Math.max(seriesMetrics.rowCount, outRows);
      const height = RUNG_HEADER_H + RUNG_PAD_TOP + totalRows * BRANCH_ROW_H + RUNG_PAD_BOTTOM;
      return { rung, seriesMetrics, totalRows, height };
    });

    const minRightRailX = Math.max(
      MIN_CANVAS_W - 36,
      LEFT_RAIL_X + 28 + maxInputW + 48 + OUTPUT_COL_W
    );
    const minTotalW = minRightRailX + 36;
    const dynamicRightRailX =
      containerSize.width > 0
        ? Math.min(1560, Math.floor(containerSize.width / zoom) - 36)
        : minRightRailX;
    const rightRailX = Math.max(minRightRailX, dynamicRightRailX);
    const totalW = rightRailX + 36;
    let cursorY = 16;
    const positioned = rungMetas.map((m) => {
      const topY = cursorY;
      cursorY += m.height;
      return { ...m, topY };
    });
    // Room for END rung
    const endY = cursorY + 12;
    const totalH = endY + 56;
    return { positioned, rightRailX, totalW, minTotalW, totalH, endY };
  }, [rungs, containerSize.width, zoom]);

  // Fit ladder diagram width cleanly to available container width when requested
  useEffect(() => {
    if (!fitWidthSignal || !onAutoZoom) return;
    const el = scrollContainerRef.current;
    const availW = el ? el.clientWidth : containerSize.width;
    if (availW > 80 && layout.minTotalW > 0) {
      const fitted = Math.min(1.5, Math.max(0.45, (availW - 8) / layout.minTotalW));
      onAutoZoom(Number(fitted.toFixed(2)));
    }
  }, [fitWidthSignal, layout.minTotalW, onAutoZoom]);

  // Fit vertical stack height into available container height when requested
  useEffect(() => {
    if (!fitHeightSignal || !onAutoZoom) return;
    const el = scrollContainerRef.current;
    const availH = el ? el.clientHeight : containerSize.height;
    if (availH > 80 && layout.totalH > 0) {
      const fitted = Math.min(1.5, Math.max(0.45, (availH - 12) / layout.totalH));
      onAutoZoom(Number(fitted.toFixed(2)));
    }
  }, [fitHeightSignal, layout.totalH, onAutoZoom]);

  // Center diagram and reset pan offsets
  useEffect(() => {
    if (!centerSignal) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    const maxScrollLeft = Math.max(0, el.scrollWidth - el.clientWidth);
    el.scrollTo({
      left: Math.round(maxScrollLeft / 2),
      top: 0,
      behavior: 'smooth',
    });
  }, [centerSignal]);

  const sheetWidth = Math.max(
    layout.totalW,
    containerSize.width > 0 ? Math.floor(containerSize.width / zoom) : layout.totalW
  );
  const sheetHeight = Math.max(
    layout.totalH,
    containerSize.height > 0 ? Math.floor(containerSize.height / zoom) : layout.totalH
  );

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    // Middle-click or Alt+Left-click pans the engineering canvas
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      const el = scrollContainerRef.current;
      if (!el) return;
      e.preventDefault();
      setIsPanning(true);
      panStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        scrollLeft: el.scrollLeft,
        scrollTop: el.scrollTop,
      };
      const onMove = (ev: MouseEvent) => {
        el.scrollLeft = panStartRef.current.scrollLeft - (ev.clientX - panStartRef.current.x);
        el.scrollTop = panStartRef.current.scrollTop - (ev.clientY - panStartRef.current.y);
      };
      const onUp = () => {
        setIsPanning(false);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    }
  };

  const isSimActive = simulation.running || simulation.scanCount > 0;
  const wireNormal = '#1E293B';
  const wireHot = '#16A34A';
  const railColor = isSimActive ? wireHot : '#0F172A';

  const commitInlineEdit = () => {
    if (inlineEdit && inlineEdit.value.trim()) {
      onUpdateElementAddress(inlineEdit.elementId, inlineEdit.value.trim().toUpperCase());
    }
    setInlineEdit(null);
  };

  const renderElementSvg = (
    el: LadderElement,
    rung: LadderRung,
    cx: number,
    cy: number,
    slotW: number,
    isOutput: boolean
  ) => {
    const isSelected = selectedElementId === el.id;
    const issue = issueByElement.get(el.id);
    const isEnergized = isSimActive && Boolean(simulation.energizedElements[el.id]);
    const addr = el.address.trim().toUpperCase();
    const symInfo = symbolMap.get(addr);
    const displaySymbol = el.symbol || symInfo?.symbol || '';
    const isInputDevice =
      el.kind === 'contact' &&
      (symInfo?.category === 'INPUT' ||
        /^(X\d+|%I|%IX|LOCAL:1:I|I_)/i.test(addr));

    const strokeColor =
      issue?.severity === 'error'
        ? '#DC2626'
        : isEnergized
          ? wireHot
          : wireNormal;

    const handleClick = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (simulation.running && isInputDevice) {
        onToggleSimInput(addr);
      }
      onSelectElement(rung.id, el.id);
    };

    const handleDoubleClick = (e: React.MouseEvent) => {
      e.stopPropagation();
      setInlineEdit({
        elementId: el.id,
        value: el.address,
        x: cx,
        y: cy - 30,
      });
    };

    const leftX = cx - slotW / 2;
    const rightX = cx + slotW / 2;

    if (el.kind === 'contact') {
      const barGap = 11;
      const barH = 14;
      const ariaLabel = `Contact ${el.contactType} ${el.address}${displaySymbol ? ` ${displaySymbol}` : ''} on Rung ${rung.number}`;
      return (
        <g
          key={el.id}
          role="button"
          tabIndex={0}
          aria-label={ariaLabel}
          data-testid={`ladder-el-${el.id}`}
          className="cursor-pointer focus:outline-none"
          onClick={handleClick}
          onDoubleClick={handleDoubleClick}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelectElement(rung.id, el.id);
            }
          }}
        >
          {/* Hitbox & design card */}
          <rect
            x={cx - slotW / 2 + 4}
            y={cy - 28}
            width={slotW - 8}
            height={56}
            rx={viewMode === 'design' ? 6 : 2}
            fill={
              isSelected
                ? '#EFF6FF'
                : isEnergized
                  ? '#F0FDF4'
                  : viewMode === 'design'
                    ? '#F8FAFC'
                    : 'transparent'
            }
            stroke={
              isSelected
                ? '#2563EB'
                : issue?.severity === 'error'
                  ? '#DC2626'
                  : issue?.severity === 'warning'
                    ? '#D97706'
                    : viewMode === 'design'
                      ? '#E2E8F0'
                      : 'transparent'
            }
            strokeWidth={isSelected || issue ? 1.5 : 1}
            strokeDasharray={isSelected && viewMode === 'engineering' ? '4 2' : undefined}
          />

          {/* Connecting wires */}
          <line
            x1={leftX}
            y1={cy}
            x2={cx - barGap}
            y2={cy}
            stroke={strokeColor}
            strokeWidth={isEnergized ? 2.4 : 1.75}
          />
          <line
            x1={cx + barGap}
            y1={cy}
            x2={rightX}
            y2={cy}
            stroke={strokeColor}
            strokeWidth={isEnergized ? 2.4 : 1.75}
          />

          {/* Energized glow fill between contact bars */}
          {isEnergized && (
            <rect
              x={cx - barGap}
              y={cy - barH}
              width={barGap * 2}
              height={barH * 2}
              fill="#BBF7D0"
              opacity={0.75}
            />
          )}

          {/* Contact vertical plates */}
          <line
            x1={cx - barGap}
            y1={cy - barH}
            x2={cx - barGap}
            y2={cy + barH}
            stroke={strokeColor}
            strokeWidth={2.2}
          />
          <line
            x1={cx + barGap}
            y1={cy - barH}
            x2={cx + barGap}
            y2={cy + barH}
            stroke={strokeColor}
            strokeWidth={2.2}
          />

          {/* NC diagonal slash */}
          {el.contactType === 'NC' && (
            <line
              x1={cx - barGap + 2}
              y1={cy + barH - 2}
              x2={cx + barGap - 2}
              y2={cy - barH + 2}
              stroke={strokeColor}
              strokeWidth={1.8}
            />
          )}

          {/* Positive / Negative edge marker */}
          {el.contactType === 'POS_EDGE' && (
            <text
              x={cx}
              y={cy + 4}
              textAnchor="middle"
              className="font-mono text-[11px] font-bold select-none"
              fill={strokeColor}
            >
              ↑
            </text>
          )}
          {el.contactType === 'NEG_EDGE' && (
            <text
              x={cx}
              y={cy + 4}
              textAnchor="middle"
              className="font-mono text-[11px] font-bold select-none"
              fill={strokeColor}
            >
              ↓
            </text>
          )}

          {/* Device address above */}
          <text
            x={cx}
            y={cy - 17}
            textAnchor="middle"
            className="font-mono text-[11.5px] font-bold select-none"
            fill={issue?.severity === 'error' ? '#DC2626' : '#1D4ED8'}
          >
            {el.address}
          </text>

          {/* Symbol below */}
          {displaySymbol && (
            <text
              x={cx}
              y={cy + 25}
              textAnchor="middle"
              className="font-sans text-[10px] font-medium select-none"
              fill="#475569"
            >
              {displaySymbol.length > 14 ? `${displaySymbol.slice(0, 13)}…` : displaySymbol}
            </text>
          )}

          {/* Simulation clickable input hint */}
          {simulation.running && isInputDevice && (
            <text
              x={cx + slotW / 2 - 12}
              y={cy - 17}
              textAnchor="end"
              className="font-mono text-[9px] font-semibold select-none"
              fill={simulation.bits[addr] ? '#15803D' : '#64748B'}
            >
              {simulation.bits[addr] ? '1' : '0'}
            </text>
          )}

          {issue && (
            <g transform={`translate(${cx + slotW / 2 - 14}, ${cy - 26})`}>
              <circle
                cx={4}
                cy={4}
                r={6}
                fill={issue.severity === 'error' ? '#DC2626' : '#D97706'}
              />
              <text
                x={4}
                y={7.5}
                textAnchor="middle"
                fill="#FFFFFF"
                className="font-mono text-[9px] font-bold select-none"
              >
                !
              </text>
            </g>
          )}
        </g>
      );
    }

    if (el.kind === 'coil') {
      const arcR = 14;
      const ariaLabel = `Coil ${el.coilType} ${el.address}${displaySymbol ? ` ${displaySymbol}` : ''} on Rung ${rung.number}`;
      return (
        <g
          key={el.id}
          role="button"
          tabIndex={0}
          aria-label={ariaLabel}
          data-testid={`ladder-el-${el.id}`}
          className="cursor-pointer focus:outline-none"
          onClick={handleClick}
          onDoubleClick={handleDoubleClick}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelectElement(rung.id, el.id);
            }
          }}
        >
          <rect
            x={cx - slotW / 2 + 4}
            y={cy - 28}
            width={slotW - 8}
            height={56}
            rx={viewMode === 'design' ? 6 : 2}
            fill={
              isSelected
                ? '#EFF6FF'
                : isEnergized
                  ? '#F0FDF4'
                  : viewMode === 'design'
                    ? '#F8FAFC'
                    : 'transparent'
            }
            stroke={
              isSelected
                ? '#2563EB'
                : issue?.severity === 'error'
                  ? '#DC2626'
                  : issue?.severity === 'warning'
                    ? '#D97706'
                    : viewMode === 'design'
                      ? '#CBD5E1'
                      : 'transparent'
            }
            strokeWidth={isSelected || issue ? 1.5 : 1}
            strokeDasharray={isSelected && viewMode === 'engineering' ? '4 2' : undefined}
          />

          {/* Wires */}
          <line
            x1={leftX}
            y1={cy}
            x2={cx - 17}
            y2={cy}
            stroke={strokeColor}
            strokeWidth={isEnergized ? 2.4 : 1.75}
          />
          <line
            x1={cx + 17}
            y1={cy}
            x2={rightX}
            y2={cy}
            stroke={strokeColor}
            strokeWidth={isEnergized ? 2.4 : 1.75}
          />

          {/* Energized coil fill */}
          {isEnergized && (
            <ellipse cx={cx} cy={cy} rx={15} ry={13} fill="#BBF7D0" opacity={0.85} />
          )}

          {/* Left parenthesis ( and Right parenthesis ) */}
          <path
            d={`M ${cx - 11} ${cy - arcR} Q ${cx - 21} ${cy} ${cx - 11} ${cy + arcR}`}
            fill="none"
            stroke={strokeColor}
            strokeWidth={2.2}
          />
          <path
            d={`M ${cx + 11} ${cy - arcR} Q ${cx + 21} ${cy} ${cx + 11} ${cy + arcR}`}
            fill="none"
            stroke={strokeColor}
            strokeWidth={2.2}
          />

          {/* Coil modifier (S, R, /) */}
          {el.coilType !== 'OUT' && (
            <text
              x={cx}
              y={cy + 4}
              textAnchor="middle"
              className="font-mono text-[12px] font-bold select-none"
              fill={strokeColor}
            >
              {el.coilType === 'SET' ? 'S' : el.coilType === 'RST' ? 'R' : '/'}
            </text>
          )}

          {/* Address above */}
          <text
            x={cx}
            y={cy - 17}
            textAnchor="middle"
            className="font-mono text-[11.5px] font-bold select-none"
            fill={issue?.severity === 'error' ? '#DC2626' : '#1D4ED8'}
          >
            {el.address}
          </text>

          {/* Symbol below */}
          {displaySymbol && (
            <text
              x={cx}
              y={cy + 25}
              textAnchor="middle"
              className="font-sans text-[10px] font-medium select-none"
              fill="#475569"
            >
              {displaySymbol.length > 16 ? `${displaySymbol.slice(0, 15)}…` : displaySymbol}
            </text>
          )}

          {issue && (
            <g transform={`translate(${cx + slotW / 2 - 14}, ${cy - 26})`}>
              <circle
                cx={4}
                cy={4}
                r={6}
                fill={issue.severity === 'error' ? '#DC2626' : '#D97706'}
              />
              <text
                x={4}
                y={7.5}
                textAnchor="middle"
                fill="#FFFFFF"
                className="font-mono text-[9px] font-bold select-none"
              >
                !
              </text>
            </g>
          )}
        </g>
      );
    }

    // Instruction Block (TON, TOF, CTU, CTD, CMP, MOV, ADD, SUB)
    const boxW = isOutput ? slotW - 22 : INST_W - 20;
    const boxH = 34;
    const timerState = simulation.timers[addr];
    const counterState = simulation.counters[addr];
    const opLabel =
      el.op === 'CMP_EQ' ? '=' : el.op === 'CMP_GT' ? '>' : el.op === 'CMP_LT' ? '<' : el.op;

    const paramSummary =
      el.op === 'TON' || el.op === 'TOF' || el.op === 'CTU' || el.op === 'CTD'
        ? `${el.address}  ${el.params.presetOrSrcA}`
        : el.op === 'MOV'
          ? `${el.params.presetOrSrcA} → ${el.address}`
          : `${el.params.presetOrSrcA} ${opLabel} ${el.params.srcB ?? '0'}`;

    const ariaLabel = `Instruction ${el.op} ${el.address} ${el.params.presetOrSrcA} on Rung ${rung.number}`;

    return (
      <g
        key={el.id}
        role="button"
        tabIndex={0}
        aria-label={ariaLabel}
        data-testid={`ladder-el-${el.id}`}
        className="cursor-pointer focus:outline-none"
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectElement(rung.id, el.id);
          }
        }}
      >
        <line
          x1={leftX}
          y1={cy}
          x2={cx - boxW / 2}
          y2={cy}
          stroke={strokeColor}
          strokeWidth={isEnergized ? 2.4 : 1.75}
        />
        <line
          x1={cx + boxW / 2}
          y1={cy}
          x2={rightX}
          y2={cy}
          stroke={strokeColor}
          strokeWidth={isEnergized ? 2.4 : 1.75}
        />

        {/* GX Works3 Bracketed Instruction Box */}
        <rect
          x={cx - boxW / 2}
          y={cy - boxH / 2}
          width={boxW}
          height={boxH}
          rx={viewMode === 'design' ? 5 : 2}
          fill={
            isSelected
              ? '#EFF6FF'
              : isEnergized
                ? '#DCFCE7'
                : viewMode === 'design'
                  ? '#F0F9FF'
                  : '#FFFFFF'
          }
          stroke={
            isSelected
              ? '#2563EB'
              : issue?.severity === 'error'
                ? '#DC2626'
                : isEnergized
                  ? '#16A34A'
                  : '#1E293B'
          }
          strokeWidth={isSelected || isEnergized ? 2 : 1.5}
        />

        {/* Instruction Opcode + Operands */}
        <text
          x={cx - boxW / 2 + 8}
          y={cy + 4}
          className="font-mono text-[11px] font-bold select-none"
          fill="#0F172A"
        >
          {opLabel}
        </text>
        <text
          x={cx + boxW / 2 - 8}
          y={cy + 4}
          textAnchor="end"
          className="font-mono text-[11px] font-semibold select-none"
          fill="#1D4ED8"
        >
          {paramSummary}
        </text>

        {/* Live Timer / Counter runtime progress below instruction */}
        {isSimActive && timerState && (
          <g>
            <rect
              x={cx - boxW / 2}
              y={cy + boxH / 2 + 3}
              width={boxW}
              height={4}
              rx={2}
              fill="#E2E8F0"
            />
            <rect
              x={cx - boxW / 2}
              y={cy + boxH / 2 + 3}
              width={
                boxW *
                Math.min(1, timerState.presetMs > 0 ? timerState.elapsedMs / timerState.presetMs : 0)
              }
              height={4}
              rx={2}
              fill={timerState.done ? '#16A34A' : '#2563EB'}
            />
            <text
              x={cx}
              y={cy + boxH / 2 + 17}
              textAnchor="middle"
              className="font-mono text-[9.5px] font-semibold select-none"
              fill={timerState.done ? '#15803D' : '#1D4ED8'}
            >
              {(timerState.elapsedMs / 1000).toFixed(1)}s / {(timerState.presetMs / 1000).toFixed(1)}s
              {timerState.done ? ' DONE' : ''}
            </text>
          </g>
        )}

        {isSimActive && counterState && (
          <text
            x={cx}
            y={cy + boxH / 2 + 14}
            textAnchor="middle"
            className="font-mono text-[10px] font-semibold select-none"
            fill={counterState.done ? '#15803D' : '#1D4ED8'}
          >
            CV: {counterState.current} / {counterState.preset}
          </text>
        )}

        {!isSimActive && displaySymbol && (
          <text
            x={cx}
            y={cy + boxH / 2 + 13}
            textAnchor="middle"
            className="font-sans text-[10px] font-medium select-none"
            fill="#475569"
          >
            {displaySymbol}
          </text>
        )}
      </g>
    );
  };

  /** Recursively render a series chain of elements and parallel OR-branches */
  const renderSeriesNodes = (
    nodes: LadderSeriesNode[],
    rung: LadderRung,
    startX: number,
    baseY: number,
    endX: number,
    powerColor: string
  ): React.ReactNode => {
    if (nodes.length === 0) {
      return (
        <line
          x1={startX}
          y1={baseY}
          x2={endX}
          y2={baseY}
          stroke={powerColor}
          strokeWidth={1.75}
        />
      );
    }

    const parts: React.ReactNode[] = [];
    let cursorX = startX;

    nodes.forEach((node) => {
      if (node.nodeType === 'element') {
        const w = node.element.kind === 'instruction' ? INST_W : CELL_W;
        parts.push(
          renderElementSvg(node.element, rung, cursorX + w / 2, baseY, w, false)
        );
        cursorX += w;
      } else {
        // Parallel OR-branch block
        const branchMetrics = node.branches.map((br) => measureSeries(br));
        const maxBrW = Math.max(CELL_W, ...branchMetrics.map((m) => m.width));
        const leftBusX = cursorX + 16;
        const rightBusX = leftBusX + maxBrW;

        // Lead wire into left split bus
        const anyBranchHot =
          isSimActive &&
          node.branches.some((_, idx) => Boolean(simulation.energizedBranches[`${node.id}:${idx}`]));
        const busStroke = anyBranchHot ? wireHot : wireNormal;

        parts.push(
          <line
            key={`${node.id}-in`}
            x1={cursorX}
            y1={baseY}
            x2={leftBusX}
            y2={baseY}
            stroke={busStroke}
            strokeWidth={anyBranchHot ? 2.4 : 1.75}
          />
        );

        let rowOffset = 0;
        const branchYs: number[] = [];
        node.branches.forEach((br, idx) => {
          const brY = baseY + rowOffset * BRANCH_ROW_H;
          branchYs.push(brY);
          const brHot = isSimActive && Boolean(simulation.energizedBranches[`${node.id}:${idx}`]);
          parts.push(
            <g key={`${node.id}-br-${idx}`}>
              {renderSeriesNodes(
                br,
                rung,
                leftBusX,
                brY,
                rightBusX,
                brHot ? wireHot : wireNormal
              )}
            </g>
          );
          rowOffset += branchMetrics[idx].rowCount;
        });

        const topBusY = branchYs[0] ?? baseY;
        const botBusY = branchYs[branchYs.length - 1] ?? baseY;

        // Vertical left split rail & right merge rail
        parts.push(
          <line
            key={`${node.id}-vleft`}
            x1={leftBusX}
            y1={topBusY}
            x2={leftBusX}
            y2={botBusY}
            stroke={busStroke}
            strokeWidth={2}
          />,
          <line
            key={`${node.id}-vright`}
            x1={rightBusX}
            y1={topBusY}
            x2={rightBusX}
            y2={botBusY}
            stroke={busStroke}
            strokeWidth={2}
          />,
          <line
            key={`${node.id}-out`}
            x1={rightBusX}
            y1={baseY}
            x2={rightBusX + 16}
            y2={baseY}
            stroke={busStroke}
            strokeWidth={anyBranchHot ? 2.4 : 1.75}
          />
        );

        cursorX = rightBusX + 16;
      }
    });

    // Horizontal bridge wire from last input element to the output bus / right bus
    if (cursorX < endX) {
      const rungHot = isSimActive && Boolean(simulation.energizedRungs[rung.id]);
      parts.push(
        <line
          key={`bridge-${rung.id}-${startX}-${baseY}`}
          x1={cursorX}
          y1={baseY}
          x2={endX}
          y2={baseY}
          stroke={rungHot ? wireHot : wireNormal}
          strokeWidth={rungHot ? 2.4 : 1.75}
        />
      );
    }

    return parts;
  };

  return (
    <div
      ref={scrollContainerRef}
      className={`${
        isFullscreen
          ? 'fixed inset-0 z-50 h-screen w-screen'
          : 'relative min-h-0 min-w-0 flex-1'
      } overflow-auto bg-[#FFFFFF] select-none ${
        isPanning ? 'cursor-grabbing' : ''
      }`}
      data-testid="ladder-canvas-scroll"
      data-canvas-width={containerSize.width}
      data-canvas-height={containerSize.height}
      onWheel={(e) => {
        if ((e.ctrlKey || e.metaKey) && onAutoZoom) {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.08 : -0.08;
          onAutoZoom(Math.min(1.8, Math.max(0.45, Number((zoom + delta).toFixed(2)))));
        }
      }}
      onMouseDown={handleCanvasMouseDown}
      onClick={() => setInlineEdit(null)}
    >
      {isFullscreen && onExitFullscreen && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onExitFullscreen();
          }}
          className="fixed right-4 top-4 z-50 rounded-md border border-slate-700 bg-slate-900/90 px-3 py-1.5 text-xs font-semibold text-white shadow-lg hover:bg-slate-800"
        >
          Exit Fullscreen (Esc)
        </button>
      )}
      <div
        className="relative origin-top-left"
        style={{
          width: sheetWidth * zoom,
          height: sheetHeight * zoom,
        }}
      >
        <svg
          ref={activeSvgRef}
          xmlns="http://www.w3.org/2000/svg"
          width={sheetWidth * zoom}
          height={sheetHeight * zoom}
          viewBox={`0 0 ${sheetWidth} ${sheetHeight}`}
          className="block bg-white"
          data-testid="ladder-svg"
        >
          <defs>
            <pattern id="plc-grid-minor" width="24" height="24" patternUnits="userSpaceOnUse">
              <path
                d="M 24 0 L 0 0 0 24"
                fill="none"
                stroke={viewMode === 'engineering' ? '#F1F5F9' : '#EEF2F6'}
                strokeWidth="1"
              />
            </pattern>
          </defs>

          {/* Engineering sheet background + toggleable grid */}
          <rect x={0} y={0} width={sheetWidth} height={sheetHeight} fill="#FFFFFF" />
          {showGrid && (
            <rect
              x={GUTTER_W}
              y={0}
              width={Math.max(0, sheetWidth - GUTTER_W)}
              height={sheetHeight}
              fill="url(#plc-grid-minor)"
            />
          )}

          {/* Step / Rung Number Left Gutter (GX Works3 style) */}
          <rect
            x={0}
            y={0}
            width={GUTTER_W}
            height={sheetHeight}
            fill="#F8FAFC"
          />
          <line
            x1={GUTTER_W}
            y1={0}
            x2={GUTTER_W}
            y2={sheetHeight}
            stroke="#CBD5E1"
            strokeWidth={1}
          />

          {/* Left Power Rail */}
          <line
            x1={LEFT_RAIL_X}
            y1={12}
            x2={LEFT_RAIL_X}
            y2={layout.endY + 34}
            stroke={railColor}
            strokeWidth={3}
          />

          {/* Right Power Rail (for Mitsubishi FX5U, Rockwell, Omron) */}
          {adapter.showRightRail && (
            <line
              x1={layout.rightRailX}
              y1={12}
              x2={layout.rightRailX}
              y2={layout.endY + 34}
              stroke="#0F172A"
              strokeWidth={3}
            />
          )}

          {/* Render Each Rung */}
          {layout.positioned.map(({ rung, topY, height }) => {
            const isRungSelected = selectedRungId === rung.id;
            const rungIssues = issueByRung.get(rung.id) ?? [];
            const hasRungError = rungIssues.some((i) => i.severity === 'error');
            const rungHot = isSimActive && Boolean(simulation.energizedRungs[rung.id]);
            const wireY = topY + RUNG_HEADER_H + RUNG_PAD_TOP + 22;
            const outputBusX = layout.rightRailX - OUTPUT_COL_W - 14;
            const stepNum = stepNumbers[rung.id] ?? 0;

            return (
              <g
                key={rung.id}
                data-testid={`ladder-rung-${rung.number}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectRung(rung.id);
                }}
              >
                {/* Rung Selection Highlight Band */}
                {isRungSelected && (
                  <rect
                    x={GUTTER_W + 1}
                    y={topY}
                    width={layout.totalW - GUTTER_W - 1}
                    height={height}
                    fill="#EFF6FF"
                    opacity={0.45}
                  />
                )}

                {/* Rung horizontal divider */}
                <line
                  x1={0}
                  y1={topY + height}
                  x2={layout.totalW}
                  y2={topY + height}
                  stroke="#E2E8F0"
                  strokeWidth={1}
                />

                {/* Gutter: Rung # and GX Works3 Step # */}
                <g
                  role="button"
                  tabIndex={0}
                  aria-label={`Select Rung ${rung.number}: ${rung.title}`}
                  className="cursor-pointer"
                >
                  <rect
                    x={0}
                    y={topY}
                    width={GUTTER_W}
                    height={height}
                    fill={
                      hasRungError
                        ? '#FEF2F2'
                        : isRungSelected
                          ? '#DBEAFE'
                          : 'transparent'
                    }
                  />
                  <text
                    x={GUTTER_W - 10}
                    y={wireY + 4}
                    textAnchor="end"
                    className="font-mono text-[12px] font-bold select-none"
                    fill={hasRungError ? '#DC2626' : isRungSelected ? '#1D4ED8' : '#334155'}
                  >
                    {stepNum}
                  </text>
                  <text
                    x={GUTTER_W - 10}
                    y={topY + 21}
                    textAnchor="end"
                    className="font-mono text-[10px] font-medium select-none"
                    fill="#64748B"
                  >
                    R{rung.number}
                  </text>
                </g>

                {/* Rung Statement / Comment Header */}
                <rect
                  x={LEFT_RAIL_X + 10}
                  y={topY + 6}
                  width={layout.rightRailX - LEFT_RAIL_X - 20}
                  height={24}
                  rx={3}
                  fill={isRungSelected ? '#DBEAFE' : '#F8FAFC'}
                  stroke={hasRungError ? '#FCA5A5' : '#E2E8F0'}
                  strokeWidth={1}
                />
                {(() => {
                  const titleWidthEst = Math.max(190, Math.min(340, rung.title.length * 7.2 + 24));
                  const commentX = LEFT_RAIL_X + 20 + titleWidthEst;
                  const remainingPx = Math.max(0, layout.rightRailX - 20 - commentX);
                  const maxCommentChars = Math.max(0, Math.floor(remainingPx / 6.2));
                  const clippedComment =
                    maxCommentChars > 8 && rung.comment.length > maxCommentChars
                      ? `${rung.comment.slice(0, maxCommentChars - 1)}…`
                      : rung.comment;
                  return (
                    <>
                      <text
                        x={LEFT_RAIL_X + 20}
                        y={topY + 22}
                        className="font-sans text-[11.5px] font-semibold select-none"
                        fill="#0F172A"
                      >
                        {rung.title}
                      </text>
                      {maxCommentChars > 8 && (
                        <text
                          x={commentX}
                          y={topY + 22}
                          className="font-sans text-[11px] select-none"
                          fill="#64748B"
                        >
                          {clippedComment}
                        </text>
                      )}
                    </>
                  );
                })()}

                {/* Lead-in wire from Left Power Rail */}
                <line
                  x1={LEFT_RAIL_X}
                  y1={wireY}
                  x2={LEFT_RAIL_X + 24}
                  y2={wireY}
                  stroke={isSimActive ? wireHot : wireNormal}
                  strokeWidth={isSimActive ? 2.4 : 1.75}
                />

                {/* Input Series & Parallel Branches */}
                {renderSeriesNodes(
                  rung.inputNodes,
                  rung,
                  LEFT_RAIL_X + 24,
                  wireY,
                  outputBusX,
                  rungHot ? wireHot : wireNormal
                )}

                {/* Parallel Output Distribution Vertical Bus when > 1 outputs */}
                {rung.outputs.length > 1 && (
                  <line
                    x1={outputBusX}
                    y1={wireY}
                    x2={outputBusX}
                    y2={wireY + (rung.outputs.length - 1) * BRANCH_ROW_H}
                    stroke={rungHot ? wireHot : wireNormal}
                    strokeWidth={rungHot ? 2.4 : 2}
                  />
                )}

                {/* Output Coils / Output Instructions */}
                {rung.outputs.length === 0 ? (
                  <g>
                    <line
                      x1={outputBusX}
                      y1={wireY}
                      x2={layout.rightRailX}
                      y2={wireY}
                      stroke="#DC2626"
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                    />
                    <text
                      x={outputBusX + OUTPUT_COL_W / 2}
                      y={wireY - 8}
                      textAnchor="middle"
                      className="font-mono text-[10px] font-semibold"
                      fill="#DC2626"
                    >
                      MISSING OUTPUT
                    </text>
                  </g>
                ) : (
                  rung.outputs.map((outEl, oIdx) => {
                    const outY = wireY + oIdx * BRANCH_ROW_H;
                    const outCx = outputBusX + OUTPUT_COL_W / 2 + 7;
                    return (
                      <g key={outEl.id}>
                        <line
                          x1={outputBusX}
                          y1={outY}
                          x2={outputBusX + 7}
                          y2={outY}
                          stroke={rungHot ? wireHot : wireNormal}
                          strokeWidth={rungHot ? 2.4 : 1.75}
                        />
                        {renderElementSvg(outEl, rung, outCx, outY, OUTPUT_COL_W, true)}
                        <line
                          x1={outputBusX + 7 + OUTPUT_COL_W}
                          y1={outY}
                          x2={layout.rightRailX}
                          y2={outY}
                          stroke={
                            isSimActive && simulation.energizedElements[outEl.id]
                              ? wireHot
                              : wireNormal
                          }
                          strokeWidth={
                            isSimActive && simulation.energizedElements[outEl.id] ? 2.4 : 1.75
                          }
                        />
                      </g>
                    );
                  })
                )}
              </g>
            );
          })}

          {/* Mitsubishi GX Works3 END Rung */}
          <g>
            <text
              x={GUTTER_W - 10}
              y={layout.endY + 22}
              textAnchor="end"
              className="font-mono text-[11px] font-bold select-none"
              fill="#64748B"
            >
              END
            </text>
            <line
              x1={LEFT_RAIL_X}
              y1={layout.endY + 18}
              x2={layout.rightRailX - 110}
              y2={layout.endY + 18}
              stroke="#64748B"
              strokeWidth={1.5}
            />
            <rect
              x={layout.rightRailX - 110}
              y={layout.endY + 5}
              width={72}
              height={26}
              rx={2}
              fill="#F8FAFC"
              stroke="#334155"
              strokeWidth={1.5}
            />
            <text
              x={layout.rightRailX - 74}
              y={layout.endY + 22}
              textAnchor="middle"
              className="font-mono text-[11px] font-bold select-none"
              fill="#0F172A"
            >
              END
            </text>
            <line
              x1={layout.rightRailX - 38}
              y1={layout.endY + 18}
              x2={layout.rightRailX}
              y2={layout.endY + 18}
              stroke="#64748B"
              strokeWidth={1.5}
            />
          </g>
        </svg>

        {/* Quick-Add Rung button in Design View */}
        {viewMode === 'design' && (
          <div className="px-20 pb-8 pt-2">
            <button
              type="button"
              onClick={() => onAddRung()}
              className="inline-flex items-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 hover:border-blue-500 hover:bg-blue-50 hover:text-blue-700 transition-colors"
            >
              + Append New Rung
            </button>
          </div>
        )}

        {/* Double-click inline address editor popover */}
        {inlineEdit && (
          <div
            className="absolute z-30 flex items-center gap-1.5 rounded-md border border-blue-500 bg-white p-1.5 shadow-lg"
            style={{
              left: Math.max(12, inlineEdit.x * zoom - 64),
              top: Math.max(12, inlineEdit.y * zoom - 12),
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <input
              type="text"
              autoFocus
              aria-label="Edit device address"
              value={inlineEdit.value}
              onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitInlineEdit();
                if (e.key === 'Escape') setInlineEdit(null);
              }}
              className="w-24 rounded border border-slate-300 px-2 py-1 font-mono text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={commitInlineEdit}
              className="rounded bg-blue-600 px-2 py-1 text-xs font-medium text-white hover:bg-blue-700"
            >
              Set
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
