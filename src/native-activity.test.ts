import { describe, expect, it } from 'vitest';
import { nativeActivityUrl, readNativeActivity } from './native-activity';
import { learnActivityUrl, primaryReturnUrl } from './learn-activity';
import { getNativeDaily } from './learn/unified-catalog';
import { diagnosticActivityUrl, readDiagnosticActivity } from './diagnostic-activity';

describe('native simulator admission and return URLs', () => {
  it('does not launch a runtime when merely opening a brief or reviewing an attempt', () => {
    expect(
      readNativeActivity(
        new URL(
          'https://example.test/?workspace=learn&kind=practice&scenario=checkout&attempt=saved',
        ),
      ),
    ).toBeNull();
    expect(
      readNativeActivity(
        new URL(
          'https://example.test/?workspace=learn&kind=practice&scenario=checkout&activity=simulator&lesson=quorums',
        ),
      ),
    ).toBeNull();
  });
  it('retains the opaque native attempt and stage only for an explicit simulator URL', () => {
    const activity = {
      scenarioId: 'checkout',
      attemptId: 'practice.branch.42',
      stage: 'summary' as const,
    };
    const url = nativeActivityUrl(
      new URL('https://example.test/?example=cache-policies&q=checkout&lesson=old'),
      activity,
    );
    expect(readNativeActivity(url)).toEqual(activity);
    expect(url.searchParams.get('example')).toBe('cache-policies');
    expect(url.searchParams.get('q')).toBe('checkout');
    expect(url.searchParams.has('lesson')).toBe(false);
  });
  it('removes simulator admission and phase on both library and primary returns', () => {
    const url = nativeActivityUrl(new URL('https://example.test/'), {
      scenarioId: 'checkout',
      stage: 'run',
    });
    for (const returned of [
      learnActivityUrl(url, {
        view: 'library',
        query: '',
        collection: 'challenges',
        scenarioId: 'checkout',
      }),
      primaryReturnUrl(url),
    ]) {
      expect(returned.searchParams.has('activity')).toBe(false);
      expect(returned.searchParams.has('stage')).toBe(false);
      expect(readNativeActivity(returned)).toBeNull();
    }
  });
  it('keeps dated daily identity separate from canonical practice and removes admission on return', () => {
    const dailyDate = '2020-05-04';
    const activity = {
      kind: 'daily' as const,
      dailyDate,
      scenarioId: getNativeDaily(dailyDate).problemId!,
      stage: 'design' as const,
      attemptId: 'native.attempt.challenge.case.daily-2020-05-04',
    };
    const url = nativeActivityUrl(
      new URL('https://example.test/?scenario=old&q=checkout'),
      activity,
    );
    expect(readNativeActivity(url)).toEqual({ ...activity, stage: 'run' });
    expect(url.searchParams.has('scenario')).toBe(false);
    const returned = learnActivityUrl(url, {
      view: 'library',
      query: 'checkout',
      collection: 'challenges',
      itemId: `daily:${dailyDate}`,
      kind: 'daily',
      attemptId: activity.attemptId,
    });
    expect(returned.searchParams.get('item')).toBe(`daily:${dailyDate}`);
    expect(returned.searchParams.has('date')).toBe(false);
    expect(readNativeActivity(returned)).toBeNull();
  });
  it('admits a diagnostic only explicitly and preserves the entire opaque round identity without stages', () => {
    const activity = {
      lessonId: 'quorums',
      attemptId: 'hotpath.v1.native.diagnostic.attempt.quorums.UUID',
    };
    const url = diagnosticActivityUrl(
      new URL('https://example.test/?stage=summary&scenario=old&q=quorum'),
      activity,
    );
    expect(readDiagnosticActivity(url)).toEqual(activity);
    expect(readNativeActivity(url)).toBeNull();
    expect(url.searchParams.has('stage')).toBe(false);
    const returned = learnActivityUrl(url, {
      view: 'library',
      query: 'quorum',
      collection: 'challenges',
      itemId: 'diagnostic:quorums',
      kind: 'diagnostic',
      attemptId: activity.attemptId,
    });
    expect(readDiagnosticActivity(returned)).toBeNull();
    expect(returned.searchParams.get('attempt')).toBe(activity.attemptId);
  });
});
