import { describe, expect, it } from 'vitest';
import {
  challengeLink,
  exampleParam,
  routedHref,
  parseUseCaseRoute,
  buildUseCaseHref,
} from './urlRoute';

const BASE = 'https://breakscale.tech/';

describe('Examples route and old catalog aliases', () => {
  it.each(['examples', 'designs', 'use-case-designs'])(
    'preselects Examples for view=%s without describing a graph load',
    (view) => {
      expect(parseUseCaseRoute(`?view=${view}&case=chat`)).toEqual({
        open: true,
        id: 'chat',
      });
    },
  );
  it('preserves the Pages base path and current design while selecting Examples', () => {
    const base =
      'https://nuthanreddy.github.io/system-design-simulator/?example=single-server#d3.saved';
    const linked = buildUseCaseHref(base, 'url-shortener');
    expect(new URL(linked).pathname).toBe('/system-design-simulator/');
    expect(new URL(linked).searchParams.get('view')).toBe('examples');
    expect(parseUseCaseRoute(new URL(linked).search)).toEqual({
      open: true,
      id: 'url-shortener',
    });
    expect(buildUseCaseHref(linked, null)).toBe(base);
    expect(parseUseCaseRoute('')).toEqual({ open: false, id: null });
  });
});

describe('routedHref', () => {
  it('names the brief, and not its example, inside a brief', () => {
    expect(
      routedHref(`${BASE}?example=netflix`, {
        challengeId: 'hold-the-line',
        exampleId: 'single-server',
        dropShare: false,
      }),
    ).toBe(`${BASE}?challenge=hold-the-line`);
  });

  it('names an example outside a brief, and nothing for an own design', () => {
    const own = { challengeId: null, exampleId: null, dropShare: false };
    expect(routedHref(`${BASE}?challenge=x`, { ...own, exampleId: 'netflix' })).toBe(
      `${BASE}?example=netflix`,
    );
    expect(routedHref(`${BASE}?example=netflix`, own)).toBe(BASE);
  });

  it('keeps every other parameter, and the hash unless told to drop it', () => {
    const route = { challengeId: null, exampleId: 'netflix', dropShare: false };
    expect(routedHref(`${BASE}?utm=a#d2.x`, route)).toBe(
      `${BASE}?utm=a&example=netflix#d2.x`,
    );
    expect(routedHref(`${BASE}?s=abc&utm=a#k`, { ...route, dropShare: true })).toBe(
      `${BASE}?utm=a&example=netflix`,
    );
  });
});

describe('exampleParam', () => {
  it('reads the id, trimmed, or null', () => {
    expect(exampleParam('?example=netflix')).toBe('netflix');
    expect(exampleParam('?example=%20uber%20')).toBe('uber');
    expect(exampleParam('?example=')).toBeNull();
    expect(exampleParam('')).toBeNull();
  });
});

describe('challengeLink', () => {
  it('carries only the brief', () => {
    expect(challengeLink(`${BASE}?example=a&s=b#k`, 'keep-it-warm')).toBe(
      `${BASE}?challenge=keep-it-warm`,
    );
  });
});
