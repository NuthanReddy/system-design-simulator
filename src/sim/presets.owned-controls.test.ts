import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { PRESETS } from './presets';
import { retiredComponentNames } from './retired-components';
import { validateHostConfig } from './host-controls';
import { probeValue } from '../learn/exampleTask';
import { findBottleneck } from '../learn/bottleneck';
import { EXAMPLE_TASKS } from '../content/exampleTasks';
import { packTopology, unpackTopology } from '../share/wire';

function preset(id: string) {
  return structuredClone(PRESETS.find((p) => p.id === id)!.topology);
}
function advance(e: Engine, ms: number) {
  const end = e.now + ms;
  while (e.now < end) e.advance(Math.min(25, end - e.now));
  return structuredClone(e.snapshot());
}

describe('current builtins use owned provisions', () => {
  it('keeps only the deliberate failover router exception across every builtin', () => {
    for (const p of PRESETS) {
      for (const n of p.topology.nodes) {
        validateHostConfig(n.kind, n.config);
        expect([
          'breaker',
          'ratelimiter',
          'loadshedder',
          'bulkhead',
          'autoscaler',
          'apigateway',
          'sidecar',
          'retryqueue',
          'writebehind',
          'shard',
          'transcoder',
        ]).not.toContain(n.kind);
      }
      expect(retiredComponentNames(p.topology)).toEqual(
        p.id === 'multi-region'
          ? ['Region Router (legacy failover; placement is not failover)']
          : [],
      );
      expect(unpackTopology(packTopology(p.topology))).not.toBeNull();
      expect(() => new Engine(p.topology, 3)).not.toThrow();
    }
  });

  it('runs the three-node circuit through a real crash, refusals, successful probes and recovery', () => {
    const t = preset('circuit-breaker');
    expect(t.nodes.map((n) => n.id)).toEqual(['client', 'api', 'payments']);
    expect(t.nodes[1].config.hostControls?.circuitBreaker).toEqual({
      enabled: true,
      config: { errorThreshold: 0.5, windowMs: 4000, openMs: 3000, halfOpenProbes: 3 },
    });
    const e = new Engine(t, 7);
    expect(advance(e, 6000).nodes.api.hostControls?.circuitBreaker?.breakerState).toBe(
      'closed',
    );
    e.injectFailure('payments', 'crash');
    const failed = advance(e, 5000);
    expect(failed.nodes.api.hostControls?.circuitBreaker?.breakerState).toBe('open');
    expect(failed.nodes.api.hostControls?.circuitBreaker?.rejectedRate).toBeGreaterThan(
      10,
    );
    expect(probeValue({ of: 'breakerOpen', node: 'api' }, t, failed)).toBe(1);
    expect(probeValue({ of: 'refused', node: 'api' }, t, failed)).toBeGreaterThan(10);
    e.clearFailure('payments');
    let observedHalfOpen = false;
    for (let elapsed = 0; elapsed < 9000; elapsed += 25) {
      e.advance(25);
      observedHalfOpen ||=
        e.snapshot().nodes.api.hostControls?.circuitBreaker?.breakerState ===
        'half-open';
    }
    const recovered = e.snapshot();
    expect(observedHalfOpen).toBe(true);
    expect(recovered.nodes.api.hostControls?.circuitBreaker?.breakerState).toBe(
      'closed',
    );
    expect(recovered.system.errorRate).toBeLessThan(0.01);
    const task = EXAMPLE_TASKS.find((task) => task.presetId === 'circuit-breaker')!;
    expect(
      task.steps.every((step) => !step.ring || t.nodes.some((n) => n.id === step.ring)),
    ).toBe(true);
  });

  it('reports intentional API rate refusals without blaming the API as an overloaded server', () => {
    const t = preset('rate-limited-api');
    t.nodes[0].config.rps = 600;
    const s = advance(new Engine(t, 9), 9000);
    expect(s.nodes.api.hostControls?.rateLimiter?.throttledRate).toBeGreaterThan(300);
    expect(findBottleneck(t, s)).toMatchObject({ kind: 'on-purpose', nodeId: 'api' });
  });

  it('scales the owned API fleet while preserving its three-instance starting baseline', () => {
    const t = preset('autoscaling-service');
    expect(t.nodes.find((n) => n.id === 'api')!.config.instances).toBe(3);
    t.nodes[0].config.rps = 1000;
    const s = advance(new Engine(t, 9), 16000);
    expect(s.nodes.api.instances).toBe(5);
    expect(s.nodes.api.hostControls?.autoscaler?.targetInstances).toBe(5);
  });

  it.each([
    ['netflix', 'license', 'hystrix', 'playapi', 'evcache'],
    ['stripe', 'cardnet', 'breaker', 'paysvc', 'ledger'],
  ] as const)(
    'isolates the %s dependency circuit from the parent service’s other branches',
    (id, dependency, caller, parent, unaffected) => {
      const t = preset(id);
      const isolated = t.nodes.find((n) => n.id === caller)!;
      expect(isolated.config.hostControls?.circuitBreaker?.enabled).toBe(true);
      expect(t.edges.filter((e) => e.from === caller).map((e) => e.to)).toEqual([
        dependency,
      ]);
      expect(
        t.nodes.find((n) => n.id === parent)!.config.hostControls?.circuitBreaker
          ?.enabled,
      ).not.toBe(true);
      const e = new Engine(t, 9);
      advance(e, 8000);
      const before = e.snapshot().nodes[unaffected].totalCompleted;
      e.injectFailure(dependency, 'crash');
      const failed = advance(e, 7000);
      expect(failed.nodes[caller].hostControls?.circuitBreaker?.breakerState).toBe(
        'open',
      );
      expect(failed.nodes[unaffected].totalCompleted).toBeGreaterThan(before);
    },
  );

  it('uses caller key skew to overload one Database partition, not an ignored legacy hot-key knob', () => {
    const t = preset('sharded-database');
    expect(t.nodes.find((n) => n.id === 'shards')!.config).toMatchObject({
      databaseSharding: 1,
      shardCount: 4,
      shardCapacity: 4,
    });
    const even = advance(new Engine(t, 7), 8000);
    t.nodes[0].config.keySkew = 2;
    const hot = advance(new Engine(t, 7), 8000);
    expect(hot.nodes.shards.maxShardUtilization).toBeGreaterThan(0.95);
    expect(hot.system.errorRate).toBeGreaterThan(even.system.errorRate + 0.1);
    expect(probeValue({ of: 'shardAverage', node: 'shards' }, t, hot)).toBeLessThan(
      0.6,
    );
    expect(findBottleneck(t, hot)).toMatchObject({ kind: 'problem', nodeId: 'shards' });
  });

  it('runs write-back, delivery retries and VM workers while isolating the slow recommendations branch', () => {
    const t = preset('resilient-delivery');
    const e = new Engine(t, 5);
    const baseline = advance(e, 6000);
    expect(baseline.nodes.writebuf.cacheOriginConnected).toBe(true);
    expect(baseline.nodes.writebuf.flushedRate).toBeGreaterThan(100);
    expect(baseline.nodes.retryq.redeliveryRate).toBeGreaterThan(0);
    expect(baseline.nodes.transcoder.totalCompleted).toBeGreaterThan(0);
    e.injectFailure('recs', 'slow', { factor: 10 });
    const slowed = advance(e, 5000);
    expect(
      slowed.nodes.bulkhead.hostControls?.bulkhead?.bulkheadRejectedRate,
    ).toBeGreaterThan(50);
    expect(slowed.nodes.writebuf.flushedRate).toBeGreaterThan(100);
    expect(
      t.nodes.find((n) => n.id === 'api')!.config.hostControls?.bulkhead?.enabled,
    ).not.toBe(true);
  });

  it('keeps replica pools draining with caller-owned operation identity and isolates Uber payment failures', () => {
    const t = preset('uber');
    const e = new Engine(t, 9);
    const baseline = advance(e, 10000);
    expect(baseline.nodes['trip-db'].totalCompleted).toBeGreaterThan(30);
    e.injectFailure('payments', 'crash');
    const failed = advance(e, 5000);
    expect(failed.nodes['pay-brk'].hostControls?.circuitBreaker?.breakerState).toBe(
      'open',
    );
    expect(failed.nodes.match.throughput).toBeGreaterThan(0);
    expect(failed.nodes['trip-db'].throughput).toBeGreaterThan(0);
  });
});
