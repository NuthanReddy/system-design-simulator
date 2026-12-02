import type { FailureReason, RunTally, SimSnapshot } from './types';
import type { TrafficManualSurgeEntry } from './traffic-profile';
import { MAX_BUCKET_LATENCIES, MAX_RECORDED_LATENCIES } from './traffic-limits';
import type { TrafficClass } from './traffic-profile';
import { exp, log } from './fdlibm';

export interface ComponentMeasurement {
  memoryMb?: number;
  memoryUsedMb?: number;
  memoryUtilization?: number;
  oomRate?: number;
  id: string;
  atMs: number;
  queued: number;
  inFlight: number;
  waitingOnDownstream: number;
  /** Existing smoothed work utilization, not occupied-slot saturation. */
  utilization: number;
}

export interface RunMeasurementBucket {
  fromMs: number;
  toMs: number;
  durationMs: number;
  offered: number;
  served: number;
  failed: number;
  offeredRps: number | null;
  servedRps: number | null;
  failedRps: number | null;
  /** Failures / logical requests settled in this completion window. */
  failurePct: number | null;
  successfulSamples: number;
  latencyCoverage: 'complete' | 'sample-limit';
  p99Ms: number | null;
  unresolved: number;
  components: ComponentMeasurement[];
  componentSamples: number;
}

export interface RunIntervention {
  atMs: number;
  kind:
    | 'fault-injected'
    | 'fault-cleared'
    | 'edge-cut'
    | 'edge-restored'
    | 'edge-duplicating'
    | 'edge-duplication-cleared'
    | 'replies-cut'
    | 'replies-restored'
    | 'surge-applied';
  targetId?: string;
  detail: string;
  trafficSurge?: TrafficManualSurgeEntry;
}

export interface RunMeasurement {
  bytesDecompressed?: number;
  normalOutcomes?: RunMeasurement['outcomes'];
  normalWholeRun?: RunMeasurement['wholeRun'];
  normalBuckets?: RunMeasurementBucket[];
  attacks?: { offered: number; blockedAtEdge: number; leakedToOrigin: number };
  /** Observed payload bytes within the capture window; transferred counts completed serializers (unlimited hops at send), excluding partial packets. */
  bytesOffered?: number;
  bytesServed?: number;
  bytesTransferred?: number;
  runtime: 'primary-event-engine';
  fromMs: number;
  toMs: number;
  requestedToMs: number;
  bucketMs: number;
  /** Windows are (fromMs, toMs]; the first also includes its start. */
  windowConvention: 'completion-time-right-closed';
  coverage: 'complete' | 'partial' | 'interrupted';
  interruption: string | null;
  buckets: RunMeasurementBucket[];
  outcomes: {
    offered: number;
    served: number;
    failed: number;
    unresolved: number;
    carryInServed: number;
    carryInFailed: number;
    lateServed: number;
    lateFailed: number;
    unresolvedAtCapture: number;
    /** Abandoned physical calls finishing after their caller timed out, not logical requests. */
    lateWorkCompleted: number;
  };
  lateThroughMs: number;
  failuresByReason: Partial<Record<FailureReason, number>>;
  wholeRun: {
    successfulSamples: number;
    p99Ms: number | null;
    coverage: 'complete' | 'unavailable';
    quantileMethod?: 'bounded-histogram';
    relativeErrorBound?: number;
    absoluteResolutionMs?: number;
  };
  journal: RunIntervention[];
  journalTruncated: boolean;
}

interface Bucket {
  offered: number;
  served: number;
  failed: number;
  p99Ms: number | null;
  unresolved: number;
  components: ComponentMeasurement[];
  componentSamples: number;
  successfulSamples: number;
  latencyLimited: boolean;
}

function p99(samples: ArrayLike<number>): number | null {
  if (!samples.length) return null;
  const sorted = Array.from(samples).sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.99) - 1];
}

const HISTOGRAM_RESOLUTION_MS = 0.000001;
const HISTOGRAM_LOG_STEP = log(1.01);
/** Upper bucket bounds avoid understating p99 after the exact sample cap. */
class LatencyHistogram {
  private counts = new Float64Array(4096);
  private count = 0;
  private max = 0;
  add(ms: number): void {
    const bucket =
      ms > 0
        ? Math.max(
            1,
            Math.min(
              this.counts.length - 1,
              Math.ceil(log(ms / HISTOGRAM_RESOLUTION_MS) / HISTOGRAM_LOG_STEP) + 1,
            ),
          )
        : 0;
    this.counts[bucket]++;
    this.count++;
    this.max = Math.max(this.max, ms);
  }
  p99(): number | null {
    if (!this.count) return null;
    const rank = Math.ceil(this.count * 0.99);
    let seen = 0;
    for (let bucket = 0; bucket < this.counts.length; bucket++) {
      seen += this.counts[bucket];
      if (seen < rank) continue;
      if (bucket === 0) return 0;
      if (bucket === this.counts.length - 1) return this.max;
      return (
        HISTOGRAM_RESOLUTION_MS *
        exp((bucket - 1) * HISTOGRAM_LOG_STEP) *
        (1 + 4 * Number.EPSILON)
      );
    }
    return null;
  }
}

/** Observes actual root events without drawing RNG or creating simulation events. */
export class RunMeasurementCapture {
  private histogram = new LatencyHistogram();
  private readonly normalOnly: boolean;
  private bytesDecompressed: number | undefined;
  private normalCapture: RunMeasurementCapture | null = null;
  private normalSamples: number[] = [];
  private attacks = { offered: 0, blockedAtEdge: 0, leakedToOrigin: 0 };
  payloadDecompressed(atMs: number, bytes: number): void {
    if (this.payloadWithinWindow(atMs))
      this.bytesDecompressed = (this.bytesDecompressed ?? 0) + bytes;
  }
  attackBlocked(atMs: number): void {
    if (this.payloadWithinWindow(atMs)) this.attacks.blockedAtEdge++;
  }
  attackLeaked(atMs: number): void {
    if (this.payloadWithinWindow(atMs)) this.attacks.leakedToOrigin++;
  }
  private bytesOffered: number | undefined;
  private bytesServed: number | undefined;
  private bytesTransferred: number | undefined;
  private payloadWithinWindow(atMs: number): boolean {
    return this.stoppedAt === null && atMs >= this.fromMs && atMs <= this.endMs;
  }
  payloadOffered(atMs: number, bytes: number): void {
    if (this.payloadWithinWindow(atMs))
      this.bytesOffered = (this.bytesOffered ?? 0) + bytes;
  }
  payloadServed(atMs: number, bytes: number): void {
    if (this.payloadWithinWindow(atMs))
      this.bytesServed = (this.bytesServed ?? 0) + bytes;
  }
  payloadTransferred(atMs: number, bytes: number): void {
    if (this.payloadWithinWindow(atMs))
      this.bytesTransferred = (this.bytesTransferred ?? 0) + bytes;
  }
  readonly id: string;
  readonly fromMs: number;
  readonly bucketMs: number;
  readonly endMs: number;
  private buckets: Bucket[] = [];
  private samples: number[] = [];
  private sampleBucket = -1;
  private stoppedAt: number | null = null;
  private interruption: string | null = null;
  private invalidatedTally = false;
  private offered = 0;
  private served = 0;
  private failed = 0;
  private carryInServed = 0;
  private carryInFailed = 0;
  private lateServed = 0;
  private lateFailed = 0;
  private lateWorkCompleted = 0;
  private firstRid: number | null = null;
  private lastRid: number | null = null;
  private failures: Partial<Record<FailureReason, number>> = {};
  private journal: RunIntervention[] = [];
  private journalTruncated = false;

  constructor(
    id: string,
    fromMs: number,
    durationMs: number,
    bucketMs = 1000,
    normalOnly = false,
  ) {
    this.normalOnly = normalOnly;
    if (
      !id ||
      !Number.isFinite(fromMs) ||
      fromMs < 0 ||
      !Number.isFinite(durationMs) ||
      durationMs <= 0 ||
      durationMs > 86400000 ||
      !Number.isFinite(bucketMs) ||
      bucketMs <= 0
    )
      throw new Error('Invalid measured-run window');
    this.id = id;
    this.fromMs = fromMs;
    this.endMs = fromMs + durationMs;
    this.bucketMs = Math.max(bucketMs, Math.ceil(durationMs / 1200));
    if (!normalOnly)
      this.normalCapture = new RunMeasurementCapture(
        id,
        fromMs,
        durationMs,
        this.bucketMs,
        true,
      );
  }

  private unresolved(): number {
    return Math.max(
      0,
      this.offered -
        this.served -
        this.failed +
        this.carryInServed +
        this.carryInFailed,
    );
  }

  private bucket(atMs: number): Bucket {
    const index = Math.max(0, Math.ceil((atMs - this.fromMs) / this.bucketMs) - 1);
    if (index !== this.sampleBucket) {
      if (this.sampleBucket >= 0)
        this.buckets[this.sampleBucket].p99Ms = p99(this.samples);
      this.samples = [];
      this.sampleBucket = index;
    }
    while (this.buckets.length <= index)
      this.buckets.push({
        offered: 0,
        served: 0,
        failed: 0,
        p99Ms: null,
        unresolved: this.unresolved(),
        components: [],
        componentSamples: 0,
        successfulSamples: 0,
        latencyLimited: false,
      });
    return this.buckets[index];
  }

  offer(atMs: number, rid: number | null, trafficClass?: TrafficClass): void {
    if (this.stoppedAt !== null || atMs < this.fromMs || atMs > this.endMs) return;
    if (trafficClass === 'bad-ip' || trafficClass === 'bad-header')
      this.attacks.offered++;
    else this.normalCapture?.offer(atMs, rid);
    const bucket = this.bucket(atMs);
    this.offered++;
    if (rid !== null) {
      this.firstRid ??= rid;
      this.lastRid = rid;
    }
    bucket.offered++;
    bucket.unresolved = this.unresolved();
  }

  settle(
    atMs: number,
    startedAtMs: number,
    ok: boolean,
    latencyMs: number,
    reason: FailureReason,
    rid: number | null,
    trafficClass?: TrafficClass,
  ): void {
    if (this.stoppedAt !== null || atMs < this.fromMs) return;
    if (trafficClass !== 'bad-ip' && trafficClass !== 'bad-header')
      this.normalCapture?.settle(atMs, startedAtMs, ok, latencyMs, reason, rid);
    const cohort =
      rid === null
        ? startedAtMs >= this.fromMs && startedAtMs <= this.endMs
        : this.firstRid !== null && rid >= this.firstRid && rid <= this.lastRid!;
    if (atMs > this.endMs) {
      if (cohort) {
        if (ok) this.lateServed++;
        else this.lateFailed++;
      }
      return;
    }
    const bucket = this.bucket(atMs);
    if (ok) {
      this.histogram.add(latencyMs);
      if (this.normalOnly && this.normalSamples.length < MAX_RECORDED_LATENCIES)
        this.normalSamples.push(latencyMs);
      this.served++;
      bucket.served++;
      if (this.samples.length < MAX_BUCKET_LATENCIES) {
        this.samples.push(latencyMs);
        bucket.successfulSamples++;
      } else bucket.latencyLimited = true;
      if (!cohort) this.carryInServed++;
    } else {
      this.failed++;
      bucket.failed++;
      this.failures[reason] = (this.failures[reason] ?? 0) + 1;
      if (!cohort) this.carryInFailed++;
    }
    bucket.unresolved = this.unresolved();
  }

  lateWork(atMs: number, rid: number): void {
    if (
      this.stoppedAt === null &&
      atMs >= this.fromMs &&
      this.firstRid !== null &&
      rid >= this.firstRid &&
      rid <= this.lastRid!
    )
      this.lateWorkCompleted++;
  }

  sample(snapshot: SimSnapshot): void {
    const atMs = snapshot.system.timeMs;
    if (this.stoppedAt !== null || atMs < this.fromMs || atMs > this.endMs) return;
    const bucket = this.bucket(atMs);
    bucket.components = Object.entries(snapshot.nodes).map(([id, stats]) => ({
      id,
      atMs,
      queued: stats.queued,
      inFlight: stats.inFlight,
      waitingOnDownstream: stats.waitingOnDownstream ?? 0,
      utilization: stats.utilization,
      ...(stats.memoryMb !== undefined
        ? {
            memoryMb: stats.memoryMb,
            memoryUsedMb: stats.memoryUsedMb,
            memoryUtilization: stats.memoryUtilization,
            oomRate: stats.oomRate,
          }
        : {}),
    }));
    bucket.componentSamples++;
  }

  intervention(entry: RunIntervention): void {
    if (this.stoppedAt !== null || entry.atMs < this.fromMs || entry.atMs > this.endMs)
      return;
    if (this.journal.length >= 4096) {
      this.journalTruncated = true;
      return;
    }
    this.journal.push(structuredClone(entry));
  }

  stop(
    atMs: number,
    interruption: string | null = null,
    invalidatesTally = false,
  ): void {
    if (this.stoppedAt !== null) return;
    this.normalCapture?.stop(atMs, interruption, invalidatesTally);
    this.stoppedAt = atMs;
    this.interruption = interruption;
    this.invalidatedTally = invalidatesTally;
  }

  read(atMs: number, tally: RunTally | null = null): RunMeasurement {
    const capturedAt = Math.max(this.fromMs, this.stoppedAt ?? atMs);
    const through = Math.min(capturedAt, this.endMs);
    if (through > this.fromMs) this.bucket(through);
    const buckets = this.buckets.flatMap((bucket, i): RunMeasurementBucket[] => {
      const fromMs = this.fromMs + i * this.bucketMs;
      const toMs = Math.min(through, fromMs + this.bucketMs);
      if (fromMs >= through && bucket.offered + bucket.served + bucket.failed === 0)
        return [];
      const durationMs = Math.max(0, toMs - fromMs);
      const seconds = durationMs / 1000;
      const settled = bucket.served + bucket.failed;
      return [
        {
          fromMs,
          toMs,
          durationMs,
          offered: bucket.offered,
          served: bucket.served,
          failed: bucket.failed,
          offeredRps: seconds > 0 ? bucket.offered / seconds : null,
          servedRps: seconds > 0 ? bucket.served / seconds : null,
          failedRps: seconds > 0 ? bucket.failed / seconds : null,
          failurePct: settled > 0 ? (bucket.failed / settled) * 100 : null,
          successfulSamples: bucket.successfulSamples,
          latencyCoverage: bucket.latencyLimited ? 'sample-limit' : 'complete',
          p99Ms: bucket.latencyLimited
            ? null
            : i === this.sampleBucket
              ? p99(this.samples)
              : bucket.p99Ms,
          unresolved: bucket.unresolved,
          components: bucket.components.map((component) => ({ ...component })),
          componentSamples: bucket.componentSamples,
        },
      ];
    });
    const fullLatency =
      tally?.fromMs === this.fromMs &&
      tally.toMs >= through &&
      tally.latencies.length >= this.served &&
      tally.latencyComplete !== false &&
      !this.invalidatedTally;
    const normal = this.attacks.offered > 0 ? this.normalCapture?.read(atMs) : null;
    const histogramFallback =
      this.served > MAX_RECORDED_LATENCIES && !this.invalidatedTally;
    return {
      runtime: 'primary-event-engine',
      ...(this.bytesDecompressed !== undefined
        ? { bytesDecompressed: this.bytesDecompressed }
        : {}),
      ...(normal
        ? {
            normalOutcomes: normal.outcomes,
            normalWholeRun: normal.wholeRun,
            normalBuckets: normal.buckets,
            attacks: { ...this.attacks },
          }
        : {}),
      ...(this.bytesOffered !== undefined ||
      this.bytesServed !== undefined ||
      this.bytesTransferred !== undefined
        ? {
            bytesOffered: this.bytesOffered ?? 0,
            bytesServed: this.bytesServed ?? 0,
            bytesTransferred: this.bytesTransferred ?? 0,
          }
        : {}),
      fromMs: this.fromMs,
      toMs: through,
      requestedToMs: this.endMs,
      bucketMs: this.bucketMs,
      windowConvention: 'completion-time-right-closed',
      coverage: this.interruption
        ? 'interrupted'
        : through >= this.endMs
          ? 'complete'
          : 'partial',
      interruption: this.interruption,
      buckets,
      outcomes: {
        offered: this.offered,
        served: this.served,
        failed: this.failed,
        unresolved: this.unresolved(),
        carryInServed: this.carryInServed,
        carryInFailed: this.carryInFailed,
        lateServed: this.lateServed,
        lateFailed: this.lateFailed,
        unresolvedAtCapture: Math.max(
          0,
          this.unresolved() - this.lateServed - this.lateFailed,
        ),
        lateWorkCompleted: this.lateWorkCompleted,
      },
      lateThroughMs: capturedAt,
      failuresByReason: { ...this.failures },
      wholeRun: {
        ...(histogramFallback
          ? {
              quantileMethod: 'bounded-histogram' as const,
              relativeErrorBound: 0.01,
              absoluteResolutionMs: HISTOGRAM_RESOLUTION_MS,
            }
          : {}),
        successfulSamples: histogramFallback
          ? this.served
          : this.normalOnly
            ? this.normalSamples.length
            : Math.min(this.served, tally?.latencies.length ?? 0),
        p99Ms: histogramFallback
          ? this.histogram.p99()
          : this.normalOnly
            ? this.normalSamples.length === this.served && !this.invalidatedTally
              ? p99(this.normalSamples)
              : null
            : fullLatency
              ? p99(tally!.latencies.subarray(0, this.served))
              : null,
        coverage:
          histogramFallback ||
          (this.normalOnly
            ? this.normalSamples.length === this.served && !this.invalidatedTally
            : fullLatency)
            ? 'complete'
            : 'unavailable',
      },
      journal: this.journal.map((entry) => structuredClone(entry)),
      journalTruncated: this.journalTruncated,
    };
  }
}

export interface ObservedRecovery {
  afterEventAtMs: number;
  baseline: { fromMs: number; toMs: number };
  degraded: { fromMs: number; toMs: number };
  recovered: { fromMs: number; toMs: number };
  evidence: 'two-observed-goal-compliant-windows';
  cause: 'not-attributed';
}

/** Observed return of latency/error metrics; neither fault expiry nor backlog recovery. */
export function observedRecoveries(
  measurement: RunMeasurement,
  goals: { p99Ms: number; maxErrorPct: number },
): ObservedRecovery[] {
  const full = (measurement.normalBuckets ?? measurement.buckets).filter(
    (bucket) => bucket.durationMs === measurement.bucketMs,
  );
  const healthy = (bucket: RunMeasurementBucket) =>
    bucket.successfulSamples > 0 &&
    bucket.p99Ms !== null &&
    bucket.p99Ms <= goals.p99Ms &&
    bucket.failurePct !== null &&
    bucket.failurePct <= goals.maxErrorPct;
  const degraded = (bucket: RunMeasurementBucket) =>
    (bucket.failurePct !== null && bucket.failurePct > goals.maxErrorPct) ||
    (bucket.p99Ms !== null && bucket.p99Ms > goals.p99Ms);
  return measurement.journal.flatMap((event): ObservedRecovery[] => {
    if (
      !['fault-injected', 'edge-cut', 'replies-cut', 'surge-applied'].includes(
        event.kind,
      )
    )
      return [];
    const prior = full.filter((bucket) => bucket.toMs < event.atMs).slice(-2);
    if (prior.length !== 2 || !prior.every(healthy)) return [];
    const impaired = full.find(
      (bucket) => bucket.fromMs >= event.atMs && degraded(bucket),
    );
    if (!impaired) return [];
    const after = full.filter((bucket) => bucket.fromMs >= impaired.toMs);
    for (let i = 0; i < after.length - 1; i++) {
      const first = after[i],
        second = after[i + 1];
      if (first.toMs === second.fromMs && healthy(first) && healthy(second))
        return [
          {
            afterEventAtMs: event.atMs,
            baseline: { fromMs: prior[0].fromMs, toMs: prior[1].toMs },
            degraded: { fromMs: impaired.fromMs, toMs: impaired.toMs },
            recovered: { fromMs: first.fromMs, toMs: second.toMs },
            evidence: 'two-observed-goal-compliant-windows',
            cause: 'not-attributed',
          },
        ];
    }
    return [];
  });
}
