import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  FuseActionButton,
  SegmentedPillGroup,
  SpecularButton,
  SquishSwitch,
} from './MicroButtons.tsx';

test('SpecularButton disabled state never emits tabindex="0" (protects modal focus traps)', () => {
  const html = renderToStaticMarkup(
    <SpecularButton disabled variant="primary" data-testid="disabled-specular">
      Disabled Action
    </SpecularButton>
  );
  assert.ok(html.includes('disabled=""'));
  assert.ok(!html.includes('tabindex="0"'), `Disabled button must not get tabindex=0: ${html}`);
  assert.ok(html.includes('data-testid="disabled-specular"'));
});

test('SpecularButton forwards variants, aria-label, type, and inner content', () => {
  const html = renderToStaticMarkup(
    <SpecularButton variant="emerald" size="md" aria-label="Start Simulation" type="submit">
      Simulate
    </SpecularButton>
  );
  assert.ok(html.includes('aria-label="Start Simulation"'));
  assert.ok(html.includes('type="submit"'));
  assert.ok(html.includes('Simulate'));
});

test('SegmentedPillGroup uses valid ARIA roles for tablist and group without layoutId when disabled', () => {
  const tabHtml = renderToStaticMarkup(
    <SegmentedPillGroup
      role="tablist"
      layoutId="test-tabs"
      ariaLabel="Stage Switcher"
      disableLayoutAnimation
      value="a"
      onChange={() => {}}
      items={[
        { id: 'a', label: 'Stage A' },
        { id: 'b', label: 'Stage B' },
      ]}
    />
  );
  assert.ok(tabHtml.includes('role="tablist"'));
  assert.ok(tabHtml.includes('role="tab"'));
  assert.ok(tabHtml.includes('aria-selected="true"'));

  const groupHtml = renderToStaticMarkup(
    <SegmentedPillGroup
      role="group"
      layoutId="test-group"
      ariaLabel="Mode Switcher"
      value="eng"
      onChange={() => {}}
      items={[
        { id: 'eng', label: 'Eng' },
        { id: 'mod', label: 'Mod' },
      ]}
    />
  );
  assert.ok(groupHtml.includes('role="group"'));
  assert.ok(groupHtml.includes('aria-pressed="true"'));
  assert.ok(!groupHtml.includes('role="tab"'));
});

test('SquishSwitch renders a native checkbox input inside label with testId and checked state', () => {
  const html = renderToStaticMarkup(
    <SquishSwitch
      checked
      testId="safety-ack-switch"
      ariaLabel="Confirm engineering review"
      label="I confirm this artifact"
      onChange={() => {}}
    />
  );
  assert.ok(html.includes('<input'));
  assert.ok(html.includes('type="checkbox"'));
  assert.ok(html.includes('data-testid="safety-ack-switch"'));
  assert.ok(html.includes('checked=""'));
  assert.ok(html.includes('I confirm this artifact'));
});

test('FuseActionButton renders cleanly in SSR without DOM window errors', () => {
  const html = renderToStaticMarkup(
    <FuseActionButton variant="amber" data-testid="save-fuse-btn">
      Save*
    </FuseActionButton>
  );
  assert.ok(html.includes('data-testid="save-fuse-btn"'));
  assert.ok(html.includes('Save*'));
});
