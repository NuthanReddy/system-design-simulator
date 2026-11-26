import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { serveGame } from './browser-server.js';
import { problems, problemById } from '../content/problems/index.js';
import { personalProblem, variantId } from '../ui/shell/native-designs.js';

test('canonical observability clarification contract remains raw reference metadata, not a scored minimum', () => {
  const p = problemById.get('observability-platform'), original = JSON.stringify(p);
  assert.deepEqual(p.requirements.mix, { telemetry: 0.8, report: 0.12, read: 0.08 });
  assert.ok(p.clarify.some(c => c.a === 'Fifteen days at full detail. Older data is summarised elsewhere.'));
  assert.ok(p.clarify.some(c => c.a === 'Limit new series per team so one mistake cannot hurt everyone.'));
  assert.equal(p.editorial.designs[0].graph.nodes.find(n => n.type === 'timeseries-db').knobs.retentionDays, 15);
  assert.equal(Object.hasOwn(p.requirements, 'retentionDays'), false);
  const copy = personalProblem(p);
  copy.requirements.retentionDays = 30;
  assert.deepEqual(copy.clarify, p.clarify);
  assert.equal(JSON.stringify(p), original);
  for (const problem of problems) assert.deepEqual(personalProblem(problem).clarify, problem.clarify);
  assert.deepEqual(problemById.get('tenant-metrics').requirements.mix, { telemetry: 0.9, report: 0.05, read: 0.05 });
  assert.equal(problemById.get('tenant-metrics').requirements.retentionDays, 14);
});

test('canonical case clarifications are keyboard accessible and stay separate from personal goals in the real browser', async () => {
  const site = await serveGame(process.env.NATIVE_CLARIFICATIONS_URL);
  const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
  const observed = { base: site.base, compiled: !!process.env.NATIVE_CLARIFICATIONS_URL, errors: [], passed: false };
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    page.on('pageerror', e => observed.errors.push(e.message));
    await page.addInitScript(() => {
      if (localStorage.getItem('native-clarification-fixture-installed')) return;
      localStorage.setItem('hotpath.v1.settings', JSON.stringify({ soundMuted: true, reducedMotion: 'reduce' }));
      localStorage.setItem('hotpath.v1.progress', JSON.stringify({ 'observability-platform': { attempts: 0 }, 'tenant-metrics': { attempts: 2, stars: 1 } }));
      localStorage.setItem('hotpath.v1.gates', JSON.stringify({ 'tenant-metrics': { checkpoint: true } }));
      localStorage.setItem('native-clarification-fixture-installed', '1');
    });
    const p = problemById.get('observability-platform');
    await page.goto(site.base + '#/designs?case=observability-platform&variant=' + variantId(p.editorial.designs[0]));
    await page.getByRole('button', { name: 'I acknowledge the spoiler — inspect solution', exact: true }).waitFor();
    const canonicalBefore = await page.evaluate(() => Object.fromEntries(['hotpath.v1.progress', 'hotpath.v1.gates'].map(k => [k, localStorage.getItem(k)])));
    assert.equal(await page.locator('.native-case-clarifications').count(), 0, 'clarifications are exposed only after the explicit spoiler acknowledgement');
    await page.getByRole('button', { name: 'I acknowledge the spoiler — inspect solution', exact: true }).click();
    const disclosure = page.locator('.native-case-clarifications');
    await disclosure.locator('summary').focus(); await disclosure.locator('summary').press('Enter');
    assert.equal(await disclosure.getAttribute('open'), '');
    const text = await disclosure.innerText();
    assert.match(text, /Fifteen days at full detail\. Older data is summarised elsewhere\./);
    assert.match(text, /Limit new series per team so one mistake cannot hurt everyone\./);
    assert.match(text, /not measured run proof/);
    assert.match(text, /not automatically synchronised/);
    assert.match(text, /Canonical scored retention minimum: not specified/);
    assert.match(text, /Canonical raw graph retention: tsdb \(timeseries-db\) = 15 days/);
    assert.match(text, /Unsupported native retention option/);
    const mix = await page.locator('.native-requirements .pl-mix').innerText();
    assert.match(mix, /80%/); assert.match(mix, /12%/); assert.match(mix, /8%/);
    assert.equal(await page.locator('.native-requirements .pl-req-row').filter({ hasText: 'Data retention' }).count(), 0);
    observed.canonical = { caseId: p.id, mix, clarificationText: text, rawGraphRetentionDays: 15, scoredMinimumSpecified: false };
    await page.getByRole('button', { name: 'Create editable personal copy', exact: true }).click();
    await page.waitForFunction(() => window.__game?.getState().mode === 'personal' && window.__game.getState().nodes.length > 0);
    async function graphRetention() {
      await page.getByRole('button', { name: 'Show/export current editable graph', exact: true }).click();
      const graph = JSON.parse(await page.locator('.native-graph-export pre.native-json').last().textContent());
      return graph.nodes.find(n => n.type === 'timeseries-db').knobs.retentionDays ?? null;
    }
    observed.graphRetentionDays = await graphRetention();
    assert.equal(observed.graphRetentionDays, null, 'unsupported raw 15-day enum is not falsely presented as a loaded runtime setting');
    await page.getByText('Edit full native case context (requirements, operation mix/goals, traffic, events)', { exact: true }).click();
    const input = page.getByRole('textbox', { name: 'Personal native requirements traffic and events JSON', exact: true });
    const context = JSON.parse(await input.inputValue());
    assert.equal(Object.hasOwn(context.requirements, 'retentionDays'), false);
    context.requirements.retentionDays = 30;
    await input.fill(JSON.stringify(context));
    await page.getByRole('button', { name: 'Apply personal brief / budget / case context', exact: true }).click();
    await page.waitForFunction(() => window.__game?.getState().mode === 'personal' && window.__game.getState().phase === 'build');
    await page.locator('.native-case-clarifications > summary').focus();
    await page.locator('.native-case-clarifications > summary').press('Enter');
    const referenceAfter = await page.locator('.native-case-clarifications').innerText();
    assert.equal(referenceAfter, text, 'custom goals do not rewrite the canonical reference disclosure');
    assert.match(await page.locator('.native-editor .pl-req').innerText(), /30 days/);
    assert.equal(await graphRetention(), null);
    observed.personal = { authoredScoredMinimum: 30, unchangedCanonicalRawGraphRetention: 15, runtimeExplicitRetention: null, unchangedReference: referenceAfter };
    const liveCanonical = await page.evaluate(async () => {
      const data = await fetch('content/data/p/observability-platform.json').then(r => r.json());
      return { mix: data.requirements.mix, hasScoredRetentionMinimum: Object.hasOwn(data.requirements, 'retentionDays'),
        rawGraphRetentionDays: data.editorial.designs[0].graph.nodes.find(n => n.type === 'timeseries-db').knobs.retentionDays, clarify: data.clarify };
    });
    assert.equal(liveCanonical.hasScoredRetentionMinimum, false);
    assert.equal(liveCanonical.rawGraphRetentionDays, 15);
    assert.deepEqual(liveCanonical.mix, p.requirements.mix);
    assert.deepEqual(liveCanonical.clarify, p.clarify);
    observed.liveCanonical = liveCanonical;
    const tenant = problemById.get('tenant-metrics');
    await page.goto(site.base + '#/designs?case=tenant-metrics&variant=' + variantId(tenant.editorial.designs[0]));
    await page.getByRole('button', { name: 'I acknowledge the spoiler — inspect solution', exact: true }).click();
    await page.locator('.native-case-clarifications > summary').focus();
    await page.locator('.native-case-clarifications > summary').press('Enter');
    const tenantText = await page.locator('.native-case-clarifications').innerText();
    assert.match(tenantText, /Canonical scored retention minimum: 14 days/);
    observed.distinctTenantCase = { caseId: tenant.id, mix: tenant.requirements.mix, scoredMinimumDays: 14, reference: tenantText };
    const canonicalAfter = await page.evaluate(keys => Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)])), Object.keys(canonicalBefore));
    assert.deepEqual(canonicalAfter, canonicalBefore, 'existing canonical Practice records and gates stay byte-for-byte unchanged');
    assert.deepEqual(observed.errors, []);
    observed.assets = await page.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name).filter(url => /\.js(?:$|\?)/.test(url)));
    observed.officialRecordsUnchanged = true;
    observed.passed = true;
  } finally {
    await browser.close(); await site.close();
    if (process.env.NATIVE_CLARIFICATIONS_OUT) {
      const out = resolve(process.env.NATIVE_CLARIFICATIONS_OUT);
      mkdirSync(out, { recursive: true });
      writeFileSync(resolve(out, 'functional.json'), JSON.stringify(observed, null, 2));
    }
  }
});
