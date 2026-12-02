// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { createNativeDiagnosticSession, readNativeDiagnosticAttempt } from './native-diagnostic-session';
import { rootLessons } from './root-learn';
beforeEach(() => localStorage.clear());
it('opens actual authored mechanisms without writes or spoilers, with a committed prediction and one real deferred skip', () => {
  for (const lesson of rootLessons.filter(value => value.id !== 'intro')) {
    const session = createNativeDiagnosticSession(lesson.id);
    expect(session.question?.lesson).toBe(lesson.title);
    expect(session.total).toBeGreaterThan(0);
    expect(session.total).toBeLessThanOrEqual(10);
    expect(session.question?.choices).toEqual([]);
    expect(session.question?.feedback).toBeNull();
  }
  expect(localStorage.length).toBe(0);
  const session = createNativeDiagnosticSession('copies-quorums');
  session.begin();
  expect(() => session.choose(0)).toThrow();
  session.commit('A majority will overlap.');
  expect(session.question?.choices.length).toBeGreaterThan(1);
  const skipped = session.question?.q;
  session.skip();
  expect(session.skipLeft).toBe(0);
  expect(session.question?.q).not.toBe(skipped);
});
it('resumes an actual saved branch and finishes ten distinct mechanisms exactly once without changing lesson or scenario progress', () => {
  localStorage.setItem('hotpath.v1.lessons', JSON.stringify(Object.fromEntries(rootLessons.map(lesson => [lesson.id, true]))));
  localStorage.setItem('hotpath.v1.drill', '{"best":7,"rounds":5,"days":{"2026-01-01":{"right":2,"of":3}},"unknown":"retained"}');
  localStorage.setItem('hotpath.v1.progress', '{"opaque":"unchanged"}');
  const session = createNativeDiagnosticSession('copies-quorums');
  expect(session.total).toBe(10); session.begin(); session.commit('Committed before choices'); session.choose(0); session.next();
  const original = localStorage.getItem(session.attemptId);
  const resumed = createNativeDiagnosticSession('copies-quorums', session.attemptId);
  expect(resumed.index).toBe(1); resumed.begin();
  while (!resumed.finished) { resumed.commit('Prediction'); resumed.choose(0); resumed.next(); }
  expect(localStorage.getItem(session.attemptId)).toBe(original);
  const progress = JSON.parse(localStorage.getItem('hotpath.v1.drill')!);
  expect(progress.rounds).toBe(6); expect(progress.unknown).toBe('retained');
  expect(progress.days['2026-01-01']).toEqual({ right: 2, of: 3 });
  resumed.retrySave(); resumed.persist();
  expect(JSON.parse(localStorage.getItem('hotpath.v1.drill')!).rounds).toBe(6);
  expect(readNativeDiagnosticAttempt('copies-quorums', resumed.attemptId)?.finished).toBe(true);
  expect(localStorage.getItem('hotpath.v1.progress')).toBe('{"opaque":"unchanged"}');
  expect(localStorage.getItem('hotpath.v1.native.assessments.v1')).toBeNull();
});
it('protects unreadable drill history and retries a completed round without recording it twice', () => {
  const session = createNativeDiagnosticSession('copies-quorums');
  session.begin();
  localStorage.setItem('hotpath.v1.drill', '{unreadable');
  while (!session.finished) { session.commit('Prediction'); session.choose(0); session.next(); }
  expect(session.saveError).toContain('could not be added');
  expect(session.persist()).toBe(false);
  expect(localStorage.getItem('hotpath.v1.drill')).toBe('{unreadable');
  localStorage.setItem('hotpath.v1.drill', '{"rounds":9,"days":{},"unknown":"kept"}');
  expect(session.retrySave()).toBe(true);
  session.retrySave();
  expect(JSON.parse(localStorage.getItem('hotpath.v1.drill')!).rounds).toBe(10);
  expect(JSON.parse(localStorage.getItem('hotpath.v1.drill')!).unknown).toBe('kept');
});
