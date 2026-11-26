import type {
  LadderDisplayOptions,
  LadderRenderThemeName,
} from '../../../../packages/ladder-renderer/src/types.ts';
import type { MitsubishiDisplayConventions } from '../../shared/types.ts';
import { getSpecialRelayDefinition, parseFX5UDeviceAddress } from '../devices/index.ts';

/**
 * Resolves display conventions for Mitsubishi FX5U engineering mode vs universal modern mode.
 * Both modes consume the exact same underlying structured PLCProject without altering logic.
 */
export function createMitsubishiDisplayConventions(
  mode: 'mitsubishi-engineering' | 'universal-modern'
): MitsubishiDisplayConventions {
  return {
    mode,
    showStepNumbers: mode === 'mitsubishi-engineering',
    showDeviceComments: true,
    highlightSpecialRelays: true,
    formatDeviceLabel(address: string): string {
      const parsed = parseFX5UDeviceAddress(address);
      if (parsed.valid) return parsed.normalized;
      return address.trim();
    },
    getSpecialRelayTooltip(address: string): string | null {
      const def = getSpecialRelayDefinition(address);
      if (!def) return null;
      return `${def.address} — ${def.name}: ${def.behaviorSummary}`;
    },
  };
}

/**
 * Maps Mitsubishi mode naming onto the Phase 3 universal LadderRenderer display options.
 * Preserves Phase 3 themes (`engineering` = GX Works3-inspired Mitsubishi engineering mode;
 * `modern` = Universal modern mode) so both modes share identical SVG geometry & connectivity.
 */
export function buildMitsubishiRendererDisplayOptions(
  mode: 'mitsubishi-engineering' | 'universal-modern',
  overrides?: Partial<LadderDisplayOptions>
): Partial<LadderDisplayOptions> {
  const theme: LadderRenderThemeName =
    mode === 'mitsubishi-engineering' ? 'engineering' : 'modern';

  return {
    theme,
    showGrid: true,
    showDeviceLabels: true,
    showComments: true,
    showRightRail: true,
    ...overrides,
  };
}
