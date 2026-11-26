import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { PRESETS, defaultConfig } from './presets';
import { buildDesignFile, parseDesignFile } from '../designFile';
import { encodeTopology, decodeTopology } from '../share';
import { defaultChaosConfig, parseChaosConfig, planChaos } from './chaos';
import type { ChaosConfig } from './chaos';
import type { Topology } from './types';

function design(): Topology {
  return {
    nodes: [
      {
        id: 'client',
        kind: 'client',
        label: 'Client',
        x: 0,
        y: 0,
        config: { ...defaultConfig('client'), rps: 100, timeoutMs: 100, retries: 0 },
      },
      ...(['api', 'db'] as const).map((id) => ({
        id,
        kind: id === 'api' ? ('service' as const) : ('db' as const),
        label: id,
        x: 200,
        y: 0,
        config: {
          ...defaultConfig(id === 'api' ? 'service' : 'db'),
          serviceMs: 1,
          serviceCv: 0,
          capacity: 64,
          timeoutMs: 100,
          retries: 0,
          placementRegion: 0,
          placementZone: 1,
        },
      })),
    ],
    edges: [
      { id: 'entry', from: 'client', to: 'api', weight: 1 },
      { id: 'data', from: 'api', to: 'db', weight: 1 },
    ],
    seed: 7,
  };
}
function config(t: Topology, patch: Partial<ChaosConfig> = {}): ChaosConfig {
  return {
    ...defaultChaosConfig(t),
    targets: ['api'],
    baselineMs: 1000,
    intervalMs: 2000,
    durationMs: 1000,
    recoveryMs: 1000,
    rounds: 2,
    ...patch,
  };
}
function advance(engine: Engine, ms: number, step = 25) {
  const end = engine.now + ms;
  while (engine.now < end) engine.advance(Math.min(step, end - engine.now));
  return structuredClone(engine.snapshot());
}

describe('browser-local chaos experiments', () => {
  it('preserves a versioned configuration through files and share links without auto-start', async () => {
    const t = design();
    t.chaos = config(t);
    const file = parseDesignFile(buildDesignFile(t));
    expect(file).toMatchObject({ ok: true, topology: { chaos: t.chaos } });
    const shared = await decodeTopology(await encodeTopology(t));
    expect(shared.status).toBe('ok');
    if (shared.status !== 'ok') throw new Error('share did not decode');
    expect(shared.topology.chaos).toEqual({
      ...t.chaos,
      targets: [shared.topology.nodes[1].id],
    });
    const idle = advance(new Engine(shared.topology), 6000);
    expect(idle.chaos).toBeUndefined();
    expect(idle.activeFailures).toEqual([]);
  });

  it('never calls an all-failing baseline healthy even with a 100% error budget', () => {
    const t = design();
    t.nodes[1].config.errorRate = 1;
    const engine = new Engine(t);
    engine.startChaos(config(t, { maxErrorRate: 1 }));
    const report = advance(engine, 2000).chaos;
    expect(report?.phase).toBe('aborted');
    expect(report?.measurements[0]).toMatchObject({
      p99Ms: null,
      verdict: 'no-samples',
      errorRate: 1,
    });
  });

  it('runs the discoverable failure example before and after the reviewed spare with its unchanged hypothesis', () => {
    const t = structuredClone(
      PRESETS.find((preset) => preset.id === 'chaos-resilience')!.topology,
    );
    const c = t.chaos!;
    const engine = new Engine(t);
    engine.startChaos(c);
    const before = advance(engine, 14000).chaos;
    expect(
      before?.measurements.some(
        (phase) => phase.phase === 'fault' && phase.verdict === 'fail',
      ),
    ).toBe(true);
    t.nodes.find((node) => node.id === 'api')!.config.instances = 2;
    engine.setTopology(t);
    engine.startChaos(c);
    const after = advance(engine, 14000).chaos;
    expect(after?.measurements.every((phase) => phase.verdict === 'pass')).toBe(true);
    expect(after?.config).toEqual(before?.config);
  });
  it('uses a bounded seed-stable plan and actual event-clock phases independent of frame size', () => {
    const t = design();
    const c = config(t);
    expect(planChaos(t, c)).toEqual(planChaos(t, c));
    const a = new Engine(t);
    const b = new Engine(t);
    expect(a.startChaos(c).ok).toBe(true);
    expect(b.startChaos(c).ok).toBe(true);
    const report = advance(a, 6000).chaos;
    expect(report).toEqual(advance(b, 6000, 137).chaos);
    expect(report?.phase).toBe('complete');
    expect(report?.timeline.filter((event) => event.action === 'inject')).toHaveLength(
      2,
    );
    expect(report?.measurements[0].verdict).toBe('pass');
    expect(
      report?.measurements.some(
        (phase) => phase.phase === 'fault' && phase.verdict === 'fail',
      ),
    ).toBe(true);
    expect(report?.measurements.at(-1)?.verdict).toBe('pass');
    expect(a.snapshot().activeFailures).toEqual([]);
  });

  it('aborts before injection when steady-state hypothesis already fails', () => {
    const t = design();
    t.nodes[1].config.errorRate = 1;
    const engine = new Engine(t);
    engine.startChaos(config(t));
    const report = advance(engine, 2000).chaos;
    expect(report?.phase).toBe('aborted');
    expect(report?.timeline.some((event) => event.action === 'inject')).toBe(false);
    expect(report?.measurements[0].errorRate).toBe(1);
    expect(engine.snapshot().activeFailures).toEqual([]);
  });

  it('skips manually faulted targets and never calls a skipped injection a pass', () => {
    const t = design();
    const engine = new Engine(t);
    engine.startChaos(config(t));
    advance(engine, 500);
    engine.injectFailure('api', 'slow', { factor: 2 });
    const snapshot = advance(engine, 5500);
    expect(snapshot.activeFailures).toMatchObject([
      { nodeId: 'api', kind: 'slow', factor: 2 },
    ]);
    expect(
      snapshot.chaos?.measurements
        .filter((phase) => phase.phase === 'fault')
        .every((phase) => phase.verdict === 'not-exercised'),
    ).toBe(true);
  });

  it('stops future injections and preserves a manual replacement of an owned node fault', () => {
    const t = design();
    const engine = new Engine(t);
    engine.startChaos(config(t));
    advance(engine, 1100);
    expect(engine.snapshot().activeFailures[0]?.kind).toBe('crash-instance');
    engine.injectFailure('api', 'slow', { factor: 3 });
    engine.stopChaos();
    const snapshot = advance(engine, 7000);
    expect(snapshot.activeFailures).toMatchObject([
      { nodeId: 'api', kind: 'slow', factor: 3 },
    ]);
    expect(snapshot.chaos?.phase).toBe('aborted');
    expect(
      snapshot.chaos?.timeline.filter((event) => event.action === 'inject'),
    ).toHaveLength(1);
  });

  it('preserves a manually restored-and-recut connection during cleanup', () => {
    const t = design();
    const engine = new Engine(t);
    engine.startChaos(config(t, { kind: 'network-partition', targets: ['data'] }));
    advance(engine, 1100);
    expect(engine.activeCuts()).toContain('data');
    engine.restoreEdge('data');
    engine.cutEdge('data');
    engine.stopChaos();
    expect(engine.activeCuts()).toContain('data');
  });

  it.each([
    ['api', { instances: 3 }, 'instance-crash', ['api']],
    ['client', { rps: 200 }, 'instance-crash', ['api']],
    ['client', { rps: 200 }, 'network-partition', ['data']],
  ] as const)(
    'aborts and restores owned %s faults before a config edit (%j, %s)',
    (id, patch, kind, targets) => {
      const t = design();
      const engine = new Engine(t);
      expect(engine.startChaos(config(t, { kind, targets: [...targets] })).ok).toBe(
        true,
      );
      advance(engine, 1100);
      expect(engine.activeFailures().length + engine.activeCuts().length).toBe(1);
      engine.updateNodeConfig(id, patch);
      expect(engine.activeFailures()).toEqual([]);
      expect(engine.activeCuts()).toEqual([]);
      expect(
        engine.exportTopology().nodes.find((node) => node.id === id)?.config,
      ).toMatchObject(patch);
      const report = advance(engine, 7000).chaos;
      expect(report?.phase).toBe('aborted');
      expect(report?.timeline.at(-1)).toMatchObject({
        action: 'abort',
        targets: [...targets],
        detail: 'Design changed. Review the remedy, then rerun the same experiment.',
      });
      expect(
        report?.timeline.filter((event) => event.action === 'inject'),
      ).toHaveLength(1);
    },
  );

  it('preserves manual replacements when a config edit aborts a run', () => {
    const t = design();
    const engine = new Engine(t);
    engine.startChaos(
      config(t, { kind: 'zone-outage', region: 0, zone: 1, maxTargets: 2 }),
    );
    advance(engine, 1100);
    engine.injectFailure('api', 'slow', { factor: 3 });
    engine.updateNodeConfig('api', { instances: 3 });
    expect(engine.activeFailures()).toMatchObject([
      { nodeId: 'api', kind: 'slow', factor: 3 },
    ]);
    expect(engine.snapshot().chaos?.timeline.at(-1)?.targets).toEqual(['db']);
  });

  it('does not abort for unchanged or missing-node config patches', () => {
    const t = design();
    const engine = new Engine(t);
    engine.startChaos(config(t));
    advance(engine, 1100);
    engine.updateNodeConfig('api', {});
    engine.updateNodeConfig('api', { serviceMs: 1 });
    engine.updateNodeConfig('client', { rps: 100 });
    engine.updateNodeConfig('missing', { instances: 3 });
    expect(engine.snapshot().chaos?.phase).toBe('fault');
    expect(advance(engine, 5000).chaos?.phase).toBe('complete');
  });

  it('preserves a manual recut when a workload edit aborts the experiment', () => {
    const t = design();
    const engine = new Engine(t);
    engine.startChaos(config(t, { kind: 'network-partition', targets: ['data'] }));
    advance(engine, 1100);
    engine.restoreEdge('data');
    engine.cutEdge('data');
    engine.updateNodeConfig('client', { rps: 200 });
    expect(engine.activeCuts()).toEqual(['data']);
    const report = advance(engine, 7000).chaos;
    expect(report?.phase).toBe('aborted');
    expect(report?.timeline.at(-1)?.targets).toEqual([]);
  });

  it('requires the complete region/zone outage to fit its blast-radius bound', () => {
    const t = design();
    const c = config(t, { kind: 'zone-outage', region: 0, zone: 1 });
    const engine = new Engine(t);
    advance(engine, 500);
    expect(engine.startChaos(c)).toMatchObject({ ok: false });
    expect(engine.now).toBe(500);
    expect(engine.startChaos({ ...c, maxTargets: 2 }).ok).toBe(true);
    const fault = advance(engine, 1100);
    expect(fault.activeFailures.map((failure) => failure.nodeId).sort()).toEqual([
      'api',
      'db',
    ]);
    expect(advance(engine, 5000).activeFailures).toEqual([]);
  });

  it('repeats the same hypothesis after an explicit spare-instance remedy', () => {
    const t = design();
    const c = config(t);
    const engine = new Engine(t);
    engine.startChaos(c);
    const before = advance(engine, 6000).chaos;
    expect(
      before?.measurements.some(
        (phase) => phase.phase === 'fault' && phase.verdict === 'fail',
      ),
    ).toBe(true);
    t.nodes[1].config.instances = 3;
    engine.setTopology(t);
    engine.startChaos(c);
    const after = advance(engine, 6000).chaos;
    expect(after?.previous?.config).toEqual(c);
    expect(after?.previous?.workloadSeed).toBe(after?.workloadSeed);
    expect(
      after?.measurements
        .filter((phase) => phase.phase === 'fault')
        .every((phase) => phase.verdict === 'pass'),
    ).toBe(true);
  });

  it('marks probabilistically skipped rounds unexercised and rejects invalid settings', () => {
    const t = design();
    const c = config(t, { probability: 0 });
    const engine = new Engine(t);
    engine.startChaos(c);
    const report = advance(engine, 6000).chaos;
    expect(report?.timeline.filter((event) => event.action === 'inject')).toHaveLength(
      0,
    );
    expect(
      report?.measurements
        .filter((phase) => phase.phase === 'fault')
        .every((phase) => phase.verdict === 'not-exercised'),
    ).toBe(true);
    expect(parseChaosConfig({ ...c, durationMs: 3000 })).toBeNull();
    expect(parseChaosConfig({ ...c, seed: -1 })).toBeNull();
    expect(planChaos(t, { ...c, targets: ['missing'] }).ok).toBe(false);
  });
});
