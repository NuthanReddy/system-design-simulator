// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import App from '../App';
import { CHALLENGES_KEY } from '../challengeWorkspace';
import { PRESETS, makeNode } from '../sim/presets';
import { challengeById } from '../sim/challenges';
import type { Topology } from '../sim/types';
import { PATH_KEY } from './pathProgress';
import { TOUR_KEY } from './tourSteps';
import { getUnifiedCatalog } from './unified-catalog';

class FakePointerEvent extends MouseEvent {
  pointerId = 1;
  pointerType: string;
  isPrimary = true;
  constructor(type: string, init: MouseEventInit & { pointerType?: string } = {}) {
    super(type, init);
    this.pointerType = init.pointerType ?? 'mouse';
  }
}

const SESSION_KEY = 'breakscale.session.v1';
function ownDesign(): Topology {
  const client = { ...makeNode('client', 0, 0), id: 'mine-client', label: 'My client' };
  const svc = { ...makeNode('service', 240, 0), id: 'mine-svc', label: 'My service' };
  return {
    nodes: [client, svc],
    edges: [{ id: 'mine-client->mine-svc', from: client.id, to: svc.id, weight: 1 }],
  };
}
let container: HTMLDivElement;
let root: Root;
function mount(): void {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<App />));
}
function advance(ms = 400): void {
  act(() => vi.advanceTimersByTime(ms));
}
function press(el: Element, pointerType = 'mouse'): void {
  const at = { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: 5 };
  act(() => {
    el.dispatchEvent(
      new FakePointerEvent('pointerdown', { ...at, buttons: 1, pointerType }),
    );
    el.dispatchEvent(new MouseEvent('mousedown', { ...at, buttons: 1 }));
  });
  act(() => {
    el.dispatchEvent(
      new FakePointerEvent('pointerup', { ...at, buttons: 0, pointerType }),
    );
    el.dispatchEvent(new MouseEvent('mouseup', { ...at, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('click', { ...at, buttons: 0, detail: 1 }));
  });
}
function must(name: string, scope: ParentNode = document): HTMLElement {
  const el = [...scope.querySelectorAll<HTMLElement>('button, a')].find(
    (button) =>
      !button.closest('.app[aria-hidden="true"]') &&
      (button.getAttribute('aria-label') === name ||
        button.textContent?.trim() === name),
  );
  if (!el) throw new Error(`no control named ${name}`);
  return el;
}
const library = () =>
  document.querySelector<HTMLElement>('.root-learn[data-collection="paths"]');
const runtime = () => document.querySelector<HTMLElement>('.learn-runtime-host');
function openPath(): HTMLElement {
  press(must('Learn'));
  press(must('Learning paths'));
  const panel = library();
  if (!panel) throw new Error('no learning paths library');
  return panel;
}
function selectTrack(index = 0): HTMLElement {
  const tracks = getUnifiedCatalog().filter((item) => item.kind === 'path');
  const button = library()!.querySelector<HTMLElement>(
    `[data-lesson="${tracks[index]!.id}"]`,
  )!;
  press(button);
  return library()!;
}
const canvasIds = (scope: ParentNode = document) =>
  [...scope.querySelectorAll('[data-hit="node"]')].map((node) =>
    node.getAttribute('data-id'),
  );

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  vi.useFakeTimers();
  vi.stubGlobal('PointerEvent', FakePointerEvent);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('offline'))),
  );
  localStorage.clear();
  localStorage.setItem(TOUR_KEY, '1');
  window.history.replaceState(null, '', '/');
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({ topology: ownDesign(), rps: 50, presetId: null }),
  );
});
afterEach(() => {
  if (container?.isConnected) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the unified learning paths', () => {
  it('opens from the Learn destination with the paths collection selected', () => {
    mount();
    openPath();
    expect(must('Learning paths').getAttribute('aria-selected')).toBe('true');
    expect(new URL(window.location.href).searchParams.get('collection')).toBe('paths');
    expect(library()!.querySelectorAll('[data-lesson]').length).toBe(
      getUnifiedCatalog().filter((item) => item.kind === 'path').length,
    );
    expect(document.querySelector('[aria-labelledby="lp-title"]')).toBeNull();
  });

  it('gives every ordered step a descriptive action and its learning goal', () => {
    mount();
    openPath();
    const tracks = getUnifiedCatalog().filter((item) => item.kind === 'path');
    let count = 0;
    for (let index = 0; index < tracks.length; index += 1) {
      selectTrack(index);
      const rows = [...library()!.querySelectorAll('.root-learn-outline li')];
      expect(rows).toHaveLength(tracks[index]!.steps!.length);
      rows.forEach((row, stepIndex) => {
        const step = tracks[index]!.steps![stepIndex]!;
        expect(row.querySelectorAll('button')).toHaveLength(1);
        expect(row.querySelector('button')!.textContent).toContain(`: ${step.title}`);
        expect(row.querySelector('p')!.textContent).toBe(step.summary);
      });
      count += rows.length;
    }
    expect(count).toBe(51);
  });

  it('opens an example in an isolated runtime without replacing the reader design', () => {
    mount();
    openPath();
    press(must('Open guided experiment: Load balanced', selectTrack()));
    advance();
    const lb = PRESETS.find((preset) => preset.id === 'load-balanced')!;
    expect(canvasIds(runtime()!)).toEqual(lb.topology.nodes.map((node) => node.id));
    expect(new URL(window.location.href).searchParams.get('runtimeItem')).toBe(
      'example:load-balanced',
    );
    expect(JSON.parse(localStorage.getItem(SESSION_KEY)!).topology).toEqual(
      ownDesign(),
    );
    press(must('Back to path'));
    advance();
    press(must('Close', library()!.closest('[role="dialog"]')!));
    advance();
    expect(runtime()).toBeNull();
    expect(canvasIds()).toEqual(['mine-client', 'mine-svc']);
  });

  it('starts a challenge step with its real brief', () => {
    mount();
    openPath();
    press(must('Start challenge: Hold the line', selectTrack()));
    advance();
    expect(runtime()!.querySelector('section.chal')?.textContent).toContain(
      'Hold the line',
    );
    expect(new URL(window.location.href).searchParams.get('runtimeItem')).toBe(
      'challenge:hold-the-line',
    );
  });

  it('starts the first incomplete step from Start path', () => {
    mount();
    openPath();
    press(must('Start path', selectTrack()));
    advance();
    expect(canvasIds(runtime()!)).toEqual(
      PRESETS.find((preset) => preset.id === 'single-server')!.topology.nodes.map(
        (node) => node.id,
      ),
    );
  });

  it('reads completion from both stores without making status words buttons', () => {
    localStorage.setItem(PATH_KEY, JSON.stringify({ explored: ['single-server'] }));
    localStorage.setItem(
      CHALLENGES_KEY,
      JSON.stringify({
        active: null,
        attempts: {},
        progress: {
          'hold-the-line': {
            version: challengeById('hold-the-line')!.version,
            passedAt: '2026-11-01T00:00:00Z',
            hintsUsed: 0,
          },
        },
      }),
    );
    mount();
    openPath();
    const panel = selectTrack();
    const rows = [...panel.querySelectorAll('.root-learn-outline li')];
    expect(rows.map((row) => row.querySelector('small')?.textContent)).toEqual([
      'Complete',
      'Not started',
      'Complete',
      'Not started',
    ]);
    for (const status of panel.querySelectorAll('.root-learn-outline small'))
      expect(status.closest('button')).toBeNull();
    expect(panel.textContent).toContain('2/4 steps complete');
    expect(must('Resume path', panel)).toBeTruthy();
  });

  it('resumes at the next incomplete step instead of replaying the completed example', () => {
    localStorage.setItem(PATH_KEY, JSON.stringify({ explored: ['single-server'] }));
    mount();
    openPath();
    press(must('Resume path', selectTrack()));
    advance();
    expect(new URL(window.location.href).searchParams.get('runtimeItem')).toBe(
      'example:load-balanced',
    );
    expect(
      runtime()!.querySelector('[data-hit="node"][data-kind="lb"]'),
    ).not.toBeNull();
  });

  it('can replay a completed example without erasing its recorded completion', () => {
    localStorage.setItem(PATH_KEY, JSON.stringify({ explored: ['single-server'] }));
    mount();
    openPath();
    press(must('Open guided experiment: Single server', selectTrack()));
    advance();
    expect(
      runtime()!.querySelector('[data-hit="node"][data-kind="db"]'),
    ).not.toBeNull();
    expect(JSON.parse(localStorage.getItem(PATH_KEY)!)).toEqual({
      explored: ['single-server'],
    });
  });

  it('returns from a runtime to the selected path', () => {
    mount();
    openPath();
    press(must('Start challenge: Hold the line', selectTrack()));
    advance();
    press(must('Back to path'));
    advance();
    expect(runtime()).toBeNull();
    expect(must('Start challenge: Hold the line', library()!)).toBeTruthy();
    expect(
      library()!
        .querySelector('[data-lesson][aria-current="true"]')
        ?.getAttribute('data-lesson'),
    ).toBe('path:bottlenecks');
  });

  it('closes the library on Escape and returns focus to Learn', () => {
    mount();
    const learn = must('Learn');
    act(() => learn.focus());
    openPath();
    act(() =>
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      ),
    );
    advance();
    expect(document.querySelector('[aria-label="Learn workspace"]')).toBeNull();
    expect(document.activeElement).toBe(learn);
    expect(canvasIds()).toEqual(['mine-client', 'mine-svc']);
  });

  it('starts an ordered experiment with a finger', () => {
    mount();
    openPath();
    press(must('Open guided experiment: Load balanced', selectTrack()), 'touch');
    advance();
    expect(
      runtime()!.querySelector('[data-hit="node"][data-kind="lb"]'),
    ).not.toBeNull();
    expect(JSON.parse(localStorage.getItem(SESSION_KEY)!).topology).toEqual(
      ownDesign(),
    );
  });
});
