import { h } from './dom.js';
import { mountNativeStages } from './native-stages.js';
import { mountPlayHost } from './playhost.js';
import { trafficInput } from '../play/traffic-panel.js';

export function mountSandboxWorkspace(parent, ctx, opts, { mount = mountPlayHost } = {}) {
  const root = h('section', { class: 'native-guided-workspace native-sandbox-workspace' });
  const content = h('section', { class: 'native-requirements' });
  const operating = h('div', { class: 'native-guided-operating', hidden: true });
  const nav = mountNativeStages(root, select);
  root.append(content, operating); parent.append(root);
  let mounted = null, stage = 'requirements', dead = false;
  const initial = trafficInput(opts.traffic || ctx.store.get('draft.sandbox.sandbox', null)?.traffic);
  const rates = new Map();
  const next = h('button', { type: 'button', class: 'sh-btn sh-btn--primary native-guided-stage-action',
    text: 'Simulate', onclick: () => select('simulate') });
  function present(nextStage) {
    stage = nextStage; root.dataset.stage = stage;
    root.classList.toggle('is-operating', !operating.hidden);
    next.hidden = stage !== 'design'; nav.set(stage);
    parent.dispatchEvent(new CustomEvent('sh:immersive', { bubbles: true }));
  }
  function requirements() {
    content.replaceChildren(h('h2', { text: 'Set requirements' }),
      h('p', { text: 'Free sandbox · Editable offered traffic, no fixed case goals or official score. A continuous preview is not a completed measured result.' }));
    const traffic = mounted?.controller ? trafficInput(mounted.controller.getTraffic()) : initial;
    for (const [id, value] of Object.entries(traffic.rps || {})) {
      const input = h('input', { type: 'number', min: 0, max: 10000000, class: 'sh-input',
        value, disabled: !!mounted, 'aria-label': `${id} initial offered requests per second` });
      rates.set(id, input);
      content.append(h('label', {}, `${ctx.catalog.requestById.get(id)?.name || id} offered requests/s`, input));
    }
    content.append(h('p', { text: mounted ? 'Edit the current workload with the traffic controls in Simulate. Returning here never resets your graph or clock.' : 'These are initial offered targets, not observed throughput. Design opens your saved graph or an empty workspace; it does not Run.' }),
      h('button', { type: 'button', class: 'sh-btn sh-btn--primary', text: 'Design', onclick: () => select('design') }));
  }
  function ensure() {
    if (mounted) return;
    const rps = Object.fromEntries([...rates].map(([id, input]) => [id, Math.max(0, Math.min(10000000, Number(input.value) || 0))]));
    mounted = mount(operating, ctx, { ...opts, inSandboxWorkspace: true,
      traffic: { ...initial, rps }, onWorkspaceStage: nextStage => {
        if (dead) return;
        operating.hidden = false; content.hidden = true; present(nextStage);
      } });
    operating.append(next);
  }
  function select(nextStage) {
    if (dead) return;
    if (nextStage === 'requirements') {
      mounted?.controller?.pause(); operating.hidden = true; content.hidden = false; requirements();
    } else if (nextStage === 'evaluate') {
      mounted?.controller?.pause(); operating.hidden = true; content.hidden = false;
      content.replaceChildren(h('h2', { text: 'Evaluate' }),
        h('p', { text: 'Continuous preview—not a completed measured run, native-goals-v1 assessment or Practice result. Pause preserves the current clock and graph.' }));
      const state = mounted?.controller?.state.sim.state();
      if (state) content.append(h('details', {}, h('summary', { text: 'Current native preview observations' }),
        h('pre', { class: 'native-json', text: JSON.stringify({ phase: state.phase, clock: state.clockLabel,
          traffic: state.traffic, events: state.events.map(({ id, name, active, done }) => ({ id, name, active, done })) }, null, 2) })));
    } else {
      ensure(); operating.hidden = false; content.hidden = true;
      if (nextStage === 'design') mounted?.controller?.pause();
    }
    present(nextStage);
  }
  select(stage);
  queueMicrotask(() => { if (!dead) parent.dispatchEvent(new CustomEvent('sh:immersive', { bubbles: true })); });
  return { host: root, get ready() { return mounted?.ready || Promise.resolve(null); },
    get controller() { return mounted?.controller || null; }, get immersive() { return !operating.hidden; },
    prepare() { select('design'); }, destroy() { dead = true; mounted?.destroy(); root.remove(); } };
}
