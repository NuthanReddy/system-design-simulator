import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const base = process.env.SITE_URL ?? 'http://127.0.0.1:4173/system-design-simulator/';
const out = process.env.SMOKE_OUT ?? resolve(tmpdir(), 'system-design-chaos-smoke');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({
  viewport: { width: 1700, height: 1100 },
  reducedMotion: 'reduce',
});
const report = { base, errors: [], failedAssets: [], checks: {} };
page.on('pageerror', (error) => report.errors.push(error.message));
page.on('response', (response) => {
  if (response.url().startsWith(base) && response.status() >= 400)
    report.failedAssets.push(response.url());
});
const lab = () => page.getByRole('region', { name: 'Chaos workbench', exact: true });
const start = () =>
  lab().getByRole('button', { name: 'Reset and run experiment', exact: true });
const complete = () =>
  lab()
    .getByRole('heading', { name: 'Experiment: complete', exact: true })
    .waitFor({ timeout: 35000 });
try {
  await page.goto(`${base}?example=chaos-resilience`);
  await page.locator('[data-hit="node"][data-kind="db"]').waitFor();
  await page.getByRole('button', { name: 'Hide components', exact: true }).click();
  await page.getByRole('button', { name: 'Chaos workbench', exact: true }).click();
  await start().click();
  await complete();
  report.checks.before = await lab().locator('tbody').innerText();
  assert.match(report.checks.before, /fault[\s\S]*fail/);
  assert.match(report.checks.before, /recovery[\s\S]*pass/);
  assert.ok((await lab().locator('.chaos-table-wrap').boundingBox()).height > 100);
  await lab().locator('.chaos-table').scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(out, 'chaos-failed-before.png') });
  await lab()
    .getByRole('button', { name: 'Add a spare instance to API', exact: true })
    .click();
  await start().click();
  await complete();
  report.checks.after = await lab().locator('tbody').innerText();
  assert.doesNotMatch(report.checks.after, /fail/);
  assert.match(report.checks.after, /fault[\s\S]*pass/);
  assert.match(
    await lab().innerText(),
    /Same workload\/fault seeds and experiment settings/,
  );
  await lab().locator('.chaos-table').scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(out, 'chaos-spare-after.png') });
  // A plain session reload must not be masked by URL-share decoding.
  await page.goto(base);
  await page.reload();
  await page.getByRole('button', { name: 'Chaos workbench', exact: true }).click();
  assert.equal(new URL(page.url()).hash, '');
  assert.equal(
    await lab()
      .getByRole('spinbutton', { name: 'Fault-selection seed', exact: true })
      .inputValue(),
    '11',
  );
  assert.equal(
    await lab()
      .getByRole('heading', { name: /Experiment:/ })
      .count(),
    0,
  );
  report.checks.localSessionWithoutHash = true;
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByRole('button', { name: 'Copy link', exact: true }).first().click();
  const share = await page.locator('input[readonly]').first().inputValue();
  await page.goto(share);
  await page.reload();
  await page.getByRole('button', { name: 'Chaos workbench', exact: true }).click();
  assert.equal(
    await lab()
      .getByRole('spinbutton', { name: 'Fault-selection seed', exact: true })
      .inputValue(),
    '11',
  );
  assert.equal(
    await lab()
      .getByRole('heading', { name: /Experiment:/ })
      .count(),
    0,
  );
  report.checks.savedWithoutAutoStart = true;
  await start().click();
  await lab()
    .getByRole('heading', { name: 'Experiment: fault', exact: true })
    .waitFor({ timeout: 15000 });
  await lab().getByRole('button', { name: 'Stop and restore', exact: true }).click();
  await lab()
    .getByRole('heading', { name: 'Experiment: aborted', exact: true })
    .waitFor();
  report.checks.abort = await lab().locator('.chaos-timeline').innerText();
  assert.match(report.checks.abort, /Experiment-owned faults restored/);
  await lab()
    .getByRole('combobox', { name: 'Experiment preset', exact: true })
    .selectOption('zone-outage');
  await lab().getByRole('spinbutton', { name: 'Target zone', exact: true }).fill('1');
  await start().click();
  await complete();
  report.checks.zone = await lab().locator('tbody').innerText();
  assert.match(report.checks.zone, /fault[\s\S]*fail/);
  assert.match(report.checks.zone, /recovery[\s\S]*pass/);
  await lab()
    .getByRole('combobox', { name: 'Experiment preset', exact: true })
    .selectOption('region-outage');
  await start().click();
  await lab().getByRole('alert').filter({ hasText: 'blast-radius bound' }).waitFor();
  report.checks.boundRejected = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await lab()
    .getByRole('heading', { name: 'Chaos workbench', exact: true })
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(out, 'chaos-mobile.png') });
  assert.ok((await lab().boundingBox()).width <= 390);
  const launcher = await page
    .getByRole('button', { name: 'Chaos workbench', exact: true })
    .boundingBox();
  assert.ok(launcher.x >= 0 && launcher.x + launcher.width <= 390);
  report.checks.mobilePanelFits = true;
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failedAssets, []);
  console.log(JSON.stringify(report, null, 2));
} finally {
  writeFileSync(
    resolve(out, 'chaos-smoke-results.json'),
    JSON.stringify(report, null, 2),
  );
  await browser.close();
}
