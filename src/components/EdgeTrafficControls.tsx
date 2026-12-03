import { useId } from 'react';
import type { NodeConfig, SimNode } from '../sim/types';
import { InfoTip } from './InfoTip';

const CATEGORY_DEFAULTS = {
  l4: { capacity: 512, serviceMs: 0.2, queueLimit: 2048 },
  l7: { capacity: 128, serviceMs: 1.8, queueLimit: 512 },
  dns: { capacity: 512, serviceMs: 0.1, queueLimit: 0 },
};

const CATEGORY_LABELS = {
  l4: 'L4 TCP/IP',
  l7: 'L7 HTTP/Header',
  dns: 'DNS / GSLB',
} as const;

const LB_HELP: Record<'legacy' | 'l4' | 'l7' | 'dns', string> = {
  legacy:
    'Legacy profile retained. Choosing a category applies its latency, slot and backlog defaults; Undo restores prior settings. Relative costs are illustrative.',
  l4: 'TCP/UDP transport forwarding, modeled by a connection-key bucket. IP/DDoS refusal happens before backend queues at ~0.05ms. L4 cannot inspect HTTP headers, paths, cookies or WAF payloads; Bad Header traffic passes through.',
  l7: 'HTTP/gRPC parsing and illustrative TLS termination cost more slots and latency than L4. Header/WAF inspection adds 0.6ms. Filtering happens after parsing, before origins. Pair Anycast or L4 in front to absorb volumetric attacks cheaply.',
  dns: 'DNS / GSLB selects regional endpoints without a data-plane proxy. Failed cached targets persist through health-check delay plus DNS TTL. DNS cannot inspect, filter or rate-limit individual HTTP packets.',
};

const ANYCAST_HELP =
  'One global IP shared across active-active edge PoPs. Failed routes withdraw after convergence and return when healthy. Existing connections can fail during convergence. Scrubbing catches Bad IP cheaply, not HTTP headers. Illustrative model; does not simulate BGP AS-path tables.';

const CLIENT_ATTACK_HELP =
  'Tags are teaching classes, not packet contents. L4 sees Bad IP; only L7 can inspect Bad Headers. Summed Experiment functions can tag their own traffic independently.';

export function EdgeTrafficControls({
  node,
  locked,
  onChange,
}: {
  node: SimNode;
  locked: boolean;
  onChange: (id: string, patch: Partial<NodeConfig>) => void;
}) {
  const baseId = useId();
  const cfg = node.config;
  const patch = (value: Partial<NodeConfig>) => onChange(node.id, value);

  const toggle = (
    field:
      | 'lbIpFilter'
      | 'lbDdosMitigation'
      | 'lbHeaderFilter'
      | 'lbWafEnabled'
      | 'lbRateLimitEnabled'
      | 'ddosMitigation',
    label: string,
    defaultValue = false,
  ) => {
    const checked = cfg[field] ?? defaultValue;
    const id = `${baseId}-${field}`;
    return (
      <div className="ins-opt-row">
        <label htmlFor={id} className="row-k">
          {label}
        </label>
        <label className="ins-switch">
          <input
            id={id}
            type="checkbox"
            role="switch"
            aria-label={label}
            checked={checked}
            onChange={(e) => patch({ [field]: e.target.checked })}
          />
          <span className="ins-switch-track" aria-hidden="true" />
          <span className="ins-switch-state">{checked ? 'On' : 'Off'}</span>
        </label>
      </div>
    );
  };

  const number = (
    field: 'rateLimitRps' | 'burst' | 'dnsTtlMs' | 'failoverMs',
    label: string,
    fallback: number,
    max = 86400000,
  ) => {
    const id = `${baseId}-${field}`;
    return (
      <div className="ins-field-row">
        <label htmlFor={id} className="row-k">
          {label}
        </label>
        <input
          id={id}
          className="ins-number"
          type="number"
          min="0"
          max={max}
          step="any"
          value={cfg[field] ?? fallback}
          onChange={(e) => {
            const value = Number(e.target.value);
            if (Number.isFinite(value) && value >= 0 && value <= max)
              patch({ [field]: value });
          }}
        />
      </div>
    );
  };

  const routingId = `${baseId}-routing`;
  const routing = (
    <div className="ins-field-row">
      <label htmlFor={routingId} className="row-k">
        Routing policy
      </label>
      <select
        id={routingId}
        className="ins-number"
        value={cfg.lbRoutingMode ?? 'weighted'}
        onChange={(e) => {
          const mode = e.target.value;
          if (mode === 'weighted' || mode === 'least-loaded' || mode === 'affinity')
            patch({ lbRoutingMode: mode });
        }}
      >
        <option value="weighted">Weighted active-active</option>
        <option value="least-loaded">Least-loaded target</option>
        {node.kind === 'lb' && cfg.lbCategory === 'l7' && (
          <option value="affinity">Path / key affinity</option>
        )}
      </select>
    </div>
  );

  if (node.kind === 'client') {
    const ip = cfg.badIpFraction ?? 0,
      header = cfg.badHeaderFraction ?? 0;
    return (
      <section className="ins-section" aria-label="Attack traffic mix">
        <div className="ins-section-head">
          <h2 className="label ins-section-title">Attack traffic mix</h2>
          <InfoTip label="About attack traffic mix" text={CLIENT_ATTACK_HELP} />
        </div>
        <fieldset className="ins-fields" disabled={locked}>
          {(
            [
              ['badIpFraction', 'Bad IP / L4 DDoS (%)', ip, header],
              ['badHeaderFraction', 'Bad Header / L7 app attack (%)', header, ip],
            ] as const
          ).map(([field, label, value, other]) => {
            const id = `${baseId}-${field}`;
            return (
              <div className="ins-field-row" key={field}>
                <label htmlFor={id} className="row-k">
                  {label}
                </label>
                <input
                  id={id}
                  className="ins-number"
                  type="number"
                  min="0"
                  max={(1 - other) * 100}
                  value={Math.round(value * 10000) / 100}
                  onChange={(e) => {
                    const percentage = Number(e.target.value);
                    if (
                      Number.isFinite(percentage) &&
                      percentage >= 0 &&
                      percentage <= (1 - other) * 100
                    )
                      patch({ [field]: percentage / 100 });
                  }}
                />
              </div>
            );
          })}
          <p className="ins-hint">
            Normal traffic: {Math.round((1 - ip - header) * 100)}%
          </p>
        </fieldset>
      </section>
    );
  }

  if (node.kind !== 'lb' && node.kind !== 'anycast') return null;

  return (
    <section
      className="ins-section"
      aria-label={
        node.kind === 'anycast' ? 'Anycast edge routing' : 'Load balancer category'
      }
    >
      <div className="ins-section-head">
        <h2 className="label ins-section-title">
          {node.kind === 'anycast' ? 'Anycast edge routing' : 'Load balancer category'}
        </h2>
        <InfoTip
          label={
            node.kind === 'anycast'
              ? 'About Anycast edge routing'
              : 'About load balancer categories'
          }
          text={
            node.kind === 'anycast'
              ? ANYCAST_HELP
              : LB_HELP[cfg.lbCategory ?? 'legacy']
          }
        />
      </div>
      <fieldset className="ins-fields ins-edge-clean" disabled={locked}>
        {node.kind === 'lb' && (
          <div className="ins-edge-categories">
            {(['l4', 'l7', 'dns'] as const).map((category) => (
              <button
                type="button"
                key={category}
                aria-pressed={cfg.lbCategory === category}
                onClick={() =>
                  patch({
                    lbCategory: category,
                    ...CATEGORY_DEFAULTS[category],
                    serviceCv: 0,
                    instances: cfg.instances ?? 1,
                    dnsTtlMs: cfg.dnsTtlMs ?? 30000,
                    failoverMs: cfg.failoverMs ?? 3000,
                  })
                }
              >
                {CATEGORY_LABELS[category]}
              </button>
            ))}
          </div>
        )}
        {node.kind === 'anycast' ? (
          <>
            {toggle('ddosMitigation', 'Edge L3/L4 DDoS scrubbing', true)}
            {number('failoverMs', 'BGP convergence delay (ms)', 3000)}
            {routing}
          </>
        ) : cfg.lbCategory === 'dns' ? (
          <>
            {number('dnsTtlMs', 'Cached DNS TTL (ms)', 30000)}
            {number('failoverMs', 'Health-check failover delay (ms)', 3000)}
          </>
        ) : cfg.lbCategory ? (
          <>
            {cfg.lbCategory === 'l4' ? (
              <>
                {toggle('lbIpFilter', 'IP / CIDR filtering')}
                {toggle('lbDdosMitigation', 'L4 DDoS scrubbing')}
              </>
            ) : (
              <>
                {toggle('lbHeaderFilter', 'Header / Path inspection')}
                {toggle('lbWafEnabled', 'WAF filtering')}
                {toggle('lbDdosMitigation', 'Reject Bad IP after HTTP parsing')}
                {routing}
              </>
            )}
            {toggle(
              'lbRateLimitEnabled',
              cfg.lbCategory === 'l4'
                ? 'IP / connection rate limiting'
                : 'API-key / Path rate limiting',
            )}
            {cfg.lbRateLimitEnabled && (
              <div className="ins-opt-body">
                {number('rateLimitRps', 'Rate limit (req/s)', 1000, 1000000)}
                {number('burst', 'Burst tokens', 1000, 1000000)}
              </div>
            )}
          </>
        ) : null}
      </fieldset>
    </section>
  );
}
