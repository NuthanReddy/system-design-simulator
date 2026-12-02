import { afterEach, describe, expect, it, vi } from 'vitest';
import { Engine } from './engine';
import { makeNode } from './presets';
import type { NodeConfig, NodeKind, Topology } from './types';
import type { ReqLike } from './engine-types';
import { behaviourFor, canCrashOneInstance } from './behaviour';
import { compilePostgresOperations } from './postgres-profile';
import { packTopology, unpackTopology } from '../share/wire';
import { isTopology } from '../clipboard';

afterEach(() => vi.restoreAllMocks());

const node = (id: string, kind: NodeKind, patch: Partial<NodeConfig> = {}) => {
  const n = makeNode(kind, 0, 0);
  return {
    ...n,
    id,
    label: id,
    config: {
      ...n.config,
      serviceMs: 1,
      serviceCv: 0,
      capacity: 256,
      instances: 1,
      queueLimit: 10000,
      timeoutMs: 0,
      retries: 0,
      ...patch,
    },
  };
};
const edge = (from: string, to: string) => ({
  id: `${from}-${to}`,
  from,
  to,
  weight: 1,
});
function graph(keySkew = 0): Topology {
  return {
    nodes: [
      node('client', 'client', { rps: 300, readFraction: 0.5, keySkew }),
      node('db', 'db', {
        databaseSharding: 1,
        shardCount: 4,
        shardCapacity: 1,
        capacity: 1,
        serviceMs: 20,
        lockMs: 0,
      }),
    ],
    edges: [edge('client', 'db')],
  };
}
function advance(engine: Engine, ms: number) {
  const end = engine.now + ms;
  while (engine.now < end) engine.advance(Math.min(25, end - engine.now));
  return structuredClone(engine.snapshot());
}
function identity(req: ReqLike) {
  if (req.rid === undefined) throw new Error('Missing logical request identity');
  return { rid: req.rid, key: req.key, write: req.isWrite };
}

describe('Database-owned generic key partitions', () => {
  it('does not impose PostgreSQL operation-profile mix limits on generic partitioned designs', () => {
    const clients = Array.from({ length: 17 }, (_, i) =>
      node(`client-${i}`, 'client', {
        rps: 1,
        readFraction: i / 16,
      }),
    );
    const db = graph().nodes[1]!;
    const t: Topology = {
      nodes: [...clients, db],
      edges: clients.map((client) => edge(client.id, db.id)),
    };
    expect(isTopology(t)).toBe(true);
    expect(unpackTopology(packTopology(t))).not.toBeNull();
  });
  it('uses independent capacity, reports hot pressure, and keeps one Database identity on share/reload', () => {
    const even = new Engine(graph(), 7);
    const hot = new Engine(graph(3), 7);
    const plainGraph = graph();
    delete plainGraph.nodes[1]!.config.databaseSharding;
    const plain = new Engine(plainGraph, 7);
    const [e, h, p] = [even, hot, plain].map((engine) => advance(engine, 4000));
    expect(e.nodes.db!.totalCompleted).toBeGreaterThan(p.nodes.db!.totalCompleted * 3);
    expect(h.nodes.db!.totalCompleted).toBeLessThan(e.nodes.db!.totalCompleted * 0.85);
    expect(e.nodes.db!.perInstance).toHaveLength(4);
    expect(h.nodes.db!.maxShardUtilization).toBeGreaterThan(0.9);
    expect(h.nodes.db!.minShardUtilization).toBeLessThan(0.5);
    const restored = unpackTopology(packTopology(hot.exportTopology()));
    if (!restored) throw new Error('Shared sharded Database was rejected');
    const saved: unknown = JSON.parse(JSON.stringify(hot.exportTopology()));
    if (!isTopology(saved)) throw new Error('Saved sharded Database was rejected');
    expect(new Engine(saved, 7).exportTopology()).toEqual(hot.exportTopology());
    expect(restored.nodes[1]).toMatchObject({
      label: 'db',
      kind: 'db',
      config: { databaseSharding: 1, shardCount: 4 },
    });
    expect(restored.edges).toEqual([
      {
        id: `${restored.nodes[0]!.id}->${restored.nodes[1]!.id}`,
        from: restored.nodes[0]!.id,
        to: restored.nodes[1]!.id,
        weight: 1,
      },
    ]);
    expect(canCrashOneInstance('db', restored.nodes[1]!.config)).toBe(false);
  });

  it('maps real keys, not a per-attempt synthetic hotspot; keeps that override for legacy Sharded Store', () => {
    for (const legacy of [false, true]) {
      const t = graph();
      t.nodes[0]!.config.rps = 0;
      t.nodes[1]!.config.hotKeyFraction = 1;
      if (legacy) {
        t.nodes[1]!.kind = 'shard';
        delete t.nodes[1]!.config.databaseSharding;
      }
      const engine = new Engine(t, 7);
      const state = engine.nodeState('db')!;
      const starts: number[] = [];
      vi.spyOn(engine, 'serveWithin').mockImplementation((_state, req) => {
        starts.push(req.key);
      });
      for (const key of [1, 2, 5]) {
        const req = {
          rid: key,
          key,
          nodeId: 'db',
          hop: 1,
          attempt: 1,
          isWrite: true,
          operationClassified: true,
          ownMs: 20,
          detached: false,
          fromPrimary: false,
        } satisfies ReqLike;
        behaviourFor(state.kind, state.config).onAdmit!(engine, state, req);
      }
      expect(starts).toEqual(legacy ? [1] : [1, 2]);
      expect(engine.snapshot().nodes.db!.queued).toBe(legacy ? 2 : 1);
    }
  });

  it('acks one dirty cache write before its single delayed flush to the same sharded Database, suppressing the API sibling', () => {
    const t: Topology = {
      nodes: [
        node('client', 'client', {
          rps: 0,
          traffic: 'herd',
          trafficPeriodS: 5,
          herdSize: 1,
          herdSpreadMs: 0,
          readFraction: 0,
        }),
        node('api', 'service'),
        node('cache', 'cache', {
          cacheReadPolicy: 'cache-aside',
          cacheWritePolicy: 'write-back',
          flushDelayMs: 1000,
        }),
        node('db', 'db', {
          databaseSharding: 1,
          shardCount: 4,
          shardCapacity: 1,
          serviceMs: 1000,
        }),
      ],
      edges: [
        edge('client', 'api'),
        edge('api', 'cache'),
        edge('api', 'db'),
        edge('cache', 'db'),
      ],
    };
    const back = new Engine(t, 3);
    const writes: { rid: number; key: number; write: boolean }[] = [];
    const dirty: { rid: number; key: number; write: boolean }[] = [];
    const relay = back.ackAndRelay.bind(back);
    vi.spyOn(back, 'ackAndRelay').mockImplementation((...args) => {
      if (args[0].id === 'cache') dirty.push(identity(args[1]));
      return relay(...args);
    });
    const serve = back.serveWithin.bind(back);
    vi.spyOn(back, 'serveWithin').mockImplementation((...args) => {
      if (args[0].id === 'db') writes.push(identity(args[1]));
      return serve(...args);
    });
    const ack = advance(back, 5020);
    back.updateNodeConfig('client', { rps: 0 });
    expect(ack.nodes.client!.totalCompleted).toBe(1);
    expect(ack.nodes.cache!.cacheDirtyWrites).toBe(1);
    expect(writes).toHaveLength(0);
    const flushed = advance(back, 3000);
    expect(writes).toHaveLength(1);
    expect(writes).toEqual(dirty);
    expect(writes[0]!.write).toBe(true);
    expect(flushed.nodes.db!.totalCompleted).toBe(1);
    expect(flushed.nodes.cache!.cacheDirtyWrites).toBe(0);
    expect(flushed.nodes.client!.totalCompleted).toBe(1);
    t.nodes[2]!.config.cacheWritePolicy = 'write-through';
    const through = new Engine(t, 3);
    expect(advance(through, 5020).nodes.client!.totalCompleted).toBe(0);
    through.updateNodeConfig('client', { rps: 0 });
    expect(advance(through, 1500).nodes.client!.totalCompleted).toBe(1);
  });

  it('preserves key, business class and logical identity through queued jobs and physical retries', () => {
    const t: Topology = {
      nodes: [
        node('client', 'client', {
          traffic: 'herd',
          trafficPeriodS: 5,
          herdSize: 16,
          herdSpreadMs: 0,
          rps: 0,
          readFraction: 0.5,
        }),
        node('queue', 'queue'),
        node('worker', 'worker', { retries: 2, timeoutMs: 1000 }),
        node('db', 'db', {
          databaseSharding: 1,
          shardCount: 4,
          shardCapacity: 16,
          errorRate: 0.5,
        }),
      ],
      edges: [edge('client', 'queue'), edge('queue', 'worker'), edge('worker', 'db')],
    };
    const engine = new Engine(t, 9);
    const seen: {
      rid: number;
      key: number;
      write: boolean;
      source: string | undefined;
    }[] = [];
    const serve = engine.serveWithin.bind(engine);
    vi.spyOn(engine, 'serveWithin').mockImplementation((...args) => {
      const [state, req] = args;
      if (state.id === 'db')
        seen.push({ ...identity(req), source: req.sourceOperationId });
      return serve(...args);
    });
    advance(engine, 5020);
    engine.updateNodeConfig('client', { rps: 0 });
    advance(engine, 3000);
    const logical = new Set(seen.map((req) => req.rid));
    expect(logical.size).toBe(16);
    expect(seen.length).toBeGreaterThan(logical.size);
    expect(new Set(seen.map((req) => req.key)).size).toBeGreaterThan(1);
    for (const rid of logical) {
      const attempts = seen.filter((req) => req.rid === rid);
      expect(
        new Set(attempts.map((req) => `${req.key}/${req.write}/${req.source}`)).size,
      ).toBe(1);
      expect(attempts[0]!.source).toBe(
        attempts[0]!.write ? 'business.write' : 'business.read',
      );
    }
  });

  it('rejects unsupported distributed PostgreSQL and malformed imported opt-ins before execution', () => {
    const t = graph();
    t.nodes[1]!.config.postgresProfile = 1;
    expect(isTopology(t)).toBe(false);
    expect(() => compilePostgresOperations(t)).toThrow(
      'does not model distributed sharding',
    );
    delete t.nodes[1]!.config.postgresProfile;
    t.nodes[1]!.config.shardCount = 0;
    expect(isTopology(t)).toBe(false);
    expect(() => new Engine(t, 7)).toThrow('1-64 partitions');
    t.nodes[1]!.config.shardCount = 4;
    const engine = new Engine(t, 7);
    expect(() => engine.updateNodeConfig('db', { databaseSharding: 0 })).toThrow(
      'confirmed topology reset',
    );
  });

  it.each(['transcoder', 'writebehind', 'shard'] as const)(
    'keeps serialized legacy %s identity, wiring and executable behavior without conversion',
    (kind) => {
      const t: Topology = {
        nodes: [
          node('client', 'client', { rps: 50 }),
          node('legacy', kind, { flushDelayMs: 100, shardCount: 4, shardCapacity: 4 }),
          node('db', 'db'),
        ],
        edges: [edge('client', 'legacy'), edge('legacy', 'db')],
      };
      expect(isTopology(t)).toBe(true);
      const restored = unpackTopology(packTopology(t));
      if (!restored) throw new Error(`Legacy ${kind} share was rejected`);
      expect(restored.nodes.map((node) => node.kind)).toEqual(['client', kind, 'db']);
      expect(restored.edges).toHaveLength(2);
      const engine = new Engine(t, 7);
      expect(advance(engine, 2000).nodes.client!.totalCompleted).toBeGreaterThan(0);
      expect(engine.exportTopology().nodes[1]).toEqual(t.nodes[1]);
      expect(engine.exportTopology().edges).toEqual(t.edges);
    },
  );
});
