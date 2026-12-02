import { catalogWorkspace, practiceCollection, type CatalogCollection } from './catalog-route';

export interface LearnActivity {
  active: boolean;
  view: 'library' | 'lesson';
  lessonId?: string;
  query: string;
  step?: number;
  collection?: CatalogCollection;
  workspace?: 'learn' | 'practice';
  itemId?: string;
  kind?: string;
  scenarioId?: string;
  attemptId?: string;
}

export function readLearnActivity(url: URL): LearnActivity {
  const lesson = url.searchParams.get('lesson') || undefined;
  const rawStep = url.searchParams.get('step');
  const step = rawStep === null || rawStep.trim() === '' ? undefined : Number(rawStep);
  const collection = url.searchParams.get('collection');
  const kind = url.searchParams.get('kind') || undefined;
  const itemId = url.searchParams.get('item') ||
    (kind === 'daily' && url.searchParams.get('date') ? `daily:${url.searchParams.get('date')}` : undefined);
  const workspace = url.searchParams.get('workspace');
  const readingExercise = url.searchParams.get('activity') === 'simulator' && kind === 'lesson';
  const legacyPractice = workspace === 'learn' && collection === 'challenges' && !readingExercise;
  const selectedCollection: CatalogCollection | undefined = legacyPractice
    ? practiceCollection(itemId, kind)
    : ['lessons', 'paths', 'walkthroughs', 'challenges', 'scenarios', 'diagnostics'].includes(collection ?? '')
      ? (collection as CatalogCollection)
      : workspace === 'practice' ? practiceCollection(itemId, kind) : undefined;
  return {
    active: workspace === 'learn' || workspace === 'practice',
    workspace: readingExercise ? 'learn' : legacyPractice || workspace === 'practice' ? 'practice' : 'learn',
    view: lesson ? 'lesson' : 'library',
    lessonId: lesson || url.searchParams.get('topic') || undefined,
    query: url.searchParams.get('q') || '',
    collection: selectedCollection,
    itemId,
    kind,
    scenarioId: url.searchParams.get('scenario') || undefined,
    attemptId: url.searchParams.get('attempt') || undefined,
    step:
      step !== undefined && Number.isSafeInteger(step) && step >= 0 ? step : undefined,
  };
}

export function learnActivityUrl(url: URL, state: Omit<LearnActivity, 'active'>): URL {
  const next = new URL(url.href);
  for (const key of [
    'lesson',
    'topic',
    'q',
    'step',
    'collection',
    'item',
    'kind',
    'scenario',
    'attempt',
    'activity',
    'stage',
    'date',
    'runtimeItem',
    'view',
    'case',
    'starter',
    'variant',
  ])
    next.searchParams.delete(key);
  next.searchParams.set('workspace', state.workspace ?? catalogWorkspace(state.collection));
  if (state.query) next.searchParams.set('q', state.query);
  if (state.collection) next.searchParams.set('collection', state.collection);
  if (state.itemId) next.searchParams.set('item', state.itemId);
  if (state.kind) next.searchParams.set('kind', state.kind);
  if (state.scenarioId) next.searchParams.set('scenario', state.scenarioId);
  if (state.attemptId) next.searchParams.set('attempt', state.attemptId);
  if (state.lessonId) {
    next.searchParams.set(state.view === 'lesson' ? 'lesson' : 'topic', state.lessonId);
    if (state.view === 'lesson' && state.step !== undefined) {
      next.searchParams.set('step', String(state.step));
    }
  }
  return next;
}

export function primaryReturnUrl(url: URL): URL {
  const next = new URL(url.href);
  for (const key of [
    'lesson',
    'topic',
    'q',
    'step',
    'collection',
    'item',
    'kind',
    'scenario',
    'attempt',
    'activity',
    'stage',
    'date',
    'runtimeItem',
    'view',
    'case',
    'starter',
    'variant',
  ])
    next.searchParams.delete(key);
  next.searchParams.set('workspace', 'resume');
  next.searchParams.set('paused', '1');
  return next;
}
