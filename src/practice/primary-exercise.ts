import type { NativeCatalog } from '../../learning/sim/catalog.js';
import type { NativeGraph } from '../../learning/sim/engine.js';
import { isTopology } from '../clipboard';
import { defaultConfig } from '../sim/presets';
import { defaultHostControls } from '../sim/host-controls';
import type { NodeKind, SimNode, SimSnapshot, Topology } from '../sim/types';
import type { ExampleTask } from '../learn/exampleTask';
import { rootLessonById, lessonSteps } from '../learn/root-learn';
import { createRootLessonExperiment } from '../learn/root-lesson-experiment';
import { createNativePracticeSession } from './native-practice-session';
import { NODE_H, NODE_W } from '../components/Canvas';
import { Engine } from '../sim/engine';
import { inspectCacheOrigin, effectiveCacheTtlMs } from '../sim/behaviour-cache';
import {
  PRIMARY_POLICY_VERSION,
  primaryCompletionMatches,
  type PrimaryCompletion,
} from './exercise-completion';

export interface ExerciseRequest {
  scenarioId: string;
  attemptId?: string;
  dailyDate?: string;
  lessonStep?: number;
}
export interface ExerciseAttempt {
  version: 1;
  id: string;
  identity: string;
  title: string;
  topology: Topology;
  step: number;
  updatedAt: number;
  policyVersion?: number;
  decisions?: Record<string, string>;
  completion?: PrimaryCompletion;
  evidence?: {
    runInputKey: string;
    startMs: number;
    endMs: number;
    completed: number;
    policyRefusalRps: number;
    outcome?: string;
  };
}
export interface PrimaryExercise {
  request: ExerciseRequest;
  attempt: ExerciseAttempt;
  task: ExampleTask;
  sourceIds: string[];
  limitations: string[];
  check: (
    step: number,
    topology: Topology,
    snapshot: SimSnapshot | null,
    decisions?: Record<string, string>,
  ) => boolean;
  comparison: (snapshot: SimSnapshot | null) => string;
  unmet: (step: number, topology: Topology) => string | null;
}
const PREFIX = 'breakscale.primary-exercise.v1.';
const activeKey = PREFIX + 'active';
const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const number = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

export function exerciseIdentity(request: ExerciseRequest): string {
  return request.lessonStep !== undefined
    ? `lesson:${request.scenarioId}:${request.lessonStep}`
    : request.dailyDate
      ? `daily:${request.dailyDate}:${request.scenarioId}`
      : `practice:${request.scenarioId}`;
}

export function readExerciseAttempt(
  request: ExerciseRequest,
  storage: Pick<Storage, 'getItem'> = localStorage,
): ExerciseAttempt | null {
  try {
    const identity = exerciseIdentity(request);
    const active = object(JSON.parse(storage.getItem(activeKey) || '{}'));
    const id = request.attemptId || active[identity];
    if (typeof id !== 'string' || !id.startsWith('primary-exercise-')) return null;
    const value = object(JSON.parse(storage.getItem(PREFIX + id) || 'null'));
    if (
      value.version !== 1 ||
      value.id !== id ||
      value.identity !== identity ||
      typeof value.title !== 'string' ||
      !isTopology(value.topology) ||
      typeof value.step !== 'number' ||
      !Number.isInteger(value.step) ||
      number(value.step, -1) < 0 ||
      typeof value.updatedAt !== 'number' ||
      !Number.isFinite(value.updatedAt)
    )
      return null;
    let evidence: ExerciseAttempt['evidence'];
    if (value.evidence !== undefined) {
      const proof = object(value.evidence);
      if (
        typeof proof.runInputKey !== 'string' ||
        !proof.runInputKey ||
        typeof proof.startMs !== 'number' ||
        !Number.isFinite(proof.startMs) ||
        proof.startMs < 0 ||
        typeof proof.endMs !== 'number' ||
        !Number.isFinite(proof.endMs) ||
        proof.endMs < proof.startMs ||
        typeof proof.completed !== 'number' ||
        !Number.isFinite(proof.completed) ||
        proof.completed <= 0 ||
        typeof proof.policyRefusalRps !== 'number' ||
        !Number.isFinite(proof.policyRefusalRps) ||
        proof.policyRefusalRps < 0
      )
        return null;
      evidence = {
        runInputKey: proof.runInputKey,
        startMs: proof.startMs,
        endMs: proof.endMs,
        completed: proof.completed,
        policyRefusalRps: proof.policyRefusalRps,
        ...(typeof proof.outcome === 'string' ? { outcome: proof.outcome } : {}),
      };
    }
    return {
      version: 1,
      id,
      identity,
      title: value.title,
      topology: value.topology,
      step: value.step,
      updatedAt: value.updatedAt,
      policyVersion:
        typeof value.policyVersion === 'number' ? value.policyVersion : undefined,
      decisions: Object.fromEntries(
        Object.entries(object(value.decisions)).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      ),
      ...(object(value.completion).version === 1 &&
      typeof object(value.completion).inputKey === 'string' &&
      typeof object(value.completion).outcome === 'string'
        ? {
            completion: {
              version: 1,
              policyVersion: number(object(value.completion).policyVersion, 0),
              inputKey: String(object(value.completion).inputKey),
              outcome: String(object(value.completion).outcome),
              taskCount: number(object(value.completion).taskCount, 0),
            },
          }
        : {}),
      ...(evidence ? { evidence } : {}),
    };
  } catch {
    return null;
  }
}

export function saveExerciseAttempt(
  attempt: ExerciseAttempt,
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage,
): void {
  const active = object(JSON.parse(storage.getItem(activeKey) || '{}'));
  storage.setItem(PREFIX + attempt.id, JSON.stringify(attempt));
  storage.setItem(
    activeKey,
    JSON.stringify({ ...active, [attempt.identity]: attempt.id }),
  );
}

const KINDS: Record<string, NodeKind> = {
  'network-lb': 'lb',
  'geo-dns': 'lb',
  waf: 'lb',
  'llm-gateway': 'lb',
  'ddos-shield': 'anycast',
  'wide-column': 'db',
  'distributed-sql': 'db',
  'ledger-db': 'db',
  'data-warehouse': 'db',
  'idempotency-store': 'db',
  'privacy-vault': 'db',
  'feature-store': 'cache',
  'timeseries-db': 'timeseriesdb',
  'cold-archive': 'coldstorage',
  'data-lake': 'objectstore',
  pubsub: 'pubsub',
  'dead-letter-queue': 'queue',
  'workflow-engine': 'queue',
  'cdc-connector': 'streambroker',
  'audit-log': 'streambroker',
  'circuit-breaker': 'service',
  'safety-filter': 'service',
  kms: 'service',
  'identity-provider': 'service',
  'consent-service': 'service',
  'coordination-service': 'service',
  'push-service': 'service',
  'email-provider': 'service',
  'sms-provider': 'service',
  'third-party-api': 'service',
  'hosted-llm-api': 'service',
  'video-transcoder': 'worker',
  'worker-pool': 'worker',
  'stream-processor': 'worker',
  'batch-cluster': 'worker',
  'regional-lb': 'lb',
  'global-lb': 'lb',
  'sql-replica': 'replica',
  'sharded-sql': 'db',
  'object-storage': 'objectstore',
  'maps-api': 'service',
  'payment-processor': 'service',
  'load-balancer': 'lb',
  'global-load-balancer': 'lb',
  'api-gateway': 'service',
  'rate-limiter': 'service',
  cdn: 'cdn',
  'edge-function': 'edgecompute',
  'edge-fn': 'edgecompute',
  'sql-primary': 'db',
  'sql-read-replica': 'replica',
  'kv-store': 'db',
  'document-db': 'db',
  'wide-column-db': 'db',
  'object-store': 'objectstore',
  'search-index': 'searchindex',
  'vector-db': 'vectordb',
  'graph-db': 'graphdb',
  'time-series-db': 'timeseriesdb',
  queue: 'queue',
  'job-queue': 'queue',
  'pub-sub': 'pubsub',
  'event-stream': 'streambroker',
  'stream-log': 'streambroker',
  'websocket-gateway': 'websocket',
};
const OMITTED_TOOLING = new Set([
  'metrics', 'alerting', 'pager', 'logs', 'traces', 'dashboards',
  'synthetic-probe', 'backups', 'disaster-recovery', 'ci-cd',
  'secrets-manager', 'feature-flags', 'config-service',
]);
const MODEL_LIMITATIONS: Partial<Record<NodeKind, string>> = {
  service:
    'generic service work and dependency calls, not identity/consent enforcement, cryptography, coordination, safety evaluation, provider protocols or model inference',
  worker:
    'generic worker work and dependency calls, not product compute, GPU inference or video codec/transcoding semantics',
  db:
    'generic database reads/writes, not product query engines, ledger invariants, durable idempotency, privacy enforcement, consensus or distributed transactions',
  cache:
    'generic cache behavior, not feature freshness, semantic similarity or product-specific cache guarantees',
  queue:
    'generic queue delivery, not dead-letter classification/redrive or durable workflow orchestration',
  streambroker:
    'generic stream buffering, not CDC cursors, exactly-once capture or tamper-evident audit retention; native tap links do not generate copied traffic',
  lb:
    'primary load-balancer routing/filtering, not geographic DNS placement, native WAF rules or LLM token/model governance',
  anycast:
    'primary Anycast admission scrubbing, not native attack schedules or Internet routing',
};
function primaryKind(type: string, catalog: NativeCatalog): NodeKind | null {
  const element = catalog.elementById.get(type);
  if (!element) return null;
  if (KINDS[type]) return KINDS[type];
  if (element.kind === 'source') return 'client';
  if (element.kind === 'compute') return type === 'vm-fleet' ? 'worker' : 'service';
  if (element.kind === 'cache') return 'cache';
  return KINDS[type] || null;
}
function spacedCoordinates(values: number[], gap: number): Map<number, number> {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const result = new Map<number, number>();
  let previous = sorted[0] ?? 0;
  let position = previous;
  for (const value of sorted) {
    position += Math.max(value - previous, value === previous ? 0 : gap);
    result.set(value, position);
    previous = value;
  }
  return result;
}

export function importExerciseGraph(
  graph: NativeGraph,
  catalog: NativeCatalog,
  requirements: Record<string, unknown>,
  traffic: Record<string, unknown>,
): { topology: Topology; limitations: string[] } {
  const limitations = new Set<string>([
    'This is an editable primary-Simulator exercise, not a native fixed-seed day or an official grade.',
    'The authored peak and source/read-write mix are imported. Native daily curves, attack schedules, per-client/key quotas, tenant fairness and business-operation SLOs are not reproduced.',
    'Native product capacity/latency assumptions become illustrative slots and service work; product replication, zones, pricing and availability are not equivalent measurements.',
    'Native operation-specific routing/completion masks and lookaside call sampling are not reproduced: primary dependencies may receive every read/write. Native host timeout/retry/backoff controls are omitted, not treated as equivalent per-operation policies.',
  ]);
  const sourceIds = new Set(graph.nodes.map((node) => node.id));
  if (
    sourceIds.size !== graph.nodes.length ||
    graph.edges.some((edge) => !sourceIds.has(edge.from) || !sourceIds.has(edge.to))
  )
    throw new Error(
      'The source graph has duplicate parts or missing link endpoints. Nothing was imported.',
    );
  const omitted = new Set<string>();
  for (const node of graph.nodes) {
    const element = catalog.elementById.get(node.type);
    if (!element || (!primaryKind(node.type, catalog) &&
      !OMITTED_TOOLING.has(node.type) && node.type !== 'autoscaler'))
      throw new Error(
        `“${node.label || element?.name || node.type}” (${node.type}) has no supported primary component adapter. The source design is unchanged; no partial design was imported.`,
      );
    if (OMITTED_TOOLING.has(node.type)) {
      omitted.add(node.id);
      limitations.add(
        `${node.label || element.name} (${node.type}): omitted operational/observability tooling and all incident links; its monitoring, recovery, deployment or configuration behavior is not simulated.`,
      );
    }
    if (node.type === 'autoscaler') omitted.add(node.id);
  }
  const xs = spacedCoordinates(
    graph.nodes.map((node) => node.x),
    NODE_W + 48,
  );
  const ys = spacedCoordinates(
    graph.nodes.map((node) => node.y),
    NODE_H + 48,
  );
  if (
    graph.nodes.some((node) => xs.get(node.x) !== node.x || ys.get(node.y) !== node.y)
  )
    limitations.add(
      'Authored row/column order is preserved, with spacing expanded for primary cards and connection ports. Saved primary edits retain their own positions.',
    );
  const sources = graph.nodes.filter(
    (node) => catalog.elementById.get(node.type)?.kind === 'source',
  );
  const weights = object(traffic.sources);
  const weight = (type: string) => Math.max(0, number(weights[type], 1));
  const weightSum = sources.reduce((sum, node) => sum + weight(node.type), 0);
  const peak = Math.max(1, Math.min(1_000_000, number(requirements.peakRps, 1000)));
  if (peak !== requirements.peakRps)
    limitations.add(
      'The primary offered-load range is 1–1,000,000/s; an absent or out-of-range authored peak uses the stated bounded import.',
    );
  const mix = object(requirements.mix);
  const read = Math.max(0, number(mix.read, 0)),
    write = Math.max(0, number(mix.write, 0));
  const writeRatio = read + write > 0 ? write / (read + write) : 0;
  if (Object.keys(mix).some((key) => key !== 'read' && key !== 'write'))
    limitations.add(
      'Named business operations other than read/write are retained in the brief, not modeled as equivalent primary operations.',
    );
  const nodes: SimNode[] = graph.nodes.filter((node) => !omitted.has(node.id)).map((node) => {
    const kind = primaryKind(node.type, catalog);
    const element = catalog.elementById.get(node.type);
    if (!kind || !element)
      throw new Error(
        `“${node.label || element?.name || node.type}” has no supported primary component adapter. The source design is unchanged; no partial design was imported.`,
      );
    const config = { ...defaultConfig(kind) };
    const representedKnobs = new Set<string>();
    const modelLimitation = MODEL_LIMITATIONS[kind];
    if (modelLimitation)
      limitations.add(
        `${node.label || element.name} (${node.type}): represented as ${kind} with ${modelLimitation}.`,
      );
    if (kind === 'client') {
      config.rps =
        peak * (weightSum > 0 ? weight(node.type) / weightSum : 1 / sources.length);
      config.readFraction = 1 - writeRatio;
      const timeout = node.knobs.timeoutMs;
      if (typeof timeout === 'number') {
        config.timeoutMs = timeout;
        representedKnobs.add('timeoutMs');
      }
      const retries = node.knobs.retries;
      if (typeof retries === 'number') {
        config.retries = retries;
        representedKnobs.add('retries');
      }
      if (typeof node.knobs.limitRps === 'number')
        limitations.add(
          `${node.label || element.name}: the source per-client ${node.knobs.limitRps}/s quota is not an aggregate offered-load cap; it is not applied as a per-key guarantee.`,
        );
    } else {
      config.readFraction = 1 - writeRatio;
      const serviceMs = Math.max(0.1, number(element.latencyMs?.p50, config.serviceMs));
      const nominalRps = element.capacity?.rps;
      config.serviceMs = serviceMs;
      if (nominalRps !== undefined)
        config.capacity = Math.max(1, Math.round((nominalRps * serviceMs) / 1000));
      if (['service', 'worker', 'cache', 'lb', 'db', 'cdn'].includes(kind))
        config.instances = Math.max(1, node.units);
      else if (node.units > 1)
        limitations.add(
          `${node.label || element.name}: ${node.units} native units are not represented by an equivalent distributed product.`,
        );
      if (kind === 'cache') {
        config.cacheReadPolicy = 'read-through';
        const ttlMs = Math.max(0, number(node.knobs.ttlSec, 300)) * 1000;
        config.cacheTtlMs = Math.min(120_000, ttlMs);
        if (config.cacheTtlMs !== ttlMs)
          limitations.add(
            `${node.label || element.name}: native cache TTL ${ttlMs}ms is bounded to the primary supported maximum 120000ms.`,
          );
        representedKnobs.add('ttlSec');
      }
      if (node.type === 'sharded-sql' || node.type === 'distributed-sql') {
        config.databaseSharding = 1;
        config.shardCount = Math.max(1, Math.min(64, Math.round(node.units)));
        config.shardCapacity = Math.min(512, config.capacity);
        if (config.shardCount !== node.units || config.shardCapacity !== config.capacity)
          limitations.add(
            `${node.label || element.name}: generic partitions are bounded to 64 shards and 512 slots per shard.`,
          );
        limitations.add(
          `${node.label || element.name}: one Database with generic key partitions, not distributed SQL, transactions or shard migration.`,
        );
      }
      if (node.type === 'api-gateway' || node.type === 'rate-limiter') {
        config.hostControls = defaultHostControls();
        const rate = number(node.knobs.limitRps, 100);
        representedKnobs.add('limitRps');
        if (node.type === 'rate-limiter')
          config.hostControls.rateLimiter = {
            enabled: true,
            config: { rateLimitRps: rate, burst: rate },
          };
        else
          config.hostControls.apiGateway = {
            enabled: true,
            config: { rateLimitRps: rate, burst: rate, authFailRate: 0, overheadMs: 2 },
          };
        limitations.add(
          `${node.label || element.name}: represented on the same Service node as aggregate host admission, not per-key counters or a standalone limiter.`,
        );
      }
      if (kind === 'lb') {
        config.lbCategory = node.type === 'network-lb' ? 'l4'
          : node.type === 'geo-dns' ? 'dns' : 'l7';
        if (node.type === 'waf') {
          config.lbWafEnabled = true;
          config.lbHeaderFilter = true;
        }
      }
      if (node.type === 'ddos-shield') config.ddosMitigation = true;
      if (node.type === 'circuit-breaker') {
        config.hostControls = defaultHostControls();
        config.hostControls.circuitBreaker!.enabled = true;
        limitations.add(
          `${node.label || element.name}: circuit breaker protects this Service's outgoing calls; native slow-call thresholds and breaker timing are not equivalent.`,
        );
      }
      if (node.knobs.autoscale !== undefined &&
        (kind === 'service' || kind === 'worker')) {
        representedKnobs.add('autoscale');
      }
    }
    const unrepresented = Object.keys(node.knobs).filter(
      (knob) => !representedKnobs.has(knob),
    );
    if (unrepresented.length)
      limitations.add(
        `${node.label || element.name} (${node.type}): omitted native controls: ${unrepresented.join(', ')}.`,
      );
    return {
      id: node.id,
      label: node.label || element.name,
      kind,
      config,
      x: xs.get(node.x)!,
      y: ys.get(node.y)!,
    };
  });
  for (const cache of nodes.filter((node) => node.kind === 'cache')) {
    const origins = graph.edges.filter((edge) =>
      edge.from === cache.id && (edge.kind === 'flow' || edge.kind === 'request') &&
      !omitted.has(edge.to),
    );
    if (origins.length !== 1 ||
      nodes.find((node) => node.id === origins[0].to)?.kind !== 'db') {
      cache.config.cacheReadPolicy = 'legacy';
      limitations.add(
        `${cache.label}: native cache origin is not one supported primary Database; uses illustrative legacy hit probability and forwards misses along authored links, not managed TTL/freshness or semantic/feature caching.`,
      );
    }
  }
  const controlledHosts = new Set<string>();
  for (const controller of graph.nodes.filter((node) => node.type === 'autoscaler')) {
    // Native normalization points control links from controller to compute.
    // Accept either direction for already typed graphs supplied by callers.
    const hosts = graph.edges.filter((edge) =>
      edge.from === controller.id || edge.to === controller.id,
    ).map((edge) => nodes.find((node) =>
      node.id === (edge.from === controller.id ? edge.to : edge.from),
    )).filter((node): node is SimNode =>
      !!node && (node.kind === 'service' || node.kind === 'worker') &&
      catalog.elementById.get(graph.nodes.find((source) => source.id === node.id)!.type)?.kind === 'compute',
    );
    if (!hosts.length)
      throw new Error(
        `“${controller.label || 'Autoscaler'}” has no connected supported compute host. Nothing was imported.`,
      );
    for (const host of hosts) controlledHosts.add(host.id);
    limitations.add(
      `${controller.label || 'Autoscaler'} (${controller.type}): attached as hostControls.autoscaler to ${hosts.map((host) => host.label).join(', ')}; standalone controller and incident links omitted.`,
    );
  }
  for (const host of nodes.filter((node) =>
    node.kind === 'service' || node.kind === 'worker',
  )) {
    const source = graph.nodes.find((node) => node.id === host.id)!;
    const authored = source.knobs.autoscale;
    if (authored === undefined && !controlledHosts.has(host.id)) continue;
    const policy = typeof authored === 'boolean' ? { on: authored } : object(authored);
    const min = Math.max(1, Math.min(512, Math.round(number(policy.min, source.units))));
    const max = Math.max(min, Math.min(512, Math.round(number(
      policy.max, catalog.elementById.get(source.type)!.units.max,
    ))));
    host.config.hostControls ??= defaultHostControls();
    host.config.hostControls.autoscaler = {
      enabled: authored === undefined ? true : policy.on !== false,
      config: {
        ...defaultHostControls().autoscaler!.config,
        minCapacity: min,
        maxCapacity: max,
        targetUtil: Math.max(0.01, Math.min(1, number(policy.targetUtil, 0.6))),
      },
    };
    limitations.add(
      `${host.label}: autoscaling uses a primary host fleet (bounds ${min}–${max}, maximum 512), not native measurement/boot/scale-in delays; native policy timing is not reproduced.`,
    );
    const omittedPolicy = Object.keys(policy).filter(
      (key) => !['on', 'min', 'max', 'targetUtil'].includes(key),
    );
    if (omittedPolicy.length)
      limitations.add(`${host.label}: omitted autoscale controls: ${omittedPolicy.join(', ')}.`);
  }
  const edges = graph.edges.filter((edge) =>
    !omitted.has(edge.from) && !omitted.has(edge.to),
  ).map((edge) => {
    const control = edge.kind !== 'flow' && edge.kind !== 'request';
    if (control)
      limitations.add(
        `Native ${edge.kind} links remain visible non-traffic links; their replication/control behavior is not modeled.`,
      );
    return {
      id: edge.id,
      from: edge.from,
      to: edge.to,
      weight: 1,
      ...(control ? { control: true } : {}),
    };
  });
  return { topology: { nodes, edges }, limitations: [...limitations] };
}

const compute = (node: SimNode) => node.kind === 'service' || node.kind === 'worker';
const outgoing = (topology: Topology, id: string) =>
  topology.edges.filter((edge) => edge.from === id && !edge.control && edge.weight > 0);
function pathsPass(
  topology: Topology,
  source: string,
  predicate: (node: SimNode) => boolean,
): boolean {
  const walk = (id: string, seen: Set<string>, met: boolean): boolean => {
    const node = topology.nodes.find((node) => node.id === id);
    if (!node || seen.has(id)) return false;
    const matched = met || predicate(node);
    const edges = outgoing(topology, id);
    if (!edges.length) return node.kind !== 'client' && matched;
    return edges.every((edge) => walk(edge.to, new Set([...seen, id]), matched));
  };
  return walk(source, new Set(), false);
}
function protectedHost(node: SimNode): boolean {
  if (!compute(node)) return false;
  const controls = node.config.hostControls;
  return !!(
    (controls?.rateLimiter?.enabled && controls.rateLimiter.config.rateLimitRps > 0) ||
    (controls?.apiGateway?.enabled && controls.apiGateway.config.rateLimitRps > 0)
  );
}
function cacheTaskUnmet(topology: Topology, from: string, to: string): string | null {
  const caches = topology.nodes.filter((node) => node.kind === 'cache');
  if (!caches.length) return 'Add a Cache for the existing App and Database.';
  const connected = caches.filter((cache) =>
    outgoing(topology, from).some((edge) => edge.to === cache.id),
  );
  if (!connected.length) return 'Connect the existing App output to the Cache input.';
  let issue =
    'Choose a managed Cache read policy and commit the change (Apply if shown).';
  for (const cache of connected) {
    if (
      !['cache-aside', 'read-through', 'stale-while-revalidate'].includes(
        cache.config.cacheReadPolicy ?? '',
      )
    )
      continue;
    if (
      (cache.config.cacheTtlMs !== undefined &&
        !Number.isFinite(cache.config.cacheTtlMs)) ||
      effectiveCacheTtlMs(cache.config) <= 0
    ) {
      issue =
        'Set Cache TTL to a positive, finite value; zero expires entries immediately.';
      continue;
    }
    const own = outgoing(topology, cache.id).filter(
      (edge) => topology.nodes.find((node) => node.id === edge.to)?.kind === 'db',
    );
    const aside = cache.config.cacheReadPolicy === 'cache-aside';
    if (own.length > 1) {
      issue =
        'Cache has multiple Database origins. Keep only the original Database origin.';
      continue;
    }
    const matching = aside
      ? outgoing(topology, from).some((edge) => edge.to === to) &&
        (own.length === 0 || own[0].to === to)
      : own.length === 1 && own[0].to === to;
    if (!matching) {
      issue = aside
        ? 'Connect App to the original Database for cache-aside; any Cache origin must match it.'
        : 'Connect Cache output to the original Database input for read-through.';
      continue;
    }
    const origin = inspectCacheOrigin(new Engine(topology, 1), topology, cache.id);
    if (!origin || origin.eligible === 0 || origin.unavailable !== 0) {
      issue =
        'Cache has an unavailable or ambiguous backing origin. Check its incoming owners and Database links.';
      continue;
    }
    // Check runtime delegation/suppression without changing the saved graph.
    const edges = topology.edges.filter(
      (edge) => !(edge.from === from && edge.to === to),
    );
    if (aside && own.length === 0)
      edges.push({ id: `cache-origin:${cache.id}`, from: cache.id, to, weight: 1 });
    const reachesOrigin = new Set([to]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const edge of edges) {
        if (
          !edge.control &&
          edge.weight > 0 &&
          reachesOrigin.has(edge.to) &&
          !reachesOrigin.has(edge.from)
        ) {
          reachesOrigin.add(edge.from);
          changed = true;
        }
      }
    }
    if (
      between(
        { ...topology, edges: edges.filter((edge) => reachesOrigin.has(edge.to)) },
        from,
        to,
        (candidate) => candidate.id === cache.id,
      )
    )
      return null;
    issue =
      'An alternate App-to-Database path bypasses Cache. Route that path through Cache or remove it.';
  }
  return issue;
}
function between(
  topology: Topology,
  from: string,
  to: string,
  predicate: (node: SimNode) => boolean,
): boolean {
  const walk = (id: string, seen: Set<string>, met: boolean): boolean => {
    const node = topology.nodes.find((node) => node.id === id);
    if (!node || seen.has(id)) return false;
    if (id === to) return met;
    const next = outgoing(topology, id);
    return (
      next.length > 0 &&
      next.every((edge) =>
        walk(edge.to, new Set([...seen, id]), met || predicate(node)),
      )
    );
  };
  return walk(from, new Set(), false);
}

export async function loadPrimaryExercise(
  request: ExerciseRequest,
): Promise<PrimaryExercise> {
  const saved = request.attemptId?.startsWith('primary-exercise-')
    ? readExerciseAttempt(request)
    : null;
  if (request.attemptId?.startsWith('primary-exercise-') && !saved)
    throw new Error(
      'That Simulator attempt is unavailable or belongs to another exercise. Its source and your personal design were not changed.',
    );
  let graph: NativeGraph, catalog: NativeCatalog, title: string;
  let requirements: Record<string, unknown>,
    traffic: Record<string, unknown>,
    requires: Record<string, unknown>;
  let lessonGoal: Record<string, unknown> | undefined;
  let brief = '',
    reviewPrompt = '';
  let scriptBeats: { waitFor?: Record<string, unknown> }[] = [];
  if (request.lessonStep !== undefined) {
    const lesson = rootLessonById.get(request.scenarioId);
    const step = lesson && lessonSteps(lesson)[request.lessonStep];
    if (!lesson || !step?.setup?.starter)
      throw new Error(
        'This lesson step has no authored exercise starter; its reading view remains available.',
      );
    const exercise = createRootLessonExperiment(lesson, step);
    graph = exercise.sim.getGraph();
    catalog = exercise.catalog;
    title = lesson.title;
    requirements = object(step.setup.requirements);
    traffic = object(step.setup.traffic);
    requires = {};
    lessonGoal = step.goal;
    scriptBeats = step.beats ?? [];
    exercise.stop();
  } else {
    const session = await createNativePracticeSession(
      request.scenarioId,
      saved ? undefined : request.attemptId,
      { dailyDate: request.dailyDate },
    );
    graph = session.graph;
    catalog = session.catalog;
    title = session.details.title;
    requirements = object(session.problem.requirements);
    traffic = object(session.problem.traffic);
    requires = object(session.problem.requires);
    const authored = object(session.problem);
    brief = typeof authored.brief === 'string' ? authored.brief : '';
    const correctness = object(authored.correctness);
    reviewPrompt = typeof correctness.prompt === 'string' ? correctness.prompt : '';
    session.dispose();
  }
  const imported = importExerciseGraph(graph, catalog, requirements, traffic);
  const peak = number(requirements.peakRps, 1000);
  const mix = object(requirements.mix);
  const mixText = Object.entries(mix)
    .filter(([, value]) => typeof value === 'number')
    .map(([name, value]) => `${Math.round(Number(value) * 100)}% ${name}`)
    .join(', ');
  const latencyTarget = number(object(requirements.latencyP99Ms).default, 0);
  const availabilityTarget = number(requirements.availability, 0);
  const targetText = [
    latencyTarget > 0 ? `p99 ≤ ${latencyTarget}ms` : '',
    availabilityTarget > 0
      ? `success share ≥ ${(availabilityTarget * 100).toFixed(2)}%`
      : '',
  ]
    .filter(Boolean)
    .join(' and ');
  const comparison = (snapshot: SimSnapshot | null): string => {
    if (!snapshot || snapshot.system.offeredRps <= 0)
      return 'Not yet observed: run at the authored load; no target is marked met.';
    const s = snapshot.system;
    const share = Math.min(1, s.goodputRps / s.offeredRps);
    const met =
      s.goodputRps > 0 &&
      (!latencyTarget || s.p99 <= latencyTarget) &&
      (!availabilityTarget || share >= availabilityTarget);
    return (
      `${targetText ? (met ? 'Sampled target met' : 'Target missed') : 'Investigation recorded'}: ` +
      `${s.offeredRps.toFixed(0)}/s offered, ${s.goodputRps.toFixed(0)}/s successful, ` +
      `${(share * 100).toFixed(2)}% sampled success share, ` +
      `${s.goodputRps > 0 ? `${s.p99.toFixed(1)}ms p99` : 'p99 unobserved'}. ` +
      `${targetText ? `Brief target: ${targetText}. ` : ''}This is a primary sample, not a native day/held-SLO grade. Completing the investigation does not mean its target was met.`
    );
  };
  const sourceIds = imported.topology.nodes
    .filter((node) => node.kind === 'client')
    .map((node) => node.id);
  const limiter =
    request.scenarioId === 'rate-limiter-service' ||
    request.scenarioId === 'rate-limiting';
  const limiterLesson =
    request.scenarioId === 'rate-limiting' && request.lessonStep !== undefined;
  const starterComputeIds = new Set(
    imported.topology.nodes.filter(compute).map((node) => node.id),
  );
  const starterStoreIds = imported.topology.nodes
    .filter((node) => node.kind === 'db')
    .map((node) => node.id);
  const workload = (topology: Topology) =>
    sourceIds.length > 0 &&
    sourceIds.every(
      (id) =>
        pathsPass(topology, id, compute) &&
        (!limiterLesson ||
          (pathsPass(
            topology,
            id,
            (node) => compute(node) && !starterComputeIds.has(node.id),
          ) &&
            [...starterComputeIds, ...starterStoreIds].every((required) =>
              pathsPass(topology, id, (node) => node.id === required),
            ))),
    );
  const steps: ExampleTask['steps'][number][] = [
    {
      text: limiterLesson
        ? 'Add an admission Service or Worker between Users and the existing App servers. Keep the four-unit app and its Database.'
        : `Build the workload for ${title}: ${peak.toLocaleString('en-US')}/s at peak${mixText ? ` (${mixText})` : ''}. Add a Service or Worker; the authored starter is not an answer graph.`,
      when: [],
      action: { kind: 'build' },
      criteria: limiterLesson
        ? 'A new Service or Worker exists in addition to the authored app; the pre-existing app alone does not pass.'
        : 'At least one real Service or Worker exists on this editable canvas.',
    },
    {
      text: limiterLesson
        ? 'Replace the direct Users → App link with Users → admission host → App, retaining App → Database.'
        : 'Connect every authored client to the workload using the diagram’s output and input ports.',
      when: [],
      criteria:
        'Every positive-weight client route reaches a Service or Worker; an isolated component or an unwired source does not pass.',
    },
  ];
  const checks: PrimaryExercise['check'][] = [
    (_step, topology) =>
      topology.nodes.some(
        (node) => compute(node) && (!limiterLesson || !starterComputeIds.has(node.id)),
      ),
    (_step, topology) => workload(topology),
  ];
  const unmetChecks = new Map<number, (topology: Topology) => string | null>();
  if (limiter) {
    steps.push({
      text: 'Open Workload controls on the connected Service/Worker. Enable Rate limiting or Gateway with a nonzero admission limit on every traffic path. This is aggregate protection, not the authored per-key quota.',
      action: { kind: 'inspect-workload' },
      when: [],
      criteria:
        'Every source-to-terminal route passes an enabled host admission limit. Bypass links and detached limiters fail.',
    });
    checks.push(
      (_step, topology) =>
        sourceIds.length > 0 &&
        workload(topology) &&
        sourceIds.every((id) =>
          pathsPass(
            topology,
            id,
            (node) =>
              protectedHost(node) &&
              (!limiterLesson || !starterComputeIds.has(node.id)),
          ),
        ),
    );
  } else {
    for (const [operation, raw] of Object.entries(requires)) {
      const groups = Array.isArray(raw) ? raw : [];
      for (const group of groups) {
        const alternatives = Array.isArray(group)
          ? group.filter((id): id is string => typeof id === 'string')
          : [];
        if (!alternatives.length) continue;
        const names = alternatives
          .map((id) => catalog.elementById.get(id)?.name || id)
          .join(' or ');
        steps.push({
          text: `Implement the declared ${operation} responsibility with ${names} on the traffic paths.`,
          when: [],
          criteria:
            'Every source route reaches one supported component for this responsibility; native business-operation grades remain separate.',
        });
        checks.push(
          (_step, topology) =>
            sourceIds.length > 0 &&
            sourceIds.every((id) =>
              pathsPass(topology, id, (node) =>
                alternatives.some((type) => {
                  if (type === 'rate-limiter' || type === 'api-gateway')
                    return protectedHost(node);
                  return type === 'cdn' ? node.kind === 'cdn' : false;
                }),
              ),
            ),
        );
        if (
          !alternatives.every((type) =>
            ['rate-limiter', 'api-gateway', 'cdn'].includes(type),
          )
        ) {
          const key = `responsibility:${operation}:${steps.length}`;
          steps[steps.length - 1] = {
            text: `Self-review the ${operation} design decision for ${title}. ${names} is not represented as a proven business capability by a generic Simulator node.`,
            when: [],
            review: {
              key,
              prompt:
                reviewPrompt ||
                `At ${peak}/s (${mixText}), explain how ${names} would meet the ${operation} responsibility, its failure handling, and which behavior remains outside this simulation.`,
            },
            criteria:
              'Save a scenario-specific explanation (at least 20 characters). This records self-review, not an automatically proven mechanism or a native grade.',
          };
          checks[checks.length - 1] = (_step, topology, _snapshot, decisions) =>
            workload(topology) && (decisions?.[key]?.trim().length ?? 0) >= 20;
        }
      }
    }
  }
  if (
    !limiter &&
    request.lessonStep === undefined &&
    Object.keys(requires).length === 0
  ) {
    const focus =
      number(mix.read, 0) >= 0.7
        ? 'cache freshness and backing-store capacity for the read-heavy workload'
        : number(mix.write, 0) >= 0.3
          ? 'write acknowledgements, queue pressure and durability assumptions'
          : 'resource isolation and failure handling across the mixed workload';
    steps.push({
      text: `Justify a design decision for ${title} at ${peak}/s: ${focus}.`,
      when: [],
      review: {
        key: 'architecture',
        prompt: `${brief} ${reviewPrompt || `Explain one concrete configuration or wiring choice for ${mixText || 'this workload'}, predict its bottleneck, and identify an unmodeled promise.`}`,
      },
      criteria:
        'A written self-review is retained for review, not automatically judged correct. The following run compares the actual primary sample with the authored target.',
    });
    checks.push(
      (_step, topology, _snapshot, decisions) =>
        workload(topology) && (decisions?.architecture?.trim().length ?? 0) >= 20,
    );
  }
  const placement = object(lessonGoal?.between);
  const placementTypes =
    typeof placement.type === 'string'
      ? [placement.type]
      : Array.isArray(placement.types)
        ? placement.types.filter((type): type is string => typeof type === 'string')
        : [];
  if (
    !limiterLesson &&
    placementTypes.length &&
    typeof placement.from === 'string' &&
    typeof placement.to === 'string'
  ) {
    const from = placement.from,
      to = placement.to;
    const name = (id: string) =>
      imported.topology.nodes.find((node) => node.id === id)?.label || id;
    steps.push({
      text: `Implement the lesson’s ${placementTypes.map((type) => catalog.elementById.get(type)?.name || type).join(' or ')} mechanism between ${name(from)} and ${name(to)}.`,
      when: [],
      action: { kind: 'build' },
      criteria:
        'The actual directed paths between the authored endpoints use the requested mechanism, with no bypass. This checks placement, not the separate native held-metric goal.',
    });
    checks.push((_step, topology) =>
      between(topology, from, to, (node) =>
        placementTypes.some((type) =>
          type === 'circuit-breaker'
            ? compute(node) && !!node.config.hostControls?.circuitBreaker?.enabled
            : primaryKind(type, catalog) === node.kind,
        ),
      ),
    );
  }
  if (
    request.lessonStep !== undefined &&
    ['autoscaling', 'sharding'].includes(request.scenarioId)
  ) {
    const sharding = request.scenarioId === 'sharding';
    steps.push({
      text: sharding
        ? 'Enable generic key partitions on the same Database and inspect partition pressure; this is not a distributed SQL product.'
        : 'Enable host-owned Autoscaler on the app fleet and inspect its configured instance bounds.',
      when: [],
      criteria: sharding
        ? 'A Database has active generic sharding and more than one partition.'
        : 'An actual Service/Worker has an enabled host Autoscaler.',
    });
    checks.push((_step, topology) =>
      topology.nodes.some((node) =>
        sharding
          ? node.kind === 'db' &&
            node.config.databaseSharding === 1 &&
            (node.config.shardCount ?? 1) > 1
          : compute(node) && !!node.config.hostControls?.autoscaler?.enabled,
      ),
    );
  }
  if (request.scenarioId === 'intro' && request.lessonStep !== undefined) {
    steps.length = 0;
    checks.length = 0;
    const app = imported.topology.nodes.find(
      (node) => graph.nodes.find((n) => n.id === node.id)?.type === 'vm-fleet',
    );
    const scaleBeat = scriptBeats.find((beat) => beat.waitFor?.knob === 'units');
    const min = number(scaleBeat?.waitFor?.min, 5);
    const node = (topology: Topology) => topology.nodes.find((n) => n.id === app?.id);
    const scale = (topology: Topology) =>
      !!node(topology) && (node(topology)!.config.instances ?? 1) >= min;
    steps.push({
      text: `Set Starting instances on the original App VM fleet to ${min}. A live autoscaled fleet of ${min} with a saved starting count of 1 does not satisfy this configured-count task.`,
      when: [],
      action: { kind: 'select', node: app?.id ?? 'app' },
      criteria: `The original App VM fleet has at least ${min} configured instances. Edit Starting instances; the live serving count is separate.`,
    });
    checks.push((_step, topology) => scale(topology));
    for (const beat of scriptBeats) {
      const wait = beat.waitFor;
      if (
        wait?.action !== 'place' ||
        !Array.isArray(wait.path) ||
        typeof wait.path[0] !== 'string' ||
        typeof wait.path[1] !== 'string'
      )
        continue;
      const from = wait.path[0],
        to = wait.path[1];
      if (wait.type === 'regional-lb') {
        steps.push({
          text: 'Insert a Load balancer on Users → App. Remove the direct bypass.',
          when: [],
          action: { kind: 'build' },
          criteria: 'Every directed Users-to-App path passes a real Load balancer.',
        });
        checks.push((_step, topology) =>
          between(topology, from, to, (n) => n.kind === 'lb'),
        );
      } else if (wait.type === 'cache') {
        steps.push({
          text: 'Insert and configure a managed Cache for App → Database. Choose read-through or cache-aside wiring, not a label-only legacy cache.',
          when: [],
          action: { kind: 'build' },
          criteria:
            'Managed policy and positive TTL, with the original Database as the unique eligible origin. Read-through owns Cache → Database; cache-aside can delegate through App’s matching Database branch. The runtime suppresses that matching owner branch, not unrelated dependencies.',
        });
        unmetChecks.set(checks.length, (topology) =>
          cacheTaskUnmet(topology, from, to),
        );
        checks.push((_step, topology) => cacheTaskUnmet(topology, from, to) === null);
      }
    }
    steps.push({
      text: 'Enable host-owned Autoscaler on the existing App fleet with valid instance bounds that support five instances.',
      when: [],
      action: { kind: 'select', node: app?.id ?? 'app' },
      criteria:
        'The authored App has an enabled Autoscaler, positive ordered instance bounds, a maximum of at least five, and a target utilization between zero and one. Native traffic-day provisioning evidence remains separate.',
    });
    checks.push((_step, topology) => {
      const control = node(topology)?.config.hostControls?.autoscaler;
      return (
        !!control?.enabled &&
        control.config.minCapacity > 0 &&
        control.config.maxCapacity >= min &&
        control.config.minCapacity <= control.config.maxCapacity &&
        control.config.targetUtil > 0 &&
        control.config.targetUtil <= 1
      );
    });
  }
  const designChecks = [...checks];
  steps.push({
    text: `Run at the authored ${peak.toLocaleString('en-US')}/s peak, then pause and compare ${targetText || 'actual completions and latency'}. Record the investigation even when its target is missed; no native grade is awarded.`,
    when: [],
    action: { kind: 'run' },
    criteria: limiter
      ? 'At least 10 simulated seconds, actual completions, and observed host-policy refusals on the protected paths.'
      : 'At least 10 simulated seconds and actual completed requests on the required connected paths.',
  });
  checks.push(
    (_step, topology, snapshot, decisions) =>
      !!snapshot &&
      snapshot.system.timeMs >= 10_000 &&
      sourceIds.some((id) => (snapshot.nodes[id]?.totalCompleted ?? 0) > 0) &&
      workload(topology) &&
      sourceIds.reduce(
        (sum, id) => sum + (topology.nodes.find((n) => n.id === id)?.config.rps ?? 0),
        0,
      ) >=
        peak * 0.999 &&
      designChecks.every((check) => check(0, topology, snapshot, decisions)) &&
      (!limiter ||
        (sourceIds.every((id) => pathsPass(topology, id, protectedHost)) &&
          Object.values(snapshot.nodes).some(
            (node) =>
              number(node.hostControls?.rateLimiter?.throttledRate, 0) > 0 ||
              number(node.hostControls?.apiGateway?.throttledRate, 0) > 0,
          ))),
  );
  if (lessonGoal)
    imported.limitations.push(
      `Authored lesson goal retained separately: ${JSON.stringify(lessonGoal)}. Completing these primary tasks does not certify the native held-availability goal or update its official goalReached flag.`,
    );
  const attempt: ExerciseAttempt =
    saved?.policyVersion === PRIMARY_POLICY_VERSION
      ? saved
      : {
          version: 1,
          id: `primary-exercise-${crypto.randomUUID()}`,
          identity: exerciseIdentity(request),
          title,
          topology: saved?.topology ?? imported.topology,
          policyVersion: PRIMARY_POLICY_VERSION,
          step: 0,
          updatedAt: Date.now(),
        };
  if (saved && saved.policyVersion !== PRIMARY_POLICY_VERSION)
    imported.limitations.push(
      'The prior attempt and its progress are retained. Revised task policy starts a new editable copy of your saved design; old generic completion cannot unlock an authored exercise.',
    );
  if (attempt.step > steps.length)
    throw new Error(
      'The saved task sequence is incompatible; the edited design is retained, not reimported.',
    );
  if (
    attempt.step === steps.length &&
    (!attempt.completion ||
      attempt.completion.policyVersion !== PRIMARY_POLICY_VERSION ||
      attempt.completion.taskCount !== steps.length ||
      !primaryCompletionMatches(attempt.topology, attempt.completion))
  ) {
    attempt.step = steps.length - 1;
    attempt.completion = undefined;
    imported.limitations.push(
      'The saved design is retained, but its final completion proof is missing or stale. Collect a fresh observation for the revised checks.',
    );
  }
  return {
    request,
    attempt,
    sourceIds,
    limitations: imported.limitations,
    comparison,
    unmet: (step, topology) => unmetChecks.get(step)?.(topology) ?? null,
    task: {
      presetId: attempt.identity,
      goal: title,
      steps,
      learned:
        'Editable exercise and primary observations saved. Native fixed-seed grades and lesson goals were not replaced.',
    },
    check: (step, topology, snapshot, decisions) =>
      checks[step]?.(step, topology, snapshot, decisions) ?? false,
  };
}
