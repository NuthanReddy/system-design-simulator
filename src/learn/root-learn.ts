import { lessons } from '../../learning/content/lessons/index.js';
import { transferFor, transferCorrect } from '../../learning/content/transfers.js';
import { createStore } from '../../learning/core/store.js';
import { createProgress } from '../../learning/ui/shell/progress.js';
import {
  readPrimaryLessonCompletion,
  primaryReadingCompleted,
  savePrimaryReadingCompletion,
} from '../practice/exercise-completion';

export interface LessonStep {
  kind: string;
  title?: string;
  text?: string;
  tap?: boolean;
  figure?: string;
  view?: string;
  q?: string;
  choices?: string[];
  answer?: number;
  why?: string;
  calculation?: string;
  value?: number;
  unit?: string;
  tolerance?: number;
  checklist?: string[];
  model?: string;
  rows?: { label: string; value: string | number; how?: string }[];
  prompt?: string;
  hint?: string;
  estimate?: string;
  setup?: Record<string, unknown>;
  goal?: Record<string, unknown>;
  beats?: { caption: string; at?: unknown; waitFor?: Record<string, unknown> }[];
}
export interface RootLesson {
  id: string;
  title: string;
  track?: string;
  summary?: string;
  minutes?: number;
  takeaway?: string;
  steps: LessonStep[];
  transfer?: LessonStep;
}
export interface LessonWork {
  prediction?: string;
  predictionCommitted?: boolean;
  answerChecked?: boolean;
  choice?: number;
  calculation?: number;
  reflection?: string;
  observed?: boolean;
  figureState?: Record<string, unknown>;
  graph?: unknown;
  beat?: number;
  goalReached?: boolean;
}
export interface RootLearnNavigation {
  view: 'library' | 'lesson';
  lessonId?: string;
  query: string;
  step?: number;
}
export const rootLessons = lessons as RootLesson[];
export const rootLessonById = new Map(rootLessons.map((lesson) => [lesson.id, lesson]));
export function lessonSteps(lesson: RootLesson): LessonStep[] {
  const transfer = lesson.transfer || transferFor(lesson.id);
  return [
    ...lesson.steps,
    ...(transfer ? [transfer as LessonStep] : []),
    { kind: 'takeaway', title: 'Takeaway', text: lesson.takeaway || lesson.summary },
  ];
}
export function matchRootLessons(query: string) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return rootLessons.filter((lesson) => {
    const text = [
      lesson.title,
      lesson.track,
      lesson.summary,
      ...lesson.steps.map((step) =>
        [step.title, step.text, step.q, step.prompt].join(' '),
      ),
    ]
      .join(' ')
      .toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  });
}
export function checkedStep(
  step: LessonStep,
  work: LessonWork = {},
  primaryCompleted = false,
) {
  if (step.kind === 'quiz')
    return (
      !!work.prediction?.trim() &&
      !!work.predictionCommitted &&
      !!work.answerChecked &&
      work.choice === step.answer
    );
  if (step.kind === 'transfer')
    return (
      !!work.prediction?.trim() &&
      !!work.predictionCommitted &&
      !!work.answerChecked &&
      transferCorrect(step, work.choice, work.calculation)
    );
  if (step.kind === 'defend')
    return !!work.reflection?.trim() && work.observed === true;
  if (step.kind === 'script') return work.goalReached === true || primaryCompleted;
  return true;
}
export function unfinishedCheck(
  lesson: RootLesson,
  work: Record<number, LessonWork>,
  includePrimary = false,
) {
  return lessonSteps(lesson).findIndex(
    (step, index) =>
      !checkedStep(
        step,
        work[index],
        includePrimary && !!readPrimaryLessonCompletion(lesson.id, index),
      ),
  );
}
export function rootLearnHref(base: string, state: RootLearnNavigation) {
  const query = new URLSearchParams({ workspace: 'learn' });
  if (state.lessonId)
    query.set(state.view === 'lesson' ? 'lesson' : 'topic', state.lessonId);
  if (state.query) query.set('q', state.query);
  if (state.view === 'lesson' && Number.isInteger(state.step) && state.step! >= 0)
    query.set('step', String(state.step));
  return `${base}?${query}`;
}
interface LearnStore {
  get: (key: string, fallback?: unknown) => unknown;
  set: (key: string, value: unknown) => boolean;
}
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
export function createRootLearnProgress(store: LearnStore = createStore()) {
  return {
    completed(id: string) {
      return !!object(store.get('lessons', {}))[id] || primaryReadingCompleted(id);
    },
    position(id: string) {
      const value = object(store.get('lessonPositions', {}))[id];
      return Number.isInteger(value) && Number(value) >= 0 ? Number(value) : undefined;
    },
    remember(id: string, step: number) {
      return store.set('lessonPositions', {
        ...object(store.get('lessonPositions', {})),
        [id]: step,
      });
    },
    work(id: string) {
      return object(store.get(`rootLearnWork.${id}`, {})) as Record<number, LessonWork>;
    },
    saveWork(id: string, work: Record<number, LessonWork>) {
      return store.set(`rootLearnWork.${id}`, work);
    },
    finish(lesson: RootLesson) {
      const work = this.work(lesson.id);
      if (unfinishedCheck(lesson, work, true) !== -1) return false;
      if (
        lessonSteps(lesson).some(
          (_step, index) =>
            !work[index]?.goalReached && readPrimaryLessonCompletion(lesson.id, index),
        )
      )
        return savePrimaryReadingCompletion(lesson.id);
      // Reload the legacy progress object before writing, retaining other tabs' scenario results.
      createProgress(store, { emit() {} }).lessonDone(lesson.id);
      if (lesson.id === 'intro') {
        store.set('seenIntro', true);
        store.set('introTaken', true);
      }
      return this.completed(lesson.id);
    },
  };
}
export interface FigureControl {
  id: string;
  label: string;
  type: 'range' | 'select' | 'button' | 'checkbox';
  min?: number;
  max?: number;
  step?: number;
  value?: number;
  options?: (string | [string, string])[];
  when?: (state: Record<string, unknown>) => boolean;
}
export interface LessonFigureModel {
  note: string;
  controls: FigureControl[];
  initial: (view?: string) => Record<string, unknown>;
  update: (
    state: Record<string, unknown>,
    action: string,
    value?: unknown,
  ) => Record<string, unknown>;
  view: (state: Record<string, unknown>) => {
    caption: string;
    stats?: Record<string, string | number>;
  };
}
const figureModels = import.meta.glob<LessonFigureModel>(
  [
    '../../learning/ui/figures/*.js',
    '!../../learning/ui/figures/bench.js',
    '!../../learning/ui/figures/styles.js',
  ],
  { import: 'model' },
);
export async function loadLessonFigure(id: string): Promise<LessonFigureModel> {
  if (!rootLessonById.has(id)) throw new Error('Unknown lesson figure.');
  const load = figureModels[`../../learning/ui/figures/${id}.js`];
  if (!load) throw new Error('This lesson has no registered figure model.');
  return load();
}
