// Real built-preview mode switches; only time advancement/topology setup use existing hooks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const base = process.env.LEARN_BASE || 'http://127.0.0.1:4191/system-design-simulator/learning/';
const output = process.env.LEARN_ARTIFACTS;
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'] });
const results = [];
let activePage;
const ready = async (page, mode) => {
  if (mode === 'personal') {
    await page.locator('.native-personal-workspace').waitFor();
    if (!await page.locator('.pl-stage canvas').count()) await page.locator('.workspace-free-controls').getByRole('button', { name: 'Design', exact: true }).click();
  } else if (mode === 'practice') {
    await page.locator('.native-guided-workspace').waitFor();
    if (!await page.locator('.pl-stage canvas').count()) await page.locator('.native-design-action').click();
  }
  await page.waitForFunction(mode => document.querySelector('#sh-main')?.getAttribute('aria-busy') !== 'true'
    && window.__game?.getState().mode === mode && !!document.querySelector('.pl-stage canvas'), mode);
};
const ownGraph = page => page.evaluate(() => {
  const state = __game.getState();
  return { nodes: state.nodes.map(({ id, type, x, y, units, zones, region, tier }) => ({ id, type, x, y, units, zones, region, tier })),
    edges: state.edges.map(({ id, from, to, kind }) => ({ id, from, to, kind })) };
});
const openControls = async page => {
  const controls = page.locator('.workspace-free-controls');
  if (!await controls.isVisible()) await page.locator('[data-native-stage=requirements]').click();
  if (!await controls.evaluate(element => element.open)) await controls.locator(':scope > summary').click();
};
const openAdvanced = async page => {
  await openControls(page);
  const details = page.locator('.workspace-free-controls details').filter({ hasText: 'Advanced non-financial case context' });
  if (!await details.evaluate(element => element.open)) await details.locator(':scope > summary').click();
};
const openPersonalCopy = async page => {
  const more = page.locator('.workspace-more');
  if (!await more.evaluate(element => element.open)) await more.locator(':scope > summary').click();
  await more.getByRole('button', { name: 'Open a personal copy of this native-only attempt', exact: true }).click();
};
try {
  for (const [name, width, height] of [['desktop', 1440, 960], ['mobile', 390, 844]]) {
    const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', reducedMotion: 'reduce', hasTouch: name === 'mobile', isMobile: name === 'mobile' });
    await context.addInitScript(() => {
      localStorage.setItem('hotpath.v1.seenIntro', 'true');
      localStorage.setItem('hotpath.v1.settings', JSON.stringify({ soundMuted: true, reducedMotion: 'reduce' }));
    });
    const page = await context.newPage(), errors = [];
    activePage = page;
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + '#/learn');
    await page.waitForSelector('.study-workspace');
    assert.equal(await page.locator('.sh-nav .sh-tab').count(), 3);
    await page.locator('.sh-nav [data-tab=simulator]').click();
    await page.waitForSelector('.sh-practice-page');
    await page.locator('.workspace-examples-trigger').click();
    const examples = page.locator('.workspace-examples');
    await examples.locator('.native-example-picker').nth(1).waitFor();
    assert.equal(await examples.locator('input[type=search]:visible').count(), 1);
    await examples.getByRole('searchbox', { name: 'Search all examples' }).fill('url shortener');
    const nativeRow = examples.locator('.native-example-picker').first().locator('.native-example-row').filter({ hasText: 'URL shortener' }).first();
    await nativeRow.locator('summary').click();
    const selectedVariant = await nativeRow.locator('select').inputValue();
    await nativeRow.getByRole('button', { name: 'Select example', exact: true }).click();
    assert(await examples.getByRole('button', { name: 'Open native worked example as a personal copy', exact: true }).isDisabled());
    if (output) await page.screenshot({ path: path.join(output, `examples-${name}.png`) });
    await examples.getByRole('button', { name: 'Start guided scenario: URL shortener', exact: true }).click();
    await page.waitForSelector('.native-design-action');
    assert.equal(await page.locator('.pl-stage canvas, .pl-toolbar, .pl-hud, .pl-req').count(), 0, 'requirements first render has no hidden workbench');
    await page.locator('.native-design-action').click();
    await ready(page, 'practice');
    assert(await page.locator('.workspace-modebar').isVisible());
    assert.equal(await page.locator('.workspace-modebar').getAttribute('data-mode'), 'practice');
    assert.equal(await page.locator('.native-controls').count(), 0, 'guided case workload/goals have no editable personal controls');
    assert.equal(await page.locator('[data-meter=cost]:visible').count(), 0, 'financial HUD stays hidden');
    await page.evaluate(() => {
      const app = __game.placeComponent('vm-fleet', 0, 0);
      const db = __game.placeComponent('sql-primary', 260, 0);
      const nodes = __game.getState().nodes;
      const appId = nodes.find(n => n.type === 'vm-fleet').id;
      const dbId = nodes.find(n => n.type === 'sql-primary').id;
      __game.setKnob(appId, 'units', 3);
      for (const source of nodes.filter(n => ['web-browser', 'mobile-app'].includes(n.type))) __game.connect(source.id, appId);
      __game.connect(appId, dbId);
      return { app, db };
    });
    await page.locator('[data-native-stage=simulate]').click();
    await page.locator('.pl-play').click();
    await page.getByRole('button', { name: 'Skip and start day', exact: true }).click();
    if (await page.getByRole('button', { name: 'Start anyway', exact: true }).isVisible()) await page.getByRole('button', { name: 'Start anyway', exact: true }).click();
    await page.waitForFunction(() => __game.getState().phase === 'running');
    await page.evaluate(() => { __game.pause(); __game.step(86400000); });
    await page.waitForSelector('.pl-debrief');
    const original = await ownGraph(page);
    const originalStep = await page.evaluate(() => __game.getState().step);
    const progress = await page.evaluate(() => localStorage.getItem('hotpath.v1.progress'));
    assert.equal(originalStep, 'debrief');
    const assessments = await page.evaluate(() => localStorage.getItem('hotpath.v1.native.assessments.v1'));
    assert.equal(JSON.parse(assessments)['practice:url-shortener:practice'].last.policyVersion, 'native-goals-v1');
    assert.equal(JSON.parse(progress || '{}')['url-shortener']?.bestScore, undefined, 'goal-only runs never become legacy 1000-point scores');
    assert((await page.locator('.organized-policy').textContent()).includes('Financial goals are excluded'));
    if (output) await page.screenshot({ path: path.join(output, `guided-${name}.png`) });
    await openPersonalCopy(page);
    await ready(page, 'personal');
    assert.equal(await page.locator('.workspace-modebar').getAttribute('data-mode'), 'free');
    assert.equal(await page.locator('.native-reference').count(), 0, 'own practice graph never opens a worked solution');
    assert.equal(await page.locator('.native-case-clarifications').count(), 0, 'no canonical answered clarifications are revealed on own-copy entry');
    assert.deepEqual(await ownGraph(page), original);
    const copyId = await page.evaluate(() => location.hash.split('/').at(-1));
    const raw = await page.evaluate(id => {
      const copy = JSON.parse(localStorage.getItem('system-design-lab.native-personal.v1')).copies[id];
      const attempt = JSON.parse(localStorage.getItem('hotpath.v1.native.attempt.practice.url-shortener.practice'));
      return { copy, attempt };
    }, copyId);
    assert.deepEqual(raw.copy.graph, raw.attempt.graph, 'all graph records are preserved exactly, not converted');
    assert.equal(raw.copy.problem.editorial, undefined);
    assert.equal(raw.copy.origin.kind, 'practice-attempt');
    await openAdvanced(page);
    assert.equal(await page.getByRole('spinbutton', { name: 'Personal illustrative monthly budget' }).count(), 0);
    assert.equal(await page.locator('.native-cloud-quote-results').count(), 0);
    assert(!JSON.parse(await page.getByRole('textbox', { name: 'Personal native requirements traffic and events JSON' }).inputValue()).requirements.budgetPerMonth);
    await page.getByRole('spinbutton', { name: 'Personal peak requests per second', exact: true }).fill('1234');
    await page.getByRole('button', { name: 'Apply personal brief and workload', exact: true }).click();
    await ready(page, 'personal');
    await page.evaluate(() => { const app = __game.getState().nodes.find(n => n.type === 'vm-fleet'); __game.setKnob(app.id, 'units', 9); });
    await page.locator('[data-native-stage=simulate]').click();
    await page.locator('.pl-play').click();
    await page.waitForFunction(() => __game.getState().phase === 'running');
    await page.evaluate(() => { __game.pause(); __game.step(86400000); });
    await page.getByRole('heading', { name: 'Your personal experiment' }).waitFor();
    assert((await page.locator('.native-result').textContent()).includes('Ungraded measurements'));
    assert(!(await page.locator('.native-result').textContent()).includes('/1000'));
    assert.equal(await page.evaluate(() => localStorage.getItem('hotpath.v1.progress')), progress);
    assert.equal(await page.evaluate(() => localStorage.getItem('hotpath.v1.native.assessments.v1')), assessments);
    await page.locator('.native-editor').scrollIntoViewIfNeeded();
    if (output) await page.screenshot({ path: path.join(output, `free-${name}.png`) });
    await page.getByRole('link', { name: 'Practice a scenario', exact: true }).click();
    await ready(page, 'practice');
    assert.deepEqual(await ownGraph(page), original, 'return keeps the guided graph intact');
    assert.equal(await page.evaluate(() => __game.getState().step), originalStep);
    assert.equal(await page.evaluate(() => __game.getState().phase), 'done', 'return never auto-runs the guided attempt');
    assert.equal(await page.evaluate(() => localStorage.getItem('hotpath.v1.progress')), progress);
    await openPersonalCopy(page); await ready(page, 'personal');
    assert.equal(await page.evaluate(() => location.hash.split('/').at(-1)), copyId, 'repeated switch resumes the linked copy');
    assert.equal(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('system-design-lab.native-personal.v1')).copies).length), 1);
    await openControls(page);
    assert.equal(await page.getByRole('spinbutton', { name: 'Personal peak requests per second', exact: true }).inputValue(), '1234');
    assert.equal(await page.evaluate(() => __game.getState().nodes.find(n => n.type === 'vm-fleet').units), 9);
    await page.getByRole('textbox', { name: 'Personal case brief', exact: true }).fill('Unsaved personal draft retained across mode switches.');
    await openAdvanced(page);
    await page.getByRole('textbox', { name: 'Personal native requirements traffic and events JSON' }).fill('{"requirements":{"peakRps":');
    await page.getByRole('link', { name: 'Practice a scenario', exact: true }).click(); await ready(page, 'practice');
    await page.reload(); await ready(page, 'practice');
    assert.deepEqual(await ownGraph(page), original);
    assert.equal(await page.evaluate(() => __game.getState().phase), 'build', 'reload restores the draft/result but does not auto-run a simulator clock');
    await openPersonalCopy(page); await ready(page, 'personal');
    await openAdvanced(page);
    assert.equal(await page.getByRole('textbox', { name: 'Personal case brief', exact: true }).inputValue(), 'Unsaved personal draft retained across mode switches.');
    assert.equal(await page.getByRole('textbox', { name: 'Personal native requirements traffic and events JSON' }).inputValue(), '{"requirements":{"peakRps":');
    await page.goto(base + '#/practice/url-shortener'); await ready(page, 'practice');
    assert.equal(await page.evaluate(() => location.hash), '#/simulator/practice/url-shortener');
    assert.deepEqual(await ownGraph(page), original);
    await page.goto(base + '#/designs?case=url-shortener&variant=' + encodeURIComponent(selectedVariant));
    await examples.getByRole('button', { name: 'Open native worked example as a personal copy', exact: true }).waitFor();
    assert(await examples.getByRole('button', { name: 'Open native worked example as a personal copy', exact: true }).isDisabled());
    await examples.getByRole('checkbox', { name: 'Reveal this worked solution in a separate personal Free copy' }).check();
    await examples.getByRole('button', { name: 'Open native worked example as a personal copy', exact: true }).click();
    await ready(page, 'personal');
    assert.equal(await page.evaluate(() => __game.getState().phase), 'build', 'worked example requires explicit consent and never auto-runs');
    assert.equal(await page.evaluate(() => localStorage.getItem('hotpath.v1.native.assessments.v1')), assessments);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.querySelector('#sh-main').scrollWidth > document.querySelector('#sh-main').clientWidth);
    assert.equal(overflow, false);
    assert.deepEqual(errors, []);
    results.push({ layout: name, examples: 'single search, both runtime catalogs, explicit worked-copy consent', bankToGuidedRun: 'native-goals-v1 per-goal record; no financial/legacy score',
      ownCopy: 'exact graph, no solution reveal', isolatedWorkload: 1234, isolatedUnits: 9,
      return: 'same intact guided debrief, no autoRun', repeat: 'same copy; unapplied draft retained', reloadLegacy: 'restored graph; stopped clock; old Designs aliases Examples', errors });
    await context.close();
  }
  if (output) fs.writeFileSync(path.join(output, 'simulator-functional-results.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
} catch (error) {
  if (output && activePage && !activePage.isClosed()) await activePage.screenshot({ path: path.join(output, 'simulator-failure.png') });
  throw error;
} finally { await browser.close(); }
