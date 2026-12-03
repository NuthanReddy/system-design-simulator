import { useEffect, useId, useState } from 'react';
import { CircleHelp } from 'lucide-react';
import type { NodeConfig, NodeStats, SimNode } from '../sim/types';
import {
  defaultHostControls,
  HOST_CONTROL_SCOPES,
  parseHostControls,
  type HostControlKey,
} from '../sim/host-controls';
import {
  defaultQueueDeliveryRetry,
  parseQueueDeliveryRetry,
} from '../sim/queue-delivery';
import { InfoTip } from './InfoTip';
import { Term } from './Tooltip';

const CONTROL_NAMES: Record<HostControlKey, string> = {
  rateLimiter: 'Rate limiting',
  loadShedder: 'Load shedding',
  circuitBreaker: 'Circuit breaker',
  bulkhead: 'Bulkheads',
  autoscaler: 'Autoscaling',
  region: 'Placement',
  apiGateway: 'Gateway',
  sidecar: 'Sidecar proxy',
};

const CONTROL_HELP: Record<HostControlKey, string> = {
  ...HOST_CONTROL_SCOPES,
  region:
    'Placement only; not a request hop or failover switch. Overrides base Region and zone identifiers while enabled. Turning Placement off restores base placement.',
};

const RESILIENCE_KEYS: readonly HostControlKey[] = [
  'sidecar',
  'circuitBreaker',
  'rateLimiter',
  'loadShedder',
  'bulkhead',
];

const SCALING_KEYS: readonly HostControlKey[] = ['autoscaler', 'region'];

const FIELD_LABELS: Record<string, string> = {
  rateLimitRps: 'Rate limit (requests/s)',
  burst: 'Burst allowance (requests)',
  lowPriorityShare: 'Low-priority share (0–1)',
  priorityReserve: 'Priority reserve (0–1)',
  errorThreshold: 'Error threshold (0–1)',
  windowMs: 'Measurement window (ms)',
  openMs: 'Stay open (ms)',
  halfOpenProbes: 'Half-open probes',
  bulkheadMax: 'Outstanding dependency groups',
  bulkheadMode: 'When full',
  acquireQueueMax: 'Waiting groups, at most',
  acquireTimeoutMs: 'Wait timeout (ms)',
  targetUtil: 'Target CPU utilization (0.01–1)',
  targetMemoryUtil: 'Target memory utilization (0.01–1)',
  minCapacity: 'Minimum instances',
  maxCapacity: 'Maximum instances',
  cooldownMs: 'Cooldown (ms)',
  scaleStepPct: 'Scaling step (0.01–1)',
  warmupMs: 'Warm-up (ms)',
  placementRegion: 'Region identifier (0–999)',
  placementZone: 'Zone identifier (0–999)',
  authFailRate: 'Authentication failure share (0–1)',
  overheadMs: 'Host overhead (ms)',
  outlierAfter: 'Eject after failures',
  retries: 'Retries (0–20)',
};

function SettingNumber({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => boolean;
}) {
  const [draft, setDraft] = useState(String(value));
  const [invalid, setInvalid] = useState(false);
  const id = useId();
  useEffect(() => {
    setDraft(String(value));
    setInvalid(false);
  }, [value]);
  return (
    <label className="ins-owned-field">
      <span>{label}</span>
      <input
        type="number"
        step="any"
        value={draft}
        aria-invalid={invalid}
        aria-describedby={invalid ? id : undefined}
        onChange={(event) => {
          setDraft(event.target.value);
          setInvalid(false);
        }}
        onBlur={() => {
          if (
            draft.trim() === '' ||
            !Number.isFinite(Number(draft)) ||
            !onCommit(Number(draft))
          ) {
            setDraft(String(value));
            setInvalid(true);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
      />
      {invalid && (
        <span id={id} role="alert">
          Value outside supported bounds or inconsistent with the other settings.
          Previous value retained.
        </span>
      )}
    </label>
  );
}

function livePill(
  key: HostControlKey,
  node: SimNode,
  stats: NodeStats | null | undefined,
  config: Record<string, number | string>,
): { text: string; tone?: 'is-warn' | 'is-danger' } | null {
  if (key === 'region') {
    return {
      text: `R${config.placementRegion ?? 0}·Z${config.placementZone ?? 0}`,
    };
  }
  const s = stats?.hostControls?.[key];
  if (!s?.enabled) return null;
  switch (key) {
    case 'circuitBreaker':
      if (s.breakerState === 'open') return { text: 'Open', tone: 'is-danger' };
      if (s.breakerState === 'half-open') return { text: 'Half-open', tone: 'is-warn' };
      return s.breakerState ? { text: 'Closed' } : null;
    case 'sidecar':
      if (s.breakerState === 'open') return { text: 'Ejected', tone: 'is-danger' };
      if (s.breakerState === 'half-open') return { text: 'Probing', tone: 'is-warn' };
      return { text: 'Active' };
    case 'rateLimiter':
      return (s.throttledRate ?? 0) > 0
        ? { text: 'Throttling', tone: 'is-warn' }
        : { text: 'Admitting' };
    case 'loadShedder':
      return (s.highSheddedRate ?? 0) > 0
        ? { text: 'Shedding high', tone: 'is-danger' }
        : (s.lowSheddedRate ?? 0) > 0
          ? { text: 'Shedding', tone: 'is-warn' }
          : { text: 'Admitting' };
    case 'bulkhead': {
      const used = Math.round(s.bulkheadInFlight ?? 0);
      const max = Math.round(s.bulkheadLimit ?? Number(config.bulkheadMax ?? 0));
      const full =
        (s.bulkheadRejectedRate ?? 0) > 0 || (s.bulkheadAcquireTimeoutRate ?? 0) > 0;
      return {
        text: `${used}/${max}`,
        tone: full ? 'is-danger' : undefined,
      };
    }
    case 'autoscaler': {
      const count = s.watchedInstances ?? node.config.instances ?? 1;
      const unit = node.kind === 'service' ? 'Pods' : 'VMs';
      const phase =
        s.scalePhase === 'warming'
          ? ' · warming'
          : s.scalePhase === 'cooldown'
            ? ' · cooldown'
            : '';
      return {
        text: `${count} ${unit}${phase}`,
        tone: s.scalePhase === 'warming' ? 'is-warn' : undefined,
      };
    }
    case 'apiGateway':
      return (s.throttledRate ?? 0) > 0 || (s.authRejectRate ?? 0) > 0
        ? { text: 'Filtering', tone: 'is-warn' }
        : { text: 'Admitting' };
    default:
      return null;
  }
}

export function OwnedControls({
  node,
  onChange,
  locked = false,
  stats = null,
}: {
  node: SimNode;
  onChange: (id: string, patch: Partial<NodeConfig>) => void;
  locked?: boolean;
  stats?: NodeStats | null;
}) {
  const queueSwitchId = useId();
  const baseId = useId();

  if (node.kind === 'queue') {
    const setting = node.config.deliveryRetry ?? defaultQueueDeliveryRetry();
    return (
      <section className="ins-owned" aria-label="Queue delivery">
        <fieldset disabled={locked} className="ins-owned-fieldset">
          <div className={setting.enabled ? 'ins-opt-card is-on' : 'ins-opt-card'}>
            <div className="ins-opt-head">
              <span className="ins-opt-title">
                <label htmlFor={queueSwitchId}>Retry failed deliveries</label>
                <Term
                  id="queue-delivery-retries"
                  always
                  bare
                  className="ins-more-btn"
                >
                  <CircleHelp size={14} strokeWidth={2} aria-hidden="true" />
                  <span className="sr-only">About retries</span>
                </Term>
              </span>
              <label className="ins-switch">
                <input
                  id={queueSwitchId}
                  type="checkbox"
                  role="switch"
                  aria-label="Retry failed deliveries"
                  checked={setting.enabled}
                  onChange={(event) => {
                    onChange(node.id, {
                      deliveryRetry: { ...setting, enabled: event.target.checked },
                    });
                  }}
                />
                <span className="ins-switch-track" aria-hidden="true" />
                <span className="ins-switch-state">
                  {setting.enabled ? 'On' : 'Off'}
                </span>
              </label>
            </div>
            {setting.enabled && (
              <div className="ins-opt-body">
                <SettingNumber
                  label="Delivery retries (0–20)"
                  value={setting.config.retries}
                  onCommit={(retries) => {
                    const next = parseQueueDeliveryRetry({
                      ...setting,
                      config: { retries },
                    });
                    if (!next) return false;
                    onChange(node.id, { deliveryRetry: next });
                    return true;
                  }}
                />
              </div>
            )}
          </div>
        </fieldset>
      </section>
    );
  }
  if (node.kind !== 'service' && node.kind !== 'worker') return null;

  const controls = node.config.hostControls ?? { version: 1 as const };
  const defaults = defaultHostControls();
  const update = (
    key: HostControlKey,
    enabled: boolean,
    config: Record<string, number | string>,
  ) => {
    const next = parseHostControls({ ...controls, [key]: { enabled, config } });
    if (!next) return false;
    onChange(node.id, { hostControls: next });
    return true;
  };

  const groups: { title: string; keys: readonly HostControlKey[] }[] = [
    {
      title: 'Resilience & Traffic',
      keys: controls.apiGateway?.enabled
        ? [...RESILIENCE_KEYS, 'apiGateway']
        : RESILIENCE_KEYS,
    },
    {
      title: 'Scaling & Placement',
      keys: SCALING_KEYS,
    },
  ];

  const renderCard = (key: HostControlKey) => {
    const setting = controls[key] ?? defaults[key]!;
    const config: Record<string, number | string> = Object.fromEntries(
      Object.entries(setting.config).filter(
        (entry) => typeof entry[1] === 'number' || typeof entry[1] === 'string',
      ),
    );
    const switchId = `${baseId}-${key}`;
    const pill = setting.enabled ? livePill(key, node, stats, config) : null;
    return (
      <section
        key={key}
        className={setting.enabled ? 'ins-opt-card is-on' : 'ins-opt-card'}
        aria-label={CONTROL_NAMES[key]}
      >
        <div className="ins-opt-head">
          <span className="ins-opt-title">
            <label htmlFor={switchId}>{CONTROL_NAMES[key]}</label>
            <InfoTip label={`About ${CONTROL_NAMES[key]}`} text={CONTROL_HELP[key]} />
          </span>
          <span className="ins-opt-right">
            <label className="ins-switch">
              <input
                id={switchId}
                type="checkbox"
                role="switch"
                aria-label={CONTROL_NAMES[key]}
                checked={setting.enabled}
                onChange={(event) => {
                  update(key, event.target.checked, config);
                }}
              />
              <span className="ins-switch-track" aria-hidden="true" />
              <span className="ins-switch-state">
                {setting.enabled ? 'On' : 'Off'}
              </span>
            </label>
          </span>
        </div>
        {setting.enabled && (
          <div className="ins-opt-body">
            {pill && (
              <div className="ins-opt-status">
                <span className="ins-opt-status-label">Status</span>
                <span
                  className={
                    pill.tone ? `ins-opt-pill ${pill.tone}` : 'ins-opt-pill'
                  }
                >
                  {pill.text}
                </span>
              </div>
            )}
            {key === 'autoscaler' && (
              <>
                <label className="ins-owned-field">
                  <span>Autoscaling · Scaling metric</span>
                  <select
                    aria-label="Scaling metric"
                    value={config.metric ?? 'cpu'}
                    onChange={(e) => {
                      const metric = e.currentTarget.value;
                      if (
                        metric === 'cpu' ||
                        metric === 'memory' ||
                        metric === 'cpu-or-memory'
                      )
                        update(key, setting.enabled, {
                          ...config,
                          metric,
                          targetMemoryUtil: config.targetMemoryUtil ?? 0.75,
                        });
                    }}
                  >
                    <option value="cpu">CPU</option>
                    <option value="memory">Memory</option>
                    <option value="cpu-or-memory">CPU or memory</option>
                  </select>
                </label>
                {config.metric !== undefined && config.metric !== 'cpu' && (
                  <>
                    <SettingNumber
                      label={`Autoscaling · ${FIELD_LABELS.targetMemoryUtil}`}
                      value={
                        typeof config.targetMemoryUtil === 'number'
                          ? config.targetMemoryUtil
                          : 0.75
                      }
                      onCommit={(targetMemoryUtil) =>
                        update(key, setting.enabled, {
                          ...config,
                          targetMemoryUtil,
                        })
                      }
                    />
                    {node.config.memoryMb === undefined && (
                      <p className="ins-hint is-warn">
                        Memory scaling needs a memory limit on this host.
                        CPU-or-memory can still observe CPU; memory-only cannot act
                        on unconfigured memory.
                      </p>
                    )}
                  </>
                )}
              </>
            )}
            {Object.entries(config)
              .filter(
                ([field]) =>
                  field !== 'metric' &&
                  field !== 'targetMemoryUtil' &&
                  !(
                    key === 'autoscaler' &&
                    field === 'targetUtil' &&
                    config.metric === 'memory'
                  ),
              )
              .map(([field, value]) =>
                typeof value === 'number' ? (
                  <SettingNumber
                    key={field}
                    label={`${CONTROL_NAMES[key]} · ${FIELD_LABELS[field]}`}
                    value={value}
                    onCommit={(next) =>
                      update(key, setting.enabled, { ...config, [field]: next })
                    }
                  />
                ) : (
                  <label key={field} className="ins-owned-field">
                    <span>
                      {CONTROL_NAMES[key]} · {FIELD_LABELS[field]}
                    </span>
                    <select
                      value={value}
                      onChange={(event) =>
                        update(key, setting.enabled, {
                          ...config,
                          [field]: event.target.value,
                        })
                      }
                    >
                      <option value="reject">Reject immediately</option>
                      <option value="wait">Wait for a slot</option>
                    </select>
                  </label>
                ),
              )}
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="ins-owned" aria-label="Workload options">
      <fieldset disabled={locked} className="ins-owned-fieldset">
        {groups.map((group) => (
          <div key={group.title} className="ins-opt-group">
            <h2 className="label ins-section-title">{group.title}</h2>
            <div className="ins-opt-list">{group.keys.map(renderCard)}</div>
          </div>
        ))}
      </fieldset>
    </div>
  );
}
