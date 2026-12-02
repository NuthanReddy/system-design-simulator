// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createRootLearnProgress,
  lessonSteps,
  loadLessonFigure,
  matchRootLessons,
  rootLessonById,
  rootLessons,
  rootLearnHref,
  unfinishedCheck,
} from './root-learn';
import { createRootLessonExperiment } from './root-lesson-experiment';
import type { LessonWork } from './root-learn';

beforeEach(() => localStorage.clear());
describe('integrated learning logic', () => {
  it('finds a named lesson using its authored content without knowing its track', () => {
    expect(matchRootLessons('quorum').map((lesson) => lesson.id)).toContain(
      'copies-quorums',
    );
    expect(matchRootLessons('no-such-topic-937')).toEqual([]);
    expect(matchRootLessons('')).toHaveLength(41);
    const preview = new URL(
      rootLearnHref('https://example.test/app/', {
        view: 'library',
        lessonId: 'copies-quorums',
        query: 'quorum',
      }),
    );
    expect(preview.searchParams.get('topic')).toBe('copies-quorums');
    expect(preview.searchParams.has('lesson')).toBe(false);
  });
  it('retains legacy completions, resume positions, and unrelated progress while refusing URL-only completion', () => {
    const lesson = rootLessonById.get('copies-quorums')!;
    localStorage.setItem('hotpath.v1.lessons', JSON.stringify({ caching: 123 }));
    localStorage.setItem(
      'hotpath.v1.lessonPositions',
      JSON.stringify({ caching: 4, [lesson.id]: 2 }),
    );
    localStorage.setItem(
      'hotpath.v1.progress',
      JSON.stringify({ 'url-shortener': { bestScore: 82, seed: 'kept' } }),
    );
    const adapter = createRootLearnProgress();
    expect(adapter.completed('caching')).toBe(true);
    expect(adapter.position(lesson.id)).toBe(2);
    expect(adapter.finish(lesson)).toBe(false);
    const work: Record<number, LessonWork> = {};
    lessonSteps(lesson).forEach((step, index) => {
      if (step.kind === 'quiz' || step.kind === 'transfer')
        work[index] = {
          prediction: 'Fixed membership and enough replies intersect.',
          predictionCommitted: true,
          answerChecked: true,
          choice: step.answer,
          calculation: step.value,
        };
      if (step.kind === 'defend')
        work[index] = {
          reflection: 'Compare versions and reconcile responders.',
          observed: true,
        };
    });
    const transfer = lessonSteps(lesson).findIndex((step) => step.kind === 'transfer');
    work[transfer].calculation = 10;
    adapter.saveWork(lesson.id, work);
    expect(adapter.finish(lesson)).toBe(false);
    work[transfer].calculation = 1;
    adapter.saveWork(lesson.id, work);
    expect(unfinishedCheck(lesson, work)).toBe(-1);
    expect(adapter.finish(lesson)).toBe(true);
    expect(JSON.parse(localStorage.getItem('hotpath.v1.lessons')!).caching).toBe(123);
    expect(
      JSON.parse(localStorage.getItem('hotpath.v1.progress')!)['url-shortener']
        .bestScore,
    ).toBe(82);
    expect(adapter.position('caching')).toBe(4);
  });
  it('loads every authored figure model without native presentation mounting', async () => {
    const figures = [
      ...new Set(
        rootLessons.flatMap((lesson) =>
          lesson.steps
            .filter((step) => step.kind === 'figure')
            .map((step) => step.figure!),
        ),
      ),
    ];
    for (const id of figures) {
      const model = await loadLessonFigure(id);
      expect(model.view(model.initial()).caption).toBeTruthy();
    }
  });
  it('uses the actual fixed-member quorum transitions and preserves refusal/staleness observations', async () => {
    const model = await loadLessonFigure('copies-quorums');
    let state = model.initial('quorum');
    state = model.update(state, 'write');
    expect(model.view(state).stats!['latest version']).toBe(1);
    state = model.update(state, 'r', 1);
    state = model.update(state, 'read');
    expect(model.view(state).caption).toMatch(/stale|old/i);
  });
  it('keeps authored demo graphs isolated and never passes an unrun experiment', async () => {
    const primary = { nodes: [{ id: 'my-primary', ttlMs: 0 }], rps: 250 };
    localStorage.setItem('breakscale.session.v1', JSON.stringify(primary));
    const demos = rootLessons.flatMap((lesson) =>
      lesson.steps
        .filter((step) => step.kind === 'demo')
        .map((step) => ({ lesson, step })),
    );
    expect(demos.length).toBeGreaterThan(0);
    for (const { lesson, step } of demos) {
      const session = createRootLessonExperiment(lesson, step);
      expect(session.sim.clockMs).toBe(0);
      expect(session.goal().passed).toBe(false);
      expect(session.goal().reason).not.toContain('no automatic goal');
    }
    const first = createRootLessonExperiment(demos[0].lesson, demos[0].step);
    await first.run(60000, () => {});
    expect(first.sim.clockMs).toBe(60000);
    const served = createRootLessonExperiment(demos[0].lesson, {
      ...demos[0].step,
      setup: { ...demos[0].step.setup, events: [] },
      goal: { metric: 'availability', op: '>=', value: 0.1, holdSec: 20 },
    });
    await served.run(60000, () => {});
    expect(served.goal().passed).toBe(true);
    expect(JSON.parse(localStorage.getItem('breakscale.session.v1')!)).toEqual(primary);
  });
  it('checks intro edits on the actual instructed paths and waits for its authored event/day end', () => {
    const lesson = rootLessonById.get('intro')!,
      step = lesson.steps[0];
    const session = createRootLessonExperiment(lesson, step);
    expect(session.introReady(2)).toBe(false);
    session.sim.setKnob('app', 'units', 5);
    expect(session.introReady(2)).toBe(true);
    session.insert('regional-lb', 'users>app');
    expect(session.introReady(4)).toBe(true);
    expect(session.introReady(6)).toBe(false);
    session.insert('cache', 'app>db');
    expect(session.introReady(6)).toBe(true);
    expect(session.introReady(8)).toBe(false);
    expect(session.introReady(9)).toBe(false);
  });
  it('does not erase fresh duplicate evidence when React reads the same observation twice', async () => {
    const lesson = rootLessonById.get('idempotency-retries')!;
    const authored = lesson.steps.find((step) => step.kind === 'demo')!;
    const session = createRootLessonExperiment(lesson, {
      ...authored,
      setup: { ...authored.setup, events: [] },
      goal: { metric: 'duplicates', op: '==', value: 0 },
    });
    const state = session.sim.state();
    const observation = {
      ...state,
      clockMs: 10000,
      traffic: { offeredRps: 1000, successRps: 1000, failRps: 0 },
      slo: { ...state.slo, safety: { ...state.slo.safety, duplicates: 2 } },
    };
    vi.spyOn(session.sim, 'state').mockReturnValue(observation);
    await session.run(10000, () => {});
    expect(session.goal().passed).toBe(false);
    expect(session.goal().value).toBe(2);
    expect(session.goal().passed).toBe(false);
    vi.restoreAllMocks();
  });
});
