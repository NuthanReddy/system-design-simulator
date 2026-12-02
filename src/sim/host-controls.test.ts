import { describe, expect, it } from 'vitest';
import { isTopology } from '../clipboard';
import { encodeTopology, decodeTopology } from '../share';
import { packTopology, unpackTopology } from '../share/wire';
import { Engine } from './engine';
import { defaultChaosConfig } from './chaos';
import {
  defaultHostControls,
  parseHostControls,
  type HostControlKey,
  type HostControls,
} from './host-controls';
import { makeNode } from './presets';
import { compileTrafficSpec } from './traffic-profile';
import { runInputKey } from './measured-run';
import { SessionHistory, type HistorySnapshot } from '../history';
import type { Topology } from './types';

function enabled(
  key: HostControlKey,
  patch: Record<string, number | string> = {},
): HostControls {
  const controls = defaultHostControls();
  const setting = controls[key]!;
  setting.enabled = true;
  Object.assign(setting.config, patch);
  return controls;
}
function rig(controls?: HostControls): Topology {
  const client = { ...makeNode('client', 0, 0), id: 'client' };
  const host = { ...makeNode('service', 100, 0), id: 'host', label: 'Application' };
  host.config = {
    ...host.config,
    serviceMs: 5,
    serviceCv: 0,
    capacity: 200,
    queueLimit: 10000,
  };
  if (controls) host.config.hostControls = controls;
  const dependency = {
    ...makeNode('service', 200, 0),
    id: 'dependency',
    label: 'Application',
  };
  dependency.config = {
    ...dependency.config,
    serviceMs: 1,
    serviceCv: 0,
    capacity: 200,
  };
  return {
    nodes: [client, host, dependency],
    edges: [
      { id: 'in', from: 'client', to: 'host', weight: 1 },
      { id: 'out', from: 'host', to: 'dependency', weight: 1 },
    ],
  };
}
function engine(design: Topology, durationS = 10, rps = 200): Engine {
  const result = new Engine(design, 9);
  result.beginTrafficRun(
    compileTrafficSpec(
      { version: 1, baseline: { kind: 'steady', rps }, surges: [] },
      42,
      durationS,
      0,
      [{ id: 'client', weight: 1 }],
    ),
  );
  return result;
}
function advance(e: Engine, seconds: number): void {
  const end = e.now + seconds * 1000;
  while (e.now < end) e.advance(Math.min(100, end - e.now));
}

describe('host-owned controls use actual primary runtime scopes', () => {
  it('limits inbound host admissions without changing offered demand or another identically named service', () => {
    const e = engine(rig(enabled('rateLimiter', { rateLimitRps: 20, burst: 1 })));
    advance(e, 3);
    const s = e.snapshot();
    expect(s.system.totalRequests).toBeGreaterThan(500);
    expect(s.nodes.dependency.totalCompleted).toBeLessThan(65);
    expect(s.nodes.dependency.totalCompleted).toBeGreaterThan(50);
    expect(s.nodes.host.hostControls?.rateLimiter?.throttledRate).toBeGreaterThan(100);
    expect(s.nodes.dependency.hostControls).toBeUndefined();
  });

  it('uses priority-aware load shedding at inbound admission (no operation identity inferred)', () => {
    const e = engine(
      rig(
        enabled('loadShedder', {
          rateLimitRps: 30,
          burst: 10,
          lowPriorityShare: 1,
          priorityReserve: 1,
        }),
      ),
    );
    advance(e, 2);
    expect(e.snapshot().failuresByReason.deprioritized).toBeGreaterThan(300);
    expect(e.snapshot().nodes.dependency.totalCompleted).toBe(0);
    expect(
      e.snapshot().nodes.host.hostControls?.loadShedder?.lowSheddedRate,
    ).toBeGreaterThan(100);
  });

  it('trips a dependency circuit after failed attempts, not before the host performs its own work', () => {
    const design = rig(enabled('circuitBreaker', { errorThreshold: 0, openMs: 10000 }));
    design.nodes[2].config.errorRate = 1;
    const e = engine(design);
    advance(e, 2);
    const s = e.snapshot();
    expect(s.nodes.host.arrivalRate).toBeGreaterThan(100);
    expect(s.nodes.dependency.arrivalRate).toBe(0);
    expect(s.failuresByReason.rejected).toBeGreaterThan(300);
    expect(s.nodes.host.hostControls?.circuitBreaker?.breakerState).toBe('open');
  });

  it('bounds outstanding dependency groups with one host-owned bulkhead, preserving every fan-out edge', () => {
    const design = rig(enabled('bulkhead', { bulkheadMax: 1 }));
    design.nodes[2].config.serviceMs = 200;
    const other = { ...makeNode('service', 300, 0), id: 'other' };
    other.config = { ...other.config, serviceMs: 200, serviceCv: 0, capacity: 200 };
    design.nodes.push(other);
    design.edges.push({ id: 'out-other', from: 'host', to: 'other', weight: 1 });
    const e = engine(design);
    advance(e, 2);
    const s = e.snapshot();
    expect(s.failuresByReason['bulkhead-full']).toBeGreaterThan(250);
    expect(s.nodes.host.hostControls?.bulkhead?.bulkheadInFlight).toBeLessThanOrEqual(
      1,
    );
    expect(s.nodes.dependency.totalCompleted).toBe(s.nodes.other.totalCompleted);
    expect(s.nodes.dependency.totalCompleted).toBeGreaterThan(5);
    expect(e.exportTopology().nodes).toHaveLength(4);
    expect(e.exportTopology().edges).toHaveLength(3);
  });

  it('uses the real bulkhead acquire timeout and resumes waiters safely when disabled', () => {
    const controls = enabled('bulkhead', {
      bulkheadMax: 1,
      bulkheadMode: 'wait',
      acquireQueueMax: 10,
      acquireTimeoutMs: 50,
    });
    const design = rig(controls);
    design.nodes[2].config.serviceMs = 500;
    const e = engine(design);
    advance(e, 0.3);
    expect(e.snapshot().failuresByReason['acquire-timeout']).toBeGreaterThan(0);
    expect(
      e.snapshot().nodes.host.hostControls?.bulkhead?.bulkheadWaiting,
    ).toBeGreaterThan(0);
    controls.bulkhead!.enabled = false;
    e.updateNodeConfig('host', { hostControls: controls });
    advance(e, 1);
    expect(e.snapshot().nodes.host.hostControls?.bulkhead?.enabled).toBe(false);
    expect(e.snapshot().nodes.dependency.totalCompleted).toBeGreaterThan(10);
    expect(e.exportTopology().nodes[1].config.hostControls?.bulkhead?.config).toEqual(
      controls.bulkhead!.config,
    );
  });

  it('autoscaling acts only on the host fleet, includes warmup and cancels pending work on disable', () => {
    const controls = enabled('autoscaler', {
      minCapacity: 1,
      maxCapacity: 8,
      cooldownMs: 100,
      warmupMs: 500,
    });
    const design = rig(controls);
    design.nodes[1].config.capacity = 1;
    design.nodes[1].config.serviceMs = 100;
    const e = engine(design);
    advance(e, 0.9);
    expect(
      e.snapshot().nodes.host.hostControls?.autoscaler?.pendingInstances,
    ).toBeGreaterThan(0);
    expect(e.snapshot().nodes.host.instances).toBe(1);
    advance(e, 1);
    expect(e.snapshot().nodes.host.instances).toBeGreaterThan(1);
    expect(e.snapshot().nodes.dependency.instances).toBe(1);
    controls.autoscaler!.enabled = false;
    e.updateNodeConfig('host', { hostControls: controls });
    const instances = e.snapshot().nodes.host.instances;
    expect(instances).toBe(1);
    advance(e, 1);
    expect(e.snapshot().nodes.host.instances).toBe(instances);
    expect(e.exportTopology().nodes[1].config.instances).toBe(
      design.nodes[1].config.instances,
    );
  });

  it.each(['service', 'worker'] as const)(
    'resyncs only the owned autoscaler on manual %s scale edits, even during warmup',
    (kind) => {
      const field = 'instances';
      const controls = enabled('autoscaler', {
        minCapacity: 1,
        maxCapacity: 64,
        cooldownMs: 1000,
        warmupMs: 500,
      });
      controls.rateLimiter!.enabled = true;
      const design = rig(controls);
      design.nodes[1].kind = kind;
      Object.assign(design.nodes[1].config, {
        capacity: 1,
        serviceMs: 100,
        [field]: 3,
      });
      const e = engine(design);
      for (let i = 0; i < 240; i++) {
        advance(e, 1 / 60);
        if (e.snapshot().nodes.host.hostControls?.autoscaler?.scaling) break;
      }
      expect(e.snapshot().nodes.host.hostControls?.autoscaler?.scaling).toBe(true);
      e.updateNodeConfig('host', { [field]: 32 });
      const scaler = e.snapshot().nodes.host.hostControls?.autoscaler;
      expect(scaler?.targetInstances).toBe(32);
      expect(scaler?.watchedInstances).toBe(32);
      expect(scaler?.pendingInstances).toBe(0);
      expect(scaler?.scaling).toBe(false);
      expect(scaler?.phaseRemainingMs).toBe(1000);
      expect(e.exportTopology().nodes[1].config.hostControls).toEqual(controls);
      advance(e, 0.6);
      expect(e.scaleOf('host')).toBe(32);
      e.reset();
      expect(e.scaleOf('host')).toBe(32);
    },
  );

  it.each(['service', 'worker'] as const)(
    'restores authored %s scale immediately when its owned scaler is disabled by a topology edit',
    (kind) => {
      const field = 'instances';
      const controls = enabled('autoscaler', {
        minCapacity: 1,
        maxCapacity: 8,
        cooldownMs: 100,
        warmupMs: 500,
      });
      const design = rig(controls);
      design.nodes[1].kind = kind;
      Object.assign(design.nodes[1].config, {
        capacity: 1,
        serviceMs: 100,
        [field]: 1,
      });
      const e = engine(design);
      advance(e, 1.9);
      expect(e.scaleOf('host')).toBeGreaterThan(1);
      const live = e.scaleOf('host');
      const unrelated = structuredClone(design);
      unrelated.nodes[2].label = 'Renamed dependency';
      e.setTopology(unrelated);
      expect(e.scaleOf('host')).toBe(live);
      controls.autoscaler!.enabled = false;
      e.setTopology(design);
      expect(e.scaleOf('host')).toBe(1);
      advance(e, 0.6);
      expect(e.scaleOf('host')).toBe(1);
      expect(e.exportTopology().nodes[1].config[field]).toBe(1);
    },
  );

  it('region is optional placement with real existing network costs, never a packet-step node', () => {
    const design = rig(enabled('region', { placementRegion: 1, placementZone: 0 }));
    design.nodes[0].config.placementRegion = 0;
    const placed = engine(design);
    advance(placed, 3);
    const plain = engine(rig());
    advance(plain, 3);
    expect(placed.snapshot().system.p50).toBeGreaterThan(
      plain.snapshot().system.p50 + 150,
    );
    expect(placed.exportTopology().nodes).toHaveLength(3);
    expect(placed.exportTopology().nodes[1].config.placementRegion).toBeUndefined();
  });

  it('gateway authentication rejects inbound work and its processing overhead is real when auth succeeds', () => {
    const rejected = engine(
      rig(enabled('apiGateway', { authFailRate: 1, overheadMs: 25 })),
    );
    advance(rejected, 2);
    expect(rejected.snapshot().failuresByReason.unauthorized).toBeGreaterThan(300);
    expect(rejected.snapshot().nodes.dependency.totalCompleted).toBe(0);
    const taxed = engine(rig(enabled('apiGateway', { overheadMs: 25 })));
    const plain = engine(rig());
    advance(taxed, 2);
    advance(plain, 2);
    expect(taxed.snapshot().system.p50 - plain.snapshot().system.p50).toBeCloseTo(
      25,
      8,
    );
  });

  it('sidecar adds real dependency overhead, observes failures, ejects outliers and uses configured retries', () => {
    const taxed = engine(rig(enabled('sidecar', { overheadMs: 20 })));
    const plain = engine(rig());
    advance(taxed, 2);
    advance(plain, 2);
    expect(taxed.snapshot().system.p50 - plain.snapshot().system.p50).toBeCloseTo(
      20,
      8,
    );
    const design = rig(
      enabled('sidecar', { outlierAfter: 2, openMs: 10000, retries: 1 }),
    );
    design.nodes[2].config.errorRate = 1;
    const failing = engine(design);
    advance(failing, 2);
    expect(failing.snapshot().failuresByReason.rejected).toBeGreaterThan(200);
    expect(failing.snapshot().nodes.host.hostControls?.sidecar?.breakerState).toBe(
      'open',
    );
  });

  it('sidecar retry settings create real extra dependency attempts without overwriting the host retry config', () => {
    const a = rig(enabled('sidecar', { outlierAfter: 10000, retries: 0 }));
    const b = rig(enabled('sidecar', { outlierAfter: 10000, retries: 2 }));
    a.nodes[2].config.errorRate = 1;
    b.nodes[2].config.errorRate = 1;
    const plain = engine(a),
      retrying = engine(b);
    advance(plain, 3);
    advance(retrying, 3);
    expect(retrying.snapshot().nodes.dependency.totalFailed).toBeGreaterThan(
      plain.snapshot().nodes.dependency.totalFailed * 2.5,
    );
    expect(retrying.exportTopology().nodes[1].config.retries).toBe(
      a.nodes[1].config.retries,
    );
  });

  it('supports several controls simultaneously without inserting nodes or changing routing', () => {
    const controls = defaultHostControls();
    for (const setting of Object.values(controls))
      if (typeof setting === 'object') setting.enabled = true;
    controls.rateLimiter!.config.rateLimitRps = 10000;
    controls.loadShedder!.config.rateLimitRps = 10000;
    controls.bulkhead!.config.bulkheadMax = 1000;
    const e = engine(rig(controls));
    advance(e, 2);
    const s = e.snapshot();
    expect(s.nodes.host.hostControls?.apiGateway?.enabled).toBe(true);
    expect(s.nodes.host.hostControls?.sidecar?.enabled).toBe(true);
    expect(s.system.p50).toBeCloseTo(9, 8);
    expect(s.nodes.dependency.totalCompleted).toBeGreaterThan(300);
    expect(e.exportTopology().nodes).toHaveLength(3);
    expect(e.exportTopology().edges).toHaveLength(2);
  });

  it('keeps separate pools and buckets for distinct hosts with repeated labels', () => {
    const design = rig(enabled('rateLimiter', { rateLimitRps: 20, burst: 1 }));
    const second = {
      ...design.nodes[1],
      id: 'second',
      config: structuredClone(design.nodes[1].config),
    };
    design.nodes.push(second);
    design.edges.push(
      { id: 'in-second', from: 'client', to: 'second', weight: 1 },
      { id: 'out-second', from: 'second', to: 'dependency', weight: 1 },
    );
    const e = engine(design);
    advance(e, 2);
    expect(e.snapshot().nodes.host.totalCompleted).toBeGreaterThan(30);
    expect(e.snapshot().nodes.second.totalCompleted).toBe(
      e.snapshot().nodes.host.totalCompleted,
    );
    expect(e.snapshot().nodes.dependency.totalCompleted).toBe(
      e.snapshot().nodes.host.totalCompleted * 2,
    );
  });

  it('applies inbound controls to a Worker pulled from a queue as well as a synchronous Service', () => {
    const design = rig(enabled('rateLimiter', { rateLimitRps: 20, burst: 1 }));
    const queue = { ...makeNode('queue', 50, 0), id: 'queue' };
    design.nodes[1].kind = 'worker';
    design.nodes.push(queue);
    design.edges = [
      { id: 'to-queue', from: 'client', to: 'queue', weight: 1 },
      { id: 'consume', from: 'queue', to: 'host', weight: 1 },
      { id: 'out', from: 'host', to: 'dependency', weight: 1 },
    ];
    const e = engine(design);
    advance(e, 3);
    expect(e.snapshot().nodes.host.totalFailed).toBeGreaterThan(300);
    expect(e.snapshot().nodes.dependency.totalCompleted).toBeGreaterThan(30);
    expect(e.snapshot().nodes.dependency.totalCompleted).toBeLessThan(65);
  });
});

describe('host identity, lifecycle and schema boundaries', () => {
  it('disabling sidecar retries cancels future backoff attempts while settling their original failures', () => {
    const controls = enabled('sidecar', {
      overheadMs: 0,
      retries: 2,
      outlierAfter: 1000,
    });
    const design = rig(controls);
    design.nodes[1].config.serviceMs = 0;
    design.nodes[2].config.serviceMs = 0;
    design.nodes[2].config.errorRate = 1;
    const e = engine(design, 0.005, 1000);
    advance(e, 0.005);
    const offered = e.snapshot().system.totalRequests;
    expect(offered).toBeGreaterThan(0);
    expect(e.snapshot().nodes.dependency.totalFailed).toBe(offered);
    expect(e.snapshot().system.totalFailed).toBe(0);
    controls.sidecar!.enabled = false;
    e.updateNodeConfig('host', { hostControls: controls });
    advance(e, 0.2);
    expect(e.snapshot().nodes.dependency.totalFailed).toBe(offered);
    expect(e.snapshot().system.totalFailed).toBe(offered);
  });

  it('enabling inbound controls affects new admission, not already accepted queued requests', () => {
    const design = rig();
    design.nodes[1].config.capacity = 1;
    design.nodes[1].config.serviceMs = 100;
    const e = engine(design, 0.3);
    advance(e, 0.3);
    const accepted = e.snapshot().system.totalRequests;
    expect(e.snapshot().nodes.host.queued).toBeGreaterThan(20);
    e.updateNodeConfig('host', {
      hostControls: enabled('rateLimiter', { rateLimitRps: 1, burst: 1 }),
    });
    advance(e, 8);
    expect(e.snapshot().nodes.dependency.totalCompleted).toBe(accepted);
  });

  it('renameNode changes only display labels while an active measured stream continues', () => {
    const e = engine(rig(enabled('bulkhead', { bulkheadMax: 2 })));
    e.startTally();
    advance(e, 1);
    const before = e.exportTopology();
    const key = runInputKey(before, e.runSeed(), 10);
    const counts = e.snapshot().system.totalRequests;
    expect(e.renameNode('host', 'Named Kubernetes application')).toBe(true);
    expect(e.renameNode('dependency', 'Named Kubernetes application')).toBe(true);
    expect(e.renameNode('missing', 'Anything')).toBe(false);
    expect(e.now).toBe(1000);
    expect(e.snapshot().system.totalRequests).toBe(counts);
    expect(runInputKey(e.exportTopology(), e.runSeed(), 10)).toBe(key);
    expect(e.exportTopology().edges).toEqual(before.edges);
    expect(e.readTally()!.fromMs).toBe(0);
    advance(e, 1);
    expect(e.snapshot().system.totalRequests).toBeGreaterThan(counts);
  });

  it('host deletion during dependency proxy processing settles requests even with no caller timeout', () => {
    const design = rig(enabled('sidecar', { overheadMs: 1000 }));
    design.nodes[0].config.timeoutMs = 0;
    const e = engine(design, 0.2);
    e.startTally();
    advance(e, 0.1);
    e.setTopology({ nodes: [design.nodes[0], design.nodes[2]], edges: [] });
    advance(e, 2);
    expect(e.snapshot().nodes.host).toBeUndefined();
    expect(e.snapshot().failuresByReason['no-route']).toBeGreaterThan(0);
    const tally = e.readTally()!;
    expect(tally.completed + tally.failed).toBe(tally.arrived);
  });

  it('structured off settings survive undo/redo while equal cloned settings are a no-op', () => {
    const topology = rig(defaultHostControls());
    const snapshot = (t: Topology): HistorySnapshot => ({
      topology: structuredClone(t),
      selectedIds: new Set(),
      rps: 200,
      presetId: null,
      challengeId: null,
    });
    const h = new SessionHistory();
    h.commit('unchanged settings', snapshot(topology));
    expect(h.undo(snapshot(topology))).toBeNull();
    const edited = structuredClone(topology);
    edited.nodes[1].config.hostControls!.sidecar!.config.overheadMs = 50;
    h.commit('off settings', snapshot(topology));
    const back = h.undo(snapshot(edited))!;
    expect(back.topology.nodes[1].config.hostControls!.sidecar!.config.overheadMs).toBe(
      1,
    );
    const forward = h.redo(back)!;
    expect(
      forward.topology.nodes[1].config.hostControls!.sidecar!.config.overheadMs,
    ).toBe(50);
    expect(forward.topology.nodes[1].config.hostControls!.sidecar!.enabled).toBe(false);
  });

  it('preserves off settings across toggles and does not mutate caller-owned nested config', () => {
    const controls = enabled('rateLimiter', { rateLimitRps: 10, burst: 1 });
    const e = engine(rig(controls));
    controls.rateLimiter!.config.rateLimitRps = 50000;
    advance(e, 1);
    expect(e.snapshot().nodes.dependency.totalCompleted).toBeLessThan(12);
    const captured = e.exportTopology().nodes[1].config.hostControls!;
    captured.rateLimiter!.enabled = false;
    e.updateNodeConfig('host', { hostControls: captured });
    advance(e, 1);
    expect(e.snapshot().nodes.dependency.totalCompleted).toBeGreaterThan(100);
    const restored = e.exportTopology().nodes[1].config.hostControls!;
    expect(restored.rateLimiter!.config.rateLimitRps).toBe(10);
    restored.rateLimiter!.enabled = true;
    e.updateNodeConfig('host', { hostControls: restored });
    const before = e.snapshot().nodes.dependency.totalCompleted;
    advance(e, 1);
    expect(e.snapshot().nodes.dependency.totalCompleted - before).toBeLessThan(13);
  });

  it('renaming live hosts with duplicate labels preserves their IDs, limiter buckets and modeled input fingerprints', () => {
    const design = rig(enabled('rateLimiter', { rateLimitRps: 20, burst: 1 }));
    const a = engine(design);
    const b = engine(design);
    advance(a, 1);
    advance(b, 1);
    const renamed = b.exportTopology();
    const originalKey = runInputKey(renamed, b.runSeed(), 10);
    renamed.nodes[1].label = 'Anything / repeated';
    renamed.nodes[2].label = 'Anything / repeated';
    expect(runInputKey(renamed, b.runSeed(), 10)).toBe(originalKey);
    b.setTopology(renamed);
    advance(a, 2);
    advance(b, 2);
    expect(b.snapshot().system).toEqual(a.snapshot().system);
    expect(b.snapshot().nodes.host.hostControls).toEqual(
      a.snapshot().nodes.host.hostControls,
    );
    expect(b.exportTopology().edges).toEqual(a.exportTopology().edges);
  });

  it('label-only topology edits do not stop an active experiment after the controller has scaled its host', () => {
    const design = rig(
      enabled('autoscaler', {
        minCapacity: 1,
        maxCapacity: 8,
        cooldownMs: 100,
        warmupMs: 500,
      }),
    );
    design.nodes[1].config.capacity = 1;
    design.nodes[1].config.serviceMs = 100;
    const e = engine(design);
    expect(
      e.startChaos({
        ...defaultChaosConfig(design),
        targets: ['host'],
        baselineMs: 10000,
      }),
    ).toEqual({ ok: true });
    advance(e, 1.9);
    expect(e.snapshot().nodes.host.instances).toBeGreaterThan(1);
    const topology = e.exportTopology();
    const key = runInputKey(topology, e.runSeed(), 10);
    topology.nodes[1].label = 'Arbitrary application';
    e.setTopology(topology);
    expect(e.snapshot().chaos?.phase).toBe('baseline');
    expect(runInputKey(e.exportTopology(), e.runSeed(), 10)).toBe(key);
  });

  it('deleting a host discards its acquire waiters and cannot crosswire a new same-label host', () => {
    const design = rig(
      enabled('bulkhead', {
        bulkheadMax: 1,
        bulkheadMode: 'wait',
        acquireQueueMax: 20,
        acquireTimeoutMs: 1000,
      }),
    );
    design.nodes[2].config.serviceMs = 500;
    const e = engine(design);
    advance(e, 0.2);
    expect(
      e.snapshot().nodes.host.hostControls?.bulkhead?.bulkheadWaiting,
    ).toBeGreaterThan(0);
    const replacement = {
      ...makeNode('service', 0, 0),
      id: 'replacement',
      label: design.nodes[1].label,
    };
    e.setTopology({
      nodes: [design.nodes[0], replacement, design.nodes[2]],
      edges: [
        { id: 'new-in', from: 'client', to: 'replacement', weight: 1 },
        { id: 'new-out', from: 'replacement', to: 'dependency', weight: 1 },
      ],
    });
    advance(e, 2);
    expect(e.snapshot().nodes.host).toBeUndefined();
    expect(e.snapshot().nodes.replacement.hostControls).toBeUndefined();
    expect(e.snapshot().nodes.replacement.totalCompleted).toBeGreaterThan(20);
    expect(e.snapshot().failuresByReason['no-route']).toBeGreaterThan(0);
  });

  it('round-trips enabled and disabled settings through JSON gates and the explicit versioned share tail', async () => {
    const design = rig(enabled('rateLimiter'));
    design.nodes[1].config.hostControls!.sidecar!.config.overheadMs = 77;
    expect(isTopology(JSON.parse(JSON.stringify(design)))).toBe(true);
    const wire = unpackTopology(packTopology(design))!;
    expect(wire.nodes[1].config.hostControls).toEqual(
      design.nodes[1].config.hostControls,
    );
    const shared = await decodeTopology(await encodeTopology(design));
    expect(shared.status).toBe('ok');
    if (shared.status === 'ok')
      expect(shared.topology.nodes[1].config.hostControls).toEqual(
        design.nodes[1].config.hostControls,
      );
  });

  it('rejects unknown host versions/options/config fields and unsupported hosts, rather than silently trimming them', () => {
    expect(parseHostControls({ version: 2 })).toBeNull();
    expect(
      parseHostControls({ version: 1, mystery: { enabled: false, config: {} } }),
    ).toBeNull();
    const controls = enabled('rateLimiter');
    expect(
      parseHostControls({
        ...controls,
        rateLimiter: { enabled: 'yes', config: controls.rateLimiter!.config },
      }),
    ).toBeNull();
    expect(
      parseHostControls({
        ...controls,
        rateLimiter: {
          enabled: false,
          config: { ...controls.rateLimiter!.config, futureField: 1 },
        },
      }),
    ).toBeNull();
    const design = rig(controls);
    design.nodes[1].kind = 'db';
    expect(isTopology(design)).toBe(false);
    expect(() => new Engine(design)).toThrow();
    expect(() => packTopology(design)).toThrow();
  });

  it('keeps legacy control graphs intact on import/share and omitted host controls byte-identical', () => {
    for (const kind of ['ratelimiter', 'breaker', 'autoscaler', 'region'] as const) {
      const gate = { ...makeNode(kind, 100, 0), id: 'legacy' };
      const design = rig();
      design.nodes.push(gate);
      design.edges.push({ id: 'legacy-link', from: gate.id, to: 'host', weight: 1, ...(kind === 'autoscaler' ? { control: true } : {}) });
      const back = unpackTopology(packTopology(design))!;
      expect(back.nodes.map((n) => n.kind)).toEqual(design.nodes.map((n) => n.kind));
      expect(back.nodes.every((n) => n.config.hostControls === undefined)).toBe(true);
      expect(packTopology(back)).toEqual(packTopology(design));
    }
  });
});
