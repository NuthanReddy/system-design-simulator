import { useEffect, useId, useRef, useState } from 'react';
import { NETWORK_DEFAULTS, type LinkProfile } from '../sim/network';
import type { NodeConfig, SimEdge, SimSnapshot } from '../sim/types';
import { formatMs, NA } from './format';
import { InfoTip } from './InfoTip';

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
  const toggleId = useId();
  return (
    <div className="ins-net-group">
      <div className="ins-opt-row">
        <span className="ins-opt-title">
          <label htmlFor={toggleId} className="row-k">
            Place in a region and availability zone
          </label>
          <InfoTip
            label="About region and zone placement"
            text="Both endpoints must be placed. IDs name educational failure domains, not cloud locations. Outgoing defaults are illustrative one-way delays applied to request and reply; link overrides replace them. Jitter is independent uniform +/- variation clamped at zero. Changing placement alone does not move data or create replicas."
          />
        </span>
        <label className="ins-switch">
          <input
            id={toggleId}
            type="checkbox"
            role="switch"
            aria-label="Place in a region and availability zone"
            checked={placed}
            onChange={(event) =>
              onChange({
                placementRegion: event.currentTarget.checked ? 0 : undefined,
              })
            }
          />
          <span className="ins-switch-track" aria-hidden="true" />
          <span className="ins-switch-state">{placed ? 'On' : 'Off'}</span>
        </label>
      </div>
      {placed && (
        <div className="ins-fields ins-opt-body">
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
        </div>
      )}
    </div>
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
  const bwSelectId = useId();
  return (
    <>
      <div className="ins-section-head">
        <p className="ins-hint">
          {profile.scope === 'unplaced' ? 'Unplaced link' : profile.scope} · Req{' '}
          {formatMs(profile.requestMs)} · Reply {formatMs(profile.responseMs)}
        </p>
        <InfoTip
          label="About network link controls"
          text="Clear an override to inherit placement defaults. Full duplex: each direction has the bandwidth limit independently with a 250 ms TX buffer (fallback 4 KiB request / 16 KiB reply when no payload distribution is set). Reply loss silently drops answers after work completes: configure a caller timeout to stop waiting. Request packet loss reports an immediate crossing failure; cable cuts affect both directions on placed links."
        />
      </div>
      <div className="ins-fields">
        <div className="ins-field-row">
          <label htmlFor={bwSelectId} className="row-k">
            Connection bandwidth
          </label>
          <select
            id={bwSelectId}
            className="ins-number"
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
            <option value="off">Unlimited</option>
            {[0.1, 1, 10, 25, 100, 400, 1000].map((n) => (
              <option key={n} value={n}>
                {n === 1000 ? '1 Tbps' : n === 0.1 ? '100 Mbps' : `${n} Gbps`}
              </option>
            ))}
            <option value="custom">Custom</option>
          </select>
        </div>
        {(edge.bandwidthGbps !== undefined || customBandwidth) && (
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
        )}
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
      {observed?.throughputGbps !== undefined && (
        <div className="ins-stats ins-edge-live" aria-live="polite">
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
            {(observed.responseGbps ?? 0).toFixed(3)} Gbps · TX wait:{' '}
            {formatMs(observed.txQueueWaitMs ?? 0)} · Drops:{' '}
            {(observed.bandwidthDropRate ?? 0).toFixed(1)}/s
          </p>
        </div>
      )}
      <p className="ins-hint" aria-live="polite">
        Crossing: req{' '}
        {observed?.arrivedRps ? formatMs(observed.requestMs) : NA} · reply{' '}
        {observed?.answeredRps ? formatMs(observed.responseMs) : NA} · RTT{' '}
        {observed?.answeredRps ? formatMs(observed.roundTripMs) : NA}
      </p>
    </>
  );
}
