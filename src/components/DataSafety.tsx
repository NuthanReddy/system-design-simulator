import type { DataSafetyReport, SafetyMetric, SafetyState } from '../sim/data-safety';
import './DataSafety.css';

export const SAFETY_METRIC_LABELS: Record<SafetyMetric, string> = {
  lostAckedWrites: 'Lost acknowledged writes',
  doubleCharges: 'Duplicate committed charges',
  staleReads: 'Stale read-your-writes',
};

const STATES: Record<SafetyState, string> = {
  unmeasured: 'Not measured',
  unsupported: 'Not modeled in this scope',
  'no-samples': 'No eligible samples',
  partial: 'Partial evidence',
  pending: 'Writes still pending',
  observed: 'Within checked limits',
  violation: 'Modeled violation observed',
};

export function DataSafety({
  report,
  onRefresh,
}: {
  report: DataSafetyReport | null;
  onRefresh?: () => void;
}) {
  return (
    <section className="data-safety" aria-label="Data safety">
      <div className="data-safety__heading">
        <strong>Data safety</strong>
        <span data-state={report?.state ?? 'unmeasured'}>
          {STATES[report?.state ?? 'unmeasured']}
        </span>
        {onRefresh && (
          <button type="button" onClick={onRefresh}>
            Check now
          </button>
        )}
      </div>
      <dl className="data-safety__checks">
        {(report?.checks ?? []).map((check) => (
          <div key={check.metric}>
            <dt>{SAFETY_METRIC_LABELS[check.metric]}</dt>
            <dd data-state={check.state}>
              {check.count === null || check.checked === 0 ? 'Not tested' : check.count}
              <small>
                {STATES[check.state]}; {check.checked.toLocaleString()} eligible
                {check.pending > 0 &&
                  `; ${check.pending.toLocaleString()} pending (not lost)`}
                {check.metric === 'staleReads' &&
                  check.fraction !== null &&
                  `; ${(check.fraction * 100).toFixed(2)}% of eligible reads`}
              </small>
            </dd>
          </div>
        ))}
      </dl>
      <details>
        <summary>What these checks cover</summary>
        <p>
          Actual-run observations of early-acknowledged buffered writes, repeated
          committed charges on the same request path, and reads at stores whose reads
          lag writes. Dropped requests and transport retries are not counted as lost
          acknowledged data or duplicate charges. These checks are not a guarantee of
          general data safety.
        </p>
        {report && (
          <p>
            Checked from {(report.fromMs / 1_000).toFixed(1)}s through{' '}
            {(report.throughMs / 1_000).toFixed(1)}s of this run.
            {!report.fullRun && ' Earlier activity is not covered.'}
            {report.truncated &&
              ' The operation log reached its cap; later activity is not covered.'}{' '}
            Zero is the diagnostic limit unless the scenario specifies another limit.
          </p>
        )}
        {report?.checks.flatMap((check) =>
          check.evidence.map((evidence, index) => (
            <p key={`${check.metric}:${evidence.rid}:${index}`}>
              <strong>{SAFETY_METRIC_LABELS[check.metric]}:</strong> request{' '}
              {evidence.rid} at {evidence.nodeId}.{' '}
              {evidence.check === 'lostAckedWrite'
                ? `Acknowledged at ${(evidence.ackedMs / 1_000).toFixed(1)}s; lost at ${(evidence.lostMs / 1_000).toFixed(1)}s (${evidence.reason}).`
                : evidence.check === 'atMostOnce'
                  ? `${evidence.chargedMs.length} committed charges on one path; second at ${(evidence.chargedMs[1] / 1_000).toFixed(1)}s.`
                  : `Read at ${(evidence.readMs / 1_000).toFixed(1)}s missed its client's acknowledged write, visible at ${(evidence.visibleMs / 1_000).toFixed(1)}s.`}
              {check.evidenceLimited &&
                index === check.evidence.length - 1 &&
                ' Showing the first three captured observations, not every violation.'}
            </p>
          )),
        )}
      </details>
    </section>
  );
}
