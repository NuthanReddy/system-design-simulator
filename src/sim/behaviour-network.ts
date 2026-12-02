import type { ComponentBehaviour } from './behaviour';
import type { BehaviourCtx, NodeStateLike, ReqLike } from './engine-types';
import type { SimEdge } from './types';

interface NetworkState {
  tokens: number;
  refillMs: number;
  routeCursor: number;
  dns: Map<number, { edgeId: string; expiresMs: number }>;
}

function init(state: NodeStateLike): NetworkState {
  return { tokens: burst(state), refillMs: 0, routeCursor: 0, dns: new Map() };
}

function burst(state: NodeStateLike): number {
  const configured = state.config.burst;
  if (configured !== undefined && configured > 0) return configured;
  const rate = state.config.rateLimitRps;
  return rate !== undefined && rate > 0 ? rate : 1;
}

function throttle(ctx: BehaviourCtx, state: NodeStateLike, req: ReqLike): boolean {
  if (!state.config.lbRateLimitEnabled || !(state.config.rateLimitRps! > 0))
    return false;
  const st = state.ext as NetworkState;
  st.tokens = Math.min(
    burst(state),
    st.tokens +
      (Math.max(0, ctx.now - st.refillMs) * state.config.rateLimitRps!) / 1000,
  );
  st.refillMs = ctx.now;
  if (st.tokens >= 1) {
    st.tokens--;
    return false;
  }
  ctx.countCustom(state, 'network-throttled', 1);
  ctx.reject(state, req, 'throttled', req.ownMs);
  return true;
}

function filtered(
  ctx: BehaviourCtx,
  state: NodeStateLike,
  req: ReqLike,
  ms: number,
): void {
  ctx.countCustom(state, 'network-filtered', 1);
  ctx.reject(state, req, 'rejected', ms);
}

function ipFilter(state: NodeStateLike): boolean {
  return state.config.lbIpFilter === true || state.config.lbDdosMitigation === true;
}

function withdrawn(ctx: BehaviourCtx, state: NodeStateLike, edge: SimEdge): boolean {
  const since = ctx.routeUnavailableSince(edge);
  return (
    since !== null && ctx.now - since >= Math.max(0, state.config.failoverMs ?? 3000)
  );
}

function choose(
  ctx: BehaviourCtx,
  state: NodeStateLike,
  req: ReqLike,
  out: readonly SimEdge[],
): SimEdge | null {
  if (out.length === 0) return null;
  const mode = state.config.lbRoutingMode;
  const uniform = out.every((edge) => edge.weight === out[0].weight);
  const delayedHealth = state.kind === 'anycast' || state.config.lbCategory === 'dns';
  if (mode === 'least-loaded' || (mode === undefined && delayedHealth && uniform)) {
    const st = state.ext as NetworkState;
    // Transparent region switches have no occupancy. Rotate equal-load PoP
    // routes rather than pinning every request to the first zero-load switch.
    const start = state.kind === 'anycast' ? st.routeCursor % out.length : 0;
    let best = out[0];
    let bestIndex = 0;
    let minimum = Infinity;
    for (let offset = 0; offset < out.length; offset++) {
      const index = (start + offset) % out.length;
      const edge = out[index];
      const target = ctx.nodeState(edge.to);
      if (!target) continue;
      const load = ctx.routingLoad(edge.to);
      if (load < minimum) {
        minimum = load;
        best = edge;
        bestIndex = index;
      }
    }
    if (state.kind === 'anycast') st.routeCursor = (bestIndex + 1) % out.length;
    return best;
  }
  // An omitted mode keeps the existing weighted/least-loaded convention.
  if (mode === undefined) {
    if (!delayedHealth) return ctx.pickWeightedOrLeastLoaded(out);
    return weighted(ctx.roll(), out);
  }
  // Key affinity is stable across children/retries and needs no RNG.
  return weighted(
    mode === 'affinity'
      ? (Math.imul(req.key + 1, 2654435761) >>> 0) / 4294967296
      : ctx.roll(),
    out,
  );
}

function weighted(draw: number, out: readonly SimEdge[]): SimEdge {
  const sum = out.reduce((n, e) => n + Math.max(0, e.weight), 0);
  if (sum <= 0) return out[0];
  let left = draw * sum;
  for (const edge of out) {
    const weight = Math.max(0, edge.weight);
    left -= weight;
    if (weight > 0 && left < 0) return edge;
  }
  return out[out.length - 1];
}

function pick(
  ctx: BehaviourCtx,
  state: NodeStateLike,
  req: ReqLike,
  out: readonly SimEdge[],
): SimEdge | null {
  const candidates = out.filter((edge) => {
    if (!ctx.nodeState(edge.to)) return false;
    return state.kind === 'anycast'
      ? !withdrawn(ctx, state, edge)
      : ctx.routeUnavailableSince(edge) === null;
  });
  const edge = choose(ctx, state, req, candidates);
  if (edge) ctx.countCustom(state, 'network-forwarded', 1);
  return edge;
}

const traits = {
  blocksOnDownstream: false,
  generatesLoad: false,
  pullsFromQueues: false,
  buffersForConsumers: false,
  creditsJoinCompletion: true,
  initState: init,
  route: () => 'one' as const,
  pickEdge: pick,
  decorateStats: (ctx, state, stats) => {
    stats.filteredRate = ctx.counterRate(state, 'network-filtered');
    stats.forwardedRate = ctx.counterRate(state, 'network-forwarded');
    stats.throttledRate = ctx.counterRate(state, 'network-throttled');
    if (state.kind === 'anycast') {
      stats.healthyPops = ctx.isCrashed(state.id) ? 0 : (ctx.scaleOf(state.id) ?? 0);
      stats.routesTotal = state.out.length;
      stats.routesActive = state.out.filter(
        (edge) => !withdrawn(ctx, state, edge),
      ).length;
      stats.routesConverging = state.out.filter(
        (edge) =>
          ctx.routeUnavailableSince(edge) !== null && !withdrawn(ctx, state, edge),
      ).length;
    }
  },
} satisfies Partial<ComponentBehaviour>;

/** Opt-in data-plane proxies; legacy LB is a different unchanged behavior. */
export const layeredLb: ComponentBehaviour = {
  ...traits,
  kind: 'lb',
  servesRequests: true,
  instanceModel: 'slots',
  scaleField: 'instances',
  pump: 'own',
  onAdmit: (ctx, state, req) => {
    if (state.config.lbCategory === 'l4') {
      if (req.trafficClass === 'bad-ip' && ipFilter(state)) {
        ctx.wakeAfter(state, req, 0.05);
        return 'handled';
      }
      return throttle(ctx, state, req) ? 'handled' : 'serve';
    }
    if (
      state.config.lbHeaderFilter ||
      state.config.lbWafEnabled ||
      state.config.lbDdosMitigation
    )
      ctx.addServiceDelay(req, 0.6);
    return 'serve';
  },
  onWake: (ctx, state, req) => filtered(ctx, state, req, 0.05),
  onServiceComplete: (ctx, state, req) => {
    if (state.config.lbCategory !== 'l7') return 'downstream';
    if (
      (req.trafficClass === 'bad-header' &&
        (state.config.lbHeaderFilter || state.config.lbWafEnabled)) ||
      (req.trafficClass === 'bad-ip' && state.config.lbDdosMitigation)
    ) {
      filtered(ctx, state, req, req.ownMs);
      return 'handled';
    }
    return throttle(ctx, state, req) ? 'handled' : 'downstream';
  },
};

/** A TTL-cached destination resolver, not a DNS server data-plane slot pool. */
export const dnsLb: ComponentBehaviour = {
  ...traits,
  kind: 'lb',
  servesRequests: false,
  pump: 'none',
  onAdmit: (ctx, state, req) => {
    ctx.serveWithin(state, req, () => {}, 0.1);
    return 'handled';
  },
  pickEdge: (ctx, state, req, out) => {
    const st = state.ext as NetworkState;
    const cached = st.dns.get(req.key);
    let edge =
      cached && ctx.now < cached.expiresMs
        ? (out.find((candidate) => candidate.id === cached.edgeId) ?? null)
        : null;
    if (!edge) {
      const candidates = out.filter(
        (candidate) => ctx.nodeState(candidate.to) && !withdrawn(ctx, state, candidate),
      );
      edge = choose(ctx, state, req, candidates);
      if (edge) {
        // The engine keyspace is bounded; each entry replaces its previous TTL.
        st.dns.set(req.key, {
          edgeId: edge.id,
          expiresMs: ctx.now + Math.max(0, state.config.dnsTtlMs ?? 30000),
        });
      }
    }
    if (edge) ctx.countCustom(state, 'network-forwarded', 1);
    return edge;
  },
};

/** PoPs are the engine's real per-instance pool, with delayed route withdrawal. */
export const anycast: ComponentBehaviour = {
  ...traits,
  kind: 'anycast',
  servesRequests: true,
  instanceModel: 'slots',
  scaleField: 'instances',
  pump: 'own',
  onAdmit: (ctx, state, req) => {
    if (req.trafficClass === 'bad-ip' && state.config.ddosMitigation !== false) {
      ctx.wakeAfter(state, req, 0.05);
      return 'handled';
    }
    return 'serve';
  },
  onWake: (ctx, state, req) => filtered(ctx, state, req, 0.05),
  edgeStateFor: (ctx, state, edge) =>
    withdrawn(ctx, state, edge) ? 'withdrawn' : null,
};
