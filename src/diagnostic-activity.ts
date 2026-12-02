import { learnActivityUrl } from './learn-activity';

export interface DiagnosticActivity {
  lessonId: string;
  attemptId?: string;
}
export function readDiagnosticActivity(url: URL): DiagnosticActivity | null {
  const item = url.searchParams.get('item');
  return ['learn', 'practice'].includes(url.searchParams.get('workspace') ?? '') &&
    url.searchParams.get('activity') === 'diagnostic' &&
    url.searchParams.get('kind') === 'diagnostic' &&
    !url.searchParams.has('lesson') &&
    item?.startsWith('diagnostic:') &&
    item.length > 11
    ? {
        lessonId: item.slice(11),
        attemptId: url.searchParams.get('attempt') || undefined,
      }
    : null;
}
export function diagnosticActivityUrl(url: URL, activity: DiagnosticActivity): URL {
  const next = learnActivityUrl(url, {
    view: 'library',
    query: url.searchParams.get('q') || '',
    collection: 'diagnostics',
    itemId: `diagnostic:${activity.lessonId}`,
    kind: 'diagnostic',
    attemptId: activity.attemptId,
  });
  next.searchParams.set('activity', 'diagnostic');
  return next;
}
