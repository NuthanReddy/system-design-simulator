import { useEffect, useId, useState } from 'react';
import type { NodeConfig, SimNode } from '../sim/types';
import {
  defaultHostControls,
  HOST_CONTROL_KEYS,
  HOST_CONTROL_SCOPES,
  parseHostControls,
  type HostControlKey,
} from '../sim/host-controls';
import {
  defaultQueueDeliveryRetry,
  parseQueueDeliveryRetry,
} from '../sim/queue-delivery';
import { Term } from './Tooltip';

const CONTROL_NAMES: Record<HostControlKey, string> = {
  rateLimiter: 'Rate limiting',
  loadShedder: 'Load shedding',
  circuitBreaker: 'Circuit breaker',
  bulkhead: 'Bulkheads',
  autoscaler: 'Autoscaling',
  region: 'Placement',
  apiGateway: 'Gateway',
  sidecar: 'Sidecar',
};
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

export function OwnedControls({
  node,
  onChange,
}: {
  node: SimNode;
  onChange: (id: string, patch: Partial<NodeConfig>) => void;
}) {
  if (node.kind === 'queue') {
    const setting = node.config.deliveryRetry ?? defaultQueueDeliveryRetry();
    return (
      <section className="ins-owned" aria-label="Queue delivery">
        <label className="ins-owned-switch">
          <input
            type="checkbox"
            role="switch"
            checked={setting.enabled}
            onChange={(event) => {
              onChange(node.id, {
                deliveryRetry: { ...setting, enabled: event.target.checked },
              });
              if (event.target.checked) {
                const details = event.currentTarget
                  .closest('section')
                  ?.querySelector('details');
                if (details) details.open = true;
              }
            }}
          />
          <span>Retry failed deliveries</span>
          <span>{setting.enabled ? 'On' : 'Off'}</span>
        </label>
        <p className="ins-owned-help">
          <Term id="queue-delivery-retries" always>
            About retries
          </Term>
        </p>
        <p>
          Optional simulator relay/retry delivery using the existing Retry Queue model.
          No extra node, connection or retry budget is added.
        </p>
        <details>
          <summary>
            Delivery settings{setting.enabled ? ' · active' : ' · retained while off'}
          </summary>
          <fieldset disabled={!setting.enabled}>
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
          </fieldset>
        </details>
        <p className="ins-owned-help">
          Provider distinction: Amazon SQS uses a visibility timeout and redelivery when
          a message is not deleted; a dead-letter queue is optional. This simulator
          abstraction does not automatically implement exponential backoff or SQS
          visibility-timeout semantics.
        </p>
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
  return (
    <details className="ins-owned">
      <summary>
        Workload controls ·{' '}
        {HOST_CONTROL_KEYS.filter((key) => controls[key]?.enabled).length} enabled
      </summary>
      <p>
        Owned by this {node.kind === 'service' ? 'Service' : 'Worker'}. Multiple
        controls can be enabled together. Turning one off retains its settings. Existing
        standalone controls are not migrated or rewired.
      </p>
      {HOST_CONTROL_KEYS.map((key) => {
        const setting = controls[key] ?? defaults[key]!;
        const config: Record<string, number | string> = Object.fromEntries(
          Object.entries(setting.config).filter(
            (entry) => typeof entry[1] === 'number' || typeof entry[1] === 'string',
          ),
        );
        return (
          <section
            key={key}
            className="ins-owned-control"
            aria-label={CONTROL_NAMES[key]}
          >
            <label className="ins-owned-switch">
              <input
                type="checkbox"
                role="switch"
                checked={setting.enabled}
                onChange={(event) => {
                  if (
                    update(key, event.target.checked, config) &&
                    event.target.checked
                  ) {
                    const details = event.currentTarget
                      .closest('section')
                      ?.querySelector('details');
                    if (details) details.open = true;
                  }
                }}
              />
              <span>{CONTROL_NAMES[key]}</span>
              <span>{setting.enabled ? 'On' : 'Off'}</span>
            </label>
            <p>{HOST_CONTROL_SCOPES[key]}</p>
            {key === 'region' && (
              <p>
                These identifiers override the base Region and zone settings while
                enabled. Turning Placement off restores the base placement. This does
                not provision infrastructure.
              </p>
            )}
            <details>
              <summary>
                {CONTROL_NAMES[key]} settings
                {setting.enabled ? ' · active' : ' · retained while off'}
              </summary>
              <fieldset disabled={!setting.enabled}>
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
              </fieldset>
            </details>
          </section>
        );
      })}
    </details>
  );
}
