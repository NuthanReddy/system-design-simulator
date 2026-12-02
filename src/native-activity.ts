import { normalizeRunStage, type SavedRunStage } from './run-stage';
import { learnActivityUrl } from './learn-activity';
import { readPracticeAttempt } from './practice/scenario-catalog';
import { getNativeDaily, readNativeDailyAttempt } from './learn/unified-catalog';

export interface NativeActivity {
  scenarioId: string;
  attemptId?: string;
  stage: SavedRunStage;
  kind?: 'daily' | 'lesson';
  dailyDate?: string;
  lessonStep?: number;
}

export function readNativeActivity(url: URL): NativeActivity | null {
  if (
    url.searchParams.get('workspace') === 'learn' &&
    url.searchParams.get('activity') === 'simulator' &&
    url.searchParams.get('kind') === 'lesson'
  ) {
    const scenarioId = url.searchParams.get('lesson');
    const rawStep = url.searchParams.get('step');
    if (!scenarioId || !rawStep || !/^\d+$/.test(rawStep)) return null;
    return {
      scenarioId,
      lessonStep: Number(rawStep),
      kind: 'lesson',
      stage: 'run',
      attemptId: url.searchParams.get('attempt') || undefined,
    };
  }
  const daily = url.searchParams.get('kind') === 'daily';
  const dailyDate = daily
    ? url.searchParams.get('date') || url.searchParams.get('item')?.slice(6) || ''
    : undefined;
  if (daily && !/^\d{4}-\d{2}-\d{2}$/.test(dailyDate || '')) return null;
  const scenarioId = daily
    ? getNativeDaily(dailyDate).problemId || 'unavailable'
    : url.searchParams.get('scenario');
  if (
    !['learn', 'practice'].includes(url.searchParams.get('workspace') ?? '') ||
    url.searchParams.get('activity') !== 'simulator' ||
    (!daily && url.searchParams.get('kind') !== 'practice') ||
    url.searchParams.has('lesson') ||
    !scenarioId
  )
    return null;
  const attemptId = url.searchParams.get('attempt') || undefined;
  const stage = url.searchParams.get('stage');
  let savedStage: SavedRunStage | undefined;
  if (attemptId) {
    try {
      savedStage = daily
        ? readNativeDailyAttempt(dailyDate!, attemptId)?.stage
        : readPracticeAttempt(scenarioId, attemptId)?.stage;
    } catch {
      /* Invalid daily dates remain explicit unavailable activities. */
    }
  }
  return {
    scenarioId,
    attemptId,
    stage: normalizeRunStage(stage, normalizeRunStage(savedStage)),
    ...(daily ? { kind: 'daily' as const, dailyDate } : {}),
  };
}

export function nativeActivityUrl(url: URL, activity: NativeActivity): URL {
  if (activity.kind === 'lesson') {
    const next = learnActivityUrl(url, {
      view: 'lesson',
      query: '',
      lessonId: activity.scenarioId,
      step: activity.lessonStep,
    });
    next.searchParams.set('activity', 'simulator');
    next.searchParams.set('kind', 'lesson');
    if (activity.attemptId) next.searchParams.set('attempt', activity.attemptId);
    return next;
  }
  const next = learnActivityUrl(url, {
    view: 'library',
    query: url.searchParams.get('q') || '',
    collection: 'scenarios',
    itemId: activity.dailyDate
      ? `daily:${activity.dailyDate}`
      : `practice:${activity.scenarioId}`,
    kind: activity.dailyDate ? 'daily' : 'practice',
    scenarioId: activity.dailyDate ? undefined : activity.scenarioId,
    attemptId: activity.attemptId,
  });
  next.searchParams.set('activity', 'simulator');
  next.searchParams.set('stage', normalizeRunStage(activity.stage));
  if (activity.dailyDate) next.searchParams.set('date', activity.dailyDate);
  return next;
}
