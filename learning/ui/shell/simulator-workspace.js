// Native Simulator routes and purpose bar. Runtime IDs remain unchanged.
import { h, buildHash } from './dom.js';
import { createPersonalDesigns } from '../../core/personal-designs.js';
import { personalProblem } from './native-designs.js';
import { workspaceLinks, rememberWorkspace } from './workspace-navigation.js';

export const NATIVE_LAST = 'native.workspace.last';
export const nativePractice = (id = '', query = {}) => buildHash(`simulator/practice${id ? '/' + encodeURIComponent(id) : ''}`, query);
export const nativeFree = (id = '', query = {}) => buildHash(`simulator/free${id ? '/' + encodeURIComponent(id) : ''}`, query);
export const nativeDesigns = query => nativePractice('', { examples: 1, ...query });

export function safeNativeBookmark(hash) {
  if (typeof hash !== 'string' || hash.length > 4096 || !/^#\/simulator\/(?:practice|free|designs|daily|beat)(?:\/[a-zA-Z0-9_.%-]+)*(?:\?[^#]*)?$/.test(hash)) return null;
  try {
    const url = new URL(hash, 'https://local.invalid/');
    const path = url.hash.split('?')[0];
    if (/%(?:2f|5c)/i.test(path)) return null;
    return hash;
  } catch { return null; }
}

export function canonicalNativeHash(route, store) {
  const [kind, ...tail] = route.parts;
  if (kind === 'designs' || (kind === 'simulator' && tail[0] === 'designs')) {
    if (route.query.copy) return nativeFree(route.query.copy);
    return nativePractice('', { examples: 1, ...(route.query.case ? { example: route.query.case } : {}), ...(route.query.variant ? { variant: route.query.variant } : {}) });
  }
  if (kind === 'simulator' && !tail.length) {
    if (route.query.mode === 'practice') { const query = { ...route.query }; delete query.mode; return nativePractice('', query); }
    if (route.query.mode === 'experiment' || route.query.mode === 'free') return safeNativeBookmark(store.get('native.workspace.free')) || nativeFree();
    return safeNativeBookmark(store.get(NATIVE_LAST, null)) || nativePractice();
  }
  const alias = { practice: 'practice', play: 'practice', sandbox: 'free', designs: 'designs', challenge: 'daily', beat: 'beat' }[kind];
  if (!alias) return null;
  const query = { ...route.query };
  if (kind === 'sandbox' && tail[0]) { query.slot = tail[0]; tail.length = 0; }
  if (kind === 'designs' && query.copy) { const id = query.copy; delete query.copy; return nativeFree(id, query); }
  return buildHash('simulator/' + alias + (tail.length ? '/' + tail.map(encodeURIComponent).join('/') : ''), query);
}

export function nativeInnerRoute(route) {
  const [, section, ...tail] = route.parts;
  const query = { ...route.query };
  let kind = { practice: 'practice', free: 'sandbox', designs: 'designs', daily: 'challenge', beat: 'beat' }[section];
  if (section === 'free' && tail[0]) { kind = 'designs'; query.copy = tail[0]; tail.length = 0; }
  if (section === 'free' && query.slot) { tail.push(query.slot); delete query.slot; }
  return { path: '/' + [kind, ...tail].join('/'), parts: [kind, ...tail], query };
}

export function rememberNativeWorkspace(store, route) {
  const query = { ...route.query };
  // Shared payloads and transient handoffs must not become automatic repeat imports.
  delete query.d; delete query.from; delete query.example; delete query.examples; delete query.variant;
  delete query.guide; delete query.stage; delete query.step;
  const hash = buildHash(route.parts.map(encodeURIComponent).join('/'), query);
  if (safeNativeBookmark(hash)) {
    store.set(NATIVE_LAST, hash);
    store.set(route.parts[1] === 'free' ? 'native.workspace.free' : 'native.workspace.practice', hash);
    rememberWorkspace(route.parts[1] === 'free' ? 'experiment' : 'practice', workspaceLinks().practice.split('#')[0] + hash);
  }
}

export function experimentFromAttempt(ctx, controller, route, { newCopy = false } = {}) {
  if (!controller || !['practice', 'challenge'].includes(controller.state.mode)) throw new Error('Open your guided attempt before making a personal experiment.');
  const snapshot = controller.captureAttempt();
  const origin = { kind: 'practice-attempt', key: `${snapshot.mode}:${snapshot.caseId}:${snapshot.seed}`,
    href: buildHash(route.parts.map(encodeURIComponent).join('/'), route.query), caseId: snapshot.caseId, seed: snapshot.seed };
  if (!safeNativeBookmark(origin.href)) throw new Error('The practice return route is not supported.');
  const personal = createPersonalDesigns();
  const existing = personal.list().findLast(copy => copy.origin?.key === origin.key);
  if (existing && !newCopy) return personal.activate(existing.id);
  if (controller.saveAttempt() === false) throw new Error('Your attempt could not be saved. Keep this workspace open and export it before switching modes.');
  return personal.createFromAttempt(snapshot.graph, personalProblem(snapshot.problem), origin);
}

export function createSimulatorModebar(ctx, { getController, beforeLeave, openExperiment, openExamples }) {
  const heading = h('strong', { text: 'Simulator' });
  const practice = h('a', { class: 'workspace-mode', href: nativePractice(), text: 'Practice a scenario' });
  const free = h('a', { class: 'workspace-mode', href: workspaceLinks().experiment, text: 'Experiment freely' });
  const purpose = h('p', { class: 'workspace-purpose' });
  const error = h('p', { class: 'workspace-mode-error', role: 'alert', hidden: true });
  const extra = h('details', { class: 'workspace-more' }, h('summary', { text: 'Starting points' }),
    h('div', null,
      h('a', { href: nativePractice(), text: 'Scenario bank' }),
      h('a', { href: '#/simulator/daily', text: 'Daily guided challenge' }),
      h('button', { type: 'button', class: 'workspace-personal-copy', text: 'Open a personal copy of this native-only attempt', onclick: () => open() }),
      h('button', { type: 'button', class: 'workspace-new-copy', text: 'Create another personal copy of this native-only attempt', onclick: () => open(true) })));
  const bar = h('section', { class: 'workspace-modebar', hidden: true, 'aria-label': 'Simulator workspace mode' },
    h('div', { class: 'workspace-modebar-main' }, heading, h('nav', { 'aria-label': 'Simulator modes' }, practice, free),
      h('button', { type: 'button', class: 'workspace-examples-trigger', text: 'Examples', onclick: () => openExamples?.() }), extra),
    purpose, error);
  let current;
  function fail(e) { error.hidden = false; error.textContent = `Workspace not switched: ${e.message || e}`; }
  function open(newCopy = false) {
    error.hidden = true;
    const controller = getController();
    if (controller && !['practice', 'challenge', 'personal', 'sandbox'].includes(controller.state.mode)) {
      fail('This legacy shared-score attempt cannot be transferred to a personal experiment. Your graph is unchanged; open a scenario from the bank for the supported guided-to-free flow.');
    } else if (controller && ['practice', 'challenge'].includes(controller.state.mode)) {
      try { openExperiment(current, { newCopy }); } catch (e) { fail(e); }
    } else fail('Open your native guided design before creating its labeled personal copy. No graph has been copied or workspace replaced.');
  }
  free.addEventListener('click', event => {
    error.hidden = true;
    try {
      const controller = getController();
      controller?.pause();
      if (controller?.saveAttempt?.() === false) throw new Error('Your native attempt could not be saved. Keep this tab open before returning to the primary Simulator.');
      if (beforeLeave?.() === false) throw new Error('Your native work could not be saved. Keep this tab open and export it before returning to the primary Simulator.');
    } catch (reason) { event.preventDefault(); fail(reason); }
  });
  return {
    el: bar,
    update(route) {
      current = route; bar.hidden = route.parts[0] !== 'simulator';
      if (bar.hidden) return;
      const isFree = route.parts[1] === 'free';
      bar.dataset.mode = isFree ? 'free' : 'practice';
      practice.setAttribute('aria-current', isFree ? 'false' : 'page');
      free.href = workspaceLinks().experiment;
      free.removeAttribute('aria-pressed');
      practice.href = safeNativeBookmark(ctx.store.get('native.workspace.practice')) || nativePractice();
      if (isFree && route.parts[2]) {
        try {
          const copy = createPersonalDesigns().get(route.parts[2]);
          if (safeNativeBookmark(copy?.origin?.href)) practice.href = copy.origin.href;
        } catch { /* the editor reports missing storage */ }
      }
      purpose.textContent = isFree ? 'Native-only personal workspace · Separate graph and teaching-model observations. Experiment freely returns to the primary Simulator without copying or importing this graph.'
        : route.parts[1] === 'beat' ? 'Legacy shared result preserved · New trials use native-goals-v1, not the old score. This attempt cannot be transferred to a personal experiment.'
          : 'Native-only guided exercise · Fixed case requirements and separate teaching-model observations. Experiment freely returns to the primary Simulator. Use the explicitly labeled personal-copy action to experiment with this native graph.';
      const canCopy = !!getController() && ['practice', 'challenge'].includes(getController().state.mode);
      extra.querySelector('.workspace-new-copy').hidden = !canCopy;
      extra.querySelector('.workspace-personal-copy').hidden = !canCopy;
    },
  };
}
