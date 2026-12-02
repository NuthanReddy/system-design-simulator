import { describe, expect, it } from 'vitest';
import { readLearnActivity, learnActivityUrl, primaryReturnUrl } from './learn-activity';
import { sameDocumentOrigin } from './catalog-route';
import { nativeActivityUrl, readNativeActivity } from './native-activity';
import { diagnosticActivityUrl, readDiagnosticActivity } from './diagnostic-activity';

describe('canonical catalog ownership and compatibility', () => {
  it.each([
    ['', undefined, 'challenges'],
    ['challenge:hold-the-line', 'challenge', 'challenges'],
    ['practice:url-shortener', 'practice', 'scenarios'],
    ['daily:2020-05-04', 'daily', 'scenarios'],
    ['diagnostic:quorums', 'diagnostic', 'diagnostics'],
  ])('classifies old Learn challenge item %s without launching it', (item, kind, collection) => {
    const url = new URL('https://example.test/base/?workspace=learn&collection=challenges&paused=1');
    if (item) url.searchParams.set('item', item);
    if (kind) url.searchParams.set('kind', kind);
    const route = readLearnActivity(url);
    expect(route).toMatchObject({ active: true, workspace: 'practice', collection });
    const roundTrip = learnActivityUrl(url, route);
    expect(roundTrip.searchParams.get('workspace')).toBe('practice');
    expect(roundTrip.searchParams.has('activity')).toBe(false);
    expect(roundTrip.searchParams.get('paused')).toBe('1');
  });
  it('recognizes active lesson exercises before legacy collection aliases', () => {
    const url = new URL('https://example.test/?workspace=learn&collection=challenges&activity=simulator&kind=lesson&lesson=intro&step=0');
    expect(readLearnActivity(url).workspace).toBe('learn');
    expect(readNativeActivity(url)?.kind).toBe('lesson');
  });
  it('emits canonical Practice activities while reading old activities unchanged', () => {
    const activity = { scenarioId: 'url-shortener', stage: 'run' as const, attemptId: 'opaque.attempt' };
    const url = nativeActivityUrl(new URL('https://example.test/base/?paused=1#d2.share'), activity);
    expect(url.searchParams.get('workspace')).toBe('practice');
    expect(readNativeActivity(url)).toEqual(activity);
    url.searchParams.set('workspace', 'learn');
    expect(readNativeActivity(url)).toEqual(activity);
    const diagnostic = { lessonId: 'quorums', attemptId: 'opaque.round' };
    expect(readDiagnosticActivity(diagnosticActivityUrl(url, diagnostic))).toEqual(diagnostic);
  });
  it('keeps archived Daily selection from date metadata and sanitizes direct catalog returns', () => {
    const url = new URL('https://example.test/base/?workspace=practice&kind=daily&date=2020-05-04&stage=design&view=examples&example=single-server#d2.share');
    expect(readLearnActivity(url).itemId).toBe('daily:2020-05-04');
    const returned = primaryReturnUrl(url);
    expect(returned.pathname).toBe('/base/');
    expect(returned.searchParams.get('workspace')).toBe('resume');
    expect(returned.searchParams.has('view')).toBe(false);
    expect(returned.hash).toBe('#d2.share');
  });
  it('never treats another site or document as an in-app Close origin', () => {
    const current = new URL('https://example.test/base/?workspace=learn');
    expect(sameDocumentOrigin('https://other.test/', current)).toBeNull();
    expect(sameDocumentOrigin('/elsewhere/', current)).toBeNull();
    expect(sameDocumentOrigin('/base/?paused=1', current)).toBe('https://example.test/base/?paused=1');
  });
});
