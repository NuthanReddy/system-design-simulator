import data from './catalog-data.json';
import type { NativeGraph } from '*learning/sim/engine.js';
import { normalizeRunStage, type SavedRunStage } from '../run-stage';

export type PracticeStage = SavedRunStage;
export interface PracticeScenarioSummary {
  id: string;
  title: string;
  difficulty: string;
  topics: readonly string[];
  groupId: string;
  groupTitle: string;
  prompt: string;
  workload: readonly string[];
  goals: readonly string[];
  goalSummary: string;
}
export interface PracticeProgress {
  status: 'new' | 'attempted' | 'solved' | 'unavailable';
  attempts: number;
  bestScore: number | null;
  stars: number;
  solvedAt: number | null;
  lastResultAt: number | null;
  label: string;
  policy?: 'native-goals-v1' | 'legacy-native-score';
  nativeVerdict?: 'met' | 'missed' | 'inconclusive';
  legacyBestScore?: number | null;
  legacyStars?: number;
  legacyAttempts?: number;
}
export interface PracticeScenarioDetails extends PracticeScenarioSummary {
  requirements: Readonly<Record<string, unknown>>;
  requiredParts: readonly string[];
  requiredProcessing: Readonly<Record<string, unknown>>;
  assumptions: readonly string[];
  calculations: readonly {
    label: string;
    value: unknown;
    unit?: string;
    how?: string;
  }[];
  nativeTypeCount: number;
  runtimeSupport: {
    editor: 'pending' | 'supported';
    runner: 'pending' | 'supported';
    officialGradeWrites: 'disabled' | 'native-goals-v1-only';
    canResumeClock: false;
  };
}
export interface PracticeSavedAttempt {
  attemptId: string;
  scenarioId: string;
  stage: PracticeStage;
  phase: string;
  graph: NativeGraph;
  result: unknown;
  captured: Readonly<Record<string, unknown>>;
  resumeClockMs: 0;
  canResumeClock: false;
  provenance: 'saved-native-attempt';
}
type ReadStorage = Pick<Storage, 'getItem' | 'key' | 'length'>;
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const summaries = Object.freeze(
  data.map((entry) =>
    Object.freeze({
      ...entry,
      topics: Object.freeze(entry.topics),
      workload: Object.freeze(entry.workload),
      goals: Object.freeze(entry.goals),
    }),
  ),
);
const byId = new Map<string, PracticeScenarioSummary>(
  summaries.map((entry) => [entry.id, entry]),
);
export function getPracticeCatalog(): readonly PracticeScenarioSummary[] {
  return summaries;
}
function browserStorage(storage?: ReadStorage) {
  try {
    return storage || globalThis.localStorage;
  } catch {
    return undefined;
  }
}
export function readNativeGoalAssessment(
  mode: 'practice' | 'challenge',
  id: string,
  seed: string,
  storage?: ReadStorage,
) {
  if (!byId.has(id)) return null;
  try {
    const source = browserStorage(storage);
    const raw = source?.getItem('hotpath.v1.native.assessments.v1');
    const entry = record(record(raw ? JSON.parse(raw) : {})[`${mode}:${id}:${seed}`]);
    if (!Object.keys(entry).length) return null;
    const last = record(entry.last),
      checks = record(last.checks);
    const supported = last.policyVersion === 'native-goals-v1';
    const verdict: 'met' | 'missed' | 'inconclusive' =
      supported &&
      last.verdict === 'met' &&
      ['availability', 'latency', 'safety'].every((key) => checks[key] === true)
        ? 'met'
        : supported && last.verdict === 'missed'
          ? 'missed'
          : 'inconclusive';
    return {
      verdict,
      supported,
      attempts:
        typeof entry.attempts === 'number' &&
        Number.isFinite(entry.attempts) &&
        entry.attempts >= 0
          ? entry.attempts
          : 0,
      at: typeof last.at === 'number' && Number.isFinite(last.at) ? last.at : null,
    };
  } catch {
    return {
      verdict: 'inconclusive' as const,
      supported: false,
      attempts: 0,
      at: null,
    };
  }
}
export function readPracticeProgress(
  id: string,
  storage?: ReadStorage,
): PracticeProgress {
  const empty: PracticeProgress = {
    status: 'new',
    attempts: 0,
    bestScore: null,
    stars: 0,
    solvedAt: null,
    lastResultAt: null,
    label: 'Not attempted',
  };
  if (!byId.has(id)) return empty;
  try {
    const source = browserStorage(storage);
    if (!source)
      return { ...empty, status: 'unavailable', label: 'Progress unavailable' };
    const raw = source.getItem('hotpath.v1.progress');
    const entry = record(record(raw ? JSON.parse(raw) : {})[id]);
    const numeric = (value: unknown) =>
      typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
    const attempts = numeric(entry.attempts) || 0,
      solvedAt = numeric(entry.solvedAt);
    const assessment = readNativeGoalAssessment('practice', id, 'practice', source);
    if (assessment)
      return {
        status: !assessment.supported
          ? 'unavailable'
          : assessment.verdict === 'met'
            ? 'solved'
            : 'attempted',
        attempts: assessment.attempts,
        bestScore: null,
        stars: 0,
        legacyBestScore: numeric(entry.bestScore),
        legacyStars: numeric(entry.stars) || 0,
        legacyAttempts: attempts,
        solvedAt: assessment.verdict === 'met' ? assessment.at : null,
        lastResultAt: assessment.at,
        ...(assessment.supported ? { policy: 'native-goals-v1' as const } : {}),
        nativeVerdict: assessment.verdict,
        label: assessment.supported
          ? `Native goals ${assessment.verdict} · v1`
          : 'Native assessment policy unavailable',
      };
    return {
      status: solvedAt ? 'solved' : attempts ? 'attempted' : 'new',
      attempts,
      bestScore: numeric(entry.bestScore),
      stars: numeric(entry.stars) || 0,
      solvedAt,
      lastResultAt: numeric(entry.lastResultAt),
      policy: 'legacy-native-score',
      label: solvedAt
        ? 'Legacy native day passed'
        : attempts
          ? `${attempts} legacy native attempt${attempts === 1 ? '' : 's'}`
          : 'Not attempted',
    };
  } catch {
    return { ...empty, status: 'unavailable', label: 'Progress unavailable' };
  }
}
const files = import.meta.glob<Record<string, unknown>>(
  '../../learning/content/data/p/*.json',
  { import: 'default' },
);
const elementDocuments = import.meta.glob<{ elements: { id: string; name: string }[] }>(
  '../../learning/catalog/elements.json',
  { eager: true, import: 'default' },
);
const nativeTypes = new Set(
  elementDocuments['../../learning/catalog/elements.json'].elements.map(
    (element) => element.id,
  ),
);
const elementNames = new Map(
  elementDocuments['../../learning/catalog/elements.json'].elements.map((element) => [
    element.id,
    element.name,
  ]),
);
const requests = import.meta.glob<{ types: { id: string; name: string }[] }>(
  '../../learning/catalog/requests.json',
  { eager: true, import: 'default' },
);
const requestNames = new Map(
  requests['../../learning/catalog/requests.json'].types.map((type) => [
    type.id,
    type.name,
  ]),
);
const monetary = (text: string) => /\bbudget\b|\bcost\b|\$\s*\d/i.test(text);
export async function loadPracticeScenario(
  id: string,
): Promise<PracticeScenarioDetails> {
  const summary = byId.get(id);
  if (!summary) throw new Error(`Unknown native scenario: ${id}`);
  const load = files[`../../learning/content/data/p/${id}.json`];
  if (!load) throw new Error(`The authored scenario ${id} is unavailable.`);
  const problem = await load();
  if (problem.id !== id)
    throw new Error('Scenario identity does not match its authored file.');
  const requirements = clone(record(problem.requirements));
  delete requirements.budgetPerMonth;
  if (Array.isArray(requirements.notes))
    requirements.notes = requirements.notes.filter(
      (note) => typeof note === 'string' && !monetary(note),
    );
  const clarify = Array.isArray(problem.clarify) ? problem.clarify : [];
  const assumptions =
    id === 'url-shortener'
      ? ['Links are immutable: a created short link keeps its destination.']
      : clarify
          .map((item) => record(item).a)
          .filter(
            (value): value is string => typeof value === 'string' && !monetary(value),
          );
  const numbers = Array.isArray(problem.numbers) ? problem.numbers : [];
  const calculations = numbers
    .map((row) => record(row))
    .filter((row) => typeof row.label === 'string' && !monetary(row.label))
    .map((row) => ({
      label: String(row.label),
      value: clone(row.value ?? null),
      ...(typeof row.unit === 'string' ? { unit: row.unit } : {}),
      ...(typeof row.how === 'string' ? { how: row.how } : {}),
    }));
  const requiredProcessing = clone(record(problem.requires));
  const requiredParts = Object.entries(requiredProcessing)
    .filter(([, groups]) => Array.isArray(groups) && groups.length > 0)
    .map(
      ([request, groups]) =>
        `${nativeRequestName(request)} must reach ${(groups as unknown[])
          .map((group) =>
            Array.isArray(group)
              ? group
                  .map((id) => elementNames.get(String(id)) || String(id))
                  .join(' or ')
              : String(group),
          )
          .join(' and ')}`,
    );
  return {
    ...summary,
    requirements: Object.freeze(requirements),
    requiredParts: Object.freeze(requiredParts),
    requiredProcessing: Object.freeze(requiredProcessing),
    assumptions,
    calculations,
    nativeTypeCount: nativeTypes.size,
    runtimeSupport: {
      editor: 'supported',
      runner: 'supported',
      officialGradeWrites: 'native-goals-v1-only',
      canResumeClock: false,
    },
  };
}
function stageOf(stage: unknown): PracticeStage {
  if (['goals', 'design', 'run', 'summary'].includes(String(stage)))
    return normalizeRunStage(stage);
  if (['draw'].includes(String(stage))) return 'run';
  if (['day', 'simulate'].includes(String(stage))) return 'run';
  if (['debrief', 'evaluate'].includes(String(stage))) return 'summary';
  return 'goals';
}
export function readPracticeAttempt(
  id: string,
  attemptId?: string,
  storage?: ReadStorage,
): PracticeSavedAttempt | null {
  return readNativeScenarioAttempt(id, 'practice', 'practice', attemptId, storage);
}
export function readNativeScenarioAttempt(
  id: string,
  mode: 'practice' | 'challenge',
  seed: string,
  attemptId?: string,
  storage?: ReadStorage,
): PracticeSavedAttempt | null {
  if (!byId.has(id)) return null;
  try {
    const source = browserStorage(storage);
    if (!source) return null;
    const prefix = `native.attempt.${mode}.${id}.`;
    const pointerKey =
      mode === 'practice' ? 'native.practice.active.v1' : 'native.daily.active.v1';
    const identity = mode === 'practice' ? id : seed;
    let active = '';
    try {
      const pointers = record(
        JSON.parse(source.getItem('hotpath.v1.' + pointerKey) || '{}'),
      );
      active =
        typeof pointers[identity] === 'string' ? (pointers[identity] as string) : '';
    } catch {
      /* An unreadable pointer never prevents explicit or legacy record reads. */
    }
    const candidates = attemptId
      ? [attemptId]
      : [
          active,
          prefix + seed,
          ...Array.from({ length: source.length }, (_, index) => source.key(index))
            .filter(
              (key): key is string => !!key && key.startsWith('hotpath.v1.' + prefix),
            )
            .map((key) => key.slice('hotpath.v1.'.length)),
        ];
    for (const key of [...new Set(candidates)]) {
      if (!key.startsWith(prefix) || key.length > 512) continue;
      const raw = source.getItem('hotpath.v1.' + key);
      if (!raw) continue;
      let captured: Record<string, unknown>;
      try {
        captured = record(JSON.parse(raw));
      } catch {
        continue;
      }
      const graph = record(captured.graph);
      if (
        captured.version !== 1 ||
        captured.mode !== mode ||
        captured.caseId !== id ||
        (mode === 'challenge' && captured.seed !== seed) ||
        !Array.isArray(graph.nodes) ||
        !Array.isArray(graph.edges) ||
        graph.nodes.some((node) => !nativeTypes.has(String(record(node).type)))
      )
        continue;
      const fields = record(captured.fields);
      const currentRun = record(fields.rootNativeState);
      return {
        attemptId: key,
        scenarioId: id,
        stage: stageOf(captured.workspaceStage || captured.step),
        phase: typeof captured.phase === 'string' ? captured.phase : 'build',
        graph: clone(graph) as unknown as NativeGraph,
        result: clone(
          currentRun.result ?? fields.result ?? fields.retainedResult ?? null,
        ),
        captured: clone(captured),
        resumeClockMs: 0,
        canResumeClock: false,
        provenance: 'saved-native-attempt',
      };
    }
    return null;
  } catch {
    return null;
  }
}
export function nativeRequestName(id: string) {
  return requestNames.get(id) || id;
}

// Historical evidence is readable, but this adapter cannot authorize any new official grade write.
export type PracticeRunEvidence =
  | {
      kind: 'native-full-day';
      runtime: 'native-day-engine';
      coverage: 'full-native-day';
      officialGradeEligible: false;
    }
  | {
      kind: 'native-flow-estimate';
      runtime: 'native-day-engine';
      coverage: 'instantaneous-model';
      officialGradeEligible: false;
    }
  | {
      kind: 'primary-measured-run';
      runtime: 'primary-event-engine';
      coverage: 'measured-run';
      officialGradeEligible: false;
    }
  | {
      kind: 'primary-early-capture';
      runtime: 'primary-event-engine';
      coverage: 'partial-run';
      officialGradeEligible: false;
    };
