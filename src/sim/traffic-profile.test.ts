import { describe, expect, it } from 'vitest';
import { isTopology } from '../clipboard';
import { Engine } from './engine';
import { makeNode } from './presets';
import {
  baselineTrafficRps,
  compileTrafficSpec,
  parseRunTrafficSpec,
  parseTrafficProfile,
  parseTrafficRunInput,
  trafficPreview,
  trafficTarget,
  trafficTargetVolume,
  type TrafficProfile,
  type TrafficProfileV1,
  type RunTrafficSpec,
} from './traffic-profile';
import type { Topology } from './types';

const steady = (rps = 400): TrafficProfileV1 => ({
  version: 1,
  baseline: { kind: 'steady', rps },
  surges: [],
});
const daily: TrafficProfileV1 = {
  version: 1,
  baseline: {
    kind: 'daily-bell',
    overnightRps: 20,
    peakRps: 400,
    peakTimeS: 12 * 3600,
    widthS: 3 * 3600,
  },
  surges: [],
};
function topology(serviceMs = 1, cv = 0): Topology {
  const client = { ...makeNode('client', 0, 0), id: 'client' };
  client.config.rps = 25;
  client.config.traffic = 'herd';
  const service = { ...makeNode('service', 200, 0), id: 'service' };
  service.config = {
    ...service.config,
    capacity: 10000,
    serviceMs,
    serviceCv: cv,
  };
  return {
    nodes: [client, service],
    edges: [{ id: 'edge', from: 'client', to: 'service', weight: 1 }],
  };
}
function spec(
  profile: TrafficProfile = steady(),
  durationS = 10,
  seed = 42,
  dayStartS = 0,
): RunTrafficSpec {
  return compileTrafficSpec(profile, seed, durationS, dayStartS, [
    { id: 'client', weight: 1 },
  ]);
}
function advance(engine: Engine, toS: number): void {
  const toMs = toS * 1000;
  while (engine.now < toMs) engine.advance(Math.min(100, toMs - engine.now));
}
function offeredTimes(engine: Engine): number[] {
  return Array.from(engine.readOpLog()!.invokeMs).filter(Number.isFinite);
}

describe('composable offered target (not sampled counts)', () => {
  it('adds 300 rps to 400 from 09:00 until 09:15, exactly 270000 extra target requests', () => {
    const s = spec(
      {
        ...steady(),
        surges: [{ id: 'morning', startS: 9 * 3600, durationS: 900, extraRps: 300 }],
      },
      10 * 3600,
    );
    expect(trafficTarget(s, 9 * 3600 - 0.001).combinedRps).toBe(400);
    expect(trafficTarget(s, 9 * 3600).combinedRps).toBe(700);
    expect(trafficTarget(s, 9 * 3600 + 899.999).combinedRps).toBe(700);
    expect(trafficTarget(s, 9 * 3600 + 900).combinedRps).toBe(400);
    expect(trafficTargetVolume(s).extraRequests).toBe(270000);
  });

  it('rises in the morning, peaks in the day, declines at night with a smooth midnight seam', () => {
    const b = daily.baseline;
    expect(baselineTrafficRps(b, 0)).toBe(20);
    expect(baselineTrafficRps(b, 12 * 3600)).toBe(400);
    expect(baselineTrafficRps(b, 6 * 3600)).toBeLessThan(
      baselineTrafficRps(b, 9 * 3600),
    );
    expect(baselineTrafficRps(b, 15 * 3600)).toBeGreaterThan(
      baselineTrafficRps(b, 21 * 3600),
    );
    expect(baselineTrafficRps(b, 86400)).toBeCloseTo(baselineTrafficRps(b, 0), 10);
    expect(baselineTrafficRps(b, 86400 - 0.001)).toBeCloseTo(
      baselineTrafficRps(b, 0.001),
      10,
    );
  });

  it('sums overlapping overlays and returns to the THEN-current bell, including midnight crossing', () => {
    const s = spec(
      {
        ...daily,
        surges: [
          { id: 'late', startS: 0, durationS: 7200, extraRps: 300 },
          { id: 'later', startS: 3600, durationS: 7200, extraRps: 100 },
        ],
      },
      10800,
      42,
      23 * 3600,
    );
    for (const [t, extra] of [
      [0, 300],
      [3600, 400],
      [7200, 100],
      [10800, 0],
    ]) {
      const target = trafficTarget(s, t);
      expect(target.combinedRps - target.baselineRps).toBeCloseTo(extra, 10);
    }
    expect(trafficTarget(s, 10800).baselineRps).toBeGreaterThan(
      trafficTarget(s, 3600).baselineRps,
    );
    expect(trafficTargetVolume(s).extraRequests).toBe(2880000);
    const preview = trafficPreview(s, 1800);
    expect(preview.find((p) => p.elapsedS === 7200 && !p.side)).toEqual({
      elapsedS: 7200,
      ...trafficTarget(s, 7200),
    });
  });

  it('compiles occasional spikes reproducibly without architecture or engine seed input', () => {
    const p = {
      ...steady(),
      occasionalSpikes: { count: 3, durationS: 2, extraRps: 300 },
    };
    const a = spec(p, 100, 7);
    const b = spec(p, 100, 7);
    expect(a.spikeSchedule).toEqual(b.spikeSchedule);
    expect(a.spikeSchedule).not.toEqual(spec(p, 100, 8).spikeSchedule);
    expect(trafficTargetVolume(a).extraRequests).toBe(1800);
    expect(parseRunTrafficSpec(JSON.parse(JSON.stringify(a)))).toEqual(a);
  });
});

describe('versioned traffic input boundaries', () => {
  it('rejects unknown versions/fields, invalid rates, bounded seeds, and forged compiled schedules', () => {
    for (const value of [
      { ...steady(), version: 2 },
      { ...steady(), cpu: 4 },
      { ...steady(), baseline: { kind: 'steady', rps: Infinity } },
      { ...steady(), baseline: { kind: 'steady', rps: -1 } },
      { ...daily, baseline: { ...daily.baseline, widthS: 0 } },
      { ...steady(), surges: [{ id: 'x', startS: -1, durationS: 3, extraRps: 1 }] },
      { ...steady(), surges: [{ id: 'x', startS: 1, durationS: 0, extraRps: 1 }] },
      { ...steady(), occasionalSpikes: { count: 1001, durationS: 1, extraRps: 1 } },
    ])
      expect(parseTrafficProfile(value)).toBeNull();
    for (const seed of [-1, 1.5, 4294967296, NaN])
      expect(parseRunTrafficSpec({ ...spec(), seed })).toBeNull();
    expect(parseRunTrafficSpec({ ...spec(), version: 2 })).toBeNull();
    expect(parseRunTrafficSpec({ ...spec(), clients: [] })).toBeNull();
    expect(parseRunTrafficSpec({ ...spec(), clients: new Array(1) })).toBeNull();
    expect(parseRunTrafficSpec({ ...spec(), spikeSchedule: new Array(1) })).toBeNull();
    expect(
      parseRunTrafficSpec({ ...spec(), clients: [{ id: 'client', weight: 0 }] }),
    ).toBeNull();
    expect(
      parseRunTrafficSpec({
        ...spec(),
        spikeSchedule: [{ id: 'forged', startS: 1, durationS: 1, extraRps: 1 }],
      }),
    ).toBeNull();
    expect(() =>
      spec(
        { ...steady(), occasionalSpikes: { count: 1, durationS: 20, extraRps: 1 } },
        10,
      ),
    ).toThrow();
    expect(
      parseTrafficProfile({
        ...steady(),
        surges: [
          { id: 'duplicate', startS: 1, durationS: 2, extraRps: 1 },
          { id: 'duplicate', startS: 3, durationS: 2, extraRps: 1 },
        ],
      }),
    ).toBeNull();
    expect(
      parseTrafficProfile({
        ...steady(1000000),
        surges: [{ id: 'over-budget', startS: 1, durationS: 1, extraRps: 1 }],
      }),
    ).toBeNull();
  });

  it('uses a separate explicit run-input wrapper, validates topology and captured real sources', () => {
    const input = {
      version: 1,
      kind: 'traffic-run-input',
      topology: topology(),
      engineSeed: 9,
      traffic: spec(),
    };
    const parsed = parseTrafficRunInput(input, isTopology);
    expect(parsed).toEqual(input);
    expect(parsed?.topology).not.toBe(input.topology);
    expect(parseTrafficRunInput({ ...input, version: 2 }, isTopology)).toBeNull();
    expect(
      parseTrafficRunInput(
        { ...input, topology: { nodes: [], edges: [] } },
        isTopology,
      ),
    ).toBeNull();
    expect(parseTrafficRunInput({ ...input, engineSeed: -1 }, isTopology)).toBeNull();
    expect(parseTrafficRunInput(topology(), isTopology)).toBeNull();
    expect(
      parseTrafficRunInput({ ...input, traffic: null }, isTopology)?.traffic,
    ).toBeNull();
  });
});

describe('primary Engine opt-in generator', () => {
  it('applies manual EXTRA demand at current SIM time without resetting, keeps overlaps, and journals honest replay limits', () => {
    const design = topology();
    const engine = new Engine(design);
    const initial = spec(
      {
        ...steady(0),
        surges: [{ id: 'fixed', startS: 2, durationS: 3, extraRps: 100 }],
        occasionalSpikes: { count: 1, durationS: 1, extraRps: 50 },
      },
      8,
    );
    engine.beginTrafficRun(initial);
    engine.startOpLog();
    engine.startTally();
    advance(engine, 1.25);
    const before = engine.snapshot().system.totalRequests;
    const ack = engine.addTrafficSurge({ extraRps: 300, durationS: 2 });
    expect(ack).toMatchObject({
      ok: true,
      appliedAtMs: 1250,
      endsAtMs: 3250,
      extraRps: 300,
      targetClientIds: ['client'],
      replay: 'dynamic-application-required',
      journalEntry: { version: 1, appliedAtMs: 1250, endsAtMs: 3250 },
    });
    expect(engine.now).toBe(1250);
    expect(engine.snapshot().system.totalRequests).toBe(before);
    expect(engine.exportTopology()).toEqual(design);
    expect(engine.readTrafficSpec()).toEqual(initial);
    expect(engine.trafficSummary()!.target.combinedRps).toBe(
      trafficTarget(initial, 1.25).combinedRps + 300,
    );
    advance(engine, 2.25);
    const next = engine.addTrafficSurge({ extraRps: 200, durationS: 2 });
    expect(next.ok).toBe(true);
    expect(engine.trafficSummary()!.target.combinedRps).toBe(
      trafficTarget(initial, 2.25).combinedRps + 500,
    );
    advance(engine, 3.25);
    expect(engine.trafficSummary()!.target.combinedRps).toBe(
      trafficTarget(initial, 3.25).combinedRps + 200,
    );
    advance(engine, 4.25);
    expect(engine.trafficSummary()!.target.combinedRps).toBe(
      trafficTarget(initial, 4.25).combinedRps,
    );
    advance(engine, 8);
    const summary = engine.trafficSummary()!;
    expect(summary.target.combinedRps).toBe(0);
    expect(summary.targetVolume.extraRequests).toBe(300 + 50 + 600 + 400);
    expect(summary.replayStatus).toBe('manual-journal-requires-dynamic-replay');
    expect(summary.manualSurges).toHaveLength(2);
    expect(engine.readTally()!.fromMs).toBe(0);
    expect(engine.readTally()!.arrived).toBe(summary.actualOffered);
    expect(summary.actualOffered).toBeGreaterThan(1200);
    expect(summary.actualOffered).toBeLessThan(1500);
    const journal = engine.readTrafficJournal();
    journal[0].targetClientIds[0] = 'changed';
    expect(engine.readTrafficJournal()[0].targetClientIds).toEqual(['client']);
    engine.reset();
    expect(engine.readTrafficJournal()).toEqual([]);
    expect(engine.readTrafficSpec()).toEqual(initial);
    expect(engine.trafficSummary()!.replayStatus).toBe('captured-spec');
  });

  it('replays identical actual-time manual calls across designs but does not mislabel precompiled inputs as exact replay', () => {
    const engines = [new Engine(topology(1, 0), 1), new Engine(topology(800, 2), 99)];
    for (const engine of engines) {
      engine.beginTrafficRun(spec(steady(200), 6));
      engine.startOpLog();
      advance(engine, 1.3);
      expect(engine.addTrafficSurge({ extraRps: 100, durationS: 2 }).ok).toBe(true);
      expect(engine.addTrafficSurge({ extraRps: 50, durationS: 2 }).ok).toBe(true);
      advance(engine, 6);
    }
    expect(offeredTimes(engines[0])).toEqual(offeredTimes(engines[1]));
    const precompiled = new Engine(topology());
    precompiled.beginTrafficRun(
      spec(
        {
          ...steady(200),
          surges: [{ id: 'manual-1', startS: 1.3, durationS: 2, extraRps: 150 }],
        },
        6,
      ),
    );
    precompiled.startOpLog();
    advance(precompiled, 6);
    expect(offeredTimes(precompiled)).not.toEqual(offeredTimes(engines[0]));
    expect(engines[0].trafficSummary()!.replayStatus).toBe(
      'manual-journal-requires-dynamic-replay',
    );
    expect(precompiled.trafficSummary()!.replayStatus).toBe('captured-spec');
  });

  it('rejects manual demand without an active profile, eligible sources, valid bounds or capacity without side effects', () => {
    const engine = new Engine(topology());
    expect(engine.addTrafficSurge({ extraRps: 1, durationS: 1 })).toMatchObject({
      ok: false,
      code: 'profile-inactive',
    });
    expect(engine.readTrafficSpec()).toBeNull();
    engine.beginTrafficRun(spec(steady(100), 5));
    advance(engine, 1);
    const before = JSON.stringify(engine.snapshot());
    const reject = (input: { durationS: number; extraRps: number }, code: string) => {
      expect(engine.addTrafficSurge(input)).toMatchObject({ ok: false, code });
      expect(JSON.stringify(engine.snapshot())).toBe(before);
      expect(engine.readTrafficJournal()).toEqual([]);
    };
    reject({ durationS: 1, extraRps: -1 }, 'invalid-surge');
    reject({ durationS: 0, extraRps: 1 }, 'invalid-surge');
    reject({ durationS: NaN, extraRps: 1 }, 'invalid-surge');
    reject({ durationS: 1, extraRps: 1000000 }, 'traffic-limit');
    reject({ durationS: 4.001, extraRps: 1 }, 'outside-run');
    engine.setTopology({ nodes: [], edges: [] });
    expect(engine.addTrafficSurge({ durationS: 1, extraRps: 1 })).toMatchObject({
      ok: false,
      code: 'no-eligible-client',
    });
    engine.setTopology(topology());
    advance(engine, 5);
    expect(engine.addTrafficSurge({ durationS: 1, extraRps: 1 })).toMatchObject({
      ok: false,
      code: 'outside-run',
    });
  });

  it('does not auto-advance, captures immutable inputs, mutates no client config, and reset replays', () => {
    const design = topology();
    const engine = new Engine(design);
    const s = spec();
    engine.beginTrafficRun(s);
    expect(engine.now).toBe(0);
    expect(engine.snapshot().system.totalRequests).toBe(0);
    expect(engine.exportTopology()).toEqual(design);
    if (s.profile.version === 1) s.profile.baseline = { kind: 'steady', rps: 0 };
    const read = engine.readTrafficSpec()!;
    read.clients[0].weight = 99;
    expect(engine.readTrafficSpec()?.clients[0].weight).toBe(1);
    engine.startOpLog();
    advance(engine, 10);
    const times = offeredTimes(engine);
    expect(times.length).toBeGreaterThan(3500);
    engine.reset();
    engine.startOpLog();
    advance(engine, 10);
    expect(offeredTimes(engine)).toEqual(times);
    expect(engine.exportTopology()).toEqual(design);
  });

  it('starts a scheduled surge from ZERO night rate, expires only the ended overlay, and stops at horizon', () => {
    const engine = new Engine(topology());
    engine.beginTrafficRun(
      spec(
        {
          ...steady(0),
          surges: [
            { id: 'first', startS: 2, durationS: 2, extraRps: 400 },
            { id: 'second', startS: 3, durationS: 2, extraRps: 300 },
          ],
        },
        6,
      ),
    );
    engine.startOpLog();
    advance(engine, 2);
    expect(engine.snapshot().system.totalRequests).toBe(0);
    advance(engine, 3);
    const first = engine.snapshot().system.totalRequests;
    advance(engine, 4);
    const overlap = engine.snapshot().system.totalRequests - first;
    advance(engine, 5);
    const last = engine.snapshot().system.totalRequests - first - overlap;
    expect(first).toBeGreaterThan(330);
    expect(overlap).toBeGreaterThan(600);
    expect(last).toBeGreaterThan(240);
    expect(last).toBeLessThan(370);
    advance(engine, 10);
    expect(engine.snapshot().system.totalRequests).toBe(first + overlap + last);
    const times = offeredTimes(engine);
    expect(times.every((t) => t >= 2000 && t < 5000)).toBe(true);
  });

  it('schedules changing daily intensity rather than freezing a t=0 exponential gap', () => {
    const engine = new Engine(topology());
    engine.beginTrafficRun(
      spec(
        {
          ...daily,
          baseline: {
            ...daily.baseline,
            kind: 'daily-bell',
            overnightRps: 0,
            peakRps: 10,
            peakTimeS: 12 * 3600,
            widthS: 3 * 3600,
          },
        },
        9 * 3600,
      ),
    );
    advance(engine, 3 * 3600);
    const night = engine.snapshot().system.totalRequests;
    advance(engine, 6 * 3600);
    const morning = engine.snapshot().system.totalRequests - night;
    advance(engine, 9 * 3600);
    const rise = engine.snapshot().system.totalRequests - morning - night;
    expect(morning).toBeGreaterThan(night * 2);
    expect(rise).toBeGreaterThan(morning * 2);
  });

  it('keeps exact offered timestamps and source assignments across service graphs and legacy seed changes', () => {
    const profile: TrafficProfile = {
      ...daily,
      occasionalSpikes: { count: 3, durationS: 0.5, extraRps: 100 },
      surges: [{ id: 'surge', startS: 2, durationS: 2, extraRps: 300 }],
    };
    const s = spec(profile, 8, 25, 12 * 3600);
    const fast = new Engine(topology(1, 0), 1);
    const slow = new Engine(topology(800, 2), 918);
    for (const engine of [fast, slow]) {
      engine.beginTrafficRun(s);
      engine.startOpLog();
      engine.startTally();
      advance(engine, 8);
    }
    expect(offeredTimes(fast)).toEqual(offeredTimes(slow));
    expect(fast.readTally()!.arrived).toBe(slow.readTally()!.arrived);
    expect(fast.readTrafficSpec()!.spikeSchedule).toEqual(
      slow.readTrafficSpec()!.spikeSchedule,
    );
    expect(fast.readTally()!.completed).toBeGreaterThan(slow.readTally()!.completed);
  });

  it('aggregates only explicitly selected clients with captured stable weights, not all-client multiplication', () => {
    const design = topology();
    const second = { ...makeNode('client', 0, 0), id: 'second' };
    const excluded = { ...makeNode('client', 0, 0), id: 'excluded' };
    design.nodes.push(second, excluded);
    const engine = new Engine(design);
    engine.beginTrafficRun(
      compileTrafficSpec(steady(), 8, 20, 0, [
        { id: 'client', weight: 3 },
        { id: 'second', weight: 1 },
      ]),
    );
    advance(engine, 20);
    const routes = engine.routes();
    const a = routes.find((r) => r.clientId === 'client')?.totalRequests ?? 0;
    const b = routes.find((r) => r.clientId === 'second')?.totalRequests ?? 0;
    expect(a + b).toBeGreaterThan(7200);
    expect(a + b).toBeLessThan(8800);
    expect(a / b).toBeGreaterThan(2.7);
    expect(a / b).toBeLessThan(3.3);
    expect(routes.find((r) => r.clientId === 'excluded')?.totalRequests).toBe(0);
    expect(() =>
      engine.beginTrafficRun({
        ...spec(),
        clients: [{ id: 'service', weight: 1 }],
      }),
    ).toThrow('existing client');
  });

  it('records actual offered/served independently from the 270000 surge target volume with day clock offset', () => {
    const design = topology();
    design.nodes[1].config.errorRate = 1;
    const engine = new Engine(design);
    const s = spec(
      {
        ...steady(),
        surges: [{ id: 'nine', startS: 0, durationS: 900, extraRps: 300 }],
      },
      901,
      17,
      9 * 3600,
    );
    engine.beginTrafficRun(s);
    advance(engine, 900);
    expect(engine.trafficSummary()!.target.combinedRps).toBe(400);
    advance(engine, 901);
    const summary = engine.trafficSummary()!;
    expect(summary.targetVolume.extraRequests).toBe(270000);
    expect(summary.targetVolume.combinedRequests).toBe(630400);
    expect(summary.actualOffered).toBe(engine.snapshot().system.totalRequests);
    expect(Math.abs(summary.actualOffered - 630400)).toBeLessThan(4000);
    expect(summary.actualOffered).not.toBe(630400);
    expect(summary.actualServed).toBe(0);
    expect(engine.now).toBe(901000);
  });

  it('explicit OFF consumes no additional legacy random draws and restores existing herd workload', () => {
    const design = topology();
    const legacy = new Engine(design, 42);
    const toggled = new Engine(design, 42);
    toggled.beginTrafficRun(spec());
    advance(toggled, 2);
    toggled.beginTrafficRun(null);
    legacy.reset();
    advance(legacy, 10);
    advance(toggled, 10);
    expect(JSON.stringify(toggled.snapshot())).toBe(JSON.stringify(legacy.snapshot()));
    expect(toggled.trafficSummary()).toBeNull();
    expect(toggled.readTrafficSpec()).toBeNull();
  });
});
