import { describe, expect, it, vi } from 'vitest';
import { Engine } from './engine';
import type { BehaviourCtx, NodeStateLike, ReqLike } from './engine-types';
import { admitPostgres, discardPostgres } from './behaviour-postgres';
import { makeNode } from './presets';
import type { Topology } from './types';
import { compilePostgresOperations, type PostgresProfile } from './postgres-profile';
import { packTopology, unpackTopology } from '../share/wire';
import { isTopology } from '../clipboard';

function graph(mode: PostgresProfile = 1): Topology {
  const client = { ...makeNode('client', 0, 0), id: 'client' };
  client.config = { ...client.config, rps: 50, readFraction: 0.5, retries: 2 };
  const db = { ...makeNode('db', 200, 0), id: 'db', label: 'Orders DB' };
  db.config = { ...db.config, postgresProfile: mode, capacity: 2, queueLimit: 100 };
  return {
    nodes: [client, db],
    edges: [{ id: 'client-db', from: 'client', to: 'db', weight: 1 }],
  };
}

function fixture(capacity = 2, mode: PostgresProfile = 1) {
  const topology = graph(mode);
  topology.nodes[0]!.config.rps = 0;
  topology.nodes[1]!.config.capacity = capacity;
  const engine = new Engine(topology, 7);
  const state = engine.nodeState('db')!;
  const events: {
    at: number;
    req: ReqLike;
    drain: (ctx: BehaviourCtx, state: NodeStateLike, req: ReqLike) => void;
  }[] = [];
  vi.spyOn(engine, 'serveWithin').mockImplementation((_state, req, drain, mean) => {
    events.push({ at: engine.now + mean!, req, drain });
  });
  const at = (time: number) => {
    const advanceTo = (target: number) => {
      while (engine.now < target) engine.advance(Math.min(50, target - engine.now));
    };
    for (;;) {
      events.sort((a, b) => a.at - b.at);
      if (!events[0] || events[0].at > time) break;
      const event = events.shift()!;
      advanceTo(event.at);
      event.drain(engine, state, event.req);
    }
    advanceTo(time);
  };
  const add = (rid: number, key: number, isWrite = true) => {
    const req = {
      rid,
      key,
      isWrite,
      nodeId: 'db',
      hop: 1,
      attempt: 1,
      sourceOperationId: isWrite ? 'business.write' : 'business.read',
      operationClassified: true,
      ownMs: isWrite ? 12 : mode === 1 ? 4 : 128,
      detached: false,
      fromPrimary: false,
    } satisfies ReqLike;
    expect(admitPostgres(engine, state, req)).toBe('handled');
    return req;
  };
  return {
    engine,
    state,
    at,
    add,
    events,
    stats: () => engine.snapshot().nodes.db!.postgres!,
  };
}

describe('PostgreSQL17 teaching profile', () => {
  it.each([
    [7, 10],
    [8, 0],
  ])('separates same/disjoint key contention for key %s', (key, wait) => {
    const f = fixture();
    f.add(1, 7);
    f.at(2);
    f.add(2, key);
    f.at(30);
    const [a, b] = f.stats().samples;
    expect(a).toMatchObject({
      serviceAtMs: 0,
      finishedAtMs: 12,
      ownServiceMs: 12,
      queueWaitMs: 0,
      lockWaitMs: 0,
    });
    expect(b).toMatchObject({
      queueWaitMs: 0,
      lockWaitMs: wait,
      ownServiceMs: 12,
      workFinished: true,
    });
    expect(f.stats().lockWaiting).toBe(0);
    expect(f.engine.snapshot().nodes.db!.inFlight).toBe(0);
  });

  it('accounts capacity wait separately, and does not row-lock readers behind updates', () => {
    const queued = fixture(1);
    queued.add(1, 7);
    queued.at(2);
    queued.add(2, 7);
    queued.at(30);
    expect(queued.stats().samples[1]).toMatchObject({
      queueWaitMs: 10,
      lockWaitMs: 0,
      ownServiceMs: 12,
    });
    const readers = fixture(2);
    readers.add(1, 7);
    readers.at(2);
    readers.add(2, 7, false);
    readers.at(30);
    expect(readers.stats().samples[1]).toMatchObject({
      serviceAtMs: 2,
      finishedAtMs: 6,
      lockWaitMs: 0,
    });
  });

  it.each([
    [1, 4],
    [2, 128],
  ] as const)(
    'executes profile %s read work, retaining indexed update maintenance',
    (mode, ms) => {
      const f = fixture(2, mode);
      f.add(1, 1, false);
      f.add(2, 2, true);
      f.at(150);
      expect(f.stats().samples.map((s) => s.ownServiceMs)).toEqual([ms, 12]);
      expect(f.stats().profile.boundary).toBe('own-service');
      expect(
        f.stats().profile.operations.every((o) => o.evidence === 'illustrative'),
      ).toBe(true);
    },
  );

  it('does not count interrupted own work as a completed operation', () => {
    const f = fixture();
    f.add(1, 1);
    f.at(5);
    const event = f.events.shift()!;
    event.drain(f.engine, f.state, event.req);
    expect(f.stats().operations[1]).toMatchObject({
      workFinished: 0,
      interrupted: 1,
      ownServiceMs: 5,
    });
    expect(f.stats().samples[0]).toMatchObject({
      workFinished: false,
      ownServiceMs: 5,
    });
  });

  it('fails slot and lock waiters when a node is discarded', () => {
    const f = fixture();
    f.add(1, 1);
    f.add(2, 1);
    f.add(3, 2);
    const fail = vi.spyOn(f.engine, 'fail').mockImplementation(() => {});
    discardPostgres(f.engine, f.state);
    expect(fail.mock.calls.map(([r]) => r.rid)).toEqual([3, 2]);
  });

  it('retains the opt-in over sharing/import; rejects unsupported kinds and revisions', () => {
    const topology = graph(2);
    expect(isTopology(topology)).toBe(true);
    const restored = unpackTopology(packTopology(topology))!;
    expect(restored.nodes.find((n) => n.kind === 'db')).toMatchObject({
      label: 'Orders DB',
      config: { postgresProfile: 2 },
    });
    expect(restored.edges).toHaveLength(1);
    const invalid = {
      ...topology,
      nodes: topology.nodes.map((n) => ({
        ...n,
        config: { ...n.config, postgresProfile: 3 },
      })),
    };
    expect(isTopology(invalid)).toBe(false);
    expect(() => packTopology(invalid as Topology)).toThrow('PostgreSQL');
    expect(() => new Engine(invalid as Topology)).toThrow('PostgreSQL');
    expect(compilePostgresOperations({ nodes: [], edges: [] })).toBeUndefined();
  });

  it('executes the compiled profile and preserves logical identity across retry attempts', () => {
    const topology = graph();
    topology.nodes[0]!.config.readFraction = 0;
    topology.nodes[1]!.config.errorRate = 1;
    const engine = new Engine(topology, 7);
    for (let i = 0; i < 180; i++) engine.advance(1000 / 60);
    const stats = engine.snapshot().nodes.db!.postgres!;
    expect(stats.operations[1]!.attempts).toBeGreaterThan(
      engine.snapshot().system.totalRequests,
    );
    expect(stats.samples.length).toBeGreaterThan(10);
    expect(stats.samples.every((s) => s.sourceOperationId === 'business.write')).toBe(
      true,
    );
    const ids = new Set(stats.samples.map((s) => s.logicalRequestId));
    expect(ids.size).toBeLessThan(stats.samples.length);
    expect(stats.samples.some((s) => s.attempt > 1)).toBe(true);
    expect(engine.readOperationModel()?.version).toBe(1);
    expect(stats.samples.length).toBeLessThanOrEqual(stats.sampleLimit);
  });

  it('keeps the ingress read operation through managed cache hits and misses', () => {
    const topology = graph();
    topology.nodes[0]!.config = {
      ...topology.nodes[0]!.config,
      readFraction: 1,
      rps: 200,
      keySkew: 0.8,
    };
    topology.nodes[1]!.config.capacity = 256;
    const cache = { ...makeNode('cache', 100, 0), id: 'cache' };
    cache.config = {
      ...cache.config,
      cacheReadPolicy: 'read-through',
      cacheWritePolicy: 'write-through',
      readFraction: 0,
      cacheTtlMs: 60000,
      serviceMs: 1,
      serviceCv: 0,
      capacity: 256,
      queueLimit: 1000,
    };
    topology.nodes.push(cache);
    topology.edges = [
      { id: 'client-cache', from: 'client', to: 'cache', weight: 1 },
      { id: 'cache-db', from: 'cache', to: 'db', weight: 1 },
    ];
    const engine = new Engine(topology, 7);
    for (let i = 0; i < 200; i++) engine.advance(25);
    const snap = engine.snapshot();
    const stats = snap.nodes.db!.postgres!;
    expect(snap.nodes.cache!.hitRate).toBeGreaterThan(0.9);
    expect(stats.samples.length).toBeGreaterThan(0);
    expect(
      stats.samples.every(
        (s) =>
          s.sourceOperationId === 'business.read' &&
          s.operationId === 'indexed-key-read',
      ),
    ).toBe(true);
    expect(stats.operations[1]!.attempts).toBe(0);
    expect(stats.operations[0]!.attempts).toBeLessThan(snap.system.totalRequests);
  });
});
