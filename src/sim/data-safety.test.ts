import { describe, expect, it } from 'vitest';
import { DataSafetySampler, measureDataSafety } from './data-safety';
import type { SafetyRun } from './data-safety';
import { replayOf } from './breakit';
import { Engine } from './engine';
import {
  BUFFER_DROPPED,
  BUFFER_PENDING,
  COPY_DISK,
  OpLogRecorder,
  OUTCOME_OK,
} from './oplog';
import type { OpLog } from './oplog';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, SimNode, Topology } from './types';

const coverage = { runId: 'run-1', fromMs: 0, throughMs: 2_000, fullRun: true };

function blank(): OpLog {
  return new OpLogRecorder({}, 0).read();
}

function buffered(state: number): OpLog {
  return {
    ...blank(),
    names: ['client', 'db', 'crashed'],
    invokeMs: new Float64Array([0]),
    client: new Int32Array([0]),
    key: new Uint8Array([7]),
    outcome: new Uint8Array([OUTCOME_OK]),
    answeredMs: new Float64Array([100]),
    buffers: {
      rid: new Int32Array([0]),
      node: new Int32Array([1]),
      path: new Int32Array([9]),
      t: new Float64Array([50]),
      state: new Uint8Array([state]),
      endMs: new Float64Array([500]),
      reason: new Int32Array([2]),
      lostAt: new Int32Array([1]),
      copy: new Uint8Array([COPY_DISK]),
    },
  };
}

describe('actual-run safety reporting', () => {
  it('observes a real acknowledged-loss incident without changing the run, and clears a new run', () => {
    const node = (id: string, kind: NodeKind, patch: Partial<NodeConfig>): SimNode => ({
      id,
      kind,
      label: id,
      x: 0,
      y: 0,
      config: { ...defaultConfig(kind), ...patch },
    });
    const topology: Topology = {
      nodes: [
        node('client', 'client', { rps: 100 }),
        node('api', 'service', { capacity: 32, serviceMs: 5 }),
        node('buf', 'writebehind', {
          capacity: 256,
          serviceMs: 1,
          queueLimit: 512,
          flushDelayMs: 200,
        }),
        node('db', 'db', {
          capacity: 12,
          serviceMs: 15,
          serviceCv: 0.6,
          queueLimit: 96,
        }),
      ],
      edges: [
        { id: 'entry', from: 'client', to: 'api', weight: 1 },
        { id: 'buffer', from: 'api', to: 'buf', weight: 1 },
        { id: 'flush', from: 'buf', to: 'db', weight: 1 },
      ],
    };
    const replay = replayOf(
      topology,
      [{ kind: 'crash', target: 'buf', atMs: 10_000, forMs: 500 }],
      2,
    );
    const engine = new Engine(replay, 2);
    const control = new Engine(replay, 2);
    const sampler = new DataSafetySampler();
    sampler.begin(engine, 'first');
    expect(sampler.sample(engine, 'first', {}, true).state).toBe('no-samples');
    for (let elapsed = 0; elapsed < 10_000; elapsed += 100) {
      engine.advance(100);
      control.advance(100);
      sampler.sample(engine, 'first');
    }
    engine.advance(500);
    control.advance(500);
    const fault = sampler.sample(engine, 'first', {}, true);
    expect(fault.checks[0].count).toBeGreaterThan(0);
    expect(fault.state).toBe('violation');
    expect(engine.snapshot()).toEqual(control.snapshot());
    engine.advance(1_000);
    control.advance(1_000);
    expect(
      sampler.sample(engine, 'first', {}, true).checks[0].count,
    ).toBeGreaterThanOrEqual(fault.checks[0].count ?? 0);
    expect(engine.snapshot()).toEqual(control.snapshot());
    engine.reset();
    expect(sampler.sample(engine, 'first').state).toBe('unmeasured');
    sampler.begin(engine, 'second');
    expect(sampler.sample(engine, 'second', {}, true).state).toBe('no-samples');
  });

  it('does not present an absent log or empty observations as safe', () => {
    expect(measureDataSafety(null, coverage).state).toBe('unmeasured');
    expect(measureDataSafety(blank(), coverage).state).toBe('no-samples');
  });

  it('keeps acknowledged pending writes separate from actual loss', () => {
    const pending = measureDataSafety(buffered(BUFFER_PENDING), coverage).checks[0];
    expect(pending).toMatchObject({
      count: 0,
      checked: 1,
      pending: 1,
      state: 'pending',
    });
    const dropped = measureDataSafety(buffered(BUFFER_DROPPED), coverage).checks[0];
    expect(dropped).toMatchObject({ count: 1, pending: 0, state: 'violation' });
  });

  it('does not turn truncated or late-started zero-violation checks into complete evidence', () => {
    const log = buffered(BUFFER_PENDING);
    expect(
      measureDataSafety({ ...log, truncated: true }, coverage).checks[0].state,
    ).toBe('partial');
    expect(
      measureDataSafety(log, { ...coverage, fullRun: false }).checks[0].state,
    ).toBe('partial');
  });

  it('uses the scenario stale limit and the verifier eligible-read denominator', () => {
    const log: OpLog = {
      ...blank(),
      names: ['client', 'replica'],
      invokeMs: new Float64Array([0, 150]),
      client: new Int32Array([0, 0]),
      key: new Uint8Array([7, 7]),
      outcome: new Uint8Array([OUTCOME_OK, OUTCOME_OK]),
      answeredMs: new Float64Array([100, 300]),
      accesses: {
        rid: new Int32Array([0, 1]),
        node: new Int32Array([1, 1]),
        key: new Int32Array([7, 7]),
        write: new Uint8Array([1, 0]),
        t: new Float64Array([1_000, 200]),
      },
    };
    expect(
      measureDataSafety(log, coverage, { staleReads: { maxFraction: 0.5 } }).checks[2],
    ).toMatchObject({ count: 1, checked: 1, fraction: 1, state: 'violation' });
    expect(
      measureDataSafety(log, coverage, { staleReads: { maxCount: 1 } }).checks[2].state,
    ).toBe('observed');
  });

  it('throttles passive checks, retains run history through recovery and rejects a reset epoch', () => {
    let reads = 0;
    let starts = 0;
    const run: SafetyRun & { now: number } = {
      now: 0,
      startOpLog() {
        starts++;
      },
      readOpLog() {
        reads++;
        return buffered(BUFFER_DROPPED);
      },
    };
    const sampler = new DataSafetySampler();
    sampler.begin(run, 'a');
    run.now = 1_000;
    expect(sampler.sample(run, 'a').checks[0].count).toBe(1);
    run.now = 2_000;
    expect(sampler.sample(run, 'a').checks[0].count).toBe(1);
    expect(reads).toBe(1);
    run.now = 7_000;
    expect(sampler.sample(run, 'a').checks[0].count).toBe(1);
    expect(reads).toBe(2);
    run.now = 0;
    expect(sampler.sample(run, 'a').state).toBe('unmeasured');
    sampler.begin(run, 'b');
    run.readOpLog = blank;
    expect(sampler.sample(run, 'b').state).toBe('no-samples');
    expect(starts).toBe(2);
  });
});
