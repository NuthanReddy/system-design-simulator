import { describe, expect, it } from 'vitest';
import {
  learnActivityUrl,
  primaryReturnUrl,
  readLearnActivity,
} from './learn-activity';

describe('integrated Learn URL activity', () => {
  it('keeps selection a preview rather than starting a lesson or changing the design link', () => {
    const url = learnActivityUrl(
      new URL('https://example.test/?paused=1&workspace=resume&example=cache-policies'),
      {
        view: 'library',
        lessonId: 'caching',
        query: 'cache',
      },
    );
    expect(url.searchParams.get('example')).toBe('cache-policies');
    expect(url.searchParams.has('lesson')).toBe(false);
    expect(readLearnActivity(url)).toMatchObject({
      active: true,
      view: 'library',
      lessonId: 'caching',
      query: 'cache',
      step: undefined,
    });
  });
  it('encodes zero-based started lesson steps and clears stale preview selectors', () => {
    const url = learnActivityUrl(
      new URL('https://example.test/?workspace=learn&topic=caching&q=old'),
      {
        view: 'lesson',
        lessonId: 'queues',
        query: 'delivery',
        step: 0,
      },
    );
    expect(url.searchParams.has('topic')).toBe(false);
    expect(readLearnActivity(url)).toMatchObject({
      active: true,
      view: 'lesson',
      lessonId: 'queues',
      query: 'delivery',
      step: 0,
    });
  });
  it.each(['', '-1', '1.5', 'NaN', '9007199254740992'])(
    'refuses invalid step %s',
    (step) => {
      expect(
        readLearnActivity(
          new URL(`https://example.test/?workspace=learn&lesson=queues&step=${step}`),
        ).step,
      ).toBeUndefined();
    },
  );
  it('makes a cold lesson return restore the primary draft, not reinstall its remembered preset', () => {
    const url = primaryReturnUrl(
      new URL(
        'https://example.test/?workspace=learn&lesson=caching&step=2&q=cache&example=cache-policies',
      ),
    );
    expect(url.search).toBe('?workspace=resume&example=cache-policies&paused=1');
  });
});
