import { defaultConfig, PRESETS } from '../sim/presets';
import type { NodeConfig, NodeKind, SimNode, Topology } from '../sim/types';

export type UseCaseId = 'url-shortener' | 'chat' | 'social-feed' | 'rate-limiter';

export interface UrlShortenerWorkload {
  peakRps: number;
  readFraction: number;
}

/** Editable reference inputs, not learning-engine requirements or scoring rules. */
export interface ScenarioBrief {
  workload: {
    monthlyPeople?: number;
    peakRps?: number;
    readFraction?: number;
    averageCreatesPerSecond?: number;
    audience?: {
      northAmerica: number;
      europe: number;
      home: 'northAmerica' | 'europe';
    };
    clientRates: {
      nodeId: string;
      label: string;
      rps: number;
      unit: 'requests/s' | 'connections/s';
    }[];
  };
  goals: {
    latencyP99Ms?: number;
    successFraction?: number;
    acknowledgedWrites?: 'no-loss';
    maxReadQueueAgeSeconds?: number;
    maxWriteQueueAgeSeconds?: number;
    monthlyBudgetUsd?: number;
  };
  sizing: {
    shortCodeCharacters?: number;
    storedLinkKB?: number;
    illustrativeRpsPerServer?: number;
    resolveApiInstances?: number;
    createApiInstances?: number;
    notes: string[];
  };
}

type ReadonlyDeep<T> = T extends object
  ? { readonly [K in keyof T]: ReadonlyDeep<T[K]> }
  : T;

export interface UseCaseDesign {
  readonly id: UseCaseId;
  readonly title: string;
  readonly problem: string;
  readonly keyChoice: string;
  readonly practiceId?: string;
  readonly sourcePresetId?: string;
  readonly modelLimitations: readonly string[];
  readonly briefDefaults: ReadonlyDeep<ScenarioBrief>;
}

export interface EditableUseCaseDesign<Id extends UseCaseId = UseCaseId> {
  id: Id;
  brief: ScenarioBrief;
  topology: Topology;
}

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function node(
  id: string,
  kind: NodeKind,
  label: string,
  x: number,
  y: number,
  config: Partial<NodeConfig>,
): SimNode {
  return { id, kind, label, x, y, config: { ...defaultConfig(kind), ...config } };
}

const edge = (from: string, to: string) => ({
  id: `${from}>${to}`,
  from,
  to,
  weight: 1,
});

// Standalone design: deliberately not registered as a generic PRESET.
const shortener: Topology = {
  nodes: [
    node('creators', 'client', 'Create a short link (writes)', 40, 100, {
      rps: 50,
      timeoutMs: 2000,
    }),
    node('redirects', 'client', 'Resolve a short link (reads)', 40, 340, {
      rps: 4950,
      timeoutMs: 2000,
    }),
    node('create-api', 'service', 'Link creation API', 320, 100, {
      instances: 1,
      capacity: 12,
      serviceMs: 10,
      serviceCv: 0.2,
      queueLimit: 1024,
    }),
    node('resolve-api', 'service', 'Redirect resolution API', 320, 340, {
      instances: 6,
      capacity: 12,
      serviceMs: 10,
      serviceCv: 0.2,
      queueLimit: 4096,
    }),
    node('redirect-cache', 'cache', 'Redirect cache: miss-only lookup', 600, 340, {
      capacity: 128,
      serviceMs: 2,
      serviceCv: 0.2,
      queueLimit: 4096,
      hitRate: 0,
      readFraction: 1,
      cacheReadPolicy: 'cache-aside',
      cacheWritePolicy: 'write-around',
      cacheTtlMs: 120000,
      cacheInvalidationMs: 0,
    }),
    node('links-db', 'db', 'Authoritative link mappings', 880, 100, {
      capacity: 64,
      serviceMs: 10,
      serviceCv: 0.2,
      queueLimit: 4096,
      readFraction: 0,
      lockMs: 1,
      flushEveryMs: 0,
    }),
  ],
  edges: [
    edge('creators', 'create-api'),
    edge('create-api', 'links-db'),
    edge('redirects', 'resolve-api'),
    edge('resolve-api', 'redirect-cache'),
    // The managed cache delegates cold reads to this API edge, not parallel fanout.
    edge('resolve-api', 'links-db'),
    edge('redirect-cache', 'links-db'),
  ],
};

function matchingPreset(id: string): Topology {
  const preset = PRESETS.find((candidate) => candidate.id === id);
  if (!preset) throw new Error(`Missing use-case source preset: ${id}`);
  return structuredClone(preset.topology);
}

const topologies: Record<UseCaseId, Topology> = {
  'url-shortener': shortener,
  chat: matchingPreset('whatsapp'),
  'social-feed': matchingPreset('twitter'),
  'rate-limiter': matchingPreset('rate-limited-api'),
};

function clientRates(topology: Topology): ScenarioBrief['workload']['clientRates'] {
  return topology.nodes
    .filter((candidate) => candidate.kind === 'client')
    .map((candidate) => ({
      nodeId: candidate.id,
      label: candidate.label,
      rps: candidate.config.rps,
      unit: candidate.id === 'churn' ? 'connections/s' : 'requests/s',
    }));
}

/** A small separate catalog of worked topologies, not all Practice problems. */
export const USE_CASE_DESIGNS: readonly UseCaseDesign[] = freeze([
  {
    id: 'url-shortener',
    title: 'URL shortener',
    problem: 'Create a compact link once, then resolve it quickly on every visit.',
    keyChoice:
      'Separate creation from resolution; retain hot mappings and read the authority only on a miss.',
    practiceId: 'url-shortener',
    modelLimitations: [
      'The engine reuses 64 simulated keys. Creates update versions of those keys; they do not allocate unique, immutable link records.',
      'Seven-character code generation, collision checking, URL validation, HTTP redirects and click analytics are not implemented.',
      'Direct creation writes wait for the DB; zero flush delay avoids modeled unflushed loss, but does not prove durable storage, recovery or no lost acknowledged links.',
      'Immediate cache invalidation is an idealized notification for writes to reused keys. Real immutable links would not need invalidation after creation.',
      'Audience geography, monthly people, average creates, record size, queue-age goals and budget are brief inputs, not simulated constraints. No geographic placement is applied.',
      'The API fleet is illustrative. Slots, service time and downstream waits determine engine capacity, not the reference requests-per-server number.',
    ],
    briefDefaults: {
      workload: {
        monthlyPeople: 50000000,
        peakRps: 5000,
        readFraction: 0.99,
        averageCreatesPerSecond: 20,
        audience: { northAmerica: 0.7, europe: 0.3, home: 'northAmerica' },
        clientRates: clientRates(shortener),
      },
      goals: {
        latencyP99Ms: 200,
        successFraction: 0.999,
        acknowledgedWrites: 'no-loss',
        maxReadQueueAgeSeconds: 900,
        maxWriteQueueAgeSeconds: 3600,
        monthlyBudgetUsd: 12000,
      },
      sizing: {
        shortCodeCharacters: 7,
        storedLinkKB: 0.5,
        illustrativeRpsPerServer: 1000,
        resolveApiInstances: 6,
        createApiInstances: 1,
        notes: [
          'User reference inputs override the Practice latency/budget only here; canonical Practice authoring and scores are unchanged.',
          'Average creation rate is supplied independently, not inferred from monthly people or peak traffic.',
          'Six resolution instances provide illustrative headroom; creation has its own instance.',
          'Costs require separately supplied official rates; the monthly cap is not a cost estimate.',
        ],
      },
    },
  },
  {
    id: 'chat',
    title: 'Store-and-forward chat',
    problem:
      'Deliver messages to connected recipients and hold them while a phone is offline.',
    keyChoice:
      'Keep message delivery, connection admission and media traffic on separate paths.',
    sourcePresetId: 'whatsapp',
    modelLimitations: [
      'The existing topology uses a weighted 70/30 online/offline split, not real presence or recipient lookup.',
      'Offline storage is a simulated queue, not durable messaging; encryption, ordering and multi-device delivery are not implemented.',
      'Connection churn and the 600-message burst every 30 seconds are illustrative loads, not monthly audience or production peaks.',
    ],
    briefDefaults: {
      workload: { clientRates: clientRates(topologies.chat) },
      goals: {},
      sizing: {
        notes: [
          '1,800 gateway connections held for roughly 30 seconds each.',
          'Offline reconnect drain: four worker slots at 20 ms; 70/30 is recipient availability, not geography.',
          'Unknown audience, SLOs and budget are intentionally left unset.',
        ],
      },
    },
  },
  {
    id: 'social-feed',
    title: 'Social feed fan-out',
    problem: 'Keep timeline reads fast while posts trigger background delivery work.',
    keyChoice:
      'Move fan-out off the read path and inspect consumer lag as well as request success.',
    sourcePresetId: 'twitter',
    modelLimitations: [
      'The inherited timeline cache uses legacy probabilistic hits, not materialized per-user timelines or measured content freshness.',
      'Fan-out work and a 200-job celebrity burst every 20 seconds approximate delivery cost; real follower lists and ranking are absent.',
      'Search ingestion and timeline queries are modeled traffic, not a complete product or a durable post-commit transaction.',
    ],
    briefDefaults: {
      workload: { clientRates: clientRates(topologies['social-feed']) },
      goals: {},
      sizing: {
        notes: [
          'Gateway weights route five parts timeline to one part search.',
          'Eight firehose partitions; fan-out work costs 120 ms per delivery.',
          'Write admission: 90 requests/s with a 120-token burst. Unknown product SLOs and audience remain unset.',
        ],
      },
    },
  },
  {
    id: 'rate-limiter',
    title: 'Rate-limited API',
    problem:
      'Protect a finite API from callers that offer more work than it can serve.',
    keyChoice:
      'Admit a bounded sustained rate and burst before requests occupy API and database slots.',
    sourcePresetId: 'rate-limited-api',
    modelLimitations: [
      'API Server owns its inbound Rate limiting control. One simulated token bucket protects that host; distributed counters, per-user fairness, authentication and HTTP 429 responses are not implemented.',
      'Refused traffic counts as failure; admission limits are not an all-offered-request availability guarantee.',
    ],
    briefDefaults: {
      workload: { clientRates: clientRates(topologies['rate-limiter']) },
      goals: {},
      sizing: {
        notes: [
          'Admission: 200 requests/s and a 200-token burst against 150 requests/s offered.',
          'API: nine slots at 25 ms; database: twelve slots at 12 ms, with its inherited read/write mix.',
          'No audience, average demand, production peak or product SLO is inferred from this illustrative load.',
        ],
      },
    },
  },
] satisfies UseCaseDesign[]);

function validateTopology(topology: Topology): void {
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  for (const candidate of topology.nodes) {
    if (!candidate.id || nodeIds.has(candidate.id))
      throw new Error('Invalid use-case node identity');
    nodeIds.add(candidate.id);
    if (
      !Number.isFinite(candidate.x) ||
      !Number.isFinite(candidate.y) ||
      Object.values(candidate.config).some(
        (value) => typeof value === 'number' && !Number.isFinite(value),
      ) ||
      candidate.config.capacity <= 0 ||
      candidate.config.rps < 0
    )
      throw new Error(`Invalid use-case node config: ${candidate.id}`);
  }
  for (const candidate of topology.edges) {
    if (
      !candidate.id ||
      edgeIds.has(candidate.id) ||
      !nodeIds.has(candidate.from) ||
      !nodeIds.has(candidate.to) ||
      !Number.isFinite(candidate.weight) ||
      candidate.weight <= 0
    )
      throw new Error('Invalid use-case edge');
    edgeIds.add(candidate.id);
  }
  if (
    topology.chaos?.targets.some(
      (id) =>
        !(topology.chaos?.kind === 'network-partition' ? edgeIds : nodeIds).has(id),
    )
  )
    throw new Error('Invalid use-case chaos target');
}

for (const topology of Object.values(topologies)) {
  validateTopology(topology);
  freeze(topology);
}

/** Fresh standalone copy; local IDs are preserved so inherited notes/fault/chaos targets stay valid. */
export function createUseCaseDesign<Id extends UseCaseId>(
  id: Id,
): EditableUseCaseDesign<Id> {
  const entry = USE_CASE_DESIGNS.find((candidate) => candidate.id === id);
  if (!entry) throw new Error(`Unknown use-case design: ${id}`);
  const topology = structuredClone(topologies[id]);
  validateTopology(topology);
  return { id, topology, brief: structuredClone(entry.briefDefaults) as ScenarioBrief };
}

/** Exact local Practice route; metadata is not a Practice solution or score override. */
export function getUseCasePracticeHref(id: UseCaseId): string | undefined {
  const practiceId = USE_CASE_DESIGNS.find((entry) => entry.id === id)?.practiceId;
  return practiceId
    ? `${import.meta.env.BASE_URL}learning/#/practice/${encodeURIComponent(practiceId)}`
    : undefined;
}

/** Explicit, pure opt-in mapping of peak/mix only. Other brief edits do not silently change the run. */
export function withUrlShortenerWorkload(
  design: EditableUseCaseDesign<'url-shortener'>,
  workload: UrlShortenerWorkload,
): EditableUseCaseDesign<'url-shortener'> {
  if (
    design.id !== 'url-shortener' ||
    !Number.isFinite(workload.peakRps) ||
    workload.peakRps < 0 ||
    !Number.isFinite(workload.readFraction) ||
    workload.readFraction < 0 ||
    workload.readFraction > 1
  )
    throw new Error('Invalid URL-shortener workload');
  const copy = structuredClone(design);
  validateTopology(copy.topology);
  const creators = copy.topology.nodes.find((candidate) => candidate.id === 'creators');
  const redirects = copy.topology.nodes.find(
    (candidate) => candidate.id === 'redirects',
  );
  if (creators?.kind !== 'client' || redirects?.kind !== 'client')
    throw new Error('Missing URL-shortener workload clients');
  redirects.config.rps = Number((workload.peakRps * workload.readFraction).toFixed(4));
  creators.config.rps = Number((workload.peakRps - redirects.config.rps).toFixed(4));
  copy.brief.workload.peakRps = Number(workload.peakRps.toFixed(4));
  copy.brief.workload.readFraction = workload.readFraction;
  copy.brief.workload.clientRates = clientRates(copy.topology);
  return copy;
}
