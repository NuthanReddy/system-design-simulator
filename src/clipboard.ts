import type { NodeKind, SimEdge, SimNode, Topology } from './sim/types';
import { parseChaosConfig } from './sim/chaos';
import { parseHostControls } from './sim/host-controls';
import { parseQueueDeliveryRetry } from './sim/queue-delivery';
import {
  parsePacketSizeDistribution,
  parsePayloadCompressionConfig,
  normalizePayloadCompression,
  type PacketSizeDistribution,
  type PayloadCompressionConfig,
} from './sim/packet-size';
import { parseMemoryConfig } from './sim/memory';
import { parseBandwidthGbps } from './sim/network';

/* ------------------------------------------------------------------ *
 * Clipboard and duplication for the shell.
 *
 * One module owns the three operations that turn a selection into new
 * topology: serialising it for the system clipboard, validating whatever
 * comes back OFF the clipboard (untrusted by definition, exactly like a
 * share link), and stamping a subgraph with fresh ids so a duplicate or a
 * paste can never collide with a node that already exists.
 *
 * Everything here is pure data-in data-out, so the whole surface is unit
 * testable without a DOM.
 * ------------------------------------------------------------------ */

/**
 * Every kind the registry knows. This list gates what loads back out of
 * localStorage AND what is accepted from the clipboard, so every kind must
 * appear here or a student's saved or copied topology that uses it is
 * silently thrown away on restore.
 */
export const NODE_KINDS: readonly NodeKind[] = [
  'client',
  'lb',
  'anycast',
  'service',
  'cache',
  'db',
  'queue',
  'worker',
  'replica',
  'shard',
  'autoscaler',
  'region',
  'cdn',
  'ratelimiter',
  'breaker',
  'objectstore',
  'searchindex',
  'timeseriesdb',
  'graphdb',
  'coldstorage',
  'vectordb',
  'streambroker',
  'pubsub',
  'websocket',
  'apigateway',
  'sidecar',
  'lambda',
  'cron',
  'bulkhead',
  'retryqueue',
  'transcoder',
  'edgecompute',
  'writebehind',
  'loadshedder',
];

/**
 * Structural validation of anything from outside the type system: a stored
 * session, a pasted clipboard payload. Every field the engine will
 * dereference is checked before it is trusted, and a dangling edge (which
 * would make the engine route into nothing) is rejected outright.
 */
export function isTopology(value: unknown): value is Topology {
  if (typeof value !== 'object' || value === null) return false;
  const t = value as {
    nodes?: unknown;
    edges?: unknown;
    chaos?: unknown;
    packetSize?: unknown;
    payloadCompression?: unknown;
  };
  if (!Array.isArray(t.nodes) || !Array.isArray(t.edges)) return false;
  if (t.chaos !== undefined && !parseChaosConfig(t.chaos)) return false;
  if (t.packetSize !== undefined && !parsePacketSizeDistribution(t.packetSize))
    return false;
  if (
    t.payloadCompression !== undefined &&
    !parsePayloadCompressionConfig(t.payloadCompression)
  )
    return false;

  const ids = new Set<string>();
  for (const raw of t.nodes) {
    if (typeof raw !== 'object' || raw === null) return false;
    const n = raw as Partial<{
      id: unknown;
      kind: unknown;
      label: unknown;
      x: unknown;
      y: unknown;
      config: unknown;
    }>;
    if (typeof n.id !== 'string' || n.id === '') return false;
    if (typeof n.label !== 'string') return false;
    if (!NODE_KINDS.includes(n.kind as NodeKind)) return false;
    if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) return false;
    if (typeof n.config !== 'object' || n.config === null) return false;
    const cfg = n.config as Record<string, unknown>;
    if (!parseMemoryConfig(cfg, n.kind as NodeKind)) return false;
    if (
      cfg.metric !== undefined &&
      (n.kind !== 'autoscaler' ||
        (cfg.metric !== 'cpu' &&
          cfg.metric !== 'memory' &&
          cfg.metric !== 'cpu-or-memory'))
    )
      return false;
    if (
      cfg.targetMemoryUtil !== undefined &&
      (n.kind !== 'autoscaler' ||
        typeof cfg.targetMemoryUtil !== 'number' ||
        !Number.isFinite(cfg.targetMemoryUtil) ||
        cfg.targetMemoryUtil < 0.01 ||
        cfg.targetMemoryUtil > 1)
    )
      return false;
    if (
      cfg.lbCategory !== undefined &&
      (n.kind !== 'lb' || !['l4', 'l7', 'dns'].includes(String(cfg.lbCategory)))
    )
      return false;
    if (
      cfg.lbRoutingMode !== undefined &&
      (!['lb', 'anycast'].includes(String(n.kind)) ||
        !['weighted', 'least-loaded', 'affinity'].includes(String(cfg.lbRoutingMode)))
    )
      return false;
    for (const key of [
      'lbIpFilter',
      'lbDdosMitigation',
      'lbHeaderFilter',
      'lbWafEnabled',
      'lbRateLimitEnabled',
      'ddosMitigation',
    ]) {
      if (
        cfg[key] !== undefined &&
        (typeof cfg[key] !== 'boolean' ||
          (key === 'ddosMitigation' ? n.kind !== 'anycast' : n.kind !== 'lb'))
      )
        return false;
    }
    for (const key of ['dnsTtlMs', 'failoverMs', 'rateLimitRps', 'burst']) {
      if (
        cfg[key] !== undefined &&
        (typeof cfg[key] !== 'number' || !Number.isFinite(cfg[key]) || cfg[key] < 0)
      )
        return false;
    }
    for (const key of ['badIpFraction', 'badHeaderFraction']) {
      if (
        cfg[key] !== undefined &&
        (n.kind !== 'client' ||
          typeof cfg[key] !== 'number' ||
          !Number.isFinite(cfg[key]) ||
          cfg[key] < 0 ||
          cfg[key] > 1)
      )
        return false;
    }
    if (Number(cfg.badIpFraction ?? 0) + Number(cfg.badHeaderFraction ?? 0) > 1)
      return false;
    if (
      cfg.databaseSharding !== undefined &&
      (n.kind !== 'db' ||
        (cfg.databaseSharding !== 0 && cfg.databaseSharding !== 1) ||
        (cfg.databaseSharding === 1 && cfg.postgresProfile !== undefined))
    )
      return false;
    if (cfg.databaseSharding === 1) {
      const { shardCount, shardCapacity } = cfg;
      if (
        typeof shardCount !== 'number' ||
        !Number.isInteger(shardCount) ||
        shardCount < 1 ||
        shardCount > 64 ||
        typeof shardCapacity !== 'number' ||
        !Number.isInteger(shardCapacity) ||
        shardCapacity < 1 ||
        shardCapacity > 512
      )
        return false;
    }
    if (
      cfg.postgresProfile !== undefined &&
      (n.kind !== 'db' || (cfg.postgresProfile !== 1 && cfg.postgresProfile !== 2))
    )
      return false;
    if (
      cfg.deliveryRetry !== undefined &&
      (n.kind !== 'queue' || !parseQueueDeliveryRetry(cfg.deliveryRetry))
    )
      return false;
    if (
      cfg.hostControls !== undefined &&
      ((n.kind !== 'service' && n.kind !== 'worker') ||
        !parseHostControls(cfg.hostControls))
    )
      return false;
    for (const key of [
      'capacity',
      'serviceMs',
      'serviceCv',
      'queueLimit',
      'hitRate',
      'errorRate',
      'timeoutMs',
      'retries',
      'rps',
    ]) {
      if (!Number.isFinite(cfg[key])) return false;
    }
    for (const key of ['chargeable', 'idempotencyKeys', 'flushEveryMs', 'freshReads']) {
      if (cfg[key] !== undefined && !Number.isFinite(cfg[key])) return false;
    }
    if (
      cfg.cacheReadPolicy !== undefined &&
      (typeof cfg.cacheReadPolicy !== 'string' ||
        !['legacy', 'cache-aside', 'read-through', 'stale-while-revalidate'].includes(
          cfg.cacheReadPolicy,
        ))
    )
      return false;
    if (
      cfg.cacheWritePolicy !== undefined &&
      (typeof cfg.cacheWritePolicy !== 'string' ||
        !['write-through', 'write-around', 'write-back'].includes(cfg.cacheWritePolicy))
    )
      return false;
    for (const key of [
      'cacheTtlMs',
      'cacheInvalidationMs',
      'cacheStaleMs',
      'placementRegion',
      'placementZone',
      'sameZoneMs',
      'interZoneMs',
      'crossRegionMs',
      'networkJitterMs',
    ]) {
      const value = cfg[key];
      if (
        value !== undefined &&
        (typeof value !== 'number' ||
          !Number.isFinite(value) ||
          value < 0 ||
          value > 120000)
      )
        return false;
    }
    for (const key of ['placementRegion', 'placementZone']) {
      if (
        cfg[key] !== undefined &&
        (!Number.isInteger(cfg[key]) || (cfg[key] as number) > 999)
      )
        return false;
    }
    if (ids.has(n.id)) return false;
    ids.add(n.id);
  }

  if (
    (t.nodes as SimNode[]).some(
      (node) =>
        node.config.postgresProfile !== undefined || node.config.databaseSharding === 1,
    )
  ) {
    const mixes = new Set<number>();
    for (const node of t.nodes as SimNode[]) {
      if (node.kind !== 'client') continue;
      const read = node.config.readFraction ?? 0.9;
      if (!Number.isFinite(read) || read < 0 || read > 1) return false;
      mixes.add(read);
    }
    if (
      mixes.size > 16 &&
      (t.nodes as SimNode[]).some((node) => node.config.postgresProfile !== undefined)
    )
      return false;
  }
  for (const raw of t.edges) {
    if (typeof raw !== 'object' || raw === null) return false;
    const e = raw as Partial<{
      id: unknown;
      from: unknown;
      to: unknown;
      weight: unknown;
      latencyMs: unknown;
      responseLatencyMs: unknown;
      jitterMs: unknown;
      responseLossRate: unknown;
      bandwidthGbps: unknown;
    }>;
    if (typeof e.id !== 'string' || e.id === '') return false;
    if (typeof e.from !== 'string' || typeof e.to !== 'string') return false;
    if (!ids.has(e.from) || !ids.has(e.to)) return false;
    if (!Number.isFinite(e.weight)) return false;
    if (e.bandwidthGbps !== undefined && parseBandwidthGbps(e.bandwidthGbps) === null)
      return false;
    for (const key of ['responseLatencyMs', 'jitterMs'] as const) {
      const value = e[key];
      if (
        value !== undefined &&
        (typeof value !== 'number' ||
          !Number.isFinite(value) ||
          value < 0 ||
          value > 120000)
      )
        return false;
    }
    if (
      e.responseLossRate !== undefined &&
      (typeof e.responseLossRate !== 'number' ||
        !Number.isFinite(e.responseLossRate) ||
        e.responseLossRate < 0 ||
        e.responseLossRate > 1)
    )
      return false;
  }

  return true;
}

/** What one copy operation carries: a self-contained subgraph. */
export interface ClipboardSubgraph {
  nodes: SimNode[];
  edges: SimEdge[];
  packetSize?: PacketSizeDistribution;
  payloadCompression?: PayloadCompressionConfig;
}

/**
 * The selected nodes plus the edges BETWEEN them.
 *
 * An edge to something outside the selection is dropped: a pasted subgraph
 * must be self-contained, and a wire whose far end is a node the clipboard
 * does not carry would either dangle (rejected by validation) or grab some
 * unrelated node that happens to share an id in the receiving document.
 * Returns null when the selection holds no nodes; a lone edge cannot be
 * pasted into anything.
 */
export function selectionSubgraph(
  topology: Topology,
  selectedIds: ReadonlySet<string>,
): ClipboardSubgraph | null {
  const nodes = topology.nodes.filter((n) => selectedIds.has(n.id));
  if (nodes.length === 0) return null;
  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges = topology.edges.filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to));
  return {
    nodes: structuredClone(nodes),
    edges: structuredClone(edges),
    ...(nodes.length === topology.nodes.length && topology.packetSize
      ? { packetSize: structuredClone(topology.packetSize) }
      : {}),
    ...(nodes.length === topology.nodes.length &&
    normalizePayloadCompression(topology.payloadCompression)
      ? {
          payloadCompression: structuredClone(
            normalizePayloadCompression(topology.payloadCompression),
          ),
        }
      : {}),
  };
}

/**
 * Serialise a selection for the system clipboard. Plain JSON with a marker
 * field, so a paste in a text editor shows something legible and a paste
 * back here has a cheap first check before the structural one.
 */
export function buildClipboardText(
  topology: Topology,
  selectedIds: ReadonlySet<string>,
): string | null {
  const sub = selectionSubgraph(topology, selectedIds);
  if (!sub) return null;
  return JSON.stringify({ app: 'breakscale', ...sub });
}

/**
 * Parse clipboard text back into a subgraph. The clipboard is an untrusted
 * input channel exactly the way a share link is: anything can be on it, so
 * this validates the same way loadSession validates localStorage and
 * returns null for whatever does not hold up. It NEVER throws; a paste of
 * prose or of someone else's JSON is a silent no-op, not a crash.
 */
export function parseClipboardText(text: string): ClipboardSubgraph | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const p = parsed as {
    nodes?: unknown;
    edges?: unknown;
    packetSize?: unknown;
    payloadCompression?: unknown;
  };
  const candidate = {
    nodes: p.nodes,
    edges: p.edges,
    ...(p.packetSize !== undefined ? { packetSize: p.packetSize } : {}),
    ...(p.payloadCompression !== undefined
      ? { payloadCompression: p.payloadCompression }
      : {}),
  };
  if (!isTopology(candidate)) return null;
  return {
    nodes: candidate.nodes,
    edges: candidate.edges,
    ...(candidate.packetSize ? { packetSize: candidate.packetSize } : {}),
    ...(normalizePayloadCompression(candidate.payloadCompression)
      ? {
          payloadCompression: normalizePayloadCompression(candidate.payloadCompression),
        }
      : {}),
  };
}

/**
 * An id of the same `kind-N` shape makeNode mints, guaranteed unused.
 *
 * Scanned against the live topology rather than a counter, because ids on
 * the clipboard may come from another tab whose counter this session never
 * saw, and a collision would silently merge two different nodes.
 */
function freshId(kind: NodeKind, used: Set<string>): string {
  let n = 1;
  while (used.has(`${kind}-${n}`)) n += 1;
  const id = `${kind}-${n}`;
  used.add(id);
  return id;
}

/**
 * Stamp a subgraph with fresh ids and an offset, ready to append to a
 * topology. Every internal edge is remapped to the new node ids and takes
 * the `from->to` id shape the rest of the app uses; config, label, weight
 * and the control flag all carry over. Used by Ctrl+D, alt-drag duplicate
 * and paste, so the three can never disagree about what a copy contains.
 */
export function cloneSubgraph(
  sub: ClipboardSubgraph,
  topology: Topology,
  dx: number,
  dy: number,
): ClipboardSubgraph {
  const used = new Set<string>();
  for (const n of topology.nodes) used.add(n.id);
  const idMap = new Map<string, string>();

  const nodes = sub.nodes.map((n) => {
    const id = freshId(n.kind, used);
    idMap.set(n.id, id);
    return {
      ...structuredClone(n),
      id,
      x: n.x + dx,
      y: n.y + dy,
    };
  });

  const edges: SimEdge[] = [];
  for (const e of sub.edges) {
    const from = idMap.get(e.from);
    const to = idMap.get(e.to);
    if (!from || !to) continue;
    edges.push({ ...structuredClone(e), id: `${from}->${to}`, from, to });
  }

  return {
    nodes,
    edges,
    ...(sub.packetSize ? { packetSize: structuredClone(sub.packetSize) } : {}),
    ...(normalizePayloadCompression(sub.payloadCompression)
      ? {
          payloadCompression: structuredClone(
            normalizePayloadCompression(sub.payloadCompression),
          ),
        }
      : {}),
  };
}
