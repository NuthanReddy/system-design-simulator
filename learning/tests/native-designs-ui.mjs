import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { serveGame } from './browser-server.js';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { problemById } from '../content/problems/index.js';

test('acknowledged architecture, compact scenario goals, strict drafts and stale native results remain personal', async () => {
  const site = await serveGame();
  const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const fixture = structuredClone(problemById.get('url-shortener'));
    fixture.editorial.designs[0].expect.passed = false;
    await page.route('**/content/data/p/url-shortener.json', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(fixture) }));
    await page.goto(site.base + '#/designs?case=url-shortener&variant=cached-redirects-at-the-edge');
    assert.equal(await page.locator('.native-reference').count(), 0);
    await page.getByRole('button', { name: 'I acknowledge the spoiler — inspect solution' }).click();
    await page.locator('.native-reference svg').first().waitFor();
    assert.match(await page.locator('.native-reference').innerText(), /reference expect is nonpassing/);
    assert.ok(await page.locator('.native-reference .pl-table caption').count());
    await page.getByRole('button', { name: 'Create editable personal copy' }).click();
    await page.waitForFunction(() => window.__game?.getState().mode === 'personal');
    await page.getByText('Edit full native case context (requirements, operation mix/goals, traffic, events)', { exact: true }).click();
    const context = page.getByRole('textbox', { name: 'Personal native requirements traffic and events JSON' });
    const draft = JSON.parse(await context.inputValue());
    draft.requirements.untouchedMetadata = { retain: true }; draft.authoredMetadata = 'personal only';
    await context.fill(JSON.stringify(draft));
    await page.getByRole('spinbutton', { name: 'Personal peak requests per second', exact: true }).fill('123');
    await page.getByRole('spinbutton', { name: 'Personal read share', exact: true }).fill('0.000001');
    await page.getByRole('spinbutton', { name: 'Personal read p99 target (ms)', exact: true }).fill('11');
    await page.getByRole('spinbutton', { name: 'Personal read queued-work deadline (s)', exact: true }).fill('17');
    await page.getByRole('button', { name: 'Apply personal brief / budget / case context' }).click();
    await page.waitForFunction(() => window.__game?.getState().phase === 'build');
    const store = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('system-design-lab.native-personal.v1')).copies)[0]);
    const applied = (await store()).problem;
    assert.equal(applied.requirements.peakRps, 123);
    assert.equal(applied.requirements.latencyP99Ms.read, 11);
    assert.equal(applied.requirements.queueDeadlineSec.read, 17);
    assert.ok(applied.requirements.mix.read > 0 && applied.requirements.mix.read < 0.001);
    assert.deepEqual(applied.requirements.untouchedMetadata, { retain: true });
    assert.equal(applied.authoredMetadata, 'personal only');
    await page.getByRole('button', { name: 'Show/export current editable graph' }).click();
    await page.evaluate(() => { __game.startTraffic(); __game.step(86400000); });
    await page.getByRole('heading', { name: 'Your native personal trial' }).waitFor();
    assert.match(await page.locator('.native-result').innerText(), /weighted mean of lane interval p99s/);
    assert.ok(await page.locator('.native-graph-export pre').count(), 'run results do not erase graph exports');
    await page.getByRole('button', { name: 'Back to drawing', exact: true }).click();
    assert.equal(await page.getByRole('heading', { name: 'Your native personal trial' }).count(), 0);
    assert.match(await page.locator('.native-result').innerText(), /earlier results are stale/);
    await page.evaluate(() => { const vm = __game.getState().nodes.find(n => n.type === 'vm-fleet'); __game.setKnob(vm.id, 'units', 3); });
    assert.match(await page.locator('.native-result').innerText(), /graph edited/);
    assert.ok(await page.locator('.native-graph-export pre').count());
    await page.getByText('Edit full native case context (requirements, operation mix/goals, traffic, events)', { exact: true }).click();
    const valid = JSON.parse(await context.inputValue());
    assert.equal(valid.authoredMetadata, 'personal only');
    for (const bad of [{ ...valid, events: [null] }, { ...valid, requirements: [] },
      { ...valid, requirements: { ...valid.requirements, mix: { read: 1, attack: 1 } } }]) {
      await context.fill(JSON.stringify(bad));
      await page.getByRole('button', { name: 'Apply personal brief / budget / case context' }).click();
      await page.getByRole('alert').filter({ hasText: 'Personal case context not applied' }).waitFor();
      assert.deepEqual((await store()).problem, applied);
    }
    await context.fill(JSON.stringify(valid));
    await page.getByRole('spinbutton', { name: 'Personal peak requests per second', exact: true }).fill('0');
    await page.getByRole('button', { name: 'Apply personal brief / budget / case context' }).click();
    await page.waitForFunction(() => window.__game?.getState().phase === 'build');
    await page.evaluate(() => { __game.startTraffic(); __game.step(86400000); });
    await page.getByRole('heading', { name: 'Your native personal trial' }).waitFor();
    assert.match(await page.locator('.native-result').innerText(), /Inconclusive: no served interactive latency samples/);
    assert.deepEqual(errors, []);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
  } finally { await browser.close(); await site.close(); }
});

test('gallery acknowledgement, real personal run and quota refusal leave official Practice and native drafts untouched', async () => {
  const site = await serveGame();
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true, args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      localStorage.setItem('hotpath.v1.seenIntro', 'true');
      localStorage.setItem('hotpath.v1.settings', JSON.stringify({ soundMuted: true, reducedMotion: 'reduce' }));
      localStorage.setItem('hotpath.v1.progress', JSON.stringify({ 'login-sso': { attempts: 2 } }));
      localStorage.setItem('hotpath.v1.draft.sandbox.sandbox', JSON.stringify({ graph: { nodes: [{ id: 'my-unsaved-native-design' }], edges: [] } }));
      localStorage.setItem('hotpath.v1.draft.practice.url-shortener', JSON.stringify({ graph: { nodes: [{ id: 'my-unsaved-practice-design' }], edges: [] } }));
    });

    await page.goto(site.base + '#/designs');
    await page.waitForSelector('.native-design-card');
    assert.equal(await page.locator('.native-design-card').count(), 93);
    const canonical = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => k.startsWith('hotpath.v1.')).map(k => [k, localStorage.getItem(k)])));
    await page.locator('a[href="#/designs?case=url-shortener&variant=cached-redirects-at-the-edge"]').click();
    assert.equal(await page.locator('.native-requirements').count(), 0, 'no solution details before acknowledgement');
    await page.getByRole('button', { name: 'I acknowledge the spoiler — inspect solution' }).click();
    await page.getByText('Canonical editorial expect — reference metadata, NOT user-run evidence', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Create editable personal copy' }).click();
    await page.waitForFunction(() => window.__game?.getState().mode === 'personal' && window.__game.getState().nodes.length > 0);
    const copyRoute = await page.evaluate(() => location.hash);
    assert.match(copyRoute, /^#\/designs\?copy=/);
    const state = await page.evaluate(() => {
      const before = __game.getState();
      __game.placeComponent('cache', 720, 440);
      __game.startTraffic();
      return { before, after: __game.step(86400000) };
    });
    assert.equal(state.after.phase, 'done');
    assert.equal(state.after.mode, 'personal');
    await page.getByRole('heading', { name: 'Your native personal trial' }).waitFor();
    const unchanged = await page.evaluate(keys => Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)])), Object.keys(canonical));
    assert.deepEqual(unchanged, canonical, 'all original official records and unsaved native work are untouched');
    assert.equal(await page.evaluate(() => Object.keys(localStorage).some(k => /bests|warmups|gates/.test(k) && k.startsWith('hotpath.v1.'))), false);
    await page.getByRole('textbox', { name: 'Personal case brief', exact: true }).fill('My edited native brief');
    await page.getByRole('spinbutton', { name: 'Personal illustrative monthly budget' }).fill('1234');
    await page.getByText('Edit full native case context (requirements, operation mix/goals, traffic, events)', { exact: true }).click();
    const editedContext = JSON.parse(await page.getByRole('textbox', { name: 'Personal native requirements traffic and events JSON' }).inputValue());
    Object.assign(editedContext.requirements, { peakRps: 123, mix: { read: 0.999999, write: 0.000001 },
      latencyP99Ms: { read: 11, write: 900 }, queueDeadlineSec: { read: 17, write: 42 },
      privateReads: 0.6, readYourWrites: true, retentionDays: 14, compliance: ['encryption'] });
    await page.getByRole('textbox', { name: 'Personal native requirements traffic and events JSON' }).fill(JSON.stringify(editedContext));
    await page.getByRole('button', { name: 'Apply personal brief / budget / case context' }).click();
    await page.waitForFunction(() => window.__game?.getState().mode === 'personal' && window.__game.getState().phase === 'build');
    assert.equal(await page.getByRole('textbox', { name: 'Personal case brief', exact: true }).inputValue(), 'My edited native brief');
    assert.match(await page.locator('.pl-req').innerText(), /0\.0001%/);
    assert.match(await page.locator('.pl-req').innerText(), /17 seconds; .*42 seconds/);
    assert.match(await page.locator('.pl-req').innerText(), /14 days/);
    const sized = await page.evaluate(() => {
      __game.placeComponent('vm-fleet', 1100, 600);
      const node = __game.getState().nodes.filter(n => n.type === 'vm-fleet').at(-1);
      __game.setKnob(node.id, 'units', 3);
      return __game.getState().nodes.find(n => n.id === node.id).units;
    });
    assert.equal(sized, 3, 'personal sizing changes actual native units');
    const customDay = await page.evaluate(() => { __game.startTraffic(); return __game.step(86400000); });
    assert.equal(customDay.mode, 'personal');
    assert.equal(customDay.phase, 'done', 'edited workloads run as personal trials, not official attempts');
    await page.getByRole('textbox', { name: 'Personal case brief', exact: true }).fill('Unapplied brief survives navigation');
    await page.getByRole('link', { name: 'All native designs / backups' }).click();
    await page.waitForSelector('.native-design-card');
    await page.locator(`a[href="${copyRoute}"]`).click();
    await page.waitForFunction(() => window.__game?.getState().mode === 'personal');
    assert.equal(await page.getByRole('textbox', { name: 'Personal case brief', exact: true }).inputValue(), 'Unapplied brief survives navigation');
    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'system-design-lab.native-personal.v1') throw new DOMException('full', 'QuotaExceededError');
        return original.call(this, key, value);
      };
      __game.placeComponent('cache', 900, 500);
      location.hash = '#/designs';
    });
    await page.getByRole('alert').filter({ hasText: 'Personal workspace not replaced' }).waitFor();
    assert.equal(await page.evaluate(() => location.hash), copyRoute, 'failed save refuses replacement');
    assert.equal(await page.evaluate(() => __game.getState().mode), 'personal');
    assert.deepEqual(await page.evaluate(keys => Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)])), Object.keys(canonical)), canonical,
      'custom workload/goals/sizing never changes official Practice context or records');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await site.close(); }
});

test('compiled optional quote has no native defaults and requires explicit physical host authorship', async () => {
  const site = await serveGame();
  const compiled = await build({ entryPoints: [fileURLToPath(new URL('../ui/shell/native-cloud-costs.js', import.meta.url))],
    bundle: true, format: 'esm', write: false, logLevel: 'warning' });
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true, args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.route('**/ui/shell/native-cloud-costs.js', route => route.fulfill({ contentType: 'text/javascript', body: compiled.outputFiles[0].text }));
    await page.goto(site.base + '#/designs?case=url-shortener&variant=cached-redirects-at-the-edge');
    await page.getByRole('button', { name: 'I acknowledge the spoiler — inspect solution' }).click();
    await page.getByRole('button', { name: 'Create editable personal copy' }).click();
    await page.waitForFunction(() => window.__game?.getState().mode === 'personal');
    await page.getByText('Optional authored physical hosts · partial retail estimates', { exact: true }).click();
    const button = page.getByRole('button', { name: 'Estimate authored hosts — partial three-cloud quote' });
    assert.equal(await button.isDisabled(), true);
    await page.getByText('Advanced provider usage and billing JSON', { exact: true }).click();
    const input = page.getByRole('textbox', { name: 'Authored physical host and monthly usage JSON' });
    assert.equal(await input.inputValue(), '');
    await input.fill(JSON.stringify({ instances: 3, instanceHoursPerMonth: 120, diskGiBPerInstance: 0, budgetUsd: 1000 }));
    await page.getByRole('textbox', { name: 'Authored billable VM host scope' }).fill('Three physical app VM hosts only');
    assert.equal(await button.isDisabled(), true);
    assert.equal(await page.locator('.native-cloud-provider').count(), 0);
    await page.getByRole('checkbox', { name: 'I explicitly authored these physical billing assumptions' }).check();
    await button.click();
    await page.waitForSelector('.native-cloud-provider');
    assert.equal(await page.locator('.native-cloud-provider').count(), 3);
    assert.match(await page.locator('.native-cloud-quote-results').innerText(), /always partial/);
    assert.match(await page.locator('.native-cloud-quote-results').innerText(), /does not establish full-budget fit/);
    await input.fill(JSON.stringify({ instances: 1.5, instanceHoursPerMonth: 120, diskGiBPerInstance: 0, budgetUsd: 1000 }));
    assert.equal(await page.locator('.native-cloud-provider').count(), 0, 'changing assumptions suppresses stale quote');
    assert.equal(await button.isDisabled(), true, 'invalid billing drafts cannot request a quote');
  } finally { await browser.close(); await site.close(); }
});

test('entering gallery backs up the live unsaved Sandbox and refuses navigation if durable backup fails', async () => {
  const site = await serveGame();
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true, args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.addInitScript(() => {
      localStorage.setItem('hotpath.v1.seenIntro', 'true');
      localStorage.setItem('hotpath.v1.settings', JSON.stringify({ soundMuted: true, reducedMotion: 'reduce' }));
    });
    await page.goto(site.base + '#/sandbox');
    await page.waitForFunction(() => window.__game?.getState().mode === 'sandbox');
    const before = await page.evaluate(() => {
      __game.placeComponent('cache', 720, 440);
      const graph = __game.getState().nodes.map(n => n.id).sort();
      location.hash = '#/designs';
      return graph;
    });
    await page.waitForSelector('.native-design-card');
    const backup = await page.evaluate(() => JSON.parse(localStorage.getItem('system-design-lab.native-personal.v1')).backups[0].workspace);
    assert.equal(backup.mode, 'sandbox');
    assert.deepEqual(backup.graph.nodes.map(n => n.id).sort(), before);
    await page.evaluate(() => location.hash = '#/sandbox');
    await page.waitForFunction(() => window.__game?.getState().mode === 'sandbox');
    const edited = await page.evaluate(() => {
      __game.placeComponent('cache', 900, 500);
      const graph = __game.getState().nodes.map(n => n.id).sort();
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'system-design-lab.native-personal.v1') throw new DOMException('full', 'QuotaExceededError');
        return setItem.call(this, key, value);
      };
      location.hash = '#/designs';
      return graph;
    });
    await page.getByText('Could not back up your unsaved native workspace.', { exact: false }).waitFor();
    assert.equal(await page.evaluate(() => location.hash), '#/sandbox');
    assert.deepEqual(await page.evaluate(() => __game.getState().nodes.map(n => n.id).sort()), edited);
  } finally { await browser.close(); await site.close(); }
});
