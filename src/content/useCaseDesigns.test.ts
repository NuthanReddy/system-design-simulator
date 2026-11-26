import { describe, expect, it, vi } from 'vitest';
import { Engine } from '../sim/engine';
import { PRESETS } from '../sim/presets';
import {
  createUseCaseDesign,
  USE_CASE_DESIGNS,
  getUseCasePracticeHref,
  withUrlShortenerWorkload,
} from './useCaseDesigns';

function advance(engine: Engine, ms: number) {
  const end = engine.now + ms;
  while (engine.now < end) engine.advance(Math.min(25, end - engine.now));
  return structuredClone(engine.snapshot());
}

function shortener(peakRps: number, readFraction: number) {
  return withUrlShortenerWorkload(createUseCaseDesign('url-shortener'), {
    peakRps,
    readFraction,
  });
}

describe('standalone URL-shortener design', () => {
  it('runs the authored peak with distinct creation writes and resolution reads', () => {
    const design = createUseCaseDesign('url-shortener');
    const s = advance(new Engine(design.topology, 7), 5000);
    expect(s.system.totalRequests).toBeGreaterThan(23000);
    expect(s.system.totalFailed / s.system.totalRequests).toBeLessThan(0.001);
    expect(s.system.p99).toBeLessThanOrEqual(design.brief.goals.latencyP99Ms!);
    expect(s.nodes.creators.totalCompleted).toBeGreaterThan(180);
    expect(s.nodes.creators.totalCompleted).toBeLessThan(320);
    expect(s.nodes.redirects.totalCompleted).toBeGreaterThan(23000);
    expect(s.nodes['links-db'].writeRate).toBeGreaterThan(30);
    expect(s.nodes['links-db'].writeRate).toBeLessThan(75);
    expect(s.nodes['redirect-cache'].cacheFreshFraction).toBe(1);
    expect(s.failuresByReason['no-route']).toBe(0);
  });

  it('warms real keys and bypasses the DB on subsequent hits', () => {
    const engine = new Engine(shortener(400, 1).topology, 7);
    const cold = advance(engine, 5000);
    expect(cold.nodes['redirect-cache'].cacheEntries).toBe(64);
    expect(cold.nodes['links-db'].totalCompleted).toBeGreaterThanOrEqual(64);
    expect(cold.nodes['links-db'].totalCompleted).toBeLessThan(160);
    const warm = advance(engine, 3000);
    expect(warm.nodes['links-db'].totalCompleted).toBe(
      cold.nodes['links-db'].totalCompleted,
    );
    expect(warm.nodes['redirect-cache'].hitRate).toBeGreaterThan(0.99);
    expect(warm.nodes['redirect-cache'].cacheMissRate).toBe(0);
    expect(warm.nodes['redirects'].totalCompleted).toBeGreaterThan(
      cold.nodes['redirects'].totalCompleted + 1000,
    );
    expect(warm.system.totalFailed).toBe(0);
  });

  it('makes exactly one backing read per miss, not parallel API/cache calls', () => {
    const design = shortener(200, 1);
    design.topology.nodes.find(
      (node) => node.id === 'redirect-cache',
    )!.config.cacheTtlMs = 0;
    const engine = new Engine(design.topology, 9);
    const active = advance(engine, 3000);
    expect(active.edgeFlow['resolve-api>links-db']).toBeGreaterThan(0);
    expect(active.edgeFlow['redirect-cache>links-db']).toBe(0);
    expect(active.nodes['links-db'].readRate).toBeGreaterThan(150);
    expect(active.nodes['links-db'].writeRate).toBe(0);
    engine.updateNodeConfig('redirects', { rps: 0 });
    const drained = advance(engine, 1000);
    expect(drained.nodes['links-db'].totalCompleted).toBe(
      drained.nodes['redirect-cache'].totalCompleted,
    );
    expect(drained.nodes['links-db'].totalCompleted).toBe(
      drained.nodes.redirects.totalCompleted,
    );
    expect(drained.system.totalFailed).toBe(0);
  });

  it('creation alone commits at the authority without entering the resolution cache', () => {
    const engine = new Engine(shortener(100, 0).topology, 11);
    const active = advance(engine, 3000);
    expect(active.nodes['links-db'].writeRate).toBeGreaterThan(75);
    expect(active.nodes['links-db'].readRate).toBe(0);
    expect(active.edgeFlow['create-api>links-db']).toBeGreaterThan(0);
    engine.updateNodeConfig('creators', { rps: 0 });
    const drained = advance(engine, 1000);
    expect(drained.nodes['links-db'].totalCompleted).toBe(
      drained.nodes.creators.totalCompleted,
    );
    expect(drained.nodes['redirect-cache'].totalCompleted).toBe(0);
    expect(drained.nodes.redirects.totalCompleted).toBe(0);
    expect(drained.system.totalFailed).toBe(0);
  });
});

describe('use-case catalog and editable copies', () => {
  it.each(USE_CASE_DESIGNS)('$id is runnable and isolated from its source', (entry) => {
    const sourcesBefore = structuredClone(PRESETS);
    const original = createUseCaseDesign(entry.id);
    const edited = createUseCaseDesign(entry.id);
    edited.topology.nodes[0].config.rps = 1;
    edited.topology.nodes[0].label = 'Edited';
    edited.topology.edges[0].weight = 2;
    edited.brief.sizing.notes.push('Local edit');
    edited.brief.workload.clientRates[0].rps = 1;
    expect(createUseCaseDesign(entry.id)).toEqual(original);
    expect(PRESETS).toEqual(sourcesBefore);
    if (entry.sourcePresetId) {
      expect(original.topology).toEqual(
        PRESETS.find((preset) => preset.id === entry.sourcePresetId)!.topology,
      );
    }
    const s = advance(new Engine(original.topology, 3), 3000);
    expect(s.system.totalRequests).toBeGreaterThan(100);
    expect(s.system.totalFailed / s.system.totalRequests).toBeLessThan(0.02);
    expect(s.failuresByReason['no-route']).toBe(0);
    expect(entry.modelLimitations.length).toBeGreaterThan(0);
  });

  it('changes only explicit peak/mix workload inputs on a fresh copy', () => {
    const original = createUseCaseDesign('url-shortener');
    const updated = withUrlShortenerWorkload(original, {
      peakRps: 1000,
      readFraction: 0.8,
    });
    expect(updated.brief.workload.clientRates.map((stream) => stream.rps)).toEqual([
      200, 800,
    ]);
    expect(
      updated.topology.nodes
        .filter((node) => node.kind === 'client')
        .map((node) => node.config.rps),
    ).toEqual([200, 800]);
    expect(original).toEqual(createUseCaseDesign('url-shortener'));
    expect(updated.brief.goals).toEqual(original.brief.goals);
    expect(updated.brief.sizing).toEqual(original.brief.sizing);
    expect(updated.brief.workload.averageCreatesPerSecond).toBe(20);
    updated.brief.goals.latencyP99Ms = 500;
    expect(
      updated.topology.nodes.find((node) => node.id === 'redirects')!.config.timeoutMs,
    ).toBe(2000);
    expect(original.brief.goals.latencyP99Ms).toBe(200);
  });

  it.each([
    { peakRps: -1, readFraction: 0.99 },
    { peakRps: Infinity, readFraction: 0.99 },
    { peakRps: 100, readFraction: NaN },
    { peakRps: 100, readFraction: 1.1 },
  ])('rejects invalid workload $peakRps/$readFraction without mutation', (workload) => {
    const original = createUseCaseDesign('url-shortener');
    expect(() => withUrlShortenerWorkload(original, workload)).toThrow();
    expect(original).toEqual(createUseCaseDesign('url-shortener'));
  });

  it('rejects malformed edited topology rather than applying workload to dangling routes', () => {
    const design = createUseCaseDesign('url-shortener');
    design.topology.nodes.pop();
    expect(() =>
      withUrlShortenerWorkload(design, { peakRps: 10, readFraction: 1 }),
    ).toThrow();
  });

  it('keeps Practice optional and separate from topology registration', () => {
    expect(getUseCasePracticeHref('url-shortener')).toBe(
      `${import.meta.env.BASE_URL}learning/#/practice/url-shortener`,
    );
    expect(getUseCasePracticeHref('chat')).toBeUndefined();
    expect(PRESETS.some((preset) => preset.id === 'url-shortener')).toBe(false);
  });
  it('keeps the configured Pages base even without a trailing slash in the browser URL', () => {
    vi.stubEnv('BASE_URL', '/system-design-simulator/');
    try {
      expect(
        new URL(
          getUseCasePracticeHref('url-shortener')!,
          'https://nuthanreddy.github.io/system-design-simulator?view=use-case-designs',
        ).pathname,
      ).toBe('/system-design-simulator/learning/');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
