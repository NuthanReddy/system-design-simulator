import { describe, expect, it } from 'vitest';
import { isTopology } from '../clipboard';
import { packTopology, unpackTopology } from '../share/wire';
import { DataSafetySampler } from './data-safety';
import { Engine } from './engine';
import { measureWindow } from './judge';
import { measureSeed } from './breakit';
import { MeasuredRunRecorder } from './measured-run';
import { makeNode } from './presets';
import {
  compileTrafficSpec,
  parseTrafficProfile,
  parseTrafficSurgeInput,
} from './traffic-profile';
import {
  allocateOfferedRps,
  MAX_OFFERED_RPS,
  MAX_RECORDED_LATENCIES,
} from './traffic-limits';
import type { Topology } from './types';

function design(queueLimit = 100): Topology {
  const client = { ...makeNode('client', 0, 0), id: 'client' };
  client.config = { ...client.config, rps: MAX_OFFERED_RPS, timeoutMs: 0 };
  const service = { ...makeNode('service', 100, 0), id: 'service' };
  service.config = {
    ...service.config,
    serviceMs: 1,
    serviceCv: 0,
    capacity: 1,
    queueLimit,
    timeoutMs: 0,
    errorRate: 0,
    retries: 0,
  };
  return {
    nodes: [client, service],
    edges: [{ id: 'request', from: 'client', to: 'service', weight: 1 }],
  };
}
function advanceTo(engine: Engine, toMs: number): number {
  let calls = 0;
  while (engine.now < toMs) {
    const before = engine.now;
    const progress = engine.advance(Math.min(100, toMs - before));
    expect(progress.advancedMs).toBe(engine.now - before);
    expect(progress.eventsProcessed).toBeLessThanOrEqual(progress.eventBudget);
    expect(engine.now).toBeGreaterThanOrEqual(before);
    if (progress.status === 'memory-pressure') break;
    if (++calls > 10000) throw new Error('Unbounded high-demand advance');
  }
  return calls;
}

describe('inclusive one-million simulated offered requests per second', () => {
  it('accepts inclusive profile limits, explicitly rejects excess overlays and preserves exact authored rates on share', () => {
    const baseline = {
      version: 1,
      baseline: { kind: 'steady', rps: MAX_OFFERED_RPS },
      surges: [],
    };
    expect(parseTrafficProfile(baseline)).not.toBeNull();
    expect(
      parseTrafficProfile({
        ...baseline,
        baseline: { kind: 'steady', rps: MAX_OFFERED_RPS + 1 },
      }),
    ).toBeNull();
    expect(
      parseTrafficProfile({
        ...baseline,
        surges: [{ id: 'extra', startS: 0, durationS: 1, extraRps: 1 }],
      }),
    ).toBeNull();
    expect(
      parseTrafficSurgeInput({ durationS: 1, extraRps: MAX_OFFERED_RPS }),
    ).not.toBeNull();
    const topology = design();
    expect(isTopology(topology)).toBe(true);
    const shared = unpackTopology(packTopology(topology))!;
    expect(shared.nodes[0].config.rps).toBe(MAX_OFFERED_RPS);
    expect(packTopology(shared)).toEqual(packTopology(topology));
    const allocation = allocateOfferedRps(MAX_OFFERED_RPS, [
      { id: 'a', weight: 3 },
      { id: 'b', weight: 1 },
    ]);
    expect(allocation).toEqual([
      { id: 'a', rps: 750000 },
      { id: 'b', rps: 250000 },
    ]);
    expect(
      allocateOfferedRps(1, [
        { id: 'a', weight: 0 },
        { id: 'b', weight: 0 },
      ]),
    ).toEqual([
      { id: 'a', rps: 0.5 },
      { id: 'b', rps: 0.5 },
    ]);
    expect(() =>
      allocateOfferedRps(MAX_OFFERED_RPS + 1, [{ id: 'a', weight: 1 }]),
    ).toThrow();
  });

  it('actually generates about one million legacy arrivals over one SIM second, reconciling real service, rejection and unresolved work', () => {
    const engine = new Engine(design(), 7);
    engine.startTally();
    const first = engine.advance(100);
    expect(first.status).toBe('event-budget');
    expect(first.advancedMs).toBeLessThan(100);
    expect(first.eventBudget).toBe(4096);
    advanceTo(engine, 1000);
    const tally = engine.readTally()!;
    const snapshot = engine.snapshot();
    expect(engine.now).toBe(1000);
    expect(tally.arrived).toBeGreaterThan(990000);
    expect(tally.arrived).toBeLessThan(1010000);
    expect(tally.arrived).toBe(snapshot.system.totalRequests);
    expect(tally.completed).toBeGreaterThan(900);
    expect(tally.failed).toBeGreaterThan(980000);
    const unresolved = tally.arrived - tally.completed - tally.failed;
    expect(unresolved).toBeGreaterThan(0);
    expect(unresolved).toBeLessThan(200);
    expect(tally.failuresByReason.shed).toBe(tally.failed);
    expect(snapshot.ceilingSheds).toBeUndefined();
    expect(engine.runtimeStatus().modelLimited).toBe(false);
    expect(engine.runtimeStatus().eventBudgetYields).toBeGreaterThan(0);
    expect(engine.routes().reduce((sum, route) => sum + route.totalRequests, 0)).toBe(
      tally.arrived,
    );
  });

  it('generates the aggregate independent profile across weighted clients without scaling it to a smaller rate', () => {
    const topology = design(0);
    const other = { ...makeNode('client', 0, 100), id: 'other' };
    topology.nodes.push(other);
    topology.edges.push({
      id: 'other-request',
      from: 'other',
      to: 'service',
      weight: 1,
    });
    const engine = new Engine(topology, 7);
    engine.beginTrafficRun(
      compileTrafficSpec(
        {
          version: 1,
          baseline: { kind: 'steady', rps: MAX_OFFERED_RPS },
          surges: [],
        },
        7,
        1,
        0,
        [
          { id: 'client', weight: 3 },
          { id: 'other', weight: 1 },
        ],
      ),
    );
    engine.startTally();
    advanceTo(engine, 1000);
    const tally = engine.readTally()!;
    expect(tally.arrived).toBeGreaterThan(990000);
    expect(tally.arrived).toBeLessThan(1010000);
    expect(tally.byRoute.client.arrived / tally.arrived).toBeCloseTo(0.75, 2);
    expect(tally.byRoute.other.arrived / tally.arrived).toBeCloseTo(0.25, 2);
    expect(tally.arrived - tally.completed - tally.failed).toBeLessThanOrEqual(1);
    expect(engine.trafficSummary()!.actualOffered).toBe(tally.arrived);
    expect(engine.exportTopology().nodes[0].config.rps).toBe(MAX_OFFERED_RPS);
    expect(engine.addTrafficSurge({ durationS: 0.1, extraRps: 1 }).ok).toBe(false);
  });

  it('halts at simulator memory pressure without pretending ungenerated arrivals are application failures or a completed observation interval', () => {
    const topology = design(Number.MAX_SAFE_INTEGER);
    topology.nodes[1].config.serviceMs = 1000000000;
    const engine = new Engine(topology, 7);
    const safety = new DataSafetySampler();
    safety.begin(engine, 'pressure');
    const recorder = new MeasuredRunRecorder('pressure', engine, {
      durationS: 1,
      p99Ms: 1000,
      maxErrorPct: 1,
    });
    advanceTo(engine, 1000);
    const status = engine.runtimeStatus();
    expect(status.lastAdvance!.status).toBe('memory-pressure');
    expect(engine.now).toBeLessThan(1000);
    const stoppedAt = engine.now;
    const stoppedCount = engine.snapshot().system.totalRequests;
    engine.advance(100);
    expect(engine.now).toBe(stoppedAt);
    expect(engine.snapshot().system.totalRequests).toBe(stoppedCount);
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'pressure', {}, true),
      'completed',
    );
    expect(result.offered).toBeGreaterThan(50000);
    expect(result.failed).toBe(0);
    expect(result.served).toBe(0);
    expect(result.pending).toBe(result.offered);
    expect(result.status).toBe('aborted');
    expect(result.runtimeLimits.modelLimited).toBe(true);
    expect(result.measurement.coverage).toBe('interrupted');
    expect(result.replaySupported).toBe(false);
    expect(result.goalChecks.some((check) => check.state === 'pass')).toBe(false);
    expect(engine.snapshot().ceilingSheds).toBeUndefined();
  });

  it('keeps exact counters and labels the bounded-histogram whole-run fallback when raw latency storage is exhausted', () => {
    const client = { ...makeNode('client', 0, 0), id: 'client' };
    const engine = new Engine({ nodes: [client], edges: [] }, 7);
    engine.beginTrafficRun(
      compileTrafficSpec(
        {
          version: 1,
          baseline: { kind: 'steady', rps: MAX_OFFERED_RPS },
          surges: [],
        },
        7,
        0.15,
        0,
        [{ id: 'client', weight: 1 }],
      ),
    );
    const safety = new DataSafetySampler();
    safety.begin(engine, 'samples');
    const recorder = new MeasuredRunRecorder('samples', engine, {
      durationS: 0.15,
      p99Ms: 1000,
      maxErrorPct: 1,
    });
    advanceTo(engine, 150);
    const tally = engine.readTally()!;
    expect(tally.completed).toBeGreaterThan(140000);
    expect(tally.completed).toBe(tally.arrived);
    expect(tally.latencies.length).toBe(MAX_RECORDED_LATENCIES);
    expect(tally.latencyComplete).toBe(false);
    expect(
      measureWindow([{ metric: 'p99', max: 1000 }], tally, {
        writes: false,
        jobs: false,
        queueDepth: null,
      }).p99,
    ).toBeNull();
    expect(measureSeed({ metric: 'p99', max: 1000 }, tally, 7).actual).toBeNull();
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'samples', {}, true),
      'completed',
    );
    expect(result.served).toBe(result.offered);
    expect(result.failed + result.pending).toBe(0);
    expect(result.p99Ms).toBe(0);
    expect(result.measurement.wholeRun).toMatchObject({
      coverage: 'complete',
      quantileMethod: 'bounded-histogram',
      relativeErrorBound: 0.01,
      successfulSamples: result.served,
    });
    expect(result.measurement.buckets[0].latencyCoverage).toBe('sample-limit');
    expect(result.measurement.buckets[0].successfulSamples).toBe(10000);
    expect(result.measurement.buckets[0].p99Ms).toBeNull();
  });
});
