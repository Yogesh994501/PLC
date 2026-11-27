import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { SIMULATION_SCENARIOS } from '../../packages/plc-simulator/src/scenarios.ts';
import { runLadderGenerationAgent, type AIProviderAdapter } from '../../services/api/app/ai/index.ts';

const ROOT_DIR = process.cwd();
const SCREENSHOT_DIR = path.join(
  'C:',
  'Users',
  'yy003',
  '.gemini',
  'antigravity',
  'brain',
  '23195b54-7b87-4ef2-91bd-f882f4951714',
  'scratch',
  'screenshots'
);

const VIEWPORTS = [
  { key: '1920x1080', width: 1920, height: 1080 },
  { key: '1440x900', width: 1440, height: 900 },
  { key: '1366x768', width: 1366, height: 768 },
  { key: '1024x768', width: 1024, height: 768 },
  { key: '836x476', width: 836, height: 476 },
  { key: '768x1024', width: 768, height: 1024 },
  { key: '390x844', width: 390, height: 844 },
] as const;

async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3299;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 20000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/api/health`);
}

async function startTestServer(): Promise<{ baseUrl: string; proc: ChildProcess }> {
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tsxCli = path.join(ROOT_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs');

  const proc = spawn(process.execPath, [tsxCli, 'server.ts'], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'development',
      GEMINI_API_KEY: '',
      OPENAI_API_KEY: '',
      GROQ_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await waitForHealth(baseUrl);
  return { baseUrl, proc };
}

async function stopProcess(proc: ChildProcess): Promise<void> {
  if (proc.killed || proc.exitCode !== null) return;
  proc.kill();
  await new Promise((r) => setTimeout(r, 400));
}

const NAV_READY_SELECTORS: Record<string, string> = {
  'AI Generator': '[data-testid="ai-generator-workspace"]',
  'Ladder Editor': '[data-testid="ladder-editor-workspace"]',
  Workspace: '[data-testid="workspace-shell"]',
  'Renderer Preview': '[data-testid="preview-zoom-value"]',
  Projects: '[data-testid="dashboard-stats"]',
  Manufacturers: '[data-testid="mfg-card-mitsubishi"]',
};

async function switchNavTab(page: Page, label: string): Promise<void> {
  const vw = page.viewportSize()?.width ?? 1440;
  if (vw < 900) {
    const menuBtn = page.locator('button[aria-label="Open navigation menu"]');
    await menuBtn.click();
    await page.locator('nav[aria-label="Mobile Navigation"] button', { hasText: label }).click();
  } else {
    await page.locator('nav[aria-label="Primary Navigation"] button', { hasText: label }).click();
  }
  const readySelector = NAV_READY_SELECTORS[label];
  if (readySelector) {
    await page.locator(readySelector).first().waitFor({ state: 'visible', timeout: 10000 });
  }
  await page.waitForTimeout(260);
}

async function assertCleanLayoutMetrics(page: Page, contextLabel: string): Promise<void> {
  const metrics = await page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const scrollW = document.documentElement.scrollWidth;

    const visibleToolbars = Array.from(document.querySelectorAll('header, [role="toolbar"]'));
    let overlappingControls = 0;

    for (const tb of visibleToolbars) {
      const style = window.getComputedStyle(tb);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const tbRect = tb.getBoundingClientRect();
      if (tbRect.width === 0 || tbRect.height === 0) continue;

      const btns = Array.from(tb.querySelectorAll('button, select')).filter((el) => {
        const s = window.getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      });
      const rects = btns.map((el) => el.getBoundingClientRect());
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i];
          const b = rects[j];
          const overlapX = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
          const overlapY = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
          if (overlapX > 3 && overlapY > 3) {
            overlappingControls += 1;
          }
        }
      }
    }

    return { vw, vh, scrollW, overlappingControls };
  });

  assert.ok(
    metrics.scrollW <= metrics.vw + 2,
    `[${contextLabel}] Horizontal overflow detected: scrollWidth=${metrics.scrollW} > innerWidth=${metrics.vw}`
  );
  assert.equal(
    metrics.overlappingControls,
    0,
    `[${contextLabel}] Overlapping toolbar controls detected (${metrics.overlappingControls})`
  );
}

async function verifyApiSurface(baseUrl: string): Promise<void> {
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  const health = (await healthRes.json()) as Record<string, unknown>;
  assert.equal(health.status, 'ok');
  assert.equal(health.aiConfigured, false, 'AI must report unconfigured when GEMINI_API_KEY is unset');
  assert.equal(health.dbConfigured, false);

  const favRes = await fetch(`${baseUrl}/favicon.ico`);
  assert.ok(favRes.status === 204 || favRes.status === 200, `Unexpected /favicon.ico status ${favRes.status}`);

  const projUnauth = await fetch(`${baseUrl}/api/projects`);
  assert.equal(projUnauth.status, 401, 'Unauthenticated /api/projects must return 401');

  const oversizedRes = await fetch(`${baseUrl}/api/ai/ladder`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: 'A'.repeat(2_200_000) }),
  });
  assert.equal(oversizedRes.status, 413, 'Legacy AI endpoint must reject >2 MB payloads with 413 JSON');
  const oversizedBody = (await oversizedRes.json()) as { code?: string };
  assert.equal(oversizedBody.code, 'PAYLOAD_TOO_LARGE');

  const aiRes = await fetch(`${baseUrl}/api/ai/ladder`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: 'Motor start stop control' }),
  });
  assert.equal(aiRes.status, 503, 'AI endpoint must fail closed with 503 when key unset');
  const aiBody = (await aiRes.json()) as { error?: string };
  assert.ok(aiBody.error && !aiBody.error.includes('MY_GEMINI_API_KEY'));

  const gx3Res = await fetch(`${baseUrl}/api/v1/import-export/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName: 'program.gx3', content: 'PKBINARY' }),
  });
  assert.equal(gx3Res.status, 422, '.gx3 proprietary file must be rejected with 422');

  const exeRes = await fetch(`${baseUrl}/api/v1/import-export/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName: 'malicious.exe', content: 'MZ\x90\x00' }),
  });
  assert.equal(exeRes.status, 422, '.exe file must be rejected with 422');

  const sampleProj = SIMULATION_SCENARIOS[0].buildProject();
  const convRes = await fetch(`${baseUrl}/api/v1/manufacturers/conversion/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project: sampleProj, targetManufacturer: 'siemens' }),
  });
  assert.equal(convRes.status, 200);

  // Verify FX5U preview, report, blocked .gx3, and honest GX Works3 exchange export endpoints
  const fxTarget = {
    manufacturer: 'mitsubishi',
    familyId: 'melsec-iq-f-fx5u',
    cpuModel: 'FX5U-32MR/ES',
    firmwareVersion: 'V1.280',
    engineeringSoftware: 'GX Works3',
  };
  const previewApiRes = await fetch(`${baseUrl}/api/v1/import-export/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project: sampleProj, format: 'gx3_iec61131_xml', targetSelection: fxTarget }),
  });
  assert.equal(previewApiRes.status, 200);
  const previewApiBody = (await previewApiRes.json()) as {
    summary: { plcModel: string; networkCount: number };
    compatibility: { canExport: boolean; officialSoftwareTested: boolean };
  };
  assert.equal(previewApiBody.compatibility.officialSoftwareTested, false);
  assert.ok(previewApiBody.summary.networkCount >= 1);

  const reportApiRes = await fetch(`${baseUrl}/api/v1/import-export/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project: sampleProj, format: 'gx3_iec61131_xml', targetSelection: fxTarget }),
  });
  assert.equal(reportApiRes.status, 200);
  const reportApiBody = (await reportApiRes.json()) as { textReport: string };
  assert.ok(reportApiBody.textReport.includes('Official IDE Tested : NO'));

  const blockedGx3Api = await fetch(`${baseUrl}/api/v1/import-export/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project: sampleProj, format: 'mitsubishi_gx3', targetSelection: fxTarget }),
  });
  assert.equal(blockedGx3Api.status, 422, 'Fake .gx3 export must return HTTP 422');

  const csvApiRes = await fetch(`${baseUrl}/api/v1/import-export/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project: sampleProj, format: 'gx3_label_csv', targetSelection: fxTarget }),
  });
  assert.equal(csvApiRes.status, 200);
  const csvApiBody = (await csvApiRes.json()) as {
    report: { officialSoftwareTested: boolean; artifact?: { fileName: string; binaryBase64?: string } };
  };
  assert.equal(csvApiBody.report.officialSoftwareTested, false);
  assert.ok(csvApiBody.report.artifact?.fileName.endsWith('.gx3.labels.csv'));
  assert.ok(csvApiBody.report.artifact?.binaryBase64, 'Label CSV endpoint must return binaryBase64');
  const csvDecoded = Buffer.from(csvApiBody.report.artifact!.binaryBase64!, 'base64');
  assert.equal(csvDecoded[0], 0xff);
  assert.equal(csvDecoded[1], 0xfe);
}

async function runDesktopJourneys(page: Page, baseUrl: string): Promise<void> {
  const unexpectedConsoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      if (!txt.includes('503') && !txt.includes('Service Unavailable')) {
        unexpectedConsoleErrors.push(txt);
      }
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(baseUrl, { waitUntil: 'networkidle' });

  // Journey 1: Workspace Panel Controls, Presets, Focus Mode, Resize & Persistence
  try {
    await page.locator('[data-testid="workspace-preset-select"]').waitFor({ state: 'visible', timeout: 8000 });
  } catch (waitErr) {
    console.error('CONSOLE ERRORS ON LOAD:', unexpectedConsoleErrors);
    console.error('PAGE ERRORS ON LOAD:', pageErrors);
    console.error('BODY TEXT PREVIEW:', await page.locator('body').innerText().catch(() => '(unreadable)'));
    throw waitErr;
  }
  await assertCleanLayoutMetrics(page, 'Workspace Desktop Initial');
  await expectSvgCanvasVisible(page);

  await page.getByTestId('toolbar-toggle-left').click();
  await expectHidden(page.locator('[aria-label="Project Explorer & Device Tree"], aside:has-text("Project Explorer")'));
  await page.getByTestId('toolbar-toggle-left').click();

  await page.getByTestId('toolbar-focus-mode').click();
  await expect(page.getByTestId('toolbar-focus-mode')).toContainText('Exit Focus');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('toolbar-focus-mode')).toContainText('Focus Mode');

  // Switch preset to Simulation & step FX5U SM402 scan 1 -> scan 2
  await page.getByTestId('workspace-preset-select').selectOption('simulation');
  await expect(page.getByTestId('bottom-engineering-dock')).toHaveAttribute('data-state', 'expanded');
  await page.getByTestId('workspace-preset-select').selectOption('standard');

  // Keyboard shortcuts Ctrl+Shift+E/P/B/F
  await page.keyboard.press('Control+Shift+F');
  await expect(page.getByTestId('toolbar-focus-mode')).toContainText('Exit Focus');
  await page.keyboard.press('Control+Shift+F');
  await expect(page.getByTestId('toolbar-focus-mode')).toContainText('Focus Mode');

  // Drag vertical resize handle and verify width persists across reload
  const leftHandle = page.getByTestId('resize-handle-left');
  const box = await leftHandle.boundingBox();
  if (box) {
    const startW = await page.locator('[aria-label="Project Explorer"], [data-testid="left-explorer-panel"]').first().boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 50, box.y + box.height / 2);
    await page.mouse.up();
    const afterW = await page.locator('[aria-label="Project Explorer"], [data-testid="left-explorer-panel"]').first().boundingBox();
    if (startW && afterW) {
      assert.ok(afterW.width >= startW.width + 20, `Expected panel width to increase after drag (${startW.width} -> ${afterW.width})`);
    }
  }

  // FX5U SM402 initial-scan check in Workspace simulator
  await page.locator('[data-testid="bottom-engineering-dock"] button', { hasText: /Simulation/i }).first().click();
  await page.locator('[data-testid="bottom-engineering-dock"] button', { hasText: /Reset/i }).first().click();
  await page.locator('[data-testid="bottom-engineering-dock"] button', { hasText: /Step \(\+100ms\)/i }).first().click();
  await expect(page.getByTestId('fx5u-sm-flags')).toContainText('SM402:1(Scan1)');
  await page.locator('[data-testid="bottom-engineering-dock"] button', { hasText: /Step \(\+100ms\)/i }).first().click();
  await expect(page.getByTestId('fx5u-sm-flags')).toContainText('SM402:0');

  // Canvas Fit Height / Center / Fullscreen
  await page.getByTestId('toolbar-fit-height').click();
  await page.getByTestId('toolbar-center-diagram').click();
  await page.getByTestId('toolbar-fullscreen-canvas').click();
  await page.keyboard.press('Escape');

  // Journey 2: Projects Dashboard CRUD + Rename + Delete Confirmation + Search + Reload Persistence
  await switchNavTab(page, 'Projects');
  await page.locator('#new-proj-name').fill('E2E_Conveyor_FX5U');
  await page.locator('#new-proj-mfg').selectOption('mitsubishi');
  await page.getByRole('button', { name: 'Create & Open Workspace' }).click();

  // Back in Workspace after creating project
  await expect(page.getByTestId('toolbar-save-project')).toBeVisible();
  await switchNavTab(page, 'Projects');

  const searchInput = page.locator('input[placeholder*="Search" i], input[aria-label*="Search" i]').first();
  await searchInput.fill('E2E_Conveyor_FX5U');
  await expect(page.locator('text=E2E_Conveyor_FX5U').first()).toBeVisible();

  // Duplicate and test delete confirmation dialog
  await page.locator('button[aria-label="Duplicate E2E_Conveyor_FX5U"]').first().click();
  await searchInput.fill('');
  await page.locator('button[aria-label="Delete E2E_Conveyor_FX5U_Copy"]').first().click();
  const deleteDialog = page.locator('[role="alertdialog"]');
  await expect(deleteDialog).toBeVisible();
  await deleteDialog.locator('button:has-text("Cancel")').click();
  await expect(deleteDialog).toBeHidden();

  await page.locator('button[aria-label="Delete E2E_Conveyor_FX5U_Copy"]').first().click();
  await page.getByTestId('confirm-delete-project-btn').click();

  // Inline rename verification
  await page.locator('button[aria-label="Rename E2E_Conveyor_FX5U"]').first().click();
  const renameInput = page.locator('input[aria-label="New name for E2E_Conveyor_FX5U"]');
  await renameInput.fill('E2E_Conveyor_FX5U_Renamed');
  await page.locator('button[aria-label="Save project rename"]').click();
  await expect(page.locator('text=E2E_Conveyor_FX5U_Renamed').first()).toBeVisible();

  // Reload persistence check & Open in Ladder Editor sync bridge
  await page.reload({ waitUntil: 'networkidle' });
  await switchNavTab(page, 'Projects');
  await expect(page.locator('text=E2E_Conveyor_FX5U_Renamed').first()).toBeVisible();
  await page.locator('button[aria-label="Open E2E_Conveyor_FX5U_Renamed in Ladder Editor"]').first().click();
  await expect(page.getByTestId('ladder-editor-workspace')).toBeVisible();
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('ladder-editor-workspace')).toBeVisible();

  // Workspace Export & Cross-Manufacturer Conversion Modal + Focus Trap Escape check
  await switchNavTab(page, 'Workspace');
  await page.locator('button[title="Export Ladder Diagram & PLC Code"]').click();
  const exportDialog = page.locator('[role="dialog"]');
  await expect(exportDialog).toBeVisible();
  await exportDialog.locator('[role="tab"]', { hasText: /Convert Manufacturer|Conversion/i }).click();
  await exportDialog.locator('#conv-target-mfg').selectOption('siemens');
  await expect(exportDialog).toContainText(/Mapping|COMPATIBILITY/i);
  await page.keyboard.press('Escape');
  await expect(exportDialog).toBeHidden();

  // Journey 3 & 4: Universal Ladder Editor + Focus Mode + Simulator + SM402 + Multi-Format Export/Import
  await switchNavTab(page, 'Ladder Editor');
  await expect(page.getByTestId('ladder-editor-workspace')).toBeVisible();
  await assertCleanLayoutMetrics(page, 'Ladder Editor Desktop');

  await page.getByLabel('Editor Layout Preset').selectOption('focus');
  await expect(page.getByTestId('editor-focus-mode')).toContainText('Exit Focus');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('editor-focus-mode')).toContainText('Focus');
  await page.getByLabel('Editor Layout Preset').selectOption('simulation');
  await expect(page.getByTestId('editor-live-simulation-panel')).toBeVisible();
  await page.getByRole('button', { name: 'Single Scan' }).click();
  await expect(page.getByTestId('editor-live-simulation-panel')).toContainText('SM402: 1(Scan1)');
  await page.getByRole('button', { name: 'Single Scan' }).click();
  await expect(page.getByTestId('editor-live-simulation-panel')).toContainText('SM402: 0');

  // Open FX5U Export & Conversion modal inside Editor and test honest .gx3 block
  await page.locator('[data-testid="ladder-editor-workspace"] button[title*="FX5U Export" i]').click();
  const fxModal = page.locator('[role="dialog"]');
  if (await fxModal.count()) {
    await fxModal.locator('[role="tab"]', { hasText: /Import File/i }).click();
    await fxModal.locator('input[type="text"]').first().fill('machine.gx3');
    await fxModal.locator('button:has-text("Inspect & Parse")').click();
    await expect(fxModal).toContainText(/gx3|unsupported|rejected/i);
    await fxModal.locator('button[data-testid="close-export-modal-btn"]').click();
  }

  // AI Generator fail-closed verification
  await switchNavTab(page, 'AI Generator');
  await page.getByTestId('ai-requirement-textarea').fill('Motor start stop pushbutton with overload');
  await page.getByTestId('analyze-requirement-btn').click();
  await expect(page.locator('[role="alert"]')).toBeVisible();

  // Preview & 13-Manufacturer Ecosystem Matrix tab
  await switchNavTab(page, 'Renderer Preview');
  await switchNavTab(page, 'Manufacturers');
  await expect(page.locator('[data-testid="mfg-card-mitsubishi"]')).toBeVisible();
  await expect(page.locator('[data-testid="mfg-card-omron"]')).toBeVisible();
  await expect(page.locator('[data-testid="mfg-card-schneider"]')).toBeVisible();
  await expect(page.locator('[data-testid="mfg-card-beckhoff"]')).toBeVisible();
  await expect(page.locator('[data-testid="mfg-card-keyence"]')).toBeVisible();
  const mfgCardCount = await page.locator('[data-testid^="mfg-card-"]').count();
  assert.equal(mfgCardCount, 13, `Expected all 13 manufacturers rendered, found ${mfgCardCount}`);

  assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.join(' | ')}`);
  assert.equal(
    unexpectedConsoleErrors.length,
    0,
    `Unexpected console errors: ${unexpectedConsoleErrors.join(' | ')}`
  );
}

async function runDiagramFirstGenerationJourney(
  baseUrl: string,
  browser: Browser,
  captureShots: boolean
): Promise<void> {
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });

  const mockProvider: AIProviderAdapter = {
    id: 'gemini',
    name: 'Google Gemini (Mocked E2E)',
    defaultModel: 'gemini-4-hydrogen',
    envVarName: 'GEMINI_API_KEY',
    isConfigured: () => true,
    describe: () => ({
      id: 'gemini',
      name: 'Google Gemini (Mocked E2E)',
      defaultModel: 'gemini-4-hydrogen',
      configured: true,
      envVarName: 'GEMINI_API_KEY',
      supportsStructuredJson: true,
      supportsVoiceTranscription: true,
      statusMessage: 'Ready',
    }),
    generateStructuredJson: async () => ({
      providerId: 'gemini',
      model: 'gemini-4-hydrogen',
      latencyMs: 1,
      text: JSON.stringify({
        projectName: 'Motor_Start_Stop_FX5U',
        description: 'Motor start/stop seal-in control on Mitsubishi FX5U',
        programName: 'MAIN',
        networkName: 'Motor_Control',
        manufacturer: 'mitsubishi',
        plcModel: 'FX5U-32MR/ES',
        assumptions: ['Illustrative X0/X1 inputs and Y0 motor coil'],
        safetyNotes: ['Hardwired E-Stop external to PLC'],
        unsupportedRequestedFeatures: [],
        rungs: [
          {
            rungNumber: 1,
            label: 'Motor Seal-In Latch',
            comment: 'Start X0 latches Y0; NC stop X1 opens circuit',
            inputSteps: [
              {
                kind: 'parallel',
                branches: [
                  [{ kind: 'contact', contactType: 'NO', address: 'X0', symbol: 'START_PB' }],
                  [{ kind: 'contact', contactType: 'NO', address: 'Y0', symbol: 'MOTOR_RUN' }],
                ],
              },
              { kind: 'contact', contactType: 'NC', address: 'X1', symbol: 'STOP_PB' },
            ],
            outputs: [{ kind: 'coil', coilType: 'NORMAL', targetAddress: 'Y0', symbol: 'MOTOR_RUN' }],
          },
        ],
      }),
    }),
  };

  const motorPreview = await runLadderGenerationAgent(mockProvider, {
    requirement: 'Motor start stop control with X0 start, X1 stop, and Y0 motor contactor with seal-in latch',
    manufacturer: 'mitsubishi',
    plcModel: 'FX5U-32MR/ES',
    ioTable: [
      {
        id: 'io_start',
        symbol: 'START_PB',
        description: 'Motor Start Pushbutton (NO)',
        ioType: 'INPUT',
        deviceFamily: 'INPUT',
        dataType: 'BOOL',
        suggestedAddress: 'X0',
        illustrativeOnly: true,
      },
      {
        id: 'io_stop',
        symbol: 'STOP_PB',
        description: 'Motor Stop Pushbutton (NC)',
        ioType: 'INPUT',
        deviceFamily: 'INPUT',
        dataType: 'BOOL',
        suggestedAddress: 'X1',
        illustrativeOnly: true,
      },
      {
        id: 'io_motor',
        symbol: 'MOTOR_RUN',
        description: 'Main Motor Contactor',
        ioType: 'OUTPUT',
        deviceFamily: 'OUTPUT',
        dataType: 'BOOL',
        suggestedAddress: 'Y0',
        illustrativeOnly: true,
      },
    ],
    clarifications: [
      {
        questionId: 'q_stop',
        question: 'Confirm STOP pushbutton wiring polarity',
        answer: 'Normally Closed (NC) fail-safe on X1',
        required: true,
      },
    ],
  });

  const downloadsTriggered: string[] = [];
  page.on('download', (dl) => downloadsTriggered.push(dl.suggestedFilename()));

  await page.route('**/api/v1/ai/providers', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        defaultProvider: 'gemini',
        providers: [
          {
            id: 'gemini',
            name: 'Google Gemini',
            defaultModel: 'gemini-4-hydrogen',
            configured: true,
            envVarName: 'GEMINI_API_KEY',
            supportsStructuredJson: true,
            supportsVoiceTranscription: true,
            statusMessage: 'Ready',
          },
        ],
      }),
    });
  });

  await page.route('**/api/v1/ai/analyze-requirement', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        analysis: {
          projectName: 'Motor_Start_Stop_FX5U',
          machineDescription: 'Three-wire motor starter with seal-in holding contact',
          automationObjective: 'Start Y0 on X0 pulse, seal-in around X0, stop via X1 NC',
          operatingSequence: ['Press X0 START -> Y0 energizes and latches', 'Press X1 STOP -> Y0 drops'],
          inputs: motorPreview.ioTable.filter((i) => i.ioType === 'INPUT'),
          outputs: motorPreview.ioTable.filter((i) => i.ioType === 'OUTPUT'),
          internalRelays: [],
          timers: [],
          counters: [],
          comparisons: [],
          arithmeticOperations: [],
          interlocks: ['Stop X1 NC in series'],
          operatingModes: ['Manual Start/Stop'],
          resetConditions: ['Stop X1'],
          faultConditions: ['External overload relay'],
          safetyConsiderations: ['Hardwired E-Stop mandatory'],
          missingInformation: [],
          assumptions: ['Illustrative X0/X1/Y0 mapping'],
          clarificationQuestions: [
            {
              id: 'q_stop',
              category: 'WIRING_POLARITY',
              question: 'Confirm STOP pushbutton wiring polarity',
              whyItMatters: 'Fail-safe stop semantics',
              required: true,
              suggestedOptions: ['Normally Closed (NC) on X1'],
              answer: 'Normally Closed (NC) on X1',
            },
          ],
          readyForGeneration: true,
          educationalDisclaimer: 'Educational PLC logic — review before commissioning.',
        },
      }),
    });
  });

  await page.route('**/api/v1/ai/generate-ladder', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(motorPreview),
    });
  });

  try {
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await switchNavTab(page, 'AI Generator');

    // 1-2. Enter Motor Start/Stop requirement & select Mitsubishi FX5U
    await page.locator('#ai-manufacturer').selectOption('mitsubishi');
    await page.locator('#ai-plc-model').selectOption('FX5U-32MR/ES');
    await page
      .getByTestId('ai-requirement-textarea')
      .fill('Create a motor start/stop circuit with Start X0, Stop X1, and Motor contactor Y0 seal-in.');

    // 3. Analyze & confirm I/O & generate diagram
    await page.getByTestId('analyze-requirement-btn').click();
    const confirmIoLabel = page.locator('label:has([data-testid="confirm-io-checkbox"])');
    await expect(confirmIoLabel).toBeVisible();
    await confirmIoLabel.click();
    await page.getByTestId('generate-ladder-btn').click();

    // 4. Verify diagram-first Stage 2 appears immediately with real SVG and ZERO auto-downloaded JSON
    await expect(page.getByTestId('ai-generation-preview')).toBeVisible();
    await expectSvgCanvasVisible(page);
    assert.equal(downloadsTriggered.length, 0, 'Generation must NEVER auto-download a JSON file');

    // Verify all 6 requested diagram-first actions
    await expect(page.getByTestId('ai-edit-diagram-btn')).toBeVisible();
    await expect(page.getByTestId('ai-validate-logic-btn')).toBeVisible();
    await expect(page.getByTestId('ai-run-sim-btn')).toBeVisible();
    await expect(page.getByTestId('ai-export-plc-btn')).toBeVisible();
    await expect(page.getByTestId('ai-export-docs-btn')).toBeVisible();
    await expect(page.getByTestId('ai-advanced-export-btn')).toBeVisible();

    if (captureShots) {
      fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'after_diagram_first_preview.png') });
    }

    // Validate Logic on Stage 2
    await page.getByTestId('ai-validate-logic-btn').click();
    await expect(page.getByTestId('ai-stage-notice')).toContainText(/Validation passed cleanly/i);

    // Run Inline Simulator on Stage 2 (toggle X0 -> Y0 energizes!)
    await page.getByTestId('ai-run-sim-btn').click();
    await expect(page.getByTestId('ai-sim-strip')).toBeVisible();
    await page.getByTestId('ai-sim-input-X0').click();
    await expect(page.getByTestId('ai-sim-output-Y0')).toContainText('Y0: ON');
    if (captureShots) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'after_diagram_first_sim.png') });
    }

    // 5-6. Click Edit Diagram -> Visual Ladder Editor opens with generated project
    await page.getByTestId('ai-edit-diagram-btn').click();
    await expect(page.getByTestId('ladder-editor-workspace')).toBeVisible();
    await expect(page.getByTestId('ladder-editor-workspace')).toContainText('Motor_Start_Stop_FX5U');

    // Edit contact (X0 -> X4 permissive/start) and add parallel branch (X2)
    await page.locator('[data-testid="ladder-editor-workspace"] [aria-label^="Contact "][aria-label*="X0"]').first().click();
    await page.locator('[data-testid="ladder-editor-workspace"] input[aria-label="Device Address"]').fill('X4');
    await page.locator('[data-testid="ladder-editor-workspace"] button:has-text("Apply Property Changes")').click();
    await expect(page.locator('[data-testid="ladder-editor-workspace"] [aria-label^="Contact "][aria-label*="X4"]').first()).toBeVisible();

    await page.locator('[data-testid="ladder-editor-workspace"] button[aria-label="Add Branch"]').click();
    await expect(page.getByTestId('branch-preview-bar')).toBeVisible();
    await page.locator('[data-testid="branch-preview-bar"] input[aria-label="Preview Branch Address"]').fill('X2');
    await page.locator('[data-testid="branch-preview-bar"] button:has-text("Confirm Branch")').click();

    // 7-8. Re-run Simulator inside Editor on edited diagram
    await page.getByLabel('Editor Layout Preset').selectOption('simulation');
    await page.getByRole('button', { name: 'Single Scan' }).click();
    await expect(page.getByTestId('editor-live-simulation-panel')).toBeVisible();

    // 9-12. Open Export PLC Project -> MITSUBISHI FX5U EXPORT CENTER
    await page.locator('[data-testid="ladder-editor-workspace"] button[title*="FX5U Export" i]').click();
    const modal = page.locator('[role="dialog"]');
    await expect(modal).toBeVisible();
    await expect(modal.locator('#unified-export-modal-title')).toContainText(/MITSUBISHI FX5U/i);
    assert.equal(await modal.getByTestId('export-target-manufacturer').inputValue(), 'mitsubishi');
    await expect(modal.getByTestId('native-format-mitsubishi_gx3')).toContainText(/UNSUPPORTED NATIVE BINARY/i);
    await expect(modal.getByTestId('export-preview-summary')).toBeVisible();

    // Validate & preview GX Works3 IEC 61131-10 XML inside the Export Center
    await modal.getByTestId('export-validate-btn').click();
    await expect(modal.getByTestId('export-validation-status')).toContainText(/VALIDATED/i);
    await modal.getByTestId('export-preview-selected-btn').click();
    await expect(modal).toContainText('<project xmlns="http://www.plcopen.org/xml/tc6_0201"');

    if (captureShots) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'after_diagram_first_export_modal.png') });
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'after_gx3_export_center.png') });
    }

    // Confirm safety & export IEC 61131-10 XML (.gx3.xml), UTF-16LE Global Label CSV, and FX5U IL
    await modal.locator('label:has([data-testid="export-safety-confirm-switch"])').click();

    const dlXmlPromise = page.waitForEvent('download');
    await modal.getByTestId('export-execute-btn').click();
    const dlXml = await dlXmlPromise;
    assert.ok(dlXml.suggestedFilename().endsWith('.gx3.xml'), `Expected .gx3.xml, got ${dlXml.suggestedFilename()}`);

    const dlCsvPromise = page.waitForEvent('download');
    await modal.getByTestId('download-gx3_label_csv-btn').click();
    const dlCsv = await dlCsvPromise;
    assert.ok(dlCsv.suggestedFilename().endsWith('.gx3.labels.csv'), `Expected .gx3.labels.csv, got ${dlCsv.suggestedFilename()}`);
    const csvStream = await dlCsv.createReadStream();
    if (csvStream) {
      const chunks: Buffer[] = [];
      for await (const chunk of csvStream) {
        chunks.push(Buffer.from(chunk));
      }
      const csvBuf = Buffer.concat(chunks);
      assert.equal(csvBuf[0], 0xff, 'Global Label CSV must start with UTF-16LE BOM 0xFF');
      assert.equal(csvBuf[1], 0xfe, 'Global Label CSV must start with UTF-16LE BOM 0xFE');
    }

    const downloadPromise = page.waitForEvent('download');
    await modal.getByTestId('download-mitsubishi_il-btn').click();
    const dl = await downloadPromise;
    assert.ok(dl.suggestedFilename().endsWith('.fx5u.il.txt'), `Expected .fx5u.il.txt, got ${dl.suggestedFilename()}`);

    // View Export Report tab explicitly
    await modal.getByTestId('export-view-report-btn').click();
    await expect(modal.getByTestId('export-compatibility-report')).toBeVisible();
    await expect(modal.getByTestId('export-compatibility-report')).toContainText(/OFFICIAL IDE TESTED/i);

    // Verify Advanced / Internal Backup JSON still round-trips via Open & Import modal
    await modal.locator('[role="tab"]', { hasText: /Advanced \/ Internal Backup/i }).click();
    const dlBackupPromise = page.waitForEvent('download');
    await modal.getByTestId('advanced-download-plcgenius_json').click();
    const dlBackup = await dlBackupPromise;
    assert.ok(dlBackup.suggestedFilename().endsWith('.plc.json'));
    const backupStream = await dlBackup.createReadStream();
    let backupText = '';
    if (backupStream) {
      for await (const chunk of backupStream) {
        backupText += Buffer.from(chunk).toString('utf8');
      }
    }
    assert.ok(backupText.includes('Motor_Start_Stop_FX5U'));
    await modal.getByTestId('close-export-modal-btn').click();

    // Re-open internal backup through Open & Import Project modal to verify persistence round-trip
    await page.locator('[data-testid="ladder-editor-workspace"] button[title*="Open Saved Project" i]').click();
    const openModal = page.locator('[role="dialog"]');
    await expect(openModal).toBeVisible();
    await openModal.locator('textarea[aria-label="Paste serialized PLC project JSON"]').fill(backupText);
    await openModal.locator('button:has-text("Validate & Import Package")').click();
    await expect(openModal).toBeHidden();
  } finally {
    await ctx.close();
  }
}

async function runResponsiveSweep(page: Page, baseUrl: string, captureShots: boolean): Promise<void> {
  if (captureShots) {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  }

  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto(baseUrl, { waitUntil: 'networkidle' });

    // Workspace check
    await assertCleanLayoutMetrics(page, `Workspace@${vp.key}`);
    if (vp.width < 960) {
      // Narrow screens must cold-start with left and right overlays closed
      const leftVisible = await page.locator('[data-testid="left-explorer-panel"]').isVisible().catch(() => false);
      const rightVisible = await page.locator('[data-testid="right-inspector-panel"]').isVisible().catch(() => false);
      assert.equal(leftVisible, false, `[Workspace@${vp.key}] Left panel should start collapsed on <960px`);
      assert.equal(rightVisible, false, `[Workspace@${vp.key}] Right panel should start collapsed on <960px`);

      // Opening left then right must enforce mutual exclusivity
      await page.getByTestId('toolbar-toggle-left').click();
      await page.getByTestId('toolbar-toggle-right').click();
      const leftStillOpen = await page.locator('[data-testid="left-explorer-panel"]').isVisible().catch(() => false);
      assert.equal(leftStillOpen, false, `[Workspace@${vp.key}] Left overlay should close when Right opens`);
      await page.getByTestId('toolbar-toggle-right').click();
    }
    if (captureShots) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `after_workspace_${vp.key}.png`) });
    }

    // Ladder Editor check
    await switchNavTab(page, 'Ladder Editor');
    await assertCleanLayoutMetrics(page, `Editor@${vp.key}`);
    if (captureShots) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `after_editor_${vp.key}.png`) });
    }

    // Projects, AI Generator, Preview checks on key responsive breakpoints
    if (vp.key === '1440x900' || vp.key === '836x476' || vp.key === '390x844') {
      await switchNavTab(page, 'Projects');
      await assertCleanLayoutMetrics(page, `Projects@${vp.key}`);
      if (captureShots) {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `after_projects_${vp.key}.png`) });
      }

      await switchNavTab(page, 'AI Generator');
      await assertCleanLayoutMetrics(page, `AI@${vp.key}`);
      if (captureShots) {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `after_ai_${vp.key}.png`) });
      }

      await switchNavTab(page, 'Renderer Preview');
      await assertCleanLayoutMetrics(page, `Preview@${vp.key}`);
      if (captureShots) {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `after_preview_${vp.key}.png`) });
      }
    }
  }
}

function expect(locator: ReturnType<Page['locator']>) {
  return {
    async toBeVisible() {
      await locator.first().waitFor({ state: 'visible', timeout: 8000 });
    },
    async toBeHidden() {
      await locator.first().waitFor({ state: 'hidden', timeout: 8000 });
    },
    async toContainText(expected: string | RegExp) {
      await locator.first().waitFor({ state: 'visible', timeout: 8000 });
      const txt = (await locator.first().innerText()).trim();
      if (typeof expected === 'string') {
        assert.ok(txt.includes(expected), `Expected "${txt}" to include "${expected}"`);
      } else {
        assert.match(txt, expected);
      }
    },
    async toHaveAttribute(name: string, val: string) {
      await locator.first().waitFor({ state: 'attached', timeout: 8000 });
      const actual = await locator.first().getAttribute(name);
      assert.equal(actual, val);
    },
  };
}

async function expectHidden(locator: ReturnType<Page['locator']>) {
  const vis = await locator.first().isVisible().catch(() => false);
  assert.equal(vis, false, 'Expected panel to be hidden');
}

async function expectSvgCanvasVisible(page: Page) {
  const boxes = await page.evaluate(() =>
    Array.from(document.querySelectorAll('svg')).map((el) => {
      const r = el.getBoundingClientRect();
      return { width: r.width, height: r.height };
    })
  );
  const largeSvg = boxes.find((b) => b.width >= 200 && b.height >= 120);
  assert.ok(
    largeSvg,
    `Expected visible ladder SVG (>=200x120), got SVGs: ${JSON.stringify(boxes.slice(0, 10))}`
  );
}

async function main(): Promise<void> {
  const captureShots = process.env.CAPTURE_AFTER_SCREENSHOTS !== '0';
  const { baseUrl, proc } = await startTestServer();
  let browser: Browser | null = null;
  let edgeTested = false;

  try {
    await verifyApiSurface(baseUrl);
    try {
      browser = await chromium.launch({
        ...(process.env.CI ? {} : { channel: 'chrome' }),
        headless: true,
      });
    } catch {
      browser = await chromium.launch({ headless: true });
    }
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    await runDesktopJourneys(page, baseUrl);
    await runResponsiveSweep(page, baseUrl, captureShots);
    await ctx.close();
    await runDiagramFirstGenerationJourney(baseUrl, browser, captureShots);

    // Secondary Microsoft Edge compatibility smoke verification when Edge channel is present
    try {
      const edgeBrowser = await chromium.launch({ channel: 'msedge', headless: true });
      const edgePage = await edgeBrowser.newPage({ viewport: { width: 1366, height: 768 } });
      await edgePage.goto(baseUrl, { waitUntil: 'networkidle' });
      await expectSvgCanvasVisible(edgePage);
      await assertCleanLayoutMetrics(edgePage, 'Edge@1366x768');
      await edgeBrowser.close();
      edgeTested = true;
    } catch (edgeErr) {
      console.log(`Edge optional smoke skipped/unavailable: ${(edgeErr as Error).message}`);
    }

    // Run rate-limiter exhaustion test AFTER browser journeys so shared 127.0.0.1 quota never poisons earlier UI checks
    let hitRateLimit = false;
    let retryAfterHeader = '';
    for (let i = 0; i < 35; i++) {
      const res = await fetch(`${baseUrl}/api/ai/ladder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: `Rate limit probe ${i}` }),
      });
      if (res.status === 429) {
        hitRateLimit = true;
        retryAfterHeader = res.headers.get('retry-after') ?? '';
        const rateBody = (await res.json()) as { code?: string };
        assert.equal(rateBody.code, 'RATE_LIMIT_EXCEEDED');
        break;
      }
    }
    assert.ok(hitRateLimit, 'Expected legacy /api/ai/ladder rate limiter to return HTTP 429 after 30 requests');
    assert.ok(Number(retryAfterHeader) >= 1, `Expected valid Retry-After header, got "${retryAfterHeader}"`);

    console.log(
      `PLC GENIUS E2E + 7-Viewport Audit PASSED (Chrome: true, Edge: ${edgeTested}, Screenshots: ${captureShots})`
    );
  } finally {
    if (browser) await browser.close();
    await stopProcess(proc);
  }
}

main().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
