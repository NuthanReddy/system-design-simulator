import { canCrashOneInstance } from './behaviour';
import { Rng } from './random';
import type { Topology } from './types';

export const CHAOS_KINDS = [
  'instance-crash',
  'zone-outage',
  'region-outage',
  'network-partition',
] as const;
export interface ChaosConfig {
  version: 1;
  kind: (typeof CHAOS_KINDS)[number];
  seed: number;
  targets: string[];
  region: number;
  zone: number;
  baselineMs: number;
  intervalMs: number;
  durationMs: number;
  recoveryMs: number;
  rounds: number;
  probability: number;
  maxTargets: number;
  maxErrorRate: number;
  maxP99Ms: number;
}
export interface ChaosEvent {
  atMs: number;
  action: 'inject' | 'restore' | 'complete';
  round: number;
  targets: string[];
}
export interface ChaosMeasurement {
  phase: 'baseline' | 'fault' | 'recovery';
  fromMs: number;
  toMs: number;
  good: number;
  failed: number;
  errorRate: number;
  p99Ms: number | null;
  goodputRps: number;
  verdict: 'pass' | 'fail' | 'no-samples' | 'not-exercised';
  exercised: boolean;
}
export interface ChaosReport {
  config: ChaosConfig;
  workloadSeed: number;
  phase: 'baseline' | 'fault' | 'recovery' | 'complete' | 'aborted';
  startedAtMs: number;
  measurements: ChaosMeasurement[];
  timeline: { atMs: number; action: string; targets: string[]; detail: string }[];
  previous?: {
    measurements: ChaosMeasurement[];
    config: ChaosConfig;
    workloadSeed: number;
  };
}

export function defaultChaosConfig(topology: Topology): ChaosConfig {
  return {
    version: 1,
    kind: 'instance-crash',
    seed: 1,
    targets: topology.nodes
      .filter((node) => canCrashOneInstance(node.kind, node.config))
      .map((node) => node.id),
    region: 0,
    zone: 0,
    baselineMs: 5000,
    intervalMs: 5000,
    durationMs: 2000,
    recoveryMs: 5000,
    rounds: 2,
    probability: 1,
    maxTargets: 1,
    maxErrorRate: 0.01,
    maxP99Ms: 1000,
  };
}

export function parseChaosConfig(value: unknown): ChaosConfig | null {
  if (typeof value !== 'object' || value === null) return null;
  const c = value as Record<string, unknown>;
  if (
    c.version !== 1 ||
    !CHAOS_KINDS.includes(c.kind as ChaosConfig['kind']) ||
    !Array.isArray(c.targets) ||
    c.targets.length > 200 ||
    c.targets.some(
      (id) => typeof id !== 'string' || id.length === 0 || id.length > 512,
    ) ||
    new Set(c.targets).size !== c.targets.length
  )
    return null;
  const limits = {
    seed: [0, 0xffffffff, true],
    region: [0, 999, true],
    zone: [0, 999, true],
    baselineMs: [1000, 60000],
    intervalMs: [1000, 60000],
    durationMs: [1000, 60000],
    recoveryMs: [1000, 60000],
    rounds: [1, 20, true],
    probability: [0, 1],
    maxTargets: [1, 200, true],
    maxErrorRate: [0, 1],
    maxP99Ms: [1, 120000],
  } as const;
  for (const [field, bounds] of Object.entries(limits)) {
    const n = c[field];
    if (
      typeof n !== 'number' ||
      !Number.isFinite(n) ||
      n < bounds[0] ||
      n > bounds[1] ||
      (bounds.length > 2 && bounds[2] && !Number.isInteger(n))
    )
      return null;
  }
  if ((c.durationMs as number) > (c.intervalMs as number)) return null;
  return {
    version: 1,
    kind: c.kind as ChaosConfig['kind'],
    targets: [...c.targets] as string[],
    seed: c.seed as number,
    region: c.region as number,
    zone: c.zone as number,
    baselineMs: c.baselineMs as number,
    intervalMs: c.intervalMs as number,
    durationMs: c.durationMs as number,
    recoveryMs: c.recoveryMs as number,
    rounds: c.rounds as number,
    probability: c.probability as number,
    maxTargets: c.maxTargets as number,
    maxErrorRate: c.maxErrorRate as number,
    maxP99Ms: c.maxP99Ms as number,
  };
}

export function planChaos(
  topology: Topology,
  input: ChaosConfig,
):
  | { ok: true; config: ChaosConfig; events: ChaosEvent[] }
  | { ok: false; error: string } {
  const config = parseChaosConfig(input);
  if (!config)
    return {
      ok: false,
      error:
        'Invalid experiment configuration. Durations must be 1-60 seconds; duration cannot exceed interval. Check bounds and targets.',
    };
  let candidates: string[];
  const domain = config.kind === 'zone-outage' || config.kind === 'region-outage';
  if (domain) {
    candidates = topology.nodes
      .filter(
        (node) =>
          node.kind !== 'client' &&
          node.kind !== 'autoscaler' &&
          node.config.placementRegion === config.region &&
          (config.kind === 'region-outage' ||
            (node.config.placementZone ?? 0) === config.zone),
      )
      .map((node) => node.id);
  } else {
    const valid =
      config.kind === 'network-partition'
        ? topology.edges
            .filter(
              (edge) =>
                !edge.control &&
                topology.nodes.find((node) => node.id === edge.from)?.kind !==
                  'autoscaler',
            )
            .map((edge) => edge.id)
        : topology.nodes
            .filter((node) => canCrashOneInstance(node.kind, node.config))
            .map((node) => node.id);
    if (config.targets.some((id) => !valid.includes(id)))
      return {
        ok: false,
        error:
          'Some targets are missing or incompatible. Select existing targets for this preset.',
      };
    candidates = config.targets;
  }
  if (candidates.length === 0)
    return {
      ok: false,
      error:
        'No eligible targets. Select components/connections or place components in this failure domain.',
    };
  if (domain && candidates.length > config.maxTargets)
    return {
      ok: false,
      error: `This domain contains ${candidates.length} components, exceeding the ${config.maxTargets}-target blast-radius bound. Raise the bound or choose a smaller domain.`,
    };
  const rng = new Rng(config.seed);
  const events: ChaosEvent[] = [];
  for (let round = 0; round < config.rounds; round++) {
    const atMs = config.baselineMs + round * config.intervalMs;
    let targets: string[] = [];
    if (rng.next() < config.probability) {
      targets = [...candidates];
      if (!domain) {
        for (let i = targets.length - 1; i > 0; i--) {
          const j = Math.floor(rng.next() * (i + 1));
          [targets[i], targets[j]] = [targets[j], targets[i]];
        }
        targets = targets.slice(0, config.maxTargets);
      }
    }
    events.push({ atMs, action: 'inject', round, targets });
    events.push({ atMs: atMs + config.durationMs, action: 'restore', round, targets });
  }
  const last = events.at(-1)!;
  events.push({
    atMs: last.atMs + config.recoveryMs,
    action: 'complete',
    round: config.rounds,
    targets: [],
  });
  return { ok: true, config, events };
}
