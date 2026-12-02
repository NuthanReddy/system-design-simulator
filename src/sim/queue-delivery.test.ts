import { describe, expect, it } from 'vitest';
import { isTopology } from '../clipboard';
import { packTopology, unpackTopology } from '../share/wire';
import { Engine } from './engine';
import { makeNode } from './presets';
import { defaultQueueDeliveryRetry, parseQueueDeliveryRetry } from './queue-delivery';
import { compileTrafficSpec } from './traffic-profile';
import type { Topology } from './types';

function design(enabled = false, retries = 2): Topology {
  const client = { ...makeNode('client', 0, 0), id: 'client' };
  const queue = { ...makeNode('queue', 100, 0), id: 'queue' };
  queue.config.deliveryRetry = { version: 1, enabled, config: { retries } };
  queue.config.serviceMs = 0;
  queue.config.capacity = 100;
  const worker = { ...makeNode('worker', 200, 0), id: 'worker' };
  worker.config = {
    ...worker.config,
    capacity: 100,
    serviceMs: 1,
    serviceCv: 0,
    errorRate: 1,
  };
  return {
    nodes: [client, queue, worker],
    edges: [
      { id: 'publish', from: 'client', to: 'queue', weight: 1 },
      { id: 'deliver', from: 'queue', to: 'worker', weight: 1 },
    ],
  };
}
function run(topology: Topology, seconds = 3, durationS = 10, rps = 50): Engine {
  const engine = new Engine(topology, 9);
  engine.beginTrafficRun(
    compileTrafficSpec(
      { version: 1, baseline: { kind: 'steady', rps }, surges: [] },
      42,
      durationS,
      0,
      [{ id: 'client', weight: 1 }],
    ),
  );
  engine.startOpLog();
  advance(engine, seconds);
  return engine;
}
function advance(engine: Engine, seconds: number): void {
  const until = engine.now + seconds * 1000;
  while (engine.now < until) engine.advance(Math.min(100, until - engine.now));
}

describe('Queue optional delivery retry reuses the actual relay kernel', () => {
  it('disabling delivery retries cancels scheduled future attempts without losing producer acknowledgements', () => {
    const topology = design(true);
    topology.nodes[2].config.serviceMs = 0;
    const e = run(topology, 0.005, 0.005, 1000);
    const offered = e.snapshot().system.totalRequests;
    expect(offered).toBeGreaterThan(0);
    expect(e.snapshot().nodes.worker.totalFailed).toBe(offered);
    e.updateNodeConfig('queue', {
      deliveryRetry: { version: 1, enabled: false, config: { retries: 2 } },
    });
    advance(e, 0.2);
    expect(e.snapshot().nodes.worker.totalFailed).toBe(offered);
    expect(e.snapshot().nodes.client.totalCompleted).toBe(offered);
    expect(e.snapshot().system.totalFailed).toBe(0);
  });

  it('retries failed deliveries with real backoff, acknowledges producers once and counts exhausted deliveries', () => {
    const plain = run(design(false));
    const retrying = run(design(true));
    const a = plain.snapshot(),
      b = retrying.snapshot();
    expect(b.system.totalRequests).toBe(a.system.totalRequests);
    expect(b.nodes.worker.totalFailed).toBeGreaterThan(
      a.nodes.worker.totalFailed * 2.5,
    );
    expect(b.nodes.queue.deadLetters).toBeGreaterThan(100);
    expect(b.nodes.queue.redeliveryRate).toBeGreaterThan(0);
    expect(b.system.totalFailed).toBe(0);
    expect(b.nodes.client.totalCompleted).toBe(b.system.totalRequests);
    expect(retrying.exportTopology().nodes).toHaveLength(3);
    expect(retrying.exportTopology().edges).toHaveLength(2);
    expect(retrying.exportTopology().nodes[1].kind).toBe('queue');
    expect(retrying.exportTopology().nodes[1].config.retries).toBe(
      plain.exportTopology().nodes[1].config.retries,
    );
  });

  it('live off/on switches preserve settings and queued/in-flight work without creating a detached node', () => {
    const topology = design(false, 2);
    topology.nodes[2].config.serviceMs = 200;
    topology.nodes[2].config.capacity = 1;
    const e = run(topology, 0.2);
    expect(e.snapshot().nodes.queue.queued).toBeGreaterThan(0);
    const setting = defaultQueueDeliveryRetry();
    setting.enabled = true;
    setting.config.retries = 2;
    e.updateNodeConfig('queue', { deliveryRetry: setting });
    advance(e, 0.5);
    expect(e.exportTopology().nodes[1].config.deliveryRetry).toEqual(setting);
    setting.enabled = false;
    e.updateNodeConfig('queue', { deliveryRetry: setting });
    advance(e, 3);
    expect(e.exportTopology().nodes[1].config.deliveryRetry).toEqual(setting);
    expect(e.snapshot().nodes.worker.totalFailed).toBeGreaterThan(10);
    expect(e.exportTopology().nodes).toHaveLength(3);
    expect(e.snapshot().system.totalFailed).toBe(0);
  });

  it('host deletion drops its buffered retries rather than attaching them to a same-label replacement', () => {
    const topology = design(true);
    topology.nodes[1].config.capacity = 1;
    topology.nodes[1].config.serviceMs = 500;
    const e = run(topology, 0.2);
    const replacement = {
      ...makeNode('queue', 0, 0),
      id: 'replacement',
      label: topology.nodes[1].label,
    };
    e.setTopology({
      nodes: [topology.nodes[0], replacement, topology.nodes[2]],
      edges: [
        { id: 'new-publish', from: 'client', to: 'replacement', weight: 1 },
        { id: 'new-deliver', from: 'replacement', to: 'worker', weight: 1 },
      ],
    });
    advance(e, 2);
    expect(e.snapshot().nodes.queue).toBeUndefined();
    expect(e.exportTopology().nodes[1].config.deliveryRetry).toBeUndefined();
    expect(e.snapshot().nodes.replacement.deadLetters).toBeUndefined();
    expect(e.snapshot().nodes.worker.totalFailed).toBeGreaterThan(20);
  });

  it('validates and round-trips explicit enabled and disabled delivery settings without changing legacy retryqueue kinds', () => {
    for (const enabled of [false, true]) {
      const t = design(enabled, 4);
      expect(isTopology(JSON.parse(JSON.stringify(t)))).toBe(true);
      expect(unpackTopology(packTopology(t))!.nodes[1].config.deliveryRetry).toEqual(
        t.nodes[1].config.deliveryRetry,
      );
    }
    expect(
      parseQueueDeliveryRetry({ version: 2, enabled: true, config: { retries: 2 } }),
    ).toBeNull();
    expect(
      parseQueueDeliveryRetry({ version: 1, enabled: true, config: { retries: -1 } }),
    ).toBeNull();
    expect(
      parseQueueDeliveryRetry({
        version: 1,
        enabled: false,
        config: { retries: 2, future: 1 },
      }),
    ).toBeNull();
    const t = design();
    t.nodes[1].kind = 'db';
    expect(isTopology(t)).toBe(false);
    expect(() => new Engine(t)).toThrow();
    const legacy = design();
    legacy.nodes[1].kind = 'retryqueue';
    delete legacy.nodes[1].config.deliveryRetry;
    const back = unpackTopology(packTopology(legacy))!;
    expect(back.nodes.map((n) => n.kind)).toEqual(legacy.nodes.map((n) => n.kind));
    expect(back.nodes.filter((n) => n.kind === 'retryqueue')).not.toHaveLength(0);
    expect(packTopology(back)).toEqual(packTopology(legacy));
  });
});
