// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { Engine } from '../sim/engine';
import { makeNode } from '../sim/presets';
import { defaultHostControls } from '../sim/host-controls';
import { getPracticeCatalog } from './scenario-catalog';
import {
  loadPrimaryExercise,
  readExerciseAttempt,
  importExerciseGraph,
  saveExerciseAttempt,
} from './primary-exercise';
import { createNativePracticeSession, loadNativeWorkedGraph } from './native-practice-session';
import { nativeActivityUrl, readNativeActivity } from '../native-activity';
import { rootLessons, lessonSteps } from '../learn/root-learn';
import { createRootLessonExperiment } from '../learn/root-lesson-experiment';
import { NODE_W } from '../components/Canvas';
import { DEFAULT_CACHE_TTL_MS, effectiveCacheTtlMs } from '../sim/behaviour-cache';
import { runInputKey } from '../sim/measured-run';
import {
  readPrimaryLessonCompletion,
  PRIMARY_POLICY_VERSION,
} from './exercise-completion';
import { checkedStep, createRootLearnProgress } from '../learn/root-learn';
import { isTopology } from '../clipboard';
import { variantId } from '../../learning/ui/shell/native-designs.js';
import type { NativeGraph } from '../../learning/sim/engine.js';
import type { NodeKind } from '../sim/types';

const workedDocuments = import.meta.glob<{
  editorial: { designs: { name: string; graph: unknown }[] };
}>('../../learning/content/data/p/*.json', { eager: true, import: 'default' });
const workedVariants = Object.entries(workedDocuments).flatMap(([filename, problem]) =>
  problem.editorial.designs.map((design) => ({
    filename,
    scenarioId: filename.slice(filename.lastIndexOf('/') + 1, -5),
    name: design.name,
    variant: variantId(design),
  })),
);
const omittedTooling = new Set([
  'metrics', 'alerting', 'pager', 'logs', 'traces', 'dashboards',
  'synthetic-probe', 'backups', 'disaster-recovery', 'ci-cd',
  'secrets-manager', 'feature-flags', 'config-service',
]);
const requiredAdapters: Partial<Record<string, NodeKind>> = {
  'network-lb': 'lb', 'geo-dns': 'lb', waf: 'lb', 'llm-gateway': 'lb',
  'ddos-shield': 'anycast',
  'wide-column': 'db', 'distributed-sql': 'db', 'ledger-db': 'db',
  'data-warehouse': 'db', 'idempotency-store': 'db', 'privacy-vault': 'db',
  'feature-store': 'cache', 'timeseries-db': 'timeseriesdb',
  'cold-archive': 'coldstorage', 'data-lake': 'objectstore',
  pubsub: 'pubsub', 'dead-letter-queue': 'queue', 'workflow-engine': 'queue',
  'cdc-connector': 'streambroker', 'audit-log': 'streambroker',
  'circuit-breaker': 'service', 'safety-filter': 'service', kms: 'service',
  'identity-provider': 'service', 'consent-service': 'service',
  'coordination-service': 'service', 'push-service': 'service',
  'email-provider': 'service', 'sms-provider': 'service',
  'third-party-api': 'service', 'hosted-llm-api': 'service',
  'video-transcoder': 'worker', 'worker-pool': 'worker',
  'stream-processor': 'worker', 'batch-cluster': 'worker',
};

beforeEach(() => localStorage.clear());
describe('complete imported worked-example corpus', () => {
  it('enumerates all 82 source JSON files and all 93 named graphs without slug collisions', () => {
    expect(Object.keys(workedDocuments)).toHaveLength(82);
    expect(workedVariants).toHaveLength(93);
    expect(new Set(workedVariants.map((entry) =>
      `${entry.filename}:${entry.variant}`,
    )).size).toBe(93);
    for (const document of Object.values(workedDocuments))
      for (const design of document.editorial.designs)
        expect(design.graph).toBeTruthy();
  });

  it.each(workedVariants)('$filename · $name imports and runs real traffic', async (entry) => {
    const source = await loadNativeWorkedGraph(entry.scenarioId, entry.variant);
    const { topology, limitations } = importExerciseGraph(
      source.graph, source.catalog, source.requirements, source.traffic,
    );
    expect(isTopology(topology)).toBe(true);
    expect(topology.nodes.some((node) => node.kind === 'client')).toBe(true);
    expect(topology.nodes.some((node) => node.kind === 'autoscaler')).toBe(false);
    const ids = new Set(topology.nodes.map((node) => node.id));
    for (const edge of topology.edges) {
      expect(ids.has(edge.from)).toBe(true);
      expect(ids.has(edge.to)).toBe(true);
    }
    for (const node of source.graph.nodes) {
      const imported = topology.nodes.find((candidate) => candidate.id === node.id);
      if (omittedTooling.has(node.type)) {
        expect(imported).toBeUndefined();
        expect(topology.edges.some((edge) => edge.from === node.id || edge.to === node.id)).toBe(false);
        expect(limitations.some((text) => text.includes(`(${node.type})`) &&
          text.includes('omitted operational/observability tooling'))).toBe(true);
      } else if (node.type === 'autoscaler') {
        expect(imported).toBeUndefined();
        const hostEdges = source.graph.edges.filter((edge) =>
          edge.from === node.id || edge.to === node.id,
        );
        expect(hostEdges.length).toBeGreaterThan(0);
        for (const edge of hostEdges) {
          const host = topology.nodes.find((candidate) =>
            candidate.id === (edge.from === node.id ? edge.to : edge.from),
          )!;
          expect(host.config.hostControls?.autoscaler?.enabled).toBe(true);
        }
        expect(limitations.some((text) => text.includes('(autoscaler)') &&
          text.includes('hostControls.autoscaler'))).toBe(true);
      } else {
        expect(imported).toBeDefined();
        if (requiredAdapters[node.type])
          expect(imported!.kind).toBe(requiredAdapters[node.type]);
        if (['network-lb', 'geo-dns', 'waf', 'llm-gateway'].includes(node.type)) {
          expect(imported!.kind).toBe('lb');
          expect(imported!.config.lbCategory).toBe(
            node.type === 'network-lb' ? 'l4' : node.type === 'geo-dns' ? 'dns' : 'l7',
          );
        }
        if (node.type === 'waf') {
          expect(imported!.config.lbWafEnabled).toBe(true);
          expect(imported!.config.lbHeaderFilter).toBe(true);
        }
        if (node.type === 'ddos-shield') {
          expect(imported!.kind).toBe('anycast');
          expect(imported!.config.ddosMitigation).toBe(true);
        }
        if (node.type === 'circuit-breaker')
          expect(imported!.config.hostControls?.circuitBreaker?.enabled).toBe(true);
        if (node.type === 'distributed-sql') {
          expect(imported!.kind).toBe('db');
          expect(imported!.config.databaseSharding).toBe(1);
          expect(imported!.config.shardCount).toBe(node.units);
        }
        const policy = node.knobs.autoscale;
        if (policy && typeof policy === 'object' && 'on' in policy && policy.on === true) {
          const scaler = imported!.config.hostControls?.autoscaler;
          expect(scaler?.enabled).toBe(true);
          if ('min' in policy) expect(scaler?.config.minCapacity).toBe(policy.min);
          if ('max' in policy) expect(scaler?.config.maxCapacity).toBe(Math.min(512, Number(policy.max)));
          if ('targetUtil' in policy) expect(scaler?.config.targetUtil).toBe(policy.targetUtil);
        }
      }
    }
    const engine = new Engine(topology, 42);
    expect(engine.snapshot().system.timeMs).toBe(0);
    let liveGoodput = 0;
    for (let i = 0; i < 50; i++) {
      engine.advance(100);
      liveGoodput = Math.max(liveGoodput, engine.snapshot().system.goodputRps);
    }
    const snapshot = engine.snapshot();
    expect(engine.now).toBeGreaterThan(0);
    expect(snapshot.system.timeMs).toBe(engine.now);
    expect(snapshot.system.offeredRps).toBeGreaterThan(0);
    expect(snapshot.system.totalRequests).toBeGreaterThan(0);
    expect(liveGoodput).toBeGreaterThan(0);
    expect(Object.values(snapshot.nodes).some((node) => node.totalCompleted > 0)).toBe(true);
    expect(engine.routes().some((route) => route.totalCompleted > 0)).toBe(true);
    expect(localStorage.length).toBe(0);
  });

  it('attaches controllers in either direction and rejects malformed or unsupported input', async () => {
    const source = await loadNativeWorkedGraph('payments-checkout', workedVariants.find(
      (entry) => entry.scenarioId === 'payments-checkout',
    )!.variant);
    const graph: NativeGraph = structuredClone(source.graph);
    const controller = graph.nodes.find((node) => node.type === 'autoscaler')!;
    const edge = graph.edges.find((link) => link.from === controller.id)!;
    [edge.from, edge.to] = [edge.to, edge.from];
    const host = graph.nodes.find((node) => node.id === edge.from)!;
    host.knobs.autoscale = { on: true, min: 3, max: 16, targetUtil: 0.55 };
    host.knobs.backoff = 'exponential-jitter';
    const imported = importExerciseGraph(graph, source.catalog, source.requirements, source.traffic);
    const controls = imported.topology.nodes.find((node) => node.id === host.id)!.config.hostControls;
    expect(controls?.autoscaler?.config).toMatchObject({
      minCapacity: 3, maxCapacity: 16, targetUtil: 0.55,
    });
    expect(imported.limitations.some((text) => text.includes('omitted native controls:') &&
      text.includes('backoff'))).toBe(true);
    expect(isTopology(imported.topology)).toBe(true);
    const secondHost = graph.nodes.find((node) => node.type === 'worker-pool')!;
    graph.edges.push({
      id: 'scale-second-host', from: controller.id, to: secondHost.id, kind: 'control',
    });
    const multiHost = importExerciseGraph(graph, source.catalog, {}, {});
    expect(multiHost.topology.nodes.find((node) => node.id === host.id)!
      .config.hostControls?.autoscaler?.enabled).toBe(true);
    expect(multiHost.topology.nodes.find((node) => node.id === secondHost.id)!
      .config.hostControls?.autoscaler?.enabled).toBe(true);
    const unsupported = structuredClone(graph);
    unsupported.nodes[0].type = 'unknown-request-path';
    expect(() => importExerciseGraph(unsupported, source.catalog, {}, {})).toThrow(
      'unknown-request-path',
    );
    const unsupportedCatalog = {
      ...source.catalog,
      elementById: new Map(source.catalog.elementById),
    };
    unsupportedCatalog.elementById.set('unknown-request-path', {
      ...source.catalog.elementById.get('sql-primary')!,
      id: 'unknown-request-path', name: 'Unsupported database',
    });
    expect(() => importExerciseGraph(unsupported, unsupportedCatalog, {}, {})).toThrow(
      'no supported primary component adapter',
    );
    const dangling = structuredClone(graph);
    dangling.edges.push({ id: 'invalid', from: controller.id, to: 'missing', kind: 'control' });
    expect(() => importExerciseGraph(dangling, source.catalog, {}, {})).toThrow('missing link endpoints');
    const disconnected = structuredClone(graph);
    disconnected.edges = disconnected.edges.filter((link) =>
      link.from !== controller.id && link.to !== controller.id,
    );
    expect(() => importExerciseGraph(disconnected, source.catalog, {}, {})).toThrow('no connected supported compute host');
  });
});

describe('authored exercises on the primary simulator', () => {
  it('imports the named edge-serverless worked variant using actual CDN and Edge compute behavior', async () => {
    const source = await loadNativeWorkedGraph('url-shortener','serverless-at-the-edge');
    const imported = importExerciseGraph(source.graph,source.catalog,source.requirements,source.traffic);
    expect(imported.topology.nodes).toHaveLength(5);
    expect(imported.topology.edges).toHaveLength(6);
    expect(imported.topology.nodes.find(node => node.id === 'cdn')?.kind).toBe('cdn');
    expect(imported.topology.nodes.find(node => node.id === 'fn')?.kind).toBe('edgecompute');
    const engine = new Engine(imported.topology, 42);
    for(let i=0;i<50;i++) engine.advance(100);
    expect(engine.snapshot().system.goodputRps).toBeGreaterThan(0);
    expect(localStorage.getItem('hotpath.v1.progress')).toBeNull();
    expect(localStorage.getItem('hotpath.v1.native.assessments.v1')).toBeNull();
  });
  it('requires Intro Starting instances even when the original VM fleet genuinely autoscales to five', async () => {
    const exercise = await loadPrimaryExercise({ scenarioId: 'intro', lessonStep: 0 });
    const topology = structuredClone(exercise.attempt.topology);
    const app = topology.nodes.find((node) => node.id === 'app')!;
    app.config.instances = 1;
    app.config.hostControls = defaultHostControls();
    app.config.hostControls.autoscaler!.enabled = true;
    Object.assign(app.config.hostControls.autoscaler!.config, {
      minCapacity: 1, maxCapacity: 5, targetUtil: 0.45,
      cooldownMs: 1000, warmupMs: 750,
    });
    const engine = new Engine(topology, 7);
    while (engine.now < 15000 && engine.snapshot().nodes.app.instances !== 5)
      engine.advance(100);
    const paused = engine.snapshot();
    expect(paused.nodes.app.instances).toBe(5);
    expect(app.config.instances).toBe(1);
    expect(exercise.check(0, topology, paused)).toBe(false);
    expect(exercise.task.steps[0].text).toContain('Set Starting instances');
    expect(exercise.task.steps[0].criteria).toContain('live serving count is separate');
    app.config.instances = 5;
    expect(exercise.check(0, topology, paused)).toBe(true);
    expect(engine.now).toBe(paused.system.timeMs);
  });

  it('accepts the same implicit TTL as inspector/runtime while paused and reports actual cache blockers', async () => {
    const exercise = await loadPrimaryExercise({ scenarioId: 'intro', lessonStep: 0 });
    const topology = structuredClone(exercise.attempt.topology);
    const cache = { ...makeNode('cache', 0, 0), id: 'new-cache' };
    topology.nodes.push(cache);
    expect(exercise.unmet(2, topology)).toContain('App output');
    topology.edges.push({ id: 'a-c', from: 'app', to: cache.id, weight: 1 });
    expect(exercise.unmet(2, topology)).toContain('commit');
    cache.config.cacheReadPolicy = 'read-through';
    expect(cache.config.cacheTtlMs).toBeUndefined();
    expect(effectiveCacheTtlMs(cache.config)).toBe(DEFAULT_CACHE_TTL_MS);
    expect(exercise.unmet(2, topology)).toContain('original Database input');
    topology.edges.push({ id: 'c-d', from: cache.id, to: 'db', weight: 1 });
    expect(exercise.check(2, topology, null)).toBe(true);
    expect(exercise.unmet(2, topology)).toBeNull();
    const runtime = new Engine(topology, 1);
    expect(runtime.snapshot().system.timeMs).toBe(0);
    expect(cache.config.cacheTtlMs).toBeUndefined();
    topology.edges = topology.edges.filter(
      (edge) => !(edge.from === 'app' && edge.to === 'db'),
    );
    expect(exercise.check(2, topology, null)).toBe(true);
    for (const ttl of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      cache.config.cacheTtlMs = ttl;
      expect(exercise.check(2, topology, null)).toBe(false);
      expect(exercise.unmet(2, topology)).toContain('positive');
    }
    delete cache.config.cacheTtlMs;
    topology.edges.find(edge => edge.id === 'c-d')!.weight = 0;
    expect(exercise.check(2, topology, null)).toBe(false);
    expect(exercise.unmet(2, topology)).toContain('original Database input');
    topology.edges.find(edge => edge.id === 'c-d')!.weight = 1;
    const alternate = { ...makeNode('service', 0, 0), id: 'alternate' };
    topology.nodes.push(alternate);
    topology.edges.push(
      { id: 'a-alt', from: 'app', to: alternate.id, weight: 1 },
      { id: 'alt-db', from: alternate.id, to: 'db', weight: 1 },
    );
    expect(exercise.unmet(2, topology)).toContain('bypasses');
    expect(exercise.check(2, topology, null)).toBe(false);
  });
  it('preserves old generic completion and edited design while restarting revised checks in a separate attempt', async () => {
    const exercise = await loadPrimaryExercise({ scenarioId: 'intro', lessonStep: 0 });
    const original = { ...exercise.attempt, policyVersion: undefined, step: 3 };
    original.topology.nodes.find((n) => n.id === 'app')!.label = 'My retained fleet';
    saveExerciseAttempt(original);
    const before = localStorage.getItem(
      'breakscale.primary-exercise.v1.' + original.id,
    );
    const revised = await loadPrimaryExercise({
      scenarioId: 'intro',
      lessonStep: 0,
      attemptId: original.id,
    });
    expect(revised.attempt.id).not.toBe(original.id);
    expect(revised.attempt.topology).toEqual(original.topology);
    expect(revised.attempt.step).toBe(0);
    expect(revised.attempt.policyVersion).toBe(2);
    expect(localStorage.getItem('breakscale.primary-exercise.v1.' + original.id)).toBe(
      before,
    );
    expect(readPrimaryLessonCompletion('intro', 0)).toBeNull();
  });
  it('requires the Intro authored edits, including valid managed cache wiring, and bridges only independent reading', async () => {
    const exercise = await loadPrimaryExercise({ scenarioId: 'intro', lessonStep: 0 });
    const topology = structuredClone(exercise.attempt.topology);
    const app = topology.nodes.find((n) => n.id === 'app')!;
    expect(exercise.task.steps).toHaveLength(5);
    const original = new Engine(topology, 7);
    for (let i = 0; i < 110; i++) original.advance(100);
    expect(exercise.check(0, topology, original.snapshot())).toBe(false);
    expect(exercise.check(4, topology, original.snapshot())).toBe(false);
    app.config.instances = 5;
    expect(exercise.check(0, topology, null)).toBe(true);
    const lb = { ...makeNode('lb', 0, 0), id: 'front' };
    topology.nodes.push(lb);
    topology.edges.push(
      { id: 'u-l', from: 'users', to: lb.id, weight: 1 },
      { id: 'l-a', from: lb.id, to: app.id, weight: 1 },
    );
    expect(exercise.check(1, topology, null)).toBe(false);
    topology.edges = topology.edges.filter(
      (e) => !(e.from === 'users' && e.to === 'app'),
    );
    expect(exercise.check(1, topology, null)).toBe(true);
    const cache = { ...makeNode('cache', 0, 0), id: 'managed' };
    topology.nodes.push(cache);
    topology.edges.push(
      { id: 'a-c', from: app.id, to: cache.id, weight: 1 },
      { id: 'c-d', from: cache.id, to: 'db', weight: 1 },
    );
    expect(exercise.check(2, topology, null)).toBe(false);
    cache.config.cacheReadPolicy = 'read-through';
    cache.config.cacheTtlMs = 60_000;
    expect(exercise.check(2, topology, null)).toBe(true);
    const bypass = { ...makeNode('service', 0, 0), id: 'cache-bypass' };
    topology.nodes.push(bypass);
    topology.edges.push(
      { id: 'a-bypass', from: app.id, to: bypass.id, weight: 1 },
      { id: 'bypass-d', from: bypass.id, to: 'db', weight: 1 },
    );
    expect(exercise.check(2, topology, null)).toBe(false);
    topology.edges = topology.edges.filter(
      (e) => e.from !== bypass.id && e.to !== bypass.id,
    );
    topology.nodes = topology.nodes.filter((n) => n.id !== bypass.id);
    topology.edges = topology.edges.filter((e) => !(e.from === 'app' && e.to === 'db'));
    expect(exercise.check(2, topology, null)).toBe(true);
    cache.config.cacheReadPolicy = 'cache-aside';
    topology.edges.push({ id: 'a-d', from: app.id, to: 'db', weight: 1 });
    expect(exercise.check(2, topology, null)).toBe(true);
    topology.edges = topology.edges.filter((e) => e.from !== cache.id);
    expect(exercise.check(2, topology, null)).toBe(true);
    app.config.hostControls = defaultHostControls();
    expect(exercise.check(3, topology, null)).toBe(false);
    app.config.hostControls.autoscaler!.enabled = true;
    expect(exercise.check(3, topology, null)).toBe(true);
    const engine = new Engine(topology, 7);
    for (let i = 0; i < 110; i++) engine.advance(100);
    expect(exercise.check(4, topology, engine.snapshot())).toBe(true);
    const inputKey = runInputKey(topology, 7, 10);
    saveExerciseAttempt({
      ...exercise.attempt,
      topology,
      step: 5,
      completion: {
        version: 1,
        policyVersion: PRIMARY_POLICY_VERSION,
        inputKey,
        outcome: 'Target missed; investigation recorded.',
        taskCount: 5,
      },
      evidence: {
        runInputKey: inputKey,
        startMs: 0,
        endMs: 11_000,
        completed: 10,
        policyRefusalRps: 0,
      },
    });
    const completion = readPrimaryLessonCompletion('intro', 0);
    expect(completion?.outcome).toContain('Target missed');
    const lesson = rootLessons.find((l) => l.id === 'intro')!;
    expect(checkedStep(lessonSteps(lesson)[0], {})).toBe(false);
    expect(checkedStep(lessonSteps(lesson)[0], {}, !!completion)).toBe(true);
    const work = Object.fromEntries(
      lessonSteps(lesson).map((step, i) => [
        i,
        {
          prediction: 'My independent prediction',
          predictionCommitted: true,
          answerChecked: true,
          choice: step.answer,
          observed: true,
          reflection: 'My reflection',
        },
      ]),
    );
    const store = new Map<string, unknown>([['rootLearnWork.intro', work]]);
    const progress = createRootLearnProgress({
      get: (key, fallback) => store.get(key) ?? fallback,
      set: (key, value) => {
        store.set(key, value);
        return true;
      },
    });
    expect(progress.finish(lesson)).toBe(true);
    expect(store.has('lessons')).toBe(false);
    expect(store.has('introTaken')).toBe(false);
    topology.nodes.find((n) => n.id === 'app')!.config.instances = 1;
    saveExerciseAttempt({
      ...exercise.attempt,
      topology,
      step: 5,
      completion: completion!,
      evidence: {
        runInputKey: inputKey,
        startMs: 0,
        endMs: 11_000,
        completed: 10,
        policyRefusalRps: 0,
      },
    });
    expect(readPrimaryLessonCompletion('intro', 0)).toBeNull();
  });
  it('never treats a default Service as payment or ledger proof; unsupported responsibilities are explicitly saved self-review', async () => {
    for (const id of ['payments-checkout', 'bank-ledger', 'crypto-exchange']) {
      const exercise = await loadPrimaryExercise({ scenarioId: id });
      const topology = structuredClone(exercise.attempt.topology);
      const host = { ...makeNode('service', 0, 0), id: 'generic' };
      topology.nodes.push(host);
      topology.edges = exercise.sourceIds.map((from) => ({
        id: from + '-host',
        from,
        to: host.id,
        weight: 1,
      }));
      const step = exercise.task.steps.findIndex((s) => !!s.review);
      expect(step).toBeGreaterThan(1);
      const review = exercise.task.steps[step].review!;
      expect(exercise.task.steps[step].text).toContain('not represented');
      expect(exercise.check(step, topology, null)).toBe(false);
      expect(
        exercise.check(step, topology, null, {
          [review.key]:
            'An external durable protocol must reconcile ambiguous outcomes; this generic node does not execute it.',
        }),
      ).toBe(true);
    }
  });
  it('gives no-requirement cases their brief/workload decisions and distinguishes a missed sampled goal from completing an investigation', async () => {
    const shortener = await loadPrimaryExercise({ scenarioId: 'url-shortener' });
    const course = await loadPrimaryExercise({ scenarioId: 'course-enrollment-day' });
    const a = shortener.task.steps.find((s) => s.review)!;
    const b = course.task.steps.find((s) => s.review)!;
    expect(a.review?.prompt).not.toEqual(b.review?.prompt);
    expect(a.text).not.toEqual(b.text);
    expect(shortener.comparison(null)).toContain('Not yet observed');
    const topology = structuredClone(shortener.attempt.topology);
    const host = { ...makeNode('service', 0, 0), id: 'small' };
    host.config.capacity = 1;
    topology.nodes.push(host);
    topology.edges = shortener.sourceIds.map((from) => ({
      id: from + '-host',
      from,
      to: host.id,
      weight: 1,
    }));
    const engine = new Engine(topology, 7);
    for (let i = 0; i < 110; i++) engine.advance(100);
    expect(shortener.comparison(engine.snapshot())).toContain('Target missed');
    expect(
      shortener.check(shortener.task.steps.length - 1, topology, engine.snapshot(), {
        architecture:
          'I predict overload at the tiny capacity; compare the observed p99 and successful throughput against the brief.',
      }),
    ).toBe(true);
  });
  it('imports each designed lesson starter or explains an unsupported mechanism without saving', async () => {
    let designed = 0;
    for (const lesson of rootLessons) {
      for (const [step, content] of lessonSteps(lesson).entries()) {
        if (!content.setup?.starter) continue;
        const exercise = await loadPrimaryExercise({
          scenarioId: lesson.id,
          lessonStep: step,
        });
        const authored = createRootLessonExperiment(lesson, content).sim.getGraph();
        expect(exercise.attempt.topology.nodes.map((node) => node.id)).toEqual(
          authored.nodes.map((node) => node.id),
        );
        expect(
          exercise.attempt.topology.edges.map((edge) => [edge.from, edge.to]),
        ).toEqual(authored.edges.map((edge) => [edge.from, edge.to]));
        expect(localStorage.length).toBe(0);
        designed++;
      }
    }
    expect(designed).toBeGreaterThan(20);
  });
  it('imports every authored practice starter without an answer graph or storage writes', async () => {
    for (const entry of getPracticeCatalog()) {
      const exercise = await loadPrimaryExercise({ scenarioId: entry.id });
      const source = await createNativePracticeSession(entry.id);
      expect(exercise.attempt.topology.nodes.map((node) => node.id)).toEqual(
        source.graph.nodes.map((node) => node.id),
      );
      expect(exercise.attempt.topology.edges).toHaveLength(source.graph.edges.length);
      expect(exercise.attempt.step).toBe(0);
      expect(exercise.task.goal).toBe(entry.title);
      expect(exercise.task.steps[0].action?.kind).toBe('build');
      expect(localStorage.length).toBe(0);
      source.dispose();
    }
  });
  it('keeps the public API sources/mix and checks actual connections and admission, not names', async () => {
    const exercise = await loadPrimaryExercise({ scenarioId: 'rate-limiter-service' });
    const topology = structuredClone(exercise.attempt.topology);
    expect(topology.nodes.map((node) => node.label)).toEqual([
      'Partner system',
      'Web browser',
    ]);
    expect(topology.nodes.map((node) => node.config.rps)).toEqual([14000, 6000]);
    expect(topology.nodes.every((node) => node.config.readFraction === 0.85)).toBe(
      true,
    );
    expect(topology.edges).toHaveLength(0);
    const api = { ...makeNode('service', 0, 0), id: 'api', label: 'Rate limiter' };
    topology.nodes.push(api);
    expect(exercise.check(0, topology, null)).toBe(true);
    expect(exercise.check(1, topology, null)).toBe(false);
    topology.edges = exercise.sourceIds.map((id) => ({
      id: id + '-api',
      from: id,
      to: api.id,
      weight: 1,
    }));
    expect(exercise.check(1, topology, null)).toBe(true);
    expect(exercise.check(2, topology, null)).toBe(false);
    api.config.hostControls = defaultHostControls();
    api.config.hostControls.rateLimiter = {
      enabled: true,
      config: { rateLimitRps: 100, burst: 100 },
    };
    expect(exercise.check(2, topology, null)).toBe(true);
    expect(exercise.check(3, topology, null)).toBe(false);
    const engine = new Engine(topology, 7);
    for (let i = 0; i < 101; i++) engine.advance(100);
    expect(exercise.check(3, topology, engine.snapshot())).toBe(true);
    const bypass = { ...makeNode('service', 100, 100), id: 'bypass' };
    topology.nodes.push(bypass);
    topology.edges.push({
      id: 'bypass-link',
      from: exercise.sourceIds[0]!,
      to: bypass.id,
      weight: 1,
    });
    expect(exercise.check(2, topology, engine.snapshot())).toBe(false);
  });
  it('resumes edited copies without changing native grades or the personal draft', async () => {
    localStorage.setItem('breakscale.session.v1', '{"personal":"keep"}');
    localStorage.setItem('hotpath.v1.native.assessments.v1', '{"historical":"keep"}');
    const exercise = await loadPrimaryExercise({ scenarioId: 'rate-limiter-service' });
    const topology = structuredClone(exercise.attempt.topology);
    topology.nodes.push({
      ...makeNode('service', 0, 0),
      id: 'my-api',
      label: 'My API',
    });
    saveExerciseAttempt({ ...exercise.attempt, topology, step: 1 });
    const resumed = await loadPrimaryExercise({
      scenarioId: 'rate-limiter-service',
      attemptId: exercise.attempt.id,
    });
    expect(resumed.attempt.topology).toEqual(topology);
    expect(resumed.attempt.step).toBe(1);
    expect(readExerciseAttempt({ scenarioId: 'rate-limiter-service' })?.id).toBe(
      exercise.attempt.id,
    );
    expect(localStorage.getItem('breakscale.session.v1')).toBe('{"personal":"keep"}');
    expect(localStorage.getItem('hotpath.v1.native.assessments.v1')).toBe(
      '{"historical":"keep"}',
    );
    await expect(
      loadPrimaryExercise({
        scenarioId: 'url-shortener',
        attemptId: exercise.attempt.id,
      }),
    ).rejects.toThrow('another exercise');
  });
  it('rejects malformed saved run evidence instead of treating it as a verified attempt', async () => {
    const exercise = await loadPrimaryExercise({ scenarioId: 'rate-limiter-service' });
    saveExerciseAttempt(exercise.attempt);
    const key = 'breakscale.primary-exercise.v1.' + exercise.attempt.id;
    localStorage.setItem(
      key,
      JSON.stringify({
        ...exercise.attempt,
        evidence: {
          runInputKey: 'input',
          startMs: 100,
          endMs: 10,
          completed: 1,
          policyRefusalRps: 2,
        },
      }),
    );
    expect(readExerciseAttempt({ scenarioId: 'rate-limiter-service' })).toBeNull();
  });
  it('imports a native edited limiter on its same named/wired Service owner without rewriting the native record', async () => {
    const native = await createNativePracticeSession('rate-limiter-service');
    native.begin();
    const limiter = native.add('rate-limiter');
    for (const node of native.graph.nodes.filter((node) => node.id !== limiter))
      native.connect(node.id, limiter);
    const key = 'hotpath.v1.' + native.attemptId;
    const before = localStorage.getItem(key);
    const exercise = await loadPrimaryExercise({
      scenarioId: native.id,
      attemptId: native.attemptId,
    });
    expect(
      exercise.attempt.topology.nodes.find((node) => node.id === limiter)?.kind,
    ).toBe('service');
    expect(exercise.attempt.topology.edges.map((edge) => [edge.from, edge.to])).toEqual(
      native.graph.edges.map((edge) => [edge.from, edge.to]),
    );
    expect(exercise.limitations.join(' ')).toContain('not per-key');
    expect(localStorage.getItem(key)).toBe(before);
    native.dispose();
  });
  it('uses the distinct lesson scaffold and requires the actual inserted host, preserving official lesson evidence', async () => {
    const exercise = await loadPrimaryExercise({
      scenarioId: 'rate-limiting',
      lessonStep: 1,
    });
    const topology = structuredClone(exercise.attempt.topology);
    expect(topology.nodes).toHaveLength(3);
    expect(topology.edges).toHaveLength(2);
    expect(
      topology.nodes.find((node) => node.id === 'app')!.x -
        topology.nodes.find((node) => node.id === 'users')!.x,
    ).toBeGreaterThan(NODE_W);
    expect(topology.nodes.find((node) => node.id === 'app')?.config.instances).toBe(4);
    expect(exercise.check(0, topology, null)).toBe(false);
    const guard = { ...makeNode('service', 0, 0), id: 'guard' };
    topology.nodes.push(guard);
    expect(exercise.check(0, topology, null)).toBe(true);
    expect(exercise.check(1, topology, null)).toBe(false);
    topology.edges = topology.edges.filter((edge) => edge.from !== 'users');
    topology.edges.push(
      { id: 'u-g', from: 'users', to: 'guard', weight: 1 },
      { id: 'g-a', from: 'guard', to: 'app', weight: 1 },
    );
    expect(exercise.check(1, topology, null)).toBe(true);
    expect(exercise.limitations.join(' ')).toContain('goalReached');
    const url = nativeActivityUrl(new URL('http://localhost/?workspace=learn'), {
      scenarioId: 'rate-limiting',
      kind: 'lesson',
      lessonStep: 1,
      stage: 'design',
    });
    expect(readNativeActivity(url)?.lessonStep).toBe(1);
  });
});
