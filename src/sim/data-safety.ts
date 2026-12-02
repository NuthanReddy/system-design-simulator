import { checkAtMostOnce, checkLostAckedWrites, checkReadYourWrites } from './oplog';
import type { OpLog, Violation } from './oplog';

export type SafetyMetric = 'lostAckedWrites' | 'doubleCharges' | 'staleReads';
export type SafetyLimit = { maxCount: number } | { maxFraction: number };
export type SafetyLimits = Partial<Record<SafetyMetric, SafetyLimit>>;
export type SafetyState =
  | 'unmeasured'
  | 'unsupported'
  | 'no-samples'
  | 'partial'
  | 'pending'
  | 'observed'
  | 'violation';

export interface SafetyCheck {
  metric: SafetyMetric;
  count: number | null;
  checked: number;
  pending: number;
  fraction: number | null;
  state: SafetyState;
  limit: SafetyLimit;
  evidence: Violation[];
  evidenceLimited: boolean;
}

export interface DataSafetyReport {
  runId: string;
  fromMs: number;
  throughMs: number;
  fullRun: boolean;
  truncated: boolean;
  state: SafetyState;
  checks: SafetyCheck[];
}

export interface SafetyCoverage {
  runId: string;
  fromMs: number;
  throughMs: number;
  fullRun: boolean;
  supported?: Partial<Record<SafetyMetric, boolean>>;
}

const METRICS: readonly SafetyMetric[] = [
  'lostAckedWrites',
  'doubleCharges',
  'staleReads',
];

export function measureDataSafety(
  log: OpLog | null,
  coverage: SafetyCoverage,
  limits: SafetyLimits = {},
): DataSafetyReport {
  const lost = log
    ? checkLostAckedWrites(log, coverage.fromMs, coverage.throughMs)
    : null;
  const charges = log
    ? checkAtMostOnce(log, coverage.fromMs, coverage.throughMs)
    : null;
  const reads = log
    ? checkReadYourWrites(log, coverage.fromMs, coverage.throughMs)
    : null;
  const results = {
    lostAckedWrites: lost,
    doubleCharges: charges,
    staleReads: reads,
  };
  const truncated = log?.truncated ?? false;
  const checks = METRICS.map((metric): SafetyCheck => {
    const supported = coverage.supported?.[metric] !== false;
    const result = supported ? results[metric] : null;
    const limit = limits[metric] ?? { maxCount: 0 };
    const count = result?.count ?? null;
    const checked = result?.checked ?? 0;
    const pending = metric === 'lostAckedWrites' ? (lost?.pending ?? 0) : 0;
    const fraction = count !== null && checked > 0 ? count / checked : null;
    const exceeded =
      count !== null &&
      ('maxCount' in limit
        ? count > limit.maxCount
        : fraction !== null && fraction > limit.maxFraction);
    const state: SafetyState = !supported
      ? 'unsupported'
      : result === null
        ? 'unmeasured'
        : exceeded
          ? 'violation'
          : checked === 0
            ? 'no-samples'
            : truncated || !coverage.fullRun
              ? 'partial'
              : pending > 0
                ? 'pending'
                : 'observed';
    const evidence = result?.violations.slice(0, 3) ?? [];
    return {
      metric,
      count,
      checked,
      pending,
      fraction,
      state,
      limit,
      evidence,
      evidenceLimited: (count ?? 0) > evidence.length,
    };
  });
  const priority: readonly SafetyState[] = [
    'violation',
    'partial',
    'pending',
    'unmeasured',
    'unsupported',
    'no-samples',
    'observed',
  ];
  let state =
    priority.find((candidate) => checks.some((check) => check.state === candidate)) ??
    'unmeasured';
  if (
    state !== 'violation' &&
    checks.some((check) => check.checked > 0) &&
    checks.some(
      (check) => check.state === 'unsupported' || check.state === 'no-samples',
    )
  )
    state = 'partial';
  return { ...coverage, truncated, state, checks };
}

export interface SafetyRun {
  readonly now: number;
  startOpLog(): void;
  readOpLog(): OpLog | null;
}

/** Samples the actual run, not a replay; callers begin a new epoch on reset/comparison. */
export class DataSafetySampler {
  private owner: SafetyRun | null = null;
  private coverage: SafetyCoverage | null = null;
  private sampledAt = Number.NEGATIVE_INFINITY;
  private lastClock = 0;
  private limitsKey = '';
  private report: DataSafetyReport | null = null;

  begin(run: SafetyRun, runId: string): void {
    if (this.owner === run && this.coverage?.runId === runId) return;
    run.startOpLog();
    this.owner = run;
    this.coverage = {
      runId,
      fromMs: run.now,
      throughMs: run.now,
      fullRun: run.now === 0,
    };
    this.sampledAt = Number.NEGATIVE_INFINITY;
    this.lastClock = run.now;
    this.limitsKey = '';
    this.report = null;
  }

  sample(
    run: SafetyRun,
    runId: string,
    limits: SafetyLimits = {},
    force = false,
  ): DataSafetyReport {
    if (
      this.owner !== run ||
      this.coverage?.runId !== runId ||
      run.now < this.lastClock
    ) {
      this.owner = null;
      this.coverage = null;
      this.report = null;
      return measureDataSafety(
        null,
        {
          runId,
          fromMs: run.now,
          throughMs: run.now,
          fullRun: false,
        },
        limits,
      );
    }
    this.lastClock = run.now;
    const limitsKey = JSON.stringify(limits);
    if (
      !force &&
      this.report !== null &&
      limitsKey === this.limitsKey &&
      run.now - this.sampledAt < 5_000
    )
      return this.report;
    this.sampledAt = run.now;
    this.limitsKey = limitsKey;
    this.report = measureDataSafety(
      run.readOpLog(),
      { ...this.coverage, throughMs: run.now },
      limits,
    );
    return this.report;
  }
}
