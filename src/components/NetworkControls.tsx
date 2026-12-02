import { useEffect, useId, useRef, useState } from 'react';
import { NETWORK_DEFAULTS, type LinkProfile } from '../sim/network';
import type { NodeConfig, SimEdge, SimSnapshot } from '../sim/types';
import { formatMs } from './format';

export function SimulationNumber({
  label,
  value,
  fallback = 0,
  blankWhenUnset = false,
  min = 0,
  max = 120000,
  step = 0.1,
  unit = 'ms',
  onChange,
  required = false,
  revertInvalidOnBlur = false,
  rejectionHint = 'This value is not valid for the current configuration.',
  onValidityChange,
}: {
  label: string;
  value?: number;
  fallback?: number;
  blankWhenUnset?: boolean;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  onChange: (value: number | undefined) => void | boolean;
  required?: boolean;
  revertInvalidOnBlur?: boolean;
  rejectionHint?: string;
  onValidityChange?: (valid: boolean) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [rejected, setRejected] = useState(false);
  const invalid =
    rejected ||
    (draft !== null &&
      (draft === ''
        ? required
        : !Number.isFinite(Number(draft)) ||
          Number(draft) < min ||
          Number(draft) > max ||
          (step === 1 && !Number.isInteger(Number(draft)))));
  const validityCallback = useRef(onValidityChange);
  useEffect(() => {
    validityCallback.current = onValidityChange;
  });
  useEffect(() => {
    validityCallback.current?.(!invalid);
    return () => validityCallback.current?.(true);
  }, [invalid]);
  const revert = () => {
    setDraft(null);
    setRejected(false);
  };
  return (
    <div className="ins-field-row">
      <label htmlFor={id} className="row-k">
        {label}
      </label>
      <span className="ins-number-wrap">
        <input
          id={id}
          className="ins-number"
          type="number"
          min={min}
          max={max}
          step={step}
          required={required}
          aria-invalid={invalid || undefined}
          value={draft ?? String(value ?? (blankWhenUnset ? '' : fallback))}
          onChange={(event) => {
            const text = event.currentTarget.value;
            setDraft(text);
            setRejected(false);
            const n = Number(text);
            if (
              text !== '' &&
              Number.isFinite(n) &&
              n >= min &&
              n <= max &&
              (step !== 1 || Number.isInteger(n))
            )
              setRejected(onChange(n) === false);
          }}
          onBlur={() => {
            if (invalid) {
              if (revertInvalidOnBlur) revert();
              return;
            }
            if (draft === '') onChange(undefined);
            setDraft(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') revert();
          }}
        />
        <span className="ins-unit">{unit}</span>
      </span>
      {invalid && (
        <p className="ins-hint is-danger" role="alert">
          {rejected
            ? rejectionHint
            : `Use ${step === 1 ? 'a whole number' : 'a number'} from ${min} to ${max}.`}
        </p>
      )}
    </div>
  );
}

export function NetworkNodeControls({
  config,
  onChange,
}: {
  config: NodeConfig;
  onChange: (patch: Partial<NodeConfig>) => void;
}) {
  const placed = config.placementRegion !== undefined;
  return (
    <>
      <label className="ins-hint">
        <input
          type="checkbox"
          checked={placed}
          onChange={(event) =>
            onChange({
              placementRegion: event.currentTarget.checked ? 0 : undefined,
            })
          }
        />{' '}
        Place in a region and availability zone
      </label>
      <p className="ins-hint">
        Both endpoints must be placed. IDs name educational failure domains, not cloud
        locations. Outgoing defaults below are illustrative one-way delays, applied to
        both request and reply; link overrides replace, not add to, them.
      </p>
      {placed && (
        <div className="ins-fields">
          <SimulationNumber
            label="Region ID"
            value={config.placementRegion}
            max={999}
            step={1}
            unit=""
            onChange={(placementRegion) => onChange({ placementRegion })}
          />
          <SimulationNumber
            label="Zone ID"
            value={config.placementZone}
            max={999}
            step={1}
            unit=""
            onChange={(placementZone) => onChange({ placementZone })}
          />
          {(Object.keys(NETWORK_DEFAULTS) as (keyof typeof NETWORK_DEFAULTS)[]).map(
            (field) => (
              <SimulationNumber
                key={field}
                label={
                  {
                    sameZoneMs: 'Same-zone one-way delay',
                    interZoneMs: 'Inter-zone one-way delay',
                    crossRegionMs: 'Cross-region one-way delay',
                    networkJitterMs: 'Default network jitter',
                  }[field]
                }
                value={config[field]}
                fallback={NETWORK_DEFAULTS[field]}
                onChange={(value) => onChange({ [field]: value })}
              />
            ),
          )}
          <p className="ins-hint">
            Jitter is independent uniform +/- variation, clamped at zero. Changing
            placement alone does not move data or create replicas.
          </p>
        </div>
      )}
    </>
  );
}

export interface NetworkEdgeView {
  edge: SimEdge;
  profile: LinkProfile;
  observed?: NonNullable<SimSnapshot['network']>[string];
}

export function NetworkEdgeControls({
  network,
  onChange,
}: {
  network: NetworkEdgeView;
  onChange: (patch: Partial<SimEdge>) => void;
}) {
  const { edge, profile, observed } = network;
  const [customBandwidthId, setCustomBandwidthId] = useState<string | null>(null);
  const customBandwidth = customBandwidthId === edge.id;
  return (
    <>
      <p className="ins-hint">
        {profile.scope === 'unplaced' ? 'Unplaced / legacy link' : profile.scope}.{' '}
        Configured one-way request {formatMs(profile.requestMs)}, reply{' '}
        {formatMs(profile.responseMs)}. Clear an override to inherit placement defaults.
        Old unplaced links delay requests only.
      </p>
      <div className="ins-fields">
        <label className="ins-owned-field">
          <span>Connection bandwidth</span>
          <select
            aria-label="Connection bandwidth"
            value={
              edge.bandwidthGbps === undefined
                ? 'off'
                : !customBandwidth &&
                    [0.1, 1, 10, 25, 100, 400, 1000].includes(edge.bandwidthGbps)
                  ? String(edge.bandwidthGbps)
                  : 'custom'
            }
            onChange={(event) => {
              const value = event.currentTarget.value;
              setCustomBandwidthId(value === 'custom' ? edge.id : null);
              onChange({
                bandwidthGbps:
                  value === 'off'
                    ? undefined
                    : value === 'custom'
                      ? (edge.bandwidthGbps ?? 100)
                      : Number(value),
              });
            }}
          >
            <option value="off">Unlimited (legacy)</option>
            {[0.1, 1, 10, 25, 100, 400, 1000].map((n) => (
              <option key={n} value={n}>
                {n === 1000 ? '1 Tbps' : n === 0.1 ? '100 Mbps' : `${n} Gbps`}
              </option>
            ))}
            <option value="custom">Custom</option>
          </select>
        </label>
        <SimulationNumber
          label="Bandwidth limit"
          value={edge.bandwidthGbps}
          blankWhenUnset
          min={0.001}
          max={100000}
          step={0.001}
          unit="Gbps"
          onChange={(bandwidthGbps) => {
            setCustomBandwidthId(bandwidthGbps !== undefined ? edge.id : null);
            onChange({ bandwidthGbps });
          }}
        />
        <SimulationNumber
          label="Request delay override"
          value={edge.latencyMs}
          fallback={profile.requestMs}
          onChange={(latencyMs) => onChange({ latencyMs })}
        />
        <SimulationNumber
          label="Reply delay override"
          value={edge.responseLatencyMs}
          fallback={profile.responseMs}
          onChange={(responseLatencyMs) => onChange({ responseLatencyMs })}
        />
        <SimulationNumber
          label="Link jitter override"
          value={edge.jitterMs}
          fallback={profile.jitterMs}
          onChange={(jitterMs) => onChange({ jitterMs })}
        />
        <SimulationNumber
          label="Reply loss"
          value={(edge.responseLossRate ?? 0) * 100}
          max={100}
          unit="%"
          onChange={(percent) => onChange({ responseLossRate: (percent ?? 0) / 100 })}
        />
      </div>
      <p className="ins-hint">
        Full duplex: each direction has this limit independently, with a 250 ms TX
        buffer. Clear the limit for unlimited bandwidth. Experiment controls payload
        sizes; limits without an explicit distribution use a runtime 4 KiB request / 16
        KiB reply fallback.
      </p>
      {observed?.throughputGbps !== undefined && (
        <div className="ins-stats" aria-live="polite">
          <p
            className={`ins-hint ${(observed.bandwidthDropRate ?? 0) > 0 ? 'is-danger' : (observed.bandwidthUtil ?? 0) >= 0.85 ? 'is-warn' : ''}`}
          >
            Peak direction: {observed.throughputGbps.toFixed(3)} Gbps
            {edge.bandwidthGbps !== undefined
              ? ` / ${edge.bandwidthGbps} Gbps limit`
              : ' / unlimited'}
            {observed.bandwidthUtil !== undefined &&
              ` · ${(observed.bandwidthUtil * 100).toFixed(1)}% utilization`}
          </p>
          <p className="ins-hint">
            Request: {(observed.requestGbps ?? 0).toFixed(3)} Gbps · Reply:{' '}
            {(observed.responseGbps ?? 0).toFixed(3)} Gbps
          </p>
          <p className="ins-hint">
            TX queue wait: {formatMs(observed.txQueueWaitMs ?? 0)} · Bandwidth drops:{' '}
            {(observed.bandwidthDropRate ?? 0).toFixed(1)}/s
          </p>
        </div>
      )}
      <p className="ins-hint">
        Reply loss silently drops answers after work completes: configure a caller
        timeout to stop waiting. Request packet loss below reports an immediate crossing
        failure; cable cuts affect both directions on placed links.
      </p>
      <p className="ins-hint" aria-live="polite">
        Observed mean request crossing:{' '}
        {observed?.arrivedRps ? formatMs(observed.requestMs) : 'no samples'}. Reply
        crossing: {observed?.answeredRps ? formatMs(observed.responseMs) : 'no samples'}
        . Call round trip:{' '}
        {observed?.answeredRps ? formatMs(observed.roundTripMs) : 'no samples'}. Round
        trip includes target queue, own work and downstream waits; lost/timed-out
        replies are excluded, not counted as fast successes.
      </p>
    </>
  );
}
