import {
  createSim,
  type NativeGraph,
  type NativeState,
} from '../../learning/sim/engine.js';
import { createCatalog } from '../../learning/sim/catalog.js';
import {
  assessNativeGoals,
  recordNativeAssessment,
  type NativeAssessment,
} from '../../learning/ui/shell/native-assessment.js';
import {
  loadPracticeScenario,
  readNativeScenarioAttempt,
  type PracticeStage,
} from './scenario-catalog';
import { nativeDailyFor, loadNativeDailyScenario, applyVariant } from './native-daily';
import { variantId } from '../../learning/ui/shell/native-designs.js';
import { normalizeRunStage } from '../run-stage';

const documents = import.meta.glob('../../learning/catalog/*.json', {
  eager: true,
  import: 'default',
});
const catalog = createCatalog(
  Object.fromEntries(
    ['elements', 'requests', 'events', 'world'].map((name) => [
      name,
      documents[`../../learning/catalog/${name}.json`],
    ]),
  ),
);
const cases = import.meta.glob<Record<string, unknown>>(
  '../../learning/content/data/p/*.json',
  { import: 'default' },
);
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
export async function loadNativeWorkedGraph(id: string, selectedVariant: string) {
  const loader = cases[`../../learning/content/data/p/${id}.json`];
  if (!loader) throw new Error('This example is unavailable.');
  const base = await loader();
  const designs = object(base.editorial).designs;
  const selected = Array.isArray(designs)
    ? designs
        .map(object)
        .find(
          (design) =>
            typeof design.name === 'string' &&
            variantId({ name: design.name }) === selectedVariant,
        )
    : undefined;
  if (!selected || !selected.graph)
    throw new Error('This worked variant is unavailable. Select another example.');
  const sim = createSim({
    catalog,
    problem: { ...base, starter: selected.graph },
    mode: 'free',
    seed: 'worked-example',
  });
  return {
    graph: sim.getGraph(),
    catalog,
    requirements: object(base.requirements),
    traffic: object(base.traffic),
    title: `${String(base.title)} · ${String(selected.name)}`,
    why: typeof selected.why === 'string' ? selected.why : '',
  };
}
const uid = () =>
  globalThis.crypto?.randomUUID?.() ||
  `${Date.now()}-${Math.random().toString(36).slice(2)}`;
export interface NativeDayResult {
  problemId: string;
  seed: string;
  mode: string;
  slo: {
    availability: { actual: number; target: number };
    latency: {
      targetMs: number;
      worstP99Ms: number;
      shareOk: number;
      byType: Record<
        string,
        {
          measured: boolean;
          servedCount: number;
          p99Ms?: number;
          targetMs?: number;
          shareOk?: number;
        }
      >;
    };
    safety: {
      lostWrites: number;
      duplicates: number;
      staleReads: number;
      staleShare?: number;
      compliance?: { passed: string[]; failed: string[] };
      promiseFailures?: { message: string }[];
    };
  };
  timeline: {
    hour: number;
    offeredRps: number;
    successRps: number;
    failedRps?: number;
  }[];
  graph: NativeGraph;
  [key: string]: unknown;
}
export interface NativePracticeOutcome {
  result: NativeDayResult;
  assessment: NativeAssessment | null;
  provenance: 'native-full-day' | 'saved-native-attempt';
  runGraph: NativeGraph;
  gradeRecorded: boolean | null;
}
type RuntimeStorage = Pick<Storage, 'getItem' | 'setItem' | 'length' | 'key'>;
export interface NativePracticeOptions {
  storage?: RuntimeStorage;
  yield?: () => Promise<void>;
  signal?: AbortSignal;
  dailyDate?: string;
}
export async function createNativePracticeSession(
  id: string,
  attemptId?: string,
  options: NativePracticeOptions = {},
) {
  const daily = options.dailyDate ? nativeDailyFor(options.dailyDate) : null;
  if (daily && daily.problemId !== id)
    throw new Error('The scenario does not belong to this daily date.');
  const mode = daily ? 'challenge' : 'practice',
    seed = daily?.seed || 'practice';
  const pointerKey = daily ? 'native.daily.active.v1' : 'native.practice.active.v1',
    identity = daily ? seed : id;
  const details = daily
    ? await loadNativeDailyScenario(daily.date)
    : await loadPracticeScenario(id);
  const base = await cases[`../../learning/content/data/p/${id}.json`]();
  const authored = daily ? applyVariant(base, daily.variant, catalog) : base;
  if (options.signal?.aborted)
    throw new Error('Native scenario opening was cancelled.');
  const saved = attemptId
    ? readNativeScenarioAttempt(id, mode, seed, attemptId, options.storage)
    : null;
  if (attemptId && !saved)
    throw new Error(
      'This native attempt is unavailable or belongs to another case. Open the brief to start a new design.',
    );
  // Only the declared scaffold and contract enter the model, never hints, editorial/reference graphs or answers.
  const problem = Object.fromEntries(
    [
      'id',
      'title',
      'difficulty',
      'concepts',
      'brief',
      'requirements',
      'traffic',
      'requires',
      'starter',
      'palette',
      'events',
      'services',
    ]
      .filter((key) => authored[key] !== undefined)
      .map((key) => [key, copy(authored[key])]),
  );
  const sim = createSim({ catalog, problem, mode, seed });
  if (saved) {
    sim.loadGraph(saved.graph);
    const restored = sim.getGraph();
    if (
      restored.nodes.length !== saved.graph.nodes.length ||
      restored.edges.length !== saved.graph.edges.length
    )
      throw new Error(
        'The saved graph contains unsupported native connections. Its original record was not changed.',
      );
  }
  const newId = `native.attempt.${mode}.${id}.${seed}-${uid()}`;
  let storage: RuntimeStorage | undefined = options.storage;
  if (!storage) {
    try {
      storage = globalThis.localStorage;
    } catch {
      /* Save errors remain visible to the caller. */
    }
  }
  const unreadableKeys = new Set<string>();
  const store = {
    get(key: string, fallback?: unknown) {
      try {
        const raw = storage?.getItem('hotpath.v1.' + key);
        if (!raw) {
          unreadableKeys.delete(key);
          return fallback;
        }
        const parsed = JSON.parse(raw);
        if (
          ['native.assessments.v1', pointerKey].includes(key) &&
          (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        ) {
          unreadableKeys.add(key);
          return fallback;
        }
        unreadableKeys.delete(key);
        return parsed;
      } catch {
        unreadableKeys.add(key);
        return fallback;
      }
    },
    set(key: string, value: unknown) {
      try {
        if (!storage || unreadableKeys.has(key)) return false;
        storage.setItem('hotpath.v1.' + key, JSON.stringify(value));
        return true;
      } catch {
        return false;
      }
    },
  };
  const original = saved?.captured || {};
  const fields = object(original.fields),
    savedRun = object(fields.rootNativeState);
  const previous = object(savedRun.result || fields.result || fields.retainedResult);
  const previousSlo = object(previous.slo);
  let outcome: NativePracticeOutcome | null =
    previous.problemId === id &&
    previous.mode === mode &&
    previous.seed === seed &&
    typeof object(previousSlo.availability).actual === 'number' &&
    typeof object(previousSlo.latency).worstP99Ms === 'number' &&
    typeof object(previousSlo.safety).lostWrites === 'number'
      ? {
          result: copy(previous) as unknown as NativeDayResult,
          assessment:
            object(savedRun.assessment).policyVersion === 'native-goals-v1'
              ? (copy(savedRun.assessment) as NativeAssessment)
              : null,
          provenance: 'saved-native-attempt',
          gradeRecorded:
            typeof savedRun.gradeRecorded === 'boolean' ? savedRun.gradeRecorded : null,
          runGraph: copy(
            object(savedRun.runGraph).nodes
              ? savedRun.runGraph
              : previous.graph || saved?.graph,
          ) as NativeGraph,
        }
      : null;
  let stage: PracticeStage = normalizeRunStage(saved?.stage),
    running = false,
    disposed = false,
    epoch = 0;
  let observation: NativeState = sim.state(),
    runGraph = sim.getGraph(),
    runId = '',
    recordedRun = '';
  let saveError = '',
    gradeError =
      savedRun.gradeRecorded === false && outcome
        ? 'This historical result’s goal verdict was not saved to progress. It is not regraded on resume; run a new native day.'
        : '',
    begun = false;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const persist = () => {
    if (!begun) return true;
    const capture = {
      ...copy(original),
      version: 1,
      mode,
      caseId: id,
      seed,
      ...(daily ? { dailyDate: daily.date, dailyVariant: daily.variant } : {}),
      graph: sim.getGraph(),
      workspaceStage: stage,
      step: { goals: 'clarify', design: 'draw', run: 'day', summary: 'debrief' }[stage],
      phase: sim.phase,
      ...(saved
        ? {
            rootNativeSource: {
              ...copy(object(original.rootNativeSource)),
              attemptId: saved.attemptId,
            },
          }
        : {}),
      fields: {
        ...copy(fields),
        rootNativeState: {
          version: 1,
          runtime: 'native-day-engine',
          updatedAt: Date.now(),
          result: outcome?.result || null,
          assessment: outcome?.assessment || null,
          runGraph: outcome?.runGraph || runGraph,
          gradeRecorded: outcome?.gradeRecorded ?? null,
          observedClockMs: sim.clockMs,
          clockRestorable: false,
        },
      },
    };
    const ok = store.set(newId, capture);
    if (ok) {
      const active = object(store.get(pointerKey, {}));
      if (!store.set(pointerKey, { ...active, [identity]: newId })) {
        saveError =
          'The native graph was saved, but its latest-attempt pointer could not be saved. Keep the attempt link.';
        notify();
        return false;
      }
      saveError = '';
    } else
      saveError =
        'The native attempt could not be saved. Keep this activity open; no historical record was overwritten.';
    notify();
    return ok;
  };
  const editable = () => {
    if (sim.phase !== 'build' || running)
      throw new Error(
        'Pause and choose Revise for a new day before editing this run’s design.',
      );
  };
  const edit = (action: () => void) => {
    editable();
    const before = sim.getGraph();
    try {
      action();
      observation = sim.state();
      persist();
      notify();
    } catch (error) {
      sim.loadGraph(before);
      observation = sim.state();
      throw error;
    }
  };
  const api = {
    id,
    mode,
    seed,
    problem,
    dailyDate: daily?.date,
    attemptId: newId,
    details,
    catalog,
    resumedFrom: saved?.attemptId || null,
    get graph() {
      return sim.getGraph();
    },
    get state() {
      return observation;
    },
    get phase() {
      return sim.phase;
    },
    get running() {
      return running;
    },
    get clockMs() {
      return sim.clockMs;
    },
    get dayMs() {
      return catalog.world.sim.dayMs;
    },
    get stage() {
      return stage;
    },
    get outcome() {
      return outcome ? copy(outcome) : null;
    },
    get saveError() {
      return [saveError, gradeError].filter(Boolean).join(' ');
    },
    get canEdit() {
      return sim.phase === 'build' && !running;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    begin() {
      if (disposed || options.signal?.aborted) return false;
      begun = true;
      return persist();
    },
    persist,
    setStage(next: PracticeStage) {
      if (!['goals', 'design', 'run', 'summary'].includes(next))
        throw new Error('Unknown native simulator stage.');
      stage = normalizeRunStage(next);
      persist();
      notify();
    },
    add(type: string) {
      let added = '';
      edit(() => {
        const nodes = sim.getGraph().nodes;
        added = sim.addNode(
          type,
          nodes.length ? Math.max(...nodes.map((node) => node.x)) + 200 : 80,
          nodes.length
            ? nodes.reduce((sum, node) => sum + node.y, 0) / nodes.length
            : 80,
        );
      });
      return added;
    },
    remove(nodeId: string) {
      edit(() => sim.removeNode(nodeId));
    },
    move(nodeId: string, x: number, y: number) {
      edit(() => sim.moveNode(nodeId, x, y));
    },
    connect(from: string, to: string) {
      edit(() => {
        sim.connect(from, to);
      });
    },
    disconnect(edgeId: string) {
      edit(() => sim.disconnect(edgeId));
    },
    setKnob(nodeId: string, knob: string, value: unknown) {
      if (
        !catalog.elementById
          .get(sim.getGraph().nodes.find((node) => node.id === nodeId)?.type || '')
          ?.knobs.includes(knob)
      )
        throw new Error('This setting is not supported by the selected native part.');
      edit(() => {
        sim.setKnob(nodeId, knob, value);
      });
    },
    validate() {
      return sim.validate();
    },
    pause() {
      const wasRunning = running || sim.phase === 'running';
      epoch++;
      running = false;
      sim.pause();
      observation = sim.state();
      if (wasRunning) persist();
      notify();
    },
    revise() {
      api.pause();
      sim.reset();
      observation = sim.state();
      stage = 'run';
      persist();
      notify();
    },
    async runDay() {
      if (running || disposed) return;
      if (!begun) throw new Error('Launch the native design before starting its day.');
      const token = ++epoch;
      running = true;
      stage = 'run';
      if (sim.phase === 'paused') sim.resume();
      else {
        runId = uid();
        gradeError = '';
        runGraph = sim.getGraph();
        sim.start();
      }
      notify();
      try {
        while (!disposed && token === epoch && sim.phase === 'running') {
          for (
            let tick = 0;
            tick < 64 && token === epoch && sim.phase === 'running';
            tick++
          )
            sim.advance(catalog.world.sim.tickMs);
          observation = sim.state();
          notify();
          if (String(sim.phase) !== 'done')
            await (options.yield?.() ||
              new Promise<void>((resolve) => setTimeout(resolve, 0)));
        }
        if (!disposed && token === epoch && sim.phase === 'done') {
          const result = sim.result() as NativeDayResult | null;
          if (
            !result ||
            result.problemId !== id ||
            result.mode !== mode ||
            result.seed !== seed ||
            sim.clockMs < catalog.world.sim.dayMs
          )
            throw new Error(
              'The native engine did not produce a complete day. No goal verdict was recorded.',
            );
          const assessment = assessNativeGoals(result);
          outcome = {
            result: copy(result),
            assessment,
            runGraph: copy(runGraph),
            provenance: 'native-full-day',
            gradeRecorded: false,
          };
          stage = 'summary';
          if (recordedRun !== runId) {
            if (!recordNativeAssessment(store, mode, id, seed, assessment))
              gradeError =
                'The completed native goal verdict could not be saved. The result remains available in this activity.';
            else {
              recordedRun = runId;
              outcome.gradeRecorded = true;
              gradeError = '';
            }
          }
          persist();
        }
      } finally {
        if (token === epoch) running = false;
        notify();
      }
    },
    retrySave() {
      if (
        outcome?.provenance === 'native-full-day' &&
        sim.phase === 'done' &&
        runId &&
        runId !== recordedRun &&
        outcome.assessment &&
        recordNativeAssessment(store, mode, id, seed, outcome.assessment)
      ) {
        recordedRun = runId;
        outcome.gradeRecorded = true;
        gradeError = '';
      }
      return persist();
    },
    dispose() {
      api.pause();
      disposed = true;
      listeners.clear();
    },
  };
  return api;
}
export type NativePracticeSession = Awaited<
  ReturnType<typeof createNativePracticeSession>
>;
