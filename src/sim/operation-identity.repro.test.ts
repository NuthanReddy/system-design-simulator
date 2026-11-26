import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { defaultConfig } from './presets';
import type { BehaviourCtx, NodeStateLike, ReqLike } from './engine-types';
import type { NodeConfig, NodeKind, SimNode, Topology } from './types';

// M-01 characterization at runtime 9103c2f. Observers delegate unchanged:
// no substituted draws, request mutations, runtime fixes, or external services.
class ObservedEngine extends Engine {
  classifications: {
    node: string;
    local: boolean;
    preserved: boolean;
    locked: boolean;
  }[] = [];
  counters: Record<string, number> = {};
  services: { node: string; write: boolean; ms: number }[] = [];
  ingress: boolean[] = [];

  override classifyOperation(req: ReqLike, isWrite: boolean): void {
    this.ingress.push(isWrite);
    super.classifyOperation(req, isWrite);
  }

  override markWrite(req: ReqLike, isWrite: boolean): void {
    super.markWrite(req, isWrite);
    this.classifications.push({
      node: req.nodeId,
      local: isWrite,
      preserved: req.isWrite,
      locked: req.operationClassified === true,
    });
  }

  override countCustom(state: NodeStateLike, name: string, n: number): void {
    if (state.id === 'target') this.counters[name] = (this.counters[name] ?? 0) + n;
    super.countCustom(state, name, n);
  }

  override serveWithin(
    state: NodeStateLike,
    req: ReqLike,
    onDrained: (ctx: BehaviourCtx, state: NodeStateLike, req: ReqLike) => void,
  ): void {
    super.serveWithin(state, req, onDrained);
    if (state.id === 'target')
      this.services.push({ node: state.id, write: req.isWrite, ms: req.ownMs });
  }
}

function node(id: string, kind: NodeKind, patch: Partial<NodeConfig> = {}): SimNode {
  return {
    id,
    kind,
    label: id,
    x: 0,
    y: 0,
    config: {
      ...defaultConfig(kind),
      serviceMs: 1,
      serviceCv: 0,
      capacity: 256,
      queueLimit: 1000,
      timeoutMs: 0,
      retries: 0,
      lockMs: 0,
      ...patch,
    },
  };
}

function topology(
  kind: 'replica' | 'searchindex' | 'timeseriesdb',
  cache: Partial<NodeConfig>,
  target: Partial<NodeConfig>,
): Topology {
  const edge = (from: string, to: string) => ({
    id: `${from}>${to}`,
    from,
    to,
    weight: 1,
  });
  return {
    nodes: [
      node('client', 'client', { rps: 20 }),
      node('api', 'service'),
      node('cache', 'cache', { hitRate: 0, cacheTtlMs: 0, ...cache }),
      node('db', 'db', { readFraction: 0 }),
      node('target', kind, {
        capacity: 4,
        replicaCount: 2,
        freshReads: 0,
        replicationLagMs: 0,
        indexMs: 7,
        indexLagMs: 0,
        rangeQueryMs: 11,
        ...target,
      }),
    ],
    edges: [
      edge('client', 'api'),
      edge('api', 'cache'),
      edge('api', 'db'),
      edge('cache', 'db'),
      edge('db', 'target'),
    ],
  };
}

function run(t: Topology, seed = 7) {
  const engine = new ObservedEngine(t, seed);
  const unobserved = new Engine(t, seed);
  const advance = (ms: number) => {
    const end = engine.now + ms;
    while (engine.now < end) {
      const dt = Math.min(25, end - engine.now);
      engine.advance(dt);
      unobserved.advance(dt);
    }
  };
  advance(1000);
  engine.updateNodeConfig('client', { rps: 0 });
  unobserved.updateNodeConfig('client', { rps: 0 });
  advance(1000);
  const s = engine.snapshot();
  expect(s).toEqual(unobserved.snapshot());
  const ext = engine.nodeState('target')!.ext as {
    readBusy?: number;
    writeBusy?: number;
  };
  return {
    ingress: engine.ingress,
    classifications: engine.classifications.filter((c) => c.node === 'target'),
    counters: engine.counters,
    services: engine.services,
    completed: s.nodes.target.totalCompleted,
    failed: s.system.totalFailed,
    queued: s.nodes.target.queued,
    readBusy: ext.readBusy,
    writeBusy: ext.writeBusy,
    dbCompleted: s.nodes.db.totalCompleted,
  };
}

describe('M-01 deterministic operation identity reproduction (not a fix)', () => {
  const kinds = ['replica', 'searchindex', 'timeseriesdb'] as const;
  const cases = kinds.flatMap((kind) => [0, 1].map((read) => ({ kind, read })));

  it.each(cases)(
    'confirms managed conflict: $kind, ingress readFraction=$read',
    ({ kind, read }) => {
      const result = run(
        topology(
          kind,
          {
            cacheReadPolicy: 'read-through',
            cacheWritePolicy: 'write-through',
            readFraction: read,
          },
          { readFraction: 1 - read, rangeQueryFraction: 1 - read },
        ),
      );
      const write = read === 0;
      expect(result.ingress).toEqual(Array(17).fill(write));
      expect(result.classifications).toHaveLength(17);
      for (const c of result.classifications) {
        expect(c).toEqual({
          node: 'target',
          local: !write,
          preserved: write,
          locked: true,
        });
      }
      expect(result.failed).toBe(0);

      if (kind === 'replica') {
        // Identity-consistent expectation: all 17 complete and both pools drain.
        // Actual: admission takes one pool; completion releases the OTHER pool.
        // freshReads=0 excludes intentional freshness fallback to the primary.
        const completed = write ? 8 : 4;
        expect(result.completed).toBe(completed);
        expect(result.dbCompleted).toBe(completed);
        expect(result.queued).toBe(17 - completed);
        expect(result.readBusy).toBe(write ? 8 : 0);
        expect(result.writeBusy).toBe(write ? 0 : 4);
        expect(result.counters).toEqual(
          write ? { freshRead: 8 } : { freshRead: 4, primaryRead: 4 },
        );
      } else {
        expect(result.completed).toBe(17);
        expect(result.queued).toBe(0);
        // Expected search write/read cost: 8/1ms; actual: 1/8ms.
        // Expected TS append/query cost: 1/12ms; actual: 12/1ms.
        const actualMs = kind === 'searchindex' ? (write ? 1 : 8) : write ? 12 : 1;
        expect(result.services.map((s) => s.ms)).toEqual(Array(17).fill(actualMs));
        expect(result.services.map((s) => s.write)).toEqual(Array(17).fill(write));
        if (kind === 'searchindex') {
          // Expected indexWrite=17/0. Actual writes lack surcharge/counter;
          // actual reads are BOTH counted as index writes and fresh searches.
          expect(result.counters).toEqual(
            write
              ? { served: 17, servedMs: 17 }
              : { indexWrite: 17, freshSearch: 17, served: 17, servedMs: 136 },
          );
        } else {
          expect(result.counters).toEqual(
            write
              ? { append: 17, served: 17, servedMs: 204 }
              : { rangeQuery: 17, served: 17, servedMs: 17 },
          );
        }
      }
    },
  );

  it.each(cases)(
    'drains the agreeing managed control: $kind, readFraction=$read',
    ({ kind, read }) => {
      const result = run(
        topology(
          kind,
          {
            cacheReadPolicy: 'read-through',
            readFraction: read,
          },
          { readFraction: read, rangeQueryFraction: read },
        ),
      );
      expect(result.completed).toBe(17);
      expect(result.queued).toBe(0);
      expect(
        result.classifications.every((c) => c.local === c.preserved && c.locked),
      ).toBe(true);
      if (kind === 'replica') {
        expect(result.readBusy).toBe(0);
        expect(result.writeBusy).toBe(0);
      } else {
        const ms = kind === 'searchindex' ? (read === 0 ? 8 : 1) : read === 0 ? 1 : 12;
        expect(result.services.map((s) => s.ms)).toEqual(Array(17).fill(ms));
      }
    },
  );

  it.each(kinds)(
    'preserves exact legacy draws for %s despite write-policy-only controls',
    (kind) => {
      const fixture = (cacheReadPolicy?: 'legacy') =>
        topology(
          kind,
          {
            cacheReadPolicy,
            cacheWritePolicy: 'write-back',
            flushDelayMs: 0,
            readFraction: 0.5,
          },
          { readFraction: 0.5, rangeQueryFraction: 0.5 },
        );
      const result = run(fixture());
      expect(run(fixture('legacy'))).toEqual(result);
      expect(result.ingress).toEqual([]);
      // Legacy cache is a probabilistic miss, not managed routing: API's two
      // branches deliberately produce two DB calls, each with a per-node draw.
      expect(result.classifications.map((c) => Number(c.local)).join('')).toBe(
        '00100110110011001111101100111110111100',
      );
      expect(
        result.classifications.every((c) => !c.locked && c.local === c.preserved),
      ).toBe(true);
      expect(result.completed).toBe(38);
      expect(result.queued).toBe(0);
      if (kind === 'replica') {
        expect(result.counters).toEqual({ freshRead: 15 });
        expect(result.readBusy).toBe(0);
        expect(result.writeBusy).toBe(0);
      } else {
        expect(result.counters).toEqual(
          kind === 'searchindex'
            ? { indexWrite: 23, freshSearch: 15, served: 38, servedMs: 199 }
            : { append: 23, rangeQuery: 15, served: 38, servedMs: 203 },
        );
      }
    },
  );

  it.each(['cache-aside', 'read-through', 'stale-while-revalidate'] as const)(
    'locks identity only after managed read-policy opt-in: %s (write policy omitted)',
    (cacheReadPolicy) => {
      const result = run(
        topology(
          'searchindex',
          {
            cacheReadPolicy,
            cacheTtlMs: 0,
            cacheStaleMs: 0,
            readFraction: 0,
          },
          { readFraction: 1 },
        ),
      );
      expect(result.ingress).toEqual(Array(17).fill(true));
      expect(result.completed).toBe(17);
      expect(
        result.classifications.every((c) => c.locked && c.preserved && !c.local),
      ).toBe(true);
      expect(result.counters).toEqual({ served: 17, servedMs: 17 });
    },
  );

  it.each(kinds)(
    'also disagrees under mixed managed write-back traffic: %s',
    (kind) => {
      const result = run(
        topology(
          kind,
          {
            cacheReadPolicy: 'read-through',
            cacheWritePolicy: 'write-back',
            flushDelayMs: 0,
            readFraction: 0.5,
          },
          { readFraction: 0.5, rangeQueryFraction: 0.5 },
        ),
      );
      expect(result.ingress).toHaveLength(17);
      expect(result.classifications.map((c) => Number(c.local)).join('')).toBe(
        '11100001100100111',
      );
      expect(
        result.classifications.filter((c) => c.local !== c.preserved),
      ).toHaveLength(6);
      expect(result.completed).toBe(17);
      if (kind === 'replica') {
        // Even when completion counts look healthy, the pools retain phantom
        // occupants after the 1000ms drain: expected 0/0, actual 2/1.
        expect(result.readBusy).toBe(2);
        expect(result.writeBusy).toBe(1);
        expect(result.counters).toEqual({ freshRead: 11, primaryRead: 3 });
      }
    },
  );
});
