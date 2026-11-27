import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createFx5uExportVerificationProject } from '../../manufacturers/mitsubishi/fx5u/project/examples.ts';
import { UnifiedExportModal } from './UnifiedExportModal.tsx';

test('UnifiedExportModal renders MITSUBISHI FX5U — EXPORT CENTER with telemetry, actions, and honest status badges', () => {
  const project = createFx5uExportVerificationProject();
  const html = renderToStaticMarkup(
    <UnifiedExportModal project={project} documentVersion="1.0.0" onClose={() => {}} />
  );

  assert.ok(html.includes('MITSUBISHI FX5U — EXPORT CENTER'));
  assert.ok(html.includes('data-testid="export-preview-summary"'));
  assert.ok(html.includes('FX5U-32MR/ES'));
  assert.ok(html.includes('data-testid="export-validate-btn"'));
  assert.ok(html.includes('data-testid="export-preview-selected-btn"'));
  assert.ok(html.includes('data-testid="export-execute-btn"'));
  assert.ok(html.includes('data-testid="export-view-report-btn"'));
  assert.ok(html.includes('UNSUPPORTED NATIVE BINARY'));
  assert.ok(html.includes('EXPERIMENTAL · NOT VERIFIED IN GX WORKS3'));
  assert.ok(html.includes('AVAILABLE (DOCS ONLY)'));
  assert.ok(html.includes('exchange-format-gx3_iec61131_xml'));
  assert.ok(html.includes('exchange-format-gx3_label_csv'));
  assert.ok(html.includes('exchange-format-mitsubishi_il'));
  assert.ok(html.includes('exchange-format-mitsubishi_st'));
});
