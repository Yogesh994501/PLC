import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  convertRungToLogicalExpressions,
  validateRungConnectivity,
  validateUniversalProject,
} from '../../ladder-core/src/index.ts';
import { LadderDiagramSvg } from '../../ladder-renderer/src/index.ts';
import {
  createInitialEditorState,
  createInteractiveFX5UMotorControlDemo,
  editorReducer,
  exportProjectToJson,
  importProjectFromJson,
  InMemoryProjectStorageAdapter,
  resolveEditorShortcut,
} from './index.ts';

const RENDER_DISPLAY = {
  theme: 'engineering' as const,
  showGrid: true,
  showDeviceLabels: true,
  showComments: true,
  showRightRail: true,
};

function getActiveNetwork(state: ReturnType<typeof createInitialEditorState>) {
  const prog =
    state.document.programs.find((p) => p.id === state.selection.programId) ??
    state.document.programs[0];
  return (
    prog.networks.find((n) => n.id === state.selection.networkId) ?? prog.networks[0]
  );
}

test('Phase 4 [1/10]: Element insertion (contact, coil, instruction) updates document & connectivity', () => {
  let state = createInitialEditorState(createInteractiveFX5UMotorControlDemo());
  const rung1Id = getActiveNetwork(state).rungs[0].id;

  // Insert NO contact after Start PB
  state = editorReducer(state, {
    type: 'SELECT_ELEMENT',
    rungId: rung1Id,
    elementId: 'el_start_pb',
  });
  state = editorReducer(state, {
    type: 'INSERT_CATALOGUE_ITEM',
    itemId: 'contact_no',
    overrides: { address: 'SYM_INTERLOCK_1', symbol: 'DOOR_CLOSED' },
  });

  const rungAfterContact = getActiveNetwork(state).rungs[0];
  assert.ok(rungAfterContact.elements.some((e) => e.device.address === 'SYM_INTERLOCK_1'));
  assert.equal(validateRungConnectivity(rungAfterContact).length, 0);

  // Insert SET coil onto output bus
  state = editorReducer(state, {
    type: 'INSERT_CATALOGUE_ITEM',
    itemId: 'coil_set',
    overrides: { address: 'SYM_RUN_FLAG', symbol: 'RUN_LATCH' },
  });
  const rungAfterCoil = getActiveNetwork(state).rungs[0];
  assert.equal(rungAfterCoil.outputInstructions.length, 2);
  assert.ok(rungAfterCoil.outputInstructions.some((o) => o.device.address === 'SYM_RUN_FLAG'));
  assert.equal(validateRungConnectivity(rungAfterCoil).length, 0);

  // Insert TON timer instruction
  state = editorReducer(state, {
    type: 'INSERT_CATALOGUE_ITEM',
    itemId: 'inst_timer',
    overrides: { address: 'SYM_TMR_DELAY', symbol: 'START_DELAY' },
  });
  const rungAfterInst = getActiveNetwork(state).rungs[0];
  assert.ok(
    rungAfterInst.outputInstructions.some(
      (o) => o.kind === 'instruction' && o.opcode === 'TON' && o.device.address === 'SYM_TMR_DELAY'
    )
  );
  assert.equal(validateUniversalProject(state.document).valid, true);
});

test('Phase 4 [2/10]: Rung creation, duplication, deletion & element deletion with connectivity guards', () => {
  let state = createInitialEditorState(createInteractiveFX5UMotorControlDemo());
  assert.equal(getActiveNetwork(state).rungs.length, 3);

  // Create new rung
  state = editorReducer(state, { type: 'CREATE_RUNG', label: 'Auxiliary Fan Control' });
  assert.equal(getActiveNetwork(state).rungs.length, 4);
  const createdRungId = state.selection.rungId!;
  assert.ok(createdRungId);

  // Duplicate rung
  state = editorReducer(state, { type: 'DUPLICATE_RUNG', rungId: createdRungId });
  assert.equal(getActiveNetwork(state).rungs.length, 5);

  // Delete duplicated rung
  const dupRungId = state.selection.rungId!;
  state = editorReducer(state, { type: 'DELETE_RUNG', rungId: dupRungId });
  assert.equal(getActiveNetwork(state).rungs.length, 4);

  // Delete an input contact on rung 1
  const rung1Id = getActiveNetwork(state).rungs[0].id;
  state = editorReducer(state, {
    type: 'SELECT_ELEMENT',
    rungId: rung1Id,
    elementId: 'el_estop_nc',
  });
  state = editorReducer(state, { type: 'DELETE_SELECTION' });
  const rung1After = getActiveNetwork(state).rungs[0];
  assert.equal(rung1After.elements.some((e) => e.id === 'el_estop_nc'), false);
  assert.equal(validateRungConnectivity(rung1After).length, 0);

  // Deleting the sole remaining output coil must be rejected cleanly without corrupting document
  state = editorReducer(state, {
    type: 'SELECT_ELEMENT',
    rungId: rung1Id,
    elementId: 'el_motor_coil',
  });
  const beforeAttempt = state.document;
  state = editorReducer(state, { type: 'DELETE_SELECTION' });
  assert.equal(state.document, beforeAttempt);
  assert.equal(state.statusBanner?.level, 'error');
});

test('Phase 4 [3/10]: Contact editing, coil editing, address changes & invalid edit rejection', () => {
  let state = createInitialEditorState(createInteractiveFX5UMotorControlDemo());
  const rung1Id = getActiveNetwork(state).rungs[0].id;

  // Edit Start PB contact: NO -> NC, address, symbol, comment
  state = editorReducer(state, {
    type: 'UPDATE_ELEMENT',
    elementId: 'el_start_pb',
    patch: {
      contactType: 'NC',
      address: 'SYM_START_NC_1',
      symbol: 'START_SAFE',
      comment: 'Converted to NC for educational walkthrough',
    },
  });

  const editedContact = getActiveNetwork(state).rungs[0].elements.find(
    (e) => e.id === 'el_start_pb'
  );
  assert.equal(editedContact?.kind, 'contact');
  if (editedContact?.kind === 'contact') {
    assert.equal(editedContact.contactType, 'NC');
    assert.equal(editedContact.device.address, 'SYM_START_NC_1');
    assert.equal(editedContact.symbol, 'START_SAFE');
    assert.equal(editedContact.comment, 'Converted to NC for educational walkthrough');
  }

  // Edit motor coil: NORMAL -> SET
  state = editorReducer(state, {
    type: 'UPDATE_ELEMENT',
    elementId: 'el_motor_coil',
    patch: { coilType: 'SET', address: 'SYM_MOTOR_LATCH' },
  });
  const editedCoil = getActiveNetwork(state).rungs[0].outputInstructions[0];
  assert.equal(editedCoil.kind, 'coil');
  if (editedCoil.kind === 'coil') {
    assert.equal(editedCoil.coilType, 'SET');
    assert.equal(editedCoil.device.address, 'SYM_MOTOR_LATCH');
  }

  // Reject invalid edits: empty address & coil targeting INPUT family
  const docBeforeInvalid = state.document;
  state = editorReducer(state, {
    type: 'UPDATE_ELEMENT',
    elementId: 'el_start_pb',
    patch: { address: '   ' },
  });
  assert.equal(state.document, docBeforeInvalid);
  assert.equal(state.statusBanner?.level, 'error');

  state = editorReducer(state, {
    type: 'UPDATE_ELEMENT',
    elementId: 'el_motor_coil',
    patch: { deviceFamily: 'INPUT' },
  });
  assert.equal(state.document, docBeforeInvalid);
  assert.equal(state.statusBanner?.level, 'error');
  assert.equal(findRungValid(state, rung1Id), true);
});

function findRungValid(
  state: ReturnType<typeof createInitialEditorState>,
  rungId: string
): boolean {
  const rung = getActiveNetwork(state).rungs.find((r) => r.id === rungId);
  return Boolean(rung && validateRungConnectivity(rung).length === 0);
}

test('Phase 4 [4/10]: Series connection editing (insert before, insert after, reorder)', () => {
  let state = createInitialEditorState(createInteractiveFX5UMotorControlDemo());
  const rung2 = getActiveNetwork(state).rungs[1];
  const origId = rung2.mainPath.elementIds[0];

  // Insert before existing contact
  state = editorReducer(state, {
    type: 'INSERT_CATALOGUE_ITEM',
    itemId: 'contact_no',
    rungId: rung2.id,
    referenceElementId: origId,
    position: 'before',
    overrides: { address: 'SYM_PRE_COND' },
  });
  const preId = state.selection.elementId!;
  assert.deepEqual(getActiveNetwork(state).rungs[1].mainPath.elementIds, [preId, origId]);

  // Insert after original contact
  state = editorReducer(state, {
    type: 'INSERT_CATALOGUE_ITEM',
    itemId: 'contact_nc',
    rungId: rung2.id,
    referenceElementId: origId,
    position: 'after',
    overrides: { address: 'SYM_POST_COND' },
  });
  const postId = state.selection.elementId!;
  assert.deepEqual(getActiveNetwork(state).rungs[1].mainPath.elementIds, [
    preId,
    origId,
    postId,
  ]);

  // Reorder postId left by 1
  state = editorReducer(state, {
    type: 'REORDER_ELEMENT',
    elementId: postId,
    direction: -1,
  });
  assert.deepEqual(getActiveNetwork(state).rungs[1].mainPath.elementIds, [
    preId,
    postId,
    origId,
  ]);
  assert.equal(validateRungConnectivity(getActiveNetwork(state).rungs[1]).length, 0);
});

test('Phase 4 [5/10]: Parallel branch preview, creation, merging, deletion & OR vs AND preservation', () => {
  let state = createInitialEditorState(createInteractiveFX5UMotorControlDemo());
  const rung2 = getActiveNetwork(state).rungs[1];
  const baseContactId = rung2.mainPath.elementIds[0];

  // Begin branch preview around rung2's contact
  state = editorReducer(state, {
    type: 'BEGIN_BRANCH_PREVIEW',
    rungId: rung2.id,
    anchorElementId: baseContactId,
  });
  assert.equal(state.operation.type, 'branch-preview');
  if (state.operation.type === 'branch-preview') {
    assert.equal(state.operation.preview.valid, true);
  }

  // Update preview address and commit branch
  state = editorReducer(state, {
    type: 'UPDATE_BRANCH_PREVIEW',
    defaultAddress: 'SYM_MANUAL_OVERRIDE',
    defaultSymbol: 'MANUAL_TEST',
  });
  state = editorReducer(state, { type: 'COMMIT_BRANCH_PREVIEW' });
  assert.equal(state.operation.type, 'idle');

  const rung2AfterBranch = getActiveNetwork(state).rungs[1];
  assert.equal(rung2AfterBranch.branches.length, 1);
  const firstBranchId = rung2AfterBranch.branches[0].id;
  assert.equal(validateRungConnectivity(rung2AfterBranch).length, 0);

  // Verify logical expression is OR (never accidentally turned into AND)
  const logic = convertRungToLogicalExpressions(rung2AfterBranch);
  assert.equal(logic.ok, true);
  if (logic.ok) {
    assert.equal(logic.driveCondition.type, 'OR');
  }

  // Add second parallel branch on same rung, then merge branch 2's merge node to branch 1
  state = editorReducer(state, {
    type: 'BEGIN_BRANCH_PREVIEW',
    rungId: rung2.id,
    anchorElementId: baseContactId,
  });
  state = editorReducer(state, {
    type: 'UPDATE_BRANCH_PREVIEW',
    defaultAddress: 'SYM_REMOTE_TEST',
  });
  state = editorReducer(state, { type: 'COMMIT_BRANCH_PREVIEW' });
  const rung2WithTwo = getActiveNetwork(state).rungs[1];
  assert.equal(rung2WithTwo.branches.length, 2);
  const secondBranchId = rung2WithTwo.branches[1].id;

  state = editorReducer(state, {
    type: 'MERGE_BRANCHES',
    rungId: rung2.id,
    sourceBranchId: secondBranchId,
    targetBranchId: firstBranchId,
  });
  const rung2Merged = getActiveNetwork(state).rungs[1];
  assert.equal(
    rung2Merged.branches[1].mergeToNodeId,
    rung2Merged.branches[0].mergeToNodeId
  );
  assert.equal(validateRungConnectivity(rung2Merged).length, 0);

  // Delete both branches cleanly
  state = editorReducer(state, {
    type: 'DELETE_BRANCH',
    rungId: rung2.id,
    branchId: secondBranchId,
  });
  state = editorReducer(state, {
    type: 'DELETE_BRANCH',
    rungId: rung2.id,
    branchId: firstBranchId,
  });
  assert.equal(getActiveNetwork(state).rungs[1].branches.length, 0);
  assert.equal(validateRungConnectivity(getActiveNetwork(state).rungs[1]).length, 0);
});

test('Phase 4 [6/10]: Reliable multi-step Undo and Redo restoring full structured document', () => {
  let state = createInitialEditorState(createInteractiveFX5UMotorControlDemo());
  const originalSnapshot = JSON.stringify(state.document.programs);

  // Step 1: Edit address
  state = editorReducer(state, {
    type: 'UPDATE_ELEMENT',
    elementId: 'el_start_pb',
    patch: { address: 'SYM_START_EDITED' },
  });
  const afterStep1 = JSON.stringify(state.document.programs);

  // Step 2: Create a new rung
  state = editorReducer(state, { type: 'CREATE_RUNG', label: 'Extra Rung' });
  const afterStep2 = JSON.stringify(state.document.programs);
  assert.equal(state.history.past.length, 2);

  // Undo step 2 -> matches step 1
  state = editorReducer(state, { type: 'UNDO' });
  assert.equal(JSON.stringify(state.document.programs), afterStep1);
  assert.equal(state.history.future.length, 1);

  // Undo step 1 -> matches original
  state = editorReducer(state, { type: 'UNDO' });
  assert.equal(JSON.stringify(state.document.programs), originalSnapshot);
  assert.equal(state.history.past.length, 0);
  assert.equal(state.history.future.length, 2);

  // Redo step 1 & step 2 -> restores exact step 2 state
  state = editorReducer(state, { type: 'REDO' });
  assert.equal(JSON.stringify(state.document.programs), afterStep1);
  state = editorReducer(state, { type: 'REDO' });
  assert.equal(JSON.stringify(state.document.programs), afterStep2);
  assert.equal(state.history.future.length, 0);
});

test('Phase 4 [7/10]: Copy and Paste with unique IDs and multi-selection support', () => {
  let state = createInitialEditorState(createInteractiveFX5UMotorControlDemo());
  const rung1Id = getActiveNetwork(state).rungs[0].id;
  const rung2Id = getActiveNetwork(state).rungs[1].id;

  // Multi-select two contacts on rung 1
  state = editorReducer(state, {
    type: 'SELECT_ELEMENT',
    rungId: rung1Id,
    elementId: 'el_start_pb',
    additive: false,
  });
  state = editorReducer(state, {
    type: 'SELECT_ELEMENT',
    rungId: rung1Id,
    elementId: 'el_stop_pb',
    additive: true,
  });
  assert.deepEqual(state.selection.selectedElementIds, ['el_start_pb', 'el_stop_pb']);

  // Copy & Paste into rung 2
  state = editorReducer(state, { type: 'COPY_SELECTION' });
  assert.equal(state.clipboard?.elements.length, 2);

  state = editorReducer(state, { type: 'PASTE_CLIPBOARD', rungId: rung2Id });
  const rung2After = getActiveNetwork(state).rungs[1];
  assert.equal(rung2After.mainPath.elementIds.length, 3);
  // Ensure pasted IDs do not collide with rung 1 IDs
  assert.equal(rung2After.elements.some((e) => e.id === 'el_start_pb'), false);
  assert.equal(validateUniversalProject(state.document).valid, true);
});

test('Phase 4 [8/10]: Save/Open persistence, JSON serialization round-trip & malformed file handling', () => {
  const storage = new InMemoryProjectStorageAdapter();
  let state = createInitialEditorState(createInteractiveFX5UMotorControlDemo());

  // Add vendor metadata to confirm unsupported attributes are preserved on save/reload
  state = editorReducer(state, {
    type: 'UPDATE_ELEMENT',
    elementId: 'el_start_pb',
    patch: {
      address: 'SYM_START_SAVED',
      vendorMetadata: { vendorNote: 'FX5U_SAMPLE_PRESERVED', latchRetentive: true },
    },
  });

  // Save via storage adapter
  const saveRes = storage.saveProject(state.document, '2.3.0');
  assert.equal(saveRes.ok, true);
  assert.equal(storage.listProjects().length, 1);

  // Load via storage adapter
  const loadRes = storage.loadProject(state.document.id);
  assert.equal(loadRes.ok, true);
  assert.equal(loadRes.documentVersion, '2.3.0');
  assert.ok(loadRes.project);
  const loadedRung1 = loadRes.project!.programs[0].networks[0].rungs[0];
  assert.equal(loadedRung1.branches.length, 1);
  const loadedStart = loadedRung1.elements.find((e) => e.id === 'el_start_pb');
  assert.equal(loadedStart?.device.address, 'SYM_START_SAVED');
  assert.equal(
    loadedStart?.manufacturerMetadata?.vendorAttributes?.vendorNote,
    'FX5U_SAMPLE_PRESERVED'
  );

  // Direct JSON export / import
  const exported = exportProjectToJson(state.document, '2.3.0');
  const imported = importProjectFromJson(exported.json);
  assert.equal(imported.ok, true);
  assert.equal(imported.documentVersion, '2.3.0');

  // Malformed JSON & tampered checksum must fail gracefully
  const badSyntax = importProjectFromJson('{ not valid json');
  assert.equal(badSyntax.ok, false);
  assert.ok(badSyntax.error);

  const tampered = importProjectFromJson(exported.json.replace('SYM_START_SAVED', 'TAMPERED_ADDR'));
  assert.equal(tampered.ok, false);
  assert.match(tampered.error ?? '', /integrity|checksum/i);
});

test('Phase 4 [9/10]: Keyboard shortcut resolver scopes strictly to editor & respects form inputs', () => {
  const baseCtx = {
    isInsideEditor: true,
    isEditableTarget: false,
    hasSelection: true,
    hasActiveOperation: false,
  };

  assert.equal(resolveEditorShortcut({ key: 'z', ctrlKey: true }, baseCtx), 'undo');
  assert.equal(resolveEditorShortcut({ key: 'y', ctrlKey: true }, baseCtx), 'redo');
  assert.equal(resolveEditorShortcut({ key: 'z', ctrlKey: true, shiftKey: true }, baseCtx), 'redo');
  assert.equal(resolveEditorShortcut({ key: 's', ctrlKey: true }, baseCtx), 'save');
  assert.equal(resolveEditorShortcut({ key: 'Delete' }, baseCtx), 'delete');
  assert.equal(resolveEditorShortcut({ key: 'c', ctrlKey: true }, baseCtx), 'copy');
  assert.equal(resolveEditorShortcut({ key: 'v', ctrlKey: true }, baseCtx), 'paste');
  assert.equal(resolveEditorShortcut({ key: 'Escape' }, baseCtx), 'escape');
  assert.equal(resolveEditorShortcut({ key: '+', ctrlKey: true }, baseCtx), 'zoom-in');
  assert.equal(resolveEditorShortcut({ key: '-', ctrlKey: true }, baseCtx), 'zoom-out');
  assert.equal(resolveEditorShortcut({ key: '0', ctrlKey: true }, baseCtx), 'zoom-fit');

  // Outside editor -> never intercept browser shortcuts
  assert.equal(
    resolveEditorShortcut({ key: 'z', ctrlKey: true }, { ...baseCtx, isInsideEditor: false }),
    null
  );
  // Inside input field -> do not intercept Delete/Copy/Undo, allow Ctrl+S
  assert.equal(
    resolveEditorShortcut({ key: 'Delete' }, { ...baseCtx, isEditableTarget: true }),
    null
  );
  assert.equal(
    resolveEditorShortcut({ key: 's', ctrlKey: true }, { ...baseCtx, isEditableTarget: true }),
    'save'
  );
});

test('Phase 4 [10/10]: Renderer SVG synchronization after edits, branch creation, and undo', () => {
  let state = createInitialEditorState(createInteractiveFX5UMotorControlDemo());
  const netBefore = getActiveNetwork(state);
  const svgBefore = renderToStaticMarkup(
    React.createElement(LadderDiagramSvg, {
      network: netBefore,
      display: RENDER_DISPLAY,
      selection: {
        selectedRungId: state.selection.rungId,
        selectedElementId: state.selection.elementId,
      },
    })
  );
  assert.ok(svgBefore.includes('SYM_START_PB'));
  assert.equal(svgBefore.includes('SYM_LIVE_SYNC_99'), false);

  // Edit Start PB -> NC + new address, then add a parallel branch on Rung 2
  state = editorReducer(state, {
    type: 'UPDATE_ELEMENT',
    elementId: 'el_start_pb',
    patch: { contactType: 'NC', address: 'SYM_LIVE_SYNC_99' },
  });
  const rung2Id = getActiveNetwork(state).rungs[1].id;
  state = editorReducer(state, {
    type: 'BEGIN_BRANCH_PREVIEW',
    rungId: rung2Id,
    anchorElementId: getActiveNetwork(state).rungs[1].mainPath.elementIds[0],
  });
  state = editorReducer(state, {
    type: 'UPDATE_BRANCH_PREVIEW',
    defaultAddress: 'SYM_HOLD_SYNC_2',
  });
  state = editorReducer(state, { type: 'COMMIT_BRANCH_PREVIEW' });

  const svgAfterEdit = renderToStaticMarkup(
    React.createElement(LadderDiagramSvg, {
      network: getActiveNetwork(state),
      display: RENDER_DISPLAY,
      selection: {
        selectedRungId: state.selection.rungId,
        selectedElementId: state.selection.elementId,
      },
    })
  );
  assert.ok(svgAfterEdit.includes('SYM_LIVE_SYNC_99'));
  assert.ok(svgAfterEdit.includes('SYM_HOLD_SYNC_2'));
  assert.ok(svgAfterEdit.includes('data-contact-type="NC"'));
  assert.equal(svgAfterEdit.includes('RENDER ERROR'), false);

  // Undo twice -> SVG synchronizes right back to SYM_START_PB without SYM_HOLD_SYNC_2
  state = editorReducer(state, { type: 'UNDO' });
  state = editorReducer(state, { type: 'UNDO' });
  const svgAfterUndo = renderToStaticMarkup(
    React.createElement(LadderDiagramSvg, {
      network: getActiveNetwork(state),
      display: RENDER_DISPLAY,
      selection: {
        selectedRungId: state.selection.rungId,
        selectedElementId: state.selection.elementId,
      },
    })
  );
  assert.ok(svgAfterUndo.includes('SYM_START_PB'));
  assert.equal(svgAfterUndo.includes('SYM_HOLD_SYNC_2'), false);
});
