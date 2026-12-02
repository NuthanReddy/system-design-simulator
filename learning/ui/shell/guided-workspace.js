import { h } from './dom.js';
import { mountPlayHost } from './playhost.js';
import { mountNativeStages, nativeStageFromStep } from './native-stages.js';
import { nativeGuideReturn, nativeGuideStage } from './native-guide-context.js';
import { renderNativeRequirements, nativeRequirementFacts } from './native-requirements.js';

export function mountGuidedWorkspace(parent, ctx, opts, { mount = mountPlayHost } = {}) {
  // Original composition: a readable fixed contract first; the workbench is created only by Design or an explicit saved-design stage entry.
  const root = h('section', { class: 'native-guided-workspace' });
  const content = h('section', { class: 'native-requirements' });
  const operating = h('div', { class: 'native-guided-operating', hidden: true });
  let mounted = null, dead = false, workbenchReady = false;
  const query = opts.workspaceQuery || {};
  const problem = opts.attempt?.problem || opts.problem;
  let stage = query.stage || query.step ? nativeGuideStage(query.stage || query.step)
    : query.guide ? 'requirements' : opts.attempt ? nativeStageFromStep(opts.attempt.workspaceStage || opts.attempt.step) : 'requirements';
  const nav = mountNativeStages(root, selectStage);
  const back = nativeGuideReturn(problem.id, query);
  const backLink = back ? h('a', { class: 'native-guide-return', href: back, text: 'Return to this scenario guide',
    onclick: event => { if (mounted?.controller?.saveAttempt() === false) event.preventDefault(); } }) : null;
  if (backLink) root.append(backLink);
  const nextAction = h('button', { type: 'button', class: 'sh-btn sh-btn--primary native-guided-stage-action',
    text: 'Simulate', onclick: () => selectStage('simulate') });
  const editAction = h('button', { type: 'button', class: 'sh-btn native-guided-edit-action', hidden: true,
    text: 'Edit design for next run · keep result', onclick: () => mounted?.controller?.reset() });
  const targetPreview = h('section', { class: 'native-run-target-preview', hidden: true },
    h('strong', { text: 'Fixed workload preview · targets, not observed throughput' }),
    h('p', { text: nativeRequirementFacts(problem, ctx.catalog).facts.join(' · ') }),
    h('p', { text: `Authored curve: ${(problem.traffic?.curve || 'unspecified').replaceAll('-', ' ')}. Run simulation starts the traffic day; Pause does not finish it.` }));
  root.append(content, operating); parent.append(root);

  function publish(next) {
    stage = next; root.dataset.stage = stage;
    root.classList.toggle('is-operating', !operating.hidden);
    nav.set(stage, { design: stage !== 'requirements', simulate: stage !== 'requirements', evaluate: stage !== 'requirements' });
    nextAction.hidden = stage !== 'design';
    editAction.hidden = stage !== 'design' || mounted?.controller?.state.sim.phase !== 'done';
    targetPreview.hidden = stage !== 'simulate';
    if (backLink) backLink.href = nativeGuideReturn(problem.id, { ...query, stage });
    if (mounted?.controller) mounted.controller.state.workspaceStage = stage;
    parent.dispatchEvent(new CustomEvent('sh:immersive', { bubbles: true }));
  }
  function renderRequirements() {
    renderNativeRequirements(content, problem, ctx.catalog, () => selectStage('design'));
  }
  function ensureWorkbench(requested) {
    if (!mounted) {
      mounted = mount(operating, ctx, { ...opts, inGuidedWorkspace: true, standardRequirements: true,
        onWorkspaceStage(next) {
          if (dead || !workbenchReady) return;
          if (next === 'requirements') { selectStage(next); return; }
          content.hidden = true; operating.hidden = false;
          publish(next);
        } });
      mounted.ready.then(controller => {
        if (!controller || dead) return;
        workbenchReady = true;
        if (operating.hidden) { controller.pause(); return; }
        const selected = stage;
        controller.showWorkspaceStage(selected);
        publish(selected);
      });
      operating.prepend(targetPreview); operating.append(nextAction, editAction);
    } else mounted.controller?.showWorkspaceStage(requested);
    content.hidden = true; operating.hidden = false; publish(requested);
  }
  function selectStage(next) {
    if (dead) return;
    if (next === 'requirements') {
      mounted?.controller?.pause();
      operating.hidden = true; content.hidden = false; renderRequirements(); publish(next);
    } else if (next === 'evaluate' && !mounted?.controller?.state.result && !mounted?.controller?.state.retainedResult
      && !opts.attempt?.fields?.result && !opts.attempt?.fields?.retainedResult) {
      mounted?.controller?.pause(); operating.hidden = true; content.hidden = false;
      content.replaceChildren(h('h2', { text: 'Evaluate' }),
        h('p', { text: 'No completed simulation is available. Requirements and saved work are unchanged.' }),
        h('button', { type: 'button', class: 'sh-btn', text: 'Design', onclick: () => selectStage('design') }));
      publish(next);
    } else if (next === 'simulate' && !mounted && !opts.attempt?.graph) {
      content.hidden = false; operating.hidden = true;
      content.replaceChildren(h('h2', { text: 'Simulate' }),
        h('p', { text: 'Open your design before starting a simulation. This guide link has not started or reset an attempt.' }),
        h('button', { type: 'button', class: 'sh-btn sh-btn--primary', text: 'Design', onclick: () => selectStage('design') }));
      publish(next);
    } else {
      mounted?.controller?.pause();
      ensureWorkbench(next);
    }
  }
  selectStage(stage);
  return {
    isGuidedWorkspace: true, host: root,
    get immersive() { return !operating.hidden; },
    get ready() { return mounted?.ready || Promise.resolve(null); },
    get controller() { return mounted?.controller || null; },
    prepare() { selectStage('design'); },
    destroy() { dead = true; mounted?.destroy(); root.remove(); },
  };
}
