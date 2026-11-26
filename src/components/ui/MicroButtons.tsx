import React, { useEffect, useRef, useState } from 'react';
import { motion, type HTMLMotionProps, type MotionStyle } from 'motion/react';

export type SpecularVariant = 'primary' | 'surface' | 'emerald' | 'amber' | 'danger' | 'ghost';
export type SpecularSize = 'xs' | 'sm' | 'md' | 'lg';

type CssVarMotionStyle = MotionStyle & Record<`--${string}`, string | number | undefined>;

const VARIANT_CLASSES: Record<SpecularVariant, string> = {
  primary:
    'border-blue-400/35 bg-gradient-to-b from-blue-500/95 to-blue-600/95 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_2px_10px_rgba(37,99,235,0.25)] hover:from-blue-500 hover:to-blue-600',
  surface:
    'border-white/[0.11] bg-gradient-to-b from-[#1E2736] to-[#151B26] text-[#E6ECF5] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-white/[0.2] hover:text-white',
  emerald:
    'border-emerald-400/35 bg-gradient-to-b from-emerald-500/90 to-emerald-600/95 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_2px_10px_rgba(16,185,129,0.24)] hover:from-emerald-500 hover:to-emerald-600',
  amber:
    'border-amber-400/40 bg-gradient-to-b from-amber-500/90 to-amber-600/95 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_2px_10px_rgba(245,158,11,0.22)] hover:from-amber-500 hover:to-amber-600',
  danger:
    'border-red-400/35 bg-gradient-to-b from-red-600/90 to-red-700/95 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_2px_10px_rgba(220,38,38,0.25)] hover:from-red-500 hover:to-red-600',
  ghost:
    'border-white/[0.08] bg-[#10151F]/85 text-[#C2CBD8] hover:border-white/[0.16] hover:bg-[#18202E] hover:text-white',
};

const VARIANT_GLOWS: Record<SpecularVariant, { edge: string; surface: string }> = {
  primary: {
    edge: 'rgba(219, 234, 254, 0.92)',
    surface: 'rgba(147, 197, 253, 0.24)',
  },
  surface: {
    edge: 'rgba(147, 197, 253, 0.72)',
    surface: 'rgba(59, 130, 246, 0.16)',
  },
  emerald: {
    edge: 'rgba(209, 250, 229, 0.92)',
    surface: 'rgba(110, 231, 183, 0.24)',
  },
  amber: {
    edge: 'rgba(254, 243, 199, 0.92)',
    surface: 'rgba(251, 191, 36, 0.22)',
  },
  danger: {
    edge: 'rgba(254, 202, 202, 0.9)',
    surface: 'rgba(248, 113, 113, 0.22)',
  },
  ghost: {
    edge: 'rgba(147, 197, 253, 0.65)',
    surface: 'rgba(148, 163, 184, 0.14)',
  },
};

const SIZE_CLASSES: Record<SpecularSize, string> = {
  xs: 'px-2 py-1 text-[11px] rounded',
  sm: 'px-2.5 py-1.5 text-xs rounded-md',
  md: 'px-3.5 py-2 text-xs rounded-md',
  lg: 'px-4 py-2.5 text-sm rounded-lg',
};

export interface SpecularButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: SpecularVariant;
  size?: SpecularSize;
  glowColor?: string;
  followMouse?: boolean;
  children: React.ReactNode;
}

/**
 * React Bits Specular Button adaptation:
 * Cursor-tracking metallic edge rim glow (--spec-x / --spec-y via CSS vars without React re-renders),
 * crisp 1px specular border mask, and tactile Motion press physics that remain disabled-safe.
 */
export const SpecularButton: React.FC<SpecularButtonProps> = ({
  variant = 'surface',
  size = 'sm',
  glowColor,
  followMouse = true,
  disabled,
  type = 'button',
  className = '',
  style,
  onPointerMove,
  onPointerLeave,
  children,
  ...rest
}) => {
  const glow = VARIANT_GLOWS[variant];
  const mergedStyle: CssVarMotionStyle = {
    ...(style as CssVarMotionStyle | undefined),
    '--spec-edge-glow': glowColor || glow.edge,
    '--spec-surface-glow': glow.surface,
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (followMouse && !disabled) {
      const rect = e.currentTarget.getBoundingClientRect();
      e.currentTarget.style.setProperty('--spec-x', `${Math.round(e.clientX - rect.left)}px`);
      e.currentTarget.style.setProperty('--spec-y', `${Math.round(e.clientY - rect.top)}px`);
    }
    onPointerMove?.(e);
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (followMouse) {
      e.currentTarget.style.removeProperty('--spec-x');
      e.currentTarget.style.removeProperty('--spec-y');
    }
    onPointerLeave?.(e);
  };

  return (
    <motion.button
      type={type}
      disabled={disabled}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      whileTap={disabled ? undefined : { scale: 0.975 }}
      whileHover={disabled ? undefined : { y: -0.5 }}
      transition={{ type: 'spring', stiffness: 520, damping: 32 }}
      style={mergedStyle}
      className={`group relative inline-flex shrink-0 items-center justify-center gap-1.5 overflow-hidden border font-semibold whitespace-nowrap transition-[border-color,color,box-shadow,opacity] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/80 disabled:cursor-not-allowed disabled:opacity-45 ${SIZE_CLASSES[size]} ${VARIANT_CLASSES[variant]} ${className}`}
      {...rest}
    >
      {/* Dynamic cursor-tracking ambient interior highlight */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-200 group-enabled:group-hover:opacity-100"
        style={{
          background:
            'radial-gradient(110px circle at var(--spec-x, 50%) var(--spec-y, 50%), var(--spec-surface-glow), transparent 70%)',
        }}
      />
      {/* Crisp 1px specular border rim following cursor */}
      <span
        aria-hidden="true"
        className="ide-specular-border-mask pointer-events-none absolute -inset-px rounded-[inherit] opacity-25 transition-opacity duration-200 group-enabled:group-hover:opacity-100"
        style={{
          background:
            'radial-gradient(88px circle at var(--spec-x, 50%) var(--spec-y, 50%), var(--spec-edge-glow), rgba(255,255,255,0.06) 66%)',
        }}
      />
      <span className="relative z-10 inline-flex items-center justify-center gap-1.5">
        {children}
      </span>
    </motion.button>
  );
};

export interface SegmentedPillItem<T extends string> {
  id: T;
  label: React.ReactNode;
  title?: string;
  disabled?: boolean;
  testId?: string;
  ariaLabel?: string;
}

export interface SegmentedPillGroupProps<T extends string> {
  items: ReadonlyArray<SegmentedPillItem<T>>;
  value: T;
  onChange: (next: T) => void;
  layoutId: string;
  ariaLabel: string;
  role?: 'tablist' | 'group';
  wrap?: boolean;
  size?: 'xs' | 'sm';
  disableLayoutAnimation?: boolean;
  className?: string;
}

/**
 * React Bits Jelly Radio inspired elastic segmented pill switcher.
 * Enforces valid ARIA roles ('tablist' -> tab/aria-selected; 'group' -> button/aria-pressed)
 * and disables shared layoutId inside hidden containers to prevent 0x0 projection glitches.
 */
export function SegmentedPillGroup<T extends string>({
  items,
  value,
  onChange,
  layoutId,
  ariaLabel,
  role = 'group',
  wrap = false,
  size = 'xs',
  disableLayoutAnimation = false,
  className = '',
}: SegmentedPillGroupProps<T>) {
  const isTablist = role === 'tablist';
  const btnPadding = size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-[11px]';

  return (
    <div
      role={role}
      aria-label={ariaLabel}
      className={`relative inline-flex items-center gap-0.5 rounded-lg border border-white/[0.09] bg-[#0B0F17] p-0.5 shadow-[inset_0_1px_2px_rgba(0,0,0,0.45)] ${
        wrap ? 'flex-wrap' : 'shrink-0'
      } ${className}`}
    >
      {items.map((item) => {
        const isActive = item.id === value;
        const ariaSelectionProps = isTablist
          ? { role: 'tab' as const, 'aria-selected': isActive }
          : { 'aria-pressed': isActive };

        return (
          <button
            key={item.id}
            type="button"
            disabled={item.disabled}
            title={item.title}
            aria-label={item.ariaLabel}
            data-testid={item.testId}
            onClick={() => onChange(item.id)}
            {...ariaSelectionProps}
            className={`relative inline-flex shrink-0 items-center justify-center rounded-md font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/80 disabled:cursor-not-allowed disabled:opacity-40 ${btnPadding} ${
              isActive ? 'text-white' : 'text-[#8F9BAE] hover:text-[#E2E8F0]'
            }`}
          >
            {isActive &&
              (disableLayoutAnimation ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-[inherit] border border-white/[0.16] bg-gradient-to-b from-[#253145] to-[#1A2230] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                />
              ) : (
                <motion.span
                  layoutId={layoutId}
                  transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-[inherit] border border-white/[0.16] bg-gradient-to-b from-[#253145] to-[#1A2230] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                />
              ))}
            <span className="relative z-10 inline-flex items-center gap-1.5">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export interface SquishSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: React.ReactNode;
  id?: string;
  testId?: string;
  disabled?: boolean;
  ariaLabel?: string;
  accentColor?: 'blue' | 'emerald' | 'amber';
  className?: string;
}

/**
 * React Bits Squish Switch inspired toggle backed by a native sr-only checkbox
 * so Playwright .check(), Spacebar focus, and screen readers behave natively.
 */
export const SquishSwitch: React.FC<SquishSwitchProps> = ({
  checked,
  onChange,
  label,
  id,
  testId,
  disabled = false,
  ariaLabel,
  accentColor = 'blue',
  className = '',
}) => {
  const trackActiveClass =
    accentColor === 'emerald'
      ? 'bg-emerald-600/90 border-emerald-400/50'
      : accentColor === 'amber'
        ? 'bg-amber-600/90 border-amber-400/50'
        : 'bg-blue-600/95 border-blue-400/50';

  return (
    <label
      className={`inline-flex items-center gap-2.5 select-none ${
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
      } ${className}`}
    >
      <input
        id={id}
        data-testid={testId}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border p-0.5 transition-colors duration-200 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500 ${
          checked
            ? trackActiveClass
            : 'border-white/[0.14] bg-[#0D121A] shadow-[inset_0_1px_2px_rgba(0,0,0,0.6)]'
        }`}
      >
        <motion.span
          animate={{
            x: checked ? 16 : 0,
            scaleX: checked ? [1, 1.25, 0.94, 1] : [1, 1.2, 0.95, 1],
          }}
          transition={{ type: 'spring', stiffness: 520, damping: 28 }}
          className={`block h-3.5 w-3.5 rounded-full shadow-sm ${
            checked ? 'bg-white' : 'bg-[#9AA6B8]'
          }`}
        />
      </span>
      {label !== undefined && <span className="text-xs font-medium">{label}</span>}
    </label>
  );
};

export interface FuseActionButtonProps extends SpecularButtonProps {
  fuseTrigger?: number | string | boolean;
  fuseDurationMs?: number;
  fuseColorClass?: string;
}

/**
 * React Bits Fuse Button inspired immediate-commit action trigger with a bottom specular
 * countdown burn-down spark on activation (safe for Ctrl+S / instant toolbars).
 */
export const FuseActionButton: React.FC<FuseActionButtonProps> = ({
  fuseTrigger,
  fuseDurationMs = 1800,
  fuseColorClass = 'bg-emerald-400',
  onClick,
  disabled,
  children,
  ...rest
}) => {
  const [pulseId, setPulseId] = useState(0);
  const timerRef = useRef<number | null>(null);
  const prevTriggerRef = useRef(fuseTrigger);

  const startFuse = () => {
    setPulseId((prev) => prev + 1);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setPulseId(0);
      timerRef.current = null;
    }, fuseDurationMs);
  };

  useEffect(() => {
    if (prevTriggerRef.current !== fuseTrigger && fuseTrigger !== undefined && fuseTrigger !== false) {
      startFuse();
    }
    prevTriggerRef.current = fuseTrigger;
  }, [fuseTrigger, fuseDurationMs]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return (
    <SpecularButton
      disabled={disabled}
      onClick={(e) => {
        if (!disabled) {
          startFuse();
        }
        onClick?.(e);
      }}
      {...rest}
    >
      {children}
      {pulseId > 0 && (
        <motion.span
          key={pulseId}
          aria-hidden="true"
          initial={{ scaleX: 1, opacity: 1 }}
          animate={{ scaleX: 0, opacity: 0.45 }}
          transition={{ duration: fuseDurationMs / 1000, ease: 'linear' }}
          style={{ transformOrigin: 'left center' }}
          className={`pointer-events-none absolute bottom-0 left-0 right-0 h-[2px] ${fuseColorClass}`}
        />
      )}
    </SpecularButton>
  );
};
