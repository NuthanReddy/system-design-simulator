import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { PRESETS, makeNode } from './presets';
import { DataSafetySampler } from './data-safety';
import { compileTrafficSpec } from './traffic-profile';
import { MeasuredRunRecorder, comparableRuns, runInputKey } from './measured-run';

const topology = () =>
  structuredClone(PRESETS.find((p) => p.id === 'single-server')!.topology);
const goals = { p99Ms: 1000, maxErrorPct: 1, durationS: 2 };
function advanceEngine(engine: Engine, durationMs: number) {
  for (let left = durationMs; left > 0; left -= 100)
    engine.advance(Math.min(left, 100));
}
function actualRun(id = 'run-1') {
  const engine = new Engine(topology());
  const safety = new DataSafetySampler();
  safety.begin(engine, id);
  const recorder = new MeasuredRunRecorder(id, engine, goals);
  return { engine, safety, recorder };
}
describe('same-engine measured runs', () => {
  it('freezes PostgreSQL assumptions, operation identity and separate phase accounting with the result', () => {
    const design = topology();
    const db = design.nodes.find((node) => node.kind === 'db')!;
    db.config.postgresProfile = 1;
    const engine = new Engine(design, 7);
    const safety = new DataSafetySampler();
    safety.begin(engine, 'postgres');
    const recorder = new MeasuredRunRecorder('postgres', engine, goals);
    advanceEngine(engine, 2000);
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'postgres', {}, true),
      'completed',
    );
    expect(result.operationModel?.serviceProfiles[0]?.productVersion).toBe('17');
    const evidence = result.postgres![0]!.stats;
    expect(evidence.samples.length).toBeGreaterThan(0);
    expect(evidence.samples[0]?.sourceOperationId).toMatch(/^business\./);
    const captured = JSON.stringify(result.postgres);
    engine.setTopology({
      ...design,
      nodes: design.nodes.map((node) =>
        node.id === db.id
          ? { ...node, config: { ...node.config, postgresProfile: 2 as const } }
          : node,
      ),
    });
    engine.reset();
    advanceEngine(engine, 2000);
    expect(JSON.stringify(result.postgres)).toBe(captured);
    expect(Object.isFrozen(evidence.samples)).toBe(true);
    expect(evidence.profile.operations[0]!.meanMs).toBe(4);
  });
  it('captures real 14-second load-window counts, rates and per-window successful latencies independently of configured targets', () => {
    const design = topology();
    const engine = new Engine(design, 7);
    const client = design.nodes.find((node) => node.kind === 'client')!;
    engine.beginTrafficRun(
      compileTrafficSpec(
        {
          version: 1,
          baseline: { kind: 'steady', rps: 50 },
          surges: [{ id: 'load', startS: 4, durationS: 4, extraRps: 500 }],
        },
        7,
        14,
        0,
        [{ id: client.id, weight: 1 }],
      ),
    );
    const safety = new DataSafetySampler();
    safety.begin(engine, 'load-window');
    const recorder = new MeasuredRunRecorder('load-window', engine, {
      p99Ms: 200,
      maxErrorPct: 1,
      durationS: 14,
    });
    for (let i = 0; i < 140; i++) {
      engine.advance(100);
      recorder.observe(engine, engine.snapshot());
    }
    const tally = engine.readTally()!;
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'load-window', {}, true),
      'completed',
    );
    const buckets = result.measurement.buckets;
    expect(buckets).toHaveLength(14);
    expect(buckets.reduce((sum, bucket) => sum + bucket.offered, 0)).toBe(
      tally.arrived,
    );
    expect(buckets.reduce((sum, bucket) => sum + bucket.served, 0)).toBe(
      tally.completed,
    );
    expect(buckets.reduce((sum, bucket) => sum + bucket.failed, 0)).toBe(tally.failed);
    expect(result.pending).toBe(result.offered - result.served - result.failed);
    const successGoal = result.goalChecks.find((check) => check.metric === 'success')!;
    expect(successGoal.actual).toBe(
      (result.failed / (result.served + result.failed)) * 100,
    );
    expect(successGoal.denominator).toBe(result.served + result.failed);
    const inside = buckets.filter(
      (bucket) => bucket.fromMs >= 4000 && bucket.toMs <= 8000,
    );
    const before = buckets.filter((bucket) => bucket.toMs <= 4000);
    expect(inside.reduce((sum, bucket) => sum + bucket.offered, 0)).toBeGreaterThan(
      before.reduce((sum, bucket) => sum + bucket.offered, 0) * 5,
    );
    expect(new Set(buckets.map((bucket) => bucket.p99Ms)).size).toBeGreaterThan(2);
    expect(
      buckets.some((bucket) => bucket.components.some((node) => node.queued > 0)),
    ).toBe(true);
    const latencies = tally.latencies.slice().sort();
    expect(result.p99Ms).toBe(latencies[Math.ceil(latencies.length * 0.99) - 1]);
    expect(result.measurement.journal).toEqual([]);
    expect(result.observedRecovery).toEqual([]);
    expect(
      result.traffic!.profile.version === 1 && result.traffic!.profile.surges[0].startS,
    ).toBe(4);
    expect(result.trafficSummary!.targetVolume.extraRequests).toBe(2000);
  });

  it('retains actual injected/cleared timestamps and requires observed successful latency/error windows for recovery', () => {
    const design = topology();
    const engine = new Engine(design, 7);
    const client = design.nodes.find((node) => node.kind === 'client')!;
    const service = design.nodes.find((node) => node.kind === 'service')!;
    engine.beginTrafficRun(
      compileTrafficSpec(
        {
          version: 1,
          baseline: { kind: 'steady', rps: 50 },
          surges: [],
        },
        7,
        10,
        0,
        [{ id: client.id, weight: 1 }],
      ),
    );
    const safety = new DataSafetySampler();
    safety.begin(engine, 'fault-window');
    const recorder = new MeasuredRunRecorder('fault-window', engine, {
      p99Ms: 1000,
      maxErrorPct: 1,
      durationS: 10,
    });
    advanceEngine(engine, 3000);
    engine.injectFailure(service.id, 'errors', { rate: 1 });
    advanceEngine(engine, 2000);
    engine.clearFailure(service.id);
    advanceEngine(engine, 5000);
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'fault-window', {}, true),
      'completed',
    );
    expect(result.measurement.journal.map((event) => [event.kind, event.atMs])).toEqual(
      [
        ['fault-injected', 3000],
        ['fault-cleared', 5000],
      ],
    );
    expect(result.observedRecovery).toHaveLength(1);
    const recovery = result.observedRecovery[0];
    expect(recovery.cause).toBe('not-attributed');
    expect(recovery.recovered.toMs).toBeGreaterThan(5000);
    const recovered = result.measurement.buckets.filter(
      (bucket) =>
        bucket.fromMs >= recovery.recovered.fromMs &&
        bucket.toMs <= recovery.recovered.toMs,
    );
    expect(recovered).toHaveLength(2);
    expect(
      recovered.every(
        (bucket) =>
          bucket.successfulSamples > 0 &&
          bucket.p99Ms! <= 1000 &&
          bucket.failurePct! <= 1,
      ),
    ).toBe(true);
    expect(comparableRuns(result, structuredClone(result))).toBe(false);
  });

  it('keeps late root successes distinct from unresolved requests at the measured horizon', () => {
    const client = { ...makeNode('client', 0, 0), id: 'client' };
    const service = { ...makeNode('service', 100, 0), id: 'service' };
    client.config.timeoutMs = 0;
    service.config = {
      ...service.config,
      serviceMs: 2000,
      serviceCv: 0,
      capacity: 1000,
    };
    const engine = new Engine({
      nodes: [client, service],
      edges: [{ id: 'call', from: 'client', to: 'service', weight: 1 }],
    });
    engine.beginTrafficRun(
      compileTrafficSpec(
        {
          version: 1,
          baseline: { kind: 'steady', rps: 20 },
          surges: [],
        },
        7,
        1,
        0,
        [{ id: client.id, weight: 1 }],
      ),
    );
    const safety = new DataSafetySampler();
    safety.begin(engine, 'late');
    const recorder = new MeasuredRunRecorder('late', engine, {
      ...goals,
      durationS: 1,
    });
    advanceEngine(engine, 3000);
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'late', {}, true),
      'completed',
    );
    expect(result.offered).toBeGreaterThan(0);
    expect(result.served).toBe(0);
    expect(result.failed).toBe(0);
    expect(result.pending).toBe(result.offered);
    expect(result.measurement.outcomes.lateServed).toBe(result.offered);
    expect(result.measurement.outcomes.unresolvedAtCapture).toBe(0);
    expect(result.measurement.wholeRun.successfulSamples).toBe(0);
    expect(result.p99Ms).toBeNull();
    expect(result.toMs).toBe(1000);
    expect(result.measurement.lateThroughMs).toBe(3000);
    expect(result.goalChecks.find((check) => check.metric === 'success')!.state).toBe(
      'pending',
    );
  });

  it('does not count work finishing after a caller timeout as another logical success or failure', () => {
    const client = { ...makeNode('client', 0, 0), id: 'client' };
    const service = { ...makeNode('service', 100, 0), id: 'service' };
    client.config.timeoutMs = 100;
    service.config = {
      ...service.config,
      serviceMs: 500,
      serviceCv: 0,
      capacity: 1000,
    };
    const engine = new Engine({
      nodes: [client, service],
      edges: [{ id: 'call', from: 'client', to: 'service', weight: 1 }],
    });
    engine.beginTrafficRun(
      compileTrafficSpec(
        {
          version: 1,
          baseline: { kind: 'steady', rps: 20 },
          surges: [],
        },
        7,
        0.2,
        0,
        [{ id: client.id, weight: 1 }],
      ),
    );
    const safety = new DataSafetySampler();
    safety.begin(engine, 'timeout');
    const recorder = new MeasuredRunRecorder('timeout', engine, {
      ...goals,
      durationS: 1,
    });
    advanceEngine(engine, 1000);
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'timeout', {}, true),
      'completed',
    );
    expect(result.offered).toBeGreaterThan(0);
    expect(result.failed).toBe(result.offered);
    expect(result.served).toBe(0);
    expect(result.measurement.outcomes.lateWorkCompleted).toBe(result.offered);
    expect(result.p99Ms).toBeNull();
  });
  it('separates carry-in completions from requests offered inside a mid-run measurement', () => {
    const client = { ...makeNode('client', 0, 0), id: 'client' };
    const service = { ...makeNode('service', 100, 0), id: 'service' };
    client.config.timeoutMs = 0;
    service.config = {
      ...service.config,
      serviceMs: 1000,
      serviceCv: 0,
      capacity: 1000,
    };
    const engine = new Engine({
      nodes: [client, service],
      edges: [{ id: 'call', from: 'client', to: 'service', weight: 1 }],
    });
    engine.beginTrafficRun(
      compileTrafficSpec(
        {
          version: 1,
          baseline: { kind: 'steady', rps: 20 },
          surges: [],
        },
        7,
        2,
        0,
        [{ id: client.id, weight: 1 }],
      ),
    );
    advanceEngine(engine, 500);
    const safety = new DataSafetySampler();
    safety.begin(engine, 'carry-in');
    const recorder = new MeasuredRunRecorder('carry-in', engine, {
      ...goals,
      durationS: 1,
    });
    advanceEngine(engine, 1000);
    const tally = engine.readTally()!;
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'carry-in', {}, true),
      'completed',
    );
    expect(result.offered).toBe(tally.arrived);
    expect(result.served).toBe(tally.completed);
    expect(result.measurement.outcomes.carryInServed).toBeGreaterThan(0);
    expect(result.pending).toBe(
      result.offered - result.served + result.measurement.outcomes.carryInServed,
    );
    expect(result.replaySupported).toBe(false);
    expect(comparableRuns(result, structuredClone(result))).toBe(false);
  });
  it('freezes the first result, retains valid cancelled-window latency and cannot reattach it to a rerun', () => {
    const { engine, safety, recorder } = actualRun();
    advanceEngine(engine, 1500);
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'run-1', {}, true),
      'aborted',
    );
    expect(result.status).toBe('aborted');
    expect(result.measurement.coverage).toBe('interrupted');
    expect(result.p99Ms).not.toBeNull();
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.measurement.buckets)).toBe(true);
    const before = JSON.stringify(result);
    engine.reset();
    advanceEngine(engine, 2000);
    expect(
      recorder.finish(
        engine,
        safety.sample(engine, 'different-run', {}, true),
        'completed',
      ),
    ).toBe(result);
    expect(JSON.stringify(result)).toBe(before);
  });
  it('captures compiled demand and actual summary separately and refuses different spike schedules as comparable', () => {
    const design = topology();
    const engine = new Engine(design);
    const client = design.nodes.find((n) => n.kind === 'client')!;
    const spec = compileTrafficSpec(
      {
        version: 1,
        baseline: { kind: 'steady', rps: 40 },
        surges: [],
        occasionalSpikes: { count: 2, durationS: 0.1, extraRps: 50 },
      },
      7,
      2,
      0,
      [{ id: client.id, weight: 1 }],
    );
    engine.beginTrafficRun(spec);
    const safety = new DataSafetySampler();
    safety.begin(engine, 'profile');
    const recorder = new MeasuredRunRecorder('profile', engine, goals);
    advanceEngine(engine, 2000);
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'profile', {}, true),
      'completed',
    );
    expect(result.traffic).toEqual(spec);
    expect(result.trafficSummary?.actualOffered).toBe(result.offered);
    const other = structuredClone(result);
    other.traffic!.spikeSchedule[0].startS += 0.01;
    expect(comparableRuns(result, other)).toBe(false);
    engine.beginTrafficRun(null);
    expect(result.traffic).toEqual(spec);
  });
  it('retains actual-time manual demand journal without claiming the initial input can reproduce it', () => {
    const design = topology();
    const engine = new Engine(design);
    const client = design.nodes.find((n) => n.kind === 'client')!;
    engine.beginTrafficRun(
      compileTrafficSpec(
        {
          version: 1,
          baseline: { kind: 'steady', rps: 40 },
          surges: [],
        },
        7,
        2,
        0,
        [{ id: client.id, weight: 1 }],
      ),
    );
    const safety = new DataSafetySampler();
    safety.begin(engine, 'manual');
    const recorder = new MeasuredRunRecorder('manual', engine, goals);
    advanceEngine(engine, 500);
    expect(engine.addTrafficSurge({ durationS: 0.5, extraRps: 300 }).ok).toBe(true);
    recorder.observeInputs(engine);
    advanceEngine(engine, 1500);
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'manual', {}, true),
      'completed',
    );
    expect(result.manualSurges[0].appliedAtMs).toBe(500);
    expect(result.manualSurges[0].endsAtMs).toBe(1000);
    expect(
      result.runInput.traffic?.profile.version === 1 &&
        result.runInput.traffic.profile.surges,
    ).toEqual([]);
    expect(result.trafficSummary?.replayStatus).toBe(
      'manual-journal-requires-dynamic-replay',
    );
    expect(result.changed).toBe(false);
    expect(
      result.markers.some((marker) => marker.detail.includes('Modeled input changed')),
    ).toBe(false);
    expect(
      result.markers.some((marker) =>
        marker.detail.includes('dynamic replay required'),
      ),
    ).toBe(true);
    expect(comparableRuns(result, result)).toBe(false);
    engine.reset();
    expect(engine.readTrafficJournal()).toEqual([]);
    expect(result.manualSurges).toHaveLength(1);
  });
  it('uses the whole successful tally, freezes inputs and retains its result after edits/reset', () => {
    const { engine, safety, recorder } = actualRun();
    advanceEngine(engine, 1000);
    recorder.observe(engine, engine.snapshot());
    advanceEngine(engine, 1000);
    const tally = engine.readTally()!;
    const latencies = tally.latencies.slice().sort();
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'run-1', {}, true),
      'completed',
    );
    expect(result.p99Ms).toBe(latencies[Math.ceil(latencies.length * 0.99) - 1]);
    expect(result.latencyFullRun).toBe(true);
    expect(result.offered).toBe(tally.arrived);
    expect(result.served).toBe(tally.completed);
    expect(result.failed).toBe(tally.failed);
    const before = JSON.stringify(result);
    engine.setTopology({ ...topology(), nodes: [] });
    engine.reset();
    expect(JSON.stringify(result)).toBe(before);
  });
  it('does not present a replay warmup tally as whole-run latency coverage', () => {
    const { engine, safety, recorder } = actualRun();
    advanceEngine(engine, 1000);
    engine.startTally();
    advanceEngine(engine, 1000);
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'run-1', {}, true),
      'completed',
    );
    expect(result.latencyFullRun).toBe(false);
    expect(result.offered).toBe(engine.snapshot().system.totalRequests);
  });
  it('records a paused early capture as incomplete and detects a workload edit', () => {
    const { engine, safety, recorder } = actualRun();
    advanceEngine(engine, 1000);
    const design = engine.exportTopology();
    const client = design.nodes.find((n) => n.kind === 'client')!;
    client.config = { ...client.config, rps: client.config.rps + 10 };
    engine.setTopology(design);
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'run-1', {}, true),
      'captured',
    );
    expect(result.status).toBe('captured');
    expect(result.changed).toBe(true);
    expect(comparableRuns(result, result)).toBe(false);
  });
  it('retains a transient modeled edit but ignores purely visual node moves', () => {
    const { engine, safety, recorder } = actualRun();
    const original = engine.exportTopology();
    const moved = structuredClone(original);
    moved.nodes[0].x += 40;
    engine.setTopology(moved);
    recorder.observeInputs(engine);
    const client = moved.nodes.find((n) => n.kind === 'client')!;
    engine.updateNodeConfig(client.id, { rps: client.config.rps + 1 });
    recorder.observeInputs(engine);
    engine.setTopology(original);
    advanceEngine(engine, 2000);
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'run-1', {}, true),
      'completed',
    );
    expect(result.changed).toBe(true);
    expect(
      result.markers.filter((m) => m.detail.includes('Modeled input changed')),
    ).toHaveLength(1);
  });
  it('compares real workload and fault schedules rather than seed alone', () => {
    const { engine, safety, recorder } = actualRun();
    advanceEngine(engine, 2000);
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'run-1', {}, true),
      'completed',
    );
    const other = structuredClone(result);
    expect(comparableRuns(result, other)).toBe(true);
    other.design.faults = [
      { atMs: 500, action: 'inject', nodeId: 'service', kind: 'crash' },
    ];
    expect(comparableRuns(result, other)).toBe(false);
    expect(runInputKey(result.design, result.seed, 2)).not.toBe(
      runInputKey(other.design, other.seed, 2),
    );
  });
  it('has no percentile or passing evidence when nothing succeeded', () => {
    const engine = new Engine({ nodes: [], edges: [] });
    const safety = new DataSafetySampler();
    safety.begin(engine, 'empty');
    const recorder = new MeasuredRunRecorder('empty', engine, goals);
    advanceEngine(engine, 2000);
    const result = recorder.finish(
      engine,
      safety.sample(engine, 'empty', {}, true),
      'completed',
    );
    expect(result.p99Ms).toBeNull();
    expect(result.served + result.failed).toBe(0);
    expect(result.safety.state).not.toBe('observed');
  });
});
