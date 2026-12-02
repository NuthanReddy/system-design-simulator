// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createNativePracticeSession } from './native-practice-session';
import { getPracticeCatalog, readPracticeAttempt, readPracticeProgress } from './scenario-catalog';
import { createCatalog } from '../../learning/sim/catalog.js';
import { createSim } from '../../learning/sim/engine.js';
import { assessNativeGoals } from '../../learning/ui/shell/native-assessment.js';
const documents = import.meta.glob('../../learning/catalog/*.json', { eager: true, import: 'default' });
const cases = import.meta.glob<Record<string, unknown>>('../../learning/content/data/p/*.json', { import: 'default' });
const catalog = createCatalog(Object.fromEntries(['elements', 'requests', 'events', 'world']
  .map(name => [name, documents[`../../learning/catalog/${name}.json`]])));
beforeEach(() => { vi.restoreAllMocks(); localStorage.clear(); });
describe('actual native practice runtime', () => {
  it('constructs every real case without writes, keeps fixed requirements, and exposes all native types without root conversion', async () => {
    const writes = vi.spyOn(Storage.prototype, 'setItem');
    for (const entry of getPracticeCatalog()) {
      const session = await createNativePracticeSession(entry.id);
      expect(session.catalog.elements).toHaveLength(99);
      expect(session.clockMs).toBe(0);
      expect(session.phase).toBe('build');
      expect(session.outcome).toBeNull();
      session.dispose();
    }
    expect(writes).not.toHaveBeenCalled();
    const session = await createNativePracticeSession('payments-checkout');
    for (const element of session.catalog.elements) session.add(element.id);
    expect(new Set(session.graph.nodes.map(node => node.type)).size).toBe(99);
    expect(session.graph.nodes.every(node => typeof node.type === 'string' && !('kind' in node))).toBe(true);
    session.dispose();
  });
  it('creates a native record only on accepted launch and preserves primary storage plus all earlier native records', async () => {
    localStorage.setItem('breakscale.session.v1', '{"edited":"primary","ttl":0,"clock":7400}');
    const first = await createNativePracticeSession('payments-checkout');
    expect(localStorage.length).toBe(1);
    expect(first.begin()).toBe(true);
    const app = first.add('vm-fleet');
    first.connect(first.graph.nodes[0].id, app);
    first.setKnob(app, 'units', 3);
    const recordKey = 'hotpath.v1.' + first.attemptId, before = localStorage.getItem(recordKey);
    const resumed = await createNativePracticeSession('payments-checkout', first.attemptId);
    expect(resumed.clockMs).toBe(0);
    expect(resumed.graph).toEqual(first.graph);
    expect(resumed.begin()).toBe(true);
    expect(resumed.attemptId).not.toBe(first.attemptId);
    expect(readPracticeAttempt('payments-checkout')?.attemptId).toBe(resumed.attemptId);
    expect(localStorage.getItem(recordKey)).toBe(before);
    expect(localStorage.getItem('breakscale.session.v1')).toBe('{"edited":"primary","ttl":0,"clock":7400}');
    first.dispose(); resumed.dispose();
  });
  it('pauses and resumes the same actual native clock, with no grade or reset on stage navigation or partial capture', async () => {
    let unblock: () => void = () => {};
    let yields = 0;
    const session = await createNativePracticeSession('url-shortener', undefined, {
      yield: () => ++yields === 1 ? new Promise<void>(resolve => { unblock = resolve; }) : Promise.resolve(),
    });
    session.begin();
    const running = session.runDay();
    expect(session.running).toBe(true);
    const clock = session.clockMs;
    expect(clock).toBeGreaterThan(0);
    session.pause(); session.setStage('goals'); session.setStage('run');
    unblock(); await running;
    expect(session.clockMs).toBe(clock);
    expect(session.phase).toBe('paused');
    expect(localStorage.getItem('hotpath.v1.native.assessments.v1')).toBeNull();
    expect(session.outcome).toBeNull();
    await session.runDay();
    expect(session.clockMs).toBe(session.dayMs);
    expect(session.outcome?.provenance).toBe('native-full-day');
    const records = JSON.parse(localStorage.getItem('hotpath.v1.native.assessments.v1')!);
    expect(records['practice:url-shortener:practice'].attempts).toBe(1);
    session.setStage('summary'); session.setStage('goals'); session.persist();
    expect(JSON.parse(localStorage.getItem('hotpath.v1.native.assessments.v1')!)['practice:url-shortener:practice'].attempts).toBe(1);
    session.dispose();
  });
  it('records only the actual canonical native engine day and matches its original goal policy, not a primary measured-run grade', async () => {
    const raw = await cases['../../learning/content/data/p/payments-checkout.json']();
    const baseline = createSim({ catalog, problem: raw, mode: 'practice', seed: 'practice' });
    baseline.start(); baseline.advance(catalog.world.sim.dayMs + catalog.world.sim.tickMs);
    const expected = assessNativeGoals(baseline.result());
    localStorage.setItem('hotpath.v1.progress', '{"payments-checkout":{"attempts":4,"bestScore":870,"stars":2}}');
    const session = await createNativePracticeSession('payments-checkout', undefined, { yield: () => Promise.resolve() });
    session.begin(); await session.runDay();
    expect(session.outcome?.assessment).toEqual(expected);
    expect(session.outcome?.result.slo).toEqual((baseline.result() as { slo: unknown }).slo);
    expect(session.outcome?.result.timeline).toHaveLength(24);
    expect(session.outcome?.assessment?.checks.latency).toBeNull();
    expect(readPracticeProgress('payments-checkout')).toMatchObject({ policy: 'native-goals-v1', bestScore: null, legacyBestScore: 870 });
    expect(JSON.parse(localStorage.getItem('hotpath.v1.progress')!)['payments-checkout'].attempts).toBe(4);
    const clock = session.clockMs;
    session.setStage('design');
    expect(session.stage).toBe('run');
    expect(session.clockMs).toBe(clock);
    expect(() => session.add('cache')).toThrow('Revise');
    session.revise();
    expect(session.stage).toBe('run');
    expect(session.clockMs).toBe(0);
    expect(session.outcome?.result).toBeTruthy();
    session.dispose();
  });
  it('rejects cross-case or cancelled resumes and reports unsavable/corrupt records without overwriting them', async () => {
    const original = await createNativePracticeSession('url-shortener'); original.begin();
    await expect(createNativePracticeSession('payments-checkout', original.attemptId)).rejects.toThrow('another case');
    const controller = new AbortController();
    const cancelled = createNativePracticeSession('payments-checkout', undefined, { signal: controller.signal });
    controller.abort();
    await expect(cancelled).rejects.toThrow('cancelled');
    const storage = { length: 0, key: () => null, getItem: () => null, setItem: () => { throw new Error('quota'); } };
    const blocked = await createNativePracticeSession('payments-checkout', undefined, { storage, yield: () => Promise.resolve() });
    expect(blocked.begin()).toBe(false);
    await blocked.runDay();
    expect(blocked.outcome?.provenance).toBe('native-full-day');
    expect(blocked.saveError).toContain('could not be saved');
    localStorage.setItem('hotpath.v1.native.assessments.v1', '{unreadable');
    const corrupt = await createNativePracticeSession('payments-checkout', undefined, { yield: () => Promise.resolve() });
    corrupt.begin(); await corrupt.runDay();
    expect(localStorage.getItem('hotpath.v1.native.assessments.v1')).toBe('{unreadable');
    expect(corrupt.saveError).toContain('verdict could not be saved');
    corrupt.setStage('goals'); corrupt.persist();
    expect(corrupt.saveError).toContain('verdict could not be saved');
    localStorage.setItem('hotpath.v1.native.assessments.v1', '{}');
    corrupt.retrySave(); corrupt.retrySave();
    expect(JSON.parse(localStorage.getItem('hotpath.v1.native.assessments.v1')!)['practice:payments-checkout:practice'].attempts).toBe(1);
    expect(corrupt.saveError).toBe('');
    original.dispose(); blocked.dispose(); corrupt.dispose();
  });
});
