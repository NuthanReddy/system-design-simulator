import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
/*
 * Transport glyphs. The top-level entry, not the per-icon deep paths the
 * canvas uses: here the React component wrapper is exactly what we want
 * (each button holds one <svg> of its own), and the package is marked
 * side-effect-free so the build keeps only these four.
 */
import {
  Info,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Square,
  StepForward,
} from 'lucide-react';
import { SPEEDS, formatSpeed, type Speed } from '../speed';
import { PostgresControls, PostgresEvidence } from './PostgresControls';
import { EdgeTrafficControls } from './EdgeTrafficControls';
import { MAX_OFFERED_RPS, type SimulationRuntimeStatus } from '../sim/traffic-limits';
import { useCoarsePointer } from '../useCoarsePointer';
import type {
  NodeConfig,
  NodeKind,
  NodeStats,
  SimEdge,
  SimNode,
  SystemStats,
  Topology,
} from '../sim/types';
import { behaviourFor, takesCorrectness } from '../sim/behaviour';
import type { CacheOriginInfo } from '../sim/behaviour-cache';
import { DEFAULT_CACHE_TTL_MS } from '../sim/behaviour-cache';
import { hottestKeyShare, MAX_KEY_SKEW } from '../sim/keys';
import { DEFAULT_TRAFFIC_PERIOD_S } from '../sim/types';
import {
  DEFAULT_BURST_SIZE,
  DEFAULT_HERD_SIZE,
  effectiveHerdSpreadMs,
  MAX_BURST_SIZE,
  MAX_HERD_SIZE,
  MAX_HERD_SPREAD_MS,
} from '../sim/workload';
import { defaultConfig } from '../sim/presets';
import { suggestionFor } from '../content/suggestions';
import { cacheAdvice } from '../learn/cacheAdvice';
import { NetworkEdgeControls, NetworkNodeControls } from './NetworkControls';
import { MemoryControls } from './MemoryControls';
import type {
  PacketSizeDistribution,
  PayloadCompressionConfig,
} from '../sim/packet-size';
import { KIND_NAME, KIND_TERM } from './nodeVisuals';
import {
  NA,
  formatCount,
  formatMs,
  formatPct,
  formatRate,
  formatRateBare,
  healthOfErr,
  healthOfLatency,
  healthOfLoad,
  toneClass,
} from './format';
import { useSettledHealth } from './settledHealth';
import { closeTooltip, openGlossaryEntry, Term } from './Tooltip';
import { HintLine } from './HintLine';
import { InfoTip } from './InfoTip';
import { readoutFor } from './Canvas';
import { readoutTermFor } from './readoutTerms';
import { GLOSSARY_BY_ID } from '../content/glossary';
import { VendorPanel } from './VendorPanel';
import { LinkLossControls } from './FaultControls';
import { faultStatus } from './faultWiring';
import type { InspectorFaults, ManualFaultTarget } from './faultWiring';
import { FlushRow } from './Durability';
import { listParts } from './loops';
import { MAX_HOP_DEPTH } from '../sim/engine';
import './Inspector.css';
import { StorageTypeControls } from './StorageTypeControls';
import { isStorageKind, type StorageKind } from './storageType';
import { OwnedControls } from './OwnedControls';
import {
  HOST_CONTROL_KEYS,
  HOST_CONTROL_SCOPES,
  type HostControlKey,
} from '../sim/host-controls';

/* ------------------------------------------------------------------ *
 * Which knobs actually apply to which kind.
 *
 * This is the whole point of the panel: a cache shows hitRate, a db does
 * not; a client shows the load it offers and how long it waits; a queue
 * shows only how deep it may get. Thirty knobs on every node would make
 * the app look configurable and feel meaningless.
 *
 * FIELDS_BY_KIND is the single source of truth for that filtering, and
 * the assertion below it is what keeps the promise honest: every field
 * that exists must be claimed by at least one kind, so a knob can never
 * be added to the type and silently reach every panel.
 * ------------------------------------------------------------------ */

type Field =
  | 'rps'
  | 'instances'
  | 'capacity'
  | 'serviceMs'
  | 'serviceCv'
  | 'queueLimit'
  | 'hitRate'
  | 'cacheReadPolicy'
  | 'cacheWritePolicy'
  | 'cacheTtlMs'
  | 'cacheInvalidationMs'
  | 'cacheStaleMs'
  | 'errorRate'
  | 'timeoutMs'
  | 'retries'
  | 'replicaCount'
  | 'replicationLagMs'
  | 'readFraction'
  | 'shardCount'
  | 'shardCapacity'
  | 'hotKeyFraction'
  | 'targetUtil'
  | 'minCapacity'
  | 'maxCapacity'
  | 'cooldownMs'
  | 'scaleStepPct'
  | 'warmupMs'
  | 'regions'
  | 'activeRegion'
  | 'failoverMs'
  | 'rateLimitRps'
  | 'burst'
  | 'errorThreshold'
  | 'windowMs'
  | 'openMs'
  | 'halfOpenProbes'
  | 'indexMs'
  | 'indexLagMs'
  | 'rangeQueryFraction'
  | 'rangeQueryMs'
  | 'traversalDepth'
  | 'indexSizeK'
  | 'recallTarget'
  | 'partitions'
  | 'connectionMs'
  | 'authFailRate'
  | 'outlierAfter'
  | 'coldStartMs'
  | 'keepWarmMs'
  | 'maxConcurrency'
  | 'intervalMs'
  | 'batchSize'
  | 'bulkheadMax'
  | 'bulkheadMode'
  | 'acquireQueueMax'
  | 'acquireTimeoutMs'
  | 'flushDelayMs'
  | 'edgeShare'
  | 'lowPriorityShare'
  | 'priorityReserve'
  | 'lockMs'
  | 'prefixRps'
  | 'renditions'
  | 'cpuMsCap'
  | 'keySkew'
  | 'traffic'
  | 'trafficPeriodS'
  | 'burstSize'
  | 'herdSize'
  | 'herdSpreadMs';

const FIELDS_BY_KIND: Record<NodeKind, Field[]> = {
  // The client generates load and decides how long to wait for an answer.
  // It serves nothing, so it has no capacity, service time, or queue.
  // The shape fields after `traffic` show only for the shapes that read
  // them; see shownFields.
  client: [
    'rps',
    'traffic',
    'trafficPeriodS',
    'burstSize',
    'herdSize',
    'herdSpreadMs',
    'keySkew',
    'timeoutMs',
    'retries',
  ],
  // A load balancer forwards; its own service time is near-zero but its
  // connection pool and backlog are real and can saturate.
  lb: ['instances', 'capacity', 'serviceMs', 'queueLimit'],
  anycast: ['instances', 'capacity', 'serviceMs', 'queueLimit'],
  // The general workhorse: everything except cache hits and offered load.
  service: [
    'instances',
    'capacity',
    'serviceMs',
    'serviceCv',
    'queueLimit',
    'errorRate',
    'timeoutMs',
    'retries',
  ],
  // Legacy designs retain their probabilistic model; managed policies opt in.
  cache: [
    'cacheReadPolicy',
    'cacheWritePolicy',
    'readFraction',
    'cacheTtlMs',
    'cacheInvalidationMs',
    'cacheStaleMs',
    'flushDelayMs',
    'timeoutMs',
    'retries',
    'hitRate',
    'instances',
    'capacity',
    'serviceMs',
    'serviceCv',
    'queueLimit',
  ],
  // A database is slots, service time, and the write lock: the read/write
  // mix and the per-writer lock wait are what make it more than a service.
  db: [
    'readFraction',
    'instances',
    'capacity',
    'serviceMs',
    'serviceCv',
    'queueLimit',
    'lockMs',
    'errorRate',
  ],
  // A queue is a buffer. Depth is the only thing that matters about it.
  queue: ['queueLimit', 'serviceMs'],
  // Workers drain a queue. No inbound queue limit of their own.
  worker: ['instances', 'capacity', 'serviceMs', 'serviceCv', 'errorRate'],
  // The three knobs that trade read scale against staleness, plus the
  // per-replica service cost.
  replica: [
    'replicaCount',
    'replicationLagMs',
    'readFraction',
    'capacity',
    'serviceMs',
    'serviceCv',
    'queueLimit',
  ],
  // Partition count and per-shard slots set the ceiling; hotKeyFraction
  // is the knob that destroys it.
  shard: [
    'shardCount',
    'shardCapacity',
    'hotKeyFraction',
    'serviceMs',
    'serviceCv',
    'queueLimit',
  ],
  // A controller has no request-path knobs at all: every field it exposes is
  // about the control loop it runs on the node it watches.
  autoscaler: [
    'targetUtil',
    'minCapacity',
    'maxCapacity',
    'cooldownMs',
    'scaleStepPct',
    'warmupMs',
  ],
  // Which region serves, how many there are, and what an outage costs.
  region: ['regions', 'activeRegion', 'failoverMs'],
  // A CDN is a cache whose whole story is the hit rate: how much load never
  // reaches you. Capacity and service time are shown because a saturated
  // edge is still a real failure mode.
  cdn: ['hitRate', 'instances', 'capacity', 'serviceMs', 'queueLimit'],
  // A limiter has exactly two knobs, and the pair is the lesson: sustained
  // rate, and how much burst you forgive on top of it.
  ratelimiter: ['rateLimitRps', 'burst'],
  // The four knobs of a breaker are the four questions it answers: how bad,
  // measured over how long, shut for how long, and reopened on what evidence.
  breaker: ['errorThreshold', 'windowMs', 'openMs', 'halfOpenProbes'],
  // Blob storage: a high flat latency, a wide pool, and the per-prefix rate
  // ceiling that is the real limit long before the pool is.
  objectstore: [
    'prefixRps',
    'capacity',
    'serviceMs',
    'serviceCv',
    'queueLimit',
    'errorRate',
  ],
  // The search trade: cheap queries, surcharged writes, and the refresh lag
  // that decides how stale a search can be.
  searchindex: [
    'readFraction',
    'indexMs',
    'indexLagMs',
    'instances',
    'capacity',
    'serviceMs',
    'serviceCv',
    'queueLimit',
  ],
  // Appends are the base cost; the two range-query knobs are what turn a
  // metrics firehose into a melted store.
  timeseriesdb: [
    'rangeQueryFraction',
    'rangeQueryMs',
    'instances',
    'capacity',
    'serviceMs',
    'serviceCv',
    'queueLimit',
  ],
  // One knob carries the lesson: every extra hop of depth multiplies cost.
  graphdb: [
    'traversalDepth',
    'instances',
    'capacity',
    'serviceMs',
    'serviceCv',
    'queueLimit',
  ],
  // The archive tier is deliberately knob-poor: seconds per request and few
  // slots ARE the component.
  coldstorage: ['capacity', 'serviceMs', 'serviceCv', 'queueLimit'],
  // Corpus size and recall target move query cost independently; the server
  // knobs underneath decide how much of that cost the pool can absorb.
  vectordb: [
    'indexSizeK',
    'recallTarget',
    'instances',
    'capacity',
    'serviceMs',
    'serviceCv',
    'queueLimit',
  ],
  // Partition count is the parallelism ceiling of every consumer group;
  // queueLimit is the log's retention in messages.
  streambroker: ['partitions', 'queueLimit', 'serviceMs'],
  // A topic has no knobs of its own: amplification comes from the wiring,
  // and the ack cost is the only thing to tune.
  pubsub: ['serviceMs'],
  // Capacity here is CONNECTIONS HELD per instance; connectionMs is how
  // long each one is held. serviceMs is only the handshake.
  websocket: ['connectionMs', 'instances', 'capacity', 'serviceMs', 'serviceCv'],
  // The front door: its own processing cost, a token bucket, and the auth
  // check, in one panel.
  apigateway: [
    'rateLimitRps',
    'burst',
    'authFailRate',
    'instances',
    'capacity',
    'serviceMs',
    'queueLimit',
  ],
  // The tax (serviceMs), and what it buys: retries with a per-attempt
  // deadline, and outlier ejection.
  sidecar: [
    'outlierAfter',
    'openMs',
    'retries',
    'timeoutMs',
    'instances',
    'capacity',
    'serviceMs',
    'queueLimit',
  ],
  // No fleet knobs at all: the platform scales it. What you tune is the
  // cold-start economics and the concurrency ceiling.
  lambda: [
    'coldStartMs',
    'keepWarmMs',
    'maxConcurrency',
    'serviceMs',
    'serviceCv',
    'errorRate',
  ],
  // A schedule and a payload size. Everything else about a cron job is
  // what it does to the nodes downstream of it.
  cron: ['intervalMs', 'batchSize'],
  // One knob, and it IS the component: how many calls may be outstanding
  // to the dependency behind it. errorRate and retries are deliberately
  // not offered here; both would make the pool count drift.
  bulkhead: ['bulkheadMax', 'bulkheadMode', 'acquireQueueMax', 'acquireTimeoutMs'],
  // Delivery concurrency, dispatch cost, buffer depth, and the redrive
  // policy: attempts and the per-attempt deadline.
  retryqueue: [
    'retries',
    'timeoutMs',
    'instances',
    'capacity',
    'serviceMs',
    'queueLimit',
  ],
  // The encode farm: boxes, jobs per box, seconds per job, and the quality
  // ladder each finished job hands downstream.
  transcoder: [
    'renditions',
    'instances',
    'capacity',
    'serviceMs',
    'serviceCv',
    'errorRate',
    'queueLimit',
  ],
  // The share it can answer locally, and the CPU budget that decides how
  // much of that share it actually gets to keep.
  edgecompute: [
    'edgeShare',
    'cpuMsCap',
    'instances',
    'capacity',
    'serviceMs',
    'queueLimit',
  ],
  // How long writes sit dirty, and how many may sit at once. `capacity`
  // here is the buffer (memory), not threads.
  writebehind: ['flushDelayMs', 'capacity', 'serviceMs', 'queueLimit'],
  // The limiter's bucket plus the two priority knobs that turn it from
  // fair refusal into deliberate triage.
  loadshedder: ['rateLimitRps', 'burst', 'lowPriorityShare', 'priorityReserve'],
};

// Keep the component's role and design ceiling in reach. Applicability still
// comes from shownFields; this map only partitions the controls it returns.
const ESSENTIAL_FIELDS_BY_KIND: Record<NodeKind, readonly Field[]> = {
  client: [
    'rps',
    'readFraction',
    'traffic',
    'trafficPeriodS',
    'burstSize',
    'herdSize',
    'herdSpreadMs',
    'keySkew',
    'timeoutMs',
    'retries',
  ],
  lb: ['instances', 'capacity', 'serviceMs'],
  anycast: ['instances', 'capacity', 'serviceMs'],
  service: ['instances', 'capacity', 'serviceMs', 'timeoutMs', 'retries'],
  cache: [
    'cacheReadPolicy',
    'cacheWritePolicy',
    'readFraction',
    'cacheTtlMs',
    'cacheInvalidationMs',
    'cacheStaleMs',
    'flushDelayMs',
    'hitRate',
    'instances',
    'capacity',
    'serviceMs',
  ],
  db: [
    'readFraction',
    'instances',
    'capacity',
    'shardCount',
    'shardCapacity',
    'serviceMs',
    'lockMs',
  ],
  queue: ['queueLimit', 'serviceMs'],
  worker: ['instances', 'capacity', 'serviceMs'],
  replica: [
    'replicaCount',
    'replicationLagMs',
    'readFraction',
    'capacity',
    'serviceMs',
  ],
  shard: ['shardCount', 'shardCapacity', 'hotKeyFraction', 'serviceMs'],
  autoscaler: ['targetUtil', 'minCapacity', 'maxCapacity'],
  region: ['regions', 'activeRegion', 'failoverMs'],
  cdn: ['hitRate', 'instances', 'capacity', 'serviceMs'],
  ratelimiter: ['rateLimitRps', 'burst'],
  breaker: ['errorThreshold', 'windowMs', 'openMs', 'halfOpenProbes'],
  objectstore: ['prefixRps', 'capacity', 'serviceMs'],
  searchindex: [
    'readFraction',
    'indexMs',
    'indexLagMs',
    'instances',
    'capacity',
    'serviceMs',
  ],
  timeseriesdb: [
    'rangeQueryFraction',
    'rangeQueryMs',
    'instances',
    'capacity',
    'serviceMs',
  ],
  graphdb: ['traversalDepth', 'instances', 'capacity', 'serviceMs'],
  coldstorage: ['capacity', 'serviceMs'],
  vectordb: ['indexSizeK', 'recallTarget', 'instances', 'capacity', 'serviceMs'],
  streambroker: ['partitions', 'queueLimit', 'serviceMs'],
  pubsub: ['serviceMs'],
  websocket: ['connectionMs', 'instances', 'capacity', 'serviceMs'],
  apigateway: [
    'rateLimitRps',
    'burst',
    'authFailRate',
    'instances',
    'capacity',
    'serviceMs',
  ],
  sidecar: [
    'outlierAfter',
    'openMs',
    'retries',
    'timeoutMs',
    'instances',
    'capacity',
    'serviceMs',
  ],
  lambda: ['coldStartMs', 'keepWarmMs', 'maxConcurrency', 'serviceMs'],
  cron: ['intervalMs', 'batchSize'],
  bulkhead: ['bulkheadMax', 'bulkheadMode', 'acquireQueueMax', 'acquireTimeoutMs'],
  retryqueue: [
    'retries',
    'timeoutMs',
    'instances',
    'capacity',
    'serviceMs',
    'queueLimit',
  ],
  transcoder: ['renditions', 'instances', 'capacity', 'serviceMs'],
  edgecompute: ['edgeShare', 'cpuMsCap', 'instances', 'capacity', 'serviceMs'],
  writebehind: ['flushDelayMs', 'capacity', 'serviceMs'],
  loadshedder: ['rateLimitRps', 'burst', 'lowPriorityShare', 'priorityReserve'],
};

/**
 * Whether a kind does timed work, so that a Slow fault changes anything.
 * Here, beside the field list it reads, for the canvas menu's Slow row.
 */
// eslint-disable-next-line react/only-export-components
export function slowable(kind: NodeKind): boolean {
  return FIELDS_BY_KIND[kind].includes('serviceMs');
}

/**
 * Kinds that hold no work of their own: they admit or refuse and pass
 * through, so their in-flight and queued counts are structurally zero and
 * must not be printed as if they were live readings.
 */
const GATE_KINDS: ReadonlySet<NodeKind> = new Set<NodeKind>([
  'ratelimiter',
  'breaker',
  'loadshedder',
  'bulkhead',
]);

/** Kinds whose throughput ceiling is capacity x (1000 / serviceMs). */
const HAS_THROUGHPUT_CEILING: ReadonlySet<NodeKind> = new Set<NodeKind>([
  'lb',
  'anycast',
  'service',
  'cache',
  'db',
  'worker',
  // Both serve on the engine's standard slot discipline with a flat mean
  // service time, so capacity x (1000 / serviceMs) is exact for them too.
  'objectstore',
  'coldstorage',
  // Same standard slot discipline: delivery slots for the retry queue,
  // encode slots for the transcoder, PoP slots for edge compute.
  'retryqueue',
  'transcoder',
  'edgecompute',
  // Both run the standard slot discipline too; they were simply missing.
  'apigateway',
  'sidecar',
]);

/**
 * One line on what the kind is for. This is the text that used to sit under
 * every palette row, where it forced the rail to 260px and left it mostly
 * empty. It belongs here, shown only for the one kind actually selected.
 */
const KIND_BLURB: Record<NodeKind, string> = {
  client:
    'Sends requests and waits for each answer. Its timeout decides when a slow reply becomes a failure.',
  lb: 'Spreads requests across its targets. Its own pool and backlog can saturate before theirs do.',
  anycast:
    'One global IP across active-active edge PoPs. Withdraws failed routes after BGP convergence and can scrub L3/L4 attack traffic before origins.',
  service:
    'The workhorse. How many it handles at once, divided by how long each takes, is the ceiling everything else queues behind.',
  cache:
    'Choose a cache policy to model real per-key hits, TTL and write behavior. Cache-aside uses the API-to-database link on misses; read-through uses the cache-to-database link. The API never calls that same database in parallel. Connect exactly one backing Database; other dependencies still run. In Legacy mode: Each cache rolls its own hit chance, independently of the others, rather than treating later caches as filters on earlier misses.',
  db: 'Works on a few requests at once. When they are all busy, the rest wait in line here.',
  queue:
    'A buffer. Depth is the whole story: it absorbs bursts up to the limit, then turns work away.',
  worker:
    'Drains a queue at its own pace. Too few workers and the backlog never recovers.',
  replica:
    'Reads scale with the replica count, but a read can arrive before the last write has propagated. Watch the stale rate as you raise the lag.',
  shard:
    'Splits data across partitions by key, so capacity adds up, until one key gets hot and a single shard has to carry it alone.',
  autoscaler:
    'Watches one node and adds capacity when it runs hot. New capacity takes warmup time to arrive, so load always leads it.',
  region:
    'Sends traffic to one region at a time. If that region dies, failover costs you a full outage window before the next one takes over.',
  cdn: 'An edge cache in front of everything. At a 0.9 hit rate one CDN leaves a tenth of the traffic for the origin, and that chance is rolled independently of every other cache on the path. It is still the cheapest capacity you will ever add.',
  ratelimiter:
    'A token bucket. Refuses excess traffic instantly instead of queueing it, which is what stops a busy system turning into a dead one.',
  breaker:
    'Watches its downstream and stops calling it once it is failing. Cutting the traffic to zero is what gives a struggling dependency room to recover.',
  objectstore:
    'Blob storage. Every request pays a high flat latency, but the pool is wide enough that saturating it takes deliberate effort. Not a database, and that is the point.',
  searchindex:
    'Searches are cheap; writes pay an indexing surcharge and only become searchable after the refresh lag. The stale-search rate is that lag made visible.',
  timeseriesdb:
    'Built to swallow appends by the thousand. A range query costs hundreds of appends, so a few percent of them dominates the store, which is why metrics do not live in your main database.',
  graphdb:
    'Stores relationships. Every extra hop of traversal depth multiplies the edges visited by three, so a friends-of-friends query costs triple and one more hop triples it again.',
  coldstorage:
    'The archive tier: cheap to keep, seconds to read. Fine for a trickle of restores behind a queue, hopeless for anything a user is waiting on.',
  vectordb:
    'Similarity search over embeddings. Cost grows with the log of the corpus and explodes as recall approaches perfect, so the recall slider is a latency slider read backwards.',
  streambroker:
    'A partitioned, replayable log. Producers are acked instantly; each outgoing edge is an independent consumer group whose lag grows when its consumers are slower than the producers. Partition count, not consumer count, caps how fast a group can drain.',
  pubsub:
    'One publish becomes one delivery per subscriber. A slow subscriber sheds at its own node without delaying the others, but the total load is multiplied by the fan-out, whether you noticed or not.',
  websocket:
    'Holds long-lived connections. Capacity is concurrent connections held, not requests per second: at 30 new connections a second held 8 seconds each, 240 slots are simply occupied. Chat systems run out of sockets long before they run out of CPU.',
  apigateway:
    'The front door: authenticates, rate limits, and routes each request to the backend its weights choose. Three components worth of refusals happen here so the backends only ever see traffic worth serving.',
  sidecar:
    'A proxy beside one service. It charges its service time on every single request, and pays you back with retries, a per-attempt deadline, and ejecting the upstream after repeated failures. Put one at every hop and watch the taxes stack; that is a service mesh.',
  lambda:
    'Scales instantly with load, up to its concurrency cap, and there is no queue past it. The catch is the cold start: a request that finds no warm instance pays a large extra latency, so idle periods and bursts are exactly when it is slowest.',
  cron: 'Fires on a schedule and dumps its whole batch at once. The database that handles the steady daytime load falls over at midnight not because traffic grew, but because this arrived all in the same instant.',
  bulkhead:
    'Caps how many calls may be outstanding to the dependency behind it. When that dependency slows down, the pool fills within one round trip and the excess fails fast here, instead of queueing behind a sick service.',
  retryqueue:
    'Acks the sender instantly, delivers downstream itself, and redelivers failures with backoff. Messages that fail every attempt land on the dead letter shelf: counted, not vanished.',
  transcoder:
    'A batch farm: jobs take seconds, so throughput is boxes times jobs-per-box divided by job time. Feed it from a queue, and size it against arrivals, because a structural deficit grows the backlog forever.',
  edgecompute:
    'A small function running in the PoP. The share of requests it can fully answer never touches your origin; the rest pass through. Unlike a CDN hit rate, that share is a property of your code, not your traffic.',
  writebehind:
    'Acknowledges writes from memory and flushes them to the store later. The caller sees a one-millisecond write; the store sees the same load smoothed. Crash it, and every write still in the buffer is lost after being confirmed.',
  loadshedder:
    'A token bucket that refuses by priority: low-priority traffic must leave a reserve untouched, so under saturation it is dropped first while the traffic that matters keeps being admitted. Degradation as a policy, not an accident.',
};

/* ------------------------------------------------------------------ *
 * Field descriptors: label, unit, control shape, bounds.
 *
 * EVERY field carries a `unit`, including sliders. A slider's unit is
 * folded into its `display` string (`120ms`, `45%`, `12/s`) rather than
 * printed twice; the separate `unit` key is what the multi-edit summary
 * and the aria description use, so it is never absent.
 * ------------------------------------------------------------------ */

/**
 * One line of plain English disambiguating a knob whose NAME alone does not
 * carry its meaning.
 *
 * Reserved for genuine ambiguity, not decoration. The test a field has to
 * fail before it earns a hint: could a student who has never read the source
 * confuse this with the field next to it? `shardCount` and `shardCapacity`
 * fail it (one is a number of things, the other a rate per thing, and both
 * read as "how much shard"). `instances` and `capacity` fail it in exactly
 * the same way. `serviceMs` passes -- its label and unit already say
 * everything -- and gets no hint, because a hint on every field is noise that
 * teaches a student to stop reading them.
 */
type FieldHint = string;

interface SliderSpec {
  control: 'slider';
  label: string;
  /** Stated for a11y and the multi-select summary; the display folds it in. */
  unit: string;
  hint?: FieldHint;
  /**
   * Glossary id for the label.
   *
   * DISTINCT FROM `hint`, and the two do different jobs. A hint is field
   * mechanics: what THIS control does to THIS component, and it is reserved
   * for genuine ambiguity between neighbouring fields. A term is the concept
   * behind the field, shared with every other surface that mentions it, and
   * it comes from the glossary so a student meets one definition of
   * "utilisation" rather than three.
   *
   * Left off where the label is already plain English describing itself
   * ("Never scale below", "Fires every"). A trigger there would promise an
   * explanation and then restate the label, which teaches a student that the
   * dotted underline is not worth following.
   */
  term?: string;
  min: number;
  max: number;
  step: number;
  /** Renders the live value shown to the right of the track. */
  display: (v: number) => string;
  /**
   * A hint that depends on the value, for a knob whose effect is a number the
   * student cannot see from the label. Takes the place of `hint`.
   */
  liveHint?: (v: number) => string;
}

interface NumberSpec {
  control: 'number';
  label: string;
  unit: string;
  hint?: FieldHint;
  /** Glossary id for the label. See SliderSpec.term. */
  term?: string;
  min: number;
  max: number;
  step: number;
}

interface ChoiceSpec {
  control: 'choice';
  label: string;
  unit: string;
  hint?: FieldHint;
  /** Glossary id for the label. See SliderSpec.term. */
  term?: string;
  /** The first option is what an absent field means. */
  options: readonly { value: string; label: string }[];
  /** One line on the option chosen. Takes the place of `hint`. */
  liveHint?: (v: string) => ReactNode;
}

type FieldSpec = SliderSpec | NumberSpec | ChoiceSpec;

/**
 * One line per traffic shape. Spike says half, because it is: 90% of the
 * cycle at a tenth of the load and 10% at 4x averages 0.49x.
 */
const TRAFFIC_HINT: Readonly<Record<string, ReactNode>> = {
  steady: 'The same rate the whole time.',
  ramp: 'Climbs from nothing to the full rate over one cycle, then holds.',
  spike: 'Quiet, then 4× for a moment. The average is about half the offered load.',
  diurnal:
    'A quiet night and a busy afternoon, from a quarter of the rate to twice it.',
  bursty: (
    <>
      Same average, but requests come in <Term id="bursty-traffic">clumps</Term>.
    </>
  ),
  herd: (
    <>
      Once a cycle, a <Term id="thundering-herd">herd</Term> of callers piles in on top
      of the normal rate.
    </>
  ),
};

/** Which cycle the client's `trafficPeriodS` measures, per shape. */
const PERIOD_HINT: Readonly<Record<string, string>> = {
  ramp: 'How long the climb to the full rate takes.',
  spike: 'Time from one spike to the next.',
  diurnal: 'One whole simulated day.',
  herd: 'Time from one herd to the next. The first lands one cycle in.',
};

/**
 * The client's shape fields, each shown only for the shapes that read it. A
 * cycle length on steady traffic, or a clump size on a herd, is a knob that
 * does nothing, which teaches a student to stop trusting the panel.
 */
const SHAPE_FIELDS: Partial<Record<Field, ReadonlySet<string>>> = {
  trafficPeriodS: new Set(['ramp', 'spike', 'diurnal', 'herd']),
  burstSize: new Set(['bursty']),
  herdSize: new Set(['herd']),
  herdSpreadMs: new Set(['herd']),
};

/** This kind's fields, less the ones the node's traffic shape does not read. */
function shownFields(
  kind: NodeKind,
  config: NodeConfig,
  operationModelActive = false,
): readonly Field[] {
  const fields =
    kind === 'client' && operationModelActive
      ? [...FIELDS_BY_KIND[kind], 'readFraction' as const]
      : FIELDS_BY_KIND[kind].filter(
          (field) => !operationModelActive || field !== 'readFraction',
        );
  if (kind === 'coldstorage') return fields.filter((field) => field !== 'queueLimit');
  if (kind === 'db' && config.databaseSharding === 1)
    return [
      ...fields.filter(
        (field) => !['capacity', 'instances', 'lockMs', 'readFraction'].includes(field),
      ),
      'shardCount',
      'shardCapacity',
    ];
  if (kind === 'db' && config.postgresProfile)
    return fields.filter(
      (field) =>
        !['serviceMs', 'serviceCv', 'lockMs', 'readFraction', 'instances'].includes(
          field,
        ),
    );
  if (kind === 'cache') {
    const managed = config.cacheReadPolicy && config.cacheReadPolicy !== 'legacy';
    return fields.filter((field) => {
      if (field === 'cacheReadPolicy') return true;
      if (field === 'hitRate') return !managed;
      if (
        [
          'cacheWritePolicy',
          'readFraction',
          'cacheTtlMs',
          'cacheInvalidationMs',
          'timeoutMs',
          'retries',
        ].includes(field)
      )
        return !!managed;
      if (field === 'cacheStaleMs')
        return config.cacheReadPolicy === 'stale-while-revalidate';
      if (field === 'flushDelayMs')
        return !!managed && config.cacheWritePolicy === 'write-back';
      return true;
    });
  }
  if (kind !== 'client') return fields;
  const shape = config.traffic ?? 'steady';
  return fields.filter((f) => SHAPE_FIELDS[f]?.has(shape) ?? true);
}

/** A hint that depends on the rest of the node's config, where one applies. */
function contextHint(field: Field, config: NodeConfig): string | undefined {
  if (field === 'trafficPeriodS') return PERIOD_HINT[config.traffic ?? 'steady'];
  if (field === 'herdSize') {
    const size = config.herdSize ?? DEFAULT_HERD_SIZE;
    if (!(config.rps > 0) || !(size > 0)) return undefined;
    const seconds = size / config.rps;
    const said = seconds < 10 ? seconds.toFixed(1) : formatCount(Math.round(seconds));
    const spreadMs = effectiveHerdSpreadMs(config);
    const when = spreadMs > 0 ? `within ${formatMs(spreadMs)}` : 'in one instant';
    return `That is ${said} seconds of normal traffic arriving ${when}.`;
  }
  return undefined;
}

/**
 * What an absent field means, for the fields no kind's defaultConfig holds.
 * Without these the panel would show 0 for a cycle the engine runs at 60s.
 */
const ABSENT_FIELD: Partial<Record<Field, number>> = {
  cacheTtlMs: DEFAULT_CACHE_TTL_MS,
  cacheInvalidationMs: 0,
  cacheStaleMs: 5000,
  flushDelayMs: 200,
  readFraction: 0.9,
  trafficPeriodS: DEFAULT_TRAFFIC_PERIOD_S,
  burstSize: DEFAULT_BURST_SIZE,
  herdSize: DEFAULT_HERD_SIZE,
  herdSpreadMs: 0,
};

/** A choice field's value, or its first option when absent. */
function readChoice(node: SimNode, field: Field, spec: ChoiceSpec): string {
  const v = node.config[field];
  return typeof v === 'string' && spec.options.some((o) => o.value === v)
    ? v
    : (spec.options[0]?.value ?? '');
}

const FIELD_SPECS: Record<Field, FieldSpec> = {
  cacheReadPolicy: {
    control: 'choice',
    label: 'Cache read policy',
    unit: 'lookup and fallback routing',
    options: [
      { value: 'legacy', label: 'Legacy hit probability' },
      { value: 'cache-aside', label: 'Cache-aside / lazy loading' },
      { value: 'read-through', label: 'Read-through (cache-through)' },
      { value: 'stale-while-revalidate', label: 'Stale-while-revalidate' },
    ],
    hint: 'Managed modes start cold and fill only after successful database reads. Cache-aside falls back on the API link; read-through and background refresh use the cache link. Connect cache to one Database and keep API connected to both.',
  },
  cacheWritePolicy: {
    control: 'choice',
    label: 'Cache write policy',
    unit: 'acknowledgment and consistency',
    options: [
      { value: 'write-through', label: 'Write-through: wait for database' },
      { value: 'write-around', label: 'Write-around: invalidate later' },
      { value: 'write-back', label: 'Write-back / write-behind: buffer' },
    ],
    hint: 'Through waits for the database before updating cache. Around leaves old cache values until invalidation. Back acknowledges memory before flushing: crash the cache to lose unflushed writes.',
  },
  cacheTtlMs: {
    control: 'number',
    label: 'Cache TTL',
    unit: 'milliseconds',
    min: 0,
    max: 120000,
    step: 100,
    hint: 'Age since a successful fill. Zero immediately expires clean entries; stale-while-revalidate may still serve within its stale window. TTL is not a configured hit percentage.',
  },
  cacheInvalidationMs: {
    control: 'number',
    label: 'Invalidation lag',
    unit: 'milliseconds',
    min: 0,
    max: 60000,
    step: 100,
    hint: 'Delay from a committed database write until an older cached version is evicted. Reads in that interval can be measured stale.',
  },
  cacheStaleMs: {
    control: 'number',
    label: 'Stale serving window',
    unit: 'milliseconds',
    min: 0,
    max: 60000,
    step: 100,
    hint: 'After TTL, answer from memory while one real background database read refreshes the key. After this window, block on a miss.',
  },
  rps: {
    control: 'slider',
    term: 'offered',
    label: 'Offered load',
    unit: 'requests per second',
    min: 1,
    max: MAX_OFFERED_RPS,
    step: 1,
    display: (v) => formatRate(v),
  },
  instances: {
    control: 'number',
    term: 'instances',
    label: 'Instances',
    unit: 'running',
    hint: 'How many copies of this component are running. An autoscaler adds and removes these.',
    min: 1,
    max: 512,
    step: 1,
  },
  capacity: {
    control: 'number',
    term: 'capacity',
    label: 'Slots per instance',
    unit: 'at once, on one instance',
    hint: 'How many requests one instance works on at once. Total slots = instances × this.',
    min: 1,
    max: 4096,
    step: 1,
  },
  serviceMs: {
    control: 'slider',
    term: 'service-time',
    label: 'Service time',
    unit: 'milliseconds',
    min: 0.1,
    max: 500,
    step: 0.1,
    display: (v) => formatMs(v),
  },
  serviceCv: {
    control: 'slider',
    term: 'service-cv',
    label: 'How uneven the work is',
    unit: '0 is steady, 1 is very uneven',
    min: 0,
    max: 2,
    step: 0.05,
    display: (v) => (v === 0 ? 'every one the same' : v.toFixed(2)),
  },
  queueLimit: {
    control: 'number',
    term: 'queue-limit',
    label: 'Most that can wait in line',
    unit: 'requests',
    min: 0,
    max: 20000,
    step: 1,
  },
  hitRate: {
    control: 'slider',
    term: 'hit-rate',
    label: 'Hit rate',
    unit: 'percent',
    hint: 'Each cache or CDN rolls this chance on its own. Two at 80% leave about 4% of traffic for whatever is behind them, because the chances multiply.',
    min: 0,
    max: 1,
    step: 0.01,
    display: (v) => formatPct(v),
  },
  errorRate: {
    control: 'slider',
    term: 'error-rate',
    label: 'Random errors',
    unit: 'of requests fail on their own',
    min: 0,
    max: 1,
    step: 0.005,
    display: (v) => formatPct(v),
  },
  timeoutMs: {
    control: 'slider',
    term: 'timeout',
    label: 'Timeout',
    unit: 'milliseconds',
    min: 0,
    max: 5000,
    step: 10,
    display: (v) => (v === 0 ? 'none' : formatMs(v)),
  },
  retries: {
    control: 'number',
    term: 'retry',
    label: 'Retries',
    unit: 'extra tries',
    min: 0,
    max: 10,
    step: 1,
  },
  replicaCount: {
    control: 'number',
    term: 'read-replica',
    label: 'Read replicas',
    unit: 'copies, besides the primary',
    hint: 'Read-only copies behind the primary. They add read capacity only; every write still goes through the one primary.',
    min: 1,
    max: 64,
    step: 1,
  },
  replicationLagMs: {
    control: 'slider',
    term: 'replication-lag',
    label: 'Replication lag',
    unit: 'milliseconds',
    min: 0,
    max: 2000,
    step: 5,
    display: (v) => (v === 0 ? 'synchronous' : formatMs(v)),
  },
  readFraction: {
    control: 'slider',
    term: 'read-fraction',
    label: 'Reads, as a share of traffic',
    unit: 'percent of traffic',
    min: 0,
    max: 1,
    step: 0.01,
    display: (v) => formatPct(v),
  },
  shardCount: {
    control: 'number',
    term: 'shard',
    label: 'Shards',
    unit: 'partitions',
    hint: 'How many partitions the data is split across. A key goes to exactly one of them.',
    min: 1,
    max: 64,
    step: 1,
  },
  shardCapacity: {
    control: 'number',
    term: 'capacity',
    label: 'Slots per shard',
    unit: 'at once, on one shard',
    hint: 'How many requests one partition works on at once. A hot key can only ever use its own shard\u2019s slots.',
    min: 1,
    max: 512,
    step: 1,
  },
  keySkew: {
    control: 'slider',
    term: 'zipf',
    label: 'Key spread',
    unit: 'skew, 0 is even',
    min: 0,
    max: MAX_KEY_SKEW,
    step: 0.1,
    display: (v) => (v <= 0 ? 'even' : `skew ${v.toFixed(1)}`),
    liveHint: (v) =>
      v <= 0
        ? 'Every one of the 64 keys is equally likely, about 1.6% of requests each.'
        : `The hottest of the 64 keys gets ${formatPct(hottestKeyShare(v))} of requests, and a sharded store sends all of them to one partition.`,
  },
  traffic: {
    control: 'choice',
    term: 'traffic-shape',
    label: 'Traffic shape',
    unit: 'how the load arrives over time',
    options: [
      { value: 'steady', label: 'Steady' },
      { value: 'ramp', label: 'Ramp up' },
      { value: 'spike', label: 'Spike' },
      { value: 'diurnal', label: 'Daily cycle' },
      { value: 'bursty', label: 'Bursty' },
      { value: 'herd', label: 'Thundering herd' },
    ],
    liveHint: (v) => TRAFFIC_HINT[v] ?? TRAFFIC_HINT.steady,
  },
  trafficPeriodS: {
    control: 'number',
    label: 'Cycle length',
    unit: 'seconds',
    min: 5,
    max: 3600,
    step: 1,
  },
  burstSize: {
    control: 'slider',
    term: 'bursty-traffic',
    label: 'Average clump',
    unit: 'requests arriving together',
    min: 2,
    max: MAX_BURST_SIZE,
    step: 1,
    display: (v) => `${formatCount(v)} at once`,
    hint: 'Clumps come further apart, so the average rate stays the same.',
  },
  herdSize: {
    control: 'number',
    term: 'thundering-herd',
    label: 'Callers in the herd',
    unit: 'each cycle',
    min: 0,
    max: MAX_HERD_SIZE,
    step: 10,
  },
  herdSpreadMs: {
    control: 'slider',
    term: 'jitter',
    label: 'Spread the herd over',
    unit: 'milliseconds',
    min: 0,
    max: MAX_HERD_SPREAD_MS,
    step: 100,
    display: (v) => (v <= 0 ? 'all at once' : formatMs(v)),
    liveHint: (v) =>
      v <= 0
        ? 'Every caller fires in the same millisecond.'
        : `Each caller first waits a random delay of up to ${formatMs(v)}, so the herd arrives spread out.`,
  },
  hotKeyFraction: {
    control: 'slider',
    term: 'hot-key',
    label: 'Traffic hitting one hot key',
    unit: 'percent onto one shard',
    min: 0,
    max: 1,
    step: 0.01,
    display: (v) => (v === 0 ? 'even' : formatPct(v)),
  },
  targetUtil: {
    control: 'slider',
    term: 'target-util',
    label: 'Keep utilisation near',
    unit: 'percent',
    min: 0.1,
    max: 0.95,
    step: 0.05,
    display: (v) => formatPct(v),
  },
  minCapacity: {
    control: 'number',
    label: 'Never scale below',
    unit: 'at once',
    min: 1,
    max: 512,
    step: 1,
  },
  maxCapacity: {
    control: 'number',
    label: 'Never scale above',
    unit: 'at once',
    min: 1,
    max: 512,
    step: 1,
  },
  cooldownMs: {
    control: 'slider',
    term: 'autoscaler',
    label: 'Wait between changes',
    unit: 'milliseconds',
    min: 0,
    max: 30000,
    step: 250,
    display: (v) => formatMs(v),
  },
  scaleStepPct: {
    control: 'slider',
    label: 'Change capacity by',
    unit: 'percent of capacity',
    min: 0.05,
    max: 1,
    step: 0.05,
    display: (v) => formatPct(v),
  },
  warmupMs: {
    control: 'slider',
    term: 'warmup',
    label: 'New capacity takes',
    unit: 'milliseconds',
    min: 0,
    max: 60000,
    step: 500,
    display: (v) => (v === 0 ? 'instant' : formatMs(v)),
  },
  regions: {
    control: 'number',
    term: 'region',
    label: 'Regions',
    unit: 'regions',
    hint: 'How many regions exist in total. Only one of them serves traffic at a time; which one is a separate number, below.',
    min: 1,
    max: 8,
    step: 1,
  },
  activeRegion: {
    control: 'number',
    term: 'region',
    label: 'Serving from region',
    unit: 'number',
    hint: 'Which region is serving right now, not how many exist. Change it to move service without crashing anything.',
    min: 0,
    max: 7,
    step: 1,
  },
  failoverMs: {
    control: 'slider',
    term: 'region',
    label: 'Failover takes',
    unit: 'milliseconds',
    hint: 'How long requests fail while traffic moves to the next region. Nothing is served in that window, however many healthy regions are left.',
    min: 0,
    max: 60000,
    step: 500,
    display: (v) => (v === 0 ? 'instant' : formatMs(v)),
  },
  rateLimitRps: {
    control: 'slider',
    term: 'rate-limiter',
    label: 'Rate limit',
    unit: 'requests per second',
    min: 0,
    max: 2000,
    step: 5,
    display: (v) => (v === 0 ? 'unlimited' : formatRate(Math.round(v))),
  },
  burst: {
    control: 'number',
    term: 'burst',
    label: 'Burst allowance',
    unit: 'requests',
    min: 1,
    max: 5000,
    step: 1,
  },
  errorThreshold: {
    control: 'slider',
    term: 'breaker',
    label: 'Trip when errors reach',
    unit: 'percent',
    min: 0,
    max: 1,
    step: 0.05,
    display: (v) => formatPct(v),
  },
  windowMs: {
    control: 'slider',
    label: 'Measured over',
    unit: 'milliseconds',
    min: 200,
    max: 30000,
    step: 100,
    display: (v) => formatMs(v),
  },
  openMs: {
    control: 'slider',
    term: 'breaker',
    label: 'Stay open for',
    unit: 'milliseconds',
    min: 100,
    max: 60000,
    step: 100,
    display: (v) => formatMs(v),
  },
  halfOpenProbes: {
    control: 'number',
    term: 'breaker',
    label: 'Test requests before closing',
    unit: 'requests',
    min: 1,
    max: 50,
    step: 1,
  },
  indexMs: {
    control: 'slider',
    label: 'Indexing cost per write',
    unit: 'extra milliseconds per write',
    hint: 'Extra time a write pays to update the index. Searches never pay it.',
    min: 0,
    max: 500,
    step: 5,
    display: (v) => (v === 0 ? 'free' : `+${formatMs(v)}`),
  },
  indexLagMs: {
    control: 'slider',
    term: 'stale-search',
    label: 'Searchable after',
    unit: 'milliseconds after a write commits',
    hint: 'How long before a new write shows up in searches. This is the refresh interval; searches inside it read the old index.',
    min: 0,
    max: 10000,
    step: 100,
    display: (v) => (v === 0 ? 'instantly' : formatMs(v)),
  },
  rangeQueryFraction: {
    control: 'slider',
    term: 'range-query',
    label: 'Traffic that is range queries',
    unit: 'percent of traffic',
    min: 0,
    max: 1,
    step: 0.01,
    display: (v) => (v === 0 ? 'appends only' : formatPct(v)),
  },
  rangeQueryMs: {
    control: 'slider',
    term: 'range-query',
    label: 'Range query costs',
    unit: 'extra milliseconds per range query',
    hint: 'Extra time a range query pays to scan and aggregate. Appends never pay it.',
    min: 0,
    max: 2000,
    step: 10,
    display: (v) => (v === 0 ? 'free' : `+${formatMs(v)}`),
  },
  traversalDepth: {
    control: 'number',
    term: 'traversal-depth',
    label: 'Traversal depth',
    unit: 'hops',
    hint: 'How many hops each query walks. Every extra hop multiplies the work by about 3, so depth 3 costs 9× depth 1.',
    min: 1,
    max: 6,
    step: 1,
  },
  indexSizeK: {
    control: 'slider',
    label: 'Index size',
    unit: 'thousands of vectors',
    min: 1,
    max: 100000,
    step: 1,
    display: (v) =>
      v >= 1000
        ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}M vectors`
        : `${Math.round(v)}K vectors`,
  },
  recallTarget: {
    control: 'slider',
    term: 'recall',
    label: 'Recall target',
    unit: 'fraction of true neighbours found',
    hint: 'How close to perfect the search must be. Cost scales with 1 / (1 - recall): the last percent costs more than everything before it.',
    min: 0.5,
    max: 0.99,
    step: 0.01,
    display: (v) => formatPct(v),
  },
  partitions: {
    control: 'number',
    term: 'partitions',
    label: 'Partitions',
    unit: 'partitions',
    hint: 'The most one consumer group can work on in parallel. A message lands in one partition by key, and a group takes one message per partition at a time.',
    min: 1,
    max: 64,
    step: 1,
  },
  connectionMs: {
    control: 'slider',
    term: 'connection-slot',
    label: 'Connection lifetime',
    unit: 'milliseconds held',
    hint: 'How long each accepted connection occupies a slot. Held connections settle at rate × lifetime, which is the number that fills up.',
    min: 500,
    max: 120000,
    step: 500,
    display: (v) => formatMs(v),
  },
  authFailRate: {
    control: 'slider',
    label: 'Failing auth',
    unit: 'percent of requests',
    min: 0,
    max: 0.5,
    step: 0.005,
    display: (v) => formatPct(v),
  },
  outlierAfter: {
    control: 'number',
    label: 'Eject after',
    unit: 'consecutive failures',
    hint: 'Failures in a row before the proxy stops calling it for a while. Simpler than the breaker on purpose; this is how sidecar outlier detection works.',
    min: 1,
    max: 50,
    step: 1,
  },
  coldStartMs: {
    control: 'slider',
    term: 'cold-start',
    label: 'Cold start costs',
    unit: 'extra milliseconds',
    min: 0,
    max: 5000,
    step: 25,
    display: (v) => (v === 0 ? 'free' : formatMs(v)),
  },
  keepWarmMs: {
    control: 'slider',
    term: 'cold-start',
    label: 'Instances stay warm',
    unit: 'milliseconds after finishing',
    hint: 'How long a finished instance waits, warm, before the platform reclaims it. Shorter keep-warm means more cold starts on the next burst.',
    min: 0,
    max: 60000,
    step: 500,
    display: (v) => (v === 0 ? 'reclaim at once' : formatMs(v)),
  },
  maxConcurrency: {
    control: 'number',
    term: 'capacity',
    label: 'Slots, at most',
    unit: 'across every instance (the platform limit)',
    hint: 'Past it requests are refused at once; a lambda has no line to wait in.',
    min: 1,
    max: 1000,
    step: 1,
  },
  intervalMs: {
    control: 'slider',
    label: 'Fires every',
    unit: 'milliseconds',
    min: 1000,
    max: 120000,
    step: 1000,
    display: (v) => formatMs(v),
  },
  batchSize: {
    control: 'number',
    label: 'Requests per firing',
    unit: 'per outgoing edge, at once',
    min: 1,
    max: 2000,
    step: 1,
  },
  bulkheadMax: {
    control: 'number',
    term: 'bulkhead',
    label: 'Calls in flight, at most',
    unit: 'to the dependency behind it',
    hint: 'The size of the pool. Roughly this divided by the dependency\u2019s latency in seconds is the most it admits each second.',
    min: 1,
    max: 512,
    step: 1,
  },
  bulkheadMode: {
    control: 'choice',
    label: 'When the pool is full',
    unit: 'admission behavior',
    hint: 'Reject fails immediately. Wait holds a request until a connection opens, or its acquire timeout expires.',
    options: [
      { value: 'reject', label: 'Reject' },
      { value: 'wait', label: 'Wait' },
    ],
  },
  acquireQueueMax: {
    control: 'number',
    label: 'Waiting acquires, at most',
    unit: 'requests',
    min: 0,
    max: 10000,
    step: 1,
  },
  acquireTimeoutMs: {
    control: 'slider',
    label: 'Acquire timeout',
    unit: 'milliseconds',
    min: 0,
    max: 30000,
    step: 50,
    display: (v) => formatMs(v),
  },
  flushDelayMs: {
    control: 'slider',
    term: 'dirty-write',
    label: 'Writes sit dirty for',
    unit: 'milliseconds',
    hint: 'Time between the ack and the flush landing. Everything inside this window is lost if the node crashes.',
    min: 0,
    max: 10000,
    step: 50,
    display: (v) => (v === 0 ? 'instant flush' : formatMs(v)),
  },
  edgeShare: {
    control: 'slider',
    term: 'edgecompute',
    label: 'Answered at the edge',
    unit: 'percent of requests',
    min: 0,
    max: 1,
    step: 0.01,
    display: (v) => formatPct(v),
  },
  lowPriorityShare: {
    control: 'slider',
    term: 'loadshedder',
    label: 'Low-priority traffic',
    unit: 'percent of traffic',
    hint: 'Derived from the request key, so the same caller is always the same priority. If a client skews its keys, its busiest caller sits in one tier and this share drifts.',
    min: 0,
    max: 1,
    step: 0.01,
    display: (v) => formatPct(v),
  },
  priorityReserve: {
    control: 'slider',
    term: 'loadshedder',
    label: 'Reserved for high priority',
    unit: 'percent of the bucket',
    hint: 'Low-priority requests must leave this share of tokens untouched. That is why they are cut first.',
    min: 0,
    max: 0.9,
    step: 0.05,
    display: (v) => formatPct(v),
  },
  lockMs: {
    control: 'slider',
    term: 'lock-contention',
    label: 'Lock wait per concurrent write',
    unit: 'milliseconds each',
    hint: 'Each write waits this long for every write already in progress. Adding instances does not shorten this wait.',
    min: 0,
    max: 100,
    step: 1,
    display: (v) => (v === 0 ? 'no contention' : formatMs(v)),
  },
  prefixRps: {
    control: 'slider',
    term: 'prefix-ceiling',
    label: 'Ceiling per key prefix',
    unit: 'requests per second, each prefix',
    hint: 'Keys map onto 8 prefixes. Evenly spread traffic sustains 8× this; a hot prefix gets exactly 1× and then slowdowns, however idle the pool is.',
    min: 0,
    max: 1000,
    step: 10,
    display: (v) => (v === 0 ? 'no limit' : `${v}/s`),
  },
  renditions: {
    control: 'number',
    term: 'rendition',
    label: 'Renditions per job',
    unit: 'output files, per finished job',
    hint: 'The quality ladder. Storage behind the farm sees this many uploads per job, so its write load is this times the job rate.',
    min: 1,
    max: 12,
    step: 1,
  },
  cpuMsCap: {
    control: 'slider',
    term: 'cpu-budget',
    label: 'CPU budget per request',
    unit: 'milliseconds of execution',
    hint: 'A request that runs past this is killed at the edge and sent to the origin anyway. Heavier edge code blows the budget more often.',
    min: 0,
    max: 50,
    step: 0.5,
    display: (v) => (v === 0 ? 'no budget' : formatMs(v)),
  },
};

/* ------------------------------------------------------------------ *
 * Per-kind overrides of a shared field's wording.
 *
 * A field id is shared machinery; what it MEANS can differ by kind, and the
 * label must say what the engine will actually do with the number. The
 * shared `capacity` spec reads "How many requests ONE machine handles at a
 * time", which is flatly wrong on a websocket gateway (a slot there is a
 * HELD CONNECTION) and on a write-behind cache (the buffer is memory, not
 * threads). Same for the autoscaler's bounds, whose unit is INSTANCES since
 * the instance-model revision, and the broker's queueLimit, which is the
 * log's RETENTION. Only wording is overridden here, never bounds or control
 * shape, so the engine-facing semantics of the field cannot fork.
 * ------------------------------------------------------------------ */

const KIND_FIELD_OVERRIDES: Partial<
  Record<NodeKind, Partial<Record<Field, Partial<FieldSpec>>>>
> = {
  service: {
    instances: {
      label: 'Instances',
      unit: 'Pod replicas · modeled pools',
      hint: 'How many modeled Pod replicas are running. Changes take effect immediately; these are concurrency pools, not scheduled Kubernetes Pods.',
    },
    capacity: {
      unit: 'slots per modeled Pod replica',
    },
  },
  worker: {
    instances: {
      label: 'Instances',
      unit: 'VM instances · modeled pools',
      hint: 'How many modeled VM instances are running. Changes take effect immediately; these are concurrency pools, not real VM provisioning.',
    },
    capacity: {
      unit: 'slots per modeled VM instance',
    },
  },
  websocket: {
    capacity: {
      // Overrides the shared `capacity` term too: a slot here is a held
      // connection, and pointing this at the generic capacity entry would
      // explain the wrong idea to the one kind that most needs the right one.
      term: 'connection-slot',
      label: 'Connections per instance',
      unit: 'held at once, on one machine',
      hint: 'A slot here is a held connection, not a request in service. Held connections settle at connect rate × lifetime, which is the number that fills up.',
    },
  },
  writebehind: {
    capacity: {
      term: 'dirty-write',
      label: 'Dirty writes held',
      unit: 'buffered at once',
      hint: 'The buffer is memory: how many acknowledged writes may sit dirty at once. It is not a thread count.',
    },
  },
  streambroker: {
    queueLimit: {
      term: 'retention',
      label: 'Retention',
      unit: 'messages kept, per partition',
      hint: 'How far back the log keeps messages. A consumer group that falls further behind than this skips ahead, and the skipped messages are lost to it.',
    },
  },
  autoscaler: {
    minCapacity: { unit: 'instances' },
    maxCapacity: { unit: 'instances' },
    scaleStepPct: { label: 'Change the fleet by', unit: 'percent of instances' },
  },
};

/** The spec actually rendered for `field` on a node of `kind`. */
function specFor(kind: NodeKind, field: Field): FieldSpec {
  const base = FIELD_SPECS[field];
  const patch = KIND_FIELD_OVERRIDES[kind]?.[field];
  return patch ? ({ ...base, ...patch } as FieldSpec) : base;
}

/**
 * Grouping WITHIN a kind's field list.
 *
 * A replica shows seven knobs. Three are about replication and four are
 * the ordinary server knobs underneath it, and reading them as one flat
 * list of seven is what makes a panel feel like a form. The order of
 * FIELDS_BY_KIND is preserved inside each group, and a group with no
 * fields for this kind is not rendered — so this never introduces a knob
 * a kind does not have, which is the invariant that matters.
 */
const FIELD_GROUPS: { title: string; fields: ReadonlySet<Field> }[] = [
  {
    // The knob that teaches this kind's lesson goes first, alone.
    title: 'What it does',
    fields: new Set<Field>([
      'rps',
      'traffic',
      'trafficPeriodS',
      'burstSize',
      'herdSize',
      'herdSpreadMs',
      'keySkew',
      'hitRate',
      'cacheReadPolicy',
      'cacheWritePolicy',
      'cacheTtlMs',
      'cacheInvalidationMs',
      'cacheStaleMs',
      'replicaCount',
      'replicationLagMs',
      'readFraction',
      'shardCount',
      'shardCapacity',
      'hotKeyFraction',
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
      'cpuMsCap',
      'prefixRps',
      'renditions',
      'lowPriorityShare',
      'priorityReserve',
    ]),
  },
  {
    title: 'How much it can handle',
    fields: new Set<Field>([
      'instances',
      'capacity',
      'serviceMs',
      'serviceCv',
      'queueLimit',
      'lockMs',
    ]),
  },
  {
    title: 'When things go wrong',
    fields: new Set<Field>(['errorRate', 'timeoutMs', 'retries']),
  },
];

/* ------------------------------------------------------------------ *
 * Controls
 * ------------------------------------------------------------------ */

/**
 * Fraction of a slider's travel that is filled, as a CSS percentage.
 *
 * The shared .slider primitive paints its WebKit fill from a `--fill-pct`
 * custom property, because WebKit exposes no equivalent of Firefox's
 * ::-moz-range-progress. Nothing was setting it, so on Chrome every slider
 * in the app rendered an empty trough no matter where its thumb sat.
 *
 * The range is guarded: a spec whose min equals its max would divide by
 * zero, and a non-finite value would reach CSS as `NaN%` and paint nothing.
 */
function fillPct(value: number, min: number, max: number): string {
  const span = max - min;
  if (!Number.isFinite(span) || span <= 0) return '0%';
  const v = Number.isFinite(value) ? value : min;
  const t = (v - min) / span;
  return `${Math.max(0, Math.min(1, t)) * 100}%`;
}

/**
 * Why a field is fixed during a challenge, in the terms of what it stands
 * for. A client stands for the people sending requests, so its fields are
 * theirs; everywhere else the fixed fields describe the work.
 */
function lockNoteFor(kind: NodeKind): string {
  return kind === 'client'
    ? 'Fixed for this challenge: it is how the people sending requests behave, not part of your design.'
    : 'Fixed for this challenge: it describes the work, not your design.';
}

function SliderRow({
  spec,
  value,
  mixed,
  locked,
  onChange,
}: {
  spec: SliderSpec;
  value: number;
  /** True when a multi-selection disagrees on this field. */
  mixed?: boolean;
  /**
   * Held still by a challenge, with the sentence saying why. Shown, and shown
   * to be fixed, never hidden.
   */
  locked?: string;
  onChange: (v: number) => void;
}) {
  const id = useId();
  return (
    <div className={locked ? 'ins-field is-locked' : 'ins-field'}>
      <div className="ins-field-head">
        <label className="row-k" htmlFor={id}>
          {spec.term ? <Term id={spec.term}>{spec.label}</Term> : spec.label}
        </label>
        <span className={mixed ? 'row-v ins-mixed' : 'row-v'}>
          {mixed ? 'mixed' : spec.display(value)}
        </span>
      </div>
      <input
        id={id}
        className="slider"
        type="range"
        min={spec.min}
        max={spec.max}
        step={spec.step}
        value={value}
        /* A mixed selection has no single position to fill to, so the
           track is left empty rather than showing one node's value as if
           it were shared. */
        style={
          {
            '--fill-pct': mixed ? '0%' : fillPct(value, spec.min, spec.max),
          } as React.CSSProperties
        }
        aria-describedby={`${id}-u`}
        aria-valuetext={mixed ? 'mixed' : spec.display(value)}
        disabled={locked !== undefined}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
      />
      <span id={`${id}-u`} className="sr-only">
        {spec.unit}
      </span>
      {locked ? (
        <p className="ins-hint">{locked}</p>
      ) : spec.liveHint && !mixed ? (
        <HintLine text={spec.liveHint(value)} about={spec.label} />
      ) : spec.hint ? (
        <HintLine text={spec.hint} about={spec.label} />
      ) : null}
    </div>
  );
}

/** Pixels of horizontal drag on a label per step of its value. */
const SCRUB_PX_PER_STEP = 4;
/** Movement before a press on a label counts as a scrub, not a click. */
const SCRUB_THRESHOLD_PX = 3;

function NumberRow({
  spec,
  value,
  mixed,
  locked,
  hint = spec.hint,
  onChange,
}: {
  spec: NumberSpec;
  value: number;
  mixed?: boolean;
  /** Held still by a challenge. See SliderRow. */
  locked?: string;
  /** Replaces the spec's hint where the line depends on other fields. */
  hint?: string;
  onChange: (v: number) => void;
}) {
  const id = useId();
  /** Text as typed while the field is focused; null when at rest. */
  const [draft, setDraft] = useState<string | null>(null);
  /** The committed value when focus arrived, so Escape can revert to it. */
  const atFocusRef = useRef(value);
  /** A press on the label that may become a drag. */
  const scrubRef = useRef<{
    pointer: number;
    x: number;
    y: number;
    start: number;
    last: number;
    active: boolean;
  } | null>(null);
  /** Set by a finished scrub so the click it ends in does not focus the box. */
  const scrubbedRef = useRef(false);
  const disabled = locked !== undefined;
  const clamp = (v: number) => Math.min(spec.max, Math.max(spec.min, Math.round(v)));
  const nudge = (dir: 1 | -1, big: boolean) => {
    setDraft(null);
    const next = clamp(value + dir * spec.step * (big ? 10 : 1));
    if (next !== value) onChange(next);
  };
  const label = spec.term ? <Term id={spec.term}>{spec.label}</Term> : spec.label;
  return (
    <div
      className={
        (hint || locked ? 'ins-field-row ins-field-row--hinted' : 'ins-field-row') +
        (locked ? ' is-locked' : '')
      }
    >
      {/*
        The label scrubs: press and drag sideways to walk the value, Shift for
        ten steps at a time, the way design tools do. A press that does not
        move is still a click, so the label still focuses its box; a vertical
        drag is left to the panel's own scroll.
      */}
      <label
        className={disabled ? 'row-k' : 'row-k ins-scrub'}
        htmlFor={id}
        onPointerDown={(e) => {
          if (disabled || e.button !== 0) return;
          scrubRef.current = {
            pointer: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            start: value,
            last: value,
            active: false,
          };
        }}
        onPointerMove={(e) => {
          const s = scrubRef.current;
          if (!s || s.pointer !== e.pointerId) return;
          const dx = e.clientX - s.x;
          if (!s.active) {
            if (Math.abs(e.clientY - s.y) > SCRUB_THRESHOLD_PX * 2) {
              scrubRef.current = null;
              return;
            }
            if (Math.abs(dx) < SCRUB_THRESHOLD_PX) return;
            s.active = true;
            setDraft(null);
            closeTooltip();
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // A pointer the browser has already released; the scrub still
              // follows moves that reach the label.
            }
          }
          const steps = Math.trunc(dx / SCRUB_PX_PER_STEP);
          const next = clamp(s.start + steps * spec.step * (e.shiftKey ? 10 : 1));
          if (next !== s.last) {
            s.last = next;
            onChange(next);
          }
        }}
        onPointerUp={() => {
          if (scrubRef.current?.active) scrubbedRef.current = true;
          scrubRef.current = null;
        }}
        onPointerCancel={() => {
          scrubRef.current = null;
        }}
        onClickCapture={(e) => {
          if (!scrubbedRef.current) return;
          scrubbedRef.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {label}
      </label>
      <span className="ins-number-wrap">
        <span className="ins-stepper" data-disabled={disabled || undefined}>
          {/* Out of the tab order: the box itself steps on ArrowUp and
              ArrowDown, so the buttons are for pointers and fingers. */}
          <button
            type="button"
            className="ins-step"
            tabIndex={-1}
            aria-label={`Decrease ${spec.label}`}
            disabled={disabled || value <= spec.min}
            onClick={(e) => nudge(-1, e.shiftKey)}
          >
            <Minus size={14} strokeWidth={2} aria-hidden="true" />
          </button>
          {/*
            A DRAFT rides over the committed value while the field is focused.
            Committing the clamped parse of every keystroke corrupted edits in
            progress: Ctrl+A then "-5" saw the intermediate "" parse to 0,
            clamp to the minimum, re-render into the field, and the following
            "5" append to it — the student typed -5 and got 15. The draft lets
            the box hold any partial text; only text that parses commits (still
            clamped, still live), and blur or Enter squares the box back with
            the committed value. Escape discards the draft outright.
          */}
          <input
            id={id}
            className="ins-number"
            type="number"
            min={spec.min}
            max={spec.max}
            step={spec.step}
            value={draft ?? value}
            placeholder={mixed ? 'mixed' : undefined}
            data-mixed={mixed || undefined}
            disabled={disabled}
            onChange={(e) => {
              const text = e.currentTarget.value;
              setDraft(text);
              if (text.trim() === '') return;
              const raw = Number(text);
              if (!Number.isFinite(raw)) return;
              onChange(clamp(raw));
            }}
            onFocus={() => {
              atFocusRef.current = value;
            }}
            onBlur={() => setDraft(null)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                nudge(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey);
              } else if (e.key === 'PageUp' || e.key === 'PageDown') {
                e.preventDefault();
                nudge(e.key === 'PageUp' ? 1 : -1, true);
              } else if (e.key === 'Enter') {
                setDraft(null);
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                // Same contract as the canvas rename: Escape means "as it was
                // when I started", not "keep whatever half-edit went through".
                onChange(atFocusRef.current);
                setDraft(null);
                e.currentTarget.blur();
              }
            }}
          />
          <button
            type="button"
            className="ins-step"
            tabIndex={-1}
            aria-label={`Increase ${spec.label}`}
            disabled={disabled || value >= spec.max}
            onClick={(e) => nudge(1, e.shiftKey)}
          >
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
          </button>
        </span>
        <span className="label ins-unit">{spec.unit}</span>
      </span>
      {locked ? (
        <p className="ins-hint">{locked}</p>
      ) : hint ? (
        <HintLine text={hint} about={spec.label} />
      ) : null}
    </div>
  );
}

/** The select's value while a multi-selection disagrees. No option uses it. */
const MIXED_CHOICE = '';

function ChoiceRow({
  spec,
  value,
  mixed,
  locked,
  onChange,
}: {
  spec: ChoiceSpec;
  value: string;
  /** True when a multi-selection disagrees on this field. */
  mixed?: boolean;
  /** Held still by a challenge. See SliderRow. */
  locked?: string;
  onChange: (v: string) => void;
}) {
  const id = useId();
  return (
    <div className={locked ? 'ins-field-row is-locked' : 'ins-field-row'}>
      <label className="row-k" htmlFor={id}>
        {spec.term ? <Term id={spec.term}>{spec.label}</Term> : spec.label}
      </label>
      <select
        id={id}
        className="ins-number"
        value={mixed ? MIXED_CHOICE : value}
        data-mixed={mixed || undefined}
        disabled={locked !== undefined}
        onChange={(e) => onChange(e.currentTarget.value)}
      >
        {/* Shown, not choosable: picking a real option is what unmixes it. */}
        {mixed ? (
          <option value={MIXED_CHOICE} disabled>
            mixed
          </option>
        ) : null}
        {spec.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {locked ? (
        <p className="ins-hint">{locked}</p>
      ) : spec.liveHint && !mixed ? (
        <HintLine text={spec.liveHint(value)} about={spec.label} />
      ) : spec.hint ? (
        <HintLine text={spec.hint} about={spec.label} />
      ) : null}
    </div>
  );
}

/**
 * One live readout. `tone` is a health class or undefined — at 'ok' the value
 * stays neutral, so a healthy panel carries no colour at all and --warn /
 * --danger keep their meaning for when they do appear.
 */
function StatRow({
  label,
  term,
  value,
  tone,
}: {
  label: string;
  /**
   * Glossary id, where the row names a concept rather than describing itself.
   *
   * Most rows here were deliberately written as plain English ("Being handled
   * now", "Booting now") and need no explanation; those pass nothing and
   * render exactly as before. The ones that carry a term a student could not
   * guess -- p99, goodput, backlog, hit rate -- point at the glossary instead
   * of repeating a definition locally.
   */
  term?: string;
  value: string;
  tone?: string;
}) {
  return (
    <div className="ins-stat">
      <span className="row-k">{term ? <Term id={term}>{label}</Term> : label}</span>
      <span className={tone ? `row-v ${tone}` : 'row-v'}>{value}</span>
    </div>
  );
}

/**
 * A ratio rendered as a multiple: `3.8x`, `0.6x`, `<0.1x`.
 *
 * Rule 1 applies here as it does to every other readout: a node running at
 * twenty times its ceiling has a headroom of 0.05, and `0.0x` would say it has
 * none to spare when what it actually has is a deficit. Below the display step
 * it degrades to a bound rather than to zero.
 */
function formatMultiple(v: number): string {
  if (!Number.isFinite(v) || v < 0) return NA;
  if (v === 0) return '0×';
  if (v < 0.1) return '<0.1×';
  if (v < 10) return `${v.toFixed(1).replace(/\.0$/, '')}×`;
  return `${formatCount(v)}×`;
}

/**
 * An on or off setting. Off removes the field rather than writing 0, so a
 * design that never turned it on shares and saves exactly as before.
 */
function ToggleRow({
  label,
  hint,
  checked,
  locked,
  onChange,
  about,
}: {
  label: ReactNode;
  hint: string;
  checked: boolean;
  /** Held still by a challenge. See SliderRow. */
  locked?: string;
  onChange: (on: boolean) => void;
  /** Names the setting for the info mark, since `label` may hold markup. */
  about?: string;
}) {
  const hintId = useId();
  return (
    <div className={locked ? 'ins-field-row is-locked' : 'ins-field-row'}>
      <div className="ins-toggle-line">
        <label className="ins-toggle">
          <input
            type="checkbox"
            checked={checked}
            disabled={locked !== undefined}
            aria-describedby={hintId}
            onChange={(e) => onChange(e.currentTarget.checked)}
          />
          <span>{label}</span>
        </label>
        {!locked && (
          <InfoTip
            id={hintId}
            label={`More about ${about ?? 'this setting'}`}
            text={hint}
          />
        )}
      </div>
      {locked && (
        <p id={hintId} className="ins-hint">
          {locked}
        </p>
      )}
    </div>
  );
}

/**
 * What this kind of part is, in the glossary's beginner words, with the way
 * into its full entry. One quiet line: the student who knows what a cache is
 * reads past it, the one who does not has the answer under the name.
 */
function KindWhat({ kind }: { kind: NodeKind }) {
  const id = KIND_TERM[kind];
  const what = GLOSSARY_BY_ID.get(id)?.intro?.what;
  const noteId = useId();
  if (!what) {
    return (
      <p className="ins-blurb">
        <Term id={id}>{KIND_NAME[kind]}</Term>. {KIND_BLURB[kind]}
      </p>
    );
  }
  /* The plain sentence is what a beginner needs; how the simulator models
     the kind sits behind the info mark, so the panel opens on one line. */
  return (
    <p className="ins-what">
      {what}{' '}
      <span className="ins-more">
        <button
          type="button"
          className="ins-learn"
          aria-label={`Learn more about ${KIND_NAME[kind]}`}
          onClick={() => openGlossaryEntry(id)}
        >
          Learn more
        </button>{' '}
        <button
          type="button"
          className="ins-more-btn"
          aria-label={`How ${KIND_NAME[kind]} behaves here`}
          aria-describedby={noteId}
        >
          <Info size={14} strokeWidth={2} aria-hidden="true" />
        </button>
        <span id={noteId} role="tooltip" className="ins-more-pop">
          {KIND_BLURB[kind]}
        </span>
      </span>
    </p>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="ins-section">
      <h2 className="label ins-section-title">{title}</h2>
      {children}
    </section>
  );
}

/**
 * A utilisation meter. Length is the primary channel and colour the
 * secondary one, so the reading survives both a colourblind student and a
 * greyscale screenshot. Width is clamped into 0..1 before it reaches CSS,
 * so an oversubscribed node pins the bar at full rather than overflowing
 * its track.
 */
function Meter({
  value,
  tone,
  label = 'Utilisation',
}: {
  value: number;
  tone?: string;
  /** What the bar measures, for the accessible name. */
  label?: string;
}) {
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
  const pct = Math.min(1, safe) * 100;
  return (
    <div
      className={tone ? `ins-meter ${tone}` : 'ins-meter'}
      role="img"
      aria-label={`${label} ${formatPct(value)}`}
    >
      <div className="ins-meter-fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

/**
 * The headline meter, per kind.
 *
 * "How busy it is" driven by `utilization` rendered a permanent 0% on every
 * kind that serves no requests (rate limiter, breaker, load shedder,
 * bulkhead, pub/sub, stream broker, cron, region, autoscaler, queue): the
 * engine hardwires their utilisation to zero, so the one meter at the top of
 * the panel was a dead gauge on ten kinds, including several mid-catastrophe.
 * Each kind now meters the quantity that genuinely fills up for it, or shows
 * nothing when its own panel below carries the reading.
 */
function VitalsMeter({
  kind,
  stats,
  cfg,
}: {
  kind: NodeKind;
  stats: NodeStats;
  cfg: NodeConfig;
}) {
  switch (kind) {
    // Their own panels below carry the honest reading; a utilisation bar
    // here would be a second gauge pinned at zero.
    case 'client':
    case 'queue':
    case 'cron':
    case 'autoscaler':
    case 'region':
    case 'pubsub':
    case 'breaker':
      return null;

    // Token-bucket kinds: the bucket is the thing that drains.
    case 'ratelimiter':
    case 'loadshedder':
    case 'apigateway': {
      const burst = cfg.burst ?? cfg.rateLimitRps ?? 1;
      const tokens = Math.max(0, stats.tokens ?? 0);
      const fill = burst > 0 ? Math.min(1, tokens / burst) : 0;
      const tone = toneClass(healthOfLoad(1 - fill));
      return (
        <div className="ins-util">
          <div className="ins-util-head">
            <span className="label">
              <Term id="rate-limiter">Tokens left</Term>
            </span>
            <span className={tone ? `num num-md ${tone}` : 'num num-md'}>
              {formatCount(tokens)} / {formatCount(burst)}
            </span>
          </div>
          <Meter value={fill} tone={tone} label="Tokens left" />
        </div>
      );
    }

    case 'bulkhead': {
      const limit = stats.bulkheadLimit ?? 0;
      const used = stats.bulkheadInFlight ?? 0;
      const fill = limit > 0 ? Math.min(1, used / limit) : 0;
      const rejecting = (stats.bulkheadRejectedRate ?? 0) > 0;
      const timingOut = (stats.bulkheadAcquireTimeoutRate ?? 0) > 0;
      const tone = rejecting || timingOut ? 'is-danger' : toneClass(healthOfLoad(fill));
      return (
        <div className="ins-util">
          <div className="ins-util-head">
            <span className="label">
              <Term id="bulkhead">Pool in use</Term>
            </span>
            <span className={tone ? `num num-md ${tone}` : 'num num-md'}>
              {formatCount(used)} / {formatCount(limit)}
            </span>
          </div>
          <Meter value={fill} tone={tone} label="Pool in use" />
        </div>
      );
    }

    case 'streambroker': {
      const lag = stats.consumerLag ?? 0;
      const retention = stats.queueLimit > 0 ? stats.queueLimit : 1;
      const fill = Math.min(1, lag / retention);
      const losing = (stats.retentionDropRate ?? 0) > 0;
      const tone = losing ? 'is-danger' : toneClass(healthOfLoad(fill));
      return (
        <div className="ins-util">
          <div className="ins-util-head">
            <span className="label">
              <Term id="consumer-lag">Worst lag vs retention</Term>
            </span>
            <span className={tone ? `num num-md ${tone}` : 'num num-md'}>
              {formatCount(lag)} / {formatCount(retention)}
            </span>
          </div>
          <Meter value={fill} tone={tone} label="Consumer lag" />
        </div>
      );
    }

    case 'websocket': {
      const max = stats.maxConnections ?? 0;
      const open = stats.connectionsOpen ?? 0;
      const fill = max > 0 ? Math.min(1, open / max) : 0;
      const refusing = (stats.connectionRejectRate ?? 0) > 0;
      const tone = refusing ? 'is-danger' : toneClass(healthOfLoad(fill));
      return (
        <div className="ins-util">
          <div className="ins-util-head">
            <span className="label">
              <Term id="connection-slot">Connections held</Term>
            </span>
            <span className={tone ? `num num-md ${tone}` : 'num num-md'}>
              {formatCount(open)} / {formatCount(max)}
            </span>
          </div>
          <Meter value={fill} tone={tone} label="Connections held" />
        </div>
      );
    }

    default: {
      const util = stats.utilization;
      const tone = toneClass(healthOfLoad(util));
      return (
        <div className="ins-util">
          <div className="ins-util-head">
            <span className="label">
              <Term id="utilisation">How busy it is</Term>
            </span>
            <span className={tone ? `num num-md ${tone}` : 'num num-md'}>
              {formatPct(util)}
            </span>
          </div>
          <Meter value={Math.max(0, Math.min(1, util))} tone={tone} />
        </div>
      );
    }
  }
}

/**
 * The words on the node's box, each with its glossary definition.
 *
 * The box is SVG text and cannot carry a <Term>, so "34 WAITING" on the
 * canvas had no explanation anywhere a student would look. The same labels
 * `readoutFor` prints are listed here, so they always match the box, and the
 * definition is plain text rather than a hover, so it reads on a phone too.
 */
function BoxKey({
  kind,
  stats,
  cfg,
}: {
  kind: NodeKind;
  stats: NodeStats;
  cfg: NodeConfig;
}) {
  const r = readoutFor(kind, stats, cfg);
  const rows: { label: string; id: string; short: string }[] = [];
  for (const label of [r.primary.label, r.a.label, r.b.label]) {
    if (!label || rows.some((row) => row.label === label)) continue;
    const id = readoutTermFor(kind, label);
    const entry = id ? GLOSSARY_BY_ID.get(id) : undefined;
    if (id && entry) rows.push({ label, id, short: entry.short });
  }
  if (rows.length === 0) return null;
  return (
    <div className="ins-box-key">
      <p className="label">On the diagram</p>
      <dl>
        {rows.map((row) => (
          <div key={row.label} className="ins-box-key-row">
            <dt>
              <Term id={row.id} bare>
                {row.label}
              </Term>
            </dt>
            <dd>{row.short}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/**
 * The cron, narrated. Its generic stats are hardwired zeros (it serves
 * nothing, ever), so the panel states the schedule instead: when it fires
 * next, how big the burst will be, and what it has emitted so far.
 */
function CronPanel({ stats }: { stats: NodeStats }) {
  return (
    <Section title="What it is doing">
      <div className="ins-stats">
        <StatRow label="Next firing in" value={formatMs(stats.nextFireInMs)} />
        <StatRow label="Requests per firing" value={formatCount(stats.burstSize)} />
        <StatRow label="Sent since start" value={formatCount(stats.batchEmitted)} />
      </div>
      <p className="ins-hint">
        Between firings it does nothing at all. The whole batch lands downstream in the
        same instant, which is exactly what makes it dangerous.
      </p>
    </Section>
  );
}

/**
 * The failover switch, narrated: which region serves, how many are healthy,
 * and, mid-failover, how long the dark window has left. Previously the panel
 * showed a permanent 0% meter through a total outage.
 */
function RegionPanel({ stats }: { stats: NodeStats }) {
  const total = stats.regionsTotal ?? 1;
  const healthy = stats.regionsHealthy ?? total;
  const dark = stats.failingOver === true;
  return (
    <Section title="What it is doing">
      <div className="ins-stats">
        <StatRow
          label="Serving from"
          value={dark ? 'nowhere' : `region ${stats.activeRegion ?? 0}`}
          tone={dark ? 'is-danger' : undefined}
        />
        <StatRow
          label="Regions healthy"
          value={`${formatCount(healthy)} of ${formatCount(total)}`}
          tone={healthy === 0 ? 'is-danger' : healthy < total ? 'is-warn' : undefined}
        />
        {dark && (
          <StatRow
            label="Traffic resumes in"
            value={formatMs(stats.failoverRemainingMs)}
            tone="is-danger"
          />
        )}
      </div>
      {dark && (
        <p className="ins-hint is-danger">
          Mid-failover: every request arriving right now fails. This window is what
          failover costs, and it is never free.
        </p>
      )}
    </Section>
  );
}

/**
 * Host-owned readouts use only the nested typed control snapshots. A retry
 * budget is configuration, since the engine has no separate retry-rate counter.
 */
export function OwnedLiveStats({
  stats,
  config,
}: {
  stats: NodeStats;
  config: NodeConfig;
}) {
  const controls = stats.hostControls;
  if (!controls) return null;
  const names: Partial<Record<HostControlKey, string>> = {
    circuitBreaker: 'Circuit breaker',
    rateLimiter: 'Rate limiting',
    loadShedder: 'Load shedding',
    apiGateway: 'Gateway',
    bulkhead: 'Bulkheads',
    sidecar: 'Sidecar proxy',
  };
  return (
    <>
      {controls.autoscaler?.enabled && (
        <Section title="Autoscaling · live">
          <p className="ins-hint">
            Watched metric: {controls.autoscaler.watchedMetric ?? 'cpu'} ·{' '}
            {controls.autoscaler.scalePhase === 'observing'
              ? 'Observing'
              : controls.autoscaler.scalePhase === 'warming'
                ? 'Warming'
                : controls.autoscaler.scalePhase === 'cooldown'
                  ? 'Cooldown'
                  : controls.autoscaler.scalePhase === 'steady'
                    ? 'Steady'
                    : 'No observation yet'}
            {controls.autoscaler.scalePhase !== 'steady' &&
              controls.autoscaler.phaseRemainingMs !== undefined &&
              ` · ${(controls.autoscaler.phaseRemainingMs / 1000).toFixed(1)}s remaining`}
          </p>
          <div className="ins-stats">
            <StatRow
              label="Watched CPU utilization / target"
              value={`${formatPct(controls.autoscaler.watchedUtil)} / ${formatPct(controls.autoscaler.setpoint)}`}
            />
            {controls.autoscaler.watchedMetric !== 'cpu' &&
              controls.autoscaler.watchedMetric !== undefined && (
                <StatRow
                  label="Watched memory utilization (smoothed, 500 ms) / target"
                  value={`${formatPct(controls.autoscaler.watchedMemoryUtil)} / ${formatPct(controls.autoscaler.memorySetpoint)}`}
                />
              )}
            <StatRow
              label="Instances running / target"
              value={`${formatCount(controls.autoscaler.watchedInstances)} / ${formatCount(controls.autoscaler.targetInstances)}`}
            />
            <StatRow
              label="Warming instances"
              value={formatCount(controls.autoscaler.pendingInstances)}
            />
          </div>
          {controls.autoscaler.memoryUnconfigured && (
            <p className="ins-hint is-warn">
              Memory metric has no configured memory limit. Set a per-instance memory
              limit to observe memory pressure.
            </p>
          )}
          {controls.autoscaler.memoryBaselineLimited && (
            <p className="ins-hint is-warn">
              Baseline memory is above the target. Adding instances cannot reduce
              per-instance baseline memory.
            </p>
          )}
          <p className="ins-hint">
            CPU measures active work; slots parked waiting on dependencies can exhaust
            concurrency while CPU stays low. Targets and phases are controller
            observations, not inferred from utilization.
          </p>
        </Section>
      )}
      {(Object.keys(names) as HostControlKey[]).map((key) => {
        const s = controls[key];
        if (!s?.enabled) return null;
        return (
          <Section key={key} title={`${names[key]} · live`}>
            <p className="ins-hint">{HOST_CONTROL_SCOPES[key]}</p>
            {key === 'circuitBreaker' && s.breakerState === 'open' && (
              <p className="ins-hint">
                The error window resets when the circuit trips. Refusals are not
                downstream errors.
              </p>
            )}
            <div className="ins-stats">
              {(key === 'circuitBreaker' || key === 'sidecar') && (
                <>
                  <StatRow
                    label={key === 'sidecar' ? 'Outlier circuit' : 'Circuit state'}
                    value={s.breakerState ?? NA}
                    tone={
                      s.breakerState === 'open'
                        ? 'is-danger'
                        : s.breakerState === 'half-open'
                          ? 'is-warn'
                          : undefined
                    }
                  />
                  {key === 'circuitBreaker' && (
                    <StatRow
                      label="Downstream errors, windowed"
                      value={formatPct(s.breakerErrorRate)}
                    />
                  )}
                  <StatRow
                    label="Circuit refusals"
                    value={formatRate(s.rejectedRate)}
                  />
                  <StatRow
                    label={key === 'sidecar' ? 'Times ejected' : 'Times tripped'}
                    value={formatCount(s.breakerTrips)}
                  />
                  {key === 'sidecar' && (
                    <>
                      <StatRow
                        label="Consecutive outlier failures"
                        value={formatCount(s.consecutiveFails)}
                      />
                      <StatRow
                        label="Upstream failures"
                        value={formatRate(s.upstreamFailRate)}
                      />
                      <StatRow
                        label="Dependency retry budget"
                        value={formatCount(
                          config.hostControls?.sidecar?.config.retries,
                        )}
                      />
                      <p className="ins-hint">
                        Retry budget is configured; retry attempts are not separately
                        measured. Upstream failures are observed attempts.
                      </p>
                    </>
                  )}
                </>
              )}
              {(key === 'rateLimiter' ||
                key === 'loadShedder' ||
                key === 'apiGateway') && (
                <>
                  <StatRow label="Admitted" value={formatRate(s.admittedRate)} />
                  {key !== 'loadShedder' && (
                    <StatRow label="Throttled" value={formatRate(s.throttledRate)} />
                  )}
                  {key === 'loadShedder' && (
                    <>
                      <StatRow
                        label="Best-effort shed"
                        value={formatRate(s.lowSheddedRate)}
                      />
                      <StatRow
                        label="Priority shed"
                        value={formatRate(s.highSheddedRate)}
                      />
                    </>
                  )}
                  {key === 'apiGateway' && (
                    <StatRow
                      label="Authentication failures"
                      value={formatRate(s.authRejectRate)}
                    />
                  )}
                </>
              )}
              {key === 'bulkhead' && (
                <>
                  <StatRow
                    label="Dependency groups in use"
                    value={`${formatCount(s.bulkheadInFlight)} of ${formatCount(s.bulkheadLimit)}`}
                  />
                  <StatRow
                    label="Pool rejections"
                    value={formatRate(s.bulkheadRejectedRate)}
                  />
                  <StatRow
                    label="Waiting dependency groups"
                    value={formatCount(s.bulkheadWaiting)}
                  />
                  <StatRow
                    label="Acquire timeouts"
                    value={formatRate(s.bulkheadAcquireTimeoutRate)}
                  />
                </>
              )}
            </div>
          </Section>
        );
      })}
    </>
  );
}

function KindStatRows({
  kind,
  config,
  stats,
  cacheOrigin,
}: {
  kind: NodeKind;
  config: NodeConfig;
  stats: NodeStats;
  cacheOrigin?: CacheOriginInfo;
}) {
  switch (kind) {
    case 'cache':
      return (
        <>
          <StatRow
            label="Hit rate right now"
            term="hit-rate"
            value={formatPct(stats.hitRate)}
          />
          {config.cacheReadPolicy && config.cacheReadPolicy !== 'legacy' ? (
            <>
              <StatRow label="Read hits" value={formatRate(stats.cacheHitRate)} />
              <StatRow label="Read misses" value={formatRate(stats.cacheMissRate)} />
              <StatRow label="Stale hits" value={formatRate(stats.cacheStaleRate)} />
              <StatRow
                label="Dirty buffered reads"
                value={formatRate(stats.cacheDirtyReadRate)}
              />
              <StatRow
                label="Fresh among read hits"
                value={
                  stats.cacheFreshFraction === undefined
                    ? 'no hits yet'
                    : formatPct(stats.cacheFreshFraction)
                }
              />
              <StatRow label="Cached keys" value={String(stats.cacheEntries ?? 0)} />
              <StatRow
                label="Oldest version lag"
                value={formatMs(stats.cacheLagMs ?? 0)}
              />
              <StatRow
                label="Background refreshes"
                value={formatRate(stats.cacheRefreshRate)}
              />
              <StatRow
                label="Failed refreshes"
                value={formatRate(stats.cacheRefreshFailedRate)}
              />
              <StatRow
                label="Dirty buffered writes"
                value={String(stats.cacheDirtyWrites ?? 0)}
              />
              <StatRow
                label="Oldest dirty write"
                value={formatMs(stats.cacheOldestDirtyMs ?? 0)}
              />
              <StatRow label="Database flushes" value={formatRate(stats.flushedRate)} />
              <StatRow label="Failed flushes" value={formatRate(stats.flushFailRate)} />
              {cacheOrigin?.eligible === 0 ? (
                <p className="ins-empty">
                  No unique eligible backing Database route in the current topology.
                  Connect cache to one Database; cache-aside can also use its API's
                  direct Database link.
                </p>
              ) : cacheOrigin ? (
                <p className="ins-empty">
                  Eligible backing Database: {cacheOrigin.names.join(', ')}.
                  {cacheOrigin.unavailable > 0 &&
                    ' Some caller routes cannot resolve a unique origin.'}
                  {stats.cacheOriginConnected === false &&
                    ' No runtime origin is currently recorded; topology eligibility is not a measured request.'}
                </p>
              ) : stats.cacheOriginConnected === false ? (
                <p className="ins-empty">
                  No runtime origin is currently recorded. Topology eligibility has not
                  been checked.
                </p>
              ) : null}
              <p className="ins-empty">
                Freshness compares actual simulated versions across 64 keys, excluding
                dirty buffered reads. Lag is time since the first observed newer
                database commit for the oldest retained stale key. Dirty writes are
                acknowledged but not durable. Rates use the rolling measurement window.
              </p>
            </>
          ) : null}
        </>
      );

    case 'cdn':
      return (
        <>
          <StatRow
            label="Hit rate right now"
            term="hit-rate"
            value={formatPct(stats.hitRate)}
          />
          <StatRow
            label="Fetched from origin"
            value={formatRate(stats.originFetchRate)}
          />
        </>
      );

    case 'ratelimiter':
      return (
        <>
          <StatRow label="Admitted" value={formatRate(stats.admittedRate)} />
          <StatRow
            label="Refused (rate limit)"
            term="throttled"
            value={formatRate(stats.throttledRate)}
            tone={(stats.throttledRate ?? 0) > 0 ? 'is-warn' : undefined}
          />
        </>
      );

    case 'breaker': {
      const state = stats.breakerState ?? 'closed';
      return (
        <>
          <StatRow
            label="Circuit"
            term="breaker"
            value={
              state === 'open'
                ? 'OPEN, failing fast'
                : state === 'half-open'
                  ? 'probing'
                  : 'closed'
            }
            tone={
              state === 'open'
                ? 'is-danger'
                : state === 'half-open'
                  ? 'is-warn'
                  : undefined
            }
          />
          <StatRow
            label="Downstream errors, windowed"
            value={formatPct(stats.breakerErrorRate)}
            tone={toneClass(healthOfErr(stats.breakerErrorRate))}
          />
          {state === 'open' && (
            <StatRow label="Probes again in" value={formatMs(stats.openRemainingMs)} />
          )}
          <StatRow
            label="Refused (circuit open)"
            value={formatRate(stats.rejectedRate)}
            tone={(stats.rejectedRate ?? 0) > 0 ? 'is-danger' : undefined}
          />
          <StatRow
            label="Times tripped"
            term="breaker"
            value={formatCount(stats.breakerTrips)}
          />
        </>
      );
    }

    case 'sidecar': {
      const state = stats.breakerState ?? 'closed';
      return (
        <>
          <StatRow
            label="Upstream"
            value={
              state === 'open'
                ? 'EJECTED'
                : state === 'half-open'
                  ? 'probing'
                  : 'proxying'
            }
            tone={
              state === 'open'
                ? 'is-danger'
                : state === 'half-open'
                  ? 'is-warn'
                  : undefined
            }
          />
          <StatRow
            label="Upstream failures"
            value={formatRate(stats.upstreamFailRate)}
          />
          <StatRow
            label="Consecutive failures"
            value={formatCount(stats.consecutiveFails)}
            tone={(stats.consecutiveFails ?? 0) > 0 ? 'is-warn' : undefined}
          />
          <StatRow
            label="Refused (circuit open)"
            value={formatRate(stats.rejectedRate)}
            tone={(stats.rejectedRate ?? 0) > 0 ? 'is-danger' : undefined}
          />
          <StatRow
            label="Times ejected"
            term="outlier-ejection"
            value={formatCount(stats.breakerTrips)}
          />
        </>
      );
    }

    case 'websocket':
      return (
        <>
          <StatRow label="New connections" value={formatRate(stats.connectRate)} />
          <StatRow
            label="Connections refused"
            term="conn-refused"
            value={formatRate(stats.connectionRejectRate)}
            tone={(stats.connectionRejectRate ?? 0) > 0 ? 'is-danger' : undefined}
          />
        </>
      );

    case 'lambda':
      return (
        <>
          <StatRow
            label="Cold starts"
            term="cold-start"
            value={formatPct(stats.coldStartRate)}
            tone={(stats.coldStartRate ?? 0) > 0.5 ? 'is-warn' : undefined}
          />
          <StatRow label="Running now" value={formatCount(stats.runningNow)} />
          <StatRow label="Warm and idle" value={formatCount(stats.warmIdle)} />
          <StatRow
            label="Refused (at the cap)"
            value={formatRate(stats.throttledRate)}
            tone={(stats.throttledRate ?? 0) > 0 ? 'is-danger' : undefined}
          />
        </>
      );

    case 'streambroker':
      return (
        <>
          <StatRow
            label="Worst group lag"
            term="consumer-lag"
            value={formatCount(stats.consumerLag)}
          />
          <StatRow label="Delivering" value={formatRate(stats.deliveryRate)} />
          <StatRow
            label="Lost to retention"
            term="retention"
            value={formatRate(stats.retentionDropRate)}
            tone={(stats.retentionDropRate ?? 0) > 0 ? 'is-danger' : undefined}
          />
        </>
      );

    case 'pubsub':
      return (
        <>
          <StatRow
            label="Subscribers"
            term="fan-out"
            value={formatCount(stats.fanout)}
          />
          <StatRow label="Delivering" value={formatRate(stats.deliveryRate)} />
        </>
      );

    case 'anycast':
      return (
        <>
          <StatRow label="Healthy edge PoPs" value={formatCount(stats.healthyPops)} />
          {stats.routesTotal !== undefined && (
            <>
              <StatRow
                label="Downstream origins active"
                value={`${stats.routesActive ?? 0}/${stats.routesTotal}`}
              />
              <StatRow
                label="Routes converging"
                value={formatCount(stats.routesConverging ?? 0)}
                tone={(stats.routesConverging ?? 0) > 0 ? 'is-warn' : undefined}
              />
              <StatRow
                label="Routes withdrawn"
                value={formatCount(
                  Math.max(0, stats.routesTotal - (stats.routesActive ?? 0)),
                )}
              />
            </>
          )}
          <StatRow label="Scrubbed (DDoS)" value={formatRate(stats.filteredRate)} />
          <StatRow label="Forwarded" value={formatRate(stats.forwardedRate)} />
        </>
      );

    case 'lb':
      return config.lbCategory ? (
        <>
          <StatRow
            label="Category"
            value={
              config.lbCategory === 'dns'
                ? 'DNS / GSLB'
                : config.lbCategory.toUpperCase()
            }
          />
          {config.lbCategory !== 'dns' && (
            <StatRow
              label={
                config.lbCategory === 'l4'
                  ? 'Filtered (IP/DDoS)'
                  : 'Filtered (Header/WAF)'
              }
              value={formatRate(stats.filteredRate)}
            />
          )}
          <StatRow label="Rate-limited" value={formatRate(stats.throttledRate)} />
          <StatRow label="Forwarded" value={formatRate(stats.forwardedRate)} />
        </>
      ) : null;

    case 'apigateway':
      return (
        <>
          <StatRow label="Admitted" value={formatRate(stats.admittedRate)} />
          <StatRow
            label="Refused (rate limit)"
            term="throttled"
            value={formatRate(stats.throttledRate)}
            tone={(stats.throttledRate ?? 0) > 0 ? 'is-warn' : undefined}
          />
          <StatRow
            label="Refused (bad auth)"
            term="unauthorized"
            value={formatRate(stats.authRejectRate)}
            tone={(stats.authRejectRate ?? 0) > 0 ? 'is-warn' : undefined}
          />
        </>
      );

    case 'db':
      return (
        <>
          <StatRow label="Reads" value={formatRate(stats.readRate)} />
          <StatRow label="Writes" value={formatRate(stats.writeRate)} />
          {config.databaseSharding !== 1 && config.postgresProfile === undefined && (
            <StatRow
              label="Lock wait per write"
              term="lock-contention"
              value={formatMs(stats.lockWaitMs)}
              tone={
                (stats.lockWaitMs ?? 0) > 2 * Math.max(1, stats.p50)
                  ? 'is-danger'
                  : (stats.lockWaitMs ?? 0) > 0.5 * Math.max(1, stats.p50)
                    ? 'is-warn'
                    : undefined
              }
            />
          )}
        </>
      );

    case 'objectstore':
      return (
        <StatRow
          label="Slowdowns, hot prefix"
          term="prefix-ceiling"
          value={formatRate(stats.slowdownRate)}
          tone={(stats.slowdownRate ?? 0) > 0 ? 'is-danger' : undefined}
        />
      );

    case 'coldstorage':
      return (
        <>
          <StatRow label="Restore jobs running" value={formatCount(stats.inFlight)} />
          <StatRow
            label="Refused (quota full)"
            term="throttled"
            value={formatRate(stats.throttledRate)}
            tone={(stats.throttledRate ?? 0) > 0 ? 'is-danger' : undefined}
          />
        </>
      );

    case 'transcoder':
      return (
        <StatRow
          label="Renditions out"
          term="rendition"
          value={formatRate(stats.outputRate)}
        />
      );

    case 'searchindex':
      return (
        <>
          <StatRow
            label="Stale searches"
            term="stale-search"
            value={formatPct(stats.staleSearchRate)}
            tone={(stats.staleSearchRate ?? 0) > 0.2 ? 'is-warn' : undefined}
          />
          <StatRow label="Searches" value={formatRate(stats.searchRate)} />
          <StatRow label="Index writes" value={formatRate(stats.indexWriteRate)} />
        </>
      );

    case 'timeseriesdb':
      return (
        <>
          <StatRow label="Appends" value={formatRate(stats.appendRate)} />
          <StatRow
            label="Range queries"
            term="range-query"
            value={formatRate(stats.rangeQueryRate)}
          />
        </>
      );

    case 'graphdb':
      return (
        <StatRow
          label="Cost per traversal, measured"
          term="traversal-depth"
          value={formatMs(stats.traversalCostMs)}
        />
      );

    case 'vectordb':
      return (
        <StatRow
          label="Cost per query, measured"
          term="recall"
          value={formatMs(stats.queryCostMs)}
        />
      );

    case 'bulkhead':
      return (
        <>
          <StatRow
            label="Pool in use"
            value={`${formatCount(stats.bulkheadInFlight ?? 0)} of ${formatCount(stats.bulkheadLimit ?? 0)}`}
          />
          <StatRow
            label="Refused (pool full)"
            term="bulkhead-full"
            value={formatRate(stats.bulkheadRejectedRate)}
            tone={(stats.bulkheadRejectedRate ?? 0) > 0 ? 'is-danger' : undefined}
          />
          {config.bulkheadMode === 'wait' && (
            <>
              <StatRow
                label="Waiting to acquire"
                value={formatCount(stats.bulkheadWaiting ?? 0)}
              />
              <StatRow
                label="Last acquire wait, measured"
                value={
                  stats.bulkheadAcquireLatencyMs === undefined
                    ? NA
                    : formatMs(stats.bulkheadAcquireLatencyMs)
                }
              />
              <StatRow
                label="Acquire timeouts"
                value={formatRate(stats.bulkheadAcquireTimeoutRate)}
                tone={
                  (stats.bulkheadAcquireTimeoutRate ?? 0) > 0 ? 'is-danger' : undefined
                }
              />
            </>
          )}
        </>
      );

    case 'retryqueue':
      return (
        <>
          <StatRow label="Delivered" value={formatRate(stats.deliveredRate)} />
          <StatRow
            label="Redelivering"
            value={formatRate(stats.redeliveryRate)}
            tone={(stats.redeliveryRate ?? 0) > 0 ? 'is-warn' : undefined}
          />
          <StatRow
            label="Dead-lettering"
            value={formatRate(stats.deadLetterRate)}
            tone={(stats.deadLetterRate ?? 0) > 0 ? 'is-danger' : undefined}
          />
          <StatRow
            label="Dead letters, total"
            term="dead-letter"
            value={formatCount(stats.deadLetters)}
            tone={(stats.deadLetters ?? 0) > 0 ? 'is-warn' : undefined}
          />
        </>
      );

    case 'writebehind':
      return (
        <>
          <StatRow
            label="Dirty writes held"
            term="dirty-write"
            value={formatCount(stats.dirtyWrites)}
          />
          <StatRow label="Flushing" value={formatRate(stats.flushedRate)} />
          <StatRow
            label="Flushes failing"
            value={formatRate(stats.flushFailRate)}
            tone={(stats.flushFailRate ?? 0) > 0 ? 'is-danger' : undefined}
          />
        </>
      );

    case 'edgecompute':
      return (
        <>
          <StatRow
            label="Answered at the edge"
            value={formatRate(stats.edgeHandledRate)}
          />
          <StatRow
            label="Passed to origin"
            value={formatRate(stats.passedThroughRate)}
          />
          <StatRow
            label="Killed by the CPU budget"
            term="cpu-budget"
            value={formatRate(stats.cpuExceededRate)}
            tone={(stats.cpuExceededRate ?? 0) > 0 ? 'is-warn' : undefined}
          />
        </>
      );

    case 'loadshedder':
      return (
        <>
          <StatRow
            label="High priority admitted"
            value={formatRate(stats.highAdmittedRate)}
          />
          <StatRow
            label="Low priority admitted"
            value={formatRate(stats.lowAdmittedRate)}
          />
          <StatRow
            label="Low priority cut"
            term="deprioritized"
            value={formatRate(stats.lowSheddedRate)}
            tone={(stats.lowSheddedRate ?? 0) > 0 ? 'is-warn' : undefined}
          />
          <StatRow
            label="High priority cut"
            value={formatRate(stats.highSheddedRate)}
            tone={(stats.highSheddedRate ?? 0) > 0 ? 'is-danger' : undefined}
          />
        </>
      );

    default:
      return null;
  }
}

/* ------------------------------------------------------------------ *
 * Multi-selection helpers
 * ------------------------------------------------------------------ */

/** Read a config field, falling back to the kind's own default. */
function readField(node: SimNode, field: Field): number {
  const v = node.config[field];
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const d = defaultConfig(node.kind)[field];
  return typeof d === 'number' && Number.isFinite(d) ? d : (ABSENT_FIELD[field] ?? 0);
}

/**
 * The common value of `field` across every node, or null when they
 * disagree. Null is what drives the `mixed` display — a multi-edit must
 * never invent a value that no selected node actually holds.
 */
function commonValue(nodes: readonly SimNode[], field: Field): number | null {
  if (nodes.length === 0) return null;
  const first = readField(nodes[0]!, field);
  for (let i = 1; i < nodes.length; i += 1) {
    if (readField(nodes[i]!, field) !== first) return null;
  }
  return first;
}

function fieldValue(node: SimNode, field: Field): string {
  const spec = specFor(node.kind, field);
  if (spec.control === 'choice') {
    const value = readChoice(node, field, spec);
    return spec.options.find((option) => option.value === value)?.label ?? value;
  }
  const value = readField(node, field);
  return spec.control === 'slider'
    ? spec.display(value)
    : `${value}${spec.unit ? ` ${spec.unit}` : ''}`;
}

function needsIndicator(node: SimNode, field: Field): boolean {
  const baseline = { ...node, config: defaultConfig(node.kind) };
  const spec = specFor(node.kind, field);
  const changed =
    spec.control === 'choice'
      ? readChoice(node, field, spec) !== readChoice(baseline, field, spec)
      : readField(node, field) !== readField(baseline, field);
  if (changed) return true;
  const value = readField(node, field);
  // These settings affect failure handling even at an incumbent default.
  return (
    (['errorRate', 'timeoutMs', 'retries'].includes(field) && value > 0) ||
    (field === 'queueLimit' && value === 0)
  );
}

function FieldList({
  nodes,
  fields,
  locked,
  onChange,
  stats,
  topology,
}: {
  nodes: readonly SimNode[];
  fields: readonly Field[];
  locked: readonly string[];
  onChange: (patch: Partial<NodeConfig>) => void;
  stats?: NodeStats | null;
  topology?: Topology;
}) {
  const node = nodes[0]!;
  const connected = topology?.nodes.find(
    (source) =>
      source.kind === 'autoscaler' &&
      topology.edges.some((edge) => edge.from === source.id && edge.to === node.id),
  );
  const auto = node.config.hostControls?.autoscaler?.enabled
    ? node.config.hostControls.autoscaler.config
    : connected?.config;
  const autoscaled = Boolean(auto || stats?.hostControls?.autoscaler?.enabled);
  const renderField = (field: Field) => {
    const base = specFor(node.kind, field);
    const spec =
      field === 'instances' && autoscaled
        ? {
            ...base,
            label: 'Starting instances',
            hint: 'Autoscaling enabled. This saved baseline is restored by Reset; manual changes take effect immediately.',
          }
        : base;
    const shared = commonValue(nodes, field);
    const value = shared ?? readField(node, field);
    const note = locked.includes(field) ? lockNoteFor(node.kind) : undefined;
    const control =
      spec.control === 'slider' ? (
        <SliderRow
          key={field}
          spec={spec}
          value={value}
          mixed={shared === null}
          locked={note}
          onChange={(v) => onChange({ [field]: v })}
        />
      ) : spec.control === 'choice' ? (
        <ChoiceRow
          key={field}
          spec={spec}
          value={readChoice(node, field, spec)}
          mixed={nodes.some(
            (n) => readChoice(n, field, spec) !== readChoice(node, field, spec),
          )}
          locked={note}
          onChange={(v) => onChange({ [field]: v })}
        />
      ) : (
        <NumberRow
          key={field}
          spec={spec}
          value={value}
          mixed={shared === null}
          locked={note}
          hint={
            nodes.length === 1
              ? (contextHint(field, node.config) ?? spec.hint)
              : spec.hint
          }
          onChange={(v) => onChange({ [field]: v })}
        />
      );
    if (field !== 'instances' || !autoscaled || nodes.length !== 1) return control;
    const live = stats?.instances ?? node.config.instances;
    const unit =
      node.kind === 'service'
        ? 'Pod replicas'
        : node.kind === 'worker'
          ? 'VM instances'
          : 'instances';
    return (
      <div key={field} className="ins-instance-setting">
        {control}
        <p className="ins-hint ins-live-instances" role="status">
          <strong>
            Running now: {formatCount(live)} {unit}
          </strong>{' '}
          {live === node.config.instances
            ? `(matches starting count; autoscaling active${auto ? `, min ${auto.minCapacity} - max ${auto.maxCapacity}` : ''})`
            : `(autoscaled from starting count ${formatCount(node.config.instances)}; Reset restores ${formatCount(node.config.instances)})`}
        </p>
      </div>
    );
  };
  if (fields.length === 0) return null;
  return <div className="ins-fields">{fields.map(renderField)}</div>;
}

function AdvancedIndicators({
  nodes,
  secondary,
  locked,
  extraBadges = [],
}: {
  nodes: readonly SimNode[];
  secondary: readonly Field[];
  locked: readonly string[];
  extraBadges?: readonly string[];
}) {
  const node = nodes[0]!;
  const indicators = secondary.filter(
    (field) => locked.includes(field) || nodes.some((n) => needsIndicator(n, field)),
  );
  return (
    <>
      {extraBadges.map((badge) => (
        <span className="ins-advanced-indicator" key={badge}>
          {badge}
        </span>
      ))}
      {indicators.map((field) => {
        const spec = specFor(node.kind, field);
        const values = [...new Set(nodes.map((n) => fieldValue(n, field)))];
        const hint =
          values.length > 1
            ? spec.hint
            : spec.control === 'slider'
              ? (spec.liveHint?.(readField(node, field)) ?? spec.hint)
              : spec.control === 'choice'
                ? (spec.liveHint?.(readChoice(node, field, spec)) ?? spec.hint)
                : (contextHint(field, node.config) ?? spec.hint);
        return (
          <span className="ins-advanced-indicator" key={field}>
            {spec.label}:{' '}
            {values.length === 1 ? values[0] : `mixed (${values.join('; ')})`}.{' '}
            {locked.includes(field) ? lockNoteFor(node.kind) : 'Active setting.'}
            {field === 'queueLimit' &&
              nodes.some((n) => readField(n, field) === 0) && (
                <> No waiting buffer: arrivals beyond available slots are refused.</>
              )}
            {hint && <> {hint}</>}
          </span>
        );
      })}
    </>
  );
}

/** Compact live status strip pinned beneath the header so health stays visible across tabs. */
function HealthStrip({
  node,
  stats,
  faults,
  bottleneck,
}: {
  node: SimNode;
  stats: NodeStats;
  faults?: InspectorFaults;
  bottleneck: boolean;
}) {
  const cfg = node.config;
  let label = 'Busy';
  let value = formatPct(stats.utilization);
  let fill: number | null = Math.max(0, Math.min(1, stats.utilization));
  let tone = toneClass(healthOfLoad(stats.utilization));

  switch (node.kind) {
    case 'client': {
      label = 'Finishing';
      value = `${formatRate(stats.throughput)} · p99 ${formatMs(stats.p99)}`;
      fill = null;
      tone = toneClass(healthOfErr(stats.errorRate)) ?? toneClass(healthOfLatency(stats.p99));
      break;
    }
    case 'queue': {
      const limit = stats.queueLimit > 0 ? stats.queueLimit : 1;
      const depth = stats.queued;
      label = 'Backlog';
      value = `${formatCount(depth)} / ${formatCount(limit)}`;
      fill = Math.min(1, depth / limit);
      tone = stats.shedRate > 0 ? 'is-danger' : toneClass(healthOfLoad(fill));
      break;
    }
    case 'ratelimiter':
    case 'loadshedder':
    case 'apigateway': {
      const burst = cfg.burst ?? cfg.rateLimitRps ?? 1;
      const tokens = Math.max(0, stats.tokens ?? 0);
      label = 'Tokens';
      value = `${formatCount(tokens)} / ${formatCount(burst)}`;
      fill = burst > 0 ? Math.min(1, tokens / burst) : 0;
      tone = toneClass(healthOfLoad(1 - fill));
      break;
    }
    case 'websocket': {
      const max = stats.maxConnections ?? 0;
      const open = stats.connectionsOpen ?? 0;
      label = 'Connections';
      value = `${formatCount(open)} / ${formatCount(max)}`;
      fill = max > 0 ? Math.min(1, open / max) : 0;
      tone = stats.connectionRejectRate ? 'is-danger' : toneClass(healthOfLoad(fill));
      break;
    }
    case 'streambroker': {
      const lag = stats.consumerLag ?? 0;
      const retention = stats.queueLimit > 0 ? stats.queueLimit : 1;
      label = 'Lag';
      value = `${formatCount(lag)} / ${formatCount(retention)}`;
      fill = Math.min(1, lag / retention);
      tone = stats.retentionDropRate ? 'is-danger' : toneClass(healthOfLoad(fill));
      break;
    }
    case 'bulkhead': {
      const limit = stats.bulkheadLimit ?? 0;
      const used = stats.bulkheadInFlight ?? 0;
      label = 'Pool';
      value = `${formatCount(used)} / ${formatCount(limit)}`;
      fill = limit > 0 ? Math.min(1, used / limit) : 0;
      tone =
        (stats.bulkheadRejectedRate ?? 0) > 0 || (stats.bulkheadAcquireTimeoutRate ?? 0) > 0
          ? 'is-danger'
          : toneClass(healthOfLoad(fill));
      break;
    }
    case 'breaker': {
      label = 'Circuit';
      value = stats.breakerState ?? NA;
      fill = null;
      tone =
        stats.breakerState === 'open'
          ? 'is-danger'
          : stats.breakerState === 'half-open'
            ? 'is-warn'
            : undefined;
      break;
    }
    case 'cron': {
      label = 'Next run';
      value = formatMs(stats.nextFireInMs);
      fill = null;
      tone = undefined;
      break;
    }
    case 'region': {
      const total = stats.regionsTotal ?? 1;
      const healthy = stats.regionsHealthy ?? total;
      label = stats.failingOver ? 'Failover' : `Region ${stats.activeRegion ?? 0}`;
      value = `${formatCount(healthy)}/${formatCount(total)} healthy`;
      fill = total > 0 ? healthy / total : 0;
      tone =
        stats.failingOver || healthy === 0
          ? 'is-danger'
          : healthy < total
            ? 'is-warn'
            : undefined;
      break;
    }
    case 'autoscaler': {
      label = 'Fleet';
      value = `${formatCount(stats.watchedInstances ?? 0)} / ${formatCount(stats.targetInstances ?? 0)}`;
      fill = null;
      tone = undefined;
      break;
    }
    case 'pubsub': {
      label = 'Publishing';
      value = formatRate(stats.throughput);
      fill = null;
      tone = undefined;
      break;
    }
    default:
      break;
  }

  const fault = faults?.fault;
  const faultPill = fault
    ? fault.kind === 'crash'
      ? 'Crashed'
      : fault.kind === 'crash-instance'
        ? '1 instance down'
        : fault.kind === 'slow'
          ? 'Slow'
          : fault.kind === 'errors'
            ? 'Glitching'
            : fault.kind === 'pause'
              ? 'Paused'
              : fault.kind === 'restart'
                ? 'Restarting'
                : 'Fault'
    : null;

  const memLimit = stats.memoryMb ?? cfg.memoryMb;
  const memShare =
    memLimit && memLimit > 0 && stats.memoryUsedPerInstanceMb !== undefined
      ? Math.max(0, stats.memoryUsedPerInstanceMb / memLimit)
      : null;

  return (
    <div className="ins-health-strip" aria-label="Live health">
      <div className="ins-health-row">
        <span className="ins-health-metric">
          <span className="ins-health-k">{label}</span>
          <span className={tone ? `num ins-health-v ${tone}` : 'num ins-health-v'}>
            {value}
          </span>
        </span>
        <span className="ins-health-pills">
          {memShare !== null && (
            <span
              className={
                (stats.oomRate ?? 0) > 0
                  ? 'ins-health-pill is-danger'
                  : memShare >= 0.85
                    ? 'ins-health-pill is-warn'
                    : 'ins-health-pill'
              }
            >
              RAM {formatPct(memShare)}
            </span>
          )}
          {faultPill && (
            <span className="ins-health-pill is-danger">{faultPill}</span>
          )}
          {!faultPill && bottleneck && (
            <span className="ins-health-pill is-warn">Bottleneck</span>
          )}
        </span>
      </div>
      {fill !== null && <Meter value={fill} tone={tone} label={label} />}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Inspector
 * ------------------------------------------------------------------ */

export interface InspectorLoop {
  /** The other parts on the loop, by name; empty for a part wired to itself. */
  readonly others: readonly string[];
  /** Calls stopped at this part for going round, from the snapshot. */
  readonly stopped: number;
}

export interface InspectorProps {
  packetSize?: PacketSizeDistribution;
  payloadCompression?: PayloadCompressionConfig;
  cacheOrigin?: CacheOriginInfo;
  operationModelActive?: boolean;
  onChangeKind?: (id: string, kind: StorageKind) => boolean;
  /**
   * The single selected node, or null. Unchanged, so the existing shell
   * call site keeps working exactly as it does today.
   */
  node: SimNode | null;
  stats: NodeStats | null;
  topology?: Topology;
  onChange: (id: string, patch: Partial<NodeConfig>) => void;
  onDelete: (id: string) => void;
  onRename: (id: string, label: string) => void;
  /**
   * The fields a challenge is holding still on a node of each kind, or
   * undefined outside one.
   *
   * A brief fixes the properties of the work (how long a query takes, how
   * uneven it is) and of the people sending it (how fast, how patient), and
   * leaves every design decision editable. See DEFAULT_LOCKS in
   * sim/challenge.ts for why that line sits where it does. By kind, because
   * a client's retries are the brief's and a server's are the reader's.
   */
  lockedFields?: (kind: NodeKind) => readonly string[];
  /**
   * Whether to offer the suggested fix. Off during a challenge, where it
   * would be the answer printed beside the question.
   */
  suggestions?: boolean;

  /* ---- multi-selection: all optional, all additive ---------------- *
   * The canvas rewrite made a multi-selection reachable, but the shell
   * still resolves a selection of one down to `node`. These props let it
   * hand over the whole selection instead, WITHOUT any of them being
   * required — omit them and the panel behaves exactly as before.
   * ------------------------------------------------------------------ */

  /**
   * The loop the single selected node sits on, or undefined when it is on
   * none: the other parts on it by name, and how many calls the engine has
   * stopped at this part for going round it.
   */
  loop?: InspectorLoop;
  /**
   * Every selected node. When this holds two or more, it takes precedence
   * over `node` and the panel renders the multi-selection view.
   */
  selectedNodes?: readonly SimNode[];
  /** Count of selected EDGES, for the summary line. Nodes come from above. */
  selectedEdgeCount?: number;
  /**
   * Apply one config patch to many nodes at once. Optional: without it a
   * multi-selection is still summarised, just not editable.
   */
  onChangeMany?: (ids: readonly string[], patch: Partial<NodeConfig>) => void;
  /** Delete the whole selection. Falls back to per-node `onDelete`. */
  onDeleteMany?: (ids: readonly string[]) => void;
  /**
   * Current runtime faults. Manual injection lives in the Chaos workbench.
   */
  faults?: InspectorFaults;
  onOpenChaos?: (target: ManualFaultTarget) => void;
  /**
   * Set the packet loss on the one selected connection. Optional: without
   * it, or without `faults`, a connection shows no loss control.
   */
  onEdgeLoss?: (edgeId: string, lossRate: number) => void;
  onEdgeNetwork?: (edgeId: string, patch: Partial<SimEdge>) => void;
  /**
   * Duplicate or copy the selection, beside Delete, so a touch screen
   * reaches both without a keyboard. Optional: without them only Delete
   * shows.
   */
  onDuplicate?: () => void;
  onCopy?: () => void;
}

export type { InspectorFaults };

export function Inspector({
  packetSize,
  payloadCompression,
  cacheOrigin,
  operationModelActive,
  onChangeKind,
  node,
  stats,
  topology,
  onChange,
  onDelete,
  onRename,
  lockedFields,
  suggestions = true,
  selectedNodes,
  selectedEdgeCount = 0,
  onChangeMany,
  onDeleteMany,
  faults,
  onOpenChaos,
  onEdgeLoss,
  onEdgeNetwork,
  onDuplicate,
  onCopy,
  loop,
}: InspectorProps) {
  /**
   * The selection this panel is actually describing. `selectedNodes` wins
   * when it carries a real multi-selection; otherwise the panel falls back
   * to the single `node` prop the shell passes today.
   */
  const nodes = useMemo<readonly SimNode[]>(() => {
    if (selectedNodes && selectedNodes.length > 0) return selectedNodes;
    return node ? [node] : [];
  }, [selectedNodes, node]);

  const multi = nodes.length > 1;

  /* Nothing selected. Edges may still be, so the empty state reports that
     rather than claiming the canvas selection is empty when it is not. */
  if (nodes.length === 0) {
    return (
      <aside className="ins" aria-label="Inspector">
        {selectedEdgeCount === 1 && faults?.edge ? (
          <>
            <header className="ins-head">
              <p className="ins-multi-title">{faults.edge.label}</p>
              <span className="label ins-kind">Connection</span>
            </header>
            <div className="ins-scroll scroll">
              {onEdgeNetwork &&
                faults.edge.network &&
                faults.edge.carriesRequests && (
                  <Section title="Network path">
                    <NetworkEdgeControls
                      network={faults.edge.network}
                      onChange={(patch) => {
                        if (faults.edge) onEdgeNetwork(faults.edge.id, patch);
                      }}
                    />
                  </Section>
                )}
              {onEdgeLoss ? (
                <Section title="Packet loss">
                  <LinkLossControls
                    key={faults.edge.id}
                    lossRate={faults.edge.lossRate}
                    onLoss={(rate) => {
                      if (faults.edge) onEdgeLoss(faults.edge.id, rate);
                    }}
                  />
                </Section>
              ) : null}
              <Section title="Fault status">
                <p className="ins-hint" role="status">
                  Connection {faults.edge.state}.
                  {faults.edge.dup ? ' Duplicate delivery is active.' : ''}
                  {faults.edge.replyCut ? ' Replies are cut.' : ''}
                </p>
                {onOpenChaos && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      if (faults.edge)
                        onOpenChaos({ kind: 'edge', id: faults.edge.id });
                    }}
                  >
                    Open in Chaos lab
                  </button>
                )}
              </Section>
            </div>
          </>
        ) : (
          <div className="ins-scroll scroll">
            {selectedEdgeCount > 0 ? (
              <>
                <p className="ins-empty">
                  {selectedEdgeCount === 1
                    ? '1 connection selected.'
                    : `${selectedEdgeCount} connections selected.`}
                </p>
                <p className="ins-empty ins-empty-hint">
                  Connections have nothing to configure. Press Delete to remove them.
                </p>
              </>
            ) : (
              <p className="ins-empty">
                Select a component on the canvas and its settings will appear here.
              </p>
            )}
          </div>
        )}
      </aside>
    );
  }

  if (multi) {
    return (
      <MultiInspector
        operationModelActive={operationModelActive}
        nodes={nodes}
        edgeCount={selectedEdgeCount}
        onChange={onChange}
        onChangeMany={onChangeMany}
        onDelete={onDelete}
        onDeleteMany={onDeleteMany}
        lockedFields={lockedFields}
        onDuplicate={onDuplicate}
        onCopy={onCopy}
      />
    );
  }

  return (
    <SingleInspector
      packetSize={packetSize}
      payloadCompression={payloadCompression}
      cacheOrigin={cacheOrigin}
      operationModelActive={operationModelActive}
      onChangeKind={onChangeKind}
      node={nodes[0]!}
      stats={stats}
      topology={topology}
      onChange={onChange}
      onDelete={onDelete}
      onRename={onRename}
      lockedFields={lockedFields?.(nodes[0]!.kind)}
      suggestions={suggestions}
      faults={faults}
      onOpenChaos={onOpenChaos}
      onDuplicate={onDuplicate}
      onCopy={onCopy}
      loop={loop}
    />
  );
}

/* ================================================================== *
 * STRUCTURE PANELS
 *
 * What a component is MADE OF, in the Inspector's own voice. The canvas draws
 * this; these panels say it in words and give the exact numbers the drawing
 * can only approximate — a stack caps at five cards, but "23 instances" is
 * always precise here.
 * ================================================================== */

/**
 * The autoscaler, as a sentence a student can read.
 *
 * This component was the origin of the whole complaint: it is a box wired to
 * another box that silently mutates a number, and nothing anywhere said what
 * it was doing. The engine exposes everything needed to narrate it —
 * `watchedId`, `watchedUtil`, `setpoint`, `targetInstances`,
 * `watchedInstances`, `pendingInstances`, `scalePhase`, `phaseRemainingMs` —
 * and the whole point of this panel is that a student never has to infer the
 * controller's state from a fleet size changing on its own.
 *
 * The phase line is the most important part, because it answers the question
 * a student actually asks: "it is overloaded, why is the autoscaler not doing
 * anything?" The honest answers are "it is still measuring", "it already
 * acted and the machines are booting", and "it is waiting out its cooldown",
 * and each of those is a real lesson about why real autoscalers lag.
 */
function AutoscalerPanel({ stats }: { stats: NodeStats }) {
  const phase = stats.scalePhase;
  if (!phase) return null;

  const watching = stats.watchedId;
  const have = stats.watchedInstances ?? 0;
  const want = stats.targetInstances ?? have;
  const booting = stats.pendingInstances ?? 0;
  const util = stats.watchedUtil ?? 0;
  const setpoint = stats.setpoint ?? 0;
  const secs = Math.max(0, Math.round((stats.phaseRemainingMs ?? 0) / 100) / 10);

  /* Each phase gets a plain-language line. Only 'steady' is silent about
     time, because it is the only one that is not waiting for anything. */
  const phaseText =
    phase === 'observing'
      ? `Still measuring. It will not act for another ${secs}s.`
      : phase === 'warming'
        ? `${formatCount(booting)} more booting. They start serving in ${secs}s.`
        : phase === 'cooldown'
          ? `Just acted. It will not act again for ${secs}s.`
          : 'Holding steady. Load does not call for a change.';

  if (!watching) {
    return (
      <Section title="What it is doing">
        <p className="ins-blurb">
          Not wired to anything yet. Draw a connection from this autoscaler to the
          component it should scale, and it will start watching it.
        </p>
      </Section>
    );
  }

  /* Wired to something with no fleet to resize. Reported rather than left
     silent: the controller reads the load correctly and then cannot act, and
     a panel that showed only the utilisation would look like a bug. Saying so
     is also the lesson, because the reason an object store has no instance
     count is that a managed blob store is not a pool of machines you can add
     to when a prefix melts. */
  if (stats.watchedUnscalable) {
    return (
      <Section title="What it is doing">
        <p className="ins-blurb">
          Watching <strong>{watching}</strong>, which has no instances to add or remove.
          This autoscaler cannot help it.
        </p>
        <div className="ins-stats">
          <StatRow
            label="It is at"
            value={formatPct(util)}
            tone={toneClass(healthOfLoad(util))}
          />
        </div>
        <p className="ins-hint">
          A managed store is one logical service rather than a pool of machines, so
          there is no fleet to grow. If it is overloaded, the answer is spreading the
          load across its keyspace rather than adding capacity.
        </p>
      </Section>
    );
  }

  return (
    <Section title="What it is doing">
      <p className="ins-blurb">
        Watching <strong>{watching}</strong>, aiming to keep it at{' '}
        <strong>{formatPct(setpoint)}</strong> busy.
      </p>
      <div className="ins-stats">
        <StatRow
          label="It is at"
          value={formatPct(util)}
          tone={toneClass(healthOfLoad(util))}
        />
        <StatRow label="Instances running" term="instances" value={formatCount(have)} />
        {want !== have && (
          <StatRow
            label="Instances wanted"
            term="autoscaler"
            value={formatCount(want)}
          />
        )}
        {booting > 0 && (
          <StatRow label="Booting now" value={formatCount(booting)} tone="is-warn" />
        )}
      </div>
      <p className={phase === 'warming' ? 'ins-hint is-warn' : 'ins-hint'}>
        {phaseText}
      </p>
    </Section>
  );
}

/**
 * How long a calmer state must hold before a hint reflecting a worse one
 * changes. Long enough to ride out a signal that flips on every 10Hz
 * snapshot, short enough that a hint does not outstay what it describes.
 */
const HINT_HOLD_MS = 1500;

/**
 * `on`, but turning off only after it has stayed off for HINT_HOLD_MS.
 *
 * For a hint that appears when a noisy signal crosses a line: it shows the
 * moment the signal does, and does not blink out each time the signal dips
 * back for a single snapshot.
 */
function useLingering(on: boolean): boolean {
  const [held, setHeld] = useState(on);
  // Turning on takes effect during render, so it shows this pass.
  if (on && !held) setHeld(true);
  useEffect(() => {
    if (on) return;
    const t = setTimeout(() => setHeld(false), HINT_HOLD_MS);
    return () => clearTimeout(t);
  }, [on]);
  return on || held;
}

/**
 * True only once `on` has held for a continuous HINT_HOLD_MS, and false the
 * moment it drops. For a signal that spikes on single snapshots, where even
 * a lingering hint would show nearly all the time.
 */
function useSustained(on: boolean): boolean {
  const [held, setHeld] = useState(false);
  // Turning off takes effect during render, so a dip restarts the wait.
  if (!on && held) setHeld(false);
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(() => setHeld(true), HINT_HOLD_MS);
    return () => clearTimeout(t);
  }, [on]);
  return on && held;
}

type QueueHintState = 'idle' | 'queued' | 'shedding';

const QUEUE_HINT_RANK: Record<QueueHintState, number> = {
  idle: 0,
  queued: 1,
  shedding: 2,
};

/**
 * The queue hint state, escalating at once but calming only reluctantly.
 *
 * A queue whose consumers roughly match its producers flips between 0 and 1
 * waiting item on every 10Hz snapshot, and a full one flips in and out of
 * shedding the same way. Following that directly makes the hint flicker. A
 * worse state shows immediately; a better one waits until it has held for a
 * continuous HINT_HOLD_MS. The shed rate is held with the state so a
 * lingering "turning away" message keeps the last real rate instead of 0/s.
 */
function useQueueHint(
  state: QueueHintState,
  shedRate: number,
): { state: QueueHintState; shedRate: number } {
  const [held, setHeld] = useState({ state, shedRate });
  const escalating = QUEUE_HINT_RANK[state] >= QUEUE_HINT_RANK[held.state];

  // A same-or-worse state takes over during render, so it shows this pass
  // and the rate stays live; React re-runs the render before committing.
  if (escalating && (held.state !== state || held.shedRate !== shedRate)) {
    setHeld({ state, shedRate });
  }

  // A calmer state only lands after holding for HINT_HOLD_MS. The
  // timer restarts only when the target state changes, not on a new rate.
  useEffect(() => {
    if (escalating) return;
    const t = setTimeout(() => setHeld({ state, shedRate: 0 }), HINT_HOLD_MS);
    return () => clearTimeout(t);
  }, [escalating, state]);

  return escalating ? { state, shedRate } : held;
}

/**
 * The replica set's split between the primary and the read pool.
 *
 * Both of its signals are noisy: stale reads come and go with every lagging
 * read, and the primary hovers around the bottleneck threshold. So nothing
 * here is added or removed as they change. The stale-read row always shows
 * (0% is a real reading), and the two hints share one slot sized to the
 * taller of them, like the queue hint. When both apply, the bottleneck
 * warning wins: the stale share is still on the row above it.
 */
function ReplicaSetSection({ per, stats }: { per: number[]; stats: NodeStats }) {
  // Index 0 is the primary and reports the WRITE pool; the rest share the
  // read pool. Averaging them together is what hides a write bottleneck.
  const primary = per[0] ?? 0;
  const reads = per.slice(1);
  const readAvg = reads.length ? reads.reduce((a, b) => a + b, 0) / reads.length : 0;
  // Lingering keeps the slot from flicking between messages, not just from
  // moving: a hint swaps only after its signal has settled.
  // A primary that also takes the fresh reads swings from idle to full on
  // single snapshots, so with that on the gap must hold before it counts.
  const freshReads = stats.primaryReadShare !== undefined;
  const gap = primary - readAvg > 0.4;
  const sustainedGap = useSustained(gap);
  const writeBound = useLingering(freshReads ? sustainedGap : gap);
  const stale = useLingering(stats.staleReadRate > 0);
  const hint = writeBound ? 'write-bound' : stale ? 'stale' : null;
  return (
    <Section title="Across the set">
      <div className="ins-stats">
        <StatRow
          label="Primary (writes)"
          value={formatPct(primary)}
          tone={toneClass(healthOfLoad(primary))}
        />
        <StatRow
          label="Read replicas"
          term="read-replica"
          value={formatCount(reads.length)}
        />
        <StatRow
          label="Read replicas, average"
          value={formatPct(readAvg)}
          tone={toneClass(healthOfLoad(readAvg))}
        />
        <StatRow
          label="Reads served stale"
          term="stale-read"
          value={formatPct(stats.staleReadRate)}
          tone={toneClass(healthOfErr(stats.staleReadRate))}
        />
        {stats.primaryReadShare !== undefined && (
          <StatRow
            label="Reads sent to the primary"
            term="read-your-writes"
            value={formatPct(stats.primaryReadShare)}
          />
        )}
      </div>
      <div className="ins-hint-stack">
        <p className="ins-hint is-warn" data-active={hint === 'write-bound'}>
          The primary is the bottleneck, not the replicas. Adding more read replicas
          will not help; every write still goes through the one primary
          {freshReads
            ? ', and so do the reads sent to it while the copies are behind.'
            : '.'}
        </p>
        <p className="ins-hint" data-active={hint === 'stale'}>
          Some reads are answered by a replica that has not caught up with the latest
          write yet. Lower the replication lag, or send those reads to the primary under
          Correctness.
        </p>
      </div>
    </Section>
  );
}

/**
 * Hottest-key share past which the panel says what it means. Even keys put
 * about 1.6% on each of the 64; measured at skew 0.8 on eight partitions the
 * top key took 14% and its partition was the one at 100%.
 */
const HOT_KEY_NOTE = 0.1;

/**
 * Per-unit truth for the kinds that are genuinely several things.
 *
 * The headline is the SPREAD, not the mean, and for a shard that is the whole
 * lesson: measured at hotKeyFraction 0.85 across 8 partitions, the hottest
 * sat at 100% while the node mean read 17%. A student reading only the mean
 * concludes there is plenty of headroom at the exact moment one partition is
 * shedding. Printing hottest and coldest side by side makes the gap
 * unmissable.
 */
function instanceCounts(
  node: SimNode,
  stats: NodeStats | null,
  faults?: InspectorFaults,
) {
  const fleet = Math.max(1, Math.floor(stats?.instances ?? node.config.instances ?? 1));
  const kind = faults?.fault?.kind;
  const down =
    kind === 'crash' || kind === 'restart'
      ? fleet
      : Math.min(
          fleet,
          Math.max(0, stats?.instancesDown ?? (kind === 'crash-instance' ? 1 : 0)),
        );
  const booting =
    stats?.instancesPending ?? stats?.hostControls?.autoscaler?.pendingInstances ?? 0;
  return { fleet, down, up: fleet - down, booting };
}

function UnitsPanel({
  node,
  stats,
  faults,
}: {
  node: SimNode;
  stats: NodeStats;
  faults?: InspectorFaults;
}) {
  const per = stats.perInstance;

  if (
    node.kind === 'shard' ||
    (node.kind === 'db' && node.config.databaseSharding === 1)
  ) {
    const configured = Math.max(1, Math.floor(node.config.shardCount));
    const hasSnapshot = per !== undefined && per.length > 0;
    const previousCount = hasSnapshot && per.length !== configured;
    const hot = stats.maxShardUtilization;
    const cold = stats.minShardUtilization;
    // A hot key is not "one shard is busier"; it is one shard pinned while
    // the rest idle. The gap is the signature, so it is named as one.
    const skewed = hot - cold > 0.5;
    // Measured by the store, and present only while a client skews its keys.
    const keyShare = stats.hottestKeyShare;
    const keyShard = stats.hottestKeyShard;
    return (
      <Section title="Across the partitions">
        <div className="ins-stats">
          <StatRow
            label="Configured partitions"
            term="shard"
            value={formatCount(configured)}
          />
          <StatRow
            label="Snapshot partitions"
            value={hasSnapshot ? formatCount(per.length) : 'not available'}
          />
          <p className={previousCount ? 'ins-hint is-warn' : 'ins-hint'}>
            {!hasSnapshot
              ? 'No partition snapshot is available yet. Utilization is not inferred from configuration.'
              : previousCount
                ? `Utilization and key readings below describe the last snapshot of ${formatCount(per.length)} partitions, not the current ${formatCount(configured)}-partition configuration.`
                : 'Utilization and key readings below describe the last simulation snapshot.'}
          </p>
          {hasSnapshot && (
            <>
              <StatRow
                label="Busiest one"
                value={formatPct(hot)}
                tone={toneClass(healthOfLoad(hot))}
              />
              <StatRow label="Quietest one" value={formatPct(cold)} />
              <StatRow label="Average" value={formatPct(stats.utilization)} />
              {keyShare !== undefined && (
                <StatRow label="Hottest key" term="zipf" value={formatPct(keyShare)} />
              )}
            </>
          )}
        </div>
        {hasSnapshot &&
          keyShare !== undefined &&
          keyShard !== undefined &&
          keyShare >= HOT_KEY_NOTE && (
            <p className="ins-hint">
              One key is {formatPct(keyShare)} of the requests here, and all of them go
              to partition {formatCount(keyShard + 1)}. More shards cannot split a
              single key.
            </p>
          )}
        {hasSnapshot && skewed && (
          <p className="ins-hint is-warn">
            Badly uneven. One partition is doing most of the work while the others sit
            idle. Adding shards will not help until the keys spread out.
          </p>
        )}
      </Section>
    );
  }

  const computeFleet = node.kind === 'worker' || node.kind === 'service';
  if ((!per || per.length === 0) && !computeFleet) return null;
  if (node.kind === 'replica')
    return per ? <ReplicaSetSection per={per} stats={stats} /> : null;

  // service / worker / db / cache / lb / cdn: interchangeable machines.
  const { fleet, down, up, booting } = instanceCounts(node, stats, faults);
  const desired = stats.hostControls?.autoscaler?.targetInstances;
  if (!computeFleet && fleet <= 1 && booting === 0 && down === 0) return null;
  return (
    <Section title="The fleet">
      <div className="ins-stats">
        <StatRow
          label={
            node.kind === 'service'
              ? 'Pod replicas serving now'
              : node.kind === 'worker'
                ? 'VM instances serving now'
                : 'Instances serving'
          }
          value={formatCount(up)}
        />
        {down > 0 && (
          <StatRow label="Instances down" value={formatCount(down)} tone="is-danger" />
        )}
        {booting > 0 && (
          <StatRow label="Booting now" value={formatCount(booting)} tone="is-warn" />
        )}
        {desired !== undefined && desired !== fleet && (
          <StatRow label="Autoscaler desired instances" value={formatCount(desired)} />
        )}
      </div>
      {computeFleet && (
        <p className="ins-hint">
          Current fleet: {fleet} allocated{down > 0 ? `, ${down} down` : ''}. Saved
          {node.config.hostControls?.autoscaler?.enabled ||
          desired !== undefined ||
          fleet !== node.config.instances
            ? ` starting count: ${node.config.instances ?? 1}. Autoscaling does not edit the saved baseline.`
            : ` instances: ${node.config.instances ?? 1}.`}{' '}
          Manual edits update the fleet immediately, even while paused.
        </p>
      )}
      {booting > 0 && (
        <p className="ins-hint is-warn">
          These are not serving traffic yet. Requests can still fail while they boot;
          that gap is why capacity always lags a spike.
        </p>
      )}
    </Section>
  );
}

/**
 * A queue's backlog against the limit it sheds at.
 *
 * A queue reports zero utilisation by construction — it holds work, it does
 * not serve it — so the standard busy-meter is pinned empty while the backlog
 * runs away. Measured on async-workers at 2.5x: depth climbed 369 -> 946 ->
 * 2478 with utilisation at 0.00 throughout. Depth against limit is the only
 * reading that moves.
 */
function QueuePanel({ stats }: { stats: NodeStats }) {
  const limit = stats.queueLimit > 0 ? stats.queueLimit : 1;
  const depth = stats.queued;
  const fill = Math.min(1, depth / limit);
  const hint = useQueueHint(
    stats.shedRate > 0 ? 'shedding' : depth > 0 ? 'queued' : 'idle',
    stats.shedRate,
  );
  return (
    <Section title="The line">
      <div className="ins-util">
        <div className="ins-util-head">
          <span className="label">
            <Term id="backlog">How full it is</Term>
          </span>
          <span className="num num-md">
            {formatCount(depth)} / {formatCount(limit)}
          </span>
        </div>
        <Meter value={fill} tone={toneClass(healthOfLoad(fill))} />
      </div>
      {/* Every message is rendered in one grid cell so the stack always holds
          the tallest one's height at the current panel width. Only the active
          message is visible; switching states never moves the panel below. */}
      <div className="ins-hint-stack">
        <p className="ins-hint is-danger" data-active={hint.state === 'shedding'}>
          Full. It is turning away {formatRate(hint.shedRate)}. Work arriving now is
          being destroyed, not delayed. The consumers cannot keep up.
        </p>
        <p className="ins-hint" data-active={hint.state === 'queued'}>
          Work is waiting here because the consumers are slower than the producers. It
          drains once they catch up.
        </p>
      </div>
    </Section>
  );
}

/** Duplicate and Copy, at the foot of the panel beside Delete. */
function CopyActions({
  onDuplicate,
  onCopy,
}: {
  onDuplicate?: () => void;
  onCopy?: () => void;
}) {
  return (
    <>
      {onDuplicate ? (
        <button type="button" className="btn btn-ghost" onClick={onDuplicate}>
          Duplicate
        </button>
      ) : null}
      {onCopy ? (
        <button type="button" className="btn btn-ghost" onClick={onCopy}>
          Copy
        </button>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------------ *
 * Single-node view
 * ------------------------------------------------------------------ */

function SingleInspector({
  packetSize,
  payloadCompression,
  cacheOrigin,
  operationModelActive,
  onChangeKind,
  node,
  stats,
  topology,
  onChange,
  onDelete,
  onRename,
  lockedFields,
  suggestions,
  faults,
  onOpenChaos,
  onDuplicate,
  onCopy,
  loop,
}: {
  packetSize?: PacketSizeDistribution;
  payloadCompression?: PayloadCompressionConfig;
  cacheOrigin?: CacheOriginInfo;
  operationModelActive?: boolean;
  onChangeKind?: (id: string, kind: StorageKind) => boolean;
  node: SimNode;
  stats: NodeStats | null;
  topology?: Topology;
  onChange: (id: string, patch: Partial<NodeConfig>) => void;
  onDelete: (id: string) => void;
  onRename: (id: string, label: string) => void;
  lockedFields?: readonly string[];
  suggestions: boolean;
  faults?: InspectorFaults;
  onOpenChaos?: (target: ManualFaultTarget) => void;
  onDuplicate?: () => void;
  onCopy?: () => void;
  loop?: InspectorLoop;
}) {
  const fields = shownFields(node.kind, node.config, operationModelActive);
  const cfg = node.config;
  const hasOptionsTab = node.kind === 'service' || node.kind === 'worker';
  const activeOptionsCount = hasOptionsTab
    ? HOST_CONTROL_KEYS.filter((key) => cfg.hostControls?.[key]?.enabled).length
    : 0;

  const [tab, setTab] = useState<'settings' | 'options' | 'metrics'>('settings');
  if (tab === 'options' && !hasOptionsTab) {
    setTab('settings');
  }
  const activeTab: 'settings' | 'options' | 'metrics' =
    tab === 'options' && !hasOptionsTab ? 'settings' : tab;
  const tabsId = useId();
  const tabList: readonly { id: 'settings' | 'options' | 'metrics'; label: string }[] =
    hasOptionsTab
      ? [
          { id: 'settings', label: 'Settings' },
          { id: 'options', label: 'Options' },
          { id: 'metrics', label: 'Metrics' },
        ]
      : [
          { id: 'settings', label: 'Settings' },
          { id: 'metrics', label: 'Metrics' },
        ];

  /** The node's name when the title field took focus; Escape restores it. */
  const labelAtFocusRef = useRef(node.label);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nameInputId = useId();
  const selectTab = (next: 'settings' | 'options' | 'metrics') => {
    setTab(next);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  // Derived ceiling: how many requests per second this node can finish if
  // every slot stays busy. Recomputed live as capacity/serviceMs move.
  const showCeiling =
    !cfg.postgresProfile && HAS_THROUGHPUT_CEILING.has(node.kind) && cfg.serviceMs > 0;
  /**
   * The ceiling is `instances x capacity` slots, not `capacity` alone.
   *
   * `capacity` is slots on ONE machine; the fleet's real parallelism is that
   * times the instance count, which is exactly what the engine's
   * effectiveCapacity() computes and what the autoscaler moves. Reading
   * capacity by itself reported a 5-instance service as having a fifth of the
   * throughput it actually has, and — worse — the number never changed when
   * the autoscaler scaled the fleet, which is the one moment a student is
   * looking at it.
   */
  const partitioned = node.kind === 'db' && cfg.databaseSharding === 1;
  const fleet = Math.max(
    1,
    Math.floor(partitioned ? cfg.shardCount : (stats?.instances ?? cfg.instances ?? 1)),
  );
  const slotsEach = partitioned ? cfg.shardCapacity : cfg.capacity;
  // A machine down to 'Crash one instance' takes its slots with it, so the
  // ceiling is the machines still up. With one machine that is a crashed
  // node, whose status line already says nothing is serving.
  const down = partitioned
    ? faults?.fault?.kind === 'crash' || faults?.fault?.kind === 'restart'
      ? fleet
      : Math.min(stats?.instancesDown ?? 0, fleet)
    : instanceCounts(node, stats, faults).down;
  const up = fleet - down;
  const maxThroughput = showCeiling ? up * slotsEach * (1000 / cfg.serviceMs) : 0;

  /*
   * A node that blocks on its calls (the engine publishes waitingOnDownstream
   * only for one that can) keeps a slot taken for its own work AND for the
   * whole wait on what it called. The ceiling above assumes the calls answer
   * at once, so for this node it is a bound it never reaches, and headroom
   * built from it read 19x spare on a server shedding half its traffic with
   * every slot held. Slots held is measured, so it takes headroom's place.
   */
  const blocking = stats?.waitingOnDownstream !== undefined;
  const slots = up * slotsEach;
  const held = stats ? stats.inFlight + (stats.waitingOnDownstream ?? 0) : 0;
  const heldShare = slots > 0 ? held / slots : 0;

  // Headroom answers "is this the bottleneck?" without reading a chart:
  // the ceiling divided by what is actually arriving. Below 1.0x the node
  // cannot keep up, which is why it is toned by the same load thresholds.
  const arrivals = stats?.arrivalRate ?? 0;
  const headroom =
    showCeiling && !blocking && arrivals > 0 && maxThroughput > 0
      ? maxThroughput / arrivals
      : null;

  // One suggestion, only once this node is actually the thing that cannot
  // keep up -- below 1.0x headroom, same threshold the "Can keep up with"
  // reading itself is toned by. A blocking node cannot keep up once every
  // slot is held and work is waiting in line for one.
  const outOfSlots = blocking && heldShare >= 1 && (stats?.queued ?? 0) >= 1;
  const suggestion =
    suggestions && ((headroom !== null && headroom < 1) || (showCeiling && outOfSlots))
      ? suggestionFor(node.kind)
      : null;
  const lockNote = lockNoteFor(node.kind);
  const cacheFinding = suggestions ? cacheAdvice(node, stats ?? undefined) : null;

  const serviceMsLabel =
    cfg.serviceMs < 10 ? cfg.serviceMs.toFixed(1) : String(Math.round(cfg.serviceMs));

  const essentials = ESSENTIAL_FIELDS_BY_KIND[node.kind];
  const primaryGroups = FIELD_GROUPS.map((g) => ({
    title: g.title,
    fields: fields.filter((f) => g.fields.has(f) && essentials.includes(f)),
  })).filter((g) => g.fields.length > 0);
  const secondaryFields = FIELD_GROUPS.flatMap((g) =>
    fields.filter((f) => g.fields.has(f) && !essentials.includes(f)),
  );
  const hasRegionZone = node.kind !== 'autoscaler';
  const hasCorrectness = takesCorrectness(node.kind);
  const hasDurability = behaviourFor(node.kind).hasDisk === true;
  const showAdvanced =
    secondaryFields.length > 0 || hasRegionZone || hasCorrectness || hasDurability;
  const advancedCount =
    secondaryFields.length +
    (hasRegionZone ? 1 : 0) +
    (hasCorrectness ? 1 : 0) +
    (hasDurability ? 1 : 0);
  const advancedExtraBadges: string[] = [];
  if (hasRegionZone && cfg.placementRegion !== undefined) {
    advancedExtraBadges.push(
      `Placed in region ${cfg.placementRegion}, zone ${cfg.placementZone ?? 0}.`,
    );
  }
  if (hasCorrectness) {
    if (cfg.chargeable === 1) advancedExtraBadges.push('Chargeable calls enabled.');
    if (cfg.idempotencyKeys === 1) advancedExtraBadges.push('Idempotency keys enabled.');
    if (node.kind === 'replica' && cfg.freshReads === 1) {
      advancedExtraBadges.push('Fresh reads from primary enabled.');
    }
  }
  if (hasDurability && (cfg.flushEveryMs ?? 0) > 0) {
    advancedExtraBadges.push(`Writes reach disk within ${formatMs(cfg.flushEveryMs)}.`);
  }

  const edgeLocked =
    node.kind === 'client'
      ? Boolean(lockedFields?.includes('rps'))
      : node.kind === 'lb'
        ? Boolean(
            lockedFields?.includes('lbCategory') ||
              lockedFields?.includes('lbRoutingMode') ||
              lockedFields?.includes('lbRateLimitEnabled'),
          )
        : node.kind === 'anycast'
          ? Boolean(
              lockedFields?.includes('ddosMitigation') ||
                lockedFields?.includes('failoverMs') ||
                lockedFields?.includes('lbRoutingMode'),
            )
          : false;

  const isBottleneck =
    suggestions && ((headroom !== null && headroom < 1) || (showCeiling && outOfSlots));

  const onTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let nextIndex = -1;
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % tabList.length;
    else if (e.key === 'ArrowLeft')
      nextIndex = (index - 1 + tabList.length) % tabList.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = tabList.length - 1;
    if (nextIndex < 0) return;
    e.preventDefault();
    const next = tabList[nextIndex]!;
    selectTab(next.id);
    const el = e.currentTarget.parentElement?.querySelector<HTMLButtonElement>(
      `[data-tab="${next.id}"]`,
    );
    el?.focus();
  };

  return (
    <aside className="ins" aria-label="Inspector">
      <header className="ins-head">
        <div className="ins-head-top">
          <input
            id={nameInputId}
            className="ins-title"
            type="text"
            value={node.label}
            spellCheck={false}
            aria-label="Node name"
            title="Click or press F2 on canvas to rename (display-only)"
            onFocus={(e) => {
              labelAtFocusRef.current = e.currentTarget.value;
            }}
            onChange={(e) => onRename(node.id, e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onRename(node.id, labelAtFocusRef.current);
                e.currentTarget.blur();
              }
            }}
          />
          {node.label.trim().toLowerCase() !== KIND_NAME[node.kind].toLowerCase() && (
            <span className="label ins-kind">
              <Term id={KIND_TERM[node.kind]}>{KIND_NAME[node.kind]}</Term>
            </span>
          )}
        </div>
        {stats && (
          <HealthStrip
            node={node}
            stats={stats}
            faults={faults}
            bottleneck={isBottleneck}
          />
        )}
        <div
          className="ins-tabs"
          role="tablist"
          aria-label="Component inspector sections"
        >
          {tabList.map((item, idx) => {
            const selected = activeTab === item.id;
            return (
              <button
                key={item.id}
                id={`${tabsId}-tab-${item.id}`}
                type="button"
                role="tab"
                data-tab={item.id}
                className={selected ? 'ins-tab is-active' : 'ins-tab'}
                aria-selected={selected}
                aria-controls={`${tabsId}-panel-${item.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(item.id)}
                onKeyDown={(e) => onTabKeyDown(e, idx)}
              >
                <span>{item.label}</span>
                {item.id === 'options' && activeOptionsCount > 0 && (
                  <span className="ins-tab-badge">{activeOptionsCount}</span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      <div ref={scrollRef} className="ins-scroll scroll">
        {activeTab === 'settings' && (
          <div
            id={`${tabsId}-panel-settings`}
            role="tabpanel"
            aria-labelledby={`${tabsId}-tab-settings`}
            className="ins-tabpanel"
          >
            <KindWhat kind={node.kind} />
            {/* Above the settings: a loop is a wiring mistake, and no setting
                here fixes it. */}
            {loop && (
              <Section title="In a loop">
                <p className="ins-loop">
                  {loop.others.length === 0
                    ? 'This part sends requests back to itself, so they can go round and round.'
                    : `Requests can come back to this part through ${listParts(loop.others)}.`}{' '}
                  {`A request that keeps going round is stopped within ${MAX_HOP_DEPTH} hops and counted as failed where it started.`}
                </p>
                {loop.stopped > 0 && (
                  <div className="ins-stats">
                    <StatRow
                      label="Calls stopped here for looping"
                      term="depth-limit"
                      value={formatCount(loop.stopped)}
                      tone="is-danger"
                    />
                  </div>
                )}
              </Section>
            )}

            {onChangeKind && isStorageKind(node.kind) && (
              <StorageTypeControls
                key={node.id + node.kind}
                node={node}
                onChangeKind={onChangeKind}
              />
            )}

            {node.kind === 'db' && !lockedFields?.includes('serviceMs') && (
              <PostgresControls
                key={`${node.id}-${cfg.postgresProfile ?? 0}-${cfg.databaseSharding ?? 0}`}
                node={node}
                onChange={onChange}
              />
            )}

            {(node.kind === 'lb' || node.kind === 'anycast') && (
              <EdgeTrafficControls
                node={node}
                locked={edgeLocked}
                onChange={onChange}
              />
            )}

            {node.kind === 'cache' &&
              (!cfg.cacheReadPolicy || cfg.cacheReadPolicy === 'legacy') && (
                <div className="ins-inline-note">
                  <span className="ins-hint">Write-behind available via Read policy</span>
                  <InfoTip
                    label="How to enable write-behind caching"
                    text="For write-behind, choose a managed Read policy, then Write-back / write-behind under Cache write policy. Only writes are buffered; reads keep their read policy."
                  />
                </div>
              )}

            {node.kind === 'client' && operationModelActive && (
              <div className="ins-inline-note">
                <span className="ins-hint">Business-operation mix set here</span>
                <InfoTip
                  label="About client business-operation mix"
                  text="Reads sets the business-operation mix once at this Client. Opt-in Database models, caches and retries preserve that operation identity."
                />
              </div>
            )}

            {node.kind === 'coldstorage' && (
              <div className="ins-inline-note">
                <span className="ins-hint">Illustrative archive restore time</span>
                <InfoTip
                  label="About cold storage restoration"
                  text="Archive restoration uses compressed illustrative time, not provider restore latency. This component has no admission queue."
                />
              </div>
            )}

            {fields.length > 0 &&
              lockedFields
                ?.filter(
                  (field): field is Field =>
                    FIELDS_BY_KIND[node.kind].includes(field as Field) &&
                    !fields.includes(field as Field),
                )
                .map((field) => (
                  <p className="ins-hint" key={field}>
                    {specFor(node.kind, field).label}: {fieldValue(node, field)}.{' '}
                    {lockNote} This control does not apply to the current policy or
                    traffic shape.
                  </p>
                ))}

            {primaryGroups.map((group) => (
              <Section key={group.title} title={group.title}>
                <FieldList
                  nodes={[node]}
                  fields={group.fields}
                  locked={lockedFields ?? []}
                  onChange={(patch) => onChange(node.id, patch)}
                  stats={stats}
                  topology={topology}
                />
              </Section>
            ))}

            {node.kind === 'client' && (
              <EdgeTrafficControls
                node={node}
                locked={edgeLocked}
                onChange={onChange}
              />
            )}

            {node.kind === 'queue' && (
              <OwnedControls
                key={node.id}
                node={node}
                stats={stats}
                locked={Boolean(lockedFields?.includes('deliveryRetry'))}
                onChange={onChange}
              />
            )}

            <MemoryControls
              node={node}
              stats={stats}
              packetSize={packetSize ?? topology?.packetSize}
              payloadCompression={payloadCompression ?? topology?.payloadCompression}
              onChange={onChange}
              locked={Boolean(lockedFields?.includes('memoryMb'))}
            />

            <VendorPanel
              nodeId={node.id}
              kind={node.kind}
              config={node.config}
              onChange={(patch) => onChange(node.id, patch)}
            />

            {showAdvanced && (
              <details className="ins-advanced">
                <summary>
                  Advanced · {advancedCount}{' '}
                  {advancedCount === 1 ? 'setting' : 'settings'}
                  <AdvancedIndicators
                    nodes={[node]}
                    secondary={secondaryFields}
                    locked={lockedFields ?? []}
                    extraBadges={advancedExtraBadges}
                  />
                </summary>
                <div className="ins-advanced-body">
                  {secondaryFields.length > 0 && (
                    <FieldList
                      nodes={[node]}
                      fields={secondaryFields}
                      locked={lockedFields ?? []}
                      onChange={(patch) => onChange(node.id, patch)}
                      stats={stats}
                      topology={topology}
                    />
                  )}

                  {hasRegionZone && (
                    <Section title="Region and zone">
                      <NetworkNodeControls
                        config={cfg}
                        onChange={(patch) => onChange(node.id, patch)}
                      />
                    </Section>
                  )}

                  {hasCorrectness && (
                    <Section title="Correctness">
                      <div className="ins-fields">
                        <ToggleRow
                          label="Each finished call charges money"
                          about="charging"
                          hint="Only the correctness checks in Can you break it? read this. It changes nothing about how the run plays."
                          checked={node.config.chargeable === 1}
                          locked={
                            lockedFields?.includes('chargeable') ? lockNote : undefined
                          }
                          onChange={(on) =>
                            onChange(node.id, { chargeable: on ? 1 : undefined })
                          }
                        />
                        <ToggleRow
                          label={
                            <>
                              Ignore repeats with an{' '}
                              <Term id="idempotency-key">idempotency key</Term>
                            </>
                          }
                          about="idempotency keys"
                          hint="Retries with the same key are answered from memory instead of charging again. Every request carries a key, the same on each retry. A key whose call succeeded here gets that answer again instead of doing the work twice. One still being worked on is refused, so the caller tries again, and one whose call failed is forgotten, so a retry does the work. Turn this on where the card is charged. On a part in front of it, a call that charged and then failed on the way back is forgotten, and the retry charges again. Keys are forgotten after 65,536 newer requests."
                          checked={node.config.idempotencyKeys === 1}
                          locked={
                            lockedFields?.includes('idempotencyKeys')
                              ? lockNote
                              : undefined
                          }
                          onChange={(on) =>
                            onChange(node.id, {
                              idempotencyKeys: on ? 1 : undefined,
                            })
                          }
                        />
                        {node.kind === 'replica' && (
                          <ToggleRow
                            label="Read from the primary while the copies are behind"
                            hint="A read of a record the copies have not caught up on goes to the primary, so people always see a change they were told was saved. Each one waits for and takes one of the primary's write slots."
                            checked={node.config.freshReads === 1}
                            locked={
                              lockedFields?.includes('freshReads')
                                ? lockNote
                                : undefined
                            }
                            onChange={(on) =>
                              onChange(node.id, { freshReads: on ? 1 : undefined })
                            }
                          />
                        )}
                      </div>
                    </Section>
                  )}

                  {hasDurability && (
                    <Section title="Durability">
                      <div className="ins-fields">
                        <FlushRow
                          value={node.config.flushEveryMs ?? 0}
                          locked={
                            lockedFields?.includes('flushEveryMs')
                              ? lockNote
                              : undefined
                          }
                          onChange={(ms) => onChange(node.id, { flushEveryMs: ms })}
                        />
                      </div>
                    </Section>
                  )}
                </div>
              </details>
            )}
          </div>
        )}

        {activeTab === 'options' && hasOptionsTab && (
          <div
            id={`${tabsId}-panel-options`}
            role="tabpanel"
            aria-labelledby={`${tabsId}-tab-options`}
            className="ins-tabpanel"
          >
            <OwnedControls
              key={node.id}
              node={node}
              stats={stats}
              locked={Boolean(lockedFields?.includes('hostControls'))}
              onChange={onChange}
            />
          </div>
        )}

        {activeTab === 'metrics' && (
          <div
            id={`${tabsId}-panel-metrics`}
            role="tabpanel"
            aria-labelledby={`${tabsId}-tab-metrics`}
            className="ins-tabpanel"
          >
            {/* The headline meter, chosen per kind. See VitalsMeter. */}
            {stats ? <VitalsMeter kind={node.kind} stats={stats} cfg={cfg} /> : null}
            {stats ? <BoxKey kind={node.kind} stats={stats} cfg={cfg} /> : null}
            {stats && (node.kind === 'service' || node.kind === 'worker') && (
              <OwnedLiveStats stats={stats} config={cfg} />
            )}

            {stats && node.kind === 'autoscaler' && <AutoscalerPanel stats={stats} />}
            {stats && node.kind === 'queue' && <QueuePanel stats={stats} />}
            {stats && node.kind === 'cron' && <CronPanel stats={stats} />}
            {stats && node.kind === 'region' && <RegionPanel stats={stats} />}
            {stats && node.kind !== 'queue' && node.kind !== 'autoscaler' && (
              <UnitsPanel node={node} stats={stats} faults={faults} />
            )}

            {stats?.postgres && <PostgresEvidence stats={stats.postgres} />}

            {showCeiling && (
              <Section title="What that works out to">
                <div className="ins-stats">
                  <StatRow
                    label={
                      partitioned
                        ? 'Nominal balanced capacity'
                        : 'Derived service ceiling'
                    }
                    term="capacity"
                    value={formatRate(maxThroughput)}
                  />
                  <p className="ins-expr">
                    {partitioned
                      ? `${formatCount(up)} ${down > 0 ? 'running ' : ''}partitions × ${formatCount(slotsEach)} slots per partition ÷ ${serviceMsLabel}ms each`
                      : fleet > 1
                        ? `${formatCount(up)} ${down > 0 ? 'running ' : ''}${up === 1 ? 'instance' : 'instances'} × ${formatCount(cfg.capacity)} slots ÷ ${serviceMsLabel}ms each`
                        : `${formatCount(cfg.capacity)} at once ÷ ${serviceMsLabel}ms each`}
                    {blocking && ', if everything it calls answered instantly'}
                  </p>
                  {partitioned && (
                    <div className="ins-inline-note">
                      <span className="ins-hint">
                        Even-key balance; single hot key capped at{' '}
                        {formatRate((slotsEach * 1000) / cfg.serviceMs)}
                      </span>
                      <InfoTip
                        label="About balanced partition capacity"
                        text="Assumes evenly distributed keys, not measured completions. A single hot key is limited to one partition's nominal ceiling before faults or downstream waits. SQL row-lock waits are not modeled in this mode."
                      />
                    </div>
                  )}
                  {!partitioned && stats?.instances !== undefined && (
                    <div className="ins-inline-note">
                      <span className="ins-hint">
                        {up} serving / {fleet} allocated · {cfg.instances ?? 1} starting
                        {down > 0 ? ` · ${down} down` : ''}
                        {instanceCounts(node, stats, faults).booting > 0
                          ? ` · ${instanceCounts(node, stats, faults).booting} warming`
                          : ''}
                        {down > 0 && arrivals > 0 && up > 0
                          ? ` · ${formatRate(arrivals / up)}/survivor`
                          : ''}
                      </span>
                      <InfoTip
                        label="About modeled fleet units"
                        text={
                          node.kind === 'service'
                            ? 'Intended units: Pod replicas for a containerized application; measured here as abstract concurrency pools, not Kubernetes scheduling.'
                            : node.kind === 'worker'
                              ? 'Intended units: VM instances for a VM-backed worker; measured here as abstract concurrency pools, not real VM provisioning.'
                              : 'Fleet units are anonymous concurrency pools.'
                        }
                      />
                    </div>
                  )}
                  {blocking && stats && (
                    <StatRow
                      label="Slots held"
                      value={`${formatCount(held)} / ${formatCount(slots)}`}
                      tone={toneClass(healthOfLoad(heldShare))}
                    />
                  )}
                  {headroom !== null && (
                    <>
                      <StatRow
                        label={
                          partitioned ? 'Balanced-capacity headroom' : 'Derived headroom'
                        }
                        term="headroom"
                        value={formatMultiple(headroom)}
                        tone={toneClass(healthOfLoad(arrivals / maxThroughput))}
                      />
                      <p className={headroom < 1 ? 'ins-hint is-danger' : 'ins-hint'}>
                        {headroom < 1
                          ? `Illustrative ceiling covers ${formatPct(headroom)} of current arrivals; actual throughput can be lower.`
                          : 'Illustrative capacity ratio, not a measured throughput promise.'}
                      </p>
                    </>
                  )}
                </div>
              </Section>
            )}

            {suggestion && (
              <Section title="Suggested fix">
                <p className="ins-suggestion">{suggestion}</p>
              </Section>
            )}
            {cacheFinding && (
              <Section
                title={
                  cacheFinding.evidence === 'observed'
                    ? 'Observed cache problem and remedy'
                    : 'Cache resilience risk'
                }
              >
                <p className="ins-suggestion">{cacheFinding.text}</p>
                <p className="ins-hint">{cacheFinding.remedy}</p>
                <p className="ins-hint">{cacheFinding.tradeoff}</p>
                {cacheFinding.patch && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => onChange(node.id, cacheFinding.patch!)}
                  >
                    {cacheFinding.action}
                  </button>
                )}
                <p className="ins-hint">
                  Only the selected settings change. A remedy is not a proven fix until
                  you replay and compare the results.
                </p>
              </Section>
            )}

            {faults && (
              <Section title="Fault status">
                <p className="ins-hint" role="status">
                  {faultStatus(faults.fault)}
                </p>
                {onOpenChaos && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onOpenChaos({ kind: 'node', id: node.id })}
                  >
                    Open in Chaos lab
                  </button>
                )}
              </Section>
            )}

            {node.kind !== 'cron' && node.kind !== 'autoscaler' && (
              <Section title="Right now">
                {stats ? (
                  <div className="ins-stats">
                    {!GATE_KINDS.has(node.kind) && (
                      <>
                        <StatRow
                          label="Being handled now"
                          value={formatCount(stats.inFlight)}
                        />
                        {stats.waitingOnDownstream !== undefined && (
                          <StatRow
                            label="Waiting on its calls"
                            term="waiting-on-calls"
                            value={formatCount(stats.waitingOnDownstream)}
                          />
                        )}
                        <StatRow
                          label="Waiting in line"
                          term={node.kind === 'queue' ? 'backlog' : 'queue-time'}
                          value={formatCount(stats.queued)}
                        />
                      </>
                    )}
                    <StatRow
                      label="Finishing"
                      term="throughput"
                      value={formatRate(stats.throughput)}
                    />
                    <StatRow
                      label="Arriving"
                      term="offered"
                      value={formatRate(stats.arrivalRate)}
                    />
                    <KindStatRows
                      kind={node.kind}
                      config={node.config}
                      stats={stats}
                      cacheOrigin={cacheOrigin}
                    />
                    {stats.unflushedWrites !== undefined && (
                      <>
                        <StatRow
                          label="Not on disk yet"
                          term="durability"
                          value={formatCount(stats.unflushedWrites)}
                        />
                        <StatRow
                          label="Lost when it last went down"
                          value={formatCount(stats.lostInLastCrash ?? 0)}
                          tone={
                            (stats.lostInLastCrash ?? 0) > 0 ? 'is-danger' : undefined
                          }
                        />
                      </>
                    )}
                    <StatRow
                      label="Typical request"
                      term="p50"
                      value={formatMs(stats.p50)}
                    />
                    <StatRow
                      label="Slower requests"
                      term="p95"
                      value={formatMs(stats.p95)}
                    />
                    <StatRow
                      label="Slowest requests"
                      term="p99"
                      value={formatMs(stats.p99)}
                      tone={toneClass(healthOfLatency(stats.p99))}
                    />
                    <StatRow
                      label="Failing"
                      term="error-rate"
                      value={formatPct(stats.errorRate)}
                      tone={toneClass(healthOfErr(stats.errorRate))}
                    />
                    {stats.shedRate > 0 && (
                      <StatRow
                        label="Turned away"
                        term="shed"
                        value={formatRate(stats.shedRate)}
                        tone="is-danger"
                      />
                    )}
                    {stats.timeoutRate > 0 && (
                      <StatRow
                        label="Timed out"
                        term="timeout"
                        value={formatRate(stats.timeoutRate)}
                        tone="is-danger"
                      />
                    )}
                    <StatRow
                      label="Completed, total"
                      value={formatCount(stats.totalCompleted)}
                    />
                    <StatRow
                      label="Failed, total"
                      value={formatCount(stats.totalFailed)}
                    />
                  </div>
                ) : (
                  <p className="ins-blurb">
                    Nothing has reached this component yet. Press Play and it will start
                    reporting.
                  </p>
                )}
              </Section>
            )}
          </div>
        )}

        <div className="ins-foot">
          <CopyActions onDuplicate={onDuplicate} onCopy={onCopy} />
          <button
            type="button"
            className="btn btn-danger ins-delete"
            onClick={() => onDelete(node.id)}
          >
            Delete component
          </button>
        </div>
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ *
 * Multi-selection view
 *
 * Two cases, and they are genuinely different:
 *
 *   SAME KIND    every selected node exposes the same knobs, so the panel
 *                shows those knobs and writes each edit to all of them.
 *                A knob the nodes disagree on reads `mixed` and stays
 *                mixed until the student moves it — moving it is the act
 *                that means "make them all this".
 *
 *   MIXED KINDS  there is no shared knob list, so offering one would be a
 *                lie. The panel becomes a manifest: what is selected, how
 *                many of each, and the one action that always applies.
 * ------------------------------------------------------------------ */

function MultiInspector({
  operationModelActive,
  nodes,
  edgeCount,
  onChange,
  onChangeMany,
  onDelete,
  onDeleteMany,
  lockedFields,
  onDuplicate,
  onCopy,
}: {
  operationModelActive?: boolean;
  nodes: readonly SimNode[];
  edgeCount: number;
  onChange: (id: string, patch: Partial<NodeConfig>) => void;
  onChangeMany?: (ids: readonly string[], patch: Partial<NodeConfig>) => void;
  onDelete: (id: string) => void;
  onDeleteMany?: (ids: readonly string[]) => void;
  lockedFields?: (kind: NodeKind) => readonly string[];
  onDuplicate?: () => void;
  onCopy?: () => void;
}) {
  const ids = useMemo(() => nodes.map((n) => n.id), [nodes]);

  /** Count per kind, in the order the kinds first appear in the selection. */
  const byKind = useMemo(() => {
    const counts = new Map<NodeKind, number>();
    for (const n of nodes) counts.set(n.kind, (counts.get(n.kind) ?? 0) + 1);
    return [...counts.entries()];
  }, [nodes]);

  const sameKind = byKind.length === 1;
  const kind = sameKind ? byKind[0]![0] : null;

  /**
   * Write one patch to every selected node. Prefers the batch callback so
   * the shell can fold the edit into a single state update; falls back to
   * per-node calls, which is correct but produces N updates.
   */
  const applyAll = useCallback(
    (patch: Partial<NodeConfig>) => {
      if (onChangeMany) {
        onChangeMany(ids, patch);
        return;
      }
      for (const id of ids) onChange(id, patch);
    },
    [ids, onChange, onChangeMany],
  );

  const deleteAll = useCallback(() => {
    if (onDeleteMany) {
      onDeleteMany(ids);
      return;
    }
    for (const id of ids) onDelete(id);
  }, [ids, onDelete, onDeleteMany]);

  /* A shape field shows only when every client in the selection runs a shape
     that reads it, so a multi-edit never writes a knob some of them ignore. */
  const fields = kind
    ? FIELDS_BY_KIND[kind].filter((f) =>
        nodes.every((n) =>
          shownFields(kind, n.config, operationModelActive).includes(f),
        ),
      )
    : [];
  /* The same fields the single view holds still. A multi-selection that
     could move them would be the way round every lock a brief has. */
  const locked = kind ? (lockedFields?.(kind) ?? []) : [];
  const essentials = kind ? ESSENTIAL_FIELDS_BY_KIND[kind] : [];
  const primaryGroups = FIELD_GROUPS.map((g) => ({
    title: g.title,
    fields: fields.filter((f) => g.fields.has(f) && essentials.includes(f)),
  })).filter((g) => g.fields.length > 0);
  const secondaryFields = FIELD_GROUPS.flatMap((g) =>
    fields.filter((f) => g.fields.has(f) && !essentials.includes(f)),
  );

  return (
    <aside className="ins" aria-label="Inspector">
      <header className="ins-head">
        <p className="ins-multi-title">
          <span className="num num-md">{formatCount(nodes.length)}</span>{' '}
          <span className="ins-multi-word">
            {nodes.length === 1 ? 'component' : 'components'}
          </span>
          {edgeCount > 0 ? (
            <>
              {' + '}
              <span className="num num-md">{formatCount(edgeCount)}</span>{' '}
              <span className="ins-multi-word">
                {edgeCount === 1 ? 'connection' : 'connections'}
              </span>
            </>
          ) : null}
        </p>
        <span className="label ins-kind">
          {sameKind ? (
            <Term id={KIND_TERM[kind!]}>{KIND_NAME[kind!]}</Term>
          ) : (
            'Mixed selection'
          )}
        </span>
      </header>
      <div className="ins-scroll scroll">

        {/* The manifest. It is the whole content when kinds differ, and a
            useful confirmation of what you grabbed when they do not. */}
        <ul className="ins-manifest">
          {byKind.map(([k, n]) => (
            <li key={k} className="ins-manifest-row">
              <span className="row-k">{KIND_NAME[k]}</span>
              <span className="row-v">{formatCount(n)}</span>
            </li>
          ))}
        </ul>

        {sameKind ? (
          <>
            <p className="ins-blurb">
              Changing anything below applies it to all {formatCount(nodes.length)} of
              these. Where they currently disagree the value reads <em>mixed</em>, until
              you move it.
            </p>

            {primaryGroups.map((group) => (
              <Section key={group.title} title={group.title}>
                <FieldList
                  nodes={nodes}
                  fields={group.fields}
                  locked={locked}
                  onChange={applyAll}
                />
              </Section>
            ))}

            {secondaryFields.length > 0 && (
              <details className="ins-advanced">
                <summary>
                  Advanced · {secondaryFields.length}{' '}
                  {secondaryFields.length === 1 ? 'setting' : 'settings'}
                  <AdvancedIndicators
                    nodes={nodes}
                    secondary={secondaryFields}
                    locked={locked}
                  />
                </summary>
                <div className="ins-advanced-body">
                  <FieldList
                    nodes={nodes}
                    fields={secondaryFields}
                    locked={locked}
                    onChange={applyAll}
                  />
                </div>
              </details>
            )}
          </>
        ) : (
          <p className="ins-blurb">
            These are different kinds of component, so they have no settings in common.
            Select one on its own to configure it, or delete the whole selection below.
          </p>
        )}

        <div className="ins-foot">
          <CopyActions onDuplicate={onDuplicate} onCopy={onCopy} />
          <button
            type="button"
            className="btn btn-danger ins-delete"
            onClick={deleteAll}
          >
            Delete {formatCount(nodes.length)} selected
          </button>
        </div>
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ *
 * TrafficControl
 *
 * Exact numeric load editing and live simulation transport.
 * ------------------------------------------------------------------ */

const RPS_MIN = 1;
const RPS_MAX = MAX_OFFERED_RPS;

export interface TrafficControlProps {
  experimentControls?: React.ReactNode;
  floating?: boolean;
  rps: number;
  onRpsChange: (rps: number) => void;
  running: boolean;
  runLabel?: string;
  onToggleRun: () => void;
  onStep: () => void;
  onReset: () => void;
  /** Play speed, and the slower speed this machine really manages, if any. */
  speed?: Speed;
  slowAt?: number | null;
  runtime?: SimulationRuntimeStatus;
  /** Absent: no speed button. */
  onSpeedChange?: (speed: Speed) => void;
  system: SystemStats;
  /** Requests actually lost per second, from the engine's per-reason counters. */
  lost: number;
  /**
   * True when the canvas has no components at all.
   *
   * The engine is right to report 100% errors here — traffic with nowhere to
   * go is traffic that is lost — but it is the wrong thing to SAY. A student
   * who has just cleared the canvas to start their own design was being met
   * with "Errors 100%, Dropped 5k/s" in red, directly above copy inviting
   * them to drag a component in. The measurements are suppressed rather than
   * faked: there is nothing to measure yet, so the bar says that instead.
   */
  empty: boolean;
  /**
   * No client on the canvas, so nothing is offering load.
   *
   * Separate from `empty`: a design can hold a database and a cache and still
   * have no traffic source, and the slider is just as inert there as on a
   * blank canvas. It writes `rps` onto client nodes, so with none to write to
   * it silently snapped back to where it started, which reads as a broken
   * control rather than an inapplicable one.
   */
  noTrafficSource: boolean;
  /**
   * The load is set by a challenge, which judges the design at the rate it
   * states. The slider still shows it, held still and saying why.
   */
  locked?: boolean;
  /** The design's 1x, as a total rate. 0 or absent shows no multiple. */
  baselineRps?: number;
  /** Make the current total the new 1x. */
  onMakeBaseline?: () => void;
  /**
   * Measured client arrivals over the last second, while some client runs a
   * traffic shape; null on steady traffic, where it would repeat `rps`.
   */
  liveRps?: number | null;
  /** Current aggregate profile target, including actual-time surges; not observed arrivals. */
  profileTargetRps?: number | null;
}

/** "2.0x", "12x": one decimal while the difference between steps matters. */
function formatLoadMultiple(m: number): string {
  return m < 9.95 ? `${m.toFixed(1)}x` : `${Math.round(m)}x`;
}

const QUICK_MULTIPLES = [1, 2, 4] as const;

/**
 * The load as a multiple of the design's 1x, with a small panel to jump to
 * 1x, 2x or 4x, or to make the current rate the new 1x. Every example's copy
 * says "drag past 4x"; this is what lets the control say the same thing.
 */
function LoadMultiple({
  rps,
  baselineRps,
  locked,
  onRpsChange,
  onMakeBaseline,
}: {
  rps: number;
  baselineRps: number;
  locked: boolean;
  onRpsChange: (rps: number) => void;
  onMakeBaseline?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrapRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const multiple = rps / baselineRps;
  const said = formatLoadMultiple(multiple);
  const atOne = Math.abs(rps - baselineRps) < 0.5;

  // Closes on a press anywhere else, the way a menu does.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  if (locked) {
    // A brief judges at its own rate, so its 1x is not the reader's to move.
    return <span className="num traffic-multiple is-static">{said}</span>;
  }
  return (
    <span
      ref={wrapRef}
      className="traffic-multiple-wrap"
      data-chrome
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
          buttonRef.current?.focus();
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="btn btn-sm num traffic-multiple"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Load is ${said}, where 1x is ${formatRate(baselineRps)}`}
        onClick={() => setOpen((v) => !v)}
      >
        {said}
      </button>
      {open ? (
        <div
          id={panelId}
          className="traffic-multiple-panel"
          role="group"
          aria-label="Load as a multiple"
        >
          <p className="traffic-multiple-text">
            1x is <span className="num">{formatRate(baselineRps)}</span>, the rate these
            multiples count from.
          </p>
          <div className="traffic-multiple-quick">
            {QUICK_MULTIPLES.map((m) => {
              const target = Math.round(baselineRps * m);
              const over = target > RPS_MAX;
              return (
                <button
                  key={m}
                  type="button"
                  className="btn btn-sm num"
                  aria-pressed={Math.abs(rps - target) < 0.5}
                  disabled={over}
                  title={over ? `Past the ${formatRate(RPS_MAX)} limit` : undefined}
                  onClick={() => onRpsChange(Math.max(RPS_MIN, target))}
                >
                  {m}x
                </button>
              );
            })}
          </div>
          {onMakeBaseline ? (
            <button
              type="button"
              className="btn btn-sm traffic-multiple-reset"
              disabled={atOne}
              onClick={() => {
                onMakeBaseline();
                setOpen(false);
                buttonRef.current?.focus();
              }}
            >
              <span>
                Make <span className="num">{formatRate(rps)}</span> the new 1x
              </span>
            </button>
          ) : null}
        </div>
      ) : null}
    </span>
  );
}

/** "2 times", for a screen reader that would read "×" as a letter. */
const spokenSpeed = (x: number) => `${formatSpeed(x).replace('×', '')} times`;

function SpeedButton({
  speed,
  slowAt,
  coarse,
  onChange,
}: {
  speed: Speed;
  slowAt: number | null;
  coarse: boolean;
  onChange: (speed: Speed) => void;
}) {
  const keys = coarse ? '' : ' ([ slower, ] faster)';
  return (
    <span className="transport-speed-wrap">
      <select
        className="btn num transport-speed"
        value={speed}
        onChange={(e) => {
          const next = SPEEDS.find((value) => value === Number(e.currentTarget.value));
          if (next !== undefined) onChange(next);
        }}
        aria-label="Simulation speed"
        title={
          slowAt === null
            ? `Speed ${formatSpeed(speed)}${keys}`
            : `Set to ${formatSpeed(speed)}. This design runs at ${formatSpeed(slowAt)} on this machine.`
        }
      >
        {SPEEDS.map((value) => (
          <option key={value} value={value}>
            {formatSpeed(value)}
          </option>
        ))}
      </select>
      {slowAt !== null && (
        <small className="transport-achieved" role="status">
          Actual {formatSpeed(slowAt)}
        </small>
      )}
    </span>
  );
}

export function TrafficControl({
  experimentControls,
  floating = false,
  rps,
  onRpsChange,
  running,
  runLabel = 'Run',
  onToggleRun,
  onStep,
  onReset,
  speed = 1,
  slowAt = null,
  runtime,
  onSpeedChange,
  system,
  lost,
  empty,
  noTrafficSource,
  locked = false,
  baselineRps = 0,
  onMakeBaseline,
  liveRps = null,
  profileTargetRps = null,
}: TrafficControlProps) {
  const sliderId = useId();
  const loadInputRef = useRef<HTMLInputElement>(null);
  const justFocusedRef = useRef(false);
  const skipBlurCommitRef = useRef(false);
  const [editingLoad, setEditingLoad] = useState(false);
  const [exactRps, setExactRps] = useState(String(rps));
  const [exactError, setExactError] = useState<string | null>(null);
  const parseExactLoad = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (trimmed === '' || !/^\d+$/.test(trimmed)) return null;
    const value = Number(trimmed);
    if (!Number.isSafeInteger(value) || value < 0 || value > RPS_MAX) return null;
    return value;
  };
  const tryCommitExactLoad = (raw: string): boolean => {
    const value = parseExactLoad(raw);
    if (value === null) return false;
    setExactError(null);
    if (value !== rps) onRpsChange(value);
    return true;
  };
  /* A finger on a 200px log track moves 50 to 5k in one short drag, so a
     touch screen also gets one-step buttons and tappable scale marks. */
  const coarse = useCoarsePointer();

  const errTone = toneClass(healthOfErr(system.errorRate));

  // Traffic that actually FAILED, while it is failing. Deliberately not
  // `offered - goodput`: that gap is mostly in-flight work and is largest
  // during warm-up, so using it made a healthy system flash a red
  // "Dropped 10/s" next to an error rate of exactly zero. `errorRate` is
  // the engine's own fraction of requests that errored or were shed.
  const dropped = Number.isFinite(lost) ? Math.max(0, lost) : 0;
  const showDropped = dropped > 0.5;

  /**
   * p99 of WHAT? With zero goodput nothing is completing, so a latency
   * percentile does not exist — and "0ms" beside "Errors 100%" read as
   * "instantly fast" in the middle of a total outage (observed on the retry
   * storm preset). No data renders as the sentinel, never as a fake zero.
   */
  const p99 = system.p99 === 0 && system.goodputRps === 0 ? null : system.p99;
  // Settled like the chart line, which shares the threshold and the rule.
  const latencyHealth = useSettledHealth(healthOfLatency(p99), system.timeMs);
  /* A crash must never read as a speed-up. With a twentieth of requests
     failing, the survivors are the quick ones and p99 falls, so the hero
     takes the failing tone whenever that is the worse of the two. */
  const failHealth = useSettledHealth(
    healthOfErr(system.errorRate) === 'danger' ? 'danger' : 'ok',
    system.timeMs,
  );
  const p99Tone = toneClass(failHealth === 'danger' ? 'danger' : latencyHealth);
  /* Shown beside p99 where the bar is too narrow for the full group, and
     only while something is failing, so a narrow bar still says so. */
  const failingNow = system.errorRate >= 0.0005;

  return (
    <div className="traffic" data-floating={floating || undefined}>
      {/* Cause. The only thing on screen the student directly controls, and
          therefore the only input that gets a hero-sized number. */}
      <div className="traffic-load">
        <div
          className={`traffic-load-head${profileTargetRps !== null ? ' has-profile' : ''}`}
        >
          {/*
            The <label> keeps its `for`, so clicking the word still focuses
            the slider; the <Term> only wraps the text inside it. Nesting the
            trigger the other way round would make the tooltip's own click
            target steal the label's activation.
          */}
          <span className="label">
            {profileTargetRps !== null ? (
              'Net load'
            ) : (
              <Term id="offered">Offered load</Term>
            )}
          </span>
          <div className="toolbar-load-picker">
            <span className="toolbar-load-field">
              <input
                ref={loadInputRef}
                className="toolbar-load-input num"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                spellCheck={false}
                value={editingLoad ? exactRps : formatRateBare(profileTargetRps ?? rps)}
                disabled={noTrafficSource || locked}
                title={
                  locked
                    ? 'Set by the challenge you are in.'
                    : profileTargetRps !== null
                      ? `Click to edit configured client rate (${rps.toLocaleString('en-US')} req/s)`
                      : 'Click to edit offered load'
                }
                aria-label={
                  profileTargetRps !== null
                    ? `Edit configured client rate: ${rps.toLocaleString('en-US')} requests per second. Profile target: ${profileTargetRps.toLocaleString('en-US')} requests per second`
                    : `Edit offered load: ${rps.toLocaleString('en-US')} requests per second`
                }
                aria-invalid={exactError !== null ? true : undefined}
                aria-describedby={
                  exactError
                    ? `${sliderId}-exact-error`
                    : locked
                      ? `${sliderId}-locked`
                      : undefined
                }
                onFocus={(event) => {
                  const input = event.currentTarget;
                  justFocusedRef.current = true;
                  setEditingLoad(true);
                  setExactRps(String(rps));
                  setExactError(null);
                  window.requestAnimationFrame(() => {
                    if (document.activeElement === input) input.select();
                  });
                }}
                onMouseUp={(event) => {
                  if (!justFocusedRef.current) return;
                  justFocusedRef.current = false;
                  event.preventDefault();
                  event.currentTarget.select();
                }}
                onChange={(event) => {
                  justFocusedRef.current = false;
                  setEditingLoad(true);
                  setExactRps(event.currentTarget.value);
                  setExactError(null);
                }}
                onBlur={(event) => {
                  justFocusedRef.current = false;
                  if (skipBlurCommitRef.current) {
                    skipBlurCommitRef.current = false;
                    return;
                  }
                  if (!editingLoad) return;
                  if (!tryCommitExactLoad(event.currentTarget.value)) {
                    setExactRps(String(rps));
                    setExactError(null);
                  }
                  setEditingLoad(false);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    event.stopPropagation();
                    if (tryCommitExactLoad(event.currentTarget.value)) {
                      skipBlurCommitRef.current = true;
                      setEditingLoad(false);
                      event.currentTarget.blur();
                    } else {
                      setExactError('Enter a whole number from 0 to 1,000,000.');
                    }
                  } else if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    skipBlurCommitRef.current = true;
                    setExactRps(String(rps));
                    setExactError(null);
                    setEditingLoad(false);
                    event.currentTarget.blur();
                  }
                }}
              />
              <span className="toolbar-load-unit" aria-hidden="true">
                {floating ? 'req/s' : '/s'}
              </span>
            </span>
            {((runtime?.eventBudgetYields ?? 0) > 0 || runtime?.modelLimited) && (
              <small
                className="traffic-runtime"
                role="status"
                title={
                  runtime?.modelLimited
                    ? 'Simulation stopped at memory capacity; coverage incomplete. Reduce backlog/load or reset. This is not an application failure.'
                    : 'Bounded simulation: clock may advance slower than wall time. Counts use actual simulated time.'
                }
              >
                {runtime?.modelLimited ? 'Coverage limited' : 'Bounded clock'}
              </small>
            )}
            {locked && (
              <span id={`${sliderId}-locked`} className="sr-only">
                Set by the challenge you are in.
              </span>
            )}
            {exactError && (
              <p
                id={`${sliderId}-exact-error`}
                className="toolbar-load-error"
                role="alert"
              >
                {exactError}
              </p>
            )}
          </div>
          <span className="traffic-load-readout">
            {noTrafficSource ? (
              /* Not "0". With no client there is no offered load to report,
                 and a confident zero in the app's darkest ink outranks the
                 faint note under the slider that explains why: a reader
                 drags, nothing happens, and the number tells them the number
                 is the answer. Saying what is missing puts the reason where
                 the eye already is. */
              <span className="traffic-load-none">No traffic source</span>
            ) : (
              <>
                {/* num-lg, not the hero. The slider's own value is feedback
                    the student just caused; p99 is the consequence they are
                    meant to watch, and it reads as the most important number
                    on screen only if it is the ONLY number at the hero
                    size. */}
                {!floating && (
                  <span className={profileTargetRps !== null ? 'num' : 'num num-lg'}>
                    {formatRateBare(rps)}
                  </span>
                )}
                {liveRps !== null && profileTargetRps === null ? (
                  /* A traffic shape is on, so the slider sets the base and
                     the shape moves the real rate around it. Says both. */
                  <>
                    <span className="label traffic-load-now">
                      <Term id="traffic-shape">base</Term>, now{' '}
                      <span className="num">{formatRate(liveRps)}</span>
                    </span>
                  </>
                ) : (
                  !floating && (
                    <span className="label traffic-load-unit">
                      <Term id="rps">
                        <span className="traffic-unit-long">requests a second</span>
                        <span className="traffic-unit-short">/s</span>
                      </Term>
                    </span>
                  )
                )}
                {baselineRps > 0 && rps > 0 ? (
                  <LoadMultiple
                    rps={rps}
                    baselineRps={baselineRps}
                    locked={locked}
                    onRpsChange={onRpsChange}
                    onMakeBaseline={onMakeBaseline}
                  />
                ) : null}
              </>
            )}
          </span>
        </div>
      </div>

      <div className="traffic-spacer" />

      {/* Effect. p99 is the number students should watch, so it carries the
          only other hero, toned by the same threshold as the chart line.

          Every metric slot is ALWAYS rendered, including "Lost" at zero.
          It used to mount only once dropped traffic appeared, which meant
          Goodput and Failing jumped sideways at the exact moment a system
          started failing — motion arriving precisely when the student needs
          to read the numbers, not watch them move. */}
      <div className="traffic-headline">
        {empty ? (
          /* No components: nothing to measure. One quiet sentence, in the
             same slot the numbers occupy, rather than a row of red zeroes. */
          <p className="traffic-empty">
            Nothing to measure yet. Add a component to get started.
          </p>
        ) : (
          <>
            <div className="traffic-metric">
              <span className="label">
                {!floating && 'System '}
                <Term id="p99">p99</Term>
              </span>
              {p99 === null && system.errorRate > 0 ? (
                /* Requests are failing and none is coming back: a giant
                   "n/a" read as a glitch in the app, not as an outage. */
                <span className="traffic-no-replies is-danger">no replies</span>
              ) : (
                <span className={p99Tone ? `num num-hero ${p99Tone}` : 'num num-hero'}>
                  {formatMs(p99)}
                </span>
              )}
            </div>

            {failingNow ? (
              <div className="traffic-metric traffic-failing">
                <span className="label">
                  <Term id="error-rate">Failing</Term>
                </span>
                <span className="num num-md is-danger">
                  {formatPct(system.errorRate)}
                </span>
              </div>
            ) : null}

            <div className="traffic-metric-group">
              <div className="traffic-metric">
                <span className="label">
                  <Term id="goodput">Goodput</Term>
                </span>
                <span className="num num-md">{formatRate(system.goodputRps)}</span>
              </div>
              <div className="traffic-metric">
                <span className="label">
                  <Term id="error-rate">Failing</Term>
                </span>
                <span className={errTone ? `num num-md ${errTone}` : 'num num-md'}>
                  {formatPct(system.errorRate)}
                </span>
              </div>
              <div className="traffic-metric">
                <span className="label">
                  <Term id="dropped">Lost</Term>
                </span>
                <span className={showDropped ? 'num num-md is-danger' : 'num num-md'}>
                  {formatRate(dropped)}
                </span>
              </div>
            </div>
          </>
        )}
      </div>

      {/*
        The transport. Icon-only, which is the settled convention for these
        three actions everywhere from video players to debuggers; the words
        move into aria-label and the title, where the shortcut is printed
        beside the action the same way the undo pair prints Ctrl+Z.

        role="group" with a name, so a screen reader announces "Simulation
        transport" once and then three short labels, instead of three
        orphaned buttons.
      */}
      <div className="traffic-actions" role="group" aria-label="Simulation transport">
        <button
          type="button"
          className="btn transport-toggle"
          onClick={onToggleRun}
          aria-label={running ? 'Pause' : runLabel}
          title={
            floating
              ? running
                ? 'Stop simulation (Space; preserves current run)'
                : 'Start simulation (Space)'
              : running
                ? 'Pause (Space)'
                : `${runLabel} (Space)`
          }
        >
          {/* No aria-pressed. The label itself flips Pause <-> Run, so the
              button already states its effect; adding a pressed state made a
              running simulation announce "Pause, pressed", which reads as
              ALREADY paused, the opposite of the truth.

              Fixed dimensions keep both states stable beside live numbers. */}
          {running && floating ? (
            <Square size={18} strokeWidth={2} fill="currentColor" aria-hidden="true" />
          ) : running ? (
            <Pause size={18} strokeWidth={2} fill="currentColor" aria-hidden="true" />
          ) : (
            <Play
              size={18}
              strokeWidth={2}
              fill="currentColor"
              aria-hidden="true"
              /* A triangle's visual mass sits left of its bounding-box
                 centre; the class nudges it right so play and pause land
                 on the same optical centre and the swap does not flicker. */
              className="transport-play"
            />
          )}
          {!floating && (
            <>
              <span className="transport-label-full">
                {running ? 'Pause' : runLabel}
              </span>
              <span className="transport-label-short" aria-hidden="true">
                {running ? 'Pause' : 'Run'}
              </span>
            </>
          )}
        </button>
        {onSpeedChange ? (
          <SpeedButton
            speed={speed}
            slowAt={slowAt}
            coarse={coarse}
            onChange={onSpeedChange}
          />
        ) : null}
        {/* Stepping is only meaningful against a stopped clock, and it
            pauses on its own, so the tooltip states what it will do. */}
        <button
          type="button"
          className="btn btn-icon"
          onClick={onStep}
          aria-label="Step one tick"
          title="Step one tick (S)"
        >
          <StepForward size={16} aria-hidden="true" />
        </button>
        {/* No shortcut: reset throws away the run's numbers, and an action
            with a cost is exactly the one that should require the pointer. */}
        <button
          type="button"
          className="btn btn-icon"
          onClick={onReset}
          aria-label="Reset simulation"
          title="Reset simulation"
        >
          <RotateCcw size={16} aria-hidden="true" />
        </button>
        {experimentControls}
      </div>
      {/* The [ and ] keys change speed from anywhere, so the change is said.
          Outside the group, which rounds its last child's corners. */}
      {onSpeedChange ? (
        <span className="sr-only" aria-live="polite">
          {`Speed ${spokenSpeed(speed)}`}
        </span>
      ) : null}
    </div>
  );
}
