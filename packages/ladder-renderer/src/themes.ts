import type {
  LadderManufacturerVisualMode,
  LadderRenderThemeName,
  LadderThemeTokens,
  LayoutMetrics,
} from './types.ts';

export const DEFAULT_LAYOUT_METRICS: LayoutMetrics = {
  gutterWidth: 68,
  leftRailX: 82,
  leadInWidth: 28,
  contactCellWidth: 128,
  coilCellWidth: 148,
  instructionCellWidth: 176,
  rowHeight: 78,
  rungHeaderHeight: 32,
  rungPadTop: 26,
  rungPadBottom: 24,
  outputBusGap: 36,
  rightMargin: 36,
};

/**
 * Engineering Mode (GX Works3 inspired):
 * White background, thin crisp black lines, black electrical symbols,
 * small technical labels, subtle engineering grid.
 */
export const ENGINEERING_THEME: LadderThemeTokens = {
  name: 'engineering',
  canvasBg: '#FFFFFF',
  gutterBg: '#F8FAFC',
  gutterBorder: '#CBD5E1',
  gridColor: '#F1F5F9',
  railStroke: '#0F172A',
  railWidth: 2.75,
  wireStroke: '#111827',
  wireWidth: 1.5,
  energizedStroke: '#15803D',
  energizedWidth: 2.4,
  energizedFill: '#DCFCE7',
  inactiveStroke: '#94A3B8',
  disabledOpacity: 0.48,
  symbolStroke: '#0F172A',
  symbolStrokeWidth: 2,
  symbolFill: '#FFFFFF',
  instructionBg: '#FFFFFF',
  instructionHeaderBg: '#F1F5F9',
  addressColor: '#0F172A',
  symbolLabelColor: '#334155',
  commentColor: '#64748B',
  rungHeaderBg: '#F8FAFC',
  rungHeaderSelectedBg: '#E2E8F0',
  rungHeaderBorder: '#CBD5E1',
  rungNumberColor: '#0F172A',
  rungDividerColor: '#E2E8F0',
  selectionFill: '#EFF6FF',
  selectionStroke: '#1D4ED8',
  hoverFill: '#F1F5F9',
  hoverStroke: '#64748B',
  missingDeviceColor: '#DC2626',
  errorBg: '#FEF2F2',
  errorBorder: '#DC2626',
  errorText: '#991B1B',
  fontMono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSans: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
};

/**
 * Modern Mode:
 * Clean light background, enhanced typographic hierarchy,
 * subtle blue selection/hover states, and high-visibility energized paths.
 */
export const MODERN_THEME: LadderThemeTokens = {
  name: 'modern',
  canvasBg: '#FAFBFD',
  gutterBg: '#F1F5F9',
  gutterBorder: '#CBD5E1',
  gridColor: '#E8EEF5',
  railStroke: '#1E293B',
  railWidth: 3,
  wireStroke: '#334155',
  wireWidth: 1.85,
  energizedStroke: '#16A34A',
  energizedWidth: 2.6,
  energizedFill: '#BBF7D0',
  inactiveStroke: '#94A3B8',
  disabledOpacity: 0.45,
  symbolStroke: '#1E293B',
  symbolStrokeWidth: 2.2,
  symbolFill: '#FFFFFF',
  instructionBg: '#FFFFFF',
  instructionHeaderBg: '#EFF6FF',
  addressColor: '#1D4ED8',
  symbolLabelColor: '#334155',
  commentColor: '#64748B',
  rungHeaderBg: '#F1F5F9',
  rungHeaderSelectedBg: '#DBEAFE',
  rungHeaderBorder: '#CBD5E1',
  rungNumberColor: '#1E3A8A',
  rungDividerColor: '#E2E8F0',
  selectionFill: '#DBEAFE',
  selectionStroke: '#2563EB',
  hoverFill: '#EFF6FF',
  hoverStroke: '#60A5FA',
  missingDeviceColor: '#DC2626',
  errorBg: '#FEF2F2',
  errorBorder: '#EF4444',
  errorText: '#B91C1C',
  fontMono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSans: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
};

export function resolveLadderTheme(
  theme: LadderRenderThemeName,
  manufacturerMode?: LadderManufacturerVisualMode
): LadderThemeTokens {
  const base = theme === 'modern' ? MODERN_THEME : ENGINEERING_THEME;
  if (!manufacturerMode || manufacturerMode === 'universal') return base;
  if (manufacturerMode === 'siemens') {
    return {
      ...base,
      railStroke: '#0F766E',
      instructionHeaderBg: '#F0FDFA',
      addressColor: '#0F766E',
    };
  }
  if (manufacturerMode === 'mitsubishi') {
    return {
      ...base,
      railStroke: '#0F172A',
      instructionHeaderBg: '#FEF2F2',
    };
  }
  if (manufacturerMode === 'rockwell') {
    return {
      ...base,
      railStroke: '#9A3412',
      instructionHeaderBg: '#FFF7ED',
    };
  }
  if (manufacturerMode === 'omron') {
    return {
      ...base,
      railStroke: '#1D4ED8',
      instructionHeaderBg: '#EFF6FF',
    };
  }
  if (manufacturerMode === 'schneider') {
    return {
      ...base,
      railStroke: '#15803D',
      instructionHeaderBg: '#F0FDF4',
    };
  }
  return base;
}
