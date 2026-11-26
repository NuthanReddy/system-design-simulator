import { h, clear } from './dom.js';
import { mountPlayHost } from './playhost.js';
import { createPersonalDesigns, MAX_PERSONAL_BACKUPS } from '../../core/personal-designs.js';
import { nativeDesignIndex, designHash, copyHash, personalProblem, operationShare, applyPersonalContext, operationEvidence, personalContextInput } from './native-designs.js';
import { createReqCard } from '../play/req-card.js';
import { latencyTarget, queueLimitFor } from '../../sim/engine.js';
import { referencePreview } from '../play/editorial.js';
import { scenarioControls, billingControls, validBillingDraft } from './native-controls.js';

export function renderDesigns(host, ctx, route0) {
  let route = route0, entries = null, play = null, active = null, dead = false, generation = 0;
  let personal;
  let fieldInputs = null;
  let storageError = '';
  try { personal = createPersonalDesigns(); personal.list(); }
  catch (e) { storageError = e.message; }
  const acknowledged = new Set();
  const error = h('p', { class: 'sh-muted', role: 'alert' });
  const page = h('div', { class: 'sh-page native-designs' });
  const body = h('div');
  page.append(h('h1', { class: 'sh-h1', text: 'Use-case designs · native learning' }),
    h('p', { text: 'Worked solutions from the native learning cases. These personal trials use the native simulator, not the event-engine or chaos workbench. Practice attempts, scoring, locks and Sandbox drafts stay separate.' }),
    h('p', { text: 'Native cost estimates and scores are illustrative teaching models, not retail cloud quotes or complete cloud bills.' }),
    error, body);
  host.append(page);

  function failed(e) {
    error.textContent = `Personal workspace not replaced: ${e.message || e}. Keep this tab open and export your graph; storage may be blocked or full.`;
    return false;
  }
  function persist(graph) {
    if (!active) return true;
    try {
      const fieldDraft = fieldInputs ? Object.fromEntries(Object.entries(fieldInputs).map(([key, input]) => [key, input.value])) : undefined;
      personal.save(active.id, graph, active.problem, fieldDraft);
      error.textContent = ''; return true;
    }
    catch (e) { return failed(e); }
  }
  function beforeLeave() {
    return !active || persist(play?.controller?.state.sim.getGraph() || active.graph);
  }
  function unmount() {
    if (play) play.destroy();
    play = null; active = null; fieldInputs = null;
  }
  function link(text, href) { return h('a', { class: 'sh-btn', text, href }); }
  function detail(title, text) {
    return h('details', {}, h('summary', { text: title }), h('pre', { class: 'native-json', text }));
  }
  function caseClarifications(problem, referenceGraph) {
    const minimum = problem?.requirements?.retentionDays;
    const retention = (referenceGraph?.nodes || []).filter(n => n.knobs?.retentionDays != null);
    return h('details', { class: 'native-case-clarifications' },
      h('summary', { text: 'Canonical case clarifications — authored reference contract' }),
      h('p', { text: 'These questions and answers are the canonical authored case contract, not measured run proof. They are not automatically synchronised with your personal workload, goals or graph edits.' }),
      h('p', { text: minimum == null
        ? 'Canonical scored retention minimum: not specified in requirements.retentionDays. Raw full-detail retention answers and graph retention knobs do not create a scored minimum or prove retention.'
        : `Canonical scored retention minimum: ${minimum} days in requirements.retentionDays. Raw contract text and graph retention knobs remain separate from measured retention proof and from any custom personal goals.` }),
      retention.length ? h('ul', {}, retention.map(node => h('li', { text:
        `Canonical raw graph retention: ${node.ref || node.id} (${node.type}) = ${node.knobs.retentionDays} days. ` +
        (ctx.catalog.knobs.retentionDays.options.includes(node.knobs.retentionDays)
          ? 'A configured reference value, not measured retention proof.'
          : 'Unsupported native retention option; import may normalise or drop this setting. This raw reference is not evidence that the runtime retains data for this duration.') }))) : null,
      h('dl', {}, (problem?.clarify || []).map(item => [
        h('dt', { text: item.q }), h('dd', { text: item.a }),
      ])));
  }

  function drawList() {
    const query = h('input', { class: 'sh-input', type: 'search', placeholder: 'Search cases, industries or variants', 'aria-label': 'Search native designs' });
    const count = h('p', { class: 'sh-muted' });
    const list = h('div', { class: 'native-design-grid' });
    function filter() {
      const needle = query.value.trim().toLowerCase();
      clear(list);
      const found = entries.filter(e => `${e.problem.title} ${e.problem.group} ${e.design.name}`.toLowerCase().includes(needle));
      count.textContent = `${new Set(entries.map(e => e.caseId)).size} cases · ${entries.length} variants; showing ${found.length}.`;
      for (const entry of found) {
        list.append(h('article', { class: 'native-design-card' },
          h('h2', { text: entry.problem.title }), h('p', { class: 'sh-muted', text: `${entry.problem.group} · ${entry.problem.difficulty}` }),
          h('p', { text: entry.design.name }), link('Inspect worked solution', designHash(entry))));
      }
    }
    query.addEventListener('input', filter);
    body.append(query, count, list);
    filter();
    const copies = h('section', {}, h('h2', { text: 'Your personal copies' }),
      h('p', { class: 'sh-muted', text: `Automatic backups keep the latest ${MAX_PERSONAL_BACKUPS} distinct workspace snapshots; the oldest are replaced. Export important older work separately.` }));
    try {
      for (const copy of personal?.list() || []) copies.append(h('p', {}, link(`${copy.problem.title} · ${copy.name}`, copyHash(copy.id))));
      for (const [i, saved] of (personal?.backups() || []).entries()) {
        const workspace = saved.copy || saved.workspace;
        copies.append(detail(`Workspace backup ${i + 1} · ${workspace.problem?.title || workspace.title || workspace.mode}`, JSON.stringify(workspace, null, 2)));
      }
    } catch (e) { failed(e); }
    body.append(copies);
  }

  function inspect(entry) {
    body.append(link('All native designs', '#/designs'), h('h2', { text: `${entry.problem.title} · ${entry.design.name}` }));
    const key = entry.caseId + ':' + entry.variantId;
    if (!acknowledged.has(key)) {
      body.append(h('p', { text: 'This is a worked solution/spoiler. Viewing it here does not unlock the official Practice editorial or count as an attempt. Practice still requires its own finished day and trusted learning evidence.' }),
        h('button', { type: 'button', class: 'sh-btn sh-btn--primary', text: 'I acknowledge the spoiler — inspect solution',
          onclick: () => { acknowledged.add(key); draw(); } }));
      return;
    }
    body.append(h('p', { text: entry.design.why || '' }), caseClarifications(entry.problem, entry.design.graph));
    const reqHost = h('div', { class: 'native-requirements' });
    body.append(reqHost);
    createReqCard(reqHost, { catalog: ctx.catalog, problem: entry.problem });
    body.append(h('section', { class: 'native-reference' }, h('h3', { text: 'Authored reference architecture — read-only' }),
      h('p', { text: 'Canonical diagram and native settings, not your measured run. Import may normalise unsupported reference data; edit only a separate personal copy.' }),
      entry.design.expect?.passed === false ? h('p', { role: 'status', text: 'This authored reference expect is nonpassing. It is not a passing solution claim or evidence from your personal run.' }) : null,
      referencePreview(entry.design, ctx.catalog, entry.problem.requirements.homeRegion)));
    body.append(detail('Inspect canonical graph (reference, not a personal run)', JSON.stringify(entry.design.graph, null, 2)),
      detail('Canonical editorial expect — reference metadata, NOT user-run evidence', JSON.stringify(entry.design.expect, null, 2)));
    const button = h('button', { type: 'button', class: 'sh-btn sh-btn--primary', text: 'Create editable personal copy',
      onclick: () => {
        try {
          if (!personal) throw new Error(storageError || 'Durable local storage unavailable.');
          const copy = personal.create(entry, personalProblem(entry.problem));
          ctx.router.go(copyHash(copy.id));
        } catch (e) { failed(e); }
      } });
    body.append(button, h('p', { class: 'sh-muted', text: 'A new local copy is created on every explicit copy action. Existing personal work is backed up atomically; no canonical graph, result or unlock is changed. Copy links reopen only on the browser holding that copy.' }));
  }

  function results(host, result, problem) {
    clear(host);
    host.append(h('h2', { text: 'Your native personal trial' }),
      h('p', { text: `Illustrative score ${result.score.total}/1000 · modeled availability ${operationShare(result.slo.availability.actual)} · illustrative monthly cost $${result.slo.cost.perMonth}. Not an official graded attempt or cloud quote.` }));
    const rows = h('ul');
    for (const [id, share] of Object.entries(problem.requirements.mix).filter(([, share]) => share > 0)) {
      const type = ctx.catalog.requestById.get(id);
      const measured = result.slo.latency.byType[id];
      const target = type?.interactive ? `p99 target ${latencyTarget(problem.requirements.latencyP99Ms, type)} ms` : 'non-interactive operation';
      rows.append(h('li', { text: `${type?.name || id} · ${operationShare(share)} · ${target} · waiting deadline ${queueLimitFor(problem.requirements, type)} s. ${operationEvidence(type, measured)}` }));
    }
    host.append(rows, h('p', { text: 'Native ledger counters and connected proof/retention checks are model evidence only. Private-read isolation, real freshness guarantees, durable recovery, business correctness and retention over real time remain unsupported as end-to-end proofs; a zero failure counter is not proof they were exercised.' }),
      detail('Actual native run output (separate from canonical expect)', JSON.stringify({ checks: result.checks, slo: result.slo, queues: result.queues, events: result.events, warnings: result.warnings }, null, 2)));
  }

  function workspace(id) {
    try {
      if (!personal) throw new Error(storageError || 'Durable local storage unavailable.');
      active = personal.activate(id);
    } catch (e) { failed(e); body.append(link('All native designs', '#/designs')); return; }
    body.append(link('All native designs / backups', '#/designs'),
      h('h2', { text: `${active.problem.title} · ${active.name} · personal copy` }),
      h('p', { text: 'Edit the populated graph, then Run the native case day. Reset returns to editing. Nothing here registers a Practice attempt, score, result or unlock.' }),
      h('p', { class: 'sh-muted', text: 'Sizing: select native components to edit units, tiers, zones and available capacity/autoscaling knobs. These are simulator settings, not authored physical cloud hosts. Three-cloud retail estimates below stay suppressed until you explicitly author host quantities, monthly billable hours and usage assumptions.' }));
    const copy = active;
    const reference = entries.find(entry => entry.caseId === copy.caseId && entry.variantId === copy.variantId);
    body.append(caseClarifications(ctx.content.problemById.get(copy.caseId), reference?.design.graph));
    const brief = h('textarea', { class: 'sh-input', rows: '3', 'aria-label': 'Personal case brief' });
    brief.value = copy.fieldDraft?.brief ?? copy.problem.brief;
    const budget = h('input', { class: 'sh-input', type: 'number', min: '0', step: 'any', 'aria-label': 'Personal illustrative monthly budget' });
    budget.value = copy.fieldDraft?.budget ?? copy.problem.requirements.budgetPerMonth;
    const context = h('textarea', { class: 'sh-input native-context', rows: '12', 'aria-label': 'Personal native requirements traffic and events JSON' });
    context.value = copy.fieldDraft?.context ?? JSON.stringify(personalContextInput(copy.problem), null, 2);
    if (copy.fieldDraft?.budget != null) {
      try { const draft = JSON.parse(context.value); draft.requirements.budgetPerMonth = budget.value === '' ? null : Number(budget.value); context.value = JSON.stringify(draft, null, 2); } catch {}
    }
    const output = h('section', { class: 'native-result', 'aria-live': 'polite' });
    const importNotice = h('section', { class: 'native-import-notice', 'aria-live': 'polite' });
    const graphExport = h('section', { class: 'native-graph-export' });
    function invalidate(reason) {
      clear(output);
      output.append(h('p', { role: 'status', text: `No current personal run evidence (${reason}). Run the applied graph/context again; earlier results are stale.` }));
    }
    fieldInputs = { brief, budget, context };
    for (const input of Object.values(fieldInputs)) input.addEventListener('input', () => {
      invalidate('unapplied personal context draft');
      persist(play?.controller?.state.sim.getGraph() || copy.graph);
    });
    const saveContext = h('button', { type: 'button', class: 'sh-btn', text: 'Apply personal brief / budget / case context',
      onclick: () => {
        let next;
        try { next = applyPersonalContext(copy.problem, { context: context.value, budget: budget.value, brief: brief.value }, ctx.catalog); }
        catch (e) { error.textContent = `Personal case context not applied: ${e.message}`; return; }
        if (!beforeLeave()) return;
        try {
          const graph = play?.controller?.state.sim.getGraph() || copy.graph;
          personal.revise(copy.id, graph, next);
          active.problem = next;
          fieldInputs = null;
          draw();
        } catch (e) { failed(e); }
      } });
    body.append(h('label', {}, 'Personal brief', brief), h('label', {}, 'Illustrative budget ($/month)', budget),
      scenarioControls(context, budget, ctx.catalog),
      h('p', { class: 'sh-muted', text: 'Availability, privateReads, readYourWrites, compliance and retentionDays retain this case’s own defaults in advanced JSON. Budget and common controls stay synchronised with that JSON. Valid applied operation, region and source shares are explicitly normalised to 1; invalid settings do not replace the applied personal context. Changes affect only this copy.' }),
      h('details', {}, h('summary', { text: 'Edit full native case context (requirements, operation mix/goals, traffic, events)' }), context),
      saveContext);
    const editor = h('div', { class: 'native-editor' });
    body.append(editor, importNotice, output, graphExport);
    const personalCtx = { ...ctx, store: personal.scopedStore, progress: { get: () => null } };
    play = mountPlayHost(editor, personalCtx, { mode: 'personal', seed: 'practice', problem: copy.problem, graph: copy.graph,
      savePersonal: persist, onPersonalInvalidate: invalidate, onPersonalResult: result => results(output, result, copy.problem) });
    const mounted = play;
    mounted.ready.then(controller => {
      if (!controller || play !== mounted) return;
      const graph = controller.state.sim.getGraph();
      if (graph.nodes.length !== copy.graph.nodes.length || graph.edges.length !== copy.graph.edges.length) {
        importNotice.append(h('p', { role: 'status', text: `Native import normalized this reference: ${copy.graph.nodes.length} node records / ${copy.graph.edges.length} connections became ${graph.nodes.length} distinct nodes / ${graph.edges.length} supported connections. Duplicate IDs and unsupported connections are not extra exercised components. Inspect the exported graph before interpreting the run.` }));
      }
    });
    body.append(h('button', { type: 'button', class: 'sh-btn', text: 'Show/export current editable graph',
      onclick: () => {
        const graph = play?.controller?.state.sim.getGraph() || copy.graph;
        clear(graphExport);
        graphExport.append(h('p', { class: 'sh-muted', text: 'Graph snapshot from this export action. Use Show/export again after later edits to refresh it.' }),
          detail('Personal graph snapshot — copy this JSON to export', JSON.stringify(graph, null, 2)));
      } }));
    const quote = h('textarea', { class: 'sh-input native-context', rows: '8', 'aria-label': 'Authored physical host and monthly usage JSON' });
    quote.value = copy.fieldDraft?.quote ?? '';
    const quoteScope = h('input', { class: 'sh-input', type: 'text', 'aria-label': 'Authored billable VM host scope' });
    quoteScope.value = copy.fieldDraft?.quoteScope ?? '';
    Object.assign(fieldInputs, { quote, quoteScope });
    const ack = h('input', { type: 'checkbox', 'aria-label': 'I explicitly authored these physical billing assumptions' });
    const quoteOutput = h('section', { class: 'native-cloud-quote-results', 'aria-live': 'polite' });
    let quoteRevision = 0;
    const quoteButton = h('button', { type: 'button', class: 'sh-btn', text: 'Estimate authored hosts — partial three-cloud quote', disabled: true,
      onclick: async () => {
        const revision = quoteRevision, text = quote.value, scope = quoteScope.value;
        const current = () => active?.id === copy.id && revision === quoteRevision && ack.checked;
        if (!ack.checked || !validBillingDraft(text) || !scope.trim()) return;
        try {
          const input = JSON.parse(text);
          const { quoteAuthoredHosts } = await import('./native-cloud-costs.js');
          const estimates = quoteAuthoredHosts({ authored: true, scope, input });
          if (!current()) return;
          clear(quoteOutput);
          quoteOutput.append(h('p', { text: `Authored host scope: ${scope}. Retail snapshot only; not a native simulation result or a full deployment bill. No peak-RPS-to-month conversion was performed.` }));
          for (const estimate of estimates) {
            quoteOutput.append(h('article', { class: 'native-cloud-provider' },
              h('h3', { text: `${estimate.provider} · ${estimate.date} · always partial` }),
              h('p', { text: `Priced subtotal $${estimate.pricedSubtotal.toFixed(2)} / authored budget $${estimate.budgetUsd}. This subtotal does not establish full-budget fit.` }),
              h('p', { text: estimate.nonEquivalence }),
              h('ul', {}, estimate.items.map(item => h('li', {},
                `${item.name} · ${item.sku} · ${item.region}: ${item.quantity} ${item.unit} × $${item.unitPrice} = $${item.subtotal.toFixed(2)}. `,
                h('a', { href: item.source, target: '_blank', rel: 'noopener noreferrer', text: 'Rate source' })))),
              h('h4', { text: 'Unpriced / excluded coverage' }),
              h('ul', {}, estimate.unpricedItems.map(item => h('li', { text: `${item.name}: ${item.reason}` })))));
          }
        } catch (e) {
          if (!current()) return;
          clear(quoteOutput);
          quoteOutput.append(h('p', { role: 'alert', text: `No retail quote produced: ${e.message}. Retail quoting requires the compiled app and valid explicitly authored quantities.` }));
        }
      } });
    function quoteChanged() {
      quoteRevision++;
      clear(quoteOutput);
      quoteButton.disabled = !ack.checked || !validBillingDraft(quote.value) || !quoteScope.value.trim();
      persist(play?.controller?.state.sim.getGraph() || copy.graph);
    }
    for (const input of [quote, quoteScope, ack]) input.addEventListener('input', quoteChanged);
    body.append(h('details', {}, h('summary', { text: 'Optional authored physical hosts · partial retail estimates' }),
      h('p', { text: 'Start empty: no default host count, hours, disk or monthly usage is taken from this native graph. Supply JSON with instances (safe integer billable VM hosts), instanceHoursPerMonth, diskGiBPerInstance and budgetUsd; optionally azure/aws/gcp usage and unpricedRequests. Provider regions/SKUs are the shared snapshot’s comparisons, not a claimed native topology mapping. Database, cache, control plane, pods, sidecars, telemetry and other unspecified meters remain unpriced or excluded.' }),
      h('label', {}, 'Describe which physical hosts you are pricing', quoteScope),
      billingControls(quote),
      h('details', {}, h('summary', { text: 'Advanced provider usage and billing JSON' }), h('label', {}, 'Explicit monthly billing input JSON', quote)),
      h('label', {}, ack, ' I authored these physical hosts and monthly quantities; they are not logical component counts or extrapolated peak traffic.'),
      quoteButton, quoteOutput));
  }

  function draw() {
    unmount(); clear(body);
    if (!entries) { body.append(h('p', { role: 'status', text: 'Loading all native cases…' })); return; }
    if (route.query.copy) { workspace(route.query.copy); return; }
    if (route.query.case || route.query.variant) {
      const entry = entries.find(e => e.caseId === route.query.case && e.variantId === route.query.variant);
      if (!entry) { body.append(h('p', { text: 'Unknown native case/variant selection.' }), link('All native designs', '#/designs')); return; }
      inspect(entry);
    } else drawList();
  }
  function beforeUnload(e) { if (!beforeLeave()) { e.preventDefault(); e.returnValue = ''; } }
  window.addEventListener('beforeunload', beforeUnload);
  draw();
  const mine = ++generation;
  nativeDesignIndex(ctx.content).then(index => {
    if (!dead && generation === mine) { entries = index; draw(); }
  }).catch(e => { if (!dead) { error.textContent = `Native cases could not load: ${e.message}`; } });
  return {
    title: 'Use-case designs',
    beforeLeave,
    update(next) { route = next; draw(); },
    get play() { return play; },
    destroy() { dead = true; generation++; unmount(); window.removeEventListener('beforeunload', beforeUnload); },
  };
}
