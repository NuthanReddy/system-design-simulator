import { buildPool, pickRound, drillStreak, type NativeDrillQuestion } from '../../learning/ui/shell/drill.js';
import { hashSeed, mulberry32 } from '../../learning/sim/rng.js';
import { todayLocal } from '../../learning/compete/daily.js';
import { rootLessons } from './root-learn';

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const prefix = (id: string) => `hotpath.v1.native.diagnostic.attempt.${id}.`;
interface QuestionState { question: NativeDrillQuestion; prediction: string; selected: number | null }
interface Capture {
  version: 1; lessonId: string; date: string; daily: boolean; questions: QuestionState[];
  index: number; skipLeft: number; aggregateRecorded: boolean; roundId: string; sourceAttemptId?: string;
  [key: string]: unknown;
}
function storageOr(storage?: Store) { return storage || globalThis.localStorage; }
export function readNativeDiagnosticAttempt(id: string, attemptId?: string, storage?: Pick<Storage, 'getItem'>) {
  if (!rootLessons.some(lesson => lesson.id === id && id !== 'intro')) return null;
  try {
    const source = storage || globalThis.localStorage;
    const key = attemptId || object(JSON.parse(source.getItem('hotpath.v1.native.diagnostic.active.v1') || '{}'))[id];
    if (typeof key !== 'string' || !key.startsWith(prefix(id)) || key.length > 512) return null;
    const saved = object(JSON.parse(source.getItem(key) || 'null')) as unknown as Capture;
    if (saved.version !== 1 || saved.lessonId !== id || !Array.isArray(saved.questions) || !saved.questions.length ||
      saved.questions.length > 10 || !Number.isInteger(saved.index) || saved.index < 0 || saved.index > saved.questions.length) return null;
    const pool = buildPool(rootLessons.filter(lesson => lesson.id !== 'intro'));
    const canonical = [...pool.quiz, ...pool.num];
    const used = new Set<string>();
    for (const item of saved.questions) {
      const original = canonical.find(question => question.template === item.question.template && question.kind === item.question.kind);
      const correct = original?.kind === 'quiz' ? original.choices[original.answer] : original?.correct;
      const choices = original?.kind === 'quiz' ? original.choices : [original?.correct, ...(original?.others || [])];
      if (!original || original.q !== item.question.q || used.has(item.question.template) || !Array.isArray(item.question.choices) ||
        item.question.choices.length !== choices.length || new Set(item.question.choices).size !== choices.length ||
        item.question.choices.some(choice => !choices.includes(choice)) ||
        item.selected !== null && (!Number.isInteger(item.selected) || item.selected < 0 || item.selected >= item.question.choices.length)) return null;
      item.question.answer = item.question.choices.indexOf(correct!);
      item.question.why = original.why;
      used.add(item.question.template);
    }
    if (saved.questions.slice(0, saved.index).some(item => item.selected === null)) return null;
    return { attemptId: key, lessonId: id, index: saved.index, total: saved.questions.length,
      finished: saved.index === saved.questions.length, captured: copy(saved) };
  } catch { return null; }
}
export function createNativeDiagnosticSession(id: string, attemptId?: string, options: { storage?: Store; date?: string; random?: boolean } = {}) {
  const lesson = rootLessons.find(value => value.id === id && id !== 'intro');
  if (!lesson) throw new Error(`Unknown diagnostic: ${id}`);
  const storage = storageOr(options.storage), date = options.date || todayLocal();
  const existing = attemptId ? readNativeDiagnosticAttempt(id, attemptId, storage) : null;
  if (attemptId && !existing) throw new Error('This diagnostic attempt is unavailable. Its original record was not changed.');
  const uid = globalThis.crypto.randomUUID(), key = prefix(id) + uid;
  let saved: Capture;
  if (existing) saved = { ...copy(existing.captured), sourceAttemptId: existing.attemptId };
  else {
    const progress = object(JSON.parse(storage.getItem('hotpath.v1.lessons') || '{}'));
    const studied = rootLessons.filter(value => value.id !== 'intro' && progress[value.id]);
    const review = studied.length ? studied : rootLessons.filter(value => value.track === 'Start');
    const previous = object(JSON.parse(storage.getItem('hotpath.v1.drill') || '{}'));
    const daily = !options.random && !object(previous.days)[date];
    const rnd = mulberry32(hashSeed(daily ? `drill-${date}` : uid));
    const anchor = pickRound(buildPool([lesson]), 1, rnd);
    const rest = pickRound(buildPool(review.filter(value => value.id !== id)), 9, rnd);
    saved = { version: 1, lessonId: id, date, daily, roundId: key, questions: [...anchor, ...rest].map(question =>
      ({ question, prediction: '', selected: null })), index: 0, skipLeft: 1, aggregateRecorded: false };
  }
  let begun = false, saveError = '', historyError = '';
  const score = () => {
    let right = 0, streak = 0, bestStreak = 0;
    for (const item of saved.questions) {
      if (item.selected === item.question.answer) { right++; bestStreak = Math.max(bestStreak, ++streak); }
      else if (item.selected !== null) streak = 0;
    }
    return { right, bestStreak, total: saved.questions.length };
  };
  const persist = () => {
    if (!begun) return true;
    try {
      const raw = storage.getItem('hotpath.v1.native.diagnostic.active.v1');
      const pointers = raw ? JSON.parse(raw) : {};
      if (!pointers || typeof pointers !== 'object' || Array.isArray(pointers)) throw new Error('Unreadable diagnostic index');
      storage.setItem(key, JSON.stringify(saved));
      storage.setItem('hotpath.v1.native.diagnostic.active.v1', JSON.stringify({ ...pointers, [id]: key }));
      saveError = historyError; return !historyError;
    } catch { saveError = 'The diagnostic round could not be saved. Keep it open; existing records were not overwritten.'; return false; }
  };
  const finish = () => {
    if (saved.aggregateRecorded) return persist();
    try {
      const raw = storage.getItem('hotpath.v1.drill'), previous = raw ? JSON.parse(raw) : {};
      if (!previous || typeof previous !== 'object' || Array.isArray(previous)) throw new Error('Unreadable drill progress');
      for (const field of ['days', 'nativeDiagnosticRounds']) {
        if (previous[field] !== undefined && (!previous[field] || typeof previous[field] !== 'object' || Array.isArray(previous[field])))
          throw new Error('Unreadable drill history map');
      }
      const days = { ...object(previous.days) }, result = score();
      const recorded = object(previous.nativeDiagnosticRounds), roundId = saved.roundId || existing?.attemptId || key;
      if (saved.daily && !days[saved.date]) days[saved.date] = { right: result.right, of: result.total };
      storage.setItem('hotpath.v1.drill', JSON.stringify({ ...previous, best: Math.max(Number(previous.best) || 0, result.bestStreak),
        rounds: (Number(previous.rounds) || 0) + (recorded[roundId] ? 0 : 1), days,
        nativeDiagnosticRounds: { ...recorded, [roundId]: true } }));
      saved.aggregateRecorded = true;
      historyError = '';
      return persist();
    } catch { historyError = saveError = 'The completed diagnostic could not be added to drill history. Your round remains available; retry the save.'; return false; }
  };
  return {
    lessonId: id, attemptId: key, resumedFrom: existing?.attemptId, title: lesson.title,
    get saveError() { return saveError; },
    get index() { return saved.index; }, get total() { return saved.questions.length; },
    get finished() { return saved.index === saved.questions.length; },
    get result() { return score(); }, get skipLeft() { return saved.skipLeft; },
    get daily() { return saved.daily; }, get date() { return saved.date; },
    get question() {
      const item = saved.questions[saved.index];
      if (!item) return null;
      return { kind: item.question.kind, q: item.question.q, lesson: item.question.lesson, calculation: item.question.calculation,
        measures: item.question.measures, prediction: item.prediction, selected: item.selected,
        choices: item.prediction ? copy(item.question.choices) : [],
        feedback: item.selected === null ? null : { correct: item.selected === item.question.answer,
          correctChoice: item.question.choices[item.question.answer], why: item.question.why } };
    },
    begin() { begun = true; return persist(); },
    persist,
    commit(prediction: string) {
      const item = saved.questions[saved.index];
      if (!begun || !item || item.prediction || !prediction.trim()) throw new Error('Commit a prediction before opening choices.');
      item.prediction = prediction.trim(); persist();
    },
    choose(position: number) {
      const item = saved.questions[saved.index];
      if (!begun || !item?.prediction || item.selected !== null || !Number.isInteger(position) || !item.question.choices[position])
        throw new Error('This choice is unavailable.');
      item.selected = position; persist();
    },
    next() {
      if (saved.questions[saved.index]?.selected === null || saved.index >= saved.questions.length) return;
      saved.index++;
      if (saved.index === saved.questions.length) finish(); else persist();
    },
    skip() {
      if (!begun || !saved.skipLeft || saved.index >= saved.questions.length - 1 || saved.questions[saved.index].selected !== null) return;
      saved.skipLeft--; saved.questions.push(saved.questions.splice(saved.index, 1)[0]); persist();
    },
    retrySave() { return saved.index === saved.questions.length && !saved.aggregateRecorded ? finish() : persist(); },
    streak() {
      try { return drillStreak(object(JSON.parse(storage.getItem('hotpath.v1.drill') || '{}').days), saved.date); } catch { return 0; }
    },
  };
}
export type NativeDiagnosticSession = ReturnType<typeof createNativeDiagnosticSession>;
