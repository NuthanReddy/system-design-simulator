import type { Engine } from './engine';
import { compilePostgresOperations, type PostgresStats } from './postgres-profile';
import type { OperationModel } from './operation-model';
import type { DataSafetyReport } from './data-safety';
import type { ChaosReport } from './chaos';
import type { SimSnapshot, Topology } from './types';
import type { SimulationRuntimeStatus } from './traffic-limits';
import {
  normalizePayloadCompression,
  type PayloadCompressionConfig,
} from './packet-size';
import {
  observedRecoveries,
  type RunMeasurement,
  type RunMeasurementCapture,
  type ObservedRecovery,
} from './run-measurement';
import type {
  RunTrafficSpec,
  TrafficRunSummary,
  TrafficRunInput,
  TrafficManualSurgeEntry,
} from './traffic-profile';

export interface RunGoals {
  p99Ms: number;
  maxErrorPct: number;
  durationS: number;
}
export const DEFAULT_RUN_GOALS: RunGoals = {
  p99Ms: 1000,
  maxErrorPct: 1,
  durationS: 60,
};
export const RUN_GOALS_KEY = 'system-design-simulator.run-goals.v1';
export function readRunGoals(): RunGoals {
  try {
    const saved = JSON.parse(localStorage.getItem(RUN_GOALS_KEY) ?? 'null');
    const g = saved?.version === 1 ? saved.goals : null;
    if (
      g &&
      Number.isFinite(g.p99Ms) &&
      g.p99Ms > 0 &&
      Number.isFinite(g.maxErrorPct) &&
      g.maxErrorPct >= 0 &&
      g.maxErrorPct <= 100 &&
      Number.isFinite(g.durationS) &&
      g.durationS >= 1 &&
      g.durationS <= 86400
    )
      return { p99Ms: g.p99Ms, maxErrorPct: g.maxErrorPct, durationS: g.durationS };
  } catch {
    /* An unavailable preference store does not block a run. */
  }
  return { ...DEFAULT_RUN_GOALS };
}
export interface RunPoint {
  atMs: number;
  offered: number;
  served: number;
  failed: number;
}
export interface RunMarker {
  atMs: number;
  detail: string;
  provenance?:
    'actual-application' | 'sampled-state' | 'safety-evidence' | 'observed-metrics';
}
export interface MeasuredGoalCheck {
  metric: 'latency' | 'success' | 'lostAckedWrites' | 'doubleCharges' | 'staleReads';
  unit: 'ms' | '%' | 'count' | 'fraction';
  actual: number | null;
  limit: number;
  eligible: number;
  samples: number;
  numerator: number | null;
  denominator: number | null;
  state: 'pass' | 'fail' | 'pending' | 'not-measured' | 'partial' | 'unsupported';
}
export interface MeasuredRun {
  payloadCompression?: PayloadCompressionConfig;
  bytesDecompressed?: number;
  packetSize?: import('./packet-size').PacketSizeDistribution;
  bytesOffered?: number;
  bytesServed?: number;
  bytesTransferred?: number;
  operationModel?: OperationModel;
  postgres?: { nodeId: string; label: string; stats: PostgresStats }[];
  id: string;
  goals: RunGoals;
  design: Topology;
  seed: number;
  inputKey: string;
  fromMs: number;
  toMs: number;
  status: 'completed' | 'captured' | 'aborted';
  changed: boolean;
  points: RunPoint[];
  markers: RunMarker[];
  offered: number;
  served: number;
  failed: number;
  pending: number;
  p99Ms: number | null;
  latencyFullRun: boolean;
  safety: DataSafetyReport;
  chaos?: ChaosReport;
  observations: string[];
  traffic: RunTrafficSpec | null;
  trafficSummary: TrafficRunSummary | null;
  runInput: TrafficRunInput;
  manualSurges: TrafficManualSurgeEntry[];
  provenance: 'primary-measured-run' | 'primary-early-capture';
  measurement: RunMeasurement;
  goalChecks: MeasuredGoalCheck[];
  observedRecovery: ObservedRecovery[];
  assumptions: string[];
  replaySupported: boolean;
  runtimeLimits: SimulationRuntimeStatus;
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}
export function runInputKey(design: Topology, seed: number, durationS: number): string {
  // Positions/labels are editorial; all modeled config, links and faults remain.
  return canonical({
    seed,
    ...(design.packetSize !== undefined ? { packetSize: design.packetSize } : {}),
    ...(normalizePayloadCompression(design.payloadCompression)
      ? { payloadCompression: normalizePayloadCompression(design.payloadCompression) }
      : {}),
    durationS,
    nodes: design.nodes
      .map(({ id, kind, config }) => ({ id, kind, config }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    edges: [...design.edges].sort((a, b) => a.id.localeCompare(b.id)),
    faults: design.faults ?? [],
    chaos: design.chaos ?? null,
  });
}
export function comparableRuns(a: MeasuredRun, b: MeasuredRun): boolean {
  // An architecture edit may be the independent variable. Workload, schedule,
  // seed, actual observation duration and assessment limits must match.
  const workload = (r: MeasuredRun) =>
    canonical({
      clients: r.design.nodes
        .filter((n) => n.kind === 'client')
        .map(({ id, config }) => ({ id, config }))
        .sort((x, y) => x.id.localeCompare(y.id)),
      faults: r.design.faults ?? [],
      chaos: r.design.chaos ?? null,
      seed: r.seed,
      goals: r.goals,
      duration: r.toMs - r.fromMs,
      traffic: r.traffic,
      ...(normalizePayloadCompression(
        r.payloadCompression ?? r.design.payloadCompression,
      )
        ? {
            payloadCompression: normalizePayloadCompression(
              r.payloadCompression ?? r.design.payloadCompression,
            ),
          }
        : {}),
      safetyLimits: r.safety.checks.map(({ metric, limit }) => ({ metric, limit })),
    });
  return (
    !a.changed &&
    !b.changed &&
    a.replaySupported &&
    b.replaySupported &&
    !a.runtimeLimits.modelLimited &&
    !b.runtimeLimits.modelLimited &&
    a.manualSurges.length === 0 &&
    b.manualSurges.length === 0 &&
    a.status === 'completed' &&
    b.status === 'completed' &&
    a.fromMs === 0 &&
    b.fromMs === 0 &&
    a.measurement.coverage === 'complete' &&
    b.measurement.coverage === 'complete' &&
    a.measurement.journal.length === 0 &&
    b.measurement.journal.length === 0 &&
    !a.measurement.journalTruncated &&
    !b.measurement.journalTruncated &&
    // Legacy arrival and service draws share an RNG; architecture changes
    // only preserve offered demand when an independent traffic profile is active.
    (!!a.traffic || a.inputKey === b.inputKey) &&
    workload(a) === workload(b)
  );
}
export class MeasuredRunRecorder {
  readonly payloadCompression: PayloadCompressionConfig | null;
  readonly packetSize: import('./packet-size').PacketSizeDistribution | null;
  readonly id: string;
  readonly design: Topology;
  readonly goals: RunGoals;
  readonly seed: number;
  readonly inputKey: string;
  readonly fromMs: number;
  readonly endMs: number;
  readonly traffic: RunTrafficSpec | null;
  private readonly capture: RunMeasurementCapture;
  private points: RunPoint[] = [];
  private markers: RunMarker[] = [];
  private signature = '';
  private changed = false;
  private finished: MeasuredRun | null = null;
  private readonly initialStateClean: boolean;
  observeInputs(engine: Engine): void {
    const changed =
      this.inputKey !==
        runInputKey(engine.exportTopology(), this.seed, this.goals.durationS) ||
      canonical(this.traffic) !== canonical(engine.readTrafficSpec());
    if (changed && !this.changed) {
      this.changed = true;
      this.markers.push({
        atMs: engine.now,
        detail:
          'Modeled input changed after capture; completed assessment is unavailable even if later undone.',
      });
    }
  }
  constructor(id: string, engine: Engine, goals: RunGoals) {
    this.payloadCompression = engine.payloadCompressionConfig();
    this.packetSize = engine.packetSizeDistribution();
    this.id = id;
    this.design = freeze(structuredClone(engine.exportTopology()));
    this.goals = freeze({ ...goals });
    this.seed = engine.runSeed();
    this.traffic = freeze(engine.readTrafficSpec());
    this.fromMs = engine.now;
    this.endMs = this.fromMs + goals.durationS * 1000;
    this.inputKey = runInputKey(this.design, this.seed, goals.durationS);
    engine.startTally();
    this.capture = engine.startRunMeasurement(id, goals.durationS * 1000);
    const initial = engine.snapshot();
    this.initialStateClean =
      initial.activeFailures.length === 0 &&
      (initial.duplicating?.length ?? 0) === 0 &&
      (initial.repliesCut?.length ?? 0) === 0 &&
      !Object.values(initial.edgeState).some(
        (state) => state === 'cut' || state === 'blocked',
      );
    this.observe(engine, initial, true);
  }
  observe(engine: Engine, snapshot: SimSnapshot, force = false): void {
    this.observeInputs(engine);
    const last = this.points.at(-1);
    if (!force && last && engine.now - last.atMs < 1000) return;
    this.capture.sample(snapshot);
    const counts = this.capture.read(engine.now).outcomes;
    const point = {
      atMs: engine.now,
      offered: counts.offered,
      served: counts.served,
      failed: counts.failed,
    };
    if (last?.atMs === point.atMs) this.points[this.points.length - 1] = point;
    else this.points.push(point);
    if (this.points.length > 1200)
      this.points = this.points.filter(
        (_, i) => i % 2 === 0 || i === this.points.length - 1,
      );
    const signature = canonical({
      faults: snapshot.activeFailures,
      edges: Object.entries(snapshot.edgeState).filter(
        ([, state]) => state === 'cut' || state === 'blocked',
      ),
      duplicating: snapshot.duplicating ?? [],
      repliesCut: snapshot.repliesCut ?? [],
    });
    if (signature !== this.signature) {
      if (this.signature)
        this.markers.push({
          atMs: engine.now,
          detail: 'Observed fault/link state changed (sampled, not exact onset)',
          provenance: 'sampled-state',
        });
      this.signature = signature;
    }
    this.observeInputs(engine);
  }
  finish(
    engine: Engine,
    safety: DataSafetyReport,
    status: MeasuredRun['status'],
  ): MeasuredRun {
    if (this.finished) return this.finished;
    const snapshot = engine.snapshot();
    this.observe(engine, snapshot, true);
    const tally = engine.readTally();
    const runtimeLimits = engine.runtimeStatus();
    const pendingBoundary = runtimeLimits.lastAdvance?.pendingAtCurrentTime === true;
    this.capture.stop(
      engine.now,
      runtimeLimits.modelLimited
        ? 'Simulator memory protection stopped event processing; model coverage is incomplete.'
        : pendingBoundary
          ? 'Events remain at the final simulated timestamp; assessment coverage is incomplete.'
          : status === 'aborted'
            ? 'Run cancelled.'
            : null,
      runtimeLimits.modelLimited || pendingBoundary,
    );
    const measurement = this.capture.read(engine.now, tally);
    const latency = measurement.normalWholeRun ?? measurement.wholeRun;
    const p99Ms = latency.p99Ms;
    const capturedStatus =
      measurement.coverage === 'interrupted'
        ? 'aborted'
        : status === 'completed' && measurement.toMs < this.endMs
          ? 'captured'
          : status;
    const recovery = observedRecoveries(measurement, this.goals);
    const observations: string[] = [];
    for (const [id, stats] of Object.entries(snapshot.nodes)) {
      const label = this.design.nodes.find((n) => n.id === id)?.label ?? id;
      if (stats.instancesPending)
        observations.push(
          `${label}: ${stats.instancesPending} instances still warming; booked capacity is not serving capacity.`,
        );
      if (stats.instancesDown)
        observations.push(
          `${label}: ${stats.instancesDown} configured instances down; survivors carry the load.`,
        );
      if ((stats.cacheMissRate ?? 0) > 0)
        observations.push(
          `${label}: observed cache miss fraction ${(stats.cacheMissRate! * 100).toFixed(1)}%; inspect connected origin load, not cache presence alone.`,
        );
      if (stats.queued > 0)
        observations.push(
          `${label}: ${stats.queued} queued; inspect held slots and downstream waiting before increasing concurrency.`,
        );
      if ((stats.oomRate ?? 0) > 0)
        observations.push(
          `${label}: observed ${(stats.oomRate ?? 0).toFixed(1)} OOM refusals/s; reserved working sets and fleet baseline count against configured memory.`,
        );
    }
    const postgres = Object.entries(snapshot.nodes).flatMap(([nodeId, stats]) =>
      stats.postgres
        ? [
            {
              nodeId,
              label:
                this.design.nodes.find((node) => node.id === nodeId)?.label ?? nodeId,
              stats: structuredClone(stats.postgres),
            },
          ]
        : [],
    );
    const result: MeasuredRun = {
      ...(this.payloadCompression
        ? {
            payloadCompression: structuredClone(this.payloadCompression),
            bytesDecompressed: measurement.bytesDecompressed ?? 0,
          }
        : {}),
      ...(this.packetSize ? { packetSize: structuredClone(this.packetSize) } : {}),
      ...(postgres.length
        ? { postgres, operationModel: compilePostgresOperations(this.design) }
        : {}),
      id: this.id,
      goals: { ...this.goals },
      design: structuredClone(this.design),
      seed: this.seed,
      inputKey: this.inputKey,
      fromMs: this.fromMs,
      toMs: measurement.toMs,
      status: capturedStatus,
      changed: this.changed,
      points: this.points.map((p) => ({ ...p })),
      markers: [
        ...this.markers,
        ...measurement.journal.map((entry) => ({
          atMs: entry.atMs,
          detail: entry.detail,
          provenance: 'actual-application' as const,
        })),
        ...recovery.map((event) => ({
          atMs: event.recovered.toMs,
          detail:
            'Observed two successful latency/error goal-compliant windows after degradation; cause and backlog recovery not established.',
          provenance: 'observed-metrics' as const,
        })),
        ...safety.checks.flatMap((check) =>
          check.evidence.map((event) => {
            if (event.check === 'lostAckedWrite')
              return {
                atMs: event.lostMs,
                detail: `Safety: acknowledged request ${event.rid} lost at ${event.lostAt}; ${event.copy} copy on ${event.nodeId}; reason ${event.reason}`,
              };
            if (event.check === 'atMostOnce')
              return {
                atMs: event.chargedMs[1] ?? event.invokedMs,
                detail: `Safety: request ${event.rid} committed ${event.chargedMs.length} charges at ${event.nodeIds.join(', ')}`,
              };
            return {
              atMs: event.readMs,
              detail: `Safety: request ${event.rid} read stale state on ${event.nodeId} after acknowledged write ${event.wroteRid}`,
            };
          }),
        ),
        ...(snapshot.chaos?.timeline.map((m) => ({
          atMs: m.atMs,
          detail: `Actual Chaos ${m.action}: ${m.detail}`,
        })) ?? []),
      ].sort((a, b) => a.atMs - b.atMs),
      offered: measurement.outcomes.offered,
      ...(measurement.bytesOffered !== undefined
        ? {
            bytesOffered: measurement.bytesOffered,
            bytesServed: measurement.bytesServed,
            bytesTransferred: measurement.bytesTransferred,
          }
        : {}),
      served: measurement.outcomes.served,
      failed: measurement.outcomes.failed,
      pending: measurement.outcomes.unresolved,
      p99Ms,
      latencyFullRun: latency.coverage === 'complete',
      safety:
        safety.runId === this.id && measurement.coverage !== 'interrupted'
          ? structuredClone(safety)
          : {
              runId: this.id,
              fromMs: this.fromMs,
              throughMs: measurement.toMs,
              fullRun: false,
              truncated: false,
              state: 'unmeasured',
              checks: safety.checks.map((check) => ({
                ...check,
                count: null,
                checked: 0,
                pending: 0,
                fraction: null,
                state: 'unmeasured',
                evidence: [],
                evidenceLimited: false,
              })),
            },
      chaos: snapshot.chaos ? structuredClone(snapshot.chaos) : undefined,
      observations: observations.slice(0, 6),
      traffic: this.traffic,
      trafficSummary:
        measurement.coverage !== 'interrupted' &&
        canonical(this.traffic) === canonical(engine.readTrafficSpec())
          ? engine.trafficSummary()
          : null,
      runInput: {
        version: 1,
        kind: 'traffic-run-input',
        topology: structuredClone(this.design),
        engineSeed: this.seed,
        traffic: this.traffic ? structuredClone(this.traffic) : null,
      },
      manualSurges: measurement.journal.flatMap((entry) =>
        entry.trafficSurge ? [structuredClone(entry.trafficSurge)] : [],
      ),
      provenance:
        capturedStatus === 'completed'
          ? 'primary-measured-run'
          : 'primary-early-capture',
      measurement,
      goalChecks: [],
      observedRecovery: recovery,
      assumptions: [
        'Primary discrete-event engine, not an official Native full-day result.',
        'Rates count logical client requests per actual simulated interval; retries and detached work are not additional user requests.',
        'Latency percentiles use successful root completions only; no samples means Not measured.',
        'Carry-in completions, unresolved offered requests and late physical work are separate cohorts.',
        'Component queue/work-utilization values are timestamped samples, not interval maxima or occupied-slot saturation.',
        'Configured traffic targets are not observed counts; temporal overlap does not prove a cause.',
        'Recovery means observed latency/error windows only, not fault expiry or proof that backlog drained.',
        'Late outcomes were observed only through lateThroughMs; unobserved future outcomes remain unknown.',
        'Comparison requires replay support; observed interventions are not replayed from the initial input alone.',
        ...(measurement.bytesOffered !== undefined
          ? [
              'Payload offered/served bytes include each logical request plus its expected reply. Transferred bytes count physical hops (retries/fan-out included), completed serializers only; partial packets at capture boundaries are excluded.',
              'Full-duplex throughput is the peak request/reply direction, not their sum. Packet forecasts are analytical continuous distributions; integer byte sampling differs by at most half a byte.',
            ]
          : []),
      ],
      replaySupported:
        this.fromMs === 0 &&
        this.initialStateClean &&
        !this.changed &&
        measurement.coverage === 'complete' &&
        measurement.journal.length === 0 &&
        !measurement.journalTruncated,
      runtimeLimits,
    };
    result.goalChecks = measuredGoalChecks(result);
    this.finished = freeze(result);
    return this.finished;
  }
}

export function measuredGoalChecks(run: MeasuredRun): MeasuredGoalCheck[] {
  const measured = run.measurement;
  const complete =
    run.status === 'completed' && !run.changed && measured.coverage === 'complete';
  const normalLatency = measured.normalWholeRun ?? measured.wholeRun;
  const outcomes = measured.normalOutcomes ?? measured.outcomes;
  const samples = normalLatency.successfulSamples;
  const latency = normalLatency.p99Ms;
  const cohortFailed = outcomes.failed - outcomes.carryInFailed;
  const cohortSettled =
    outcomes.served + outcomes.failed - outcomes.carryInServed - outcomes.carryInFailed;
  const failedPct = cohortSettled > 0 ? (cohortFailed / cohortSettled) * 100 : null;
  return [
    {
      metric: 'latency',
      unit: 'ms',
      actual: latency,
      limit: run.goals.p99Ms,
      eligible: samples,
      samples,
      numerator: null,
      denominator: null,
      state:
        latency === null
          ? 'not-measured'
          : latency > run.goals.p99Ms
            ? 'fail'
            : complete
              ? 'pass'
              : 'partial',
    },
    {
      metric: 'success',
      unit: '%',
      actual: failedPct,
      limit: run.goals.maxErrorPct,
      eligible: cohortSettled,
      samples: cohortSettled,
      numerator: cohortSettled > 0 ? cohortFailed : null,
      denominator: cohortSettled > 0 ? cohortSettled : null,
      state:
        failedPct === null
          ? outcomes.unresolved > 0
            ? 'pending'
            : 'not-measured'
          : failedPct > run.goals.maxErrorPct
            ? 'fail'
            : outcomes.unresolved > 0
              ? 'pending'
              : complete
                ? 'pass'
                : 'partial',
    },
    ...run.safety.checks.map((check): MeasuredGoalCheck => {
      const fraction = 'maxFraction' in check.limit;
      const actual =
        check.checked > 0 && check.state !== 'unsupported'
          ? fraction
            ? check.fraction
            : check.count
          : null;
      const limit =
        'maxFraction' in check.limit ? check.limit.maxFraction : check.limit.maxCount;
      const sameWindow =
        run.safety.fromMs === run.fromMs &&
        run.safety.throughMs === run.toMs &&
        run.safety.fullRun;
      return {
        metric: check.metric,
        unit: fraction ? 'fraction' : 'count',
        actual,
        limit,
        eligible: check.checked,
        samples: check.checked,
        numerator: check.count,
        denominator: check.checked > 0 ? check.checked : null,
        state:
          check.state === 'unsupported'
            ? 'unsupported'
            : actual === null
              ? 'not-measured'
              : actual > limit
                ? 'fail'
                : check.pending > 0
                  ? 'pending'
                  : complete && sameWindow && check.state === 'observed'
                    ? 'pass'
                    : 'partial',
      };
    }),
  ];
}
