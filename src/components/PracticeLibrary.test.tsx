// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PracticeLibrary, type PracticeLibraryProps } from './PracticeLibrary';
import { getNativeDaily } from '../learn/unified-catalog';
import { getPracticeCatalog } from '../practice/scenario-catalog';

let root: Root, host: HTMLDivElement;
let frames: FrameRequestCallback[];
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  localStorage.clear();
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    frames.push(fn);
    return 1;
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const render = (props: Partial<PracticeLibraryProps> = {}) =>
  act(() => root.render(<PracticeLibrary active onReturn={() => {}} {...props} />));
function button(text: string) {
  const element = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) => button.textContent === text,
  );
  if (!element) throw new Error(`Missing button: ${text}`);
  return element;
}
const click = (element: HTMLElement) => act(() => element.click());
const flushFrames = () => act(() => frames.splice(0).forEach((fn) => fn(0)));
async function loaded() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
}
function search(value: string) {
  const input = document.querySelector<HTMLInputElement>('#practice-query')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      input,
      value,
    );
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
it('defaults to 18 checked challenges with a first brief, measurable targets and explicit launch only', () => {
  const onOpenItem = vi.fn(),
    onNavigate = vi.fn();
  render({ onOpenItem, onNavigate });
  expect(document.querySelectorAll('[data-practice-item^="challenge:"]')).toHaveLength(
    18,
  );
  expect(document.body.textContent).toContain('18 graded challenges');
  expect(document.querySelector('.practice-detail')!.textContent).toContain(
    'Hold the line',
  );
  expect(document.querySelector('.practice-detail')!.textContent).toContain(
    '200 requests/s',
  );
  expect(document.querySelector('.practice-row-goals')!.textContent).toContain(
    'p99 ≤ 200 ms',
  );
  expect(document.querySelector('.practice-detail')!.textContent).toContain(
    'Checked goals',
  );
  expect(document.body.textContent).not.toContain('lessons completed');
  expect(onOpenItem).not.toHaveBeenCalled();
  expect(onNavigate).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(0);
  click(button('Start challenge'));
  expect(onOpenItem).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'challenge:hold-the-line', kind: 'challenge' }),
  );
});
it('pages 82 scenarios separately from Daily and keeps exact authored launch identity without grading targets', async () => {
  const onLaunchNative = vi.fn(),
    onNavigate = vi.fn();
  render({ initialCollection: 'scenarios', onLaunchNative, onNavigate });
  expect(document.body.textContent).toContain('82 guided scenarios');
  expect(document.querySelectorAll('[data-practice-item^="practice:"]')).toHaveLength(
    25,
  );
  expect(document.querySelectorAll('[data-practice-item^="daily:"]')).toHaveLength(1);
  expect(document.querySelector('input[type="date"]')).toBeNull();
  click(button('Next'));
  expect(document.body.textContent).toContain('Page 2 of 4');
  search('URL shortener');
  await loaded();
  expect(document.querySelectorAll('[data-practice-item^="practice:"]')).toHaveLength(
    1,
  );
  expect(document.querySelector('.practice-detail')!.textContent).toContain(
    'Authored targets',
  );
  expect(document.querySelector('.practice-detail')!.textContent).not.toContain(
    'Checked goals',
  );
  expect(onLaunchNative).not.toHaveBeenCalled();
  click(button('Start scenario'));
  expect(onLaunchNative).toHaveBeenCalledWith('url-shortener', undefined);
  expect(onNavigate).toHaveBeenLastCalledWith({
    view: 'library',
    collection: 'scenarios',
    query: 'URL shortener',
  });
  expect(localStorage.length).toBe(0);
});
it('lets keyboard navigation reach every paginated identity and restores focus onto the next page', async () => {
  render({ initialCollection: 'scenarios' });
  const first = document.querySelector<HTMLButtonElement>(
    '[data-practice-item^="practice:"]',
  )!;
  first.focus();
  act(() =>
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })),
  );
  flushFrames();
  expect(document.body.textContent).toContain('Page 4 of 4');
  const selected = document.querySelector<HTMLButtonElement>(
    '[data-practice-item^="practice:"][aria-current]',
  )!;
  expect(selected).not.toBeNull();
  expect(selected.tabIndex).toBe(0);
  expect(document.activeElement).toBe(selected);
  act(() =>
    selected.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true }),
    ),
  );
  expect(document.body.textContent).toContain('Page 1 of 4');
  flushFrames();
  expect(
    document
      .querySelector('[data-practice-item^="practice:"][aria-current]')
      ?.getAttribute('data-practice-item'),
  ).toBe(first.dataset.practiceItem);
  expect(document.activeElement).toBe(
    document.querySelector('[data-practice-item^="practice:"][aria-current]'),
  );
});
it('bounds every page below 50 rows while retaining the total and resetting on search or collection changes', () => {
  render({ initialCollection: 'scenarios' });
  expect(document.body.textContent).toContain('82 guided scenarios');
  for (let index = 0; index < 3; index++) {
    click(button('Next'));
    expect(
      document.querySelectorAll('[data-practice-item]').length,
    ).toBeLessThanOrEqual(50);
    expect(document.body.textContent).toContain('82 guided scenarios');
  }
  expect(button('Next').disabled).toBe(true);
  search('URL shortener');
  expect(document.querySelectorAll('[data-practice-item^="practice:"]')).toHaveLength(
    1,
  );
  search('');
  expect(document.querySelectorAll('[data-practice-item^="practice:"]')).toHaveLength(
    25,
  );
  expect(document.body.textContent).toContain('Page 1 of 4');
  click(button('Next'));
  click(button('Challenges'));
  click(button('Scenarios'));
  expect(document.querySelectorAll('[data-practice-item^="practice:"]')).toHaveLength(
    25,
  );
  expect(document.body.textContent).toContain('Page 1 of 4');
});
it('shows a deep-linked scenario outside the initial page and keeps its selected row mounted after Next', () => {
  const scenario = getPracticeCatalog()[60]!;
  render({ initialCollection: 'scenarios', initialItemId: `practice:${scenario.id}` });
  expect(
    document.querySelector(
      `[data-practice-item="practice:${scenario.id}"][aria-current="true"]`,
    ),
  ).not.toBeNull();
  expect(document.body.textContent).toContain('Page 3 of 4');
  expect(
    document.querySelector('.practice-detail .catalog-detail-title')!.textContent,
  ).toBe(scenario.title);
  click(button('Next'));
  expect(
    document.querySelector(
      `[data-practice-item="practice:${scenario.id}"][aria-current="true"]`,
    ),
  ).not.toBeNull();
  expect(document.querySelectorAll('[data-practice-item]').length).toBeLessThanOrEqual(
    50,
  );
  expect(
    document.querySelector('.practice-detail .catalog-detail-title')!.textContent,
  ).toBe(scenario.title);
});
it('preserves local filters and queue focus when canonical navigation echoes a keyboard-selected item', () => {
  function Controlled() {
    const [location, navigate] = useState<
      Parameters<NonNullable<PracticeLibraryProps['onNavigate']>>[0]
    >({
      collection: 'scenarios',
      view: 'library',
      query: '',
    });
    return (
      <PracticeLibrary
        active
        onReturn={() => {}}
        onNavigate={navigate}
        initialCollection={location.collection}
        initialQuery={location.query}
        initialItemId={location.itemId}
        initialScenarioId={location.scenarioId}
      />
    );
  }
  act(() => root.render(<Controlled />));
  const difficulty = document.querySelector<HTMLSelectElement>(
    '.practice-filter-options select',
  )!;
  act(() => {
    difficulty.value = 'Medium';
    difficulty.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const first = document.querySelector<HTMLButtonElement>(
    '[data-practice-item^="practice:"]',
  )!;
  first.focus();
  act(() =>
    first.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    ),
  );
  flushFrames();
  expect(difficulty.value).toBe('Medium');
  expect(document.querySelector('.practice-library')!.hasAttribute('data-detail')).toBe(
    false,
  );
  expect(document.activeElement?.getAttribute('aria-current')).toBe('true');
});
it('retains current and archived Daily as different IDs and launches only the archived date', async () => {
  const onLaunchNativeDaily = vi.fn(),
    onNavigate = vi.fn();
  render({
    initialCollection: 'scenarios',
    initialItemId: 'daily:2020-05-04',
    onLaunchNativeDaily,
    onNavigate,
  });
  await loaded();
  expect(
    document.querySelector(`[data-practice-item="daily:${getNativeDaily().date}"]`),
  ).not.toBeNull();
  expect(
    document.querySelector('[data-practice-item="daily:2020-05-04"]'),
  ).not.toBeNull();
  expect(document.body.textContent).toContain('Archived daily scenario');
  expect(document.querySelector('.practice-detail')!.textContent).toContain(
    'Daily challenge for 2020-05-04',
  );
  expect(document.querySelector('input[type="date"]')).toBeNull();
  expect(onNavigate).not.toHaveBeenCalled();
  expect(onLaunchNativeDaily).not.toHaveBeenCalled();
  await vi.waitFor(() => {
    expect(button('Start daily scenario').disabled).toBe(false);
  });
  click(button('Start daily scenario'));
  expect(onLaunchNativeDaily).toHaveBeenCalledWith('2020-05-04', undefined);
  expect(localStorage.length).toBe(0);
});
it('keeps 40 diagnostics secondary, ungraded and isolated from lesson completion', () => {
  const onLaunchDiagnostic = vi.fn();
  render({ initialCollection: 'diagnostics', onLaunchDiagnostic });
  expect(document.body.textContent).toContain('40 knowledge checks');
  expect(document.body.textContent).toContain(
    'Knowledge checks · not a simulation grade',
  );
  expect(document.body.textContent).not.toContain('lessons completed');
  expect(document.querySelector('[data-practice-item^="challenge:"]')).toBeNull();
  const first = document.querySelector<HTMLButtonElement>(
    '[data-practice-item^="diagnostic:"]',
  )!;
  expect(document.querySelector('[aria-label="Diagnostic answers"]')).toBeNull();
  expect(onLaunchDiagnostic).not.toHaveBeenCalled();
  click(button('Start diagnostic review'));
  expect(onLaunchDiagnostic).toHaveBeenCalledWith(
    first.dataset.practiceItem!.slice(11),
  );
  expect(localStorage.length).toBe(0);
});
it('discloses missing attempts without creating replacement data or implicitly launching', async () => {
  const onLaunchNative = vi.fn();
  render({
    initialCollection: 'scenarios',
    initialItemId: 'practice:url-shortener',
    initialAttemptId: 'missing',
    onLaunchNative,
  });
  await loaded();
  expect(document.body.textContent).toContain(
    'That saved native attempt is unavailable',
  );
  expect(onLaunchNative).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(0);
  expect(
    [...document.querySelectorAll('button')].some(
      (button) => button.textContent === 'Resume Simulator exercise',
    ),
  ).toBe(false);
});
