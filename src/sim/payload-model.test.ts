import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { makeNode, PRESETS } from './presets';
import { LinkSerializer, parseBandwidthGbps } from './network';
import { parseMemoryConfig } from './memory';
import { defaultHostControls, parseHostControls } from './host-controls';
import {
  compileTrafficSpec,
  parseTrafficProfile,
  parseRunTrafficSpec,
} from './traffic-profile';
import type { Topology } from './types';

function design(): Topology {
  const client = { ...makeNode('client', 0, 0), id: 'client' };
  const service = { ...makeNode('service', 200, 0), id: 'svc' };
  client.config = { ...client.config, rps: 10, timeoutMs: 0, retries: 0 };
  service.config = {
    ...service.config,
    serviceMs: 1,
    serviceCv: 0,
    capacity: 100,
    queueLimit: 100,
    errorRate: 0,
    timeoutMs: 0,
    retries: 0,
  };
  return {
    nodes: [client, service],
    edges: [{ id: 'e', from: 'client', to: 'svc', weight: 1 }],
  };
}
function advance(engine: Engine, ms: number): void {
  for (let i = 0; i < ms / 10; i++) engine.advance(10);
}
describe('full duplex bandwidth', () => {
  it.each([
    [1, 8],
    [100, 0.08],
    [1000, 0.008],
  ])('serializes 1MB at %s Gbps in %s ms', (rate, ms) => {
    expect(new LinkSerializer().transmit(0, 1000000, rate)?.delayMs).toBe(ms);
  });
  it('uses independent FIFO directions and tail-drops without extending clocks', () => {
    const link = new LinkSerializer();
    expect(link.transmit(0, 1000000, 1)).toEqual({ delayMs: 8, waitMs: 0 });
    expect(link.transmit(0, 1000000, 1)).toEqual({ delayMs: 16, waitMs: 8 });
    expect(link.transmit(0, 1000000, 1, true)).toEqual({ delayMs: 8, waitMs: 0 });
    expect(link.transmit(0, 40000000, 1)).toBeNull();
    expect(link.fwdFreeAtMs).toBe(16);
  });
  it.each([0, NaN, Infinity, 0.0009, 100001])(
    'rejects invalid bandwidth %s',
    (value) => {
      expect(parseBandwidthGbps(value)).toBeNull();
      const t = design();
      t.edges[0].bandwidthGbps = value;
      expect(() => new Engine(t)).toThrow();
    },
  );
  it.each([1, 100, 1000])(
    'includes both directions in real latency at %s Gbps',
    (rate) => {
      const t = design();
      t.nodes[0].config.rps = 1;
      t.edges[0].bandwidthGbps = rate;
      t.packetSize = { kind: 'fixed', requestBytes: 1000000, responseBytes: 2000000 };
      const engine = new Engine(t, 17);
      while (engine.snapshot().system.goodputRps === 0 && engine.now < 5000)
        engine.advance(1);
      expect(engine.snapshot().system.p50).toBeCloseTo(1 + 24 / rate, 8);
      const net = engine.snapshot().network!.e;
      expect(net.requestBytesSerialized).toBe(1000000);
      expect(net.responseBytesSerialized).toBe(2000000);
      expect(net.throughputGbps).toBe(Math.max(net.requestGbps!, net.responseGbps!));
    },
  );
  it.each(['request', 'response'])(
    'cleans up a %s tail drop before root completion',
    (direction) => {
      const t = design();
      t.edges[0].bandwidthGbps = 0.001;
      t.packetSize = {
        kind: 'fixed',
        requestBytes: direction === 'request' ? 104857600 : 64,
        responseBytes: direction === 'response' ? 104857600 : 64,
      };
      const engine = new Engine(t, 7);
      engine.startTally();
      advance(engine, 1000);
      expect(engine.readTally()!.failuresByReason.bandwidth).toBeGreaterThan(0);
      expect(engine.snapshot().nodes.svc.totalCompleted > 0).toBe(
        direction === 'response',
      );
      expect(engine.snapshot().network!.e.bandwidthDropRate).toBeGreaterThan(0);
    },
  );
  it('prunes link counters and resets serializer clocks', () => {
    const t = design();
    t.edges[0].bandwidthGbps = 1;
    const engine = new Engine(t, 7);
    advance(engine, 500);
    expect(engine.snapshot().network!.e.requestBytesSerialized).toBeGreaterThan(0);
    engine.reset();
    expect(engine.snapshot().network!.e.requestBytesSerialized).toBe(0);
    engine.setTopology({ ...t, edges: [] });
    expect(engine.snapshot().network?.e).toBeUndefined();
  });
});
describe('payload isolation and memory', () => {
  it.each(PRESETS)(
    'keeps complete $id snapshots identical with all payload fields unset',
    (preset) => {
      const t = structuredClone(preset.topology),
        unset = structuredClone(t);
      unset.packetSize = undefined;
      for (const edge of unset.edges) edge.bandwidthGbps = undefined;
      for (const node of unset.nodes)
        Object.assign(node.config, {
          memoryMb: undefined,
          baseMemoryMb: undefined,
          memoryWorkingSetMultiplier: undefined,
          memoryPerReqKb: undefined,
        });
      const a = new Engine(t, 42),
        b = new Engine(unset, 42);
      advance(a, 2000);
      advance(b, 2000);
      expect(b.snapshot()).toEqual(a.snapshot());
    },
  );
  it('preserves exact legacy snapshots when all optional fields are explicitly unset', () => {
    const t = design(),
      unset = structuredClone(t);
    unset.packetSize = undefined;
    unset.edges[0].bandwidthGbps = undefined;
    Object.assign(unset.nodes[1].config, {
      memoryMb: undefined,
      baseMemoryMb: undefined,
      memoryWorkingSetMultiplier: undefined,
      memoryPerReqKb: undefined,
    });
    const a = new Engine(t, 44),
      b = new Engine(unset, 44);
    advance(a, 2000);
    advance(b, 2000);
    expect(b.snapshot()).toEqual(a.snapshot());
    expect(b.packetSizeDistribution()).toBeNull();
  });
  it('has identical arrival/service outcomes with an isolated varying packet stream', () => {
    const t = design();
    t.nodes[1].config.serviceCv = 1;
    const a = new Engine(t, 44),
      b = new Engine(t, 44);
    b.setPacketSize({
      kind: 'uniform',
      minRequestBytes: 64,
      maxRequestBytes: 104857600,
      minResponseBytes: 64,
      maxResponseBytes: 104857600,
    });
    advance(a, 5000);
    advance(b, 5000);
    expect(b.snapshot().nodes).toEqual(a.snapshot().nodes);
    const {
      offeredGbps: _offered,
      servedGbps: _served,
      ...system
    } = b.snapshot().system;
    expect(system).toEqual(a.snapshot().system);
    a.setPacketSize(null);
    expect(a.exportTopology().packetSize).toBeUndefined();
  });
  it('validates explicit memory at boundaries without injecting legacy defaults', () => {
    expect(parseMemoryConfig({ capacity: 1 })).toEqual({});
    expect(
      parseMemoryConfig(
        {
          memoryMb: undefined,
          baseMemoryMb: undefined,
          memoryPerReqKb: undefined,
          memoryWorkingSetMultiplier: undefined,
        },
        'service',
      ),
    ).toEqual({});
    expect(parseMemoryConfig({ memoryMb: undefined }, 'db')).toEqual({});
    expect(parseMemoryConfig({ memoryMb: 64, baseMemoryMb: 64 }, 'service')).toBeNull();
    expect(parseMemoryConfig({ memoryMb: 64 }, 'db')).toBeNull();
    expect(parseMemoryConfig({ memoryMb: 63 }, 'service')).toBeNull();
    expect(parseMemoryConfig({ memoryPerReqKb: -1 })).toBeNull();
    const t = design();
    t.nodes[1].config.memoryMb = 63;
    expect(() => new Engine(t)).toThrow();
  });
  it('large packets cause OOM while CPU remains low, then drain to the baseline', () => {
    const t = design();
    t.packetSize = { kind: 'fixed', requestBytes: 8388608, responseBytes: 8388608 };
    t.nodes[0].config.rps = 40;
    Object.assign(t.nodes[1].config, {
      memoryMb: 64,
      baseMemoryMb: 8,
      serviceMs: 1000,
    });
    const engine = new Engine(t, 7);
    engine.startTally();
    advance(engine, 2000);
    expect(engine.readTally()!.failuresByReason.oom).toBeGreaterThan(0);
    expect(engine.snapshot().nodes.svc.utilization).toBeLessThan(0.03);
    expect(engine.snapshot().nodes.svc.memoryUsedMb).toBeGreaterThan(32);
    engine.updateNodeConfig('client', { rps: 0 });
    advance(engine, 2000);
    expect(engine.snapshot().nodes.svc.memoryUsedMb).toBe(8);
    engine.reset();
    expect(engine.snapshot().nodes.svc.memoryUsedMb).toBe(8);
  });
  it('small packets remain CPU-bound instead of manufacturing OOM', () => {
    const t = design();
    t.packetSize = { kind: 'fixed', requestBytes: 64, responseBytes: 64 };
    t.nodes[0].config.rps = 100;
    Object.assign(t.nodes[1].config, {
      memoryMb: 64,
      baseMemoryMb: 0,
      serviceMs: 100,
      capacity: 2,
    });
    const engine = new Engine(t, 7);
    engine.startTally();
    advance(engine, 3000);
    expect(engine.snapshot().nodes.svc.utilization).toBeGreaterThan(0.9);
    expect(engine.readTally()!.failuresByReason.oom ?? 0).toBe(0);
    expect(engine.snapshot().nodes.svc.memoryUsedMb).toBeLessThan(10);
  });
  it('uses default packet sizes and a clamped baseline only when memory is opted in', () => {
    const t = design();
    t.nodes[1].config.memoryMb = 64;
    const engine = new Engine(t, 7);
    expect(engine.packetSizeDistribution()).toEqual({
      kind: 'fixed',
      requestBytes: 4096,
      responseBytes: 16384,
    });
    expect(engine.snapshot().nodes.svc.memoryUsedMb).toBeCloseTo(57.6, 8);
  });
  it.each(['timeout', 'crash', 'remove'] as const)(
    'releases reservations through %s and eventual draining',
    (action) => {
      const t = design();
      Object.assign(t.nodes[1].config, {
        memoryMb: 512,
        baseMemoryMb: 8,
        serviceMs: 500,
      });
      if (action === 'timeout') t.nodes[0].config.timeoutMs = 10;
      const engine = new Engine(t, 7);
      advance(engine, 300);
      expect(engine.snapshot().nodes.svc.memoryUsedMb).toBeGreaterThan(8);
      engine.updateNodeConfig('client', { rps: 0 });
      if (action === 'crash') engine.injectFailure('svc', 'crash');
      if (action === 'remove')
        engine.setTopology({
          ...engine.exportTopology(),
          nodes: [t.nodes[0]],
          edges: [],
        });
      advance(engine, 1000);
      if (action === 'remove') expect(engine.snapshot().nodes.svc).toBeUndefined();
      else if (action === 'timeout')
        expect(engine.snapshot().nodes.svc.memoryUsedMb).toBe(8);
      else expect(engine.snapshot().nodes.svc.memoryUsedMb).toBe(0);
    },
  );
  it('preserves the parent reservation while a child owns its separate working set', () => {
    const t = design();
    const worker = { ...makeNode('worker', 400, 0), id: 'worker' };
    worker.config = {
      ...worker.config,
      capacity: 100,
      memoryMb: 512,
      baseMemoryMb: 0,
      serviceMs: 1000,
      serviceCv: 0,
      errorRate: 0,
    };
    Object.assign(t.nodes[1].config, { memoryMb: 512, baseMemoryMb: 0 });
    t.nodes.push(worker);
    t.edges.push({ id: 'dep', from: 'svc', to: 'worker', weight: 1 });
    const engine = new Engine(t, 7);
    advance(engine, 400);
    const parent = engine.snapshot().nodes.svc,
      child = engine.snapshot().nodes.worker;
    expect(parent.waitingOnDownstream).toBeGreaterThan(0);
    expect(parent.memoryUsedMb).toBeCloseTo(parent.waitingOnDownstream! * 0.1015625, 8);
    expect(child.memoryUsedMb).toBeCloseTo(child.inFlight * 0.1015625, 8);
    engine.injectFailure('svc', 'crash');
    expect(engine.snapshot().nodes.svc.memoryUsedMb).toBe(0);
    expect(engine.snapshot().nodes.worker.memoryUsedMb).toBeGreaterThan(0);
    engine.updateNodeConfig('client', { rps: 0 });
    advance(engine, 2000);
    expect(engine.snapshot().nodes.worker.memoryUsedMb).toBe(0);
  });
  it('carries buffered packets through a limited pull link and reserves worker memory', () => {
    const t = design();
    const queue = { ...makeNode('queue', 200, 0), id: 'queue' };
    const worker = { ...makeNode('worker', 400, 0), id: 'worker' };
    worker.config = {
      ...worker.config,
      memoryMb: 128,
      baseMemoryMb: 0,
      serviceMs: 1000,
      serviceCv: 0,
      capacity: 100,
      errorRate: 0,
    };
    t.nodes = [t.nodes[0], queue, worker];
    t.edges = [
      { id: 'enqueue', from: 'client', to: 'queue', weight: 1 },
      { id: 'pull', from: 'queue', to: 'worker', weight: 1, bandwidthGbps: 100 },
    ];
    t.packetSize = { kind: 'fixed', requestBytes: 1048576, responseBytes: 1048576 };
    const engine = new Engine(t, 7);
    advance(engine, 400);
    const stats = engine.snapshot().nodes.worker;
    expect(stats.inFlight).toBeGreaterThan(0);
    expect(stats.memoryUsedMb).toBeCloseTo(stats.inFlight * 4.0625, 8);
    expect(engine.snapshot().network!.pull.requestBytesSerialized).toBeGreaterThan(0);
    engine.updateNodeConfig('client', { rps: 0 });
    advance(engine, 2000);
    expect(engine.snapshot().nodes.worker.memoryUsedMb).toBe(0);
  });
  it('releases the killed instance working sets without dropping survivor ownership', () => {
    const t = design();
    Object.assign(t.nodes[1].config, {
      memoryMb: 64,
      baseMemoryMb: 0,
      instances: 2,
      serviceMs: 1000,
      capacity: 2,
    });
    t.packetSize = { kind: 'fixed', requestBytes: 8388608, responseBytes: 8388608 };
    t.nodes[0].config.rps = 40;
    const engine = new Engine(t, 7);
    advance(engine, 400);
    expect(engine.snapshot().nodes.svc.memoryUsedMb).toBeGreaterThan(64);
    engine.injectFailure('svc', 'crash-instance');
    const memory = engine.snapshot().nodes.svc.memoryUsedMb!;
    expect(memory).toBeGreaterThan(0);
    expect(memory).toBeLessThan(64);
    engine.updateNodeConfig('client', { rps: 0 });
    advance(engine, 2000);
    expect(engine.snapshot().nodes.svc.memoryUsedMb).toBe(0);
  });
});
describe('memory scaling', () => {
  function scaled(): Topology {
    const t = design();
    const db = { ...makeNode('db', 400, 0), id: 'db' };
    db.config = {
      ...db.config,
      capacity: 200,
      serviceMs: 1000,
      serviceCv: 0,
      errorRate: 0,
    };
    t.nodes.push(db);
    t.edges.push({ id: 'dep', from: 'svc', to: 'db', weight: 1 });
    t.packetSize = { kind: 'fixed', requestBytes: 4194304, responseBytes: 4194304 };
    const controls = defaultHostControls();
    controls.autoscaler!.enabled = true;
    Object.assign(controls.autoscaler!.config, {
      metric: 'memory',
      targetMemoryUtil: 0.5,
      cooldownMs: 200,
      warmupMs: 100,
      maxCapacity: 32,
    });
    Object.assign(t.nodes[1].config, {
      memoryMb: 64,
      baseMemoryMb: 0,
      memoryPerReqKb: 0,
      hostControls: controls,
    });
    return t;
  }
  it.each(['service', 'worker'] as const)(
    'initializes paused/reset %s memory observations from the real fleet',
    (kind) => {
      const t = scaled();
      t.nodes[1].kind = kind;
      Object.assign(t.nodes[1].config, {
        memoryMb: 512,
        baseMemoryMb: 128,
        instances: 1,
      });
      const engine = new Engine(t, 19);
      for (let i = 0; i < 2; i++) {
        const snapshot = engine.snapshot();
        const stats = snapshot.nodes.svc;
        const control = stats.hostControls!.autoscaler!;
        expect(stats.memoryUsedMb).toBe(128);
        expect(stats.memoryUtilization).toBe(0.25);
        expect(engine.memoryUtilizationOf('svc')).toBe(0.25);
        expect(control.watchedId).toBe('svc');
        expect(control.watchedInstances).toBe(1);
        expect(control.targetInstances).toBe(1);
        expect(control.watchedMemoryUtil).toBe(0.25);
        expect(control.memoryUnconfigured).toBe(false);
        expect(control.scalePhase).toBe('observing');
        advance(engine, 1000);
        engine.reset();
      }
    },
  );
  it('initializes paused observations when memory is enabled on an existing CPU controller', () => {
    const t = scaled();
    delete t.nodes[1].config.memoryMb;
    delete t.nodes[1].config.hostControls!.autoscaler!.config.metric;
    const engine = new Engine(t, 19);
    const controls = structuredClone(t.nodes[1].config.hostControls!);
    controls.autoscaler!.config.metric = 'memory';
    engine.updateNodeConfig('svc', {
      memoryMb: 512,
      baseMemoryMb: 128,
      hostControls: controls,
    });
    const state = engine.snapshot().nodes.svc;
    expect(state.memoryUtilization).toBe(0.25);
    expect(state.hostControls!.autoscaler!.watchedInstances).toBe(1);
    expect(state.hostControls!.autoscaler!.targetInstances).toBe(1);
    expect(state.hostControls!.autoscaler!.watchedMemoryUtil).toBe(0.25);
    expect(state.hostControls!.autoscaler!.memoryUnconfigured).toBe(false);
  });
  it('scales parked memory up and drains down while CPU is below 30%', () => {
    const engine = new Engine(scaled(), 19);
    advance(engine, 6000);
    expect(engine.scaleOf('svc')).toBeGreaterThan(1);
    expect(engine.snapshot().nodes.svc.utilization).toBeLessThan(0.3);
    expect(engine.snapshot().nodes.svc.hostControls!.autoscaler!.watchedMetric).toBe(
      'memory',
    );
    engine.updateNodeConfig('client', { rps: 0 });
    advance(engine, 8000);
    expect(engine.scaleOf('svc')).toBe(1);
    expect(engine.snapshot().nodes.svc.memoryUsedMb).toBe(0);
  });
  it('warns for unconfigured memory and does not scale down', () => {
    const t = scaled();
    delete t.nodes[1].config.memoryMb;
    t.nodes[1].config.instances = 3;
    const engine = new Engine(t, 19);
    advance(engine, 6000);
    expect(engine.scaleOf('svc')).toBe(3);
    expect(
      engine.snapshot().nodes.svc.hostControls!.autoscaler!.memoryUnconfigured,
    ).toBe(true);
  });
  it('still permits CPU scale-up for dual metrics when memory is unconfigured', () => {
    const t = scaled();
    delete t.nodes[1].config.memoryMb;
    Object.assign(t.nodes[1].config, { capacity: 1, serviceMs: 500 });
    t.edges = [t.edges[0]];
    t.nodes[1].config.hostControls!.autoscaler!.config.metric = 'cpu-or-memory';
    const engine = new Engine(t, 19);
    advance(engine, 6000);
    expect(engine.scaleOf('svc')).toBeGreaterThan(1);
    expect(
      engine.snapshot().nodes.svc.hostControls!.autoscaler!.memoryUnconfigured,
    ).toBe(true);
  });
  it('preserves manual-resync, warmup cancellation and fleet bounds with memory metrics', () => {
    const t = scaled();
    t.nodes[1].config.hostControls!.autoscaler!.config.maxCapacity = 4;
    const engine = new Engine(t, 19);
    advance(engine, 3000);
    expect(engine.scaleOf('svc')).toBeLessThanOrEqual(4);
    engine.updateNodeConfig('svc', { instances: 3 });
    const stats = engine.snapshot().nodes.svc.hostControls!.autoscaler!;
    expect(stats.targetInstances).toBe(3);
    expect(stats.pendingInstances).toBe(0);
    expect(stats.scaling).toBe(false);
    engine.reset();
    expect(engine.scaleOf('svc')).toBe(3);
  });
  it('honestly reports an impossible baseline setpoint', () => {
    const t = scaled();
    Object.assign(t.nodes[1].config, { baseMemoryMb: 48 });
    const engine = new Engine(t, 19);
    advance(engine, 2000);
    expect(
      engine.snapshot().nodes.svc.hostControls!.autoscaler!.memoryBaselineLimited,
    ).toBe(true);
    expect(engine.scaleOf('svc')).toBe(1);
  });
  it('strictly validates new optional control fields while accepting the old shape', () => {
    const old = defaultHostControls();
    expect(parseHostControls(old)).toEqual(old);
    old.autoscaler!.config.metric = 'memory';
    old.autoscaler!.config.targetMemoryUtil = 0.75;
    expect(parseHostControls(old)).toEqual(old);
    old.autoscaler!.config.targetMemoryUtil = 0;
    expect(parseHostControls(old)).toBeNull();
  });
  it('releases memory when host acquire queues cancel timed-out dependency groups', () => {
    const t = scaled();
    const controls = t.nodes[1].config.hostControls!;
    controls.autoscaler!.enabled = false;
    controls.bulkhead!.enabled = true;
    Object.assign(controls.bulkhead!.config, {
      bulkheadMax: 1,
      bulkheadMode: 'wait',
      acquireQueueMax: 10,
      acquireTimeoutMs: 20,
    });
    t.nodes[1].config.memoryMb = 1024;
    const engine = new Engine(t, 19);
    engine.startTally();
    advance(engine, 1000);
    expect(engine.readTally()!.failuresByReason['acquire-timeout']).toBeGreaterThan(0);
    engine.updateNodeConfig('client', { rps: 0 });
    advance(engine, 2000);
    expect(engine.snapshot().nodes.svc.memoryUsedMb).toBe(0);
  });
});
describe('retained payload traffic', () => {
  it('captures the implicit limit fallback and reseeds live authored payload edits on reset', () => {
    const t = design();
    t.nodes[1].config.memoryMb = 512;
    const engine = new Engine(t, 7);
    const spec = compileTrafficSpec(
      { version: 1, baseline: { kind: 'steady', rps: 10 }, surges: [] },
      7,
      2,
      0,
      [{ id: 'client', weight: 1 }],
    );
    engine.beginTrafficRun(spec);
    expect(engine.readTrafficSpec()!.profile.packetSize).toEqual({
      kind: 'fixed',
      requestBytes: 4096,
      responseBytes: 16384,
    });
    const packetSize = {
      kind: 'uniform' as const,
      minRequestBytes: 64,
      maxRequestBytes: 4096,
      minResponseBytes: 64,
      maxResponseBytes: 16384,
    };
    engine.setPacketSize(packetSize);
    expect(engine.exportTopology().packetSize).toEqual(packetSize);
    expect(engine.readTrafficSpec()!.profile.packetSize).toEqual(packetSize);
    const a = engine.startRunMeasurement('a', 2000);
    advance(engine, 1000);
    const first = a.read(engine.now);
    engine.reset();
    const b = engine.startRunMeasurement('b', 2000);
    advance(engine, 1000);
    expect(b.read(engine.now).bytesOffered).toBe(first.bytesOffered);
    expect(b.read(engine.now).bytesServed).toBe(first.bytesServed);
  });
  it.each([1, 2])(
    'roundtrips v%s profiles and captures observed window bytes',
    (version) => {
      const t = design();
      const packetSize = {
        kind: 'fixed' as const,
        requestBytes: 128,
        responseBytes: 256,
      };
      const profile =
        version === 1
          ? {
              version: 1 as const,
              baseline: { kind: 'steady' as const, rps: 10 },
              surges: [],
              packetSize,
            }
          : {
              version: 2 as const,
              functions: [
                {
                  id: 'steady',
                  enabled: true,
                  kind: 'constant' as const,
                  rps: 10,
                  startS: 0,
                  durationS: 2,
                },
              ],
              packetSize,
            };
      const parsed = parseTrafficProfile(profile);
      expect(parsed).not.toBeNull();
      const spec = compileTrafficSpec(profile, 7, 2, 0, [{ id: 'client', weight: 1 }]);
      expect(parseRunTrafficSpec(spec)?.profile.packetSize).toEqual(packetSize);
      const engine = new Engine(t, 7);
      engine.beginTrafficRun(spec);
      const capture = engine.startRunMeasurement('bytes', 2000);
      advance(engine, 1000);
      const result = capture.read(engine.now);
      expect(result.bytesOffered).toBe(result.outcomes.offered * 384);
      expect(result.bytesServed).toBe(result.outcomes.served * 384);
      capture.stop(engine.now);
      advance(engine, 2000);
      expect(capture.read(engine.now).bytesOffered).toBe(result.bytesOffered);
    },
  );
});
