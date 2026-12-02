import { LEARNING_PATH } from '../content/learningPath';
import { CHALLENGES, challengeById } from '../sim/challenges';
import { INCIDENTS } from '../sim/incidents';
import { badgeFor, loadChallengeStore } from '../challengeWorkspace';
import { loadExplored, stepName, stepStatus } from './pathProgress';
import { rootLessons, type LessonStep } from './root-learn';
import { getPracticeCatalog, readNativeGoalAssessment, readPracticeAttempt, readPracticeProgress } from '../practice/scenario-catalog';
import { dailyFor, isDateStr, todayLocal } from '../../learning/compete/daily.js';
import { readNativeDailyAttempt } from '../practice/native-daily';
import { readNativeDiagnosticAttempt } from './native-diagnostic-session';
export { loadNativeDailyScenario, readNativeDailyAttempt } from '../practice/native-daily';
export { readNativeDiagnosticAttempt } from './native-diagnostic-session';

export type LearnCollection = 'lessons' | 'paths' | 'walkthroughs' | 'challenges';
export type UnifiedLearnKind = 'lesson' | 'path' | 'incident' | 'challenge' | 'practice' | 'daily' | 'diagnostic';
export type CatalogIntent = 'lesson' | 'path' | 'walkthrough' | 'challenge' | 'scenario' | 'daily' | 'diagnostic';
export function catalogIntent(item: Pick<UnifiedLearnItem, 'kind'>): CatalogIntent {
  return item.kind === 'incident' ? 'walkthrough' : item.kind === 'practice' ? 'scenario' : item.kind;
}
export function catalogStepVerb(kind: string): string {
  return ({ lesson: 'Read lesson', example: 'Open guided experiment', incident: 'Open walkthrough',
    challenge: 'Start challenge', practice: 'Start scenario', daily: 'Start daily scenario',
    diagnostic: 'Start diagnostic review' } as Record<string, string>)[kind] || 'Open step';
}
export function practiceBrief(item: UnifiedLearnItem) {
  const challenge = item.kind === 'challenge' ? challengeById(item.action.id) : undefined;
  const scenarioId = item.kind === 'daily' ? getNativeDaily(item.id.slice(6)).problemId : item.action.id;
  const scenario = item.kind === 'practice' || item.kind === 'daily'
    ? getPracticeCatalog().find(entry => entry.id === scenarioId) : undefined;
  const goals = challenge?.goals.map(goal =>
    `${goal.route ? `${goal.route}: ` : ''}${({
      p99: 'p99', p95: 'p95', errorRate: 'Loss', lostWrites: 'Lost writes',
      lostJobs: 'Lost jobs', queueDepth: 'Queue depth', doubleCharges: 'Double charges',
      lostAckedWrites: 'Lost acknowledged writes', staleReads: 'Stale reads',
    })[goal.metric]} ≤ ${goal.max}${goal.metric === 'p99' || goal.metric === 'p95' ? ' ms' : goal.metric === 'errorRate' ? '%' : ''}`) || scenario?.goals || [];
  return { challenge, scenario, goals, scope: challenge ? 'Checked goals' : scenario ? 'Authored targets' : 'Knowledge checks' };
}
export interface UnifiedLearnItem {
  id: string; title: string; collection: LearnCollection; kind: UnifiedLearnKind;
  runtime: 'lesson-model' | 'primary-event' | 'native-99';
  summary: string; topics: string[]; progressLabel: string; prerequisites: string[];
  steps?: { id: string; title: string; kind: string; progressLabel: string; summary?: string }[];
  nextStep?: { id: string; title: string; kind: 'example' | 'challenge' | 'incident'; progressLabel: string };
  action: { kind: string; id: string };
  canStart?: boolean; disabledReason?: string; attemptId?: string; difficulty?: string;
}
export type CatalogReadStorage = Pick<Storage, 'getItem' | 'length' | 'key'>;
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ?
  value as Record<string, unknown> : {};
function safeStorage(storage?: CatalogReadStorage): CatalogReadStorage {
  let source = storage;
  if (!source) { try { source = globalThis.localStorage; } catch { /* A catalog must still be usable without storage. */ } }
  return {
    get length() { try { return source?.length || 0; } catch { return 0; } },
    getItem(key) {
      if (!source) throw new Error('Progress storage is unavailable.');
      return source.getItem(key);
    },
    key(index) { try { return source?.key(index) || null; } catch { return null; } },
  };
}
function saved(storage: CatalogReadStorage, key: string) {
  try { return object(JSON.parse(storage.getItem(key) || '{}')); } catch { return {}; }
}
const liteFiles = import.meta.glob<{ problems: Record<string, unknown>[] }>(
  '../../learning/content/data/lite.json', { eager: true, import: 'default' });
const lite = liteFiles['../../learning/content/data/lite.json'];
export function getNativeDaily(date = todayLocal()) {
  return dailyFor(isDateStr(date) ? date : todayLocal(), lite.problems);
}

// Lessons remain in root-learn's canonical 41-item catalog; no second lesson identity or progress store.
export function getUnifiedCatalog(storage?: CatalogReadStorage, date = todayLocal()): UnifiedLearnItem[] {
  const source = safeStorage(storage), store = loadChallengeStore([...CHALLENGES, ...INCIDENTS.map(incident => incident.brief)], source),
    explored = loadExplored(source);
  const badge = (id: string) => {
    const challenge = challengeById(id);
    return challenge ? badgeFor(store, challenge) : null;
  };
  const progress = (id: string) => badge(id) === 'passed' ? 'Passed current brief' :
    badge(id) === 'in-progress' ? 'Saved primary attempt' : 'Not attempted';
  const items: UnifiedLearnItem[] = LEARNING_PATH.map(track => {
    const steps = track.steps.map(step => ({
      id: step.id, kind: step.kind, title: stepName(step), summary: step.learn,
      progressLabel: ({ done: 'Complete', started: 'In progress', todo: 'Not started' })[stepStatus(step, explored, badge)],
    }));
    return { id: `path:${track.id}`, title: track.title, collection: 'paths', kind: 'path',
      runtime: 'primary-event', summary: track.about, topics: [track.title], prerequisites: [],
      progressLabel: `${steps.filter(step => step.progressLabel === 'Complete').length}/${steps.length} steps complete`,
      steps, nextStep: steps.find(step => step.progressLabel !== 'Complete'),
      action: { kind: 'path', id: track.id }, canStart: true };
  });
  items.push(...INCIDENTS.map(incident => ({
    id: `incident:${incident.id}`, title: incident.name, collection: 'walkthroughs' as const, kind: 'incident' as const,
    runtime: 'primary-event' as const, summary: `${incident.tagline} ${incident.simNote}`,
    topics: ['Event walkthrough', 'Incident', incident.id, incident.date, incident.source.title], prerequisites: [], progressLabel: progress(incident.brief.id),
    action: { kind: 'incident', id: incident.id }, canStart: true,
  })));
  // Incident briefs are reached through their story's Fix it action, never duplicated as challenge cards.
  items.push(...CHALLENGES.map(challenge => ({
    id: `challenge:${challenge.id}`, title: challenge.name, collection: 'challenges' as const, kind: 'challenge' as const,
    runtime: 'primary-event' as const, summary: challenge.brief, topics: ['Primary challenge', `Tier ${challenge.tier || 1}`],
    prerequisites: [], progressLabel: progress(challenge.id), action: { kind: 'challenge', id: challenge.id }, canStart: true,
  })));
  items.push(...getPracticeCatalog().map(scenario => {
    const attempt = readPracticeAttempt(scenario.id, undefined, source);
    const progress = readPracticeProgress(scenario.id, source);
    return {
      id: `practice:${scenario.id}`, title: scenario.title, collection: 'challenges' as const, kind: 'practice' as const,
      runtime: 'native-99' as const, summary: scenario.prompt, topics: [...scenario.topics, scenario.groupTitle, scenario.difficulty],
      difficulty: scenario.difficulty,
      prerequisites: [], progressLabel: progress.status === 'new' && attempt ?
        'Saved native design · no native day trial recorded' : progress.label,
      action: { kind: 'practice', id: scenario.id }, canStart: true, ...(attempt ? { attemptId: attempt.attemptId } : {}),
    };
  }));
  const daily = getNativeDaily(date), scenario = getPracticeCatalog().find(entry => entry.id === daily.problemId);
  if (scenario) {
    const attempt = readNativeDailyAttempt(daily.date, undefined, source);
    const best = object(object(saved(source, 'hotpath.v1.bests').best)[`challenge:${scenario.id}:${daily.seed}`]);
    let assessment: ReturnType<typeof readNativeGoalAssessment> = null;
    try { assessment = readNativeGoalAssessment('challenge', scenario.id, daily.seed, source); } catch { /* Legacy records remain readable. */ }
    items.push({
      id: `daily:${daily.date}`, title: `Daily challenge: ${scenario.title}`, collection: 'challenges', kind: 'daily',
      runtime: 'native-99', summary: `Seed ${daily.seed}. An authored native day with seeded workload and event variations.`,
      topics: [...scenario.topics, 'Native daily', daily.date], prerequisites: [],
      progressLabel: assessment ? assessment.supported ? `Seeded native goals ${assessment.verdict} · v1` : 'Native daily assessment policy unavailable' :
        best.passed === true ? 'Legacy seeded native day passed' : typeof best.attempts === 'number' && best.attempts > 0 ?
        `${best.attempts} seeded native attempts` : 'Not attempted',
      action: { kind: 'daily', id: daily.date }, canStart: daily.date <= todayLocal(),
      ...(daily.date > todayLocal() ? { disabledReason: 'Future daily dates are not available yet.' } : {}),
      ...(attempt ? { attemptId: attempt.attemptId } : {}),
    });
  }
  const drill = saved(source, 'hotpath.v1.drill'), rounds = typeof drill.rounds === 'number' ? drill.rounds : 0;
  items.push(...rootLessons.filter(lesson => lesson.id !== 'intro').map(lesson => {
    const attempt = readNativeDiagnosticAttempt(lesson.id, undefined, source);
    return {
    id: `diagnostic:${lesson.id}`, title: `${lesson.title} diagnostic`, collection: 'challenges' as const,
    kind: 'diagnostic' as const, runtime: 'lesson-model' as const,
    summary: `An authored diagnostic round anchored to ${lesson.title.toLowerCase()}, reviewing distinct studied or introductory mechanisms. Predict before choosing; short sets are shown honestly when fewer than ten mechanisms are eligible.`,
    topics: ['Diagnostic', lesson.track || 'Systems'], prerequisites: [],
    progressLabel: rounds > 0 ? `${rounds} drill rounds recorded (not a per-lesson pass)` : 'No drill rounds recorded',
    action: { kind: 'diagnostic', id: lesson.id }, canStart: true,
    ...(attempt ? { attemptId: attempt.attemptId } : {}),
  }; }));
  return items;
}

export async function loadNativeDiagnostic(id: string): Promise<LessonStep> {
  if (!rootLessons.some(lesson => lesson.id === id && id !== 'intro')) throw new Error(`Unknown diagnostic: ${id}`);
  const { drillCase } = await import('../../learning/content/drills.js');
  const test = drillCase(id);
  if (!test) throw new Error(`The authored diagnostic ${id} is unavailable.`);
  return test;
}
