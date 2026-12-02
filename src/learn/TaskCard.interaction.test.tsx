// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import App from '../App';
import { PRESETS } from '../sim/presets';
import { PATH_KEY } from './pathProgress';
import { TOUR_KEY } from './tourSteps';
import { TASK_HIDDEN_KEY } from './useExampleTask';

/**
 * "Your task" in the whole app, on the running engine, pressed with real
 * pointer sequences. Every tick here comes from the simulation advancing,
 * never from the test setting a step.
 */

class FakePointerEvent extends MouseEvent {
  pointerId: number;
  pointerType: string;
  isPrimary: boolean;
  constructor(
    type: string,
    init: MouseEventInit & { pointerId?: number; pointerType?: string } = {},
  ) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? 'mouse';
    this.isPrimary = true;
  }
}

let container: HTMLDivElement;
let root: Root;

function mount(learning = true, integrated = false): void {
  if (integrated)
    window.history.replaceState(
      null,
      '',
      '/?activity=simulator&runtimeItem=example:single-server',
    );
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  const preset = PRESETS.find((entry) => entry.id === 'single-server')!;
  act(() =>
    root.render(
      learning && !integrated ? (
        <App
          activity={{
            topology: structuredClone(preset.topology),
            presetId: preset.id,
            challengeId: null,
            title: 'Learning path · ungraded experiment',
            onBack: vi.fn(),
            onReturn: vi.fn(),
          }}
        />
      ) : (
        <App />
      ),
    ),
  );
}
function openTask(): void {
  const launcher = document.querySelector('.task-chip');
  if (launcher) press(launcher, 'touch');
}
function viewport(width: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.split(',').some((part) => {
      if (part.includes('pointer: coarse') && width > 720) return false;
      if (part.includes('pointer: fine') && width <= 720) return false;
      for (const match of part.matchAll(/(min|max)-(width|height):\s*(\d+)px/g)) {
        const value = match[2] === 'width' ? width : 844;
        if (match[1] === 'max' ? value > Number(match[3]) : value < Number(match[3]))
          return false;
      }
      return true;
    }),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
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

function button(name: string): HTMLElement {
  const el = [...document.querySelectorAll<HTMLElement>('button, a')].find(
    (b) =>
      !b.closest('.app[aria-hidden="true"]') &&
      (b.textContent?.trim() === name || b.getAttribute('aria-label') === name),
  );
  if (!el) throw new Error(`no button ${name}`);
  return el;
}

const card = () => document.querySelector<HTMLElement>('.task-card');
const count = () => card()?.querySelector('.task-count')?.textContent ?? '';
const title = () => document.getElementById('task-title')?.textContent ?? '';
const offeredLoad = () =>
  (document.querySelector('.learn-runtime-host') ?? document).querySelector(
    '.toolbar-load-picker summary .num',
  )?.textContent;

/** Run the simulation until `done` or the time runs out, in app frames. */
function runUntil(done: () => boolean, seconds: number): void {
  for (let i = 0; i < seconds * 10 && !done(); i += 1) {
    act(() => {
      vi.advanceTimersByTime(100);
    });
  }
}

function setField(label: string, value: string): void {
  const row = [...document.querySelectorAll('.ins label.row-k')].find(
    (l) => l.textContent?.trim() === label,
  );
  const input = row?.closest('.ins-field-row, .ins-field')?.querySelector('input');
  if (!input) throw new Error(`no field ${label}`);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
      input,
      value,
    );
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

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
  // Not a first visit, so the tour does not take the corner.
  localStorage.setItem(TOUR_KEY, '1');
  viewport(1280);
  window.history.replaceState(null, '', '/?example=single-server&paused=1');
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

// Each case mounts the whole App and runs the engine for simulated seconds,
// which a loaded runner can stretch past the default 5s.
describe('your task', { timeout: 30_000 }, () => {
  for (const width of [1280, 390]) {
    it(`keeps the same inspector and edited fields while toggling the task at ${width}px`, () => {
      viewport(width);
      mount();
      openTask();
      press(button('Hide'));
      const node = document.querySelector('[data-hit="node"][data-kind="service"]')!;
      act(() => {
        node.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
        );
      });
      const inspector = document.querySelector('.ins');
      const scroll = inspector?.querySelector<HTMLElement>('.ins-scroll');
      const name = inspector?.querySelector<HTMLInputElement>(
        '[aria-label="Node name"]',
      );
      const details = inspector?.querySelector('details');
      expect(inspector).not.toBeNull();
      expect(scroll).toBeTruthy();
      expect(name).toBeTruthy();
      expect(details).toBeTruthy();
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
          name,
          'Checkout API',
        );
        name!.dispatchEvent(new Event('input', { bubbles: true }));
        details!.open = true;
        scroll!.scrollTop = 73;
      });
      const assertInspector = () => {
        expect(document.querySelector('.ins')).toBe(inspector);
        expect(inspector?.querySelector('[aria-label="Node name"]')).toBe(name);
        expect(name?.value).toBe('Checkout API');
        expect(details?.open).toBe(true);
        expect(scroll?.scrollTop).toBe(73);
        expect(node.getAttribute('aria-pressed')).toBe('true');
        expect(button('Hide inspector').getAttribute('aria-expanded')).toBe('true');
      };
      openTask();
      expect(card()).not.toBeNull();
      assertInspector();
      press(button('Hide'));
      expect(card()).toBeNull();
      assertInspector();
      openTask();
      expect(card()).not.toBeNull();
      assertInspector();
      press(button('Hide inspector'));
      act(() => vi.advanceTimersByTime(400));
      expect(document.querySelector('.ins')).toBeNull();
      expect(card()).not.toBeNull();
    });
  }

  for (const width of [1440, 320]) {
    it(`keeps Build and Inspector ${width === 320 ? 'exclusive' : 'available together'} in Simulate at ${width}px`, () => {
      viewport(width);
      mount();
      if (!document.querySelector('.app-body.has-library'))
        press(button(width === 320 ? 'Build' : 'Show components'));
      const node = document.querySelector('[data-hit="node"][data-kind="service"]')!;
      act(() =>
        node.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
        ),
      );
      expect(document.querySelector('.app-body.has-inspector')).not.toBeNull();
      expect(!!document.querySelector('.app-body.has-library')).toBe(width !== 320);
      if (width === 320) {
        press(button('Build'));
        expect(document.querySelector('.app-body.has-library')).not.toBeNull();
        expect(document.querySelector('.app-body.has-inspector')).toBeNull();
        press(button('Experiment'));
        expect(document.querySelector('.app-body.has-traffic-controls')).not.toBeNull();
        expect(
          document.querySelector('.app-body.has-library, .app-body.has-inspector'),
        ).toBeNull();
        press(button('Inspect'));
        expect(document.querySelector('.app-body.has-inspector')).not.toBeNull();
        expect(
          document.querySelector(
            '.app-body.has-library, .app-body.has-traffic-controls',
          ),
        ).toBeNull();
      }
    });
  }

  it('toggles live charts in Simulate without switching stage or starting the clock', () => {
    mount(false);
    if (document.querySelector('.app-body.has-metrics')) press(button('Hide charts'));
    expect(document.querySelector('.app')?.getAttribute('data-stage')).toBe('run');
    press(button('Show charts'));
    expect(document.querySelector('.app-body.has-metrics')).not.toBeNull();
    expect(document.querySelector('.app')?.getAttribute('data-stage')).toBe('run');
    expect(button('Run')).toBeTruthy();
    press(button('Hide charts'));
    expect(document.querySelector('.app-body.has-metrics')).toBeNull();
    expect(document.querySelector('.app')?.getAttribute('data-stage')).toBe('run');
    const launcher = button('Chaos lab');
    expect(launcher.closest('[data-chrome="find-problem"]')).not.toBeNull();
    expect(launcher.querySelector('svg')?.getAttribute('width')).toBe('16');
    expect(document.querySelectorAll('button[aria-label="Chaos lab"]')).toHaveLength(1);
    expect(document.querySelector('.app-chaos-btn')).toBeNull();
  });

  it('opens with a learning-path example, says what to do, and sits in canvas chrome', () => {
    mount();
    openTask();
    expect(card()).not.toBeNull();
    expect(count()).toBe('Your task, 1 of 3');
    expect(title()).toBe('Find the part that fills up first, then give it room.');
    expect(card()?.closest('[data-chrome]')).not.toBeNull();
    const steps = [...(card()?.querySelectorAll('.task-step') ?? [])];
    expect(steps.map((s) => s.getAttribute('data-at'))).toEqual([
      'now',
      'next',
      'next',
    ]);
    expect(steps[0]?.getAttribute('aria-current')).toBe('step');
  });

  it('ticks off from the run and ends with the lesson and the next step', () => {
    mount();
    openTask();
    press(button('Set it to 200'), 'touch');
    expect(offeredLoad()).toBe('200');
    expect(count()).toBe('Your task, 2 of 3');
    // Nothing ticks before the engine shows it: Database has to fill first.
    expect(card()?.querySelector('[data-at="now"]')?.textContent).toContain(
      'Watch Database',
    );
    press(button('Run'), 'touch');
    runUntil(() => count() === 'Your task, 3 of 3', 30);
    expect(count()).toBe('Your task, 3 of 3');
    // The part it is about is ringed on the canvas.
    expect(document.querySelector('.cv-spotlight')).not.toBeNull();
    press(button('Select Database'), 'touch');
    setField('Slots per instance', '12');
    openTask();
    runUntil(() => title() === 'What you learned', 40);
    expect(title()).toBe('What you learned');
    expect(count()).toBe('Your task, done');
    expect(JSON.parse(localStorage.getItem(PATH_KEY) ?? '{}')).toEqual({
      explored: ['single-server'],
    });
    press(button('Next: Load balanced'), 'touch');
    expect(count()).toBe('Your task, 1 of 4');
    expect(title()).toBe(
      'Find out whether more servers help when they share one database.',
    );
  });

  it('does not tick a watching step at the starting load', () => {
    mount();
    openTask();
    press(button('Run'), 'touch');
    runUntil(() => false, 15);
    expect(count()).toBe('Your task, 1 of 3');
  });

  it('folds to a chip that opens it again, and remembers the fold', () => {
    viewport(390);
    mount();
    openTask();
    press(button('Hide'), 'touch');
    expect(card()).toBeNull();
    const chip = button('Show your task, 1 of 3');
    expect(chip.textContent).toBe('Your task, 1 of 3');
    act(() => root.unmount());
    container.remove();
    mount();
    expect(card()).toBeNull();
    press(button('Show your task, 1 of 3'), 'touch');
    expect(card()).not.toBeNull();
    expect(JSON.parse(localStorage.getItem(TASK_HIDDEN_KEY) ?? '{}')).toEqual({
      hidden: [],
    });
  });

  it('waits for the first-visit tour', () => {
    localStorage.removeItem(TOUR_KEY);
    mount();
    expect(document.querySelector('.tour-card')).not.toBeNull();
    expect(card()).toBeNull();
    expect(document.querySelector('.task-chip')).toBeNull();
    press(button('Skip tour'), 'touch');
    openTask();
    expect(card()).not.toBeNull();
  });

  it('is not shown inside a challenge', () => {
    window.history.replaceState(null, '', '/?challenge=hold-the-line');
    mount(false);
    expect(document.querySelector('section.chal')).not.toBeNull();
    expect(card()).toBeNull();
    expect(document.querySelector('.task-chip')).toBeNull();
  });

  it('starts over when the same example is explicitly started inside a learning activity', () => {
    mount(true, true);
    openTask();
    press(button('Set it to 200'), 'touch');
    expect(count()).toBe('Your task, 2 of 3');
    expect(offeredLoad()).toBe('200');
    press(button('Learn'));
    press(button('Learning paths'));
    press(document.querySelector<HTMLElement>('[data-lesson="path:bottlenecks"]')!);
    press(button('Open guided experiment: Single server'));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    openTask();
    expect(offeredLoad()).toBe('50');
    expect(count()).toBe('Your task, 1 of 3');
  });
});
