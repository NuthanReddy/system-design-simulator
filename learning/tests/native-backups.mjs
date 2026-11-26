import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPersonalDesigns, MAX_PERSONAL_BACKUPS, PERSONAL_KEY } from '../core/personal-designs.js';

function storage() {
  const values = new Map();
  return {
    values,
    fail: false,
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) {
      if (this.fail) throw new Error('QuotaExceededError');
      values.set(key, value);
    },
  };
}

const workspace = id => ({ mode: 'sandbox', graph: { nodes: [{ id }], edges: [] } });
const entry = {
  caseId: 'test-case', variantId: 'test-variant',
  design: { name: 'Test design', graph: { nodes: [{ id: 'node', locked: true }], edges: [] } },
};

test('automatic backups retain the latest bounded distinct workspaces without mutating callers', () => {
  const local = storage(), personal = createPersonalDesigns(local);
  const first = workspace('first');
  personal.backupWorkspace(first);
  first.graph.nodes[0].id = 'changed-after-save';
  assert.equal(personal.backups()[0].workspace.graph.nodes[0].id, 'first');
  for (let i = 0; i < MAX_PERSONAL_BACKUPS + 5; i++) personal.backupWorkspace(workspace(String(i)));
  const backups = personal.backups();
  assert.equal(backups.length, MAX_PERSONAL_BACKUPS);
  assert.equal(backups[0].workspace.graph.nodes[0].id, '5');
  assert.equal(backups.at(-1).workspace.graph.nodes[0].id, String(MAX_PERSONAL_BACKUPS + 4));
  for (let i = 0; i < 100; i++) personal.backupWorkspace(workspace(String(MAX_PERSONAL_BACKUPS + 4)));
  assert.deepEqual(personal.backups(), backups, 'unchanged gallery visits do not consume history');
});

test('identical copy snapshots ignore generated savedAt but retain meaningful draft and graph changes', () => {
  const local = storage(), personal = createPersonalDesigns(local, () => 'copy');
  const originalNow = Date.now;
  let clock = 100;
  Date.now = () => ++clock;
  try {
    const copy = personal.create(entry, { brief: 'Case' });
    personal.revise(copy.id, copy.graph, copy.problem);
    personal.save(copy.id, copy.graph, copy.problem);
    personal.revise(copy.id, copy.graph, copy.problem);
    assert.equal(personal.backups().length, 1, 'autosave timestamp does not duplicate content');
    personal.save(copy.id, copy.graph, copy.problem, { context: '{unapplied' });
    personal.revise(copy.id, copy.graph, copy.problem);
    assert.equal(personal.backups().length, 2, 'unapplied user drafts remain recoverable');
    const changed = structuredClone(copy.graph);
    changed.nodes[0].x = 99;
    personal.save(copy.id, changed, copy.problem);
    personal.revise(copy.id, changed, copy.problem);
    assert.equal(personal.backups().length, 3);
  } finally { Date.now = originalNow; }
});

test('next successful transaction bounds old unbounded history and preserves copies/preferences', () => {
  const local = storage();
  local.values.set(PERSONAL_KEY, JSON.stringify({
    version: 1, active: 'copy',
    copies: { copy: { id: 'copy', graph: entry.design.graph, problem: { brief: 'Keep' } } },
    backups: Array.from({ length: MAX_PERSONAL_BACKUPS + 30 }, (_, i) => ({ savedAt: i, workspace: workspace(String(i)) })),
    preferences: { theme: 'light' },
  }));
  const personal = createPersonalDesigns(local);
  assert.equal(personal.scopedStore.set('sound', false), true);
  assert.equal(personal.backups().length, MAX_PERSONAL_BACKUPS);
  assert.equal(personal.get('copy').problem.brief, 'Keep');
  assert.equal(personal.scopedStore.get('theme'), 'light');
});

test('migration deduplicates timestamp-only history before retaining meaningful older snapshots', () => {
  const local = storage();
  const copy = { id: 'copy', graph: entry.design.graph, problem: { brief: 'Keep' } };
  local.values.set(PERSONAL_KEY, JSON.stringify({
    version: 1, active: 'copy', copies: { copy }, preferences: {},
    backups: [
      { savedAt: 1, workspace: workspace('earlier-distinct') },
      ...Array.from({ length: MAX_PERSONAL_BACKUPS + 30 }, (_, i) => ({ savedAt: i + 2, copy: { ...copy, savedAt: i } })),
    ],
  }));
  const personal = createPersonalDesigns(local);
  personal.scopedStore.set('theme', 'light');
  assert.equal(personal.backups().length, 2);
  assert.equal(personal.backups()[0].workspace.graph.nodes[0].id, 'earlier-distinct');
});

test('quota failure and malformed existing records never overwrite retained work', () => {
  const local = storage(), personal = createPersonalDesigns(local);
  for (let i = 0; i < MAX_PERSONAL_BACKUPS; i++) personal.backupWorkspace(workspace(String(i)));
  const before = local.getItem(PERSONAL_KEY);
  local.fail = true;
  assert.throws(() => personal.backupWorkspace(workspace('new')), /Quota/);
  assert.equal(local.getItem(PERSONAL_KEY), before);
  for (const copies of [[], null, true]) {
    const raw = JSON.stringify({ version: 1, copies, backups: [], preferences: {} });
    local.values.set(PERSONAL_KEY, raw);
    assert.throws(() => personal.backupWorkspace(workspace('new')), /unreadable/);
    assert.equal(local.getItem(PERSONAL_KEY), raw);
  }
  const raw = JSON.stringify({ version: 1, copies: {}, backups: [null], preferences: {} });
  local.values.set(PERSONAL_KEY, raw);
  assert.throws(() => personal.backupWorkspace(workspace('new')), /unreadable/);
  assert.equal(local.getItem(PERSONAL_KEY), raw);
});
