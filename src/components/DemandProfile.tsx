import { useMemo, useState } from 'react';
import {
  compileTrafficSpec,
  parseTrafficProfile,
  trafficPreview,
  trafficTargetVolume,
  trafficFunctionRps,
  MAX_TRAFFIC_FUNCTIONS,
  type TrafficFunction,
  type TrafficProfile,
  type RunTrafficSpec,
  type TrafficSurgeAck,
  type TrafficSurgeInput,
} from '../sim/traffic-profile';
import type { SimNode } from '../sim/types';
import { MAX_OFFERED_RPS } from '../sim/traffic-limits';
import { PacketSizeControls, PayloadForecast } from './PacketSizeControls';
import type { PacketSizeDistribution } from '../sim/packet-size';
import './DemandProfile.css';

export const DEMAND_KEY = 'system-design-simulator.demand-editor.v1';
export interface DemandSettings {
  enabled: boolean;
  profile: TrafficProfile;
  seed: number;
  dayStartS: number;
  clients: { id: string; weight: number }[] | null;
}
export function readDemandSettings(): DemandSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(DEMAND_KEY) ?? 'null');
    const profile = parseTrafficProfile(saved?.settings?.profile);
    if (
      saved?.version === 1 &&
      profile &&
      Number.isInteger(saved.settings.seed) &&
      saved.settings.seed >= 0 &&
      saved.settings.seed <= 0xffffffff &&
      Number.isFinite(saved.settings.dayStartS) &&
      saved.settings.dayStartS >= 0 &&
      saved.settings.dayStartS < 86400 &&
      (saved.settings.clients === null ||
        (Array.isArray(saved.settings.clients) &&
          saved.settings.clients.length <= 1000 &&
          saved.settings.clients.every(
            (c: { id?: unknown; weight?: unknown }) =>
              typeof c?.id === 'string' &&
              c.id.length > 0 &&
              typeof c.weight === 'number' &&
              Number.isFinite(c.weight) &&
              c.weight > 0,
          )))
    )
      return { ...saved.settings, enabled: false, profile };
  } catch {
    /* Optional preferences never prevent opening the canvas. */
  }
  return {
    enabled: false,
    profile: { version: 2, functions: [] },
    seed: 1,
    dayStartS: 0,
    clients: null,
  };
}
export function demandSpec(
  settings: DemandSettings,
  clients: readonly SimNode[],
  durationS: number,
): RunTrafficSpec | null {
  if (!settings.enabled) return null;
  const weights =
    settings.clients ??
    clients.map((n) => ({ id: n.id, weight: Math.max(1, n.config.rps) }));
  if (weights.some((w) => !clients.some((n) => n.id === w.id)))
    throw new Error(
      'A selected traffic source is no longer on this canvas. Select the intended clients again.',
    );
  return compileTrafficSpec(
    settings.profile,
    settings.seed,
    durationS,
    settings.dayStartS,
    weights,
  );
}
export function defaultTrafficFunction(
  kind: TrafficFunction['kind'],
  durationS: number,
  rps: number,
  id: string,
): TrafficFunction {
  const common = { id, enabled: true };
  switch (kind) {
    case 'constant':
      return { ...common, kind, rps, startS: 0, durationS };
    case 'linear':
      return {
        ...common,
        kind,
        startRps: rps,
        endRps: rps * 4,
        startS: 0,
        durationS,
        holdAfter: false,
      };
    case 'surge':
      return {
        ...common,
        kind,
        rps: 300,
        startS: 0,
        durationS: Math.min(60, durationS),
      };
    case 'daily-bell':
      return {
        ...common,
        kind,
        overnightRps: rps / 2,
        peakRps: rps * 4,
        peakTimeS: durationS / 2,
        widthS: durationS / 6,
      };
    case 'sine':
      return {
        ...common,
        kind,
        baseRps: rps,
        amplitudeRps: rps / 2,
        periodS: Math.min(60, durationS),
      };
  }
}
const names: Record<TrafficFunction['kind'], string> = {
  constant: 'Constant',
  linear: 'Linear ramp',
  surge: 'Sudden surge',
  'daily-bell': 'Daily bell',
  sine: 'Periodic wave',
};
export function ImmediateDemandSurge({
  available,
  paused,
  measuring,
  onApply,
}: {
  available: boolean;
  paused: boolean;
  measuring: boolean;
  onApply: (input: TrafficSurgeInput) => TrafficSurgeAck;
}) {
  const [durationS, setDurationS] = useState(60),
    [extraRps, setExtraRps] = useState(300);
  const [ack, setAck] = useState<TrafficSurgeAck | null>(null);
  return (
    <details className="demand-editor immediate-surge">
      <summary>Immediate mid-run surge</summary>
      <p>
        Add traffic now without restarting. This intervention is recorded separately
        from the initial experiment.
      </p>
      <div className="run-goals">
        <label>
          Extra requests / second
          <input
            type="number"
            min="0.001"
            max={MAX_OFFERED_RPS}
            value={extraRps}
            onChange={(e) => setExtraRps(Number(e.target.value))}
          />
        </label>
        <label>
          Surge duration (seconds)
          <input
            type="number"
            min="0.001"
            max="86400"
            value={durationS}
            onChange={(e) => setDurationS(Number(e.target.value))}
          />
        </label>
        <button
          type="button"
          disabled={!available}
          onClick={() => setAck(onApply({ durationS, extraRps }))}
        >
          Apply surge now
        </button>
      </div>
      {!available && <p>Available while a summed-functions experiment is active.</p>}
      {ack?.ok && (
        <p role="status">
          Added +{ack.extraRps} req/s from {(ack.appliedAtMs / 1000).toFixed(1)}s to{' '}
          {(ack.endsAtMs / 1000).toFixed(1)}s.
          {paused ? ' Paused until Run resumes.' : ''}
          {measuring
            ? ' Dynamic intervention journaled; initial inputs alone cannot replay it.'
            : ''}
        </p>
      )}
      {ack && !ack.ok && <p role="alert">Not applied: {ack.error}</p>}
    </details>
  );
}
export function DemandProfileEditor({
  settings,
  onChange,
  clients,
  durationS,
  onDuration,
  locked,
  running,
  onRun,
  onFinish,
  effectivePacketSize,
}: {
  settings: DemandSettings;
  onChange: (settings: DemandSettings) => void;
  clients: readonly SimNode[];
  durationS: number;
  onDuration: (seconds: number) => void;
  locked: boolean;
  running: boolean;
  onRun: () => void;
  onFinish: () => void;
  effectivePacketSize?: PacketSizeDistribution;
}) {
  const rps = clients.reduce((sum, node) => sum + node.config.rps, 0);
  const update = (patch: Partial<DemandSettings>) =>
    onChange({ ...settings, ...patch });
  const functions = settings.profile.version === 2 ? settings.profile.functions : [];
  const change = (next: TrafficFunction[]) =>
    update({
      enabled: true,
      profile: {
        version: 2,
        functions: next,
        ...(settings.profile.payloadCompression
          ? { payloadCompression: settings.profile.payloadCompression }
          : {}),
        ...(settings.profile.packetSize
          ? { packetSize: settings.profile.packetSize }
          : {}),
      },
    });
  const { spec, error } = useMemo(() => {
    try {
      const previewSettings = settings.enabled
        ? settings
        : {
            ...settings,
            enabled: true,
            clients: null,
            profile: {
              version: 2 as const,
              ...(settings.profile.payloadCompression
                ? { payloadCompression: settings.profile.payloadCompression }
                : {}),
              functions: [
                defaultTrafficFunction('constant', durationS, rps, 'defaults'),
              ],
              ...(settings.profile.packetSize
                ? { packetSize: settings.profile.packetSize }
                : {}),
            },
          };
      return { spec: demandSpec(previewSettings, clients, durationS), error: '' };
    } catch (e) {
      return {
        spec: null,
        error: e instanceof Error ? e.message : 'Invalid traffic functions.',
      };
    }
  }, [settings, clients, durationS, rps]);
  const preview = useMemo(() => (spec ? trafficPreview(spec) : []), [spec]);
  const volume = useMemo(() => (spec ? trafficTargetVolume(spec) : null), [spec]);
  const peak = Math.max(1, ...preview.map((p) => p.combinedRps));
  const points = (rate: (t: number, net: number) => number) =>
    preview
      .map(
        (p) =>
          `${12 + (p.elapsedS / durationS) * 476},${142 - (rate(p.elapsedS, p.combinedRps) / peak) * 124}`,
      )
      .join(' ');
  const numeric = (
    label: string,
    value: number,
    max: number,
    apply: (n: number) => void,
    min = 0,
  ) => (
    <label key={label}>
      {label}
      <input
        type="number"
        step="any"
        min={min}
        max={max}
        value={value}
        onChange={(e) => apply(Number(e.target.value))}
      />
    </label>
  );
  const patchFunction = (id: string, patch: Partial<TrafficFunction>) =>
    change(
      functions.map((f) => (f.id === id ? ({ ...f, ...patch } as TrafficFunction) : f)),
    );
  const selected =
    settings.clients ??
    clients.map((n) => ({ id: n.id, weight: Math.max(1, n.config.rps) }));
  return (
    <section className="experiment-editor" aria-label="Experiment configuration">
      <fieldset disabled={locked} className="experiment-duration">
        <legend>Total simulation duration</legend>
        <label>
          Duration (seconds)
          <input
            type="number"
            min="1"
            max="86400"
            value={durationS}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n) && n >= 1 && n <= 86400) {
                if (settings.profile.version === 2)
                  change(
                    functions.map((f) =>
                      (f.kind === 'constant' || f.kind === 'linear') &&
                      f.startS === 0 &&
                      f.durationS === durationS
                        ? { ...f, durationS: n }
                        : f,
                    ),
                  );
                onDuration(n);
              }
            }}
          />
        </label>
        <p>
          {durationS}s (
          {(durationS / 60).toLocaleString('en-US', { maximumFractionDigits: 2 })}m)
        </p>
        <div className="experiment-presets">
          {[60, 180, 300, 900].map((seconds) => (
            <button
              type="button"
              key={seconds}
              onClick={() => {
                if (settings.profile.version === 2)
                  change(
                    functions.map((f) =>
                      (f.kind === 'constant' || f.kind === 'linear') &&
                      f.startS === 0 &&
                      f.durationS === durationS
                        ? { ...f, durationS: seconds }
                        : f,
                    ),
                  );
                onDuration(seconds);
              }}
            >
              {seconds === 60 ? '60s' : `${seconds / 60}m`}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset disabled={locked}>
        <legend>Traffic functions</legend>
        <label>
          Traffic source
          <select
            value={
              settings.enabled
                ? settings.profile.version === 2
                  ? 'functions'
                  : 'legacy'
                : 'defaults'
            }
            onChange={(e) => {
              if (e.target.value === 'defaults') update({ enabled: false });
              else if (e.target.value === 'functions')
                change(
                  functions.length
                    ? functions
                    : [
                        defaultTrafficFunction(
                          'constant',
                          durationS,
                          rps,
                          'function-1',
                        ),
                      ],
                );
              else update({ enabled: true });
            }}
          >
            <option value="defaults">Unchanged client defaults</option>
            <option value="functions">Summed traffic functions</option>
            {settings.profile.version === 1 && (
              <option value="legacy">Saved legacy profile</option>
            )}
          </select>
        </label>
        {!settings.enabled && (
          <p>
            Authored client rates and patterns stay unchanged. Choose summed functions
            to compose a time-varying experiment.
          </p>
        )}
        {settings.enabled && settings.profile.version === 1 && (
          <p>
            Saved version-1 profile retained. Choose summed functions to replace it
            explicitly.
          </p>
        )}
        {settings.enabled && settings.profile.version === 2 && (
          <>
            <p className="experiment-equation">
              Net sum R(t) = f₁(t) + … + fₖ(t) · {functions.length} /{' '}
              {MAX_TRAFFIC_FUNCTIONS}
            </p>
            {functions.map((f, i) => (
              <section
                key={f.id}
                className="experiment-function"
                aria-label={`Function ${i + 1}`}
              >
                <div className="experiment-function-head">
                  <label>
                    <input
                      type="checkbox"
                      checked={f.enabled}
                      onChange={(e) =>
                        patchFunction(f.id, { enabled: e.target.checked })
                      }
                    />
                    Function {i + 1}
                  </label>
                  <select
                    aria-label={`Function ${i + 1} type`}
                    value={f.kind}
                    onChange={(e) =>
                      change(
                        functions.map((item) =>
                          item.id === f.id
                            ? {
                                ...defaultTrafficFunction(
                                  e.target.value as TrafficFunction['kind'],
                                  durationS,
                                  rps,
                                  f.id,
                                ),
                                trafficClass: f.trafficClass,
                              }
                            : item,
                        ),
                      )
                    }
                  >
                    {Object.entries(names).map(([kind, name]) => (
                      <option key={kind} value={kind}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    aria-label={`Remove function ${i + 1}`}
                    onClick={() => change(functions.filter((item) => item.id !== f.id))}
                  >
                    Remove
                  </button>
                </div>
                <label>
                  Traffic class
                  <select
                    aria-label={`Function ${i + 1} traffic class`}
                    value={f.trafficClass ?? 'normal'}
                    onChange={(e) => {
                      const trafficClass = e.target.value;
                      if (
                        trafficClass === 'normal' ||
                        trafficClass === 'bad-ip' ||
                        trafficClass === 'bad-header'
                      )
                        patchFunction(f.id, { trafficClass });
                    }}
                  >
                    <option value="normal">Normal</option>
                    <option value="bad-ip">L4 DDoS / Bad IP</option>
                    <option value="bad-header">L7 Bad Header / App attack</option>
                  </select>
                </label>
                <div className="run-goals">
                  {(f.kind === 'constant' || f.kind === 'surge') &&
                    numeric(
                      f.kind === 'surge' ? 'Extra req/s' : 'Requests / second',
                      f.rps,
                      MAX_OFFERED_RPS,
                      (rps) => patchFunction(f.id, { rps }),
                    )}
                  {f.kind === 'linear' && (
                    <>
                      {numeric('Start req/s', f.startRps, MAX_OFFERED_RPS, (startRps) =>
                        patchFunction(f.id, { startRps }),
                      )}
                      {numeric('End req/s', f.endRps, MAX_OFFERED_RPS, (endRps) =>
                        patchFunction(f.id, { endRps }),
                      )}
                    </>
                  )}
                  {(f.kind === 'constant' ||
                    f.kind === 'linear' ||
                    f.kind === 'surge') && (
                    <>
                      {numeric('Start time (s)', f.startS, durationS, (startS) =>
                        patchFunction(f.id, { startS }),
                      )}
                      {numeric(
                        'Active duration (s)',
                        f.durationS,
                        86400,
                        (durationS) => patchFunction(f.id, { durationS }),
                        0.001,
                      )}
                      {f.kind === 'linear' && (
                        <label>
                          <input
                            type="checkbox"
                            checked={f.holdAfter}
                            onChange={(e) =>
                              patchFunction(f.id, { holdAfter: e.target.checked })
                            }
                          />
                          Hold end rate after ramp
                        </label>
                      )}
                      <small>
                        Active {f.startS}s–{f.startS + f.durationS}s
                        {f.kind === 'linear' && f.holdAfter
                          ? ', then holds end rate'
                          : '; zero outside this window'}
                        . Simulation ends at {durationS}s.
                      </small>
                    </>
                  )}
                  {f.kind === 'daily-bell' && (
                    <>
                      {numeric(
                        'Overnight req/s',
                        f.overnightRps,
                        MAX_OFFERED_RPS,
                        (overnightRps) => patchFunction(f.id, { overnightRps }),
                      )}
                      {numeric('Peak req/s', f.peakRps, MAX_OFFERED_RPS, (peakRps) =>
                        patchFunction(f.id, { peakRps }),
                      )}
                      {numeric('Peak time (s)', f.peakTimeS, 86400, (peakTimeS) =>
                        patchFunction(f.id, { peakTimeS }),
                      )}
                      {numeric(
                        'Bell width (s)',
                        f.widthS,
                        43200,
                        (widthS) => patchFunction(f.id, { widthS }),
                        0.001,
                      )}
                    </>
                  )}
                  {f.kind === 'sine' && (
                    <>
                      {numeric('Base req/s', f.baseRps, MAX_OFFERED_RPS, (baseRps) =>
                        patchFunction(f.id, { baseRps }),
                      )}
                      {numeric(
                        'Amplitude req/s',
                        f.amplitudeRps,
                        MAX_OFFERED_RPS,
                        (amplitudeRps) => patchFunction(f.id, { amplitudeRps }),
                      )}
                      {numeric(
                        'Period (s)',
                        f.periodS,
                        86400,
                        (periodS) => patchFunction(f.id, { periodS }),
                        0.001,
                      )}
                    </>
                  )}
                </div>
              </section>
            ))}
            <button
              type="button"
              disabled={functions.length >= MAX_TRAFFIC_FUNCTIONS}
              onClick={() => {
                let index = 1;
                while (functions.some((f) => f.id === `function-${index}`)) index++;
                change([
                  ...functions,
                  defaultTrafficFunction('surge', durationS, rps, `function-${index}`),
                ]);
              }}
            >
              + Add function
            </button>
          </>
        )}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <PacketSizeControls
        value={settings.profile.packetSize}
        compression={settings.profile.payloadCompression}
        onCompressionChange={(payloadCompression) => {
          const profile = { ...settings.profile };
          if (payloadCompression) profile.payloadCompression = payloadCompression;
          else delete profile.payloadCompression;
          update({ profile });
        }}
        locked={locked}
        onChange={(packetSize) => {
          const profile = { ...settings.profile };
          if (packetSize) profile.packetSize = packetSize;
          else delete profile.packetSize;
          update({ profile });
        }}
      />
      {spec && (
        <div className="experiment-preview">
          <svg viewBox="0 0 500 170" role="img" aria-label="Net sum traffic preview">
            {settings.enabled &&
              functions
                .filter((f) => f.enabled)
                .map((f) => (
                  <polyline
                    key={f.id}
                    points={points((t) => trafficFunctionRps(f, t))}
                    fill="none"
                    stroke="var(--text-muted)"
                    opacity=".45"
                    strokeWidth="1"
                  />
                ))}
            <polyline
              data-net-sum
              points={points((_t, net) => net)}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="3"
            />
            <text x="12" y="165" fill="var(--text-muted)" fontSize="12">
              0s
            </text>
            <text
              x="488"
              y="165"
              textAnchor="end"
              fill="var(--text-muted)"
              fontSize="12"
            >
              {durationS}s
            </text>
          </svg>
          <p>
            <strong>Net sum</strong> · Peak net req/s:{' '}
            {Math.max(...preview.map((p) => p.combinedRps)).toLocaleString('en-US', {
              maximumFractionDigits: 1,
            })}
          </p>
          <p>
            Avg req/s:{' '}
            {(volume!.combinedRequests / durationS).toLocaleString('en-US', {
              maximumFractionDigits: 1,
            })}{' '}
            · Estimated total requests:{' '}
            {volume!.combinedRequests.toLocaleString('en-US', {
              maximumFractionDigits: 1,
            })}
          </p>
        </div>
      )}
      {volume && (
        <PayloadForecast
          value={settings.profile.packetSize ?? effectivePacketSize}
          compression={settings.profile.payloadCompression}
          peakRps={Math.max(0, ...preview.map((p) => p.combinedRps))}
          requests={volume.combinedRequests}
        />
      )}
      {!settings.profile.packetSize && effectivePacketSize && (
        <p className="ins-hint">
          Forecast uses the runtime fallback payload because a network or memory limit
          is active. No explicit distribution has been saved.
        </p>
      )}
      <button
        type="button"
        className="btn experiment-run"
        disabled={!locked && !!error}
        onClick={locked ? onFinish : onRun}
      >
        {locked ? 'Finish & evaluate' : 'Run experiment'}
      </button>
      {locked && (
        <p role="status">
          Measured experiment {running ? 'running' : 'paused'}; duration and functions
          are captured until it finishes.
        </p>
      )}
      <details className="demand-editor">
        <summary>Client source weights / Seed</summary>
        <fieldset disabled={locked}>
          {numeric('Experiment seed', settings.seed, 0xffffffff, (seed) =>
            update({ seed: Math.floor(seed) }),
          )}
          {clients.map((n) => (
            <label key={n.id} className="experiment-client">
              <input
                type="checkbox"
                checked={selected.some((w) => w.id === n.id)}
                onChange={(e) =>
                  update({
                    clients: e.target.checked
                      ? [...selected, { id: n.id, weight: Math.max(1, n.config.rps) }]
                      : selected.filter((w) => w.id !== n.id),
                  })
                }
              />
              {n.label}
              <input
                aria-label={`${n.label} source weight`}
                type="number"
                min=".001"
                value={selected.find((w) => w.id === n.id)?.weight ?? 1}
                onChange={(e) =>
                  update({
                    clients: selected.map((w) =>
                      w.id === n.id ? { ...w, weight: Number(e.target.value) } : w,
                    ),
                  })
                }
              />
            </label>
          ))}
        </fieldset>
      </details>
    </section>
  );
}
