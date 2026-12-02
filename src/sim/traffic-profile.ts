import { cos, exp } from './fdlibm';
import { Rng } from './random';
import { sanitizeSeed } from './seed';
import type { Topology } from './types';
import { MAX_OFFERED_RPS } from './traffic-limits';
import {
  parsePacketSizeDistribution,
  parsePayloadCompressionConfig,
  normalizePayloadCompression,
} from './packet-size';

export const TRAFFIC_DAY_S = 86400;
const MAX_TIME_S = 604800;
const MAX_RPS = MAX_OFFERED_RPS;
const MAX_OVERLAYS = 1000;
export const MAX_TRAFFIC_FUNCTIONS = 5;

export type TrafficClass = 'normal' | 'bad-ip' | 'bad-header';
type TrafficFunctionIdentity = {
  id: string;
  enabled: boolean;
  trafficClass?: TrafficClass;
};

/**
 * Windows are half-open [startS, startS + durationS). A held linear
 * function continues at endRps after its window, until the caller's run ends.
 * Daily bells use elapsed seconds (a repeating 24-hour clock), never dayStartS.
 */
export type TrafficFunction = TrafficFunctionIdentity &
  (
    | { kind: 'constant'; rps: number; startS: number; durationS: number }
    | {
        kind: 'linear';
        startRps: number;
        endRps: number;
        startS: number;
        durationS: number;
        holdAfter: boolean;
      }
    | { kind: 'surge'; rps: number; startS: number; durationS: number }
    | {
        kind: 'daily-bell';
        overnightRps: number;
        peakRps: number;
        peakTimeS: number;
        widthS: number;
      }
    | { kind: 'sine'; baseRps: number; amplitudeRps: number; periodS: number }
  );

export type TrafficBaseline =
  | { kind: 'steady'; rps: number }
  | {
      kind: 'daily-bell';
      overnightRps: number;
      peakRps: number;
      peakTimeS: number;
      widthS: number;
    };

/** Non-repeating intervals in elapsed simulation seconds, not wall time. */
export interface TrafficOverlay {
  id: string;
  startS: number;
  durationS: number;
  extraRps: number;
}

export interface TrafficProfileV1 {
  payloadCompression?: import('./packet-size').PayloadCompressionConfig;
  packetSize?: import('./packet-size').PacketSizeDistribution;
  version: 1;
  baseline: TrafficBaseline;
  surges: TrafficOverlay[];
  occasionalSpikes?: { count: number; durationS: number; extraRps: number };
}

export interface TrafficProfileV2 {
  payloadCompression?: import('./packet-size').PayloadCompressionConfig;
  packetSize?: import('./packet-size').PacketSizeDistribution;
  version: 2;
  functions: TrafficFunction[];
}

export type TrafficProfile = TrafficProfileV1 | TrafficProfileV2;

function cloneProfile(value: unknown): TrafficProfile {
  const profile = structuredClone(value) as TrafficProfile;
  const compression = normalizePayloadCompression(profile.payloadCompression);
  if (compression) profile.payloadCompression = compression;
  else delete profile.payloadCompression;
  return profile;
}

/** Explicit sources: weights are captured at start, never inferred from labels. */
export interface TrafficClientWeight {
  id: string;
  weight: number;
}

export interface RunTrafficSpec {
  payloadCompression?: import('./packet-size').PayloadCompressionConfig;
  version: 1;
  profile: TrafficProfile;
  seed: number;
  durationS: number;
  /** Day-clock seconds at elapsed t=0; does not advance the engine by hours. */
  dayStartS: number;
  clients: TrafficClientWeight[];
  spikeSchedule: TrafficOverlay[];
}

/** Separate persistence gate; never a Topology extension or old share payload. */
export interface TrafficRunInput {
  version: 1;
  kind: 'traffic-run-input';
  topology: Topology;
  engineSeed: number;
  traffic: RunTrafficSpec | null;
}

export interface TrafficTarget {
  baselineRps: number;
  combinedRps: number;
}

export interface TrafficTargetVolume {
  baselineRequests: number;
  extraRequests: number;
  combinedRequests: number;
  baselineMethod:
    'exact-steady' | 'numerical-daily-bell' | 'exact-functions' | 'numerical-functions';
}

export interface TrafficRunSummary {
  version: 1;
  spec: RunTrafficSpec;
  fromMs: number;
  toMs: number;
  target: TrafficTarget;
  targetVolume: TrafficTargetVolume;
  actualOffered: number;
  actualServed: number;
  actualFailed: number;
  manualSurges: TrafficManualSurgeEntry[];
  replayStatus: 'captured-spec' | 'manual-journal-requires-dynamic-replay';
}

/** Actual-time interventions, not a precompiled initial schedule. */
export interface TrafficManualSurgeEntry {
  version: 1;
  id: string;
  appliedAtMs: number;
  endsAtMs: number;
  extraRps: number;
  targetClientIds: string[];
}

export interface TrafficSurgeInput {
  durationS: number;
  extraRps: number;
}

export type TrafficSurgeAck =
  | {
      ok: true;
      appliedAtMs: number;
      endsAtMs: number;
      extraRps: number;
      targetClientIds: string[];
      journalEntry: TrafficManualSurgeEntry;
      replay: 'dynamic-application-required';
    }
  | {
      ok: false;
      code:
        | 'profile-inactive'
        | 'no-eligible-client'
        | 'sources-changed'
        | 'invalid-surge'
        | 'outside-run'
        | 'traffic-limit';
      error: string;
    };

export function parseTrafficSurgeInput(value: unknown): TrafficSurgeInput | null {
  if (
    !object(value) ||
    !fields(value, ['durationS', 'extraRps']) ||
    !number(value.durationS, 0.001, MAX_TIME_S) ||
    !number(value.extraRps, 0.000001, MAX_RPS)
  )
    return null;
  return { durationS: value.durationS, extraRps: value.extraRps };
}

function object(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return (
    (proto === Object.prototype || proto === null) &&
    Object.getOwnPropertySymbols(value).length === 0 &&
    Object.values(Object.getOwnPropertyDescriptors(value)).every(
      (d) => 'value' in d && d.enumerable,
    )
  );
}

function fields(value: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function number(value: unknown, low: number, high: number): value is number {
  return (
    typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high
  );
}

function identifier(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128;
}

function overlay(value: unknown): value is TrafficOverlay {
  return (
    object(value) &&
    fields(value, ['id', 'startS', 'durationS', 'extraRps']) &&
    identifier(value.id) &&
    number(value.startS, 0, MAX_TIME_S) &&
    number(value.durationS, 0.001, MAX_TIME_S) &&
    number(value.extraRps, 0, MAX_RPS)
  );
}

function overlays(value: unknown): value is TrafficOverlay[] {
  return (
    denseArray(value, MAX_OVERLAYS) &&
    value.every(overlay) &&
    new Set(value.map((item) => item.id)).size === value.length
  );
}

function denseArray(value: unknown, max: number): value is unknown[] {
  return (
    Array.isArray(value) &&
    Object.getPrototypeOf(value) === Array.prototype &&
    value.length <= max &&
    Reflect.ownKeys(value).length === value.length + 1 &&
    Object.keys(value).length === value.length &&
    Object.keys(value).every((key, i) => key === String(i)) &&
    Object.values(Object.getOwnPropertyDescriptors(value)).every((d) => 'value' in d)
  );
}

function trafficFunctionValid(value: unknown): value is TrafficFunction {
  if (!object(value) || !identifier(value.id) || typeof value.enabled !== 'boolean')
    return false;
  if (
    value.trafficClass !== undefined &&
    !['normal', 'bad-ip', 'bad-header'].includes(value.trafficClass as string)
  )
    return false;
  const common = ['id', 'enabled', 'kind', 'trafficClass'];
  switch (value.kind) {
    case 'constant':
    case 'surge':
      return (
        fields(value, [...common, 'rps', 'startS', 'durationS']) &&
        number(value.rps, 0, MAX_RPS) &&
        number(value.startS, 0, MAX_TIME_S) &&
        number(value.durationS, 0.001, MAX_TIME_S)
      );
    case 'linear':
      return (
        fields(value, [
          ...common,
          'startRps',
          'endRps',
          'startS',
          'durationS',
          'holdAfter',
        ]) &&
        number(value.startRps, 0, MAX_RPS) &&
        number(value.endRps, 0, MAX_RPS) &&
        number(value.startS, 0, MAX_TIME_S) &&
        number(value.durationS, 0.001, MAX_TIME_S) &&
        typeof value.holdAfter === 'boolean'
      );
    case 'daily-bell':
      return (
        fields(value, [...common, 'overnightRps', 'peakRps', 'peakTimeS', 'widthS']) &&
        number(value.overnightRps, 0, MAX_RPS) &&
        number(value.peakRps, value.overnightRps as number, MAX_RPS) &&
        number(value.peakTimeS, 0, MAX_TIME_S) &&
        number(value.widthS, 0.001, TRAFFIC_DAY_S / 2)
      );
    case 'sine':
      return (
        fields(value, [...common, 'baseRps', 'amplitudeRps', 'periodS']) &&
        number(value.baseRps, 0, MAX_RPS) &&
        number(value.amplitudeRps, 0, value.baseRps as number) &&
        number(value.periodS, 0.001, MAX_TIME_S)
      );
    default:
      return false;
  }
}

function phase(timeS: number, periodS: number): number {
  return ((timeS % periodS) + periodS) % periodS;
}

/** Evaluate a function independently; disabled functions and negative time are zero. */
export function trafficFunctionRps(fn: TrafficFunction, elapsedS: number): number {
  if (!fn.enabled || elapsedS < 0) return 0;
  switch (fn.kind) {
    case 'constant':
    case 'surge':
      return elapsedS >= fn.startS && elapsedS < fn.startS + fn.durationS ? fn.rps : 0;
    case 'linear': {
      if (elapsedS < fn.startS) return 0;
      if (elapsedS >= fn.startS + fn.durationS) return fn.holdAfter ? fn.endRps : 0;
      return (
        fn.startRps +
        (fn.endRps - fn.startRps) * ((elapsedS - fn.startS) / fn.durationS)
      );
    }
    case 'sine':
      return Math.max(
        0,
        fn.baseRps +
          fn.amplitudeRps *
            cos((2 * Math.PI * phase(elapsedS, fn.periodS)) / fn.periodS - Math.PI / 2),
      );
    case 'daily-bell': {
      // Stable near the peak even at millisecond widths: cos(a)-1 otherwise
      // loses the small squared angle before multiplication by a large k.
      const offset =
        phase(elapsedS - fn.peakTimeS + TRAFFIC_DAY_S / 2, TRAFFIC_DAY_S) -
        TRAFFIC_DAY_S / 2;
      const angle = (2 * Math.PI * offset) / TRAFFIC_DAY_S;
      const squared = angle * angle;
      const cosineMinusOne =
        Math.abs(angle) < 0.01
          ? -squared / 2 +
            (squared * squared) / 24 -
            (squared * squared * squared) / 720
          : cos(angle) - 1;
      const widthScale = TRAFFIC_DAY_S / (2 * Math.PI * fn.widthS);
      const k = widthScale * widthScale;
      const floor = exp(-2 * k);
      const bell = Math.max(
        0,
        Math.min(1, (exp(k * cosineMinusOne) - floor) / (1 - floor)),
      );
      return fn.overnightRps + (fn.peakRps - fn.overnightRps) * bell;
    }
  }
}

function functionLeftRps(fn: TrafficFunction, atS: number): number {
  if (!fn.enabled || atS <= 0) return 0;
  if ('startS' in fn) {
    if (atS === fn.startS) return 0;
    if (atS === fn.startS + fn.durationS)
      return fn.kind === 'linear' ? fn.endRps : fn.rps;
  }
  return trafficFunctionRps(fn, atS);
}

function functionBoundaries(functions: readonly TrafficFunction[]): number[] {
  return functions
    .filter((fn) => fn.enabled)
    .flatMap((fn) => ('startS' in fn ? [fn.startS, fn.startS + fn.durationS] : []));
}

function hasPeriodicPoint(
  fromS: number,
  toS: number,
  originS: number,
  periodS: number,
): boolean {
  return originS + Math.ceil((fromS - originS) / periodS) * periodS <= toS;
}

/** Exact supremum on the half-open interval; the right limit is a valid bound. */
function functionMaximum(fn: TrafficFunction, fromS: number, toS: number): number {
  if (!fn.enabled || toS <= fromS) return 0;
  if ('startS' in fn) {
    const start = Math.max(fromS, fn.startS);
    const end = Math.min(toS, fn.startS + fn.durationS);
    let maximum = 0;
    if (end > start) {
      maximum =
        fn.kind === 'linear'
          ? Math.max(
              fn.startRps +
                (fn.endRps - fn.startRps) * ((start - fn.startS) / fn.durationS),
              fn.startRps +
                (fn.endRps - fn.startRps) * ((end - fn.startS) / fn.durationS),
            )
          : fn.rps;
    }
    if (fn.kind === 'linear' && fn.holdAfter && toS > fn.startS + fn.durationS)
      maximum = Math.max(maximum, fn.endRps);
    return maximum;
  }
  if (fn.kind === 'sine') {
    if (hasPeriodicPoint(fromS, toS, fn.periodS / 4, fn.periodS))
      return fn.baseRps + fn.amplitudeRps;
  } else if (hasPeriodicPoint(fromS, toS, fn.peakTimeS, TRAFFIC_DAY_S)) {
    return fn.peakRps;
  }
  return Math.max(trafficFunctionRps(fn, fromS), trafficFunctionRps(fn, toS));
}

function functionsWithinLimit(functions: readonly TrafficFunction[]): boolean {
  const boundaries = [
    ...new Set([0, MAX_TIME_S * 2, ...functionBoundaries(functions)]),
  ].sort((a, b) => a - b);
  for (let i = 1; i < boundaries.length; i++) {
    const fromS = boundaries[i - 1];
    const toS = boundaries[i];
    // Sum linear endpoints jointly so opposing ramps at the cap are valid.
    const windows = functions.filter((fn) => 'startS' in fn);
    const windowPeak = Math.max(
      windows.reduce((sum, fn) => sum + trafficFunctionRps(fn, fromS), 0),
      windows.reduce((sum, fn) => sum + functionLeftRps(fn, toS), 0),
    );
    const smoothPeak = functions
      .filter((fn) => !('startS' in fn))
      .reduce((sum, fn) => sum + functionMaximum(fn, fromS, toS), 0);
    if (windowPeak + smoothPeak > MAX_RPS) return false;
  }
  return true;
}

/** Reject rather than silently sanitizing a different experiment. */
export function parseTrafficProfile(value: unknown): TrafficProfile | null {
  if (
    object(value) &&
    value.payloadCompression !== undefined &&
    !parsePayloadCompressionConfig(value.payloadCompression)
  )
    return null;
  if (
    object(value) &&
    value.packetSize !== undefined &&
    !parsePacketSizeDistribution(value.packetSize)
  )
    return null;
  if (object(value) && value.version === 2) {
    if (
      !fields(value, ['version', 'functions', 'packetSize', 'payloadCompression']) ||
      !denseArray(value.functions, MAX_TRAFFIC_FUNCTIONS) ||
      !value.functions.every(trafficFunctionValid) ||
      new Set(value.functions.map((fn) => fn.id)).size !== value.functions.length ||
      !functionsWithinLimit(value.functions)
    )
      return null;
    return cloneProfile(value);
  }
  if (
    !object(value) ||
    value.version !== 1 ||
    !fields(value, [
      'version',
      'baseline',
      'surges',
      'occasionalSpikes',
      'packetSize',
      'payloadCompression',
    ]) ||
    !object(value.baseline) ||
    !overlays(value.surges)
  )
    return null;
  const b = value.baseline;
  let peak: number;
  if (b.kind === 'steady' && fields(b, ['kind', 'rps']) && number(b.rps, 0, MAX_RPS)) {
    peak = b.rps;
  } else if (
    b.kind === 'daily-bell' &&
    fields(b, ['kind', 'overnightRps', 'peakRps', 'peakTimeS', 'widthS']) &&
    number(b.overnightRps, 0, MAX_RPS) &&
    number(b.peakRps, b.overnightRps, MAX_RPS) &&
    number(b.peakTimeS, 0, TRAFFIC_DAY_S - 0.001) &&
    number(b.widthS, 900, TRAFFIC_DAY_S / 2)
  ) {
    peak = b.peakRps;
  } else return null;
  let spikeVolume = 0;
  if (value.occasionalSpikes !== undefined) {
    const s = value.occasionalSpikes;
    if (
      !object(s) ||
      !fields(s, ['count', 'durationS', 'extraRps']) ||
      !number(s.count, 0, MAX_OVERLAYS) ||
      !Number.isInteger(s.count) ||
      !number(s.durationS, 0.001, MAX_TIME_S) ||
      !number(s.extraRps, 0, MAX_RPS)
    )
      return null;
    spikeVolume = s.count * s.extraRps;
  }
  if (
    peak + value.surges.reduce((sum, s) => sum + s.extraRps, 0) + spikeVolume >
    MAX_RPS
  )
    return null;
  return cloneProfile(value);
}

function compileSpikes(
  profile: TrafficProfile,
  seed: number,
  durationS: number,
): TrafficOverlay[] {
  const s = profile.version === 1 ? profile.occasionalSpikes : undefined;
  if (!s || s.count === 0) return [];
  if (s.durationS > durationS) throw new Error('Spike duration exceeds run duration.');
  const rng = new Rng(seed ^ 0x5350494b);
  return Array.from({ length: s.count }, (_, i) => ({
    id: `spike-${i + 1}`,
    startS: rng.next() * (durationS - s.durationS),
    durationS: s.durationS,
    extraRps: s.extraRps,
  })).sort((a, b) => a.startS - b.startS || a.id.localeCompare(b.id));
}

function clientsValid(value: unknown): value is TrafficClientWeight[] {
  return (
    denseArray(value, 256) &&
    value.length > 0 &&
    value.every(
      (c) =>
        object(c) &&
        fields(c, ['id', 'weight']) &&
        identifier(c.id) &&
        number(c.weight, 0.000001, 1000000),
    ) &&
    new Set(value.map((c) => (c as TrafficClientWeight).id)).size === value.length
  );
}

function sampleBoundaries(
  functions: readonly TrafficFunction[],
  durationS: number,
): number[] {
  if (!number(durationS, 0.001, MAX_TIME_S))
    throw new Error('Invalid preview duration.');
  const boundaries = functionBoundaries(functions);
  for (const fn of functions) {
    if (!fn.enabled) continue;
    if (fn.kind === 'daily-bell' && fn.peakRps > fn.overnightRps) {
      const first = Math.floor((0 - fn.peakTimeS) / TRAFFIC_DAY_S) - 1;
      const last = Math.ceil((durationS - fn.peakTimeS) / TRAFFIC_DAY_S) + 1;
      for (let cycle = first; cycle <= last; cycle++) {
        const peak = fn.peakTimeS + cycle * TRAFFIC_DAY_S;
        boundaries.push(peak + TRAFFIC_DAY_S / 2);
        for (const widths of [-12, -8, -4, -2, -1, 0, 1, 2, 4, 8, 12])
          boundaries.push(peak + widths * fn.widthS);
      }
    } else if (
      fn.kind === 'sine' &&
      fn.amplitudeRps > 0 &&
      durationS / fn.periodS <= 1000
    ) {
      for (let cycle = 0; cycle < (2 * durationS) / fn.periodS; cycle++)
        boundaries.push(fn.periodS / 4 + cycle * (fn.periodS / 2));
    }
  }
  return boundaries;
}

export function compileTrafficSpec(
  profile: TrafficProfile,
  seed: number,
  durationS: number,
  dayStartS: number,
  clients: TrafficClientWeight[],
): RunTrafficSpec {
  const valid = parseTrafficProfile(profile);
  if (
    !valid ||
    sanitizeSeed(seed) === undefined ||
    !number(durationS, 0.001, MAX_TIME_S) ||
    !number(dayStartS, 0, TRAFFIC_DAY_S - 0.001) ||
    !clientsValid(clients)
  )
    throw new Error('Invalid v1 traffic run inputs.');
  const spikeSchedule = compileSpikes(valid, seed, durationS);
  if (
    valid.version === 1 &&
    spikeSchedule.some((spike) => valid.surges.some((surge) => surge.id === spike.id))
  )
    throw new Error('Surge and compiled spike ids must be distinct.');
  return {
    version: 1,
    profile: valid,
    seed,
    durationS,
    dayStartS,
    clients: structuredClone(clients).sort((a, b) => a.id.localeCompare(b.id)),
    spikeSchedule,
  };
}

export function parseRunTrafficSpec(value: unknown): RunTrafficSpec | null {
  if (
    !object(value) ||
    value.version !== 1 ||
    !fields(value, [
      'version',
      'profile',
      'seed',
      'durationS',
      'dayStartS',
      'clients',
      'spikeSchedule',
      'payloadCompression',
    ]) ||
    !overlays(value.spikeSchedule)
  )
    return null;
  try {
    const compiled = compileTrafficSpec(
      value.profile as TrafficProfile,
      value.seed as number,
      value.durationS as number,
      value.dayStartS as number,
      value.clients as TrafficClientWeight[],
    );
    if (value.payloadCompression !== undefined) {
      const compression = parsePayloadCompressionConfig(value.payloadCompression);
      if (!compression) return null;
      const normalized = normalizePayloadCompression(compression);
      if (normalized) compiled.payloadCompression = normalized;
    }
    const expected = compiled.spikeSchedule;
    if (
      expected.length !== value.spikeSchedule.length ||
      expected.some((s, i) => {
        const other = value.spikeSchedule as TrafficOverlay[];
        return (
          s.id !== other[i].id ||
          s.startS !== other[i].startS ||
          s.durationS !== other[i].durationS ||
          s.extraRps !== other[i].extraRps
        );
      })
    )
      return null;
    return compiled;
  } catch {
    return null;
  }
}

/**
 * The caller supplies its existing topology boundary validator. This wrapper
 * does not replace any existing share/backup schema gate.
 */
export function parseTrafficRunInput(
  value: unknown,
  isTopology: (value: unknown) => value is Topology,
): TrafficRunInput | null {
  if (
    !object(value) ||
    value.version !== 1 ||
    value.kind !== 'traffic-run-input' ||
    !fields(value, ['version', 'kind', 'topology', 'engineSeed', 'traffic']) ||
    sanitizeSeed(value.engineSeed) === undefined ||
    !isTopology(value.topology)
  )
    return null;
  const traffic = value.traffic === null ? null : parseRunTrafficSpec(value.traffic);
  if (value.traffic !== null && !traffic) return null;
  if (
    traffic &&
    traffic.clients.some(
      (client) =>
        !(value.topology as Topology).nodes.some(
          (node) => node.id === client.id && node.kind === 'client',
        ),
    )
  )
    return null;
  return structuredClone({
    version: 1,
    kind: 'traffic-run-input',
    topology: value.topology,
    engineSeed: value.engineSeed,
    traffic,
  }) as TrafficRunInput;
}

export function baselineTrafficRps(b: TrafficBaseline, clockS: number): number {
  if (b.kind === 'steady') return b.rps;
  // A periodic Gaussian-like bell with a smooth midnight seam and exact
  // overnight/peak anchors; width is the near-peak standard deviation.
  const widthScale = TRAFFIC_DAY_S / (2 * Math.PI * b.widthS);
  const k = widthScale * widthScale;
  const angle = (2 * Math.PI * (clockS - b.peakTimeS)) / TRAFFIC_DAY_S;
  const floor = exp(-2 * k);
  const bell = Math.max(
    0,
    Math.min(1, (exp(k * (cos(angle) - 1)) - floor) / (1 - floor)),
  );
  return b.overnightRps + (b.peakRps - b.overnightRps) * bell;
}

function manualOverlay(entry: TrafficManualSurgeEntry): TrafficOverlay {
  return {
    id: entry.id,
    startS: entry.appliedAtMs / 1000,
    durationS: (entry.endsAtMs - entry.appliedAtMs) / 1000,
    extraRps: entry.extraRps,
  };
}

function allOverlays(
  spec: RunTrafficSpec,
  manualSurges: readonly TrafficManualSurgeEntry[] = [],
): TrafficOverlay[] {
  return [
    ...(spec.profile.version === 1 ? spec.profile.surges : []),
    ...spec.spikeSchedule,
    ...manualSurges.map(manualOverlay),
  ];
}

function profileRps(spec: RunTrafficSpec, elapsedS: number): number {
  return spec.profile.version === 1
    ? baselineTrafficRps(spec.profile.baseline, spec.dayStartS + elapsedS)
    : spec.profile.functions.reduce(
        (sum, fn) => sum + trafficFunctionRps(fn, elapsedS),
        0,
      );
}

export function trafficTarget(
  spec: RunTrafficSpec,
  elapsedS: number,
  manualSurges: readonly TrafficManualSurgeEntry[] = [],
): TrafficTarget {
  const baselineRps = profileRps(spec, elapsedS);
  const extra = allOverlays(spec, manualSurges).reduce(
    (sum, s) =>
      sum +
      (elapsedS >= s.startS && elapsedS < s.startS + s.durationS ? s.extraRps : 0),
    0,
  );
  return { baselineRps, combinedRps: baselineRps + extra };
}

function simpson(
  rate: (atS: number) => number,
  fromS: number,
  toS: number,
  n = 256,
): number {
  const h = (toS - fromS) / n;
  let sum = rate(fromS) + rate(toS);
  for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * rate(fromS + i * h);
  return (sum * h) / 3;
}

function functionVolume(fn: TrafficFunction, fromS: number, toS: number): number {
  if (!fn.enabled || fromS === toS) return 0;
  if ('startS' in fn) {
    const start = Math.max(fromS, fn.startS);
    const end = Math.min(toS, fn.startS + fn.durationS);
    if (fn.kind !== 'linear') return fn.rps * Math.max(0, end - start);
    const slope = (fn.endRps - fn.startRps) / fn.durationS;
    const ramp =
      end > start
        ? (end - start) * (fn.startRps + slope * ((start + end) / 2 - fn.startS))
        : 0;
    const held = fn.holdAfter
      ? fn.endRps * Math.max(0, toS - Math.max(fromS, fn.startS + fn.durationS))
      : 0;
    return ramp + held;
  }
  if (fn.kind === 'sine') {
    // Complete periods have exactly baseRps * periodS area. Simpson only
    // needs the remaining period, even for a millisecond sine in a week run.
    const cycles = Math.floor((toS - fromS) / fn.periodS);
    const remainder = toS - fromS - cycles * fn.periodS;
    const start = phase(fromS, fn.periodS);
    return (
      cycles * fn.periodS * fn.baseRps +
      simpson((atS) => trafficFunctionRps(fn, atS), start, start + remainder)
    );
  }
  // Resolve narrow peaks explicitly; a fixed run-wide grid could miss a
  // millisecond bell completely. Each segment has a well-resolved shape.
  const points = new Set([fromS, toS]);
  const first = Math.floor((fromS - fn.peakTimeS) / TRAFFIC_DAY_S) - 1;
  const last = Math.ceil((toS - fn.peakTimeS) / TRAFFIC_DAY_S) + 1;
  for (let cycle = first; cycle <= last; cycle++) {
    const peak = fn.peakTimeS + cycle * TRAFFIC_DAY_S;
    for (const widths of [-12, -8, -4, -2, -1, 0, 1, 2, 4, 8, 12]) {
      const atS = peak + widths * fn.widthS;
      if (atS > fromS && atS < toS) points.add(atS);
    }
    const trough = peak + TRAFFIC_DAY_S / 2;
    if (trough > fromS && trough < toS) points.add(trough);
  }
  const sorted = [...points].sort((a, b) => a - b);
  return sorted
    .slice(1)
    .reduce(
      (sum, end, i) =>
        sum + simpson((atS) => trafficFunctionRps(fn, atS), sorted[i], end),
      0,
    );
}

export function trafficTargetVolume(
  spec: RunTrafficSpec,
  fromS = 0,
  toS = spec.durationS,
  manualSurges: readonly TrafficManualSurgeEntry[] = [],
): TrafficTargetVolume {
  if (!number(fromS, 0, MAX_TIME_S) || !number(toS, fromS, MAX_TIME_S))
    throw new Error('Invalid target-volume interval.');
  let baselineRequests = 0;
  let baselineMethod: TrafficTargetVolume['baselineMethod'];
  if (spec.profile.version === 2) {
    baselineRequests = spec.profile.functions.reduce(
      (sum, fn) => sum + functionVolume(fn, fromS, toS),
      0,
    );
    baselineMethod = spec.profile.functions.some(
      (fn) => fn.enabled && (fn.kind === 'sine' || fn.kind === 'daily-bell'),
    )
      ? 'numerical-functions'
      : 'exact-functions';
  } else {
    const b = spec.profile.baseline;
    baselineMethod = b.kind === 'steady' ? 'exact-steady' : 'numerical-daily-bell';
    baselineRequests =
      b.kind === 'steady'
        ? (toS - fromS) * b.rps
        : simpson(
            (atS) => baselineTrafficRps(b, spec.dayStartS + atS),
            fromS,
            toS,
            Math.max(2, Math.ceil((toS - fromS) / 60) * 2),
          );
  }
  const extraRequests = allOverlays(spec, manualSurges).reduce(
    (sum, s) =>
      sum +
      s.extraRps *
        Math.max(0, Math.min(toS, s.startS + s.durationS) - Math.max(fromS, s.startS)),
    0,
  );
  return {
    baselineRequests,
    extraRequests,
    combinedRequests: baselineRequests + extraRequests,
    baselineMethod,
  };
}

function previewTimes(
  durationS: number,
  stepS: number,
  boundaries: number[],
): number[] {
  if (!number(durationS, 0.001, MAX_TIME_S) || !number(stepS, 0.000001, MAX_TIME_S))
    throw new Error('Invalid preview step or duration.');
  const step = Math.max(stepS, durationS / 2000);
  const times = new Set([0, durationS]);
  for (let at = step; at < durationS; at += step) times.add(at);
  for (const at of boundaries) if (at >= 0 && at <= durationS) times.add(at);
  return [...times].sort((a, b) => a - b);
}

/** Left-limit points precede right-continuous points at the same x coordinate. */
export function trafficFunctionPreview(
  fn: TrafficFunction,
  durationS: number,
): Array<{ elapsedS: number; rps: number; side?: 'left' }> {
  return previewTimes(
    durationS,
    durationS / 120,
    sampleBoundaries([fn], durationS),
  ).flatMap((elapsedS) => {
    const rps = trafficFunctionRps(fn, elapsedS);
    const left = functionLeftRps(fn, elapsedS);
    return elapsedS > 0 && left !== rps
      ? [
          { elapsedS, rps: left, side: 'left' as const },
          { elapsedS, rps },
        ]
      : [{ elapsedS, rps }];
  });
}

export function trafficPreview(
  spec: RunTrafficSpec,
  stepS = spec.durationS / 120,
  manualSurges: readonly TrafficManualSurgeEntry[] = [],
): Array<TrafficTarget & { elapsedS: number; side?: 'left' }> {
  const overlays = allOverlays(spec, manualSurges);
  const functions = spec.profile.version === 2 ? spec.profile.functions : [];
  return previewTimes(spec.durationS, stepS, [
    ...sampleBoundaries(functions, spec.durationS),
    ...overlays.flatMap((s) => [s.startS, s.startS + s.durationS]),
  ]).flatMap((elapsedS) => {
    const target = trafficTarget(spec, elapsedS, manualSurges);
    const baselineRps =
      spec.profile.version === 2
        ? functions.reduce((sum, fn) => sum + functionLeftRps(fn, elapsedS), 0)
        : target.baselineRps;
    const combinedRps =
      baselineRps +
      overlays.reduce(
        (sum, s) =>
          sum +
          (elapsedS > s.startS && elapsedS <= s.startS + s.durationS ? s.extraRps : 0),
        0,
      );
    return elapsedS > 0 &&
      (baselineRps !== target.baselineRps || combinedRps !== target.combinedRps)
      ? [
          { elapsedS, baselineRps, combinedRps, side: 'left' as const },
          { elapsedS, ...target },
        ]
      : [{ elapsedS, ...target }];
  });
}

function extrema(fn: TrafficFunction): { originS: number; spacingS: number } | null {
  if (!fn.enabled) return null;
  if (fn.kind === 'sine' && fn.amplitudeRps > 0)
    return { originS: fn.periodS / 4, spacingS: fn.periodS / 2 };
  if (fn.kind === 'daily-bell' && fn.peakRps > fn.overnightRps)
    return { originS: fn.peakTimeS, spacingS: TRAFFIC_DAY_S / 2 };
  return null;
}

/** Independent opt-in thinning clock; candidates are primary heap events. */
export class OfferedTrafficClock {
  /** Class of the latest accepted v2 arrival; v1 leaves client classification alone. */
  acceptedTrafficClass: TrafficClass | undefined;
  readonly spec: RunTrafficSpec;
  private arrivals: Rng;
  private sources: Rng;
  private classes: Rng;
  private intervals: TrafficOverlay[];
  private boundaries: number[];
  private weight: number;
  private candidateEnvelope: { atS: number; rate: number } | null = null;

  constructor(spec: RunTrafficSpec) {
    this.spec = spec;
    this.arrivals = new Rng(spec.seed ^ 0x41525249);
    this.sources = new Rng(spec.seed ^ 0x534f5552);
    this.classes = new Rng(spec.seed ^ 0x434c4153);
    this.intervals = allOverlays(spec);
    this.boundaries = [
      ...new Set([
        ...this.intervals.flatMap((s) => [s.startS, s.startS + s.durationS]),
        ...(spec.profile.version === 2
          ? sampleBoundaries(spec.profile.functions, spec.durationS)
          : []),
        spec.durationS,
      ]),
    ]
      .filter((s) => s > 0 && s <= spec.durationS)
      .sort((a, b) => a - b);
    this.weight = spec.clients.reduce((sum, c) => sum + c.weight, 0);
  }

  /** Conservatively bound all overlays, including past ones, for a bounded journal. */
  canAddSurge(extraRps: number): boolean {
    if (!number(extraRps, 0, MAX_RPS) || this.intervals.length >= MAX_OVERLAYS)
      return false;
    if (this.spec.profile.version === 2) {
      return functionsWithinLimit([
        ...this.spec.profile.functions,
        ...this.intervals.map((s): TrafficFunction => ({
          id: s.id,
          enabled: true,
          kind: 'surge',
          rps: s.extraRps,
          startS: s.startS,
          durationS: s.durationS,
        })),
        {
          id: 'budget',
          enabled: true,
          kind: 'constant',
          rps: extraRps,
          startS: 0,
          durationS: MAX_TIME_S * 2,
        },
      ]);
    }
    const b = this.spec.profile.baseline;
    return (
      this.intervals.length < MAX_OVERLAYS &&
      (b.kind === 'steady' ? b.rps : b.peakRps) +
        this.intervals.reduce((sum, s) => sum + s.extraRps, 0) +
        extraRps <=
        MAX_RPS
    );
  }

  addSurge(entry: TrafficManualSurgeEntry): void {
    this.candidateEnvelope = null;
    this.intervals.push(manualOverlay(entry));
    this.boundaries = [
      ...new Set([...this.boundaries, entry.appliedAtMs / 1000, entry.endsAtMs / 1000]),
    ].sort((a, b) => a - b);
  }

  private interval(atS: number): { startS: number; endS: number } {
    let startS = 0;
    let endS = this.spec.durationS;
    for (const boundary of this.boundaries) {
      if (boundary <= atS) startS = boundary;
      else {
        endS = boundary;
        break;
      }
    }
    if (this.spec.profile.version === 2) {
      // Generate extrema lazily: the allowed 1ms period can have over a
      // billion extrema in a week, but only the surrounding two are needed.
      for (const fn of this.spec.profile.functions) {
        const periodic = extrema(fn);
        if (!periodic) continue;
        const { originS, spacingS } = periodic;
        const cycle = Math.floor((atS - originS) / spacingS);
        const previous = originS + cycle * spacingS;
        let next = originS + (cycle + 1) * spacingS;
        if (next <= atS) next = originS + (cycle + 2) * spacingS;
        if (previous <= atS) startS = Math.max(startS, previous);
        endS = Math.min(endS, next);
      }
    }
    return { startS, endS };
  }

  private envelope(atS: number): number {
    const profile = this.spec.profile;
    const { startS, endS } = this.interval(atS);
    const baseline =
      profile.version === 1
        ? profile.baseline.kind === 'steady'
          ? profile.baseline.rps
          : profile.baseline.peakRps
        : profile.functions.reduce(
            (sum, fn) => sum + functionMaximum(fn, startS, endS),
            0,
          );
    return (
      baseline +
      this.intervals.reduce(
        (sum, s) =>
          sum + (atS >= s.startS && atS < s.startS + s.durationS ? s.extraRps : 0),
        0,
      )
    );
  }

  nextCandidate(afterS: number): { atS: number; arrival: boolean } | null {
    this.candidateEnvelope = null;
    if (afterS >= this.spec.durationS) return null;
    const boundary = this.interval(afterS).endS;
    const rate = this.envelope(afterS);
    if (rate === 0) return { atS: boundary, arrival: false };
    const atS = afterS + this.arrivals.exponential(1 / rate);
    if (atS < boundary) {
      this.candidateEnvelope = { atS, rate };
      return { atS, arrival: true };
    }
    return { atS: boundary, arrival: false };
  }

  accept(atS: number): string | null {
    if (atS < 0 || atS >= this.spec.durationS) return null;
    const rate =
      profileRps(this.spec, atS) +
      this.intervals.reduce(
        (sum, s) =>
          sum + (atS >= s.startS && atS < s.startS + s.durationS ? s.extraRps : 0),
        0,
      );
    const envelope =
      this.candidateEnvelope?.atS === atS
        ? this.candidateEnvelope.rate
        : this.envelope(atS);
    this.candidateEnvelope = null;
    if (this.arrivals.next() * envelope >= rate) return null;
    this.acceptedTrafficClass = undefined;
    if (this.spec.profile.version === 2) {
      const weights: Record<TrafficClass, number> = {
        normal: this.intervals.reduce(
          (sum, s) =>
            sum + (atS >= s.startS && atS < s.startS + s.durationS ? s.extraRps : 0),
          0,
        ),
        'bad-ip': 0,
        'bad-header': 0,
      };
      for (const fn of this.spec.profile.functions)
        weights[fn.trafficClass ?? 'normal'] += trafficFunctionRps(fn, atS);
      const active = (Object.keys(weights) as TrafficClass[]).filter(
        (c) => weights[c] > 0,
      );
      this.acceptedTrafficClass = active[0] ?? 'normal';
      if (active.length > 1) {
        let draw = this.classes.next() * rate;
        for (const c of active) {
          draw -= weights[c];
          if (draw < 0) {
            this.acceptedTrafficClass = c;
            break;
          }
        }
      }
    }
    let draw = this.sources.next() * this.weight;
    for (const client of this.spec.clients) {
      draw -= client.weight;
      if (draw < 0) return client.id;
    }
    return this.spec.clients[this.spec.clients.length - 1].id;
  }
}
