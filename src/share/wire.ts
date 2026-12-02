import type { Annotation, AnnotationFont, Note, Section } from '../sim/annotations';
import { ANNOTATION_FONTS, SECTION_TONE_COUNT } from '../sim/annotations';
import { sanitizeFaults } from '../sim/faults';
import { parseChaosConfig, type ChaosConfig } from '../sim/chaos';
import { defaultConfig } from '../sim/presets';
import { MAX_SEED, sanitizeSeed } from '../sim/seed';
import type {
  FailureKind,
  FailureOpts,
  FaultEvent,
  NodeConfig,
  NodeKind,
  SimEdge,
  SimNode,
  Topology,
} from '../sim/types';
import { TRAFFIC_PATTERNS } from '../sim/types';
import { parseHostControls, validateHostConfig } from '../sim/host-controls';
import { parseQueueDeliveryRetry } from '../sim/queue-delivery';
import { validatePostgresConfig } from '../sim/postgres-profile';
import { parseBandwidthGbps } from '../sim/network';
import {
  parsePacketSizeDistribution,
  parsePayloadCompressionConfig,
  normalizePayloadCompression,
  type PacketSizeDistribution,
  type PayloadCompressionConfig,
} from '../sim/packet-size';

/* ------------------------------------------------------------------ *
 * Share wire format, generation 3.
 *
 * A share link carries a whole design in a URL fragment, and the fragment
 * has to fit where links get pasted: Discord, Slack, a tweet, a mail
 * client that stops at 2000 characters. Generation 2 was the readable
 * `Topology` JSON with default config fields stripped and deflated, and
 * the largest worked examples (about twenty nodes with notes) ran past
 * 2400 characters under it. This format carries the same designs in
 * about 1450 (`tools/share-bench.ts` prints the table).
 *
 * This module is a SEPARATE representation, chosen for size, and nothing
 * outside `share.ts` sees it. The application keeps `SimNode`, `SimEdge`
 * and `Annotation` exactly as they are; `packTopology` turns one of those
 * into bytes and `unpackTopology` turns the bytes back. Every decision
 * below is a fact about how much information a field really carries:
 *
 *   - Node ids are not sent. They are `kind-N` counters minted by the
 *     editor (or short handles an example author typed), never shown to
 *     the reader and never hashed by the engine, so they are regenerated
 *     on the way out. Edges name nodes by INDEX into the node list.
 *   - Edge and annotation ids are likewise regenerated: the shell mints
 *     `from->to` and `note-N` itself and dedupes against what is on the
 *     canvas, so a regenerated id is indistinguishable from a minted one.
 *   - A node kind is one small integer from a fixed table.
 *   - Config is a bitmask over a per-kind field list followed by only the
 *     values that differ from `defaultConfig(kind)`. Property names never
 *     travel; both sides know them.
 *   - Numbers travel as a decimal mantissa and exponent in one varint,
 *     which is exact for anything the sliders produce and costs one or
 *     two bytes for the values that actually occur. Anything that does
 *     not fit falls back to a full float64, so no value is ever rounded.
 *   - Node coordinates are rounded to whole pixels, as generation 2 did;
 *     half a pixel is not visible layout.
 *   - Optional edge fields and note styling are presence bits.
 *   - A run's seed and fault schedule ride in an optional tail after the
 *     annotations. A design without either writes no tail, so its bytes
 *     are exactly what this generation wrote before the tail existed, and
 *     every link built then still decodes the same. A reader from before
 *     the tail rejects trailing bytes, so it reports a link carrying one
 *     as unreadable rather than opening it without its faults.
 *
 * The byte layout is a PROTOCOL. The tables below (`KINDS`, `FIELDS`,
 * `SCHEMA`) are frozen for generation 3: append only, never reorder, and
 * an incompatible change is a new generation with a new prefix. They are
 * deliberately literals rather than imports of the application's own
 * lists, which are free to change order whenever the palette does.
 *
 * Encoding is deterministic: the same topology always yields the same
 * bytes, so a link can be compared, cached or hashed.
 * ------------------------------------------------------------------ */

/** Thrown inside the decoder for any structural problem; never escapes. */
class WireError extends Error {}

/* ---------------- protocol tables ---------------- */

/**
 * Kind dictionary. Index is the wire value. Append only.
 */
const KINDS = [
  'client',
  'lb',
  'service',
  'cache',
  'db',
  'queue',
  'worker',
  'autoscaler',
  'region',
  'cdn',
  'ratelimiter',
  'breaker',
  'replica',
  'shard',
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
  'anycast',
] as const satisfies readonly NodeKind[];

/** Every kind the wire can name; exported so a test can prove it is complete. */
export const WIRE_KINDS: readonly NodeKind[] = KINDS;

/**
 * The label a node of each kind is born with, as of generation 3. A node
 * still carrying it sends nothing for its label. This is a frozen copy,
 * not the palette's live table: if the app renames "Load Balancer" one
 * day, a link written before that must still open with the words its
 * author saw, so the wire's idea of the default cannot follow the app's.
 */
const LABELS: Readonly<Record<NodeKind, string>> = {
  client: 'Client',
  lb: 'Load Balancer',
  anycast: 'Anycast',
  service: 'Service',
  cache: 'Cache',
  db: 'Database',
  queue: 'Queue',
  worker: 'Worker',
  replica: 'Read Replicas',
  shard: 'Sharded Store',
  cdn: 'CDN',
  ratelimiter: 'Rate Limiter',
  breaker: 'Circuit Breaker',
  autoscaler: 'Autoscaler',
  region: 'Region',
  objectstore: 'Object Storage',
  searchindex: 'Search Index',
  timeseriesdb: 'Time-Series DB',
  graphdb: 'Graph Database',
  coldstorage: 'Cold Storage',
  vectordb: 'Vector Database',
  streambroker: 'Stream Broker',
  pubsub: 'Pub/Sub Topic',
  websocket: 'WebSocket Gateway',
  apigateway: 'API Gateway',
  sidecar: 'Sidecar Proxy',
  lambda: 'Lambda',
  cron: 'Cron Job',
  bulkhead: 'Bulkhead',
  retryqueue: 'Retry Queue',
  transcoder: 'Transcoder',
  edgecompute: 'Edge Compute',
  writebehind: 'Write-Behind Cache',
  loadshedder: 'Load Shedder',
};

type ConfigField = keyof NodeConfig;

/**
 * Every config field the wire can carry, in wire order. A field a kind's
 * schema does not list is still encodable, as an "extra" keyed by this
 * index, so a design carrying an unusual field is never silently
 * trimmed. Append only.
 */
const FIELDS = [
  'capacity',
  'instances',
  'serviceMs',
  'serviceCv',
  'queueLimit',
  'hitRate',
  'errorRate',
  'timeoutMs',
  'retries',
  'rps',
  'traffic',
  'trafficPeriodS',
  'targetUtil',
  'minCapacity',
  'maxCapacity',
  'cooldownMs',
  'scaleStepPct',
  'warmupMs',
  'regions',
  'activeRegion',
  'failoverMs',
  'rateLimitRps',
  'burst',
  'errorThreshold',
  'windowMs',
  'openMs',
  'halfOpenProbes',
  'replicaCount',
  'replicationLagMs',
  'readFraction',
  'shardCount',
  'shardCapacity',
  'hotKeyFraction',
  'indexMs',
  'indexLagMs',
  'rangeQueryFraction',
  'rangeQueryMs',
  'traversalDepth',
  'indexSizeK',
  'recallTarget',
  'partitions',
  'connectionMs',
  'authFailRate',
  'outlierAfter',
  'coldStartMs',
  'keepWarmMs',
  'maxConcurrency',
  'intervalMs',
  'batchSize',
  'bulkheadMax',
  'bulkheadMode',
  'acquireQueueMax',
  'acquireTimeoutMs',
  'flushDelayMs',
  'edgeShare',
  'lowPriorityShare',
  'priorityReserve',
  'lockMs',
  'prefixRps',
  'renditions',
  'cpuMsCap',
  'chargeable',
  'idempotencyKeys',
  'flushEveryMs',
  'freshReads',
  'keySkew',
  'burstSize',
  'herdSize',
  'herdSpreadMs',
  'cacheReadPolicy',
  'cacheWritePolicy',
  'cacheTtlMs',
  'cacheInvalidationMs',
  'cacheStaleMs',
  'placementRegion',
  'placementZone',
  'sameZoneMs',
  'interZoneMs',
  'crossRegionMs',
  'networkJitterMs',
  'postgresProfile',
  'databaseSharding',
  'lbCategory',
  'lbIpFilter',
  'lbDdosMitigation',
  'lbHeaderFilter',
  'lbWafEnabled',
  'lbRateLimitEnabled',
  'lbRoutingMode',
  'dnsTtlMs',
  'ddosMitigation',
  'badIpFraction',
  'badHeaderFraction',
] as const satisfies readonly ConfigField[];

const CACHE_READ_POLICIES = [
  'legacy',
  'cache-aside',
  'read-through',
  'stale-while-revalidate',
] as const;
const CACHE_WRITE_POLICIES = ['write-through', 'write-around', 'write-back'] as const;
const EDGE_ENUMS: Partial<Record<ConfigField, readonly string[]>> = {
  lbCategory: ['l4', 'l7', 'dns'],
  lbRoutingMode: ['weighted', 'least-loaded', 'affinity'],
};
const EDGE_BOOLEANS = new Set<ConfigField>([
  'lbIpFilter',
  'lbDdosMitigation',
  'lbHeaderFilter',
  'lbWafEnabled',
  'lbRateLimitEnabled',
  'ddosMitigation',
]);

/** Every field the wire can carry; exported so a test can prove it is complete. */
const PAYLOAD_NUMERIC_FIELDS = [
  'memoryMb',
  'baseMemoryMb',
  'memoryWorkingSetMultiplier',
  'memoryPerReqKb',
  'targetMemoryUtil',
  'maxDecompressedPayloadMb',
] as const;
const PAYLOAD_CONFIG_FIELDS = [...PAYLOAD_NUMERIC_FIELDS, 'metric'] as const;
// Tail-only fields must never change the frozen literal field indices.
export const WIRE_FIELDS: readonly ConfigField[] = [
  ...FIELDS,
  ...PAYLOAD_CONFIG_FIELDS,
];

const FIELD_INDEX = new Map<string, number>(FIELDS.map((f, i) => [f, i]));

/**
 * The knobs shared by every request-path kind, in the order a design is
 * most likely to override them. Low bits are cheap: a mask that only
 * touches the first seven fields is one byte.
 */
const COMMON: readonly ConfigField[] = [
  'capacity',
  'serviceMs',
  'queueLimit',
  'instances',
  'serviceCv',
  'timeoutMs',
  'retries',
  'errorRate',
  'hitRate',
  'rps',
];

/**
 * The correctness settings, appended to the end of each list that serves
 * requests itself. Not part of `COMMON`, which several lists alias, and
 * not on the kinds whose calls never do their work there: a client, an
 * autoscaler, and the kinds that answer before passing a request on.
 */
const CORRECTNESS: readonly ConfigField[] = ['chargeable', 'idempotencyKeys'];

/**
 * Per-kind field list: the mask's bit i is field `SCHEMA[kind][i]`. Each
 * kind lists its own knobs first, then the common ones. Every field the
 * engine reads for that kind is here so the extras path is only ever
 * taken by a design carrying a field its kind does not use.
 */
const SCHEMA: Record<NodeKind, readonly ConfigField[]> = {
  client: [
    'rps',
    'timeoutMs',
    'retries',
    'traffic',
    'trafficPeriodS',
    'capacity',
    'serviceMs',
    'queueLimit',
    'instances',
    'serviceCv',
    'errorRate',
    'hitRate',
    'keySkew',
    'burstSize',
    'herdSize',
    'herdSpreadMs',
  ],
  lb: [...COMMON, ...CORRECTNESS],
  anycast: [...COMMON, 'failoverMs', 'ddosMitigation', 'lbRoutingMode'],
  service: [...COMMON, ...CORRECTNESS],
  cache: ['hitRate', ...COMMON.filter((f) => f !== 'hitRate'), ...CORRECTNESS],
  db: ['readFraction', 'lockMs', ...COMMON, ...CORRECTNESS, 'flushEveryMs'],
  queue: COMMON,
  worker: [...COMMON, ...CORRECTNESS],
  autoscaler: [
    'targetUtil',
    'minCapacity',
    'maxCapacity',
    'cooldownMs',
    'scaleStepPct',
    'warmupMs',
    ...COMMON,
  ],
  region: ['regions', 'activeRegion', 'failoverMs', ...COMMON, ...CORRECTNESS],
  cdn: ['hitRate', ...COMMON.filter((f) => f !== 'hitRate'), ...CORRECTNESS],
  ratelimiter: ['rateLimitRps', 'burst', ...COMMON, ...CORRECTNESS],
  breaker: [
    'errorThreshold',
    'windowMs',
    'openMs',
    'halfOpenProbes',
    ...COMMON,
    ...CORRECTNESS,
  ],
  replica: [
    'replicaCount',
    'replicationLagMs',
    'readFraction',
    ...COMMON,
    ...CORRECTNESS,
    'flushEveryMs',
    'freshReads',
  ],
  shard: ['shardCount', 'shardCapacity', 'hotKeyFraction', ...COMMON, ...CORRECTNESS],
  objectstore: ['prefixRps', ...COMMON, ...CORRECTNESS],
  searchindex: ['readFraction', 'indexMs', 'indexLagMs', ...COMMON, ...CORRECTNESS],
  timeseriesdb: ['rangeQueryFraction', 'rangeQueryMs', ...COMMON, ...CORRECTNESS],
  graphdb: ['traversalDepth', ...COMMON, ...CORRECTNESS],
  coldstorage: [...COMMON, ...CORRECTNESS],
  vectordb: ['indexSizeK', 'recallTarget', ...COMMON, ...CORRECTNESS],
  streambroker: ['partitions', ...COMMON, ...CORRECTNESS],
  pubsub: [...COMMON, ...CORRECTNESS],
  websocket: ['connectionMs', ...COMMON, ...CORRECTNESS],
  apigateway: ['rateLimitRps', 'burst', 'authFailRate', ...COMMON, ...CORRECTNESS],
  sidecar: ['outlierAfter', 'openMs', ...COMMON, ...CORRECTNESS],
  lambda: ['coldStartMs', 'keepWarmMs', 'maxConcurrency', ...COMMON, ...CORRECTNESS],
  cron: ['intervalMs', 'batchSize', ...COMMON, ...CORRECTNESS],
  bulkhead: [
    'bulkheadMax',
    'bulkheadMode',
    'acquireQueueMax',
    'acquireTimeoutMs',
    ...COMMON,
    ...CORRECTNESS,
  ],
  retryqueue: COMMON,
  transcoder: ['renditions', ...COMMON, ...CORRECTNESS],
  edgecompute: ['edgeShare', 'cpuMsCap', ...COMMON, ...CORRECTNESS],
  writebehind: ['flushDelayMs', ...COMMON],
  loadshedder: [
    'rateLimitRps',
    'burst',
    'lowPriorityShare',
    'priorityReserve',
    ...COMMON,
    ...CORRECTNESS,
  ],
};

/** Per-kind schema; exported for the size benchmark and its tests. */
export const WIRE_SCHEMA: Readonly<Record<NodeKind, readonly ConfigField[]>> = SCHEMA;

/* ---------------- edge and annotation bits ---------------- */

const EDGE_CONTROL = 1 << 0;
const EDGE_WEIGHT = 1 << 1;
const EDGE_LATENCY = 1 << 2;
const EDGE_BANDWIDTH = 1 << 3;
const EDGE_LOSS = 1 << 4;
const EDGE_RESPONSE_LATENCY = 1 << 5;
const EDGE_JITTER = 1 << 6;
const EDGE_RESPONSE_LOSS = 1 << 7;
const EDGE_KNOWN =
  EDGE_CONTROL |
  EDGE_WEIGHT |
  EDGE_LATENCY |
  EDGE_BANDWIDTH |
  EDGE_LOSS |
  EDGE_RESPONSE_LATENCY |
  EDGE_JITTER |
  EDGE_RESPONSE_LOSS;

/** Annotation header, bit 0: 0 is a note, 1 is a section. */
const ANN_SECTION = 1 << 0;

// Note header bits above the kind bit.
const NOTE_SIZE_SHIFT = 1; // two bits: 0 sm, 1 md, 2 lg
const NOTE_FONT_SHIFT = 3; // three bits: 0 unset, else ANNOTATION_FONTS[n - 1]
const NOTE_COLOR = 1 << 6;
const NOTE_TONE = 1 << 7;
const NOTE_BOLD = 1 << 8;
const NOTE_ITALIC = 1 << 9;
const NOTE_UNDERLINE = 1 << 10;
const NOTE_SCALE = 1 << 11;
const NOTE_AUTO = 1 << 12;
const NOTE_KNOWN = (1 << 13) - 1;

const NOTE_SIZES = ['sm', 'md', 'lg'] as const;

// Section header bits above the kind bit.
const SECTION_TONE_SHIFT = 1; // four bits, 0..12
const SECTION_COLOR = 1 << 5;
const SECTION_KNOWN = (1 << 6) - 1;

/* ---------------- run tail ---------------- */

/** Tail header bits: which of the optional run fields follow, in this order. */
const TAIL_SEED = 1 << 0;
const TAIL_FAULTS = 1 << 1;
const TAIL_CHAOS = 1 << 2;
const TAIL_HOST_CONTROLS = 1 << 3;
const TAIL_DELIVERY_RETRY = 1 << 4;
const TAIL_PAYLOAD_MODELS = 1 << 5;
const TAIL_KNOWN =
  TAIL_SEED |
  TAIL_FAULTS |
  TAIL_CHAOS |
  TAIL_HOST_CONTROLS |
  TAIL_DELIVERY_RETRY |
  TAIL_PAYLOAD_MODELS;

/**
 * Fault operations. Index is the wire value. Each injection is its own op,
 * one per failure kind, so an entry's action and kind cost one value
 * together. The first four kinds came before the edge ops, and a kind added
 * since goes on the end with them. Append only.
 */
const FAULT_OPS = [
  'crash',
  'slow',
  'errors',
  'partition',
  'clear',
  'cut',
  'restore',
  'crash-instance',
  // Always followed by num(downMs): the option bits below are all taken.
  'restart',
  // Edge ops: 'duplicate' is always followed by num(rate), for the same reason.
  'duplicate',
  'undup',
  // Always followed by num(pauseMs), as 'restart' is by its downMs.
  'pause',
  'cut-replies',
  'restore-replies',
] as const;

type FaultOp = (typeof FAULT_OPS)[number];

// Presence bits for an injection's options, below the op in the same varint.
const FAULT_FACTOR = 1 << 0;
const FAULT_RATE = 1 << 1;
const FAULT_EDGES = 1 << 2;
const FAULT_OPT_BITS = 3;

/* ---------------- numbers ---------------- */

/**
 * A number on the wire is one varint, `zigzag(mantissa) * 8 + tag`, where
 * the tag says which power of ten the mantissa is scaled by:
 *
 *   0        x1          25, 64, 8
 *   1..4     x10^-tag    0.6, 0.92, 0.005
 *   5        x100        2500
 *   6        x1000       5000, 30000
 *   7        a raw little-endian float64 follows
 *
 * The powers were picked from what a design actually holds: fractions
 * with a few decimals, and millisecond and message counts that are round
 * thousands. With them, nearly every value in every worked example is one
 * or two bytes. Anything else (a fifth decimal place, a million, one
 * third) takes the nine-byte escape and is still exact.
 */
const NUM_FLOAT = 7;
const NUM_HUNDREDS = 5;
const NUM_THOUSANDS = 6;

/**
 * Widest mantissa the compact form carries, so `zigzag(m) * 8` stays a
 * safe integer through the varint path.
 */
const MAX_MANTISSA = 2 ** 49;

/**
 * Split a finite number into mantissa and tag using the shortest decimal
 * string that round-trips it, which is exactly what `String` gives.
 * Rebuilding the same decimal on the far side and parsing it reproduces
 * the original bit for bit, because both are the one decimal string
 * parsed with the one rounding rule. Returns null when the value does not
 * fit the compact form.
 */
function decimalParts(v: number): { m: number; tag: number } | null {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(v));
  if (!match) return null;
  const sign = match[1] === '-' ? -1 : 1;
  const frac = match[3] ?? '';
  let digits = (match[2] ?? '') + frac;
  // v = digits * 10^p
  let p = (match[4] ? Number(match[4]) : 0) - frac.length;
  while (digits.length > 1 && digits.endsWith('0')) {
    digits = digits.slice(0, -1);
    p += 1;
  }
  let tag: number;
  if (p >= -4 && p <= 0) tag = -p;
  else if (p === 1) {
    digits += '0';
    tag = 0;
  } else if (p === 2) tag = NUM_HUNDREDS;
  else if (p >= 3) {
    digits += '0'.repeat(p - 3);
    tag = NUM_THOUSANDS;
  } else return null;
  const mag = Number(digits);
  if (!Number.isSafeInteger(mag) || mag >= MAX_MANTISSA) return null;
  return { m: sign * mag, tag };
}

function fromDecimalParts(m: number, tag: number): number {
  if (tag === 0) return m;
  if (tag === NUM_HUNDREDS) return m * 100;
  if (tag === NUM_THOUSANDS) return m * 1000;
  return Number(`${m}e-${tag}`);
}

/* ---------------- byte writer and reader ---------------- */

class Writer {
  private buf = new Uint8Array(512);
  private len = 0;

  private ensure(n: number): void {
    if (this.len + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.len + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }

  byte(b: number): void {
    this.ensure(1);
    this.buf[this.len++] = b & 0xff;
  }

  /** Unsigned LEB128, up to 2^53. */
  varint(n: number): void {
    if (!Number.isSafeInteger(n) || n < 0) throw new WireError(`bad varint ${n}`);
    while (n >= 0x80) {
      this.byte((n % 0x80) | 0x80);
      n = Math.floor(n / 0x80);
    }
    this.byte(n);
  }

  /** Signed integer, zigzag then varint. */
  sint(n: number): void {
    this.varint(n < 0 ? -2 * n - 1 : 2 * n);
  }

  /** Any finite number, exactly. */
  num(v: number): void {
    if (!Number.isFinite(v)) throw new WireError(`non-finite ${v}`);
    const d = decimalParts(v);
    if (d) {
      const z = d.m < 0 ? -2 * d.m - 1 : 2 * d.m;
      this.varint(z * 8 + d.tag);
      return;
    }
    this.varint(NUM_FLOAT);
    this.ensure(8);
    new DataView(this.buf.buffer).setFloat64(this.len, v, true);
    this.len += 8;
  }

  /** UTF-8, length-prefixed. */
  str(s: string): void {
    const bytes = new TextEncoder().encode(s);
    this.varint(bytes.length);
    this.ensure(bytes.length);
    this.buf.set(bytes, this.len);
    this.len += bytes.length;
  }

  bytes(): Uint8Array<ArrayBuffer> {
    return this.buf.slice(0, this.len);
  }
}

class Reader {
  private pos = 0;
  private readonly buf: Uint8Array;
  constructor(buf: Uint8Array) {
    this.buf = buf;
  }

  done(): boolean {
    return this.pos >= this.buf.length;
  }

  byte(): number {
    if (this.pos >= this.buf.length) throw new WireError('truncated');
    return this.buf[this.pos++] ?? 0;
  }

  varint(): number {
    let n = 0;
    let scale = 1;
    for (let i = 0; i < 8; i++) {
      const b = this.byte();
      n += (b & 0x7f) * scale;
      if ((b & 0x80) === 0) {
        if (!Number.isSafeInteger(n)) throw new WireError('varint overflow');
        return n;
      }
      scale *= 0x80;
    }
    throw new WireError('varint too long');
  }

  sint(): number {
    const z = this.varint();
    return z % 2 === 0 ? z / 2 : -(z + 1) / 2;
  }

  num(): number {
    const n = this.varint();
    const tag = n % 8;
    if (tag === NUM_FLOAT) {
      if (this.pos + 8 > this.buf.length) throw new WireError('truncated');
      const v = new DataView(
        this.buf.buffer,
        this.buf.byteOffset + this.pos,
        8,
      ).getFloat64(0, true);
      this.pos += 8;
      // A JSON link could never carry these, and the engine must never see
      // them; the escape is for precision, not for smuggling.
      if (!Number.isFinite(v)) throw new WireError('non-finite number');
      return v;
    }
    const z = (n - tag) / 8;
    const m = z % 2 === 0 ? z / 2 : -(z + 1) / 2;
    return fromDecimalParts(m, tag);
  }

  str(): string {
    const len = this.varint();
    if (this.pos + len > this.buf.length) throw new WireError('truncated');
    const s = new TextDecoder().decode(this.buf.subarray(this.pos, this.pos + len));
    this.pos += len;
    return s;
  }
}

/* ---------------- encode ---------------- */

/**
 * Serialise a topology to generation-3 bytes. Node, edge and annotation
 * order is preserved exactly: a region node's regions are its outgoing
 * edges BY INDEX, so edge order is topology, not presentation.
 */
export function packTopology(topology: Topology): Uint8Array<ArrayBuffer> {
  const w = new Writer();
  const annotations = topology.annotations ?? [];
  const index = new Map<string, number>();
  topology.nodes.forEach((n, i) => index.set(n.id, i));

  w.varint(topology.nodes.length);
  w.varint(topology.edges.length);
  w.varint(annotations.length);

  for (const node of topology.nodes) packNode(w, node);
  for (const edge of topology.edges) packEdge(w, edge, index);
  for (const a of annotations) packAnnotation(w, a);
  packTail(w, topology, index);

  return w.bytes();
}

/**
 * The seed and the fault schedule, or nothing at all when there are
 * neither. Schedule entries keep their list order, which decides the order
 * of entries sharing a time, and name nodes and edges by index like edges
 * do. An entry naming something the design does not hold is left out: it
 * would do nothing when it came due, and every reader drops it anyway.
 */
function packTail(w: Writer, topology: Topology, nodeIndex: Map<string, number>): void {
  const seed = sanitizeSeed(topology.seed);
  const faults = sanitizeFaults(topology.faults, topology);
  const chaos =
    topology.chaos === undefined ? undefined : parseChaosConfig(topology.chaos);
  if (chaos === null) throw new WireError('invalid chaos configuration');
  const hosts = topology.nodes.flatMap((node, index) => {
    validateHostConfig(node.kind, node.config);
    return node.config.hostControls === undefined
      ? []
      : [{ index, controls: node.config.hostControls }];
  });
  const queues = topology.nodes.flatMap((node, index) =>
    node.config.deliveryRetry === undefined
      ? []
      : [{ index, deliveryRetry: node.config.deliveryRetry }],
  );
  const memories = topology.nodes.flatMap((node, index) => {
    const config = Object.fromEntries(
      PAYLOAD_CONFIG_FIELDS.filter((field) => node.config[field] !== undefined).map(
        (field) => [field, node.config[field]],
      ),
    );
    return Object.keys(config).length ? [{ index, config }] : [];
  });
  const bandwidths = topology.edges.flatMap((edge, index) =>
    edge.bandwidthGbps === undefined
      ? []
      : [{ index, bandwidthGbps: edge.bandwidthGbps }],
  );
  const compression = normalizePayloadCompression(topology.payloadCompression);
  if (
    topology.payloadCompression !== undefined &&
    !parsePayloadCompressionConfig(topology.payloadCompression)
  )
    throw new WireError('invalid payload compression');
  const payloadModels =
    topology.packetSize !== undefined ||
    !!compression ||
    memories.length > 0 ||
    bandwidths.length > 0;
  if (
    topology.packetSize !== undefined &&
    !parsePacketSizeDistribution(topology.packetSize)
  )
    throw new WireError('invalid packet distribution');
  if (bandwidths.some((edge) => parseBandwidthGbps(edge.bandwidthGbps) === null))
    throw new WireError('invalid bandwidth');
  let h = 0;
  if (seed !== undefined) h |= TAIL_SEED;
  if (faults.length > 0) h |= TAIL_FAULTS;
  if (chaos) h |= TAIL_CHAOS;
  if (hosts.length > 0) h |= TAIL_HOST_CONTROLS;
  if (queues.length > 0) h |= TAIL_DELIVERY_RETRY;
  if (payloadModels) h |= TAIL_PAYLOAD_MODELS;
  if (h === 0) return;
  w.varint(h);
  if (seed !== undefined) w.varint(seed);

  const edgeIndex = new Map<string, number>();
  topology.edges.forEach((e, i) => {
    if (!edgeIndex.has(e.id)) edgeIndex.set(e.id, i);
  });
  if (faults.length > 0) {
    w.varint(faults.length);
    for (const f of faults) packFault(w, f, nodeIndex, edgeIndex);
  }
  if (chaos) {
    const refs = chaos.kind === 'network-partition' ? edgeIndex : nodeIndex;
    w.str(
      JSON.stringify({
        ...chaos,
        targets: chaos.targets.map((id) => refs.get(id) ?? -1),
      }),
    );
  }
  if (hosts.length > 0) {
    w.str(JSON.stringify({ version: 1, hosts }));
  }
  if (queues.length > 0) w.str(JSON.stringify({ version: 1, queues }));
  if (payloadModels)
    w.str(
      JSON.stringify({
        version: 1,
        ...(topology.packetSize ? { packetSize: topology.packetSize } : {}),
        ...(compression ? { payloadCompression: compression } : {}),
        ...(memories.length ? { nodes: memories } : {}),
        ...(bandwidths.length ? { edges: bandwidths } : {}),
      }),
    );
}

function packFault(
  w: Writer,
  f: FaultEvent,
  nodeIndex: Map<string, number>,
  edgeIndex: Map<string, number>,
): void {
  // sanitizeFaults checked every id against this topology, so each lookup
  // below finds its index.
  const indexOf = (map: Map<string, number>, id: string): number => map.get(id) ?? -1;
  if (f.action !== 'inject') {
    w.varint(FAULT_OPS.indexOf(f.action) << FAULT_OPT_BITS);
    w.num(f.atMs);
    w.varint(
      f.action === 'clear'
        ? indexOf(nodeIndex, f.nodeId)
        : indexOf(edgeIndex, f.edgeId),
    );
    if (f.action === 'duplicate') w.num(f.rate);
    return;
  }
  const opts = f.opts ?? {};
  let bits = 0;
  if (opts.factor !== undefined) bits |= FAULT_FACTOR;
  if (opts.rate !== undefined) bits |= FAULT_RATE;
  if (opts.edgeIds !== undefined) bits |= FAULT_EDGES;
  w.varint((FAULT_OPS.indexOf(f.kind) << FAULT_OPT_BITS) | bits);
  w.num(f.atMs);
  w.varint(indexOf(nodeIndex, f.nodeId));
  // sanitizeFaults let a restart through only with a downMs.
  if (f.kind === 'restart') w.num(opts.downMs ?? 0);
  // And a pause only with a pauseMs.
  if (f.kind === 'pause') w.num(opts.pauseMs ?? 0);
  if (opts.factor !== undefined) w.num(opts.factor);
  if (opts.rate !== undefined) w.num(opts.rate);
  if (opts.edgeIds !== undefined) {
    w.varint(opts.edgeIds.length);
    for (const id of opts.edgeIds) w.varint(indexOf(edgeIndex, id));
  }
}

/**
 * Farthest a node is sent from the origin, in pixels. Zigzag doubles a
 * coordinate before it becomes a varint, so anything at 2^52 or past it
 * would not fit and the link could not be built. Only a hand-written file
 * puts a node out there, and it lands at the edge instead.
 */
const MAX_COORD = 2 ** 52 - 1;

function coord(v: number): number {
  const n = Math.round(v);
  return n > MAX_COORD ? MAX_COORD : n < -MAX_COORD ? -MAX_COORD : n;
}

function packNode(w: Writer, node: SimNode): void {
  const kind = KINDS.indexOf(node.kind);
  if (kind < 0) throw new WireError(`unknown kind ${node.kind}`);
  w.varint(kind);
  w.sint(coord(node.x));
  w.sint(coord(node.y));
  // 0 means "the kind's default label"; anything else is length + 1, so
  // an explicitly empty label survives as its own thing.
  if (node.label === LABELS[node.kind]) w.varint(0);
  else {
    const bytes = new TextEncoder().encode(node.label);
    w.varint(bytes.length + 1);
    for (const b of bytes) w.byte(b);
  }
  packConfig(w, node.kind, node.config);
}

type ConfigValue = number | string | boolean;

/**
 * The fields worth sending: present, of a type the wire carries, and
 * different from what `defaultConfig(kind)` would restore. An undefined
 * or non-finite value is treated as absent; neither is a setting.
 */
function overrides(kind: NodeKind, config: NodeConfig): Map<ConfigField, ConfigValue> {
  const def = defaultConfig(kind) as unknown as Record<string, unknown>;
  const out = new Map<ConfigField, ConfigValue>();
  for (const field of FIELDS) {
    const v = (config as unknown as Record<string, unknown>)[field];
    if (v === undefined || v === def[field]) continue;
    const edgeOptions = EDGE_ENUMS[field];
    if (edgeOptions) {
      if (typeof v === 'string' && edgeOptions.includes(v)) out.set(field, v);
      continue;
    }
    if (EDGE_BOOLEANS.has(field)) {
      if (typeof v === 'boolean') out.set(field, v);
      continue;
    }
    if (field === 'cacheReadPolicy' || field === 'cacheWritePolicy') {
      const options: readonly string[] =
        field === 'cacheReadPolicy' ? CACHE_READ_POLICIES : CACHE_WRITE_POLICIES;
      if (typeof v === 'string' && options.includes(v)) out.set(field, v);
      continue;
    }
    if (field === 'traffic' || field === 'bulkheadMode') {
      if (
        typeof v === 'string' &&
        (field === 'traffic'
          ? (TRAFFIC_PATTERNS as readonly string[]).includes(v)
          : v === 'reject' || v === 'wait')
      ) {
        out.set(field, v);
      }
      continue;
    }
    if (typeof v === 'number' && Number.isFinite(v)) out.set(field, v);
  }
  return out;
}

function packValue(w: Writer, field: ConfigField, v: ConfigValue): void {
  const edgeOptions = EDGE_ENUMS[field];
  if (edgeOptions) {
    w.varint(edgeOptions.indexOf(v as string));
  } else if (EDGE_BOOLEANS.has(field)) {
    w.varint(v === true ? 1 : 0);
  } else if (field === 'cacheReadPolicy' || field === 'cacheWritePolicy') {
    const options: readonly string[] =
      field === 'cacheReadPolicy' ? CACHE_READ_POLICIES : CACHE_WRITE_POLICIES;
    w.varint(options.indexOf(v as string));
  } else if (field === 'traffic') {
    w.varint(TRAFFIC_PATTERNS.indexOf(v as (typeof TRAFFIC_PATTERNS)[number]));
  } else if (field === 'bulkheadMode') {
    w.varint(v === 'wait' ? 1 : 0);
  } else {
    w.num(v as number);
  }
}

function packConfig(w: Writer, kind: NodeKind, config: NodeConfig): void {
  validatePostgresConfig(kind, config);
  const set = overrides(kind, config);
  const schema = SCHEMA[kind];
  let mask = 0;
  const extras: ConfigField[] = [];
  for (const field of set.keys()) {
    const bit = schema.indexOf(field);
    if (bit >= 0) mask += 2 ** bit;
    else extras.push(field);
  }
  w.varint(mask * 2 + (extras.length > 0 ? 1 : 0));
  for (const field of schema) {
    const v = set.get(field);
    if (v !== undefined) packValue(w, field, v);
  }
  if (extras.length > 0) {
    w.varint(extras.length);
    for (const field of extras) {
      w.varint(FIELD_INDEX.get(field) ?? -1);
      // The map is built from FIELDS, so the value is always there.
      packValue(w, field, set.get(field) as ConfigValue);
    }
  }
}

function packEdge(w: Writer, edge: SimEdge, index: Map<string, number>): void {
  const from = index.get(edge.from);
  const to = index.get(edge.to);
  if (from === undefined || to === undefined) throw new WireError('dangling edge');
  let flags = 0;
  if (edge.control === true) flags |= EDGE_CONTROL;
  if (edge.weight !== 1) flags |= EDGE_WEIGHT;
  if (finite(edge.latencyMs)) flags |= EDGE_LATENCY;
  if (finite(edge.bandwidthRps)) flags |= EDGE_BANDWIDTH;
  if (finite(edge.lossRate)) flags |= EDGE_LOSS;
  if (finite(edge.responseLatencyMs)) flags |= EDGE_RESPONSE_LATENCY;
  if (finite(edge.jitterMs)) flags |= EDGE_JITTER;
  if (finite(edge.responseLossRate)) flags |= EDGE_RESPONSE_LOSS;
  w.varint(from);
  // The flags byte is folded away for the plain edge, which is nearly all
  // of them: one bit on `to` says whether it follows.
  w.varint(to * 2 + (flags ? 1 : 0));
  if (!flags) return;
  w.byte(flags);
  if (flags & EDGE_WEIGHT) w.num(edge.weight);
  if (flags & EDGE_LATENCY) w.num(edge.latencyMs as number);
  if (flags & EDGE_BANDWIDTH) w.num(edge.bandwidthRps as number);
  if (flags & EDGE_LOSS) w.num(edge.lossRate as number);
  if (flags & EDGE_RESPONSE_LATENCY) w.num(edge.responseLatencyMs as number);
  if (flags & EDGE_JITTER) w.num(edge.jitterMs as number);
  if (flags & EDGE_RESPONSE_LOSS) w.num(edge.responseLossRate as number);
}

function finite(v: number | undefined): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function packAnnotation(w: Writer, a: Annotation): void {
  if (a.kind === 'section') packSection(w, a);
  else packNote(w, a);
}

function packNote(w: Writer, n: Note): void {
  let h = 0;
  h |= Math.max(0, NOTE_SIZES.indexOf(n.size)) << NOTE_SIZE_SHIFT;
  if (n.font !== undefined)
    h |= (ANNOTATION_FONTS.indexOf(n.font) + 1) << NOTE_FONT_SHIFT;
  if (n.color !== undefined) h |= NOTE_COLOR;
  if (n.tone !== undefined) h |= NOTE_TONE;
  if (n.bold === true) h |= NOTE_BOLD;
  if (n.italic === true) h |= NOTE_ITALIC;
  if (n.underline === true) h |= NOTE_UNDERLINE;
  if (finite(n.scale) && n.scale !== 1) h |= NOTE_SCALE;
  if (n.autoResize === true) h |= NOTE_AUTO;
  w.varint(h);
  w.str(n.text);
  w.num(n.x);
  w.num(n.y);
  w.num(n.width);
  if (h & NOTE_SCALE) w.num(n.scale as number);
  if (h & NOTE_COLOR) w.str(n.color as string);
  if (h & NOTE_TONE) w.varint(toneIndex(n.tone as number));
}

function packSection(w: Writer, s: Section): void {
  let h = ANN_SECTION;
  h |= toneIndex(s.tone) << SECTION_TONE_SHIFT;
  if (s.color !== undefined) h |= SECTION_COLOR;
  w.varint(h);
  w.str(s.label);
  w.num(s.x);
  w.num(s.y);
  w.num(s.width);
  w.num(s.height);
  if (h & SECTION_COLOR) w.str(s.color as string);
}

/** A tone index, folded into the palette the same way the sanitizer does. */
function toneIndex(t: number): number {
  if (!Number.isFinite(t)) return 0;
  return (
    ((Math.floor(t) % SECTION_TONE_COUNT) + SECTION_TONE_COUNT) % SECTION_TONE_COUNT
  );
}

/* ---------------- decode ---------------- */

/**
 * Ceiling on element counts, applied before any allocation. A hostile
 * header claiming a billion nodes must fail on the number, not on the
 * memory. The largest worked example has 21 nodes; a link cannot carry
 * more than a few hundred.
 */
const MAX_ITEMS = 10_000;

/**
 * Parse generation-3 bytes back into a topology, or null if the bytes do
 * not describe one. This is a structural parse only: the result still
 * goes through `isTopology`, `sanitizeAnnotations`, `sanitizeFaults` and
 * `sanitizeSeed` in share.ts, the same gates every other untrusted input
 * passes, so there is no second validator here to drift out of step with
 * them.
 */
export function unpackTopology(bytes: Uint8Array): Topology | null {
  try {
    const r = new Reader(bytes);
    const nodeCount = r.varint();
    const edgeCount = r.varint();
    const annCount = r.varint();
    if (nodeCount > MAX_ITEMS || edgeCount > MAX_ITEMS || annCount > MAX_ITEMS)
      return null;

    const nodes: SimNode[] = [];
    const perKind = new Map<NodeKind, number>();
    for (let i = 0; i < nodeCount; i++) nodes.push(unpackNode(r, perKind));

    const edges: SimEdge[] = [];
    const pairs = new Map<string, number>();
    for (let i = 0; i < edgeCount; i++) edges.push(unpackEdge(r, nodes, pairs));

    const annotations: Annotation[] = [];
    let notes = 0;
    let sections = 0;
    for (let i = 0; i < annCount; i++) {
      const a = unpackAnnotation(r);
      if (a.kind === 'note') a.id = `note-${++notes}`;
      else a.id = `section-${++sections}`;
      annotations.push(a);
    }

    const tail = r.done() ? null : unpackTail(r, nodes, edges);
    for (const { config } of nodes) {
      for (const field of ['placementRegion', 'placementZone'] as const) {
        const value = config[field];
        if (
          value !== undefined &&
          (!Number.isInteger(value) || value < 0 || value > 999)
        )
          return null;
      }
      for (const field of [
        'sameZoneMs',
        'interZoneMs',
        'crossRegionMs',
        'networkJitterMs',
      ] as const) {
        const value = config[field];
        if (value !== undefined && (!finite(value) || value < 0 || value > 120000))
          return null;
      }
    }

    // Bytes after the tail mean the link is not what it claims to be.
    if (!r.done()) return null;

    return {
      nodes,
      edges,
      ...(annotations.length > 0 ? { annotations } : {}),
      ...(tail?.faults !== undefined ? { faults: tail.faults } : {}),
      ...(tail?.seed !== undefined ? { seed: tail.seed } : {}),
      ...(tail?.chaos !== undefined ? { chaos: tail.chaos } : {}),
      ...(tail?.packetSize !== undefined ? { packetSize: tail.packetSize } : {}),
      ...(tail?.payloadCompression !== undefined
        ? { payloadCompression: tail.payloadCompression }
        : {}),
    };
  } catch (e) {
    if (e instanceof WireError) return null;
    // A TextDecoder or DataView failure is the same thing: bad bytes.
    return null;
  }
}

function unpackTail(
  r: Reader,
  nodes: readonly SimNode[],
  edges: readonly SimEdge[],
): {
  seed?: number;
  faults?: FaultEvent[];
  chaos?: ChaosConfig;
  packetSize?: PacketSizeDistribution;
  payloadCompression?: PayloadCompressionConfig;
} {
  const h = r.varint();
  // An empty tail is never written, so one here is not a link of ours.
  if (h === 0 || h & ~TAIL_KNOWN) throw new WireError('bad tail header');
  const out: {
    seed?: number;
    faults?: FaultEvent[];
    chaos?: ChaosConfig;
    packetSize?: PacketSizeDistribution;
    payloadCompression?: PayloadCompressionConfig;
  } = {};
  if (h & TAIL_SEED) {
    const seed = r.varint();
    if (seed > MAX_SEED) throw new WireError('seed out of range');
    out.seed = seed;
  }
  if (h & TAIL_FAULTS) {
    const count = r.varint();
    if (count === 0 || count > MAX_ITEMS) throw new WireError('bad fault count');
    const faults: FaultEvent[] = [];
    for (let i = 0; i < count; i++) faults.push(unpackFault(r, nodes, edges));
    out.faults = faults;
  }
  if (h & TAIL_CHAOS) {
    const raw: unknown = JSON.parse(r.str());
    if (typeof raw !== 'object' || raw === null) throw new WireError('invalid chaos');
    const c = raw as Record<string, unknown>;
    if (
      !Array.isArray(c.targets) ||
      !c.targets.every((ref) => Number.isInteger(ref) && ref >= -1)
    )
      throw new WireError('invalid chaos targets');
    const refs = c.kind === 'network-partition' ? edges : nodes;
    const targets = c.targets.map((ref: number, index: number) => {
      if (ref === -1) return `?missing-target-${index}`;
      const target = refs[ref];
      if (!target) throw new WireError('missing chaos target');
      return target.id;
    });
    const chaos = parseChaosConfig({ ...c, targets });
    if (!chaos) throw new WireError('invalid chaos config');
    out.chaos = chaos;
  }
  if (h & TAIL_HOST_CONTROLS) {
    const raw = JSON.parse(r.str()) as unknown;
    if (!raw || typeof raw !== 'object')
      throw new WireError('invalid host-control tail');
    const value = raw as { version?: unknown; hosts?: unknown };
    if (
      Object.keys(value).some((key) => key !== 'version' && key !== 'hosts') ||
      value.version !== 1 ||
      !Array.isArray(value.hosts) ||
      value.hosts.length === 0 ||
      value.hosts.length > nodes.length
    )
      throw new WireError('invalid host-control tail version/count');
    const seen = new Set<number>();
    for (const item of value.hosts) {
      if (
        !item ||
        typeof item !== 'object' ||
        Object.keys(item).some((key) => key !== 'index' && key !== 'controls') ||
        !Number.isInteger(item.index) ||
        item.index < 0 ||
        seen.has(item.index)
      )
        throw new WireError('invalid host reference');
      const host = nodes[item.index];
      const controls = parseHostControls(item.controls);
      if (!host || (host.kind !== 'service' && host.kind !== 'worker') || !controls)
        throw new WireError('invalid host controls');
      seen.add(item.index);
      host.config.hostControls = controls;
    }
  }
  if (h & TAIL_DELIVERY_RETRY) {
    const raw = JSON.parse(r.str()) as { version?: unknown; queues?: unknown } | null;
    if (
      !raw ||
      Object.keys(raw).some((key) => key !== 'version' && key !== 'queues') ||
      raw.version !== 1 ||
      !Array.isArray(raw.queues) ||
      raw.queues.length === 0 ||
      raw.queues.length > nodes.length
    )
      throw new WireError('invalid queue-delivery tail');
    const seen = new Set<number>();
    for (const item of raw.queues) {
      if (
        !item ||
        typeof item !== 'object' ||
        Object.keys(item).some((key) => key !== 'index' && key !== 'deliveryRetry') ||
        !Number.isInteger(item.index) ||
        seen.has(item.index)
      )
        throw new WireError('invalid queue reference');
      const node = nodes[item.index];
      const deliveryRetry = parseQueueDeliveryRetry(item.deliveryRetry);
      if (!node || node.kind !== 'queue' || !deliveryRetry)
        throw new WireError('invalid queue delivery retry');
      seen.add(item.index);
      node.config.deliveryRetry = deliveryRetry;
    }
  }
  if (h & TAIL_PAYLOAD_MODELS) {
    const parsed: unknown = JSON.parse(r.str());
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      throw new WireError('invalid payload models');
    const raw = parsed as Record<string, unknown>;
    if (
      raw.version !== 1 ||
      Object.keys(raw).some(
        (key) =>
          !['version', 'packetSize', 'payloadCompression', 'nodes', 'edges'].includes(
            key,
          ),
      )
    )
      throw new WireError('invalid payload model version');
    if (raw.packetSize !== undefined) {
      const packetSize = parsePacketSizeDistribution(raw.packetSize);
      if (!packetSize) throw new WireError('invalid packet distribution');
      out.packetSize = packetSize;
    }
    if (raw.payloadCompression !== undefined) {
      const compression = parsePayloadCompressionConfig(raw.payloadCompression);
      if (!compression) throw new WireError('invalid payload compression');
      const normalized = normalizePayloadCompression(compression);
      if (normalized) out.payloadCompression = normalized;
    }
    if (raw.nodes !== undefined) {
      if (
        !Array.isArray(raw.nodes) ||
        raw.nodes.length === 0 ||
        raw.nodes.length > nodes.length
      )
        throw new WireError('invalid memory references');
      const seen = new Set<number>();
      for (const entry of raw.nodes) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry))
          throw new WireError('invalid memory reference');
        const item = entry as Record<string, unknown>;
        if (
          Object.keys(item).some((key) => !['index', 'config'].includes(key)) ||
          typeof item.index !== 'number' ||
          !Number.isInteger(item.index) ||
          seen.has(item.index) ||
          !nodes[item.index] ||
          !item.config ||
          typeof item.config !== 'object' ||
          Array.isArray(item.config)
        )
          throw new WireError('invalid memory reference');
        const config = item.config as Record<string, unknown>;
        if (
          !Object.keys(config).length ||
          Object.keys(config).some(
            (key) => !PAYLOAD_CONFIG_FIELDS.some((field) => field === key),
          )
        )
          throw new WireError('invalid payload fields');
        for (const field of PAYLOAD_NUMERIC_FIELDS) {
          const value = config[field];
          if (value === undefined) continue;
          if (typeof value !== 'number') throw new WireError('invalid memory value');
          nodes[item.index].config[field] = value;
        }
        if (config.metric !== undefined) {
          if (
            config.metric !== 'cpu' &&
            config.metric !== 'memory' &&
            config.metric !== 'cpu-or-memory'
          )
            throw new WireError('invalid autoscaler metric');
          nodes[item.index].config.metric = config.metric;
        }
        validateHostConfig(nodes[item.index].kind, nodes[item.index].config);
        seen.add(item.index);
      }
    }
    if (raw.edges !== undefined) {
      if (
        !Array.isArray(raw.edges) ||
        raw.edges.length === 0 ||
        raw.edges.length > edges.length
      )
        throw new WireError('invalid bandwidth references');
      const seen = new Set<number>();
      for (const entry of raw.edges) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry))
          throw new WireError('invalid bandwidth reference');
        const item = entry as Record<string, unknown>;
        if (
          Object.keys(item).some((key) => !['index', 'bandwidthGbps'].includes(key)) ||
          typeof item.index !== 'number' ||
          !Number.isInteger(item.index) ||
          seen.has(item.index) ||
          !edges[item.index] ||
          typeof item.bandwidthGbps !== 'number' ||
          parseBandwidthGbps(item.bandwidthGbps) === null
        )
          throw new WireError('invalid bandwidth reference');
        edges[item.index].bandwidthGbps = item.bandwidthGbps;
        seen.add(item.index);
      }
    }
    if (
      raw.packetSize === undefined &&
      raw.payloadCompression === undefined &&
      raw.nodes === undefined &&
      raw.edges === undefined
    )
      throw new WireError('empty payload models');
  }
  return out;
}

function unpackFault(
  r: Reader,
  nodes: readonly SimNode[],
  edges: readonly SimEdge[],
): FaultEvent {
  const head = r.varint();
  // Division rather than a shift: a varint can exceed 32 bits, and a shift
  // would wrap a hostile value round onto a real op.
  const bits = head % (1 << FAULT_OPT_BITS);
  const op: FaultOp | undefined = FAULT_OPS[(head - bits) / (1 << FAULT_OPT_BITS)];
  if (op === undefined) throw new WireError('unknown fault op');
  const atMs = r.num();
  const nodeId = (): string => {
    const n = nodes[r.varint()];
    if (!n) throw new WireError('fault names a missing node');
    return n.id;
  };
  const edgeId = (): string => {
    const e = edges[r.varint()];
    if (!e) throw new WireError('fault names a missing edge');
    return e.id;
  };

  if (
    op === 'clear' ||
    op === 'cut' ||
    op === 'restore' ||
    op === 'duplicate' ||
    op === 'undup' ||
    op === 'cut-replies' ||
    op === 'restore-replies'
  ) {
    if (bits !== 0) throw new WireError('options on a fault that takes none');
    if (op === 'clear') return { atMs, action: 'clear', nodeId: nodeId() };
    if (op === 'duplicate') {
      const id = edgeId();
      const rate = r.num();
      if (!(rate > 0 && rate <= 1))
        throw new WireError('a duplicate rate outside 0..1');
      return { atMs, action: 'duplicate', edgeId: id, rate };
    }
    return { atMs, action: op, edgeId: edgeId() };
  }
  const kind: FailureKind = op;
  const target = nodeId();
  const opts: FailureOpts = {};
  if (kind === 'restart') {
    const downMs = r.num();
    if (!(downMs > 0)) throw new WireError('a restart that is never down');
    opts.downMs = downMs;
  }
  if (kind === 'pause') {
    const pauseMs = r.num();
    if (!(pauseMs > 0)) throw new WireError('a pause that never stops');
    opts.pauseMs = pauseMs;
  }
  if (bits & FAULT_FACTOR) opts.factor = r.num();
  if (bits & FAULT_RATE) opts.rate = r.num();
  if (bits & FAULT_EDGES) {
    const count = r.varint();
    // Not edges.length: links built before sanitizeFaults dropped repeats
    // can list one edge twice, and every id still costs a byte.
    if (count > MAX_ITEMS) throw new WireError('too many fault edges');
    const ids: string[] = [];
    for (let i = 0; i < count; i++) ids.push(edgeId());
    opts.edgeIds = ids;
  }
  return {
    atMs,
    action: 'inject',
    nodeId: target,
    kind,
    ...(Object.keys(opts).length > 0 ? { opts } : {}),
  };
}

function unpackNode(r: Reader, perKind: Map<NodeKind, number>): SimNode {
  const kind = KINDS[r.varint()];
  if (kind === undefined) throw new WireError('unknown kind');
  const x = r.sint();
  const y = r.sint();
  const labelLen = r.varint();
  let label: string;
  if (labelLen === 0) label = LABELS[kind];
  else {
    const bytes = new Uint8Array(labelLen - 1);
    for (let i = 0; i < bytes.length; i++) bytes[i] = r.byte();
    label = new TextDecoder().decode(bytes);
  }
  const config = unpackConfig(r, kind);
  // Same shape makeNode mints, numbered per kind from 1. The shell dedupes
  // against these when it adds a node, so nothing can collide later.
  const n = (perKind.get(kind) ?? 0) + 1;
  perKind.set(kind, n);
  return { id: `${kind}-${n}`, kind, label, x, y, config };
}

function unpackValue(r: Reader, field: ConfigField): ConfigValue {
  const edgeOptions = EDGE_ENUMS[field];
  if (edgeOptions) {
    const value = edgeOptions[r.varint()];
    if (value === undefined) throw new WireError('unknown edge routing option');
    return value;
  }
  if (EDGE_BOOLEANS.has(field)) {
    const value = r.varint();
    if (value > 1) throw new WireError('invalid edge protection boolean');
    return value === 1;
  }
  if (field === 'cacheReadPolicy' || field === 'cacheWritePolicy') {
    const options: readonly string[] =
      field === 'cacheReadPolicy' ? CACHE_READ_POLICIES : CACHE_WRITE_POLICIES;
    const policy = options[r.varint()];
    if (policy === undefined) throw new WireError('unknown cache policy');
    return policy;
  }
  if (field === 'traffic') {
    const t = TRAFFIC_PATTERNS[r.varint()];
    if (t === undefined) throw new WireError('unknown traffic pattern');
    return t;
  }
  if (field === 'bulkheadMode') {
    const mode = r.varint();
    if (mode > 1) throw new WireError('unknown bulkhead mode');
    return mode === 1 ? 'wait' : 'reject';
  }
  return r.num();
}

function unpackConfig(r: Reader, kind: NodeKind): NodeConfig {
  const config = defaultConfig(kind) as unknown as Record<string, ConfigValue>;
  const schema = SCHEMA[kind];
  const header = r.varint();
  const hasExtras = header % 2 === 1;
  let mask = (header - (hasExtras ? 1 : 0)) / 2;
  if (mask >= 2 ** schema.length) throw new WireError('mask names an unknown field');
  for (const field of schema) {
    if (mask % 2 === 1) config[field] = unpackValue(r, field);
    mask = Math.floor(mask / 2);
  }
  if (hasExtras) {
    const count = r.varint();
    if (count > FIELDS.length) throw new WireError('too many extras');
    for (let i = 0; i < count; i++) {
      const field = FIELDS[r.varint()];
      if (field === undefined) throw new WireError('unknown field');
      config[field] = unpackValue(r, field);
    }
  }
  const result = config as unknown as NodeConfig;
  validatePostgresConfig(kind, result);
  return result;
}

function unpackEdge(
  r: Reader,
  nodes: readonly SimNode[],
  pairs: Map<string, number>,
): SimEdge {
  const from = nodes[r.varint()];
  const toBits = r.varint();
  const hasFlags = toBits % 2 === 1;
  const to = nodes[(toBits - (hasFlags ? 1 : 0)) / 2];
  if (!from || !to) throw new WireError('edge names a missing node');
  const flags = hasFlags ? r.byte() : 0;
  if (flags & ~EDGE_KNOWN) throw new WireError('unknown edge flag');

  // The shell's own id shape. Two edges between the same pair cannot be
  // drawn, but a design file could carry them, so a repeat is suffixed
  // rather than allowed to shadow the first. The count per pair gives the
  // next free suffix directly: probing for it made a link of 10,000 repeats
  // take seconds to open. Minted node ids hold no '~' or '->', so a suffixed
  // id can never be another pair's bare one.
  const pair = `${from.id}->${to.id}`;
  const seen = pairs.get(pair) ?? 0;
  pairs.set(pair, seen + 1);
  const id = seen === 0 ? pair : `${pair}~${seen + 1}`;

  const edge: SimEdge = {
    id,
    from: from.id,
    to: to.id,
    weight: flags & EDGE_WEIGHT ? r.num() : 1,
  };
  if (flags & EDGE_CONTROL) edge.control = true;
  if (flags & EDGE_LATENCY) edge.latencyMs = r.num();
  if (flags & EDGE_BANDWIDTH) edge.bandwidthRps = r.num();
  if (flags & EDGE_LOSS) edge.lossRate = r.num();
  if (flags & EDGE_RESPONSE_LATENCY) edge.responseLatencyMs = r.num();
  if (flags & EDGE_JITTER) edge.jitterMs = r.num();
  if (flags & EDGE_RESPONSE_LOSS) edge.responseLossRate = r.num();
  for (const field of ['responseLatencyMs', 'jitterMs'] as const) {
    const value = edge[field];
    if (value !== undefined && (value < 0 || value > 120000))
      throw new WireError('invalid network delay');
  }
  if (
    edge.responseLossRate !== undefined &&
    (edge.responseLossRate < 0 || edge.responseLossRate > 1)
  )
    throw new WireError('invalid reply loss');
  return edge;
}

function unpackAnnotation(r: Reader): Annotation {
  const h = r.varint();
  if (h & ANN_SECTION) {
    if (h & ~SECTION_KNOWN) throw new WireError('unknown section bit');
    const tone = (h >> SECTION_TONE_SHIFT) & 0xf;
    if (tone >= SECTION_TONE_COUNT) throw new WireError('bad tone');
    const label = r.str();
    const x = r.num();
    const y = r.num();
    const width = r.num();
    const height = r.num();
    const s: Section = { id: '', kind: 'section', label, x, y, width, height, tone };
    if (h & SECTION_COLOR) s.color = r.str();
    return s;
  }
  if (h & ~NOTE_KNOWN) throw new WireError('unknown note bit');
  const size = NOTE_SIZES[(h >> NOTE_SIZE_SHIFT) & 0x3];
  if (size === undefined) throw new WireError('bad size');
  const fontBits = (h >> NOTE_FONT_SHIFT) & 0x7;
  let font: AnnotationFont | undefined;
  if (fontBits > 0) {
    font = ANNOTATION_FONTS[fontBits - 1];
    if (font === undefined) throw new WireError('bad font');
  }
  const text = r.str();
  const x = r.num();
  const y = r.num();
  const width = r.num();
  const n: Note = { id: '', kind: 'note', text, x, y, width, size };
  if (h & NOTE_SCALE) n.scale = r.num();
  if (font !== undefined) n.font = font;
  if (h & NOTE_COLOR) n.color = r.str();
  if (h & NOTE_TONE) {
    const tone = r.varint();
    if (tone >= SECTION_TONE_COUNT) throw new WireError('bad tone');
    n.tone = tone;
  }
  if (h & NOTE_BOLD) n.bold = true;
  if (h & NOTE_ITALIC) n.italic = true;
  if (h & NOTE_UNDERLINE) n.underline = true;
  if (h & NOTE_AUTO) n.autoResize = true;
  return n;
}
