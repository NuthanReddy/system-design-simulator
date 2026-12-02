import { behaviourFor, type ComponentBehaviour } from './behaviour';
import type { BehaviourCtx, NodeStateLike, ReqLike } from './engine-types';
import type { BulkheadState } from './behaviour-resilience';
import type { FailureReason, NodeConfig, NodeKind, NodeStats } from './types';
import { parseQueueDeliveryRetry } from './queue-delivery';
import { parseMemoryConfig } from './memory';
import {
  initializeMemoryAutoscaler,
  resyncAutoscalerTarget,
} from './behaviour-control';

interface Setting<T> {
  enabled: boolean;
  config: T;
}
export interface HostControls {
  version: 1;
  rateLimiter?: Setting<{ rateLimitRps: number; burst: number }>;
  loadShedder?: Setting<{
    rateLimitRps: number;
    burst: number;
    lowPriorityShare: number;
    priorityReserve: number;
  }>;
  circuitBreaker?: Setting<{
    errorThreshold: number;
    windowMs: number;
    openMs: number;
    halfOpenProbes: number;
  }>;
  bulkhead?: Setting<{
    bulkheadMax: number;
    bulkheadMode: 'reject' | 'wait';
    acquireQueueMax: number;
    acquireTimeoutMs: number;
  }>;
  autoscaler?: Setting<{
    metric?: 'cpu' | 'memory' | 'cpu-or-memory';
    targetMemoryUtil?: number;
    targetUtil: number;
    minCapacity: number;
    maxCapacity: number;
    cooldownMs: number;
    scaleStepPct: number;
    warmupMs: number;
  }>;
  region?: Setting<{ placementRegion: number; placementZone: number }>;
  apiGateway?: Setting<{
    rateLimitRps: number;
    burst: number;
    authFailRate: number;
    overheadMs: number;
  }>;
  sidecar?: Setting<{
    outlierAfter: number;
    openMs: number;
    retries: number;
    overheadMs: number;
  }>;
}
export const HOST_CONTROL_KEYS = [
  'rateLimiter',
  'loadShedder',
  'circuitBreaker',
  'bulkhead',
  'autoscaler',
  'region',
  'apiGateway',
  'sidecar',
] as const;
export type HostControlKey = (typeof HOST_CONTROL_KEYS)[number];
export type HostControlStats = Partial<
  Record<HostControlKey, Partial<NodeStats> & { enabled: boolean }>
>;
export const HOST_CONTROL_SCOPES: Record<HostControlKey, string> = {
  rateLimiter: 'Inbound admission',
  loadShedder:
    'Inbound priority admission (request-key tiers, not business operations)',
  circuitBreaker: 'All outgoing dependency attempts of this host',
  bulkhead: 'One host-owned pool of outstanding dependency groups; preserves fan-out',
  autoscaler: 'This host fleet',
  region: 'Placement only; not a request hop or failover switch',
  apiGateway:
    'Inbound authentication/admission and host processing overhead; application routes unchanged',
  sidecar:
    'Dependency outlier protection/retries and per-group host processing overhead',
};

export function defaultHostControls(): HostControls {
  return {
    version: 1,
    rateLimiter: { enabled: false, config: { rateLimitRps: 100, burst: 100 } },
    loadShedder: {
      enabled: false,
      config: {
        rateLimitRps: 100,
        burst: 100,
        lowPriorityShare: 0.3,
        priorityReserve: 0.3,
      },
    },
    circuitBreaker: {
      enabled: false,
      config: { errorThreshold: 0.5, windowMs: 5000, openMs: 3000, halfOpenProbes: 3 },
    },
    bulkhead: {
      enabled: false,
      config: {
        bulkheadMax: 8,
        bulkheadMode: 'reject',
        acquireQueueMax: 100,
        acquireTimeoutMs: 1000,
      },
    },
    autoscaler: {
      enabled: false,
      config: {
        targetUtil: 0.7,
        minCapacity: 1,
        maxCapacity: 64,
        cooldownMs: 5000,
        scaleStepPct: 0.5,
        warmupMs: 0,
      },
    },
    region: { enabled: false, config: { placementRegion: 0, placementZone: 0 } },
    apiGateway: {
      enabled: false,
      config: { rateLimitRps: 0, burst: 100, authFailRate: 0, overheadMs: 2 },
    },
    sidecar: {
      enabled: false,
      config: { outlierAfter: 5, openMs: 3000, retries: 0, overheadMs: 1 },
    },
  };
}

function plain(v: unknown): v is Record<string, unknown> {
  return (
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    (Object.getPrototypeOf(v) === Object.prototype ||
      Object.getPrototypeOf(v) === null) &&
    Reflect.ownKeys(v).every((key) => typeof key === 'string') &&
    Object.values(Object.getOwnPropertyDescriptors(v)).every(
      (d) => 'value' in d && d.enumerable,
    )
  );
}
function bounded(v: unknown, min: number, max: number, integral = false): boolean {
  return (
    typeof v === 'number' &&
    Number.isFinite(v) &&
    v >= min &&
    v <= max &&
    (!integral || Number.isInteger(v))
  );
}
export function parseHostControls(value: unknown): HostControls | null {
  if (
    !plain(value) ||
    value.version !== 1 ||
    Object.keys(value).some(
      (key) => key !== 'version' && !HOST_CONTROL_KEYS.includes(key as HostControlKey),
    )
  )
    return null;
  const defaults = defaultHostControls();
  for (const key of HOST_CONTROL_KEYS) {
    const setting = value[key];
    if (setting === undefined) continue;
    if (
      !plain(setting) ||
      typeof setting.enabled !== 'boolean' ||
      Object.keys(setting).some((field) => field !== 'enabled' && field !== 'config') ||
      !plain(setting.config)
    )
      return null;
    const config = setting.config;
    const expected = Object.keys(defaults[key]!.config);
    if (
      expected.some((field) => !Object.hasOwn(config, field)) ||
      Object.keys(config).some(
        (field) =>
          !expected.includes(field) &&
          !(key === 'autoscaler' && ['metric', 'targetMemoryUtil'].includes(field)),
      )
    )
      return null;
    if (key === 'autoscaler') {
      if (
        config.metric !== undefined &&
        !['cpu', 'memory', 'cpu-or-memory'].includes(String(config.metric))
      )
        return null;
      if (
        config.targetMemoryUtil !== undefined &&
        !bounded(config.targetMemoryUtil, 0.01, 1)
      )
        return null;
    }
    for (const field of expected) {
      const v = config[field];
      if (field === 'bulkheadMode') {
        if (v !== 'reject' && v !== 'wait') return null;
      } else if (
        [
          'targetUtil',
          'scaleStepPct',
          'lowPriorityShare',
          'priorityReserve',
          'authFailRate',
          'errorThreshold',
        ].includes(field)
      ) {
        if (
          !bounded(v, field === 'targetUtil' || field === 'scaleStepPct' ? 0.01 : 0, 1)
        )
          return null;
      } else if (['placementRegion', 'placementZone'].includes(field)) {
        if (!bounded(v, 0, 999, true)) return null;
      } else if (['minCapacity', 'maxCapacity'].includes(field)) {
        if (!bounded(v, 1, 512, true)) return null;
      } else if (['bulkheadMax', 'halfOpenProbes', 'outlierAfter'].includes(field)) {
        if (!bounded(v, 1, 10000, true)) return null;
      } else if (field === 'retries') {
        if (!bounded(v, 0, 20, true)) return null;
      } else if (field === 'acquireQueueMax') {
        if (!bounded(v, 0, 10000, true)) return null;
      } else if (['windowMs', 'openMs'].includes(field)) {
        if (!bounded(v, 0.001, 120000)) return null;
      } else if (
        !bounded(v, 0, field === 'rateLimitRps' || field === 'burst' ? 100000 : 120000)
      )
        return null;
    }
    if (
      key === 'autoscaler' &&
      (config.maxCapacity as number) < (config.minCapacity as number)
    )
      return null;
  }
  return structuredClone(value) as unknown as HostControls;
}

export function validateHostConfig(kind: NodeKind, config: NodeConfig): void {
  if (!parseMemoryConfig(config, kind))
    throw new Error('Invalid service/worker memory configuration.');
  if (
    config.metric !== undefined &&
    (kind !== 'autoscaler' ||
      !['cpu', 'memory', 'cpu-or-memory'].includes(config.metric))
  )
    throw new Error('Invalid autoscaler metric.');
  if (
    config.targetMemoryUtil !== undefined &&
    (kind !== 'autoscaler' || !bounded(config.targetMemoryUtil, 0.01, 1))
  )
    throw new Error('Invalid memory autoscaler setpoint.');
  if (
    config.deliveryRetry !== undefined &&
    (kind !== 'queue' || !parseQueueDeliveryRetry(config.deliveryRetry))
  )
    throw new Error('Invalid v1 delivery retry: only Queue may host it.');
  if (
    config.hostControls !== undefined &&
    ((kind !== 'service' && kind !== 'worker') ||
      !parseHostControls(config.hostControls))
  )
    throw new Error('Invalid v1 host controls: only Service and Worker may host them.');
}
export function cloneNodeConfig(config: NodeConfig): NodeConfig {
  return {
    ...config,
    ...(config.deliveryRetry !== undefined
      ? { deliveryRetry: structuredClone(config.deliveryRetry) }
      : {}),
    ...(config.hostControls !== undefined
      ? { hostControls: structuredClone(config.hostControls) }
      : {}),
  };
}
export function hostNetworkConfig(
  config: NodeConfig | undefined,
): NodeConfig | undefined {
  const placement = config?.hostControls?.region;
  return config && placement?.enabled ? { ...config, ...placement.config } : config;
}

const KINDS: Partial<Record<HostControlKey, NodeKind>> = {
  rateLimiter: 'ratelimiter',
  loadShedder: 'loadshedder',
  circuitBreaker: 'breaker',
  bulkhead: 'bulkhead',
  autoscaler: 'autoscaler',
  apiGateway: 'apigateway',
  sidecar: 'sidecar',
};
interface Policy {
  key: HostControlKey;
  view: NodeStateLike;
  behaviour: ComponentBehaviour;
  ctx: BehaviourCtx;
}

/** Host-owned state: no topology node, no policy edge, no label identity. */
export class HostControlRuntime {
  private policies = new Map<HostControlKey, Policy>();
  private inbound = new WeakSet<ReqLike>();
  private delayed = new WeakSet<ReqLike>();
  private permits = new WeakMap<ReqLike, Policy>();
  private ctx: BehaviourCtx;
  private host: NodeStateLike;
  private resume: (req: ReqLike) => void;

  constructor(ctx: BehaviourCtx, host: NodeStateLike, resume: (req: ReqLike) => void) {
    this.ctx = ctx;
    this.host = host;
    this.resume = resume;
    this.sync();
  }

  sync(): void {
    const resumes: ReqLike[] = [];
    for (const key of HOST_CONTROL_KEYS) {
      const setting = this.host.config.hostControls?.[key];
      const old = this.policies.get(key);
      if (!setting?.enabled || key === 'region') {
        if (old) {
          this.policies.delete(key);
          if (key === 'bulkhead') {
            const state = old.view.ext as BulkheadState;
            const waiters = state.waiters.splice(0);
            resumes.push(...waiters.map((waiter) => waiter.req));
          }
        }
        continue;
      }
      if (!old) this.policies.set(key, this.makePolicy(key));
      else if (key === 'autoscaler') initializeMemoryAutoscaler(old.ctx, old.view);
    }
    for (const req of resumes) this.resume(req);
  }

  private makePolicy(key: HostControlKey): Policy {
    const host = this.host;
    const behaviour = behaviourFor(KINDS[key]!);
    const view: NodeStateLike = {
      id: host.id,
      kind: behaviour.kind,
      get config() {
        const setting = host.config.hostControls?.[key];
        return { ...host.config, ...setting?.config };
      },
      get busy() {
        return host.busy;
      },
      get parked() {
        return host.parked;
      },
      get out() {
        return host.out;
      },
      get sources() {
        return host.sources;
      },
      ext: null,
    };
    const policy = { key, view, behaviour, ctx: this.ctx } as Policy;
    const overrides: Partial<BehaviourCtx> = {
      reject: (_state, req, reason) => this.ctx.reject(host, req, reason),
      queueDepth: () => this.ctx.queueDepth(host),
      effectiveCapacity: () => this.ctx.effectiveCapacity(host),
      effectiveInstances: () => this.ctx.effectiveInstances(host),
      controlTargetOf: () => host.id,
      countCustom: (_state, name, n) =>
        this.ctx.countCustom(host, `host:${key}:${name}`, n),
      counterRate: (_state, name) => this.ctx.counterRate(host, `host:${key}:${name}`),
      wakeAfter: (_state, req, ms) => this.ctx.wakeAfter(host, req, ms),
      resumeAdmission: (_state, req) => {
        this.permits.set(req, policy);
        this.resume(req);
      },
    };
    policy.ctx = new Proxy(this.ctx, {
      get: (target, name) => {
        const override = overrides[name as keyof BehaviourCtx];
        if (override !== undefined) return override;
        const value = Reflect.get(target, name);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    view.ext = behaviour.initState?.(view) ?? null;
    if (
      key === 'autoscaler' &&
      view.config.metric !== undefined &&
      view.config.metric !== 'cpu'
    )
      resyncAutoscalerTarget(policy.ctx, view);
    return policy;
  }

  admit(req: ReqLike): boolean {
    if (this.inbound.has(req)) return true;
    this.inbound.add(req);
    for (const key of ['rateLimiter', 'loadShedder', 'apiGateway'] as const) {
      const p = this.policies.get(key);
      if (p?.behaviour.onAdmit?.(p.ctx, p.view, req) === 'handled') return false;
    }
    const gateway = this.host.config.hostControls?.apiGateway;
    if (gateway?.enabled) this.ctx.addServiceDelay(req, gateway.config.overheadMs);
    return true;
  }

  rememberAdmission(req: ReqLike): void {
    this.inbound.add(req);
  }

  acquire(req: ReqLike): boolean {
    const p = this.policies.get('bulkhead');
    if (!p || this.permits.has(req)) return true;
    if (p.behaviour.onAdmit?.(p.ctx, p.view, req) === 'handled') return false;
    this.permits.set(req, p);
    return true;
  }

  dependencyDelay(req: ReqLike): number {
    if (this.delayed.has(req)) return 0;
    this.delayed.add(req);
    const sidecar = this.host.config.hostControls?.sidecar;
    return sidecar?.enabled ? sidecar.config.overheadMs : 0;
  }

  dependencyRejection(req: ReqLike): FailureReason | null {
    for (const key of ['circuitBreaker', 'sidecar'] as const) {
      const p = this.policies.get(key);
      if (!p) continue;
      let reason: FailureReason | null = null;
      const ctx = new Proxy(p.ctx, {
        get: (target, name) =>
          name === 'reject'
            ? (_state: NodeStateLike, _req: ReqLike, failure: FailureReason) => {
                reason = failure;
              }
            : Reflect.get(target, name),
      });
      p.behaviour.onAdmit?.(ctx, p.view, req);
      if (reason) return reason;
    }
    return null;
  }

  observe(req: ReqLike, ok: boolean, reason: FailureReason): void {
    for (const key of ['circuitBreaker', 'sidecar'] as const) {
      const p = this.policies.get(key);
      p?.behaviour.onDownstreamResult?.(p.ctx, p.view, req, ok, reason);
    }
  }

  resolved(req: ReqLike, ok: boolean, reason: FailureReason): void {
    this.inbound.delete(req);
    this.delayed.delete(req);
    const bulkhead = this.policies.get('bulkhead');
    if (bulkhead) {
      const waiters = (bulkhead.view.ext as BulkheadState).waiters;
      const index = waiters.findIndex((waiter) => waiter.req === req);
      if (index >= 0) waiters.splice(index, 1);
    }
    const p = this.permits.get(req);
    if (!p) return;
    this.permits.delete(req);
    p.behaviour.onDownstreamResult?.(p.ctx, p.view, req, ok, reason);
  }

  wake(req: ReqLike): boolean {
    const p = this.policies.get('bulkhead');
    if (!p || !(p.view.ext as BulkheadState).waiters.some((w) => w.req === req))
      return false;
    p.behaviour.onWake?.(p.ctx, p.view, req);
    return true;
  }

  tick(dtMs: number): void {
    const p = this.policies.get('autoscaler');
    p?.behaviour.onTick?.(p.ctx, p.view, dtMs);
  }

  get hasAutoscaler(): boolean {
    return this.policies.has('autoscaler');
  }

  stats(): HostControlStats {
    const result: HostControlStats = {};
    for (const key of HOST_CONTROL_KEYS) {
      const setting = this.host.config.hostControls?.[key];
      if (!setting) continue;
      const stats: Partial<NodeStats> & { enabled: boolean } = {
        enabled: setting.enabled,
      };
      const p = this.policies.get(key);
      p?.behaviour.decorateStats?.(p.ctx, p.view, stats as NodeStats);
      result[key] = stats;
    }
    return result;
  }

  dispose(): void {
    const p = this.policies.get('bulkhead');
    p?.behaviour.onDiscard?.(p.ctx, p.view);
    this.policies.clear();
  }

  crash(): void {
    const p = this.policies.get('bulkhead');
    if (!p) return;
    const waiters = (p.view.ext as BulkheadState).waiters.splice(0);
    for (const waiter of waiters) this.ctx.reject(this.host, waiter.req, 'crashed');
  }
}
