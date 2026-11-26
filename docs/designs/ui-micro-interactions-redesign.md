# PLC GENIUS — Technical Specification: Precision Industrial IDE UI Overhaul & React Bits Micro-Interactions

## Metadata
- **Title:** Precision Industrial IDE UI Overhaul & React Bits Micro-Interactions
- **Author:** Antigravity Engineering (Elephant Role)
- **Date:** 2026-11-26
- **Status:** Approved — Triaged & Ready for Implementation
- **Goldfish Review Agent:** `dbb075a0-6843-41a6-831b-32c855612252` (`5 Blockers`, `4 Warnings`, `1 Nit` — all resolved below)
- **Installed Motion Package:** `motion` (`^12.23.24` in `package.json`, resolved runtime `12.43.0` with `framer-motion` / `motion-dom` / `motion-utils`)
- **User Alignment Decisions (`ask_question`):**
  - **UI Scope:** Precision Industrial IDE Overhaul — Deeper CNC obsidian chrome (`#0B0F17` / `#10151F` / `#141B26` / `#19212F`), subtle top specular hairlines, refined typographic hierarchy, crisp white SVG ladder canvas, cohesive polish across all 6 views.
  - **Featured Micro-Interaction:** React Bits `Specular Button` (cursor-reactive lit metallic edge on primary & engineering actions), complemented by tactile elastic pills (`SegmentedPillGroup`), squishing form switches (`SquishSwitch`), and timed bottom specular burn-down feedback (`FuseActionButton`). *(Unrequested `HoldConfirmButton` and `Sling` drag physics are explicitly omitted to keep modal confirmation & E2E keyboard/click ergonomics 100% consistent.)*

---

## 1. Summary & Goals

Following completion of core engineering and security remediations, PLC GENIUS's UI relies on flat Tailwind button plates (`#212733` / `#14171D`). This redesign introduces a **Precision Industrial Hardware IDE** design system with CNC dark bezel depth tokens, GPU-accelerated React Bits `SpecularButton` edge lighting, smooth layout-projected `SegmentedPillGroup` indicators, form-compatible `SquishSwitch` toggles, and `FuseActionButton` save/apply feedback — without degrading accessibility, `tsc --strict`, Playwright 7-viewport responsiveness, or bundle budgets.

### Key Architectural Goals
1. **Shared SSR-Safe Micro-Interaction Primitives (`src/components/ui/MicroButtons.tsx`):**
   - Pure TypeScript + relative imports only (`motion/react` + Tailwind classes; zero `.css` imports or `@/` path aliases so Node `tsx --test` SSR runs cleanly).
   - `SpecularButton`: Extends `HTMLMotionProps<'button'>` cleanly under `tsc --strict`, tracks cursor via `--spec-x` / `--spec-y` (`el.style.setProperty`, zero React re-render on pointermove), suppresses `whileTap` / `whileHover` & hover glow when `disabled === true` so Framer Motion never injects `tabindex="0"` onto disabled buttons.
   - `SegmentedPillGroup<T>`: Accessible spring tab/group pill control (`role?: 'tablist' | 'group'`, optional `wrap`, optional `disableLayoutAnimation`) with strict per-bar unique `layoutId` registry.
   - `SquishSwitch`: Native `<input type="checkbox" className="sr-only">` inside `<label>` with `testId?: string`, velocity-squishing `motion.span` track thumb, and Playwright `.check()` / keyboard Space support (reserved strictly for form checkbox switches, never altering `<button aria-pressed>` toolbar icons).
   - `FuseActionButton`: Immediate-click button extending `SpecularButton` with a `useEffect`-cleaned animated specular burn-down progress bar (`fuseTrigger?: number`, `fuseDurationMs?: number`).
2. **Cohesive CNC Obsidian Palette (`src/index.css` Tailwind v4 `@theme` + `:root`):**
   - Consistent tokens mapped across shell chrome, toolbars, sidebars, cards, and modals while keeping the central PLC ladder canvas crisp white (`#FFFFFF`).
   - Explicit `@media (prefers-reduced-motion: reduce)` CSS fallback alongside `<MotionConfig reducedMotion="user">` at root `App.tsx`.
3. **Zero Bundle / E2E / Accessibility Regression:**
   - Isolate `motion`, `framer-motion`, `motion-dom`, and `motion-utils` into `'motion-vendor'` in `vite.config.ts` so every output JS chunk stays `< 500 kB`.
   - Preserve ALL existing E2E `data-testid`, `aria-label`, `title`, `role`, and button labels (`Confirm Delete`, `Mitsubishi FX5U Export, Compatibility & Cross-Manufacturer Conversion`, `Open navigation menu`, `<nav aria-label="Primary Navigation"> button`, compact `<640px` bottom dock labels).

### Explicit Non-Goals
- Do NOT alter `LadderCanvas` or `packages/ladder-renderer` internal SVG diagram geometry/colors (white engineering schematic background & GX Works3/IEC contrasts stay intact).
- Do NOT convert `LadderPreviewPage` `<button aria-pressed>` toolbar toggles into `<label>` checkboxes (preserves `button, select` overlap telemetry & compact mobile toolbar flow).
- Do NOT add press-and-hold delays on confirmation/submit buttons or external CDN imports.

---

## 2. System Architecture, Palette & Component Contracts

### 2.1 Color & Surface Token System (`src/index.css`)
Using Tailwind v4 `@theme` (`@import "tailwindcss";`):
```css
@theme {
  --font-sans: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  --color-ide-shell: #0B0F17;
  --color-ide-toolbar: #10151F;
  --color-ide-panel: #141B26;
  --color-ide-card: #19212F;
  --color-ide-elevated: #202A3B;
}
```
`:root` CSS variables:
- `--ide-border: rgba(148, 163, 184, 0.14)`
- `--ide-border-strong: rgba(148, 163, 184, 0.24)`
- `--ide-specular: rgba(255, 255, 255, 0.14)`
Reduced-motion utility guard:
```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

### 2.2 Detailed Component API Contracts (`src/components/ui/MicroButtons.tsx`)

#### A. `SpecularButton`
```tsx
export type SpecularVariant = 'primary' | 'surface' | 'emerald' | 'amber' | 'danger' | 'ghost';
export type SpecularSize = 'xs' | 'sm' | 'md' | 'lg';

export interface SpecularButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: SpecularVariant;
  size?: SpecularSize;
  glowColor?: string;
  followMouse?: boolean;
  children: React.ReactNode;
}
```
- **Size Matrix (preserving dense toolbar geometry):**
  - `xs`: `px-2 py-1 text-[11px] rounded` (matches existing toolbar buttons!)
  - `sm`: `px-2.5 py-1.5 text-xs rounded-md` (matches header & dashboard row buttons)
  - `md`: `px-3.5 py-2 text-xs rounded-md` (primary page CTAs)
  - `lg`: `px-4 py-2.5 text-sm rounded-lg`
- **Disabled Safety (Blocker 1 Fix):**
  - Always set `type={type ?? 'button'}`.
  - Pass `whileTap={disabled ? undefined : { scale: 0.975 }}` and `whileHover={disabled ? undefined : { y: -0.5 }}`, AND omit `tabIndex` override unless explicitly provided (`tabIndex={tabIndex}`) so Framer Motion NEVER injects `tabindex="0"` on `disabled` buttons!
  - Pointer specular overlay uses `group-enabled:group-hover:opacity-100` (and outer class includes `group`) so disabled buttons show zero cursor glow.
- **Zero-Re-render Specular Edge:**
  - `onPointerMove`: writes `--spec-x: ${x}px` and `--spec-y: ${y}px` directly onto `buttonEl.style.setProperty(...)`.
  - Edge glow color passed cleanly via `--spec-glow` in style typed as `MotionStyle & Record<`--${string}`, string>`.

#### B. `SegmentedPillGroup<T extends string>`
```tsx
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
```
- When `role === 'tablist'`, buttons emit `role="tab"` + `aria-selected={isActive}`. When `role === 'group'` (default), buttons emit `aria-pressed={isActive}`.
- When `disableLayoutAnimation` is `true` (e.g., when parent container is `hidden`), renders static active pill background without `layoutId` so `0x0` hidden-DOM projection jumps never occur!
- Supports `wrap?: boolean` (`flex-wrap` for `ManufacturersMatrix` tier buttons at `390x844`).
- `layoutId` Registry (strictly unique across simultaneously mounted views):
  1. `App.tsx` Desktop Header `<nav>`: `'app-primary-nav'` (`size="sm"`, compact padding keeping `<header>` clean at `900px–1024px`)
  2. `WorkspaceToolbar.tsx` View switcher (`Eng` / `Design`): `'ws-view-mode'`
  3. `EditorToolbar.tsx` View switcher (`Ladder` / `IL`): `'ed-view-mode'` (`disableLayoutAnimation={!isVisible}`)
  4. `EditorToolbar.tsx` Theme switcher (`Eng` / `Mod`): `'ed-theme-mode'` (`disableLayoutAnimation={!isVisible}`)
  5. `AIGeneratorPage.tsx` Stage switcher (`1. Requirements & I/O` / `2. Generation Preview`): `'ai-stage-tabs'`
  6. `AIAssistantDrawer.tsx` Mode tabs (`Ladder Generator` / `Engineering Chat`): `'ai-drawer-tabs'`
  7. `ManufacturersMatrix.tsx` Tier filter (`All Vendors (13)` / `Tier 1 (Core)` / `Tier 2 (Major PLCs)` / `Tier 3 (Roadmap)`): `'mfg-tier-filter'` (`wrap={true}`)
  8. `LadderPreviewPage.tsx` Theme switcher (`Engineering Mode` / `Modern Mode`): `'preview-theme-mode'`
  - *Note:* `overflow-x-auto` bottom docks (`BottomEngineeringDock.tsx`, `EditorBottomPanel.tsx`) and modal tabs (`ExportSafetyModal.tsx`, `Fx5uExportModal.tsx`, `LeftExplorerPanel.tsx`, `ProjectExplorerSidebar.tsx`) retain clean border/background tabs styled in CNC obsidian rather than `layoutId` projection inside scroll strips.

#### C. `SquishSwitch`
```tsx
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
```
- Wraps native `<input id={id} data-testid={testId} type="checkbox" checked={checked} disabled={disabled} aria-label={ariaLabel} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />` inside `<label>`.
- Track displays a `motion.span` thumb with spring horizontal glide + subtle `scaleX` squish on checked transition.

#### D. `FuseActionButton`
```tsx
export interface FuseActionButtonProps extends SpecularButtonProps {
  fuseTrigger?: number | string | boolean;
  fuseDurationMs?: number;
  fuseColorClass?: string;
}
```
- Clicking executes `onClick` immediately and increments internal pulse state (or reacts to `fuseTrigger` changes), rendering a bottom 2px specular fuse bar animating `scaleX: 1 -> 0` over `fuseDurationMs` (`1800ms` default) with proper `window.setTimeout` cleanup on unmount.

### 2.3 File Modifications Across App & Editor
- **`vite.config.ts`:**
  Add `motion-vendor` in `manualChunks`:
  `/[\\/]node_modules[\\/](motion|framer-motion|motion-dom|motion-utils)[\\/]/` -> `'motion-vendor'`.
- **Root (`src/App.tsx`):**
  Wrap returned shell inside `<MotionConfig reducedMotion="user">`. Upgrade top `<header>` with machined CNC obsidian bar (`bg-ide-shell/95 border-b border-white/[0.08]`), subtle emblem mark next to `PLC GENIUS` wordmark, `SegmentedPillGroup` nav pills (`min-[900px]:flex`), and `SpecularButton` (`variant="primary"`, `size="sm"`) for `AI Assistant` / `Hide AI`. Keep `<a href="#workspace">PLC GENIUS</a>`, `Open navigation menu` button, and `<nav aria-label="Primary Navigation">` buttons intact.
- **Workspace & Editor Chrome:**
  Upgrade surfaces (`#10151F`, `#141B26`, `#19212F`), subtle hairlines, and `SpecularButton` / `FuseActionButton` / `SegmentedPillGroup` across:
  - `WorkspaceToolbar.tsx` (`FuseActionButton` on `Save* / Saved`, `SpecularButton` on `Focus Mode`, `Validate`, `Simulate`, `Export`, tactile keycap borders on ladder symbols)
  - `EditorToolbar.tsx` (`SpecularButton` on `New`, `Open`, `Save*`, `Validate`, `Simulate`/`Pause`, `Export` preserving `title="Mitsubishi FX5U Export, Compatibility & Cross-Manufacturer Conversion"`, `AI`)
  - `LeftExplorerPanel.tsx`, `RightInspectorPanel.tsx`, `BottomEngineeringDock.tsx`, `ResizeHandle.tsx`
  - `EditorBottomPanel.tsx`, `ProjectExplorerSidebar.tsx`, `PropertiesInspector.tsx`
- **Pages & Drawers & Modals:**
  - `ProjectsDashboard.tsx`: Metallic CNC KPI stat cards, `SpecularButton` on `Import`, `Open`, `Open in Ladder Editor`, `Create & Open Workspace`, and `Save Snapshot` / `Confirm Delete` (instant `.click()` preserved!).
  - `AIGeneratorPage.tsx` & `AIAssistantDrawer.tsx` & `EditorAIAssistantPanel.tsx` & `VoiceRequirementInput.tsx`: Deep CNC cards, `SegmentedPillGroup` stages/tabs, `SpecularButton` CTAs (`Analyze & Extract I/O`, `Generate Ladder Diagram`, `Accept & Import into Editor`, `Send`). Keep `analyze-requirement-btn`, `generate-ladder-btn`, `accept-import-editor-btn`, and `confirm-io-checkbox` untouched in IDs/roles.
  - `ManufacturersMatrix.tsx`: `SegmentedPillGroup` (`wrap={true}`) tier filter + refined obsidian cards + `SpecularButton` target selectors.
  - `LadderPreviewPage.tsx`: `SegmentedPillGroup` theme switcher (`Engineering Mode` / `Modern Mode`) + refined CNC surface toolbar keeping Grid/Labels/Comments/Power Flow `<button aria-pressed>` controls intact.
  - `ExportSafetyModal.tsx`, `Fx5uExportModal.tsx`, `ProjectModals.tsx`: Refined CNC obsidian modal chrome, `SquishSwitch` on `ExportSafetyModal` mandatory checkbox (still rendering `<input type="checkbox">`), `SpecularButton` on `Download PDF (.pdf)` / `Print / Save PDF` / `Create Project` / `Download JSON`.

---

## 3. Edge Cases & Verification Plan
1. **Unit Tests (`src/components/ui/micro-buttons.test.tsx` -> wired into `package.json` `test`):**
   - SSR test asserting `SpecularButton` with `disabled={true}` NEVER emits `tabindex="0"` (protects `useModalFocusTrap`).
   - Assert `SpecularButton` renders `data-testid`, `aria-label`, `type="button"`, and variants cleanly.
   - Assert `SegmentedPillGroup` emits `role="tab"` + `aria-selected` for `'tablist'`, `aria-pressed` for `'group'`, and respects `disableLayoutAnimation`.
   - Assert `SquishSwitch` emits native `<input type="checkbox">` with `data-testid` / `checked` inside `<label>`.
   - Assert `FuseActionButton` renders cleanly without Node DOM window errors.
2. **TypeScript Strict (`npm run lint`):** `tsc --noEmit` with `"strict": true` exits `0`.
3. **Full Test Suite (`npm run test`):** `> 88` tests (target `>= 93` total passing tests, `0` failed, `0` skipped).
4. **Bundle Budget (`npm run build`):** `'motion-vendor'` split cleanly; EVERY JS chunk strictly `< 500 kB`.
5. **Playwright E2E (`npm run test:e2e`):** Chrome & Edge pass 100%, 7 viewports pass `0` overflow & `0` overlaps, desktop Journeys 1–4 + focus trap Escape + 13 manufacturers + visual screenshots verified clean.

---

## 4. Goldfish Review Triage Record (`dbb075a0-6843-41a6-831b-32c855612252`)

| Severity | Finding | Disposition | Spec Resolution Applied |
| --- | --- | --- | --- |
| **Blocker 1** | `motion.button` with `whileTap` injects `tabindex="0"` on `disabled` buttons, breaking `useModalFocusTrap` | **Resolved** | Gate `whileTap`/`whileHover` off when `disabled === true` + add SSR test in `micro-buttons.test.tsx` |
| **Blocker 2** | `motion-dom` (~1.48 MB raw) & `motion-utils` left out of `vite.config.ts` `motion-vendor` split | **Resolved** | Match `/node_modules/(motion\|framer-motion\|motion-dom\|motion-utils)/` into `'motion-vendor'` |
| **Blocker 3** | `SpecularButtonProps` mixed `ButtonHTMLAttributes` with `HTMLMotionProps` & invalid CSS custom property types | **Resolved** | Extend `HTMLMotionProps<'button'>` cleanly; set `--spec-x`/`--spec-y` via `style.setProperty` & typed CSS var record |
| **Blocker 4** | Unfinished `HoldConfirmButton`/`"Sling"` contracts & missing `SquishSwitch` `testId` | **Resolved** | Scoped primitives strictly to typed `SpecularButton`, `SegmentedPillGroup`, `SquishSwitch` (with `testId`), and `FuseActionButton` |
| **Blocker 5** | `SegmentedPillGroup` non-wrapping overflow, `display: none` `0x0` `layoutId` jumps, & invalid `radiogroup` `aria-pressed` | **Resolved** | Added `wrap?: boolean`, `disableLayoutAnimation` for hidden containers, restricted `role` to `'tablist' \| 'group'` |
| **Warning 1** | Mismatched `EditorToolbar`/`LadderPreviewPage`/`AIAssistantDrawer` labels & converting `<button aria-pressed>` to `<label>` checkboxes | **Resolved** | Preserved exact E2E titles/labels & kept `LadderPreviewPage` toggles as crisp `<button aria-pressed>` |
| **Warning 2** | Tailwind v4 `@theme` vs `:root`, hex conflict, missing size tokens & reduced-motion CSS | **Resolved** | Unified `#0B0F17/#10151F/#141B26/#19212F`, defined `@theme` `--color-ide-*`, published exact `xs..lg` classes, added `prefers-reduced-motion` CSS |
| **Warning 3** | Unlisted scroll tab strips & missing `layoutScroll` note | **Resolved** | Explicitly mapped all 8 `SegmentedPillGroup` `layoutId`s and kept `overflow-x-auto` bottom/modal tabs border-styled |
| **Warning 4** | Non-existent `packages/ladder-editor/tsconfig` ref & inline author note in §3 #3 | **Resolved** | Cleaned spec text; enforced relative `.ts`/`.tsx` imports & zero `.css` imports inside `MicroButtons.tsx` |
| **Nit 1** | Test baseline count `>= 88`, resolved `motion@12.43.0`, missing `EditorAIAssistantPanel` & `VoiceRequirementInput` | **Resolved** | Updated target to `> 88` (`>= 93`), documented `12.43.0`, added `EditorAIAssistantPanel` & `VoiceRequirementInput` to scope |
