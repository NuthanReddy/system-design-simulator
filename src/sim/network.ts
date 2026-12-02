import type { NodeConfig, SimEdge } from './types';

export const MAX_LINK_QUEUE_MS = 250;
export function parseBandwidthGbps(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0.001 &&
    value <= 100000
    ? value
    : null;
}
export function validateBandwidthEdges(edges: readonly SimEdge[]): void {
  for (const edge of edges)
    if (
      edge.bandwidthGbps !== undefined &&
      parseBandwidthGbps(edge.bandwidthGbps) === null
    )
      throw new Error('Invalid edge bandwidthGbps.');
}
/** Independent FIFO clocks per direction; rejection does not advance the clock. */
export class LinkSerializer {
  fwdFreeAtMs = 0;
  revFreeAtMs = 0;
  canTransmit(now: number, bytes: number, gbps: number): boolean {
    return Math.max(0, this.fwdFreeAtMs - now) + (bytes * 8) / (gbps * 1e6) <= MAX_LINK_QUEUE_MS;
  }
  transmit(
    now: number,
    bytes: number,
    gbps: number,
    reverse = false,
  ): { delayMs: number; waitMs: number } | null {
    const free = reverse ? this.revFreeAtMs : this.fwdFreeAtMs;
    const waitMs = Math.max(0, free - now);
    const delayMs = waitMs + (bytes * 8) / (gbps * 1e6);
    if (delayMs > MAX_LINK_QUEUE_MS) return null;
    if (reverse) this.revFreeAtMs = now + delayMs;
    else this.fwdFreeAtMs = now + delayMs;
    return { delayMs, waitMs };
  }
}

export type LinkScope = 'unplaced' | 'same-zone' | 'inter-zone' | 'cross-region';

export interface LinkProfile {
  scope: LinkScope;
  requestMs: number;
  responseMs: number;
  jitterMs: number;
}

/** Illustrative one-way propagation assumptions, not cloud measurements. */
export const NETWORK_DEFAULTS = {
  sameZoneMs: 0.5,
  interZoneMs: 2,
  crossRegionMs: 80,
  networkJitterMs: 0,
} as const;

export function linkProfile(
  from: NodeConfig | undefined,
  to: NodeConfig | undefined,
  edge: SimEdge,
): LinkProfile {
  let scope: LinkScope = 'unplaced';
  let base = 0;
  if (from?.placementRegion !== undefined && to?.placementRegion !== undefined) {
    scope =
      from.placementRegion !== to.placementRegion
        ? 'cross-region'
        : (from.placementZone ?? 0) !== (to.placementZone ?? 0)
          ? 'inter-zone'
          : 'same-zone';
    const field =
      scope === 'same-zone'
        ? 'sameZoneMs'
        : scope === 'inter-zone'
          ? 'interZoneMs'
          : 'crossRegionMs';
    base = from[field] ?? NETWORK_DEFAULTS[field];
  }
  const requestMs = edge.latencyMs ?? base;
  return {
    scope,
    requestMs,
    responseMs: edge.responseLatencyMs ?? (scope === 'unplaced' ? 0 : requestMs),
    jitterMs:
      edge.jitterMs ?? (scope === 'unplaced' ? 0 : (from?.networkJitterMs ?? 0)),
  };
}

/** Independent uniform +/- jitter per crossing; no RNG draw for old links. */
export function crossingDelay(
  meanMs: number,
  jitterMs: number,
  random: () => number,
): number {
  if (!(meanMs > 0) && !(jitterMs > 0)) return 0;
  return jitterMs > 0 ? Math.max(0, meanMs + (random() * 2 - 1) * jitterMs) : meanMs;
}
