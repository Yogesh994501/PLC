import React, { useCallback, useRef, useState } from 'react';

interface ResizeHandleProps {
  orientation: 'vertical' | 'horizontal';
  ariaLabel: string;
  currentValue: number;
  min: number;
  max: number;
  /** Direction multiplier: +1 when dragging right/down increases size, -1 when dragging left/up increases size */
  direction: 1 | -1;
  onResize: (nextSize: number) => void;
  onReset?: () => void;
  testId?: string;
}

export const ResizeHandle: React.FC<ResizeHandleProps> = ({
  orientation,
  ariaLabel,
  currentValue,
  min,
  max,
  direction,
  onResize,
  onReset,
  testId,
}) => {
  const [dragging, setDragging] = useState(false);
  const startCoordRef = useRef(0);
  const startValueRef = useRef(currentValue);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const target = e.currentTarget;
      target.setPointerCapture(e.pointerId);

      startCoordRef.current = orientation === 'vertical' ? e.clientX : e.clientY;
      startValueRef.current = currentValue;
      setDragging(true);

      document.body.style.userSelect = 'none';
      document.body.style.cursor = orientation === 'vertical' ? 'col-resize' : 'row-resize';

      const onPointerMove = (moveEvent: PointerEvent) => {
        const coord = orientation === 'vertical' ? moveEvent.clientX : moveEvent.clientY;
        const delta = (coord - startCoordRef.current) * direction;
        const next = Math.min(max, Math.max(min, Math.round(startValueRef.current + delta)));
        onResize(next);
      };

      const cleanup = () => {
        setDragging(false);
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', cleanup);
        window.removeEventListener('pointercancel', cleanup);
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', cleanup);
      window.addEventListener('pointercancel', cleanup);
    },
    [orientation, currentValue, direction, min, max, onResize]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 32 : 16;
    if (orientation === 'vertical') {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        onResize(Math.min(max, Math.max(min, currentValue + step * direction)));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onResize(Math.min(max, Math.max(min, currentValue - step * direction)));
      }
    } else {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        onResize(Math.min(max, Math.max(min, currentValue + step * direction)));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        onResize(Math.min(max, Math.max(min, currentValue - step * direction)));
      }
    }
  };

  const isVertical = orientation === 'vertical';

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-orientation={orientation}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={currentValue}
      data-testid={testId}
      title={`${ariaLabel} (Drag to resize · Double-click to reset)`}
      onPointerDown={handlePointerDown}
      onDoubleClick={() => onReset?.()}
      onKeyDown={handleKeyDown}
      className={`group relative z-20 shrink-0 select-none touch-none transition-colors focus-visible:outline-none ${
        isVertical
          ? 'w-1.5 cursor-col-resize bg-[#0B0F17] hover:bg-blue-500/35'
          : 'h-1.5 cursor-row-resize bg-[#0B0F17] hover:bg-blue-500/35'
      } ${dragging ? 'bg-blue-500/65' : ''}`}
    >
      {/* Crisp center divider line */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute transition-colors ${
          isVertical
            ? 'inset-y-0 left-1/2 w-px -translate-x-1/2'
            : 'inset-x-0 top-1/2 h-px -translate-y-1/2'
        } ${dragging ? 'bg-blue-400' : 'bg-white/[0.09] group-hover:bg-blue-400'}`}
      />
      {/* Subtle grip indicator on hover/drag */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-opacity ${
          isVertical ? 'h-8 w-0.5' : 'h-0.5 w-8'
        } ${dragging ? 'bg-blue-300 opacity-100' : 'bg-blue-400/80 opacity-0 group-hover:opacity-100'}`}
      />
    </div>
  );
};
