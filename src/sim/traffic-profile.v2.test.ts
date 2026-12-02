import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { makeNode } from './presets';
import { Rng } from './random';
import {
  MAX_TRAFFIC_FUNCTIONS,
  OfferedTrafficClock,
  compileTrafficSpec,
  parseRunTrafficSpec,
  parseTrafficProfile,
  trafficFunctionPreview,
  trafficFunctionRps,
  trafficPreview,
  trafficTarget,
  trafficTargetVolume,
  type TrafficFunction,
  type TrafficManualSurgeEntry,
  type TrafficProfileV2,
} from './traffic-profile';

const constant = (
  id = 'constant',
  rps = 10,
  startS = 0,
  durationS = 120,
): TrafficFunction => ({ id, enabled: true, kind: 'constant', rps, startS, durationS });
const ramp: TrafficFunction = {
  id: 'ramp',
  enabled: true,
  kind: 'linear',
  startRps: 50,
  endRps: 200,
  startS: 0,
  durationS: 120,
  holdAfter: false,
};
const surge: TrafficFunction = {
  id: 'surge',
  enabled: true,
  kind: 'surge',
  rps: 300,
  startS: 30,
  durationS: 60,
};
const bell: TrafficFunction = {
  id: 'bell',
  enabled: true,
  kind: 'daily-bell',
  overnightRps: 0,
  peakRps: 10000,
  peakTimeS: 60,
  widthS: 0.001,
};
const sine: TrafficFunction = {
  id: 'sine',
  enabled: true,
  kind: 'sine',
  baseRps: 10,
  amplitudeRps: 10,
  periodS: 4,
};
function spec(functions: TrafficFunction[], durationS = 120, dayStartS = 0) {
  return compileTrafficSpec({ version: 2, functions }, 42, durationS, dayStartS, [
    { id: 'a', weight: 3 },
    { id: 'b', weight: 1 },
  ]);
}

describe('v2 additive functions', () => {
  it('sums the full 15000-request ramp and 18000-request surge, with half-open endpoints', () => {
    const s = spec([ramp, surge]);
    expect(trafficTargetVolume(s)).toEqual({
      baselineRequests: 33000,
      extraRequests: 0,
      combinedRequests: 33000,
      baselineMethod: 'exact-functions',
    });
    for (const [atS, expected] of [
      [0, 50],
      [30, 387.5],
      [60, 425],
      [90, 162.5],
      [120, 0],
    ])
      expect(trafficTarget(s, atS)).toEqual({
        baselineRps: expected,
        combinedRps: expected,
      });
    expect(trafficFunctionRps(ramp, -1)).toBe(0);
    expect(trafficFunctionRps(surge, 29.999)).toBe(0);
    expect(trafficFunctionRps(surge, 89.999)).toBe(300);
    expect(trafficFunctionRps(surge, 90)).toBe(0);
    expect(parseRunTrafficSpec(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(s.version).toBe(1);
    expect(s.spikeSchedule).toEqual([]);
  });

  it('integrates clipped constant/linear/surge windows and held decreasing ramps analytically', () => {
    const held = {
      ...ramp,
      startS: 10,
      durationS: 10,
      startRps: 30,
      endRps: 10,
      holdAfter: true,
    };
    const s = spec([held, constant('c', 7, 5, 10)], 30);
    expect(trafficTargetVolume(s).combinedRequests).toBe(370);
    expect(trafficTargetVolume(s, 12, 18).combinedRequests).toBe(141);
    expect(trafficTargetVolume(s, 25, 30).combinedRequests).toBe(50);
    expect(trafficTargetVolume(s, 9, 9).combinedRequests).toBe(0);
    expect(trafficFunctionRps(held, 9.999)).toBe(0);
    expect(trafficFunctionRps(held, 10)).toBe(30);
    expect(trafficFunctionRps(held, 20)).toBe(10);
    expect(trafficFunctionRps(held, 30)).toBe(10);
    expect(() => trafficTargetVolume(s, 20, 19)).toThrow();
  });

  it('uses elapsed-time daily bells with millisecond widths and integrates narrow peaks', () => {
    const s = spec([bell]);
    expect(trafficTarget(s, 60).baselineRps).toBe(10000);
    expect(trafficTarget(spec([bell], 120, 36000), 60)).toEqual(trafficTarget(s, 60));
    expect(trafficFunctionRps(bell, 60.001)).toBeCloseTo(10000 * Math.exp(-0.5), 3);
    expect(trafficFunctionRps(bell, 60 + 86400)).toBe(10000);
    expect(trafficTargetVolume(s).baselineRequests).toBeCloseTo(
      10 * Math.sqrt(2 * Math.PI),
      5,
    );
    expect(trafficTargetVolume(s).baselineMethod).toBe('numerical-functions');
  });

  it('integrates sine partial and complete periods with Simpson, including tiny periods', () => {
    const s = spec([sine], 8);
    expect(trafficFunctionRps(sine, 1)).toBe(20);
    expect(trafficFunctionRps(sine, 3)).toBe(0);
    expect(trafficTargetVolume(s).combinedRequests).toBe(80);
    expect(trafficTargetVolume(s, 0, 1).combinedRequests).toBeCloseTo(
      10 + 20 / Math.PI,
      7,
    );
    expect(trafficTargetVolume(s, 3, 5).combinedRequests).toBeCloseTo(20, 7);
    expect(
      trafficTargetVolume(spec([{ ...sine, periodS: 0.001 }], 604800)).combinedRequests,
    ).toBe(6048000);
  });

  it('keeps disabled functions zero, permits an empty experiment, and keeps manual demand separate', () => {
    const empty = spec([]);
    expect(trafficTargetVolume(empty).combinedRequests).toBe(0);
    expect(trafficTarget(spec([{ ...ramp, enabled: false }]), 60).combinedRps).toBe(0);
    const manual: TrafficManualSurgeEntry = {
      version: 1,
      id: 'manual',
      appliedAtMs: 1000,
      endsAtMs: 3000,
      extraRps: 100,
      targetClientIds: ['a', 'b'],
    };
    expect(trafficTarget(empty, 2, [manual])).toEqual({
      baselineRps: 0,
      combinedRps: 100,
    });
    expect(trafficTargetVolume(empty, 0, 120, [manual])).toMatchObject({
      baselineRequests: 0,
      extraRequests: 200,
      combinedRequests: 200,
    });
  });

  it('renders both one-sided values at jumps, not a diagonal between samples', () => {
    const points = trafficPreview(spec([ramp, surge]), 60);
    expect(points.filter((p) => p.elapsedS === 30)).toEqual([
      { elapsedS: 30, baselineRps: 87.5, combinedRps: 87.5, side: 'left' },
      { elapsedS: 30, baselineRps: 387.5, combinedRps: 387.5 },
    ]);
    expect(points.filter((p) => p.elapsedS === 120)).toEqual([
      { elapsedS: 120, baselineRps: 200, combinedRps: 200, side: 'left' },
      { elapsedS: 120, baselineRps: 0, combinedRps: 0 },
    ]);
    expect(trafficFunctionPreview(surge, 120).filter((p) => p.elapsedS === 90)).toEqual(
      [
        { elapsedS: 90, rps: 300, side: 'left' },
        { elapsedS: 90, rps: 0 },
      ],
    );
    expect(
      trafficFunctionPreview({ ...ramp, holdAfter: true }, 120).filter(
        (p) => p.elapsedS === 120,
      ),
    ).toEqual([{ elapsedS: 120, rps: 200 }]);
    expect(() => trafficFunctionPreview(bell, Infinity)).toThrow();
    expect(
      trafficFunctionPreview({ ...bell, peakTimeS: 60.123 }, 120).find(
        (p) => p.elapsedS === 60.123,
      )?.rps,
    ).toBe(10000);
  });
});

describe('v2 strict bounds', () => {
  it('requires a dense array of at most five uniquely identified functions', () => {
    const profile: TrafficProfileV2 = {
      version: 2,
      functions: Array.from({ length: MAX_TRAFFIC_FUNCTIONS }, (_, i) =>
        constant(`c${i}`),
      ),
    };
    expect(parseTrafficProfile(profile)).toEqual(profile);
    for (const functions of [
      [...profile.functions, constant('sixth')],
      [constant('same'), constant('same')],
      new Array(1),
      Object.assign([constant()], { surprise: true }),
      [Object.assign(constant(), { id: '' })],
      [Object.assign(constant(), { id: 'x'.repeat(129) })],
    ])
      expect(parseTrafficProfile({ version: 2, functions })).toBeNull();
    expect(parseTrafficProfile({ version: 2, functions: [], surges: [] })).toBeNull();
    expect(
      parseRunTrafficSpec({
        ...spec([]),
        spikeSchedule: [{ id: 'forged', startS: 0, durationS: 1, extraRps: 1 }],
      }),
    ).toBeNull();
  });

  it('rejects malformed fields even on disabled functions rather than sanitizing them', () => {
    for (const invalid of [
      { ...constant(), rps: NaN },
      { ...constant(), rps: Infinity },
      { ...constant(), rps: -1 },
      { ...constant(), rps: 1000000.000001 },
      { ...constant(), startS: -0.001 },
      { ...constant(), startS: 604800.001 },
      { ...constant(), durationS: 0.000999 },
      { ...constant(), durationS: 604800.001 },
      { ...constant(), enabled: 1 },
      { ...constant(), enabled: undefined },
      { ...constant(), extraRps: 3 },
      { ...constant(), kind: 'unknown' },
      { ...ramp, startRps: -1 },
      { ...ramp, endRps: Infinity },
      { ...ramp, holdAfter: undefined },
      { ...ramp, holdAfter: 'yes' },
      { ...surge, durationS: 0 },
      { ...bell, peakRps: -1 },
      { ...bell, overnightRps: 10001 },
      { ...bell, widthS: 0.000999 },
      { ...bell, widthS: 43200.001 },
      { ...bell, peakTimeS: -1 },
      { ...sine, amplitudeRps: 10.000001 },
      { ...sine, amplitudeRps: -1 },
      { ...sine, periodS: 0.000999 },
      { ...sine, periodS: Infinity },
      { ...constant(), enabled: false, rps: Infinity },
    ])
      expect(parseTrafficProfile({ version: 2, functions: [invalid] })).toBeNull();
    expect(
      parseTrafficProfile({
        version: 2,
        functions: [constant('threshold', 1000000, 604800, 0.001)],
      }),
    ).not.toBeNull();
    expect(
      parseTrafficProfile({
        version: 2,
        functions: [
          { ...bell, widthS: 43200, peakTimeS: 604800 },
          { ...sine, baseRps: 0, amplitudeRps: 0, periodS: 604800 },
        ],
      }),
    ).not.toBeNull();
    expect(
      parseTrafficProfile({
        version: 2,
        functions: [
          Object.defineProperty(constant(), 'rps', { get: () => 10, enumerable: true }),
        ],
      }),
    ).toBeNull();
  });

  it('allows disjoint million-rps windows and opposing ramps but rejects overlapping over-cap rates', () => {
    const disjoint = [constant('one', 1000000, 0, 1), constant('two', 1000000, 1, 1)];
    expect(parseTrafficProfile({ version: 2, functions: disjoint })).not.toBeNull();
    expect(trafficTarget(spec(disjoint), 1).combinedRps).toBe(1000000);
    expect(
      parseTrafficProfile({
        version: 2,
        functions: [disjoint[0], constant('overlap', 0.000001, 0.999, 1)],
      }),
    ).toBeNull();
    expect(
      parseTrafficProfile({
        version: 2,
        functions: [
          { ...ramp, startRps: 0, endRps: 1000000 },
          { ...ramp, id: 'down', startRps: 1000000, endRps: 0 },
        ],
      }),
    ).not.toBeNull();
    expect(
      parseTrafficProfile({
        version: 2,
        functions: [
          constant('enabled', 1000000),
          { ...constant('disabled', 1000000), enabled: false },
        ],
      }),
    ).not.toBeNull();
    expect(
      parseTrafficProfile({
        version: 2,
        functions: [{ ...sine, baseRps: 500000, amplitudeRps: 500000 }],
      }),
    ).not.toBeNull();
    expect(
      parseTrafficProfile({
        version: 2,
        functions: [
          { ...sine, baseRps: 500000, amplitudeRps: 500000 },
          constant('extra', 0.000001),
        ],
      }),
    ).toBeNull();
  });
});

describe('piecewise Lewis-Shedler thinning', () => {
  it('matches exact interval envelopes, acceptance draws, and independent seeded client selection', () => {
    const s = spec(
      [
        { ...ramp, startS: 2, durationS: 2, startRps: 10, endRps: 30 },
        { ...surge, startS: 3, durationS: 0.5, rps: 40 },
      ],
      5,
    );
    const clock = new OfferedTrafficClock(s);
    const arrivals = new Rng(s.seed ^ 0x41525249);
    const sources = new Rng(s.seed ^ 0x534f5552);
    const intervals = [
      { end: 2, envelope: 0 },
      { end: 3, envelope: 20 },
      { end: 3.5, envelope: 65 },
      { end: 4, envelope: 30 },
      { end: 5, envelope: 0 },
    ];
    let atS = 0;
    let accepted = 0;
    let rejected = 0;
    while (atS < 5) {
      const interval = intervals.find((i) => i.end > atS)!;
      const draw =
        interval.envelope === 0
          ? interval.end
          : atS + arrivals.exponential(1 / interval.envelope);
      const next = { atS: Math.min(draw, interval.end), arrival: draw < interval.end };
      expect(clock.nextCandidate(atS)).toEqual(next);
      atS = next.atS;
      if (!next.arrival) continue;
      const rate = trafficTarget(s, atS).combinedRps;
      const acceptedDraw = arrivals.next() * interval.envelope < rate;
      const expected = acceptedDraw ? (sources.next() * 4 < 3 ? 'a' : 'b') : null;
      expect(clock.accept(atS)).toBe(expected);
      if (acceptedDraw) accepted++;
      else rejected++;
    }
    expect(accepted).toBeGreaterThan(0);
    expect(rejected).toBeGreaterThan(0);
    expect(clock.nextCandidate(5)).toBeNull();
    expect(new OfferedTrafficClock(spec([])).nextCandidate(0)).toEqual({
      atS: 120,
      arrival: false,
    });
  });

  it('uses periodic extrema as exact boundaries and bounds declining functions by their left corner', () => {
    const clock = new OfferedTrafficClock(spec([sine], 4));
    const arrivals = new Rng(42 ^ 0x41525249);
    for (const [after, envelope, boundary] of [
      [0, 20, 1],
      [1, 20, 3],
      [3, 10, 4],
    ]) {
      const draw = after + arrivals.exponential(1 / envelope);
      expect(clock.nextCandidate(after)).toEqual({
        atS: Math.min(draw, boundary),
        arrival: draw < boundary,
      });
    }
    const tiny = new OfferedTrafficClock(spec([{ ...sine, periodS: 0.001 }], 604800));
    expect(tiny.nextCandidate(0)!.atS).toBeLessThanOrEqual(0.00025);
    const flat = new OfferedTrafficClock(
      spec([{ ...sine, baseRps: 0, amplitudeRps: 0 }], 4),
    );
    expect(flat.nextCandidate(0)).toEqual({ atS: 4, arrival: false });
  });

  it('bounds narrow bells locally without freezing the whole run at peak demand', () => {
    const s = spec([bell]);
    const clock = new OfferedTrafficClock(s);
    const arrivals = new Rng(42 ^ 0x41525249);
    const sources = new Rng(42 ^ 0x534f5552);
    const firstBoundary = 60 - 12 * 0.001;
    const firstEnvelope = trafficFunctionRps(bell, firstBoundary);
    expect(arrivals.exponential(1 / firstEnvelope)).toBeGreaterThan(firstBoundary);
    expect(clock.nextCandidate(0)).toEqual({ atS: firstBoundary, arrival: false });
    const end = 60 - 0.001;
    const envelope = trafficFunctionRps(bell, end);
    const candidate = 60 - 2 * 0.001 + arrivals.exponential(1 / envelope);
    expect(candidate).toBeLessThan(end);
    expect(clock.nextCandidate(60 - 2 * 0.001)).toEqual({
      atS: candidate,
      arrival: true,
    });
    const accepted = arrivals.next() * envelope < trafficFunctionRps(bell, candidate);
    expect(clock.accept(candidate)).toBe(
      accepted ? (sources.next() * 4 < 3 ? 'a' : 'b') : null,
    );
  });

  it('retains dynamic surges, exact zero gaps, and net capacity checks', () => {
    const clock = new OfferedTrafficClock(spec([]));
    expect(clock.canAddSurge(1000000)).toBe(true);
    clock.addSurge({
      version: 1,
      id: 'manual',
      appliedAtMs: 2000,
      endsAtMs: 3000,
      extraRps: 1000000,
      targetClientIds: ['a', 'b'],
    });
    expect(clock.nextCandidate(0)).toEqual({ atS: 2, arrival: false });
    expect(clock.nextCandidate(2)!.arrival).toBe(true);
    expect(clock.nextCandidate(3)).toEqual({ atS: 120, arrival: false });
    expect(clock.canAddSurge(0.000001)).toBe(false);
    expect(clock.accept(1)).toBeNull();
    expect(clock.accept(120)).toBeNull();
    const disjoint = new OfferedTrafficClock(
      spec([constant('one', 800000, 0, 1), constant('two', 800000, 1, 1)]),
    );
    expect(disjoint.canAddSurge(200000)).toBe(true);
    expect(disjoint.canAddSurge(200000.000001)).toBe(false);
  });

  it('runs the summed target in the primary engine without changing seeds or client configuration', () => {
    const clients = ['a', 'b'].map((id) => ({ ...makeNode('client', 0, 0), id }));
    const topology = { nodes: clients, edges: [] };
    const engine = new Engine(topology);
    const s = spec([ramp, surge]);
    engine.beginTrafficRun(s);
    while (engine.now < 120000) engine.advance(Math.min(100, 120000 - engine.now));
    const summary = engine.trafficSummary()!;
    expect(summary.targetVolume.combinedRequests).toBe(33000);
    expect(summary.actualOffered).toBeGreaterThan(32000);
    expect(summary.actualOffered).toBeLessThan(34000);
    expect(summary.target.combinedRps).toBe(0);
    expect(engine.exportTopology()).toEqual(topology);
    const actual = summary.actualOffered;
    engine.reset();
    while (engine.now < 120000) engine.advance(Math.min(100, 120000 - engine.now));
    expect(engine.trafficSummary()!.actualOffered).toBe(actual);
  });

  it('awakens an empty v2 engine on a dynamic surge and expires it at actual simulation time', () => {
    const engine = new Engine({
      nodes: ['a', 'b'].map((id) => ({ ...makeNode('client', 0, 0), id })),
      edges: [],
    });
    engine.beginTrafficRun(spec([], 5));
    while (engine.now < 1000) engine.advance(100);
    expect(engine.trafficSummary()!.actualOffered).toBe(0);
    expect(engine.addTrafficSurge({ durationS: 2, extraRps: 100 })).toMatchObject({
      ok: true,
      appliedAtMs: 1000,
      endsAtMs: 3000,
    });
    while (engine.now < 5000) engine.advance(100);
    expect(engine.trafficSummary()).toMatchObject({
      target: { baselineRps: 0, combinedRps: 0 },
      targetVolume: { baselineRequests: 0, extraRequests: 200, combinedRequests: 200 },
      replayStatus: 'manual-journal-requires-dynamic-replay',
    });
    expect(engine.trafficSummary()!.actualOffered).toBeGreaterThan(150);
    expect(engine.trafficSummary()!.actualOffered).toBeLessThan(250);
  });
});
