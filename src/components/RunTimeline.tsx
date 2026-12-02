import type { MeasuredRun, RunPoint } from '../sim/measured-run';
import { RetainedChart } from './Metrics';
import { trafficTargetVolume } from '../sim/traffic-profile';

export function logicalIntervals(points: readonly RunPoint[]) {
  return points.slice(1).flatMap((point, i) => {
    const before = points[i];
    const durationS = (point.atMs - before.atMs) / 1000;
    if (durationS <= 0) return [];
    const offered = point.offered - before.offered;
    const served = point.served - before.served;
    const failed = point.failed - before.failed;
    return [
      {
        fromMs: before.atMs,
        toMs: point.atMs,
        durationS,
        offered,
        served,
        failed,
        offeredRps: offered / durationS,
        servedRps: served / durationS,
        failedRps: failed / durationS,
        errorPct: served + failed > 0 ? (100 * failed) / (served + failed) : null,
      },
    ];
  });
}

export function RunTimeline({
  result,
  onEdit,
}: {
  result: MeasuredRun;
  onEdit?: (nodeId: string) => void;
}) {
  const measurement = result.measurement;
  const intervals = measurement.buckets;
  const values = (
    field: 'offeredRps' | 'servedRps' | 'failedRps' | 'p99Ms' | 'unresolved',
  ) => intervals.map((point) => ({ ...point, value: point[field] }));
  const windows = [
    ...(result.traffic?.profile.version === 1
      ? result.traffic.profile.surges
      : (result.traffic?.profile.functions.flatMap((f) =>
          f.enabled && f.kind === 'surge'
            ? [{ id: f.id, startS: f.startS, durationS: f.durationS, extraRps: f.rps }]
            : [],
        ) ?? [])),
    ...(result.traffic?.spikeSchedule ?? []),
  ].map((surge) => ({
    fromMs: result.fromMs + surge.startS * 1000,
    toMs: result.fromMs + (surge.startS + surge.durationS) * 1000,
    label: `Configured +${surge.extraRps} logical req/s`,
  }));
  const plotContext = {
    fromMs: result.fromMs,
    toMs: result.toMs,
    markers: result.markers,
    configuredWindows: windows,
  };
  const queued = intervals
    .flatMap((bucket) =>
      bucket.components.map((component) => ({ ...component, throughMs: bucket.toMs })),
    )
    .filter((component) => component.queued > 0)
    .sort((a, b) => b.queued - a.queued)
    .slice(0, 4);
  return (
    <section className="run-review__timeline" aria-label="Actual run timeline">
      <h3>How the run went</h3>
      <p>
        Actual logical requests are recorded at generation and completion. Rates divide
        interval counts by simulated seconds. Successful-request p99 uses only
        completions in that interval; no-sample intervals are gaps. Coverage:{' '}
        {measurement.coverage}; {measurement.wholeRun.successfulSamples} whole-run
        successful samples.
      </p>
      {result.traffic && (
        <RetainedChart
          title="Target vs actual traffic"
          unit="req/s"
          {...plotContext}
          series={[
            {
              label: 'Net target',
              className: 'mx-line-offered',
              values: intervals.map((bucket) => ({
                fromMs: bucket.fromMs,
                toMs: bucket.toMs,
                value:
                  trafficTargetVolume(
                    result.traffic!,
                    (bucket.fromMs - result.fromMs) / 1000,
                    (bucket.toMs - result.fromMs) / 1000,
                    result.manualSurges,
                  ).combinedRequests /
                  ((bucket.toMs - bucket.fromMs) / 1000),
              })),
            },
            {
              label: 'Actual offered',
              className: 'mx-line-goodput',
              values: values('offeredRps'),
            },
            {
              label: 'Actual served',
              className: 'mx-line-failed',
              values: values('servedRps'),
            },
          ]}
        />
      )}
      {windows.length > 0 && (
        <p>
          Shaded windows below are <strong>configured demand intent</strong>, not
          measured arrivals or proof of incident cause. Vertical event lines are
          separately recorded observations or applied interventions.
        </p>
      )}
      <div className="run-review__charts">
        <RetainedChart
          title="Offered and successfully served"
          unit="logical req/s"
          {...plotContext}
          series={[
            {
              label: 'Offered',
              className: 'mx-line-offered',
              values: values('offeredRps'),
            },
            {
              label: 'Successfully served',
              className: 'mx-line-goodput',
              values: values('servedRps'),
            },
          ]}
        />
        <RetainedChart
          title="Successful-request window p99"
          unit="ms"
          {...plotContext}
          series={[
            {
              label: 'Successful completion-window p99',
              className: 'mx-line-p99',
              values: values('p99Ms'),
            },
          ]}
          goal={{ value: result.goals.p99Ms, label: 'Latency requirement' }}
        />
        <RetainedChart
          title="Failed requests"
          unit="logical req/s"
          {...plotContext}
          series={[
            { label: 'Failed', className: 'mx-line-p99', values: values('failedRps') },
          ]}
        />
        <RetainedChart
          title="Unresolved at interval end"
          unit="logical requests"
          {...plotContext}
          series={[
            {
              label: 'Offered cohort still unresolved',
              className: 'mx-line-p95',
              values: values('unresolved'),
            },
          ]}
        />
      </div>
      <p>
        Unresolved at capture:{' '}
        <strong>{measurement.outcomes.unresolvedAtCapture} logical requests</strong> (a
        count, not a failure rate). Whole-run p99:{' '}
        {measurement.wholeRun.p99Ms === null
          ? 'Not measured'
          : `${measurement.wholeRun.p99Ms.toFixed(1)} ms`}
        , independently tallied from {measurement.wholeRun.successfulSamples} successes;{' '}
        {measurement.wholeRun.coverage} latency coverage. Interval percentiles are never
        averaged.
      </p>
      <p>
        Completions carried into this window: {measurement.outcomes.carryInServed}{' '}
        served / {measurement.outcomes.carryInFailed} failed. After the requested
        horizon: {measurement.outcomes.lateServed} late served /{' '}
        {measurement.outcomes.lateFailed} late failed through{' '}
        {(measurement.lateThroughMs / 1000).toFixed(3)}s. Abandoned physical work
        finishing after caller timeout: {measurement.outcomes.lateWorkCompleted}; not
        additional logical successes or failures.
      </p>
      <div className="run-review__table">
        <table>
          <caption>Observed logical traffic intervals · simulated time</caption>
          <thead>
            <tr>
              <th>From–through (s)</th>
              <th>Duration (s)</th>
              <th>Offered count /s</th>
              <th>Served count /s</th>
              <th>Failed count /s</th>
              <th>Failed / settled</th>
              <th>Unresolved</th>
              <th>Success samples</th>
              <th>Window p99 (ms)</th>
            </tr>
          </thead>
          <tbody>
            {intervals.map((point) => (
              <tr key={point.toMs}>
                <td>
                  {(point.fromMs / 1000).toFixed(1)}–{(point.toMs / 1000).toFixed(1)}
                </td>
                <td>{(point.durationMs / 1000).toFixed(3)}</td>
                <td>
                  {point.offered} / {point.offeredRps?.toFixed(1) ?? 'Not measured'}
                </td>
                <td>
                  {point.served} / {point.servedRps?.toFixed(1) ?? 'Not measured'}
                </td>
                <td>
                  {point.failed} / {point.failedRps?.toFixed(1) ?? 'Not measured'}
                </td>
                <td>
                  {point.failurePct === null
                    ? 'Not measured'
                    : `${point.failurePct.toFixed(2)}%`}
                </td>
                <td>{point.unresolved}</td>
                <td>{point.successfulSamples}</td>
                <td>{point.p99Ms?.toFixed(1) ?? 'Not measured'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {windows.length > 0 && (
        <>
          <h4>Configured demand windows · not observations</h4>
          <ul>
            {windows.map((window, i) => (
              <li key={i}>
                {(window.fromMs / 1000).toFixed(1)}–{(window.toMs / 1000).toFixed(1)}s
                [start inclusive, end exclusive] · {window.label}.
              </li>
            ))}
          </ul>
        </>
      )}
      <h4>Timestamped event journal</h4>
      {result.markers.length ? (
        <ol>
          {result.markers.map((marker, i) => (
            <li key={i}>
              {(marker.atMs / 1000).toFixed(3)}s [
              {marker.provenance ?? 'legacy sampled observation'}] · {marker.detail}
            </li>
          ))}
        </ol>
      ) : (
        <p>
          No event marker was recorded. No incident cause or recovery is established.
        </p>
      )}
      <h4>Recovery evidence</h4>
      {result.observedRecovery.length ? (
        <ul>
          {result.observedRecovery.map((recovery, i) => (
            <li key={i}>
              Baseline {(recovery.baseline.fromMs / 1000).toFixed(1)}–
              {(recovery.baseline.toMs / 1000).toFixed(1)}s; degraded{' '}
              {(recovery.degraded.fromMs / 1000).toFixed(1)}–
              {(recovery.degraded.toMs / 1000).toFixed(1)}s; two observed goal-compliant
              windows {(recovery.recovered.fromMs / 1000).toFixed(1)}–
              {(recovery.recovered.toMs / 1000).toFixed(1)}s. Metrics recovered within
              this checked scope; cause not attributed and complete backlog recovery not
              established.
            </li>
          ))}
        </ul>
      ) : (
        <p>
          No observed recovery is established. A scheduled surge end, cleared fault or
          zero-failure bucket alone is not recovery evidence.
        </p>
      )}
      {queued.length > 0 && (
        <>
          <h4>Recorded queued-work evidence</h4>
          <ul>
            {queued.map((component, i) => {
              const node = result.design.nodes.find((node) => node.id === component.id);
              return (
                <li key={i}>
                  {node?.label || component.id} at {(component.atMs / 1000).toFixed(3)}
                  s: {component.queued} queued, {component.inFlight} in flight,{' '}
                  {component.waitingOnDownstream} waiting downstream;{' '}
                  {(component.utilization * 100).toFixed(1)}% smoothed work utilization
                  (not slot saturation). Inspect this component's capacity and
                  dependency waiting; sampled correlation does not prove cause.
                  {onEdit && (
                    <button type="button" onClick={() => onEdit(component.id)}>
                      Inspect {node?.label || component.id} in Simulate
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
