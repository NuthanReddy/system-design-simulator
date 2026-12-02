import { describe, expect, it } from 'vitest';
import { RunMeasurementCapture, observedRecoveries } from './run-measurement';

describe('actual-time logical request measurement windows', () => {
  it('retains interval duration/rates and successful p99 gaps without averaging bucket percentiles', () => {
    const capture = new RunMeasurementCapture('bins', 0, 2500);
    capture.offer(10, 1);
    capture.settle(100, 10, true, 90, 'error', 1);
    capture.offer(200, 2);
    capture.settle(900, 200, true, 700, 'error', 2);
    capture.offer(2200, 3);
    capture.settle(2400, 2200, false, 200, 'error', 3);
    const result = capture.read(2500);
    expect(result.buckets.map((bucket) => bucket.durationMs)).toEqual([
      1000, 1000, 500,
    ]);
    expect(result.buckets.map((bucket) => bucket.p99Ms)).toEqual([700, null, null]);
    expect(result.buckets.map((bucket) => bucket.successfulSamples)).toEqual([2, 0, 0]);
    expect(result.buckets[2].failedRps).toBe(2);
    expect(result.buckets[2].failurePct).toBe(100);
    expect(result.buckets[1].failurePct).toBeNull();
    expect(result.wholeRun.p99Ms).toBeNull();
    expect(result.wholeRun.coverage).toBe('unavailable');
    expect(result.buckets.reduce((sum, bucket) => sum + bucket.offered, 0)).toBe(3);
  });

  it('aligns the exact endpoint with the existing tally and separates carry-in, unresolved and late outcomes', () => {
    const capture = new RunMeasurementCapture('cohorts', 100, 1000);
    capture.settle(200, 100, true, 100, 'error', 5);
    capture.offer(500, 6);
    capture.offer(1000, 7);
    capture.settle(1100, 500, false, 600, 'timeout', 6);
    let result = capture.read(1100);
    expect(result.outcomes).toMatchObject({
      offered: 2,
      served: 1,
      failed: 1,
      carryInServed: 1,
      unresolved: 1,
    });
    capture.settle(1200, 1000, true, 200, 'error', 7);
    result = capture.read(1200);
    expect(result.outcomes.lateServed).toBe(1);
    expect(result.outcomes.unresolved).toBe(1);
    expect(result.outcomes.unresolvedAtCapture).toBe(0);
    expect(result.toMs).toBe(1100);
    expect(result.lateThroughMs).toBe(1200);
  });

  it('does not infer recovery from removing a fault or from one zero-failure interval', () => {
    const capture = new RunMeasurementCapture('no-recovery', 0, 5000);
    capture.intervention({
      atMs: 1000,
      kind: 'fault-injected',
      detail: 'Actual fault',
    });
    capture.intervention({
      atMs: 3000,
      kind: 'fault-cleared',
      detail: 'Actually cleared',
    });
    capture.offer(3200, 1);
    capture.settle(3500, 3200, true, 300, 'error', 1);
    expect(
      observedRecoveries(capture.read(5000), { p99Ms: 200, maxErrorPct: 1 }),
    ).toEqual([]);
  });
});
