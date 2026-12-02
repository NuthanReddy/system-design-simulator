import type { NodeConfig, SimNode } from '../sim/types';

const CATEGORY_DEFAULTS = {
  l4: { capacity: 512, serviceMs: 0.2, queueLimit: 2048 },
  l7: { capacity: 128, serviceMs: 1.8, queueLimit: 512 },
  dns: { capacity: 512, serviceMs: 0.1, queueLimit: 0 },
};

export function EdgeTrafficControls({
  node,
  locked,
  onChange,
}: {
  node: SimNode;
  locked: boolean;
  onChange: (id: string, patch: Partial<NodeConfig>) => void;
}) {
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
  ) => (
    <label className="ins-edge-toggle">
      <input
        type="checkbox"
        checked={cfg[field] ?? defaultValue}
        onChange={(e) => patch({ [field]: e.target.checked })}
      />
      {label}
    </label>
  );
  const number = (
    field: 'rateLimitRps' | 'burst' | 'dnsTtlMs' | 'failoverMs',
    label: string,
    fallback: number,
    max = 86400000,
  ) => (
    <label>
      {label}
      <input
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
    </label>
  );
  const routing = (
    <label>
      Routing policy
      <select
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
    </label>
  );
  if (node.kind === 'client') {
    const ip = cfg.badIpFraction ?? 0,
      header = cfg.badHeaderFraction ?? 0;
    return (
      <fieldset className="ins-edge" disabled={locked}>
        <legend>Traffic mix / Attack traffic</legend>
        {(
          [
            ['badIpFraction', 'Bad IP / L4 DDoS (%)', ip, header],
            ['badHeaderFraction', 'Bad Header / L7 app attack (%)', header, ip],
          ] as const
        ).map(([field, label, value, other]) => (
          <label key={field}>
            {label}
            <input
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
          </label>
        ))}
        <p className="ins-hint">
          Normal: {Math.round((1 - ip - header) * 100)}%. Tags are teaching classes, not
          packet contents. L4 sees Bad IP; only L7 can inspect Bad Headers. Summed
          Experiment functions can tag their own traffic independently.
        </p>
      </fieldset>
    );
  }
  if (node.kind !== 'lb' && node.kind !== 'anycast') return null;
  return (
    <fieldset className="ins-edge" disabled={locked}>
      <legend>
        {node.kind === 'anycast' ? 'Anycast edge routing' : 'Load balancer category'}
      </legend>
      {node.kind === 'lb' && (
        <>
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
                {category === 'dns' ? 'DNS / GSLB' : category.toUpperCase()}
              </button>
            ))}
          </div>
          {!cfg.lbCategory && (
            <p className="ins-hint">
              Legacy profile retained. Choosing a category applies its latency, slot and
              backlog defaults; Undo restores prior settings.
            </p>
          )}
        </>
      )}
      {node.kind === 'anycast' ? (
        <>
          {toggle('ddosMitigation', 'Edge L3/L4 DDoS scrubbing', true)}
          {number('failoverMs', 'BGP convergence delay (ms)', 3000)}
          {routing}
          <p className="ins-hint">
            One global IP shared across active-active edge PoPs. Failed routes withdraw
            after convergence and return when healthy. Existing connections can fail
            during convergence. Scrubbing catches Bad IP cheaply, not HTTP headers. This
            teaching model does not simulate internet BGP AS-path tables.
          </p>
        </>
      ) : cfg.lbCategory === 'dns' ? (
        <>
          {number('dnsTtlMs', 'Cached DNS TTL (ms)', 30000)}
          {number('failoverMs', 'Health-check failover delay (ms)', 3000)}
          <p className="ins-hint">
            DNS / GSLB selects regional endpoints without a data-plane proxy. Failed
            cached targets persist through health-check delay plus DNS TTL. DNS cannot
            inspect, filter or rate-limit individual HTTP packets.
          </p>
        </>
      ) : cfg.lbCategory ? (
        <>
          {cfg.lbCategory === 'l4' ? (
            <>
              {toggle('lbIpFilter', 'IP / CIDR filtering')}
              {toggle('lbDdosMitigation', 'L4 DDoS scrubbing')}
              <p className="ins-hint">
                TCP/UDP transport forwarding, modeled by a connection-key bucket.
                IP/DDoS refusal happens before backend queues at about 0.05ms. L4 cannot
                inspect HTTP headers, paths, cookies or WAF payloads; Bad Header traffic
                passes through.
              </p>
            </>
          ) : (
            <>
              {toggle('lbHeaderFilter', 'Header / Path inspection')}
              {toggle('lbWafEnabled', 'WAF filtering')}
              {toggle('lbDdosMitigation', 'Reject Bad IP after HTTP parsing')}
              {routing}
              <p className="ins-hint">
                HTTP/gRPC parsing and illustrative TLS termination cost more slots and
                latency than L4. Header/WAF inspection adds 0.6ms. Filtering happens
                after that work, before origins. Pair Anycast or L4 in front to absorb
                volumetric attacks cheaply.
              </p>
            </>
          )}
          {toggle(
            'lbRateLimitEnabled',
            cfg.lbCategory === 'l4'
              ? 'IP / connection rate limiting'
              : 'API-key / Path rate limiting',
          )}
          {cfg.lbRateLimitEnabled && (
            <>
              {number('rateLimitRps', 'Rate limit (req/s)', 1000, 1000000)}
              {number('burst', 'Burst tokens', 1000, 1000000)}
            </>
          )}
        </>
      ) : null}
      <p className="ins-hint">
        Relative forwarding/inspection costs and tagged traffic are illustrative: no
        real IP/CIDR list, HTTP parser, vendor pricing or packet security guarantee.
      </p>
    </fieldset>
  );
}
