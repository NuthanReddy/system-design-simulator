import type { RunGoals, MeasuredRun } from '../sim/measured-run';
import { comparableRuns } from '../sim/measured-run';
import { DataSafety, SAFETY_METRIC_LABELS } from './DataSafety';
import { RunTimeline } from './RunTimeline';
import { PostgresEvidence } from './PostgresControls';
import { formatPayloadBytes, PAYLOAD_FIELD_LABELS } from './format';
import { packetSizeSummary } from '../sim/packet-size';
import './RunReview.css';
import {
  RUN_STAGES,
  normalizeRunStage,
  type RunStage,
  type SavedRunStage,
} from '../run-stage';
export type { RunStage } from '../run-stage';

export function RunStages({
  stage,
  onStage,
  goals,
  onGoals,
  active,
  running,
  hasResult,
  onStart,
  onFinish,
  presentation = 'full',
  showStart = true,
}: {
  stage: SavedRunStage;
  onStage: (stage: RunStage) => void;
  goals: RunGoals;
  onGoals: (goals: RunGoals) => void;
  active: boolean;
  running: boolean;
  hasResult: boolean;
  onStart: () => void;
  onFinish: () => void;
  presentation?: 'full' | 'navigation' | 'requirements' | 'actions';
  showStart?: boolean;
}) {
  const currentStage = normalizeRunStage(stage);
  return (
    <section
      className={`run-stages run-stages--${presentation}`}
      aria-label="Experiment workflow"
    >
      {(presentation === 'full' || presentation === 'navigation') && (
        <nav aria-label="Experiment stages">
          {RUN_STAGES.map(([id, name], i) => (
            <button
              key={id}
              data-stage={id}
              type="button"
              aria-current={currentStage === id ? 'step' : undefined}
              onClick={() => onStage(id)}
              disabled={id === 'summary' && !hasResult}
            >
              <span aria-hidden="true">{i + 1}.</span> {name}
            </button>
          ))}
        </nav>
      )}
      {(presentation === 'full' || presentation === 'requirements') &&
        currentStage === 'goals' && (
          <div className="run-goals">
            <p>
              Personal evaluation requirements, separate from traffic. No grade or
              historical score.
            </p>
            <label>
              Successful-request p99 limit (ms)
              <input
                type="number"
                min="1"
                max="120000"
                value={goals.p99Ms}
                disabled={active}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (n >= 1 && n <= 120000) onGoals({ ...goals, p99Ms: n });
                }}
              />
            </label>
            <label>
              Failed settled requests limit (%)
              <input
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={goals.maxErrorPct}
                disabled={active}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (n >= 0 && n <= 100) onGoals({ ...goals, maxErrorPct: n });
                }}
              />
            </label>
            <label>
              Measured window (simulated seconds)
              <input
                type="number"
                min="1"
                max="86400"
                value={goals.durationS}
                disabled={active}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (n >= 1 && n <= 86400) onGoals({ ...goals, durationS: n });
                }}
              />
            </label>
          </div>
        )}
      {(presentation === 'full' || presentation === 'actions') &&
        !(currentStage === 'summary' && hasResult && !active) && (
          <div className="run-stages__actions">
            <span>
              {active
                ? `Measured run ${running ? 'in progress' : 'paused, not finished'} · inputs captured`
                : showStart
                  ? 'Live preview is not a measured result'
                  : 'Run experiment captures a seeded measured window; live preview is ungraded'}
            </span>
            {!active ? (
              showStart && (
                <button
                  type="button"
                  onClick={onStart}
                  title="Starts a new seeded measured window; live Run/Pause does not reset the clock"
                >
                  Run experiment
                </button>
              )
            ) : (
              <button type="button" onClick={onFinish}>
                Finish & evaluate
              </button>
            )}
            <small>
              Measured Run restarts the seeded clock; saved canvas stays intact.
            </small>
          </div>
        )}
    </section>
  );
}
const ms = (n: number | null) =>
  n === null ? 'N/A (no successful samples)' : `${n.toFixed(1)} ms`;
export function RunReview({
  result,
  previous,
  onEdit,
  onRerun,
}: {
  result: MeasuredRun;
  previous?: MeasuredRun;
  onEdit: (nodeId?: string) => void;
  onRerun: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const scroll = headingRef.current?.closest('.primary-evaluate-content, .mx');
    if (scroll) scroll.scrollTop = 0;
    headingRef.current?.focus({ preventScroll: true });
  }, [result.id]);
  const normal = result.measurement.normalOutcomes;
  const served = normal?.served ?? result.served;
  const failed = normal?.failed ?? result.failed;
  const settled = served + failed;
  const observedSeconds = Math.max(0, (result.toMs - result.fromMs) / 1000);
  const packet =
    result.packetSize ?? result.traffic?.profile.packetSize ?? result.design.packetSize;
  const payload = packet ? packetSizeSummary(packet) : null;
  const compression =
    result.payloadCompression ??
    result.traffic?.profile.payloadCompression ??
    result.design.payloadCompression;
  const attacks = result.measurement.attacks;
  const errorPct = settled ? (failed / settled) * 100 : null;
  const latencyEvidence =
    result.measurement.normalWholeRun ?? result.measurement.wholeRun;
  const assessable = result.status === 'completed' && !result.changed && settled > 0;
  const latencyHeld =
    result.latencyFullRun &&
    result.p99Ms !== null &&
    result.p99Ms <= result.goals.p99Ms;
  const errorsHeld = errorPct !== null && errorPct <= result.goals.maxErrorPct;
  const enabledSafety = {
    lostAckedWrites: result.design.nodes.some(
      ({ kind, config }) =>
        kind === 'writebehind' ||
        (kind === 'cache' && config.cacheWritePolicy === 'write-back') ||
        ((kind === 'db' || kind === 'replica') && (config.flushEveryMs ?? 0) > 0),
    ),
    doubleCharges: result.design.nodes.some(({ config }) => config.chargeable === 1),
    staleReads: result.design.nodes.some(
      ({ kind, config }) =>
        (kind === 'replica' && config.replicationLagMs > 0) ||
        (kind === 'searchindex' && (config.indexLagMs ?? 0) > 0),
    ),
  };
  const untestedInactiveSafety = result.goalChecks.filter(
    (check) =>
      check.metric !== 'latency' &&
      check.metric !== 'success' &&
      !enabledSafety[check.metric] &&
      check.eligible === 0 &&
      check.samples === 0 &&
      (check.state === 'not-measured' || check.state === 'unsupported'),
  );
  const chaosExercised =
    !result.chaos ||
    (result.chaos.phase === 'complete' &&
      result.chaos.measurements.some((m) => m.phase === 'fault' && m.exercised) &&
      result.chaos.measurements.every((m) => m.verdict === 'pass'));
  const allHeld =
    assessable &&
    latencyHeld &&
    errorsHeld &&
    chaosExercised &&
    result.goalChecks.every(
      (check) => check.state === 'pass' || untestedInactiveSafety.includes(check),
    );
  const intervals = result.measurement.normalBuckets ?? result.measurement.buckets;
  const worst = intervals.reduce<(typeof intervals)[number] | null>(
    (best, p) => (!best || (p.failedRps ?? 0) > (best.failedRps ?? 0) ? p : best),
    null,
  );
  const marker =
    worst &&
    result.markers.filter((m) => m.atMs >= worst.fromMs && m.atMs <= worst.toMs).at(-1);
  const firstSafetyEvent = result.markers.find((m) => m.detail.startsWith('Safety:'));
  return (
    <section className="run-review" aria-label="Evaluate">
      <h2 ref={headingRef} tabIndex={-1}>
        Evaluate
      </h2>
      <div className="run-review__actions">
        <button type="button" onClick={() => onEdit()}>
          Edit in Simulate
        </button>
        <button type="button" onClick={onRerun}>
          Prepare rerun with current design
        </button>
      </div>
      <p>
        Prepare rerun opens Simulate with the current design paused. Press Run
        experiment to start a new measured window.
      </p>
      <h3>Summary & recommendations</h3>
      {latencyEvidence.quantileMethod === 'bounded-histogram' &&
        result.p99Ms !== null && (
          <p>
            Approximate p99 · More than 100,000 successful samples use a bounded
            histogram. The reported percentile is conservatively rounded up by at most{' '}
            {((latencyEvidence.relativeErrorBound ?? 0.01) * 100).toFixed(0)}% (minimum
            bucket resolution: 1 ns), never an average of interval percentiles.
          </p>
        )}
      <p className="run-review__lead">
        {result.status === 'aborted'
          ? 'Run aborted · no completed assessment.'
          : result.status === 'captured'
            ? 'Captured early · planned window incomplete; no completed assessment.'
            : settled === 0
              ? 'Window ended without settled requests · no pass.'
              : result.changed
                ? 'Inputs changed during this run · assessment unavailable.'
                : allHeld
                  ? 'Requirements held within the checked scope.'
                  : 'Window complete · inspect unmet requirements and evidence gaps below.'}
      </p>
      {untestedInactiveSafety.length > 0 && (
        <p>
          Data safety checks marked Not tested had no eligible safety samples and are
          not safety passes. The headline covers applicable measured requirements only.
        </p>
      )}
      <p>
        Actual run {result.id} · {((result.toMs - result.fromMs) / 1000).toFixed(1)}s
        observed · {result.offered} logical requests offered, {result.served} served,{' '}
        {result.failed} failed, {result.pending} unresolved at capture.
      </p>
      {normal && (
        <p>
          Legitimate user requests · {normal.offered} offered, {normal.served} served,{' '}
          {normal.failed} failed, {normal.unresolved} unresolved. Error and latency
          requirements exclude attack traffic.
        </p>
      )}
      {attacks && attacks.offered > 0 && (
        <section aria-label="Attack mitigation">
          <h3>Attack mitigation</h3>
          <p>
            {attacks.offered} attack requests offered · {attacks.blockedAtEdge} blocked
            at edge
            {' · '}
            {attacks.leakedToOrigin} leaked to origin.
          </p>
        </section>
      )}
      {payload && (
        <section aria-label="Observed payload throughput">
          <h3>Payload / throughput · observed</h3>
          <p>
            Captured {packet!.kind} wire payload · Mean request / reply:{' '}
            {formatPayloadBytes(payload.meanRequestBytes)} /{' '}
            {formatPayloadBytes(payload.meanResponseBytes)} · p99:{' '}
            {formatPayloadBytes(payload.p99RequestBytes)} /{' '}
            {formatPayloadBytes(payload.p99ResponseBytes)}
          </p>
          <p>
            Observed request rates:{' '}
            {observedSeconds > 0
              ? `${(result.offered / observedSeconds).toFixed(1)}/s offered · ${(result.served / observedSeconds).toFixed(1)}/s served`
              : 'Not measured (zero-duration window)'}
          </p>
          <p>
            Wire data · Offered data:{' '}
            {result.bytesOffered !== undefined
              ? formatPayloadBytes(result.bytesOffered)
              : 'Not measured'}{' '}
            · Served data:{' '}
            {result.bytesServed !== undefined
              ? formatPayloadBytes(result.bytesServed)
              : 'Not measured'}{' '}
            · Transferred data:{' '}
            {result.bytesTransferred !== undefined
              ? formatPayloadBytes(result.bytesTransferred)
              : 'Not measured'}
          </p>
          {(compression || result.bytesDecompressed !== undefined) && (
            <p>
              Decompressed payload volume expanded in compute:{' '}
              {(result.bytesDecompressed ?? result.measurement.bytesDecompressed) !==
              undefined
                ? formatPayloadBytes(
                    result.bytesDecompressed ?? result.measurement.bytesDecompressed!,
                  )
                : 'Not measured'}
              {' · '}Counts actual Service / Worker compute starts, including downstream
              work and retries.
            </p>
          )}
          <p>
            Observed offered / served / transferred Gbps:{' '}
            {observedSeconds > 0
              ? [result.bytesOffered, result.bytesServed, result.bytesTransferred]
                  .map((bytes) =>
                    bytes === undefined
                      ? 'Not measured'
                      : ((bytes * 8) / observedSeconds / 1e9).toFixed(3),
                  )
                  .join(' / ')
              : 'Not measured'}
          </p>
          <p>
            Observed sampled totals, not target count × mean-size forecasts. Transferred
            data counts completed physical packet serialization (unlimited crossings
            count at send); partial packets at the capture boundary are excluded.
            Downstream crossings and retries can exceed logical request payload totals.
            Downstream calls inherit root request and reply sizes, not independently
            sized RPCs.
          </p>
          <details>
            <summary>Captured payload configuration</summary>
            <dl>
              {Object.entries(packet!).map(([key, value]) => (
                <div key={key}>
                  <dt>{PAYLOAD_FIELD_LABELS[key] ?? key}</dt>
                  <dd>
                    {key.endsWith('Bytes')
                      ? formatPayloadBytes(Number(value))
                      : String(value)}
                  </dd>
                </div>
              ))}
              {compression && (
                <>
                  <div>
                    <dt>Wire compression</dt>
                    <dd>{compression.preset}</dd>
                  </div>
                  <div>
                    <dt>Request inflation in RAM</dt>
                    <dd>{compression.requestInflationRatio}×</dd>
                  </div>
                  <div>
                    <dt>Reply inflation in RAM</dt>
                    <dd>{compression.responseInflationRatio}×</dd>
                  </div>
                  <div>
                    <dt>Codec CPU per decompressed MiB</dt>
                    <dd>{compression.codecCpuMsPerMib ?? 0} ms/MiB</dd>
                  </div>
                </>
              )}
            </dl>
          </details>
        </section>
      )}
      {((result.measurement.failuresByReason.bandwidth ?? 0) > 0 ||
        (result.measurement.failuresByReason.oom ?? 0) > 0 ||
        (result.measurement.failuresByReason['payload-too-large'] ?? 0) > 0) && (
        <p>
          Observed resource refusals · Bandwidth exhausted:{' '}
          {result.measurement.failuresByReason.bandwidth ?? 0} · Out of memory:{' '}
          {result.measurement.failuresByReason.oom ?? 0}
          {' · '}Payload too large (HTTP 413):{' '}
          {result.measurement.failuresByReason['payload-too-large'] ?? 0}
        </p>
      )}
      <RunTimeline result={result} onEdit={(id) => onEdit(id)} />
      {result.postgres?.map((store) => (
        <section
          key={store.nodeId}
          aria-label={`${store.label} retained storage evidence`}
        >
          <h3>{store.label}</h3>
          <PostgresEvidence stats={store.stats} />
        </section>
      ))}
      <div className="run-review__table">
        <table>
          <caption>Targets, observed values and evidence scope</caption>
          <thead>
            <tr>
              <th>Target</th>
              <th>Observed / limit</th>
              <th>Count / eligible</th>
              <th>Verdict</th>
            </tr>
          </thead>
          <tbody>
            {result.goalChecks.map((check) => {
              const sampled = check.eligible > 0 && check.samples > 0;
              return (
                <tr key={check.metric}>
                  <th>
                    {check.metric === 'success'
                      ? normal
                        ? 'Failed / settled legitimate user cohort'
                        : 'Failed / settled offered cohort'
                      : check.metric === 'latency'
                        ? 'Successful-request whole-run p99'
                        : SAFETY_METRIC_LABELS[check.metric]}
                  </th>
                  <td>
                    {!sampled || check.actual === null
                      ? 'Not tested'
                      : check.actual.toFixed(2)}{' '}
                    / {check.limit} {check.unit}
                  </td>
                  <td>
                    {sampled ? (
                      <>
                        {check.numerator ?? check.samples} /{' '}
                        {check.denominator ?? check.eligible}
                      </>
                    ) : check.metric === 'latency' ? (
                      'No successful samples'
                    ) : (
                      'No eligible samples'
                    )}
                  </td>
                  <td>
                    {check.state === 'pending'
                      ? 'Pending unresolved requests'
                      : !sampled && check.state !== 'unsupported'
                        ? 'Not tested'
                        : {
                            pass: 'Held',
                            fail: 'Missed',
                            pending: 'Pending unresolved requests',
                            'not-measured': 'Not tested',
                            partial: 'Partial coverage',
                            unsupported: 'Not modeled',
                          }[check.state]}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {result.chaos && !chaosExercised && (
        <p>
          Chaos did not complete with exercised, passing phase observations. This is not
          a resilience pass.
        </p>
      )}
      {result.trafficSummary && (
        <p>
          Captured demand target:{' '}
          {result.trafficSummary.targetVolume.baselineRequests.toFixed(0)} baseline +{' '}
          {result.trafficSummary.targetVolume.extraRequests.toFixed(0)} EXTRA requested
          arrivals ({result.trafficSummary.targetVolume.baselineMethod}); actual offered{' '}
          {result.trafficSummary.actualOffered}, served{' '}
          {result.trafficSummary.actualServed}, failed{' '}
          {result.trafficSummary.actualFailed}. Target integrals are not observed
          counts. The separate compiled demand schedule is retained below.
        </p>
      )}
      {result.manualSurges.length > 0 && (
        <p>
          {result.manualSurges.length} actual-time demand interventions were applied.
          Their journal is retained. Reset/rerun replays the initial profile only, not
          these interventions; exact dynamic replay and completed comparison are
          unavailable.
        </p>
      )}
      <ul>
        <li>
          Successful-request p99: {ms(result.p99Ms)} / {result.goals.p99Ms} ms ·{' '}
          {!result.latencyFullRun
            ? 'partial tally coverage; not a whole-run verdict'
            : result.p99Ms === null
              ? 'no eligible samples'
              : latencyHeld
                ? 'held in observed window'
                : 'missed in observed window'}
          .
        </li>
        <li>
          Failed / settled: {errorPct === null ? 'N/A' : `${errorPct.toFixed(2)}%`} /{' '}
          {result.goals.maxErrorPct}% ·{' '}
          {errorPct === null
            ? 'no samples'
            : errorsHeld
              ? 'held in observed window'
              : 'missed in observed window'}
          . Unresolved requests are not silently counted as successes.
        </li>
      </ul>
      <p>
        {firstSafetyEvent
          ? `Modeled data-safety violation at ${(firstSafetyEvent.atMs / 1000).toFixed(1)}s: ${firstSafetyEvent.detail}. See actual checker evidence below; transport success did not imply data safety.`
          : worst && worst.failed > 0
            ? `Highest observed failure-rate interval: ${(worst.fromMs / 1000).toFixed(1)}–${(worst.toMs / 1000).toFixed(1)}s (${(worst.durationMs / 1000).toFixed(1)} simulated seconds), ${worst.failedRps?.toFixed(1) ?? 'Not measured'} failed logical requests/s (${worst.failed} failures), ${worst.servedRps?.toFixed(1) ?? 'Not measured'}/s served. ${marker ? `Overlapping marker: ${marker.detail}. Temporal overlap does not prove cause.` : 'No observed event marker establishes a cause.'}`
            : 'No failing interval was observed. This does not establish that a component prevented a failure.'}
      </p>
      <p>
        {!errorsHeld
          ? 'Inspect the largest failing interval and its failure reasons; edit capacity, timeout or recovery settings relevant to that evidence, then rerun.'
          : !latencyHeld
            ? 'Inspect queued work and downstream slot holding; edit the bottleneck indicated by the actual trace, then rerun.'
            : 'Try one deliberate change and rerun with the same workload and fault schedule; component presence alone is not a proven remedy.'}
      </p>
      {previous && (
        <p>
          {comparableRuns(previous, result)
            ? `Comparable observation windows against ${previous.id}: served ${result.served - previous.served >= 0 ? '+' : ''}${result.served - previous.served}, failed ${result.failed - previous.failed >= 0 ? '+' : ''}${result.failed - previous.failed}. This comparison is observational, not proof of cause.`
            : `Previous result ${previous.id} retained. Not directly comparable: architecture, applied interventions, workload, requirements, schedule, seed, duration, completion or input continuity cannot be aligned.`}
        </p>
      )}
      <DataSafety report={result.safety} />
      <details>
        <summary>Timeline, captured inputs and model limits</summary>
        <p>
          Rates below use captured logical client outcomes, not internal retries.
          Legitimate-user requirements exclude attack calls; attack mitigation is
          reported separately. Observation intervals can widen in longer runs.
        </p>
        <p>
          Scheduled faults are captured intent, not proof they exercised a target.
          Restoration markers are not proof that service recovered.
        </p>
        {result.chaos && (
          <p>
            Actual Chaos status: {result.chaos.phase}; phase observations:{' '}
            {result.chaos.measurements
              .map((m) => `${m.phase} ${(m.toMs / 1000).toFixed(1)}s ${m.verdict}`)
              .join('; ')}
            .
          </p>
        )}
        <ul>
          {result.observations.map((observation) => (
            <li key={observation}>{observation}</li>
          ))}
        </ul>
        <p>
          Per-operation requirements are unsupported in this runtime. The primary 36
          immediate-event deck, advanced operation profiles and Kubernetes
          Pods/readiness/rollouts are pending; current faults and fleet counts retain
          their existing discrete-event meanings.
        </p>
        <p>
          P99 is nearest-rank over actual successful tally latencies, never an average
          or maximum of interval p99s. Legacy graded checks use their own authored
          windows and remain separate.
        </p>
        <pre>
          {JSON.stringify(
            {
              goals: result.goals,
              seed: result.seed,
              windowS: result.goals.durationS,
              design: result.design,
              traffic: result.traffic,
              trafficSummary: result.trafficSummary,
              bytesOffered: result.bytesOffered,
              bytesServed: result.bytesServed,
              bytesTransferred: result.bytesTransferred,
              runInput: result.runInput,
              actualManualSurgeJournal: result.manualSurges,
            },
            null,
            2,
          )}
        </pre>
      </details>
    </section>
  );
}
import { useEffect, useRef } from 'react';
