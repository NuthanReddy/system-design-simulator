// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import App from '../App';
import { PATH_KEY } from './pathProgress';
import { TOUR_KEY } from './tourSteps';
import { PRESETS } from '../sim/presets';

/**
 * The tour mounted in the whole app on a first visit, driven with real
 * pointer sequences: what it promises is about the controls around it.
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
  const el = [
    ...document.querySelectorAll<HTMLElement>('.tour-card button'),
    ...document.querySelectorAll<HTMLElement>('button, a'),
  ].find(
    (b) =>
      !b.closest('.app[aria-hidden="true"]') &&
      (b.textContent?.trim() === name || b.getAttribute('aria-label') === name),
  );
  if (!el) throw new Error(`no button ${name}`);
  return el;
}

const card = () => document.querySelector<HTMLElement>('.tour-card');
const offeredLoad = () =>
  document
    .querySelector<HTMLElement>('.toolbar-load-picker summary')
    ?.getAttribute('aria-label');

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
  window.history.replaceState(null, '', '/');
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

describe('the first-visit tour', () => {
  it('does not assign a tour or task on a fresh Experiment freely canvas', () => {
    mount(false);
    expect(card()).toBeNull();
    expect(
      document.querySelector('.task-card, .task-chip, [data-tour-ring]'),
    ).toBeNull();
  });
  it('opens on a first visit with focus on it and a ring on the load', () => {
    mount();
    const c = card();
    expect(c?.getAttribute('role')).toBe('dialog');
    expect(document.getElementById('tour-title')?.textContent).toBe(
      'Break it on purpose',
    );
    expect(document.activeElement).toBe(c);
    expect(document.querySelector('[data-tour-ring]')?.className).toBe('traffic-load');
    expect(c?.closest('[data-chrome]')).not.toBeNull();
  });

  it('does not open for a returning visitor', () => {
    localStorage.setItem(
      'breakscale.session.v1',
      JSON.stringify({ topology: { nodes: [], edges: [] }, rps: 50, presetId: null }),
    );
    mount(false);
    expect(card()).toBeNull();
  });

  it('does not open inside a challenge', () => {
    window.history.replaceState(null, '', '/?challenge=hold-the-line');
    mount(false);
    expect(document.querySelector('section.chal')).not.toBeNull();
    expect(card()).toBeNull();
  });

  it('sets the load it asks for through the shared offered-load path', () => {
    mount();
    expect(offeredLoad()).toBe('Edit offered load: 50 requests per second');
    press(button('Set it to 300'), 'touch');
    expect(offeredLoad()).toBe('Edit offered load: 300 requests per second');
    // Undo takes it back, so the tour's change is an ordinary one.
    press(button('Undo'));
    expect(offeredLoad()).toBe('Edit offered load: 50 requests per second');
  });

  it('walks load, break, fix and done on the running engine', () => {
    mount();
    press(button('Set it to 300'), 'touch');
    press(button('Simulate'), 'touch');
    const title = () => document.getElementById('tour-title')?.textContent;
    for (let i = 0; i < 100 && title() !== 'Database filled up'; i += 1) {
      act(() => {
        vi.advanceTimersByTime(100);
      });
    }
    expect(title()).toBe('Database filled up');
    const figure = (id: string) =>
      card()?.querySelector(`[data-figure="${id}"]`)?.textContent ?? '';
    expect(figure('slots')).toBe('6/6 slots busy');
    expect(figure('waiting')).toMatch(/^\d+ waiting$/);
    expect(figure('p99')).toMatch(/^[\d.]+m?s p99$/);
    expect(figure('failing')).toMatch(/^[\d.<]+% failing$/);
    // Turned-away requests do not wait, so the sentence only says every
    // request waits when none is being turned away.
    const said = card()?.textContent ?? '';
    const refusing =
      card()?.querySelector('[data-figure="refused"]')?.getAttribute('data-health') ===
      'danger';
    expect(said.includes('Every request now waits')).toBe(!refusing);
    expect(said.includes('turned away.')).toBe(refusing);
    expect(document.querySelector('.cv-spotlight')).not.toBeNull();
    press(button('Show me the fix'), 'touch');
    expect(title()).toBe('Give it more room');
    const row = document.querySelector('[data-tour-ring]');
    expect(row?.textContent).toContain('Slots per instance');
    const input = row?.querySelector('input');
    if (!input) throw new Error('no slots field');
    act(() => {
      const set = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )?.set;
      set?.call(input, '12');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    for (let i = 0; i < 300 && title() !== 'Fixed'; i += 1) {
      act(() => {
        vi.advanceTimersByTime(100);
      });
    }
    expect(title()).toBe('Fixed');
    // The tour broke and fixed the first example, so the path counts it.
    expect(JSON.parse(localStorage.getItem(PATH_KEY) ?? '{}')).toEqual({
      explored: ['single-server'],
    });
    press(button('Done'));
    expect(card()).toBeNull();
    expect(localStorage.getItem(TOUR_KEY)).toBe('1');
  });

  it('skips with a real press, takes its ring away, and never comes back', () => {
    mount();
    press(button('Skip tour'), 'touch');
    expect(card()).toBeNull();
    expect(document.querySelector('[data-tour-ring]')).toBeNull();
    expect(localStorage.getItem(TOUR_KEY)).toBe('1');
    act(() => root.unmount());
    container.remove();
    mount();
    expect(card()).toBeNull();
  });

  it('steps learning coaches aside for a retained review and restores them in Simulate', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    localStorage.setItem(
      'system-design-simulator.run-goals.v1',
      JSON.stringify({
        version: 1,
        goals: { p99Ms: 1000, maxErrorPct: 1, durationS: 1 },
      }),
    );
    mount();
    press(button('Skip tour'), 'touch');
    const taskChip = document.querySelector<HTMLElement>('.task-chip');
    if (taskChip) press(taskChip);
    expect(document.querySelector('.task-card')).not.toBeNull();
    press(button('Experiment'), 'touch');
    press(button('Run experiment'), 'touch');
    act(() => vi.advanceTimersByTime(1600));
    expect(document.querySelector('[aria-label="Evaluate"]')).not.toBeNull();
    expect(document.querySelector('.app.is-reviewing')).not.toBeNull();
    expect(document.querySelector('.run-stages__actions')).toBeNull();
    expect(document.querySelector('.task-card')).toBeNull();
    expect(
      document.querySelector<HTMLElement>('[data-chrome="preview-coaches"]')?.hidden,
    ).toBe(true);
    press(button('Edit in Simulate'), 'touch');
    expect(document.querySelector('.app.is-reviewing')).toBeNull();
    expect(button('Experiment')).not.toBeNull();
    expect(document.querySelector('.task-card')).not.toBeNull();
    expect(
      document.querySelector<HTMLElement>('[data-chrome="preview-coaches"]')?.hidden,
    ).toBe(false);
    expect(localStorage.getItem(TOUR_KEY)).toBe('1');
  });

  it('skips on Escape from the card', () => {
    mount();
    act(() => {
      card()?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    expect(card()).toBeNull();
    expect(localStorage.getItem(TOUR_KEY)).toBe('1');
  });

  it('ends for good when another example is loaded', () => {
    mount(true, true);
    press(button('Examples'));
    const lb = [...document.querySelectorAll<HTMLElement>('button')].find((b) =>
      b.textContent?.includes('Load balanced'),
    );
    if (!lb) throw new Error('no Load balanced card');
    press(lb);
    press(button('Start in Simulator'));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(card()).toBeNull();
    expect(localStorage.getItem(TOUR_KEY)).toBe('1');
  });
});

describe('the offered-load picker from the keyboard', () => {
  it('commits repeated edits in both directions with Enter', () => {
    localStorage.setItem(TOUR_KEY, '1');
    mount();
    const seen: string[] = [];
    for (const value of ['55', '60', '65', '60']) {
      const picker =
        document.querySelector<HTMLDetailsElement>('.toolbar-load-picker')!;
      press(picker.querySelector('summary')!);
      const input = picker.querySelector('input')!;
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
          input,
          value,
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      act(() =>
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
        ),
      );
      seen.push(offeredLoad() ?? '');
      expect(picker.open).toBe(false);
      expect(document.activeElement).toBe(picker.querySelector('summary'));
    }
    expect(seen).toEqual([
      'Edit offered load: 55 requests per second',
      'Edit offered load: 60 requests per second',
      'Edit offered load: 65 requests per second',
      'Edit offered load: 60 requests per second',
    ]);
  });
});
