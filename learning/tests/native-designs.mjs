import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { problems, problemById } from '../content/problems/index.js';
import { nativeDesignIndex, variantId, designHash, copyHash, personalProblem, operationShare, applyPersonalContext, operationEvidence, personalContextInput, personalContextDraft } from '../ui/shell/native-designs.js';
import { createPersonalDesigns, PERSONAL_KEY } from '../core/personal-designs.js';
import { createCatalog } from '../sim/catalog.js';
import { createSim } from '../sim/engine.js';

const json = file => JSON.parse(fs.readFileSync(new URL('../catalog/' + file, import.meta.url)));
const catalog = createCatalog({ elements: json('elements.json'), requests: json('requests.json'), events: json('events.json'), world: json('world.json') });
const entries = await nativeDesignIndex({ problems, ensureProblem: async id => problemById.get(id) });
test('unfinished non-financial context remains editable while legacy financial drafts stay opaque', () => {
  const problem = entries[0].problem, unfinished = '{"requirements":{"peakRps":';
  assert.equal(personalContextDraft(problem, unfinished).text, unfinished);
  assert.equal(personalContextDraft(problem, '{}').text, '{}');
  const financial = personalContextDraft(problem, '{"requirements":{"budgetPerMonth":');
  assert.ok(financial.notice);
  assert.equal(Object.hasOwn(JSON.parse(financial.text).requirements, 'budgetPerMonth'), false);
  const valid = JSON.stringify({ requirements: { peakRps: 1234, budgetPerMonth: 99 }, goal: { metric: 'cost' } });
  assert.deepEqual(JSON.parse(personalContextDraft(problem, valid).text), { requirements: { peakRps: 1234 } });
});
test('organized personal edits hide financial fields and preserve opaque billing drafts', () => {
  const entry = entries[0], problem = personalProblem(entry.problem);
  const input = personalContextInput(problem, { hideBudget: true });
  assert.equal(Object.hasOwn(input.requirements, 'budgetPerMonth'), false);
  input.requirements.peakRps = 1234;
  const applied = applyPersonalContext(problem, { context: JSON.stringify(input), brief: 'Own workload' }, catalog, { hideBudget: true });
  assert.equal(applied.requirements.budgetPerMonth, problem.requirements.budgetPerMonth);
  assert.equal(applied.requirements.peakRps, 1234);
  assert.throws(() => applyPersonalContext(problem, { context: JSON.stringify({ ...input, requirements: { ...input.requirements, budgetPerMonth: 1 } }), brief: 'Own' }, catalog, { hideBudget: true }), /not editable/);
  const personal = createPersonalDesigns(storage(), () => 'retained-billing');
  const copy = personal.create(entry, problem);
  const oldContext = JSON.stringify({ ...personalContextInput(problem), requirements: { ...problem.requirements, budgetPerMonth: 999 } });
  personal.save(copy.id, copy.graph, problem, { budget: '999', quote: '{saved quote}', quoteScope: 'Saved authored hosts', context: oldContext });
  personal.revise(copy.id, copy.graph, applied, { preserveOpaqueFields: true });
  const retained = personal.get(copy.id).fieldDraft;
  assert.equal(retained.budget, '999'); assert.equal(retained.quote, '{saved quote}');
  assert.equal(retained.quoteScope, 'Saved authored hosts');
  assert.equal(retained.previousContext, oldContext);
});
function storage() {
  const data = new Map([['hotpath.v1.progress', '{"existing":"unchanged"}'],
    ['hotpath.v1.draft.sandbox.sandbox', '{"graph":{"nodes":["unsaved"]}}'],
    ['hotpath.v1.gates', '{"url-shortener":{"checkpoint":true}}']]);
  return { data, fail: false, getItem: key => data.get(key) ?? null,
    setItem(key, value) { if (this.fail) throw new Error('QuotaExceededError'); data.set(key, value); } };
}

test('all 82 canonical cases / 93 uniquely named variants load through native graph APIs', () => {
  assert.equal(problems.length, 82);
  assert.equal(entries.length, 93);
  assert.equal(new Set(entries.map(e => e.caseId)).size, 82);
  assert.equal(new Set(entries.map(e => `${e.caseId}:${e.variantId}`)).size, 93);
  assert.deepEqual([1, 2, 3].map(n => problems.filter(p => p.editorial.designs.length === n).length), [72, 9, 1]);
  for (const entry of entries) {
    assert.ok(entry.design.expect && entry.design.graph.nodes.length && entry.design.graph.edges.length, entry.caseId);
    assert.equal(variantId(entry.design), entry.variantId);
    const hash = designHash(entry), q = new URLSearchParams(hash.split('?')[1]);
    assert.equal(q.get('example'), entry.caseId);
    assert.equal(q.get('variant'), entry.variantId);
    const sim = createSim({ catalog, problem: personalProblem(entry.problem), mode: 'personal', seed: 'practice' });
    sim.loadGraph(entry.design.graph);
    const graph = sim.getGraph();
    assert.equal(graph.nodes.length, new Set(entry.design.graph.nodes.map(n => n.ref || n.id)).size, entry.caseId + ':' + entry.variantId);
    assert.equal(graph.edges.length, entry.design.graph.edges.length, entry.caseId + ':' + entry.variantId);
    assert.deepEqual(sim.problem.requirements.mix, createSim({ catalog, problem: entry.problem }).problem.requirements.mix);
    const copy = personalProblem(entry.problem);
    const applied = applyPersonalContext(copy, { brief: copy.brief, budget: String(copy.requirements.budgetPerMonth),
      context: JSON.stringify({ requirements: copy.requirements, traffic: copy.traffic, events: copy.events }) }, catalog);
    assert.deepEqual(applied.requirements, entry.problem.requirements, `${entry.caseId}: case-specific defaults survive editable context`);
  }
});

test('personal workload/goals retain tiny shares, independent p99/deadlines and case contracts without canonical mutation', () => {
  const original = JSON.stringify(entries[0].problem), problem = personalProblem(entries[0].problem);
  const context = { requirements: { ...problem.requirements, peakRps: 123, mix: { read: 0.999999, write: 0.000001 },
    latencyP99Ms: { read: 11, write: 900 }, queueDeadlineSec: { read: 17, write: 42 },
    privateReads: 0.6, readYourWrites: true, retentionDays: 14, compliance: ['encryption'] }, traffic: problem.traffic, events: problem.events };
  const fields = { brief: 'Authored personal workload', budget: '1234', context: JSON.stringify(context) };
  const applied = applyPersonalContext(problem, fields, catalog);
  assert.deepEqual(applied.requirements, { ...context.requirements, budgetPerMonth: 1234 });
  assert.equal(applied.brief, fields.brief);
  assert.equal(JSON.stringify(entries[0].problem), original);
  assert.equal(applied.editorial, undefined);
  for (const invalid of [{ mix: { read: 0 } }, { latencyP99Ms: { read: -1 } }, { queueDeadlineSec: { read: 0 } }, { privateReads: 2 }]) {
    assert.throws(() => applyPersonalContext(problem, { ...fields, context: JSON.stringify({ ...context,
      requirements: { ...context.requirements, ...invalid } }) }, catalog));
  }
});

test('personal context rejects malformed runtime shapes before replacing applied data and explicitly normalises shares', () => {
  const original = JSON.stringify(problems), problem = personalProblem(entries[0].problem);
  const context = { requirements: problem.requirements, traffic: problem.traffic, events: problem.events };
  const fields = input => ({ brief: problem.brief, budget: '1234', context: JSON.stringify(input) });
  const invalid = [
    () => [], p => { p.requirements = []; }, p => { p.requirements.mix = []; },
    p => { p.requirements.mix = { read: 1, attack: 1 }; },
    p => { p.requirements.latencyP99Ms = []; }, p => { p.requirements.latencyP99Ms = { invented: 1 }; },
    p => { p.requirements.queueDeadlineSec = null; }, p => { p.requirements.queueDeadlineSec = { invented: 1 }; },
    p => { p.requirements.notes = 'not an array'; }, p => { p.requirements.notes = [1]; },
    p => { p.requirements.userRegions = []; }, p => { p.requirements.userRegions = null; },
    p => { p.requirements.userRegions = { us: 0 }; }, p => { p.requirements.userRegions = { invented: 1 }; },
    p => { p.requirements.privateReads = '0.8'; }, p => { p.requirements.readYourWrites = 'true'; },
    p => { p.requirements.storageTb = '1'; }, p => { p.requirements.retentionDays = null; },
    p => { p.traffic = []; }, p => { p.traffic.sources = []; }, p => { p.traffic.params = []; },
    p => { p.traffic.curve = 'invented'; }, p => { p.traffic.params = { dropAt: '24:60' }; },
    p => { p.traffic.sourceTypes = { source: ['invented'] }; },
    p => { p.events = [null]; }, p => { p.events = [{ id: 'invented', at: '10:00' }]; },
    p => { p.events[0].at = '25:00'; }, p => { p.events[0].params = { durationSec: '60' }; },
    p => { p.goal = []; }, p => { p.goal = { metric: 'p99', threshold: '30' }; },
  ];
  for (const mutate of invalid) {
    const input = structuredClone(context), replacement = mutate(input);
    assert.throws(() => applyPersonalContext(problem, fields(replacement ?? input), catalog));
  }
  const input = structuredClone(context);
  input.requirements.mix = { read: 90, write: 10, upload: 0.000001 };
  input.requirements.userRegions = { us: 2, eu: 1 };
  input.requirements.authoredMetadata = { privateReads: 'not measured' };
  input.authoredContextMetadata = { keep: true };
  const applied = applyPersonalContext(problem, fields(input), catalog);
  assert.ok(applied.requirements.mix.upload > 0);
  assert.ok(Math.abs(Object.values(applied.requirements.mix).reduce((a, b) => a + b, 0) - 1) < 1e-12);
  assert.equal(applied.requirements.userRegions.us, 2 / 3);
  const sim = createSim({ catalog, problem: applied, mode: 'personal' });
  for (const id of Object.keys(applied.requirements.mix)) assert.ok(Math.abs(applied.requirements.mix[id] - sim.problem.requirements.mix[id]) < 1e-12);
  assert.deepEqual(applied.authoredContextMetadata, input.authoredContextMetadata);
  assert.deepEqual(personalContextInput(applied).authoredContextMetadata, input.authoredContextMetadata, 'advanced JSON can reopen unknown top-level metadata');
  assert.deepEqual(applied.requirements.authoredMetadata, input.requirements.authoredMetadata);
  assert.equal(JSON.stringify(problems), original);
});

test('uneven native load reports successful-volume weighting rather than elapsed time or a daywide percentile', () => {
  const world = json('world.json');
  world.curves.uneven = Array.from({ length: 24 }, (_, hour) => hour < 12 ? 0.01 : 1);
  const varied = createCatalog({ elements: json('elements.json'), requests: json('requests.json'), events: json('events.json'), world });
  const problem = personalProblem(entries[0].problem);
  Object.assign(problem.requirements, { mix: { read: 1 }, peakRps: 1000, latencyP99Ms: { default: 100 }, userRegions: { us: 1 } });
  problem.traffic = { curve: 'uneven', sources: { 'web-browser': 1 } }; problem.events = [];
  const sim = createSim({ catalog: varied, problem, mode: 'personal' });
  sim.loadGraph({ nodes: [{ ref: 'src', type: 'web-browser', x: 0, y: 0 },
    { ref: 'vm', type: 'vm-fleet', x: 100, y: 0, units: 1 }, { ref: 'db', type: 'kv-store', x: 200, y: 0, units: 1 }],
    edges: [['src', 'vm'], ['vm', 'db']] });
  sim.start();
  let weight = 0, weightedP99 = 0, goodVolume = 0, sampledIntervals = 0, goodIntervals = 0;
  for (let i = 0; i < 8640; i++) {
    sim.advance(10000);
    const state = sim.state(), w = (state.traffic.byType.read?.success || 0) * 10;
    if (!(w > 0)) continue;
    const p99 = state.slo.latency.p99Ms;
    weight += w; weightedP99 += p99 * w; sampledIntervals++;
    if (p99 <= 100) { goodVolume += w; goodIntervals++; }
  }
  const measured = sim.result().slo.latency.byType.read;
  assert.ok(measured.measured);
  assert.ok(Math.abs(measured.p99Ms - weightedP99 / weight) <= 1);
  assert.ok(Math.abs(measured.shareOk - goodVolume / weight) < 0.002);
  assert.ok(goodIntervals / sampledIntervals - measured.shareOk > 0.3, 'served-volume share is very different from elapsed-time share');
  const text = operationEvidence(varied.requestById.get('read'), measured);
  assert.match(text, /weighted mean of lane interval p99s/);
  assert.match(text, /not a daywide request percentile/);
  assert.match(text, /of served-successful volume/);
  assert.doesNotMatch(text, /measured time/);
});

test('zero served interactive samples are inconclusive, while noninteractive latency remains unsupported', () => {
  const problem = personalProblem(entries[0].problem);
  problem.requirements.peakRps = 0; problem.requirements.mix = { read: 1 }; problem.events = [];
  const sim = createSim({ catalog, problem, mode: 'personal' });
  sim.loadGraph(entries[0].design.graph); sim.start(); sim.advance(86400000);
  assert.equal(sim.result().slo.latency.byType.read, undefined, 'zero offered traffic has no latency record');
  problem.requirements.peakRps = 1;
  const unserved = createSim({ catalog, problem, mode: 'personal' });
  unserved.loadGraph({ nodes: [{ ref: 'src', type: 'web-browser', x: 0, y: 0 }], edges: [] });
  unserved.start(); unserved.advance(86400000);
  const measured = unserved.result().slo.latency.byType.read;
  assert.equal(measured.measured, false);
  assert.equal(measured.shareOk, 1, 'native default must not be presented as a measured pass');
  assert.match(operationEvidence(catalog.requestById.get('read'), measured), /Inconclusive: no served interactive latency samples/);
  const noninteractive = catalog.requests.find(type => !type.interactive);
  assert.match(operationEvidence(noninteractive, measured), /unsupported for this non-interactive operation/);
});

test('personal copies, graph edits and context backups do not mutate canonical content or Practice/Sandbox storage', () => {
  const local = storage(), originalKeys = [...local.data], original = JSON.stringify(problems);
  let id = 0;
  const personal = createPersonalDesigns(local, () => `copy-${++id}`);
  const first = personal.create(entries[0], personalProblem(entries[0].problem));
  assert.equal(copyHash(first.id), '#/simulator/free/copy-1');
  assert.equal(first.graph.nodes.some(n => n.locked), false, 'personal graphs are editable');
  first.graph.nodes[0].x += 80;
  personal.save(first.id, first.graph, first.problem);
  const second = personal.create(entries[1], personalProblem(entries[1].problem));
  assert.deepEqual(personal.backups()[0].copy.graph, first.graph, 'previous unsaved workspace is preserved');
  personal.activate(first.id);
  assert.equal(personal.backups()[1].copy.id, second.id);
  const edited = { ...first.problem, brief: 'My own experiment', requirements: { ...first.problem.requirements, budgetPerMonth: 123 } };
  personal.revise(first.id, first.graph, edited);
  assert.equal(personal.get(first.id).problem.brief, 'My own experiment');
  assert.equal(personal.backups().at(-1).copy.problem.brief, first.problem.brief);
  personal.save(first.id, first.graph, edited, { brief: 'Unapplied brief', budget: '999', context: '{unfinished' });
  assert.equal(personal.get(first.id).fieldDraft.context, '{unfinished');
  assert.equal(personal.get(first.id).problem.brief, 'My own experiment', 'unapplied form drafts do not change runtime context');
  personal.scopedStore.set('gates', { personal: true });
  personal.backupWorkspace({ mode: 'sandbox', graph: { nodes: [{ id: 'fresh-unsaved' }], edges: [] } });
  assert.equal(personal.backups().at(-1).workspace.graph.nodes[0].id, 'fresh-unsaved');
  for (const [key, value] of originalKeys) assert.equal(local.getItem(key), value);
  assert.equal(JSON.stringify(problems), original);
  assert.equal(first.problem.editorial, undefined);
  assert.equal(first.problem.correctness, undefined);
  assert.equal(first.problem.twist, undefined);
});

test('quota, blocked and corrupt storage refuse copy replacement with originals retained', () => {
  let id = 0;
  const local = storage(), personal = createPersonalDesigns(local, () => `saved-${++id}`);
  const first = personal.create(entries[0], personalProblem(entries[0].problem));
  const raw = local.getItem(PERSONAL_KEY);
  local.fail = true;
  assert.throws(() => personal.create(entries[1], personalProblem(entries[1].problem)), /Quota/);
  assert.throws(() => personal.activate(first.id), /Quota/);
  assert.throws(() => personal.save(first.id, { nodes: [], edges: [] }), /Quota/);
  assert.equal(local.getItem(PERSONAL_KEY), raw);
  assert.equal(personal.get(first.id).graph.nodes.length, first.graph.nodes.length);
  const blocked = createPersonalDesigns({ getItem() { throw new Error('SecurityError'); } });
  assert.throws(() => blocked.create(entries[0], first.problem), /SecurityError/);
  local.data.set(PERSONAL_KEY, '{broken');
  assert.throws(() => personal.create(entries[0], first.problem));
  assert.equal(local.getItem(PERSONAL_KEY), '{broken');
});

test('tiny positive shares survive native context and personal mode runs a finite real trial', () => {
  assert.equal(operationShare(0.000001), '0.0001%');
  const problem = personalProblem(entries[0].problem);
  problem.requirements.mix = { read: 0.999999, write: 0.000001 };
  const sim = createSim({ catalog, problem, mode: 'personal', seed: 'practice' });
  sim.loadGraph(entries[0].design.graph);
  assert.ok(sim.problem.requirements.mix.write > 0);
  sim.start(); sim.advance(86400000);
  assert.equal(sim.phase, 'done');
  assert.equal(sim.result().mode, 'personal');
  assert.ok(sim.result().slo && sim.result().graph.nodes.length);
  assert.equal(sim.result().learning, undefined);
});
