import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { problemById } from '../content/problems/index.js';
import { mountGuidedWorkspace } from '../ui/shell/guided-workspace.js';
import { mountPlayHost } from '../ui/shell/playhost.js';
import { nativeGuideEntry, nativeGuideReturn } from '../ui/shell/native-guide-context.js';
import { mountNativeExamplePicker } from '../ui/shell/native-examples.js';
import { renderOrganizedDebrief } from '../ui/play/organized-debrief.js';
import { mountSandboxWorkspace } from '../ui/shell/sandbox-workspace.js';
import { nativeInterviewChoice } from '../ui/shell/problem-page.js';
import { createSimulatorModebar } from '../ui/shell/simulator-workspace.js';

function dom() {
  const page = new JSDOM('<main></main>', { url: 'http://localhost/system-design-simulator/learning/' });
  Object.assign(globalThis, { window: page.window, document: page.window.document,
    CustomEvent: page.window.CustomEvent, Node: page.window.Node, location: page.window.location });
  return document.querySelector('main');
}
const problem = problemById.get('url-shortener');
const ctx = { catalog: { requestById: new Map() } };
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

test('standard first render exposes the authored contract without creating a workbench or a question gate', async () => {
  const host = dom();
  const view = mountPlayHost(host, ctx, { mode: 'practice', problem, fixedScenario: true });
  assert.equal(await view.ready, null);
  assert.equal(view.controller, null);
  for (const text of ['immutable', '5,000 peak req/s', '99% redirects', '1% link creations',
    'p99 ≤ 200 ms', '99.9% success', 'No acknowledged-write loss']) assert.ok(host.textContent.includes(text), text);
  assert.equal(host.querySelectorAll('canvas, .pl-toolbar, .pl-hud, .pl-req, .pl-panel').length, 0);
  assert.equal(host.querySelectorAll('.native-design-action').length, 1);
  assert.equal(host.querySelector('[data-native-stage=design]').disabled, true);
  assert.doesNotMatch(host.textContent, /0 of 3|Continue to numbers|Cost points|budget must pass/i);
  assert.equal(document.querySelectorAll('script').length, 0);
  view.destroy();
});

test('Design is lazy; stage-only navigation preserves saved fields and never starts or resets a run', async () => {
  const host = dom(), saved = { problem, graph: { nodes: [{ id: 'owned' }], edges: [] }, step: 'draw',
    fields: { prediction: 'retained', result: { kept: true } }, seed: 'same-seed' };
  const before = structuredClone(saved);
  let mounts = 0, starts = 0, resets = 0, mountOptions;
  const controller = { state: { sim: { phase: 'done' }, result: saved.fields.result },
    pause() {}, startTraffic() { starts++; }, reset() { resets++; },
    showWorkspaceStage(stage) { this.state.workspaceStage = stage; },
    saveAttempt() { return true; } };
  const view = mountGuidedWorkspace(host, ctx, { mode: 'practice', problem, attempt: saved,
    workspaceQuery: { guide: 'url-shortener-walkthrough' } }, { mount(parent, _ctx, options) {
      mounts++; mountOptions = options; parent.append(document.createElement('canvas'));
      return { controller, ready: Promise.resolve(controller), destroy() {} };
    } });
  assert.equal(mounts, 0);
  host.querySelector('.native-design-action').click();
  await flush();
  assert.equal(mounts, 1);
  assert.equal(mountOptions.attempt, saved);
  for (const stage of ['simulate', 'evaluate', 'requirements']) host.querySelector(`[data-native-stage=${stage}]`).click();
  assert.equal(starts, 0); assert.equal(resets, 0);
  assert.deepEqual(saved, before);
  assert.equal(host.querySelector('.native-guide-return'), null);
  assert.equal(mountOptions.workspaceQuery.guide, 'url-shortener-walkthrough');
  assert.equal(view.immersive, false);
  view.destroy();
});

test('returning to requirements while the workbench loads wins over its late completion', async () => {
  const host = dom(); let complete;
  const controller = { state: { sim: { phase: 'build' } }, pause() {},
    showWorkspaceStage() { throw new Error('Late completion must not restore Design'); } };
  const view = mountGuidedWorkspace(host, ctx, { problem }, { mount() {
    return { controller, ready: new Promise(resolve => { complete = resolve; }), destroy() {} };
  } });
  host.querySelector('.native-design-action').click();
  host.querySelector('[data-native-stage=requirements]').click();
  complete(controller); await flush();
  assert.equal(view.immersive, false);
  assert.equal(host.querySelector('.native-guided-workspace').dataset.stage, 'requirements');
  view.destroy();
});

test('retired guide entries and returns are absent without changing old attempt metadata', () => {
  for (const id of ['url-shortener', 'rate-limiter-service', 'chat-app', 'social-feed', 'notification-service']) {
    assert.equal(nativeGuideEntry(id, 'simulate', '/system-design-simulator/'), null);
    assert.equal(nativeGuideReturn(id, { guide: `${id}-walkthrough`, stage: 'debrief' }, '/system-design-simulator/'), null);
  }
  assert.equal(nativeGuideEntry('unknown'), null);
  for (const guide of ['https://evil.test', '../other', '__proto__', 'chat-app-walkthrough']) {
    assert.equal(nativeGuideReturn('url-shortener', { guide }), null);
  }
  assert.equal(nativeGuideReturn('url-shortener', { guide: 'url-shortener', step: 'numbers' }), null);
});

test('contextual guide entry preserves a chosen Interview exercise until explicitly switched off', () => {
  const medium = { difficulty: 'Medium' }, previous = { interviewState: { stage: 'tradeoffs', run: false } };
  assert.equal(nativeInterviewChoice(medium, { guide: 'chat-app-walkthrough' }, previous), true);
  assert.equal(nativeInterviewChoice(medium, { interview: '0' }, previous), false);
  assert.equal(nativeInterviewChoice(medium, { interview: '1' }), true);
  assert.equal(nativeInterviewChoice(problem, { interview: '1' }, previous), false);
});

test('event cards default to their own starter and retain explicit choices across search redraws', () => {
  const host = dom(), selected = [];
  const variants = [{ id: 'cache-aside', name: 'Cache aside' }, { id: 'cache-policies', name: 'Cache policies' }];
  const picker = mountNativeExamplePicker(host, { entries: variants.map(variant => ({
    id: `event:${variant.id}`, title: variant.name, runtime: 'event', problem: 'Cache workload', variants })),
    onOpen: (_entry, id) => selected.push(id) });
  const selects = host.querySelectorAll('select');
  assert.equal(selects[1].value, 'cache-policies');
  selects[1].value = 'cache-aside';
  selects[1].dispatchEvent(new window.Event('change'));
  picker.update({ query: 'Cache' });
  host.querySelectorAll('.workspace-example-open')[1].click();
  assert.deepEqual(selected, ['cache-aside']);
  picker.destroy();
});

test('Evaluate uses this run’s observations and retains earlier evidence without storyboard projections', () => {
  const host = dom();
  const result = { organizedAssessment: { verdict: 'missed', policyVersion: 'native-goals-v1',
    checks: { availability: false, latency: null, safety: null } },
    slo: { availability: { actual: .1357 } }, nodes: [{ id: 'own', type: 'vm-fleet', minutesOverloaded: 12 }],
    timeline: [{ hour: 0, offeredRps: 123, successRps: 16, failRps: 107 }], events: [] };
  renderOrganizedDebrief(host, { result, problem, catalog: ctx.catalog,
    retainedResult: { slo: { availability: { actual: .75 } } }, onRetry() {}, onExperiment() {}, onExamples() {} });
  assert.match(host.textContent, /13.57%/);
  assert.match(host.textContent, /12 simulated minutes/);
  assert.match(host.textContent, /75.00%/);
  assert.doesNotMatch(host.textContent, /59.1%|427 simulated/);
  assert.equal(host.querySelector('tbody tr').children[1].textContent, '123');
});

test('Free sandbox has editable initial targets and four views without auto-run or a fabricated completed assessment', () => {
  const host = dom(); let mounts = 0, passed;
  const freeCtx = { ...ctx, store: { get: () => null } };
  const controller = { pause() {}, getTraffic: () => ({ peakRps: 12000, mix: { read: 1 }, curve: 'flat', userRegions: { us: 1 } }),
    state: { sim: { state: () => ({ phase: 'build', clockLabel: '00:00', traffic: {}, events: [] }) } } };
  const view = mountSandboxWorkspace(host, freeCtx, { mode: 'sandbox' }, { mount(_host, _ctx, opts) {
    mounts++; passed = opts;
    return { controller, ready: Promise.resolve(controller), destroy() {} };
  } });
  assert.equal(mounts, 0); assert.equal(host.querySelectorAll('canvas').length, 0);
  host.querySelector('input[aria-label="read initial offered requests per second"]').value = '12000';
  host.querySelector('.native-requirements button').click();
  assert.equal(mounts, 1); assert.equal(passed.traffic.rps.read, 12000);
  host.querySelector('[data-native-stage=evaluate]').click();
  assert.match(host.textContent, /not a completed measured run/);
  assert.doesNotMatch(host.textContent, /Current goals met|59.1%|427/);
  view.destroy();
});

test('generic Experiment freely targets primary root without native copy/conversion; own native copy is an explicit action', () => {
  const host = dom(); let copies = 0, saves = 0, pauses = 0;
  const controller = { state: { mode: 'practice' }, pause() { pauses++; } };
  const bar = createSimulatorModebar({ ...ctx, store: { get: () => null },
    router: { go() { throw new Error('Generic mode navigation must not route to the native sandbox'); } } }, {
    getController: () => controller, beforeLeave() { saves++; return true; },
    openExperiment() { copies++; } });
  host.append(bar.el);
  bar.update({ parts: ['simulator', 'practice', 'url-shortener'], query: {} });
  const free = host.querySelector('a.workspace-mode:last-child');
  assert.equal(new URL(free.href).pathname, '/system-design-simulator/');
  assert.equal(new URL(free.href).hash, '');
  assert.equal(new URL(free.href).search, '?paused=1&workspace=resume');
  let blocked;
  free.addEventListener('click', event => { blocked = event.defaultPrevented; event.preventDefault(); });
  free.click();
  assert.equal(blocked, false); assert.equal(saves, 1); assert.equal(pauses, 1);
  assert.equal(copies, 0);
  host.querySelector('.workspace-personal-copy').click();
  assert.equal(copies, 1);
});

test('generic primary return refuses navigation when native work cannot be saved', () => {
  const host = dom();
  const bar = createSimulatorModebar({ ...ctx, store: { get: () => null } }, {
    getController: () => ({ state: { mode: 'practice' }, pause() {} }),
    beforeLeave: () => false, openExperiment() { throw new Error('Do not copy during generic navigation'); } });
  host.append(bar.el); bar.update({ parts: ['simulator', 'practice', 'url-shortener'], query: {} });
  const free = host.querySelector('a.workspace-mode:last-child');
  const event = new window.MouseEvent('click', { cancelable: true });
  free.dispatchEvent(event);
  assert.equal(event.defaultPrevented, true);
  assert.match(host.querySelector('[role=alert]').textContent, /could not be saved/);
});

test('generic primary return saves a daily native controller even without a view-level leave hook', () => {
  const host = dom(); let saves = 0;
  const bar = createSimulatorModebar({ ...ctx, store: { get: () => null } }, {
    getController: () => ({ state: { mode: 'challenge' }, pause() {}, saveAttempt() { saves++; return false; } }) });
  host.append(bar.el); bar.update({ parts: ['simulator', 'daily'], query: {} });
  const event = new window.MouseEvent('click', { cancelable: true });
  host.querySelector('a.workspace-mode:last-child').dispatchEvent(event);
  assert.equal(saves, 1); assert.equal(event.defaultPrevented, true);
});
