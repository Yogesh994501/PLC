import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyWorkspacePreset,
  clampBottomHeight,
  clampLeftWidth,
  clampRightWidth,
  computeEffectiveDockedWidths,
  createDefaultWorkspaceLayout,
  exitFocusModeState,
  PANEL_BOUNDS,
  sanitizeWorkspaceLayout,
  selectBottomTabState,
  toggleBottomPanelState,
  toggleFocusModeState,
  toggleLeftPanelState,
  toggleRightPanelState,
} from './workspaceLayout';

test('default workspace layout opens all panels on desktop and compacts on narrow screens', () => {
  const desktop = createDefaultWorkspaceLayout(1440);
  assert.equal(desktop.preset, 'standard');
  assert.equal(desktop.leftOpen, true);
  assert.equal(desktop.rightOpen, true);
  assert.equal(desktop.bottomOpen, true);
  assert.equal(desktop.bottomHidden, false);

  const narrow = createDefaultWorkspaceLayout(836);
  assert.equal(narrow.leftOpen, false);
  assert.equal(narrow.rightOpen, false);
  assert.equal(narrow.bottomOpen, false);
  assert.equal(narrow.bottomHidden, false);
});

test('panel width and height clamping enforces industrial IDE min/max limits', () => {
  assert.equal(clampLeftWidth(50), PANEL_BOUNDS.left.min);
  assert.equal(clampLeftWidth(999), PANEL_BOUNDS.left.max);
  assert.equal(clampLeftWidth(285.4), 285);

  assert.equal(clampRightWidth(100), PANEL_BOUNDS.right.min);
  assert.equal(clampRightWidth(800), PANEL_BOUNDS.right.max);
  assert.equal(clampRightWidth(310), 310);

  assert.equal(clampBottomHeight(40), PANEL_BOUNDS.bottom.min);
  assert.equal(clampBottomHeight(900), PANEL_BOUNDS.bottom.max);
  assert.equal(clampBottomHeight(240), 240);
});

test('Focus Mode hides all three panels completely and restores previous arrangement on exit', () => {
  let state = createDefaultWorkspaceLayout(1440);
  state = {
    ...state,
    preset: 'programming',
    leftOpen: true,
    rightOpen: false,
    bottomOpen: false,
    bottomHidden: false,
    leftWidth: 312,
    rightWidth: 340,
    bottomHeight: 260,
    leftTab: 'devices',
    bottomTab: 'simulation',
  };

  // Enter Focus Mode
  const focused = toggleFocusModeState(state);
  assert.equal(focused.preset, 'focus');
  assert.equal(focused.leftOpen, false);
  assert.equal(focused.rightOpen, false);
  assert.equal(focused.bottomOpen, false);
  assert.equal(focused.bottomHidden, true);
  // Preserves custom widths/heights
  assert.equal(focused.leftWidth, 312);
  assert.equal(focused.rightWidth, 340);
  assert.equal(focused.bottomHeight, 260);

  // Exit Focus Mode (e.g. via Escape or Focus Mode button)
  const restored = exitFocusModeState(focused);
  assert.equal(restored.preset, 'programming');
  assert.equal(restored.leftOpen, true);
  assert.equal(restored.rightOpen, false);
  assert.equal(restored.bottomOpen, false);
  assert.equal(restored.bottomHidden, false);
  assert.equal(restored.leftTab, 'devices');
  assert.equal(restored.bottomTab, 'simulation');
  assert.equal(restored.leftWidth, 312);
  assert.equal(restored.rightWidth, 340);
  assert.equal(restored.bottomHeight, 260);
});

test('all 5 workspace presets configure panels and tabs accurately', () => {
  const base = createDefaultWorkspaceLayout(1440);

  const programming = applyWorkspacePreset(base, 'programming');
  assert.equal(programming.preset, 'programming');
  assert.equal(programming.leftOpen, true);
  assert.equal(programming.rightOpen, true);
  assert.equal(programming.bottomOpen, false);
  assert.equal(programming.bottomHidden, false);

  const simulation = applyWorkspacePreset(base, 'simulation');
  assert.equal(simulation.preset, 'simulation');
  assert.equal(simulation.leftOpen, false);
  assert.equal(simulation.rightOpen, false);
  assert.equal(simulation.bottomOpen, true);
  assert.equal(simulation.bottomHidden, false);
  assert.equal(simulation.bottomTab, 'simulation');

  const validation = applyWorkspacePreset(base, 'validation');
  assert.equal(validation.preset, 'validation');
  assert.equal(validation.leftOpen, false);
  assert.equal(validation.rightOpen, false);
  assert.equal(validation.bottomOpen, true);
  assert.equal(validation.bottomHidden, false);
  assert.equal(validation.bottomTab, 'validation');

  const focus = applyWorkspacePreset(validation, 'focus');
  assert.equal(focus.preset, 'focus');
  assert.equal(focus.leftOpen, false);
  assert.equal(focus.rightOpen, false);
  assert.equal(focus.bottomHidden, true);

  const standard = applyWorkspacePreset(focus, 'standard');
  assert.equal(standard.preset, 'standard');
  assert.equal(standard.leftOpen, true);
  assert.equal(standard.rightOpen, true);
  assert.equal(standard.bottomOpen, true);
  assert.equal(standard.bottomHidden, false);
});

test('independent panel toggles work cleanly including waking from Focus Mode', () => {
  let state = createDefaultWorkspaceLayout(1440);
  state = toggleLeftPanelState(state);
  assert.equal(state.leftOpen, false);
  assert.equal(state.rightOpen, true);

  state = toggleRightPanelState(state);
  assert.equal(state.rightOpen, false);

  state = toggleBottomPanelState(state);
  assert.equal(state.bottomOpen, false);
  assert.equal(state.bottomHidden, false);

  // Entering Focus Mode then toggling bottom brings bottom dock back cleanly
  const focused = applyWorkspacePreset(state, 'focus');
  assert.equal(focused.bottomHidden, true);
  const woken = toggleBottomPanelState(focused);
  assert.equal(woken.bottomHidden, false);
  assert.equal(woken.bottomOpen, true);
  assert.notEqual(woken.preset, 'focus');

  // Selecting a bottom tab wakes bottom dock
  const tabWoken = selectBottomTabState(focused, 'io');
  assert.equal(tabWoken.bottomTab, 'io');
  assert.equal(tabWoken.bottomHidden, false);
  assert.equal(tabWoken.bottomOpen, true);
});

test('computeEffectiveDockedWidths guarantees minimum central canvas width on mid-size viewports', () => {
  const { effectiveLeftWidth, effectiveRightWidth } = computeEffectiveDockedWidths(
    1024,
    true,
    true,
    420,
    460
  );
  const remainingCanvas = 1024 - effectiveLeftWidth - effectiveRightWidth;
  assert.ok(
    remainingCanvas >= PANEL_BOUNDS.minCanvasWidth - 20,
    `Expected canvas width to stay protected on 1024px, got ${remainingCanvas}px`
  );
});

test('sanitizeWorkspaceLayout safely restores persisted preferences and rejects corrupted inputs', () => {
  const valid = sanitizeWorkspaceLayout({
    preset: 'simulation',
    leftOpen: false,
    rightOpen: true,
    bottomOpen: true,
    bottomHidden: false,
    leftWidth: 300,
    rightWidth: 350,
    bottomHeight: 280,
    leftTab: 'library',
    bottomTab: 'simulation',
    showGrid: false,
  });
  assert.equal(valid.preset, 'simulation');
  assert.equal(valid.leftWidth, 300);
  assert.equal(valid.rightWidth, 350);
  assert.equal(valid.bottomHeight, 280);
  assert.equal(valid.leftTab, 'library');
  assert.equal(valid.showGrid, false);

  const corrupted = sanitizeWorkspaceLayout({
    preset: 'invalid-mode',
    leftWidth: -500,
    rightWidth: 99999,
    bottomHeight: 'NaN',
  });
  assert.equal(corrupted.preset, 'standard');
  assert.equal(corrupted.leftWidth, PANEL_BOUNDS.left.min);
  assert.equal(corrupted.rightWidth, PANEL_BOUNDS.right.max);
  assert.equal(corrupted.bottomHeight, PANEL_BOUNDS.bottom.default);
});

import {
  reconcileWorkspaceLayoutForViewport,
} from './workspaceLayout';
import {
  applyEditorPreset,
  createDefaultEditorLayout,
  reconcileEditorLayoutForViewport,
  sanitizeEditorLayout,
  toggleEditorFocusLayout,
  toggleEditorPanelInLayout,
} from '../../packages/ladder-editor/src/editorLayout.ts';

test('Narrow (<960px) cold-start, mutual overlay exclusivity, and viewport resize reconciliation', () => {
  const coldMobile = createDefaultWorkspaceLayout(390);
  assert.equal(coldMobile.leftOpen, false);
  assert.equal(coldMobile.rightOpen, false);
  assert.equal(coldMobile.bottomOpen, false);

  const sanitizedMobile = sanitizeWorkspaceLayout(
    { leftOpen: true, rightOpen: true, bottomOpen: true },
    390
  );
  assert.equal(sanitizedMobile.leftOpen, false);
  assert.equal(sanitizedMobile.rightOpen, false);

  const openedLeft = toggleLeftPanelState(sanitizedMobile, true);
  assert.equal(openedLeft.leftOpen, true);
  assert.equal(openedLeft.rightOpen, false);
  const openedRight = toggleRightPanelState(openedLeft, true);
  assert.equal(openedRight.rightOpen, true);
  assert.equal(openedRight.leftOpen, false, 'Opening right drawer on <960px closes left drawer');

  const shrunk = reconcileWorkspaceLayoutForViewport(createDefaultWorkspaceLayout(1440), 1440, 836);
  assert.equal(shrunk.leftOpen, false);
  assert.equal(shrunk.rightOpen, false);
  assert.equal(shrunk.bottomOpen, false);
});

test('Universal Editor layout supports 5 presets, Focus Mode, narrow overlays, and resize reconciliation', () => {
  const ed = createDefaultEditorLayout(1440);
  assert.equal(ed.preset, 'standard');
  assert.equal(ed.leftOpen, true);

  const focus = applyEditorPreset(ed, 'focus').layout;
  assert.equal(focus.preset, 'focus');
  assert.equal(focus.leftOpen, false);
  assert.equal(focus.rightOpen, false);
  assert.equal(focus.bottomOpen, false);

  const restored = toggleEditorFocusLayout(focus);
  assert.equal(restored.preset, 'standard');
  assert.equal(restored.leftOpen, true);

  const edMobile = sanitizeEditorLayout({ leftOpen: true, rightOpen: true }, 390);
  assert.equal(edMobile.leftOpen, false);
  assert.equal(edMobile.rightOpen, false);
  const edLeft = toggleEditorPanelInLayout(edMobile, 'left', true);
  const edRight = toggleEditorPanelInLayout(edLeft, 'right', true);
  assert.equal(edRight.rightOpen, true);
  assert.equal(edRight.leftOpen, false);

  const edShrunk = reconcileEditorLayoutForViewport(ed, 1440, 768);
  assert.equal(edShrunk.leftOpen, false);
  assert.equal(edShrunk.rightOpen, false);
});
