import { useCallback, useState } from 'react';
import { canCrashOneInstance } from '../sim/behaviour';
import { CHAOS_KINDS, defaultChaosConfig, parseChaosConfig } from '../sim/chaos';
import type { ChaosConfig, ChaosReport } from '../sim/chaos';
import type { Topology } from '../sim/types';
import { SimulationNumber } from './NetworkControls';
import { formatMs, formatPct } from './format';
import './Challenge.css';
import './ChaosWorkbench.css';

const LABELS: Record<ChaosConfig['kind'], string> = {
  'instance-crash': 'Seeded instance crashes',
  'zone-outage': 'Availability-zone outage',
  'region-outage': 'Region outage',
  'network-partition': 'Network partition',
};

export function ChaosWorkbench({
  topology,
  report,
  workloadSeed,
  onConfig,
  onStart,
  onStop,
  onClose,
  onSpare,
}: {
  topology: Topology;
  report?: ChaosReport;
  workloadSeed: number;
  onConfig: (config: ChaosConfig) => void;
  onStart: (config: ChaosConfig) => { ok: true } | { ok: false; error: string };
  onStop: () => void;
  onClose: () => void;
  onSpare: (id: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [invalidFields, setInvalidFields] = useState<ReadonlySet<string>>(new Set());
  const reportValidity = useCallback((field: string, valid: boolean) => {
    setInvalidFields((previous) => {
      if (previous.has(field) === !valid) return previous;
      const next = new Set(previous);
      if (valid) next.delete(field);
      else next.add(field);
      return next;
    });
  }, []);
  const config = topology.chaos ?? defaultChaosConfig(topology);
  const active =
    report !== undefined && report.phase !== 'complete' && report.phase !== 'aborted';
  const domain = config.kind === 'zone-outage' || config.kind === 'region-outage';
  const candidates =
    config.kind === 'network-partition'
      ? topology.edges
          .filter(
            (edge) =>
              !edge.control &&
              topology.nodes.find((node) => node.id === edge.from)?.kind !==
                'autoscaler',
          )
          .map((edge) => ({
            id: edge.id,
            label: `${topology.nodes.find((node) => node.id === edge.from)?.label} to ${topology.nodes.find((node) => node.id === edge.to)?.label}`,
          }))
      : topology.nodes.filter((node) => canCrashOneInstance(node.kind));
  const name = (id: string) =>
    topology.nodes.find((node) => node.id === id)?.label ??
    candidates.find((candidate) => candidate.id === id)?.label ??
    id;
  const update = (patch: Partial<ChaosConfig>, showError = true) => {
    const next = parseChaosConfig({ ...config, ...patch });
    if (!next) {
      if (showError)
        setError(
          'Check the bounds: each duration must be 1-60 seconds and fault duration cannot exceed interval. Increase interval before increasing duration.',
        );
      return false;
    }
    setError(null);
    onConfig(next);
    return true;
  };
  const draftProps = (field: string) => ({
    required: true,
    revertInvalidOnBlur: true,
    rejectionHint:
      'Check the configuration bounds. Fault duration cannot exceed injection interval; increase interval before increasing duration.',
    onValidityChange: (valid: boolean) => reportValidity(field, valid),
  });
  const numeric = (
    field: keyof Omit<ChaosConfig, 'version' | 'kind' | 'targets'>,
    label: string,
    min = 1000,
    max = 60000,
    step = 0.1,
    unit = 'ms',
  ) => (
    <SimulationNumber
      key={field}
      label={label}
      value={config[field]}
      min={min}
      max={max}
      step={step}
      unit={unit}
      {...draftProps(field)}
      onChange={(value) => {
        if (value !== undefined) return update({ [field]: value }, false);
      }}
    />
  );
  const faults =
    report?.measurements.filter((measurement) => measurement.phase === 'fault') ?? [];
  const observedFailure = faults.some((measurement) => measurement.verdict === 'fail');
  const affected = [
    ...new Set(
      report?.timeline
        .filter((event) => event.action === 'inject')
        .flatMap((event) => event.targets) ?? [],
    ),
  ];
  const previous = report?.previous;
  const previousFaults =
    previous?.measurements.filter(
      (measurement) => measurement.phase === 'fault' && measurement.exercised,
    ) ?? [];
  const comparable =
    previous &&
    report &&
    previous.workloadSeed === report.workloadSeed &&
    JSON.stringify(previous.config) === JSON.stringify(report.config);
  return (
    <section className="chal chaos-workbench" aria-label="Chaos workbench">
      <header className="chal-head">
        <div className="chal-head-text">
          <span className="label chal-kicker">Design, test, diagnose, improve</span>
          <h2 className="chal-name">Chaos workbench</h2>
        </div>
        <button
          className="btn btn-sm"
          type="button"
          onClick={onClose}
          aria-label="Close chaos workbench"
        >
          Close
        </button>
      </header>
      <p className="ins-hint">
        Inspired by Chaos Monkey's instance-failure discipline. All experiments stay
        inside this browser simulation; no real infrastructure is accessed.
      </p>
      <fieldset disabled={active}>
        <legend>Steady-state hypothesis</legend>
        <div className="ins-fields">
          {numeric('maxP99Ms', 'Maximum phase p99', 1, 120000)}
          <SimulationNumber
            label="Maximum completion errors"
            value={Number((config.maxErrorRate * 100).toPrecision(15))}
            min={0}
            max={100}
            step={0.1}
            unit="%"
            {...draftProps('maxErrorRate')}
            onChange={(value) => {
              if (value !== undefined)
                return update({ maxErrorRate: value / 100 }, false);
            }}
          />
        </div>
        <p className="ins-hint">
          Injection is blocked if the baseline already fails. Each phase measures actual
          completed calls: error fraction, successful-call p99 and goodput. Calls
          started in an earlier phase can finish in the next.
        </p>
        <label className="chaos-choice">
          Experiment preset
          <select
            aria-label="Experiment preset"
            value={config.kind}
            onChange={(event) => {
              const kind = event.currentTarget.value as ChaosConfig['kind'];
              const targets =
                kind === 'network-partition'
                  ? topology.edges
                      .filter(
                        (edge) =>
                          !edge.control &&
                          topology.nodes.find((node) => node.id === edge.from)?.kind !==
                            'autoscaler',
                      )
                      .map((edge) => edge.id)
                  : defaultChaosConfig(topology).targets;
              update({ kind, targets });
            }}
          >
            {CHAOS_KINDS.map((kind) => (
              <option value={kind} key={kind}>
                {LABELS[kind]}
              </option>
            ))}
          </select>
        </label>
        {domain ? (
          <div className="ins-fields">
            {numeric('region', 'Target region', 0, 999, 1, '')}
            {config.kind === 'zone-outage' &&
              numeric('zone', 'Target zone', 0, 999, 1, '')}
            <p className="ins-hint">
              All placed serving components in this domain fail, not traffic
              generators/controllers. The entire group must fit the blast-radius bound;
              no partial outage is mislabeled a whole zone.
            </p>
          </div>
        ) : (
          <fieldset className="chaos-targets">
            <legend>Eligible targets</legend>
            {candidates.map((candidate) => (
              <label key={candidate.id}>
                <input
                  type="checkbox"
                  checked={config.targets.includes(candidate.id)}
                  onChange={(event) =>
                    update({
                      targets: event.currentTarget.checked
                        ? [...config.targets, candidate.id]
                        : config.targets.filter((id) => id !== candidate.id),
                    })
                  }
                />{' '}
                {candidate.label}
              </label>
            ))}
            {config.targets.some(
              (id) => !candidates.some((candidate) => candidate.id === id),
            ) && (
              <p role="alert" className="ins-hint is-danger">
                Some saved targets no longer exist. Choose a preset again to select
                current targets.
              </p>
            )}
          </fieldset>
        )}
        <div className="ins-fields">
          {numeric('seed', 'Fault-selection seed', 0, 0xffffffff, 1, '')}
          {numeric('maxTargets', 'Maximum simultaneous targets', 1, 200, 1, 'targets')}
          {numeric('rounds', 'Experiment rounds', 1, 20, 1, 'rounds')}
          <SimulationNumber
            label="Injection probability per round"
            value={Number((config.probability * 100).toPrecision(15))}
            min={0}
            max={100}
            step={0.1}
            unit="%"
            {...draftProps('probability')}
            onChange={(value) => {
              if (value !== undefined)
                return update({ probability: value / 100 }, false);
            }}
          />
          {numeric('baselineMs', 'Steady-state baseline')}
          {numeric('intervalMs', 'Injection interval')}
          {numeric('durationMs', 'Fault duration')}
          {numeric('recoveryMs', 'Final recovery observation')}
        </div>
        <p className="ins-hint">
          The target bound counts component fleets or connections, not individual
          replicas. An instance crash removes one replica per selected fleet; domain
          outages remove every replica in each affected fleet.
        </p>
      </fieldset>
      <p className="ins-hint">
        Workload seed: {workloadSeed}. Starting explicitly resets the workload, cache
        state and clock and replays the saved manual schedule. Rounds do not overlap.
        Stop/Close restores only experiment-owned faults; manual replacements survive.
        Imported configurations never auto-start.
      </p>
      {error && (
        <p className="ins-hint is-danger" role="alert">
          {error}
        </p>
      )}
      <div className="chaos-actions">
        <button
          className="btn"
          type="button"
          disabled={active || error !== null || invalidFields.size > 0}
          onClick={() => {
            const result = onStart(config);
            setError(result.ok ? null : result.error);
          }}
        >
          Reset and run experiment
        </button>
        <button className="btn" type="button" disabled={!active} onClick={onStop}>
          Stop and restore
        </button>
      </div>
      {report && (
        <>
          <h3 aria-live="polite">Experiment: {report.phase}</h3>
          <div className="chaos-table-wrap">
            <table className="chaos-table">
              <caption>Observed phase outcomes, not configured percentages</caption>
              <thead>
                <tr>
                  <th>Phase</th>
                  <th>Errors</th>
                  <th>p99</th>
                  <th>Good/s</th>
                  <th>Hypothesis</th>
                </tr>
              </thead>
              <tbody>
                {report.measurements.map((phase, index) => (
                  <tr key={index}>
                    <th>{phase.phase}</th>
                    <td>{formatPct(phase.errorRate)}</td>
                    <td>
                      {phase.p99Ms === null ? 'no successes' : formatMs(phase.p99Ms)}
                    </td>
                    <td>{phase.goodputRps.toFixed(1)}</td>
                    <td>{phase.verdict}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {previous && (
            <p className="ins-hint">
              Previous exercised fault-phase worst error fraction:{' '}
              {previousFaults.length
                ? formatPct(Math.max(...previousFaults.map((phase) => phase.errorRate)))
                : 'not exercised'}
              .{' '}
              {comparable
                ? 'Same workload/fault seeds and experiment settings.'
                : 'Settings or seeds differ; not a like-for-like comparison.'}{' '}
              Topology changes can alter subsequent shared RNG draws, so equal seeds are
              not a promise of an identical packet trace.
            </p>
          )}
          {observedFailure && (
            <section aria-label="Observed failure and candidate solutions">
              <h3>Observed failure and candidate solutions</h3>
              <p className="ins-hint">
                The measured fault phase violated the hypothesis. Injected targets:{' '}
                {affected.map(name).join(', ')}. These are candidate remedies, not
                proven fixes; apply deliberately, then repeat the experiment.
              </p>
              {report.config.kind === 'instance-crash' ? (
                <>
                  <p className="ins-hint">
                    Spare instance capacity can keep a one-instance failure from
                    removing an entire serving tier. It costs more and cannot fix a
                    whole-zone outage or downstream bottleneck.
                  </p>
                  {affected
                    .filter((id) => {
                      const node = topology.nodes.find((entry) => entry.id === id);
                      return node && (node.config.instances ?? 1) < 2;
                    })
                    .map((id) => (
                      <button
                        className="btn btn-sm"
                        key={id}
                        type="button"
                        disabled={active}
                        onClick={() => onSpare(id)}
                      >
                        Add a spare instance to {name(id)}
                      </button>
                    ))}
                </>
              ) : (
                <p className="ins-hint">
                  {report.config.kind === 'network-partition'
                    ? 'Consider an independent route/failover, suitable local caching, and bounded timeouts/retries. Extra retries on the same cut link do not create reachability.'
                    : 'Spread independent serving/storage nodes across failure domains and route to healthy alternatives. More instances in one placed card still share that domain. Replication adds consistency, network and cost tradeoffs; placement alone does not copy data.'}
                </p>
              )}
            </section>
          )}
          <h3>Experiment event timeline</h3>
          <ol className="chaos-timeline">
            {report.timeline.map((event, index) => (
              <li key={index}>
                <strong>
                  {(event.atMs / 1000).toFixed(1)}s {event.action}
                </strong>
                {event.targets.length > 0 && `: ${event.targets.map(name).join(', ')}`}
                <p className="ins-hint">{event.detail}</p>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
