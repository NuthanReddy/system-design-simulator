// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { isRetiredGuidePath } from './retired-guides';
import { renderNotFoundPage } from '../tools/not-found-page';

const mocks = vi.hoisted(() => ({
  render: vi.fn(),
  createRoot: vi.fn(),
}));
vi.mock('react-dom/client', () => ({
  createRoot: mocks.createRoot,
}));
vi.mock('./App', () => ({ default: () => null }));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.createRoot.mockReturnValue({ render: mocks.render });
  document.body.innerHTML = '<div id="root"></div>';
});
afterEach(() => vi.unstubAllGlobals());

test('retired deep paths redirect before mounting the experiment', async () => {
  const base = import.meta.env.BASE_URL;
  const replace = vi.fn();
  vi.stubGlobal('window', {
    location: {
      pathname: `${base}learning/guides/rate-limiter-service-walkthrough/`,
      origin: 'https://example.test',
      replace,
    },
  });
  await import('./main');
  expect(mocks.createRoot).not.toHaveBeenCalled();
  expect(replace).toHaveBeenCalledWith(`https://example.test${base}404.html`);
});

test('valid app routes still mount and guide-like unrelated paths are not retired', async () => {
  const base = import.meta.env.BASE_URL;
  vi.stubGlobal('window', { location: { pathname: base } });
  await import('./main');
  expect(mocks.createRoot).toHaveBeenCalledOnce();
  expect(mocks.render).toHaveBeenCalledOnce();
  for (const path of [
    'learning/',
    'learning/learn/caching/',
    'learning/guides-and-lessons/',
  ]) {
    expect(isRetiredGuidePath(base + path, base)).toBe(false);
  }
});

test('the static fallback has real primary links and no application bootstrap', () => {
  const html = renderNotFoundPage('/system-design-simulator/');
  expect(html).toContain('href="/system-design-simulator/?workspace=learn"');
  expect(html).toContain(
    'href="/system-design-simulator/?paused=1&amp;workspace=resume"',
  );
  expect(html).toContain('No experiment was started');
  expect(html).not.toMatch(/<script|<iframe|id="root"/);
});

test('retirement is scoped to the configured site base', () => {
  for (const base of ['/', '/system-design-simulator/', '/preview/app/']) {
    expect(isRetiredGuidePath(`${base}learning/guides`, base)).toBe(true);
    expect(isRetiredGuidePath(`${base}learning/guides/old/index.html`, base)).toBe(
      true,
    );
  }
  expect(isRetiredGuidePath('/learning/guides/old/', '/system-design-simulator/')).toBe(
    false,
  );
});
