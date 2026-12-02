import { h, clear } from './dom.js';
import { mountPlayHost } from './playhost.js';
import { createPersonalDesigns } from '../../core/personal-designs.js';
import { applyPersonalContext, operationEvidence, operationShare, personalContextDraft } from './native-designs.js';
import { scenarioControls } from './native-controls.js';
import { safeNativeBookmark } from './simulator-workspace.js';
import { mountNativeStages } from './native-stages.js';

// Legacy Designs links resolve to Examples; this view only edits an owned Free copy.
export function renderDesigns(host, ctx, route0) {
  let route = route0, play = null, active = null, fieldInputs = null, dead = false;
  let stage = 'requirements', prepare = () => {};
  const retainedRuns = new Map();
  let personal, storageError;
  try { personal = createPersonalDesigns(); personal.list(); } catch (error) { storageError = error.message; }
  const error = h('p', { class: 'workspace-mode-error', role: 'alert' });
  const body = h('div'), page = h('div', { class: 'sh-page native-designs native-personal-workspace' });
  page.append(error, body); host.append(page);
  function failed(reason) {
    error.textContent = `Workspace unchanged: ${reason.message || reason}. Keep this tab open and export your graph if local storage is blocked or full.`;
    return false;
  }
  function persist(graph) {
    if (!active) return true;
    try {
      const fields = fieldInputs ? { ...active.fieldDraft,
        ...Object.fromEntries(Object.entries(fieldInputs).map(([key, input]) => [key, input.value])) } : undefined;
      if (fields && active.fieldDraft?.context) fields.previousContext ||= active.fieldDraft.context;
      personal.save(active.id, graph, active.problem, fields);
      error.textContent = ''; return true;
    } catch (reason) { return failed(reason); }
  }
  const beforeLeave = () => !active || persist(play?.controller?.state.sim.getGraph() || active.graph);
  function unmount() { play?.destroy(); play = null; active = null; fieldInputs = null; }
  function detail(title, value) {
    return h('details', {}, h('summary', { text: title }), h('pre', { class: 'native-json', text: JSON.stringify(value, null, 2) }));
  }
  function results(output, result, problem) {
    clear(output);
    const operations = h('ul');
    for (const [id, share] of Object.entries(problem.requirements.mix || {}).filter(([, value]) => value > 0)) {
      const type = ctx.catalog.requestById.get(id);
      operations.append(h('li', { text: `${type?.name || id} · ${operationShare(share)}. ${operationEvidence(type, result.slo?.latency?.byType?.[id])}` }));
    }
    const { cost: _cost, ...checks } = result.checks || {};
    const { cost: _sloCost, ...slo } = result.slo || {};
    output.append(h('h2', { text: 'Evaluate' }), h('h3', { text: 'Summary & recommendations' }),
      h('p', { text: `Ungraded measurements · ${(result.slo?.availability?.actual * 100 || 0).toFixed(2)}% of offered requests served successfully. No Practice score or attempt was recorded.` }),
      operations, h('p', { text: 'Native teaching-model evidence is not a production guarantee or proof of real-time durability and retention.' }),
      detail('Current non-financial run evidence', { checks, slo, queues: result.queues, events: result.events, warnings: result.warnings }));
  }
  function draw() {
    unmount(); clear(body);
    try {
      if (!personal) throw new Error(storageError || 'Durable local storage unavailable.');
      active = personal.activate(route.query.copy);
    } catch (reason) {
      failed(reason);
      body.append(h('button', { class: 'sh-btn', type: 'button', text: 'Open Examples and saved experiments', onclick: () => ctx.openExamples?.() }));
      return;
    }
    const copy = active;
    const nav = mountNativeStages(body, selectStage);
    body.append(h('h1', { class: 'sh-h1', text: `${copy.problem.title} · personal experiment` }),
      h('p', { class: 'workspace-purpose', text: copy.name }),
      h('p', { class: 'workspace-purpose', text: 'Native-only personal experiment · Your separate browser-local graph and workload. Native teaching engine; not the primary Simulator canvas, no official score or automatic run.' }));
    if (copy.origin?.kind === 'practice-attempt') {
      body.append(h('p', { class: 'workspace-origin', text: 'This is your own guided graph, not a worked solution. Your guided attempt stays separate.' }));
      if (safeNativeBookmark(copy.origin.href)) body.append(h('a', { class: 'sh-btn', href: copy.origin.href, text: 'Return to intact guided attempt' }));
    }
    const editor = h('div', { class: 'native-editor' }), notice = h('section', { class: 'native-import-notice', 'aria-live': 'polite' });
    const output = h('section', { class: 'native-result', 'aria-live': 'polite' });
    const brief = h('textarea', { class: 'sh-input', rows: '3', 'aria-label': 'Personal case brief' });
    brief.value = copy.fieldDraft?.brief ?? copy.problem.brief;
    const context = h('textarea', { class: 'sh-input native-context', rows: '12', 'aria-label': 'Personal native requirements traffic and events JSON' });
    const draft = personalContextDraft(copy.problem, copy.fieldDraft?.context);
    context.value = draft.text;
    if (draft.notice) notice.append(h('p', { role: 'status', text: draft.notice }));
    fieldInputs = { brief, context };
    function invalidate(reason) {
      clear(output);
      const earlier = retainedRuns.get(copy.id);
      if (earlier) results(output, earlier.result, earlier.problem);
      output.prepend(h('p', { role: 'status', text: `No current run evidence (${reason}). Earlier results are retained, not results for these new edits.` }));
    }
    for (const input of Object.values(fieldInputs)) input.addEventListener('input', () => {
      invalidate('unapplied personal draft'); persist(play?.controller?.state.sim.getGraph() || copy.graph);
    });
    const apply = h('button', { type: 'button', class: 'sh-btn sh-btn--primary', text: 'Apply personal brief and workload',
      onclick: () => {
        let next;
        try { next = applyPersonalContext(copy.problem, { context: context.value, brief: brief.value }, ctx.catalog, { hideBudget: true }); }
        catch (reason) { error.textContent = `Personal context not applied: ${reason.message}`; return; }
        if (!beforeLeave()) return;
        try {
          personal.revise(copy.id, play?.controller?.state.sim.getGraph() || copy.graph, next, { preserveOpaqueFields: true });
          draw();
        } catch (reason) { failed(reason); }
      } });
    const controls = h('details', { class: 'workspace-free-controls' },
      h('summary', { text: 'Workload and goals' }), h('label', {}, 'Personal brief', brief),
      scenarioControls(context, null, ctx.catalog),
      h('p', { class: 'workspace-purpose', text: 'Request rates are offered peak load, not a monthly average. Origin shares describe request origins, not deployment placement. Apply changes only to this personal copy.' }),
      h('details', {}, h('summary', { text: 'Advanced non-financial case context' }), context), apply);
    body.append(h('div', { class: 'workspace-free-grid' }, editor, controls), notice, output);
    const personalCtx = { ...ctx, store: personal.scopedStore, progress: { get: () => null } };
    let mounted;
    function ensureWorkbench() {
      if (play) return;
      play = mountPlayHost(editor, personalCtx, { mode: 'personal', seed: 'practice', problem: copy.problem, graph: copy.graph,
        savePersonal: persist, onPersonalInvalidate: invalidate, onWorkspaceStage: presentStage,
        onPersonalResult: result => {
          retainedRuns.set(copy.id, { result, problem: structuredClone(copy.problem) });
          results(output, result, copy.problem); presentStage('evaluate');
        } });
      mounted = play;
      mounted.ready.then(controller => {
        if (!controller || dead || play !== mounted) return;
        const graph = controller.state.sim.getGraph();
        if (graph.nodes.length !== copy.graph.nodes.length || graph.edges.length !== copy.graph.edges.length) notice.append(h('p', { role: 'status',
          text: 'Native import normalized unsupported or duplicate reference records. Export and inspect the editable graph before interpreting a run.' }));
      });
    }
    const exportHost = h('section', { class: 'native-graph-export' });
    body.append(h('button', { class: 'sh-btn', type: 'button', text: 'Show/export current editable graph', onclick: () => {
      clear(exportHost); exportHost.append(detail('Current personal graph snapshot', play?.controller?.state.sim.getGraph() || copy.graph));
    } }), exportHost);
    const design = h('button', { type: 'button', class: 'sh-btn sh-btn--primary', text: 'Design',
      onclick: () => selectStage('design') });
    controls.append(design);
    const simulate = h('button', { type: 'button', class: 'sh-btn sh-btn--primary', text: 'Simulate',
      onclick: () => selectStage('simulate') });
    const edit = h('button', { type: 'button', class: 'sh-btn', text: 'Edit design for next run · keep result',
      onclick: () => play?.controller?.reset() });
    body.append(simulate, edit);
    function presentStage(next) {
      stage = next; page.dataset.nativeStage = next; nav.set(next);
      editor.hidden = next === 'requirements' || next === 'evaluate';
      controls.hidden = next !== 'requirements'; controls.open = true;
      output.hidden = next !== 'evaluate';
      simulate.hidden = next !== 'design';
      edit.hidden = next !== 'design' || !play?.controller || play.controller.state.sim.phase === 'build';
      exportHost.hidden = next === 'requirements';
      if (next === 'evaluate' && !retainedRuns.has(copy.id)) {
        clear(output); output.append(h('h2', { text: 'Evaluate' }),
          h('p', { text: 'No completed personal run is available. Choosing this view does not run or grade your graph.' }));
      }
    }
    function selectStage(next) {
      if (next !== 'requirements' && next !== 'evaluate') ensureWorkbench();
      if (next !== 'simulate') play?.controller?.pause();
      presentStage(next);
    }
    const earlier = retainedRuns.get(copy.id);
    if (earlier) results(output, earlier.result, earlier.problem);
    prepare = () => selectStage('design');
    selectStage(stage);
  }
  function beforeUnload(event) { if (!beforeLeave()) { event.preventDefault(); event.returnValue = ''; } }
  window.addEventListener('beforeunload', beforeUnload); draw();
  return { title: 'Simulator · Experiment freely', beforeLeave, preparePlay: () => prepare(), update(next) { route = next; draw(); },
    get play() { return play; }, destroy() { dead = true; unmount(); window.removeEventListener('beforeunload', beforeUnload); } };
}
