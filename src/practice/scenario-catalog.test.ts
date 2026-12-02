// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getPracticeCatalog, loadPracticeScenario, readPracticeAttempt, readPracticeProgress } from './scenario-catalog';
import { getNativeDaily, getUnifiedCatalog, loadNativeDiagnostic } from '../learn/unified-catalog';
import { LEARNING_PATH } from '../content/learningPath';
import { CHALLENGES } from '../sim/challenges';
import { INCIDENTS } from '../sim/incidents';
import { CHALLENGES_KEY } from '../challengeWorkspace';
import { rootLessons } from '../learn/root-learn';

const cases = import.meta.glob<Record<string, unknown>>('../../learning/content/data/p/*.json', { import: 'default' });
const elements = import.meta.glob<{ elements: { id: string }[] }>('../../learning/catalog/elements.json', { eager: true, import: 'default' });
beforeEach(() => { vi.restoreAllMocks(); localStorage.clear(); });
describe('read-only scenario and unified catalog adapters', () => {
  it('retains all 82 authored briefs and fixed contracts without publishing solutions or financial requirements', async () => {
    expect(getPracticeCatalog()).toHaveLength(82);
    for (const summary of getPracticeCatalog()) {
      const raw = await cases[`../../learning/content/data/p/${summary.id}.json`]();
      const snapshot = JSON.stringify(raw);
      const selected = await loadPracticeScenario(summary.id);
      expect(summary.title).toBe(raw.title);
      expect(summary.prompt).toBe(raw.brief);
      expect(summary.topics).toEqual(raw.concepts);
      expect(selected.nativeTypeCount).toBe(99);
      expect(selected.requiredProcessing).toEqual(raw.requires || {});
      expect(Array.isArray(selected.requiredParts)).toBe(true);
      expect(selected.runtimeSupport).toEqual({ editor: 'supported', runner: 'supported', officialGradeWrites: 'native-goals-v1-only', canResumeClock: false });
      expect(selected.requirements).not.toHaveProperty('budgetPerMonth');
      for (const forbidden of ['starter', 'hints', 'editorial', 'correctness', 'twist', 'answer']) {
        expect(summary).not.toHaveProperty(forbidden);
        expect(selected).not.toHaveProperty(forbidden);
      }
      expect(JSON.stringify(raw)).toBe(snapshot);
    }
    const checkout = await loadPracticeScenario('payments-checkout');
    expect(checkout.requirements.peakRps).toBe(2000);
    expect(checkout.requirements.latencyP99Ms).toEqual({ default: 300, payment: 3500 });
    expect(checkout.goals).toContain('Required proof: audit-log');
    expect((await loadPracticeScenario('url-shortener')).assumptions[0]).toContain('immutable');
    await expect(loadPracticeScenario('not-a-case')).rejects.toThrow('Unknown native scenario');
  });
  it('makes browsing, selecting and record reads incapable of creating attempts or writing grades', async () => {
    localStorage.setItem('hotpath.v1.progress', JSON.stringify({
      'payments-checkout': { attempts: 3, bestScore: 87, stars: 2, solvedAt: 100, lastResultAt: 200, oldBudget: 5200 },
    }));
    const write = vi.spyOn(Storage.prototype, 'setItem');
    expect(readPracticeProgress('payments-checkout')).toMatchObject({ status: 'solved', attempts: 3, bestScore: 87, stars: 2 });
    expect(readPracticeProgress('url-shortener').status).toBe('new');
    getPracticeCatalog(); getUnifiedCatalog();
    await loadPracticeScenario('payments-checkout');
    expect(readPracticeAttempt('payments-checkout')).toBeNull();
    expect(write).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem('hotpath.v1.progress')!)['payments-checkout'].oldBudget).toBe(5200);
    const blocked = { length: 0, key: () => null, getItem: () => { throw new Error('blocked'); } };
    expect(readPracticeProgress('payments-checkout', blocked).status).toBe('unavailable');
    expect(getUnifiedCatalog(blocked).find(item => item.id === 'practice:payments-checkout')?.progressLabel).toBe('Progress unavailable');
  });
  it('reads only native case-specific saved attempts and preserves opaque records without pretending to restore a clock', () => {
    const id = 'payments-checkout', key = `native.attempt.practice.${id}.practice`;
    const captured = { version: 1, mode: 'practice', caseId: id, seed: 'practice', workspaceStage: 'summary', phase: 'done',
      graph: { nodes: [{ id: 'a', type: elements['../../learning/catalog/elements.json'].elements[0].id }], edges: [] },
      fields: { retainedResult: { availability: 0.99, budgetPerMonth: 5200 }, interviewSaved: { custom: 'retain me' } },
      unknownFutureMetadata: { version: 9 } };
    localStorage.setItem('hotpath.v1.' + key, JSON.stringify(captured));
    const before = localStorage.getItem('hotpath.v1.' + key);
    const write = vi.spyOn(Storage.prototype, 'setItem');
    const attempt = readPracticeAttempt(id);
    expect(attempt).toMatchObject({ attemptId: key, stage: 'summary', provenance: 'saved-native-attempt', resumeClockMs: 0, canResumeClock: false });
    expect(attempt?.captured).toEqual(captured);
    expect(attempt?.result).toEqual(captured.fields.retainedResult);
    expect(readPracticeAttempt('url-shortener', key)).toBeNull();
    expect(write).not.toHaveBeenCalled();
    expect(localStorage.getItem('hotpath.v1.' + key)).toBe(before);
    vi.restoreAllMocks();
    localStorage.setItem('hotpath.v1.' + key, JSON.stringify({ ...captured, mode: 'challenge' }));
    expect(readPracticeAttempt(id, key)).toBeNull();
    localStorage.setItem('hotpath.v1.' + key, JSON.stringify({ ...captured, graph: { nodes: [{ id: 'root', kind: 'client' }], edges: [] } }));
    expect(readPracticeAttempt(id, key)).toBeNull();
    localStorage.setItem('hotpath.v1.' + key, '{broken');
    localStorage.setItem(`hotpath.v1.native.attempt.practice.${id}.older`, JSON.stringify(captured));
    expect(readPracticeAttempt(id)?.attemptId).toBe(`native.attempt.practice.${id}.older`);
  });
  it('keeps real ordered path steps and version-aware primary progress without duplicate incident challenges', () => {
    const track = LEARNING_PATH[0], first = track.steps[0];
    localStorage.setItem('breakscale.path.v1', JSON.stringify({ explored: [first.id] }));
    const challenge = CHALLENGES[0], incident = INCIDENTS[0];
    localStorage.setItem(CHALLENGES_KEY, JSON.stringify({ progress: {
      [challenge.id]: { version: challenge.version - 1, passedAt: '2026-11-26', hintsUsed: 0 },
      [incident.brief.id]: { version: incident.brief.version, passedAt: '2026-11-26', hintsUsed: 0 },
    } }));
    const write = vi.spyOn(Storage.prototype, 'setItem'), catalog = getUnifiedCatalog(undefined, '2026-11-26');
    expect(catalog.filter(item => item.kind === 'path')).toHaveLength(10);
    expect(catalog.filter(item => item.kind === 'practice')).toHaveLength(82);
    expect(catalog.filter(item => item.kind === 'incident')).toHaveLength(6);
    expect(catalog.filter(item => item.kind === 'challenge')).toHaveLength(18);
    expect(new Set(catalog.map(item => item.id)).size).toBe(catalog.length);
    for (const path of LEARNING_PATH) {
      expect(catalog.find(item => item.id === `path:${path.id}`)?.steps?.map(step => ({ kind: step.kind, id: step.id })))
        .toEqual(path.steps.map(step => ({ kind: step.kind, id: step.id })));
    }
    expect(catalog.find(item => item.id === `path:${track.id}`)?.nextStep?.id).toBe(track.steps[1].id);
    expect(catalog.find(item => item.id === `challenge:${challenge.id}`)?.progressLabel).toBe('Not attempted');
    expect(catalog.find(item => item.id === `incident:${incident.id}`)?.progressLabel).toBe('Passed current brief');
    expect(catalog.some(item => item.id === `challenge:${incident.brief.id}`)).toBe(false);
    expect(write).not.toHaveBeenCalled();
  });
  it('uses actual seeded daily identities and aggregate diagnostic history, not fabricated individual grades', async () => {
    const daily = getNativeDaily('2026-11-26');
    localStorage.setItem('hotpath.v1.bests', JSON.stringify({ best: {
      [`challenge:${daily.problemId}:${daily.seed}`]: { passed: true, attempts: 2, total: 93, costPerMonth: 3400 },
    } }));
    localStorage.setItem('hotpath.v1.drill', JSON.stringify({ rounds: 4, best: 3 }));
    const catalog = getUnifiedCatalog(undefined, daily.date);
    expect(catalog.find(item => item.id === `daily:${daily.date}`)).toMatchObject({ canStart: true, progressLabel: 'Legacy seeded native day passed' });
    expect(catalog.filter(item => item.kind === 'diagnostic')).toHaveLength(40);
    expect(catalog.find(item => item.kind === 'diagnostic')?.progressLabel).toContain('not a per-lesson pass');
    expect(getUnifiedCatalog(undefined, '2099-01-01').find(item => item.kind === 'daily'))
      .toMatchObject({ canStart: false, disabledReason: 'Future daily dates are not available yet.' });
    for (const lesson of rootLessons.filter(item => item.id !== 'intro')) {
      const drill = await loadNativeDiagnostic(lesson.id);
      expect(drill.choices?.length).toBeGreaterThan(1);
      expect(typeof drill.answer).toBe('number');
      expect(typeof drill.value).toBe('number');
    }
    await expect(loadNativeDiagnostic('intro')).rejects.toThrow('Unknown diagnostic');
  });
  it('honors current fixed-goal records without mixing them with older scores or treating missing evidence as a pass', () => {
    const id = 'payments-checkout', key = `practice:${id}:practice`;
    localStorage.setItem('hotpath.v1.progress', JSON.stringify({ [id]: {
      attempts: 8, bestScore: 920, stars: 3, solvedAt: 90, lastResultAt: 100,
    } }));
    const assessment = { attempts: 2, last: { policyVersion: 'native-goals-v1', verdict: 'missed',
      checks: { availability: true, latency: false, safety: true }, at: 200 } };
    localStorage.setItem('hotpath.v1.native.assessments.v1', JSON.stringify({ [key]: assessment }));
    expect(readPracticeProgress(id)).toMatchObject({ status: 'attempted', attempts: 2, bestScore: null, stars: 0,
      nativeVerdict: 'missed', legacyBestScore: 920, legacyStars: 3, legacyAttempts: 8 });
    assessment.last.verdict = 'met';
    localStorage.setItem('hotpath.v1.native.assessments.v1', JSON.stringify({ [key]: assessment }));
    expect(readPracticeProgress(id).status).not.toBe('solved');
    assessment.last.checks.latency = true;
    localStorage.setItem('hotpath.v1.native.assessments.v1', JSON.stringify({ [key]: assessment }));
    expect(readPracticeProgress(id)).toMatchObject({ status: 'solved', solvedAt: 200, policy: 'native-goals-v1' });
    assessment.last.policyVersion = 'unsupported-v2';
    localStorage.setItem('hotpath.v1.native.assessments.v1', JSON.stringify({ [key]: assessment }));
    expect(readPracticeProgress(id).status).toBe('unavailable');
    expect(JSON.parse(localStorage.getItem('hotpath.v1.progress')!)[id].bestScore).toBe(920);
  });
  it('reads seeded native fixed-goal assessments separately from legacy daily score records', () => {
    const daily = getNativeDaily('2026-11-26');
    localStorage.setItem('hotpath.v1.bests', JSON.stringify({ best: {
      [`challenge:${daily.problemId}:${daily.seed}`]: { passed: true, total: 950 },
    } }));
    localStorage.setItem('hotpath.v1.native.assessments.v1', JSON.stringify({
      [`challenge:${daily.problemId}:${daily.seed}`]: { attempts: 1,
        last: { policyVersion: 'native-goals-v1', verdict: 'inconclusive', checks: { availability: null, latency: null, safety: true }, at: 200 } },
    }));
    expect(getUnifiedCatalog(undefined, daily.date).find(item => item.id === `daily:${daily.date}`)?.progressLabel)
      .toBe('Seeded native goals inconclusive · v1');
  });
});
