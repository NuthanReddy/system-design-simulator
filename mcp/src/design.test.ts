import { describe, expect, it } from 'vitest';
import { PRESETS, defaultConfig } from '../../src/sim/presets';
import { defaultHostControls } from '../../src/sim/host-controls';
import { COMPRESSION_PRESETS } from '../../src/sim/packet-size';
import { buildTopology } from './design';

const chain = {
  nodes: [
    { id: 'users', kind: 'client', config: { rps: 400 } },
    { id: 'api', kind: 'service' },
    { id: 'db', kind: 'db', config: { capacity: 12 } },
  ],
  edges: [
    { from: 'users', to: 'api' },
    { from: 'api', to: 'db' },
  ],
};

describe('buildTopology', () => {
  it('fills defaults and lays nodes out left to right', () => {
    const r = buildTopology(chain);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const [users, api, db] = r.topology.nodes;
    expect(api?.config).toEqual(defaultConfig('service'));
    expect(db?.config.capacity).toBe(12);
    expect(api?.label).toBe('Service');
    expect(users!.x).toBeLessThan(api!.x);
    expect(api!.x).toBeLessThan(db!.x);
    expect(r.topology.edges.map((e) => e.id)).toEqual(['users->api', 'api->db']);
  });

  it('accepts every example as a .breakscale file, unchanged', () => {
    for (const p of PRESETS) {
      const r = buildTopology({ app: 'breakscale', version: 1, topology: p.topology });
      if (!r.ok) throw new Error(`${p.id}: ${r.errors.join('; ')}`);
      expect(r.topology.nodes).toEqual(p.topology.nodes);
      expect(r.topology.edges).toEqual(p.topology.edges);
    }
  });

  it('preserves owned controls, typed edge settings and payload models without adding defaults', () => {
    const controls = defaultHostControls();
    controls.autoscaler!.enabled = true;
    controls.autoscaler!.config.metric = 'cpu-or-memory';
    const deliveryRetry = { version: 1, enabled: true, config: { retries: 2 } };
    const packetSize = { kind: 'fixed', requestBytes: 1024, responseBytes: 4096 };
    const payloadCompression = COMPRESSION_PRESETS.gzip;
    const configs = [
      { badIpFraction: 0.1, badHeaderFraction: 0.2 },
      {
        lbCategory: 'l7',
        lbRoutingMode: 'affinity',
        lbWafEnabled: true,
        lbIpFilter: false,
      },
      {
        hostControls: controls,
        memoryMb: 1024,
        baseMemoryMb: 128,
        memoryWorkingSetMultiplier: 2,
        maxDecompressedPayloadMb: 4,
      },
      { deliveryRetry },
      { postgresProfile: 1 },
      { metric: 'memory', targetMemoryUtil: 0.75 },
      { ddosMitigation: true, lbRoutingMode: 'least-loaded' },
    ];
    const kinds = ['client', 'lb', 'service', 'queue', 'db', 'autoscaler', 'anycast'];
    const result = buildTopology({
      nodes: kinds.map((kind, i) => ({ id: kind, kind, config: configs[i] })),
      edges: [{ from: 'client', to: 'lb', bandwidthGbps: 0.5, bandwidthRps: 100 }],
      packetSize,
      payloadCompression,
    });
    if (!result.ok) throw new Error(result.errors.join('\n'));
    result.topology.nodes.forEach((node, i) =>
      expect(node.config).toMatchObject(configs[i]!),
    );
    expect(result.topology.edges[0]).toMatchObject({
      bandwidthGbps: 0.5,
      bandwidthRps: 100,
    });
    expect(result.topology.packetSize).toEqual(packetSize);
    expect(result.topology.payloadCompression).toEqual(payloadCompression);
    expect(result.topology.nodes[0]!.config.hostControls).toBeUndefined();
  });

  it.each([
    ['service', { hostControls: { version: 2 } }],
    ['db', { hostControls: defaultHostControls() }],
    [
      'queue',
      { deliveryRetry: { version: 1, enabled: true, config: { retries: 21 } } },
    ],
    [
      'service',
      { deliveryRetry: { version: 1, enabled: true, config: { retries: 2 } } },
    ],
    ['db', { postgresProfile: 3 }],
    [
      'db',
      { postgresProfile: 1, databaseSharding: 1, shardCount: 2, shardCapacity: 4 },
    ],
    ['service', { memoryMb: 63 }],
    ['worker', { memoryMb: 256, baseMemoryMb: 256 }],
    ['lb', { lbWafEnabled: 1 }],
    ['autoscaler', { metric: 'disk' }],
  ])(
    'rejects invalid optional settings on %s using the application validators',
    (kind, config) => {
      const result = buildTopology({
        nodes: [{ id: 'target', kind, config }],
        edges: [],
      });
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error('accepted invalid optional settings');
      expect(result.errors.join('\n')).toContain("node 'target'");
      expect(result.errors.join('\n')).not.toContain('This is a bug');
    },
  );

  it('reports invalid bandwidth and payload models rather than silently dropping them', () => {
    const result = buildTopology({
      ...chain,
      edges: [{ from: 'users', to: 'api', bandwidthGbps: 0 }],
      packetSize: { kind: 'fixed', requestBytes: 0, responseBytes: 1024 },
      payloadCompression: { ...COMPRESSION_PRESETS.gzip, requestInflationRatio: 100 },
    });
    if (result.ok) throw new Error('accepted invalid payload models');
    expect(result.errors).toHaveLength(3);
    expect(result.errors[0]).toContain('bandwidthGbps');
    expect(result.errors[1]).toContain('packetSize');
    expect(result.errors[2]).toContain('payloadCompression');
  });

  it('reports every problem at once, each naming what to change', () => {
    const r = buildTopology({
      nodes: [
        { id: 'users', kind: 'client' },
        { id: 'front', kind: 'loadbalancer' },
        { id: 'cache', kind: 'cache', config: { hitrate: 0.9, capacity: -2 } },
        { id: 'cache', kind: 'db' },
      ],
      edges: [{ from: 'users', to: 'lb' }],
    });
    if (r.ok) throw new Error('accepted a broken design');
    expect(r.errors).toEqual([
      `node 'front' has kind "loadbalancer", which is not a component. Did you mean 'lb'?`,
      `node 'cache' (cache) has no setting 'hitrate'. Did you mean 'hitRate'?`,
      `node 'cache': 'capacity' must be a number, 0 or more; got -2.`,
      `Two nodes share the id 'cache'. Ids must be unique.`,
      `edges[0] goes from 'users' to 'lb', but there is no node 'lb'.`,
    ]);
  });

  it('marks an autoscaler edge as control, the way the examples draw it', () => {
    const r = buildTopology({
      nodes: [
        { id: 'api', kind: 'service' },
        { id: 'scaler', kind: 'autoscaler' },
      ],
      edges: [{ from: 'scaler', to: 'api' }],
    });
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.topology.edges[0]?.control).toBe(true);
  });

  // The engine reads worker -> queue as the worker draining that queue,
  // which turns "publishes to" into a loop that starves the real consumer.
  it('refuses a worker wired into a queue, and says what to draw instead', () => {
    const r = buildTopology({
      nodes: [
        { id: 'jobs', kind: 'queue' },
        { id: 'w', kind: 'worker' },
        { id: 'next', kind: 'queue' },
      ],
      edges: [
        { from: 'jobs', to: 'w' },
        { from: 'w', to: 'next' },
      ],
    });
    if (r.ok) throw new Error('accepted a worker publishing straight into a queue');
    expect(r.errors[0]).toContain(`put a service between them`);
  });

  it('keeps positions it was given', () => {
    const r = buildTopology({
      nodes: [
        { id: 'a', kind: 'client', x: 500, y: 300 },
        { id: 'b', kind: 'service', x: 900, y: 300 },
      ],
      edges: [{ from: 'a', to: 'b' }],
    });
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.topology.nodes.map((n) => [n.x, n.y])).toEqual([
      [500, 300],
      [900, 300],
    ]);
  });

  it('survives a cycle', () => {
    const r = buildTopology({
      nodes: [
        { id: 'svc', kind: 'service' },
        { id: 'retry', kind: 'retryqueue' },
      ],
      edges: [
        { from: 'svc', to: 'retry' },
        { from: 'retry', to: 'svc' },
      ],
    });
    expect(r.ok).toBe(true);
  });

  it('carries a fault schedule through', () => {
    const faults = [
      { atMs: 2000, action: 'inject', nodeId: 'db', kind: 'slow', opts: { factor: 4 } },
      { atMs: 5000, action: 'cut', edgeId: 'api->db' },
    ];
    const r = buildTopology({ ...chain, faults });
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.topology.faults).toEqual(faults);
    const plain = buildTopology(chain);
    expect(plain.ok && 'faults' in plain.topology).toBe(false);
  });

  it('names every fault entry it cannot play', () => {
    const r = buildTopology({
      ...chain,
      faults: [
        { atMs: 100, action: 'inject', nodeId: 'cache', kind: 'crash' },
        { atMs: -5, action: 'clear', nodeId: 'api' },
        { atMs: 100, action: 'inject', nodeId: 'api', kind: 'boom' },
        { atMs: 100, action: 'cut', edgeId: 'users->db' },
      ],
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toEqual([
      "faults[0] names node 'cache', but there is no such node.",
      'faults[1] has atMs -5; use a time in milliseconds, 0 or more.',
      'faults[2] has kind "boom"; use crash, slow, errors, partition, crash-instance, restart, pause.',
      "faults[3] names edge 'users->db', but there is no such edge.",
    ]);
    expect(buildTopology({ ...chain, faults: 'crash it' }).ok).toBe(false);
  });

  it('keeps a seed and refuses one the engine would fold', () => {
    const r = buildTopology({ ...chain, seed: 42 });
    expect(r.ok && r.topology.seed).toBe(42);
    const plain = buildTopology(chain);
    expect(plain.ok && 'seed' in plain.topology).toBe(false);
    for (const seed of [-1, 1.5, 2 ** 32, '7']) {
      const bad = buildTopology({ ...chain, seed });
      expect(bad.ok).toBe(false);
      if (bad.ok) continue;
      expect(bad.errors[0]).toMatch(
        /^`seed` is .*; use a whole number from 0 to 4294967295\.$/,
      );
    }
  });

  it('keeps an edge lossRate, drops a zero one, and refuses one outside 0 to 1', () => {
    const lossy = (lossRate: unknown) =>
      buildTopology({
        ...chain,
        edges: [
          { from: 'users', to: 'api' },
          { from: 'api', to: 'db', lossRate },
        ],
      });
    const r = lossy(0.05);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.topology.edges[1]?.lossRate).toBe(0.05);
    expect(r.topology.edges[0] && 'lossRate' in r.topology.edges[0]).toBe(false);
    const zero = lossy(0);
    expect(zero.ok && 'lossRate' in zero.topology.edges[1]!).toBe(false);
    for (const bad of [5, -0.1, '0.1', Number.NaN]) {
      const b = lossy(bad);
      expect(b.ok).toBe(false);
      if (b.ok) continue;
      expect(b.errors[0]).toMatch(
        /^edges\[1\] has lossRate .*; use a fraction from 0 to 1, so 0\.05 drops 5%\.$/,
      );
    }
  });

  it('rejects an empty design', () => {
    expect(buildTopology({ nodes: [] }).ok).toBe(false);
    expect(buildTopology('nodes').ok).toBe(false);
  });
});
