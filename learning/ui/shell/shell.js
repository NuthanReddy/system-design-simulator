// App shell: top bar, section navigation, route to view switching, toasts, progress wiring.
import { metrics } from '../../core/metrics.js';
import { h, ico, clear, lessonOf } from './dom.js';
import { setOverlayHost, toast, clearToasts, closeAllModals } from './overlay.js';
import { transitionScreen } from './motion.js';
import { createPersonalDesigns } from '../../core/personal-designs.js';
import { canonicalNativeHash, nativeInnerRoute, createSimulatorModebar, experimentFromAttempt, nativeFree, rememberNativeWorkspace } from './simulator-workspace.js';
import { workspaceLinks } from './workspace-navigation.js';
import { createSimulatorExamples } from './simulator-examples.js';
import { integratedLearnTarget } from '../../core/learn-route.js';

const TABS = [
  { id: 'learn', label: 'Learn', icon: 'ui.learn', href: workspaceLinks().learn },
  { id: 'simulator', label: 'Simulator', icon: 'ui.sandbox', href: workspaceLinks().simulator },
];

const LOGO = `<svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true" focusable="false"><rect width="32" height="32" rx="6" fill="#2158b5"/><path d="M8 9h16M8 16h10M8 23h16M22 14v5" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round"/></svg>`;

function parseHash(s) {
  const raw = String(s || '').replace(/^#\/?/, '');
  const [path, qs = ''] = raw.split('?');
  return { path: '/' + path, parts: path.split('/').filter(Boolean).map(decodeURIComponent), query: Object.fromEntries(new URLSearchParams(qs)) };
}

export function mountShell(rootEl, ctx) {
  const { bus, router, settings } = ctx;
  // The page arrives with its first screen already drawn (the readable front page). It stays until the game's own first view is
  // ready, then the game's frame takes its place in one step, so the screen is never empty in between.
  const overlayEl = document.getElementById('overlay') || h('div', { id: 'overlay' });
  setOverlayHost(overlayEl);

  // Chrome
  const soundBtn = h('button', { type: 'button', class: 'sh-icon-btn', id: 'sh-sound-btn' });
  const settingsLink = h('a', { class: 'sh-icon-btn', href: '#/settings', 'aria-label': 'Settings', title: 'Settings' }, ico('ui.settings', 20));
  const nav = h('nav', { class: 'sh-nav', 'aria-label': 'Sections' },
    TABS.map((t) => h('a', { class: 'sh-tab', href: t.href, dataset: { tab: t.id } }, ico(t.icon, 20), h('span', { class: 'sh-tab-label', text: t.label }))));
  const brand = h('a', { class: 'sh-brand', href: '#/', 'aria-label': 'System Design Simulator home' }, h('span', { class: 'sh-brand-mark', html: LOGO }), h('span', { class: 'sh-brand-name', text: 'System Design Simulator' }));
  // Optional account button; stays empty and hidden when sign-in is not available.
  const accountSlot = h('div', { class: 'sh-account', hidden: true });
  const bar = h('header', { class: 'sh-topbar' }, brand, h('div', { class: 'sh-actions' }, accountSlot, soundBtn, settingsLink));
  const attachAccount = () => { try { ctx.account?.mountHeader?.(accountSlot); } catch { /* the game works without accounts */ }
    if (ctx.account) { try { ctx.bus?.emit('account:attached'); } catch { /* ignore */ } }
  };
  attachAccount();
  const main = h('main', { class: 'sh-main', id: 'sh-main', tabindex: '-1' });
  const examples = createSimulatorExamples(ctx, () => view?.beforeLeave?.() !== false);
  nav.addEventListener('click', event => {
    const link = event.target?.closest?.('a');
    if (link && !link.getAttribute('href')?.startsWith('#') && view?.beforeLeave?.() === false) event.preventDefault();
  });
  ctx.openExamples = selection => examples.open(selection);
  const modebar = createSimulatorModebar(ctx, {
    getController: () => view?.play?.controller,
    beforeLeave: () => view?.beforeLeave?.() !== false,
    openExamples: () => examples.open(),
    openExperiment(route, options) {
      const copy = experimentFromAttempt(ctx, view?.play?.controller, route, options);
      router.go(nativeFree(copy.id));
    },
  });
  ctx.openNativeExperiment = () => {
    const copy = experimentFromAttempt(ctx, view?.play?.controller, router.current());
    router.go(nativeFree(copy.id));
  };
  const skip = h('a', { class: 'sh-skip', href: '#sh-main', onclick: (e) => { e.preventDefault(); main.focus(); } }, 'Skip to content');
  const shell = h('div', { class: 'sh-shell', 'data-original-chrome': 'true' }, skip, bar, nav, modebar.el, main);
  // The intro is full screen but keeps the section bar on phones, so there is always a way out.
  const setImmersive = (on) => { shell.dataset.immersive = on ? '1' : '0'; overlayEl.dataset.immersive = on ? '1' : '0'; shell.dataset.nav = on && view && view.nav ? '1' : '0'; };
  main.addEventListener('sh:immersive', () => { setImmersive(view && view.immersive); modebar.update(router.current()); });
  let attached = false;
  function attach() {
    if (attached) return;
    attached = true;
    // the moving dashes carry on from where they were, so the swap does not restart them
    const old = [...rootEl.querySelectorAll('.sh-flow')].map((el) => el.getAnimations?.()[0]?.currentTime);
    rootEl.replaceChildren(shell);
    if (!overlayEl.isConnected) rootEl.append(overlayEl);
    // the page head hides the first screen on deep links until the game's own view is in place; it is in place now
    document.documentElement.classList.remove('sd-booting');
    if (old.some((t) => t != null)) shell.querySelectorAll('.sh-flow').forEach((el, i) => { const a = el.getAnimations?.()[0]; if (a && old[i] != null) a.currentTime = old[i]; });
  }

  function refreshButtons() {
    document.documentElement.dataset.contrast = settings.get('highContrast') ? 'high' : 'normal';
    const muted = settings.get('soundMuted');
    soundBtn.replaceChildren(ico(muted ? 'ui.sound-off' : 'ui.sound-on', 20));
    soundBtn.setAttribute('aria-label', muted ? 'Sound is off. Turn on.' : 'Sound is on. Turn off.');
    soundBtn.setAttribute('aria-pressed', String(!muted));
    soundBtn.title = muted ? 'Sound off' : 'Sound on';
  }
  soundBtn.addEventListener('click', () => {
    const next = !settings.get('soundMuted');
    settings.set('soundMuted', next);
    if (!next) { try { ctx.audio.unlock(); ctx.audio.play('ui.tap'); } catch { /* ignore */ } }
  });
  refreshButtons();

  // First touch unlocks audio (browsers require a gesture).
  const unlock = () => { try { ctx.audio.unlock(); } catch { /* ignore */ } };
  rootEl.addEventListener('pointerdown', unlock, { once: true });
  rootEl.addEventListener('keydown', unlock, { once: true });

  // View switching
  let view = null;
  let lastKey = null;
  let viewId = null;
  let routeTrail = [];
  let cachedPractice = null;
  let shownFull = null;

  // Each page's code loads when its route opens. `prep` fetches the one problem or lesson file the page needs.
  const { content } = ctx;
  const dailyProblem = (r) => {
    try {
      const date = /^\d{4}-\d\d-\d\d$/.test(r.parts[1] || '') ? r.parts[1] : undefined;
      return content.ensureProblem(ctx.compete.daily.dailyFor(date).problemId);
    } catch { return null; }
  };
  const routes = {
    '': () => ({ load: () => import('./home.js'), make: (m, host, r) => m.renderHome(host, ctx, r) }),
    intro: () => ({ load: () => import('./lesson-page.js'), prep: () => content.ensureLesson('intro'), make: (m, host, r) => m.renderIntro(host, ctx, r) }),
    learn: (r) => (r.parts[1]
      ? { load: () => import('./lesson-page.js'), prep: () => content.ensureLesson(r.parts[1]), make: (m, host) => m.renderLesson(host, ctx, r) }
      : { load: () => import('./learn.js'), prep: () => content.ensureLessons(), make: (m, host) => m.renderLearn(host, ctx, r) }),
    practice: (r) => (r.parts[1]
      ? { load: () => import('./problem-page.js'), prep: () => content.ensureProblem(r.parts[1]), make: (m, host) => m.renderProblem(host, ctx, r) }
      : { load: () => import('./practice.js'), make: (m, host) => m.renderPractice(host, ctx, r) }),
    challenge: (r) => ({ load: () => import('./challenge.js'), prep: () => dailyProblem(r), make: (m, host) => m.renderChallenge(host, ctx, r) }),
    beat: (r) => ({ load: () => import('./challenge.js'), make: (m, host) => m.renderBeat(host, ctx, r) }),
    drill: (r) => ({ load: () => import('./drill.js'), prep: () => content.ensureLessons(), make: (m, host) => m.renderDrill(host, ctx, r) }),
    sandbox: (r) => ({ load: () => import('./sandbox.js'), make: (m, host) => m.renderSandbox(host, ctx, r) }),
    designs: (r) => ({ load: () => import('./designs.js'), make: (m, host) => m.renderDesigns(host, ctx, r) }),
    settings: () => ({ load: () => import('./settings.js'), make: (m, host) => ({ destroy: m.renderSettings(host, ctx) }) }),
  };
  routes.simulator = r => {
    const inner = nativeInnerRoute(r);
    const spec = routes[inner.parts[0]]?.(inner);
    if (!spec) return undefined;
    return { ...spec, make(m, host) {
      const result = spec.make(m, host, inner) || {};
      if (result.update) {
        const update = result.update.bind(result);
        result.update = next => update(nativeInnerRoute(next));
      }
      return result;
    } };
  };
  let seq = 0;
  let pending = Promise.resolve();

  function viewKey(r) {
    const p = r.parts;
    // Practice list filters change the query only: keep the view and let it update.
    if (p[0] === 'practice' && !p[1]) return 'practice';
    return r.path;
  }

  function show(routeIn, opts = {}) {
    const r = typeof routeIn === 'string' ? parseHash(routeIn) : routeIn || router.current();
    const integratedTarget = integratedLearnTarget(new URL('#' + r.path + '?' + new URLSearchParams(r.query || {}), location.href).href);
    if (integratedTarget) {
      if (view?.beforeLeave && !view.beforeLeave()) {
        router.replace('#' + lastKey.replace(/\?$/, '')); return;
      }
      document.documentElement.classList.add('sd-booting'); location.replace(integratedTarget); return;
    }
    const canonical = canonicalNativeHash(r, ctx.store);
    if (canonical) { router.replace(canonical); return; }
    // #/signin is the address of the sign-in panel: the readable pages link to it. It opens the front page and then the panel.
    if (r.parts[0] === 'signin') {
      router.replace('#/');
      let tries = 0;
      const openPanel = () => {
        const st = ctx.account?.state?.();
        if (ctx.account?.openSignIn && st && st.status !== 'checking') { if (!ctx.account.isSignedIn()) ctx.account.openSignIn(); return; }
        if (tries++ < 40) setTimeout(openPanel, 250);
      };
      Promise.resolve(ctx.accountReady).then(() => setTimeout(openPanel, 150));
      show(router.current(), opts);
      return;
    }
    const full = r.path + '?' + new URLSearchParams(r.query || {}).toString();
    if (!opts.force && full === lastKey) return;
    if (r.parts[0] === 'simulator' && r.parts[1] === 'designs' && viewId !== '/simulator/designs' && view?.play?.controller) {
      const controller = view.play.controller;
      try {
        createPersonalDesigns().backupWorkspace({
          mode: controller.state.mode, problemId: controller.state.problem?.id,
          title: controller.state.problem?.title, graph: controller.state.sim.getGraph(),
          traffic: controller.getTraffic?.(), seed: controller.state.seed,
        });
      } catch {
        toast({ text: 'Could not back up your unsaved native workspace. Gallery navigation refused; export or save your design and free local storage first.', level: 'bad' });
        router.replace('#' + lastKey.replace(/\?$/, ''));
        return;
      }
    }
    if (view?.beforeLeave && !view.beforeLeave()) {
      router.replace('#' + lastKey.replace(/\?$/, ''));
      return;
    }
    lastKey = full;
    const key = viewKey(r);
    const mine = ++seq;
    if (!opts.force && view && viewId === key && typeof view.update === 'function') {
      main.removeAttribute('aria-busy');
      pending = Promise.resolve();
      view.update(r);
      shownFull = full;
      setImmersive(view.immersive);
      modebar.update(r);
      if (r.parts[0] === 'simulator') rememberNativeWorkspace(ctx.store, r);
      nav.querySelector('[data-tab="simulator"]').href = workspaceLinks().simulator;
      return;
    }
    const route = routes[r.parts[0] || ''];
    const spec = route?.(r);
    const previous = viewId;
    const trailIndex = routeTrail.lastIndexOf(key);
    const returning = trailIndex >= 0 && trailIndex < routeTrail.length - 1;
    pending = (async () => {
      let mod, error;
      main.setAttribute('aria-busy', 'true');
      try { if (spec) [mod] = await Promise.all([spec.load(), spec.prep ? spec.prep() : null]); }
      catch (err) { metrics.reportError(err, 'shell.js', true); console.error(err); error = err; }
      if (mine !== seq) return;
      const depth = path => (path || '').split('/').filter(Boolean).length;
      await transitionScreen(() => {
        if (mine !== seq) return;
        closeAllModals();
        const restored = cachedPractice?.full === full ? cachedPractice : null;
        if (view?.keepForExperiment && r.parts[0] === 'simulator' && r.parts[1] === 'free') {
          if (cachedPractice) { try { cachedPractice.view.destroy?.(); } catch { /* optional */ } }
          view.pauseForLeave?.();
          cachedPractice = { key: viewId, full: shownFull, view, page: main.firstElementChild };
          cachedPractice.page?.remove();
        } else if (view?.destroy) { try { view.destroy(); } catch { /* optional */ } }
        if (!restored && r.parts[0] === 'simulator' && ['practice', 'daily'].includes(r.parts[1]) && cachedPractice) {
          cachedPractice.view.destroy?.(); cachedPractice = null;
        }
        view = null; viewId = key;
        if (returning) routeTrail.length = trailIndex + 1;
        else if (routeTrail.at(-1) !== key) routeTrail.push(key);
        clear(main); main.scrollTop = 0; main.removeAttribute('aria-busy');
        if (['learn', 'intro'].includes(r.parts[0])) shell.dataset.workspace = r.parts[1] || r.parts[0] === 'intro' ? 'lesson' : 'learn';
        else if (r.parts[0] === 'simulator') shell.dataset.workspace = 'simulator';
        else delete shell.dataset.workspace;
        const tab = r.parts[0] === 'beat' ? 'challenge' : ['intro', 'drill'].includes(r.parts[0]) ? 'learn' : r.parts[0];
        nav.querySelectorAll('.sh-tab').forEach(a => {
          if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
        });
        // the first view has nothing to slide in from: on the front page it must look exactly like the page that was already there
        const page = h('div', { class: 'sh-view' + (document.documentElement.dataset.transitioning ? ' sh-view--native' : '') + (!previous && !r.parts.length ? ' sh-view--still' : '') }); main.append(page);
        try {
          if (restored) { page.replaceWith(restored.page); view = restored.view; cachedPractice = null; }
          else view = error || !spec ? (page.append(notFound(error ? 'This page could not load. Check your connection and try again.' : undefined)), {}) : spec.make(mod, page, r) || {};
        }
        catch (err) { metrics.reportError(err, 'shell.js'); console.error(err); page.append(notFound('Something went wrong drawing this page.')); view = {}; }
        attach();
        shownFull = full;
        finish(opts);
        modebar.update(r);
        if (r.parts[0] === 'simulator') rememberNativeWorkspace(ctx.store, r);
        nav.querySelector('[data-tab="simulator"]').href = workspaceLinks().simulator;
        const mounted = view;
        mounted.play?.ready?.then(() => { if (mounted === view) modebar.update(router.current()); });
        if (r.parts[0] === 'simulator' && (r.query.example || r.query.examples === '1')) examples.open({ caseId: r.query.example, variantId: r.query.variant });
      }, { reduced: !previous || ctx.reducedMotion(), direction: returning || depth(previous) > depth(key) ? 'back' : 'forward' });
    })();
  }

  function finish(opts) {
    const immersive = !!view.immersive;
    setImmersive(immersive);
    document.title = (view.title ? view.title + ' | ' : '') + 'System Design Simulator';
    if (opts.focus !== false && !immersive) main.focus({ preventScroll: true });
  }

  function notFound(msg = 'That page does not exist.') {
    return h('div', { class: 'sh-page sh-page--narrow sh-empty' }, h('h1', { class: 'sh-h1', text: 'Nothing here' }), h('p', { class: 'sh-muted', text: msg }), h('a', { class: 'sh-btn sh-btn--primary', href: '#/' }, 'Back to home'));
  }

  // Bus wiring
  const offs = [];
  offs.push(bus.on('route', (r) => show(r)));
  offs.push(bus.on('settings', refreshButtons));
  offs.push(bus.on('toast', (t) => toast(t)));
  offs.push(bus.on('toast:clear', () => clearToasts()));
  offs.push(bus.on('lesson:done', ({ lessonId }) => { if (lessonId) ctx.progress.lessonDone(lessonId); }));
  offs.push(bus.on('play:day-end', (e) => onDayEnd(e)));

  function onDayEnd({ mode, problemId, seed, result, hintsUsed }) {
    if (!result) return;
    if (mode === 'practice' && problemId) {
      const r = ctx.progress.record(problemId, result, hintsUsed || 0);
      // An open trace or an assisted pass is explained in full on the debrief, so no second message pops up here.
      if (result.passed && result.learning && (!result.learning.traceChecked || result.learning.assisted)) { /* the debrief says it */ }
      else if (r.first && (result.stars || 0) > 0) toast({ text: `Solved with ${result.stars || 0} star${result.stars === 1 ? '' : 's'}. Nicely done.`, level: 'ok', ms: 4200 });
      else if (r.improved && r.previousBest != null && (result.stars || 0) > 0) toast({ text: 'New personal best on this problem.', level: 'ok' });
    }
    if (mode !== 'personal' && mode !== 'sandbox' && mode !== 'lesson' && mode !== 'intro' && problemId) {
      try { ctx.compete.bests.record(`${mode}:${problemId}:${seed}`, result); } catch { /* ignore */ }
    }
  }

  // Start. First visit goes to the intro unless the integrator turned that off.
  const first = router.current();
  if (ctx.autoIntro !== false && (!first.parts || !first.parts.length) && ctx.store.get('seenIntro', false) !== true && lessonOf(ctx, 'intro')) {
    router.replace('#/intro');
  }
  show(router.current());

  return {
    show,
    attachAccount,
    // Test and integration hooks: the live play controller of the current view.
    getPlay: () => (view && view.play ? view.play.controller : null),
    whenPlay: async ({ prepareLesson = false } = {}) => {
      for (;;) {
        const loading = pending;
        await loading;
        if (loading !== pending) continue;
        if (prepareLesson) { if (view?.preparePlay) view.preparePlay(); else view?.play?.prepare?.(); }
        const play = view?.play;
        const controller = play ? await play.ready : null;
        // Navigation may replace a host while its modules or canvas are loading.
        if (loading !== pending || play !== view?.play) continue;
        return controller;
      }
    },
    hasPlay: () => !!(view && view.play),
    settled: () => pending,
    destroy() {
      examples.destroy();
      offs.forEach((o) => { try { o(); } catch { /* ignore */ } });
      if (view && view.destroy) { try { view.destroy(); } catch { /* ignore */ } }
      cachedPractice?.view.destroy?.();
      closeAllModals();
      clear(rootEl);
    },
  };
}
