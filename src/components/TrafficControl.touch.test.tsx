// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TrafficControl } from './Inspector';
import type { SystemStats } from '../sim/types';

/**
 * The bar's load control on a touch screen, and its p99 slot in an outage.
 * A finger on a short log track jumps 50 to 5k in one drag, so touch adds
 * step buttons and makes the scale marks tappable.
 */

let container: HTMLDivElement;
let root: Root;

/* jsdom has no PointerEvent; React reads pointerType off this one. */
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

/** A press the way a finger makes one, ending in the click. */
function press(el: Element | null | undefined, pointerType = 'touch'): void {
  if (!el) throw new Error('nothing to press');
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

function stubPointer(coarse: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: coarse && query === '(pointer: coarse)',
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
      }) as unknown as MediaQueryList,
  );
}

const SYSTEM: SystemStats = {
  timeMs: 10_000,
  offeredRps: 50,
  goodputRps: 50,
  errorRate: 0,
  p50: 30,
  p95: 80,
  p99: 120,
  totalRequests: 500,
  totalFailed: 0,
};

function show(
  rps: number,
  onRpsChange: (rps: number) => void,
  system: SystemStats = SYSTEM,
): void {
  act(() =>
    root.render(
      <TrafficControl
        rps={rps}
        onRpsChange={onRpsChange}
        running
        onToggleRun={() => {}}
        onStep={() => {}}
        onReset={() => {}}
        system={system}
        lost={0}
        empty={false}
        noTrafficSource={false}
      />,
    ),
  );
}

function button(name: string): HTMLButtonElement | null {
  return (
    [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name,
    ) ?? null
  );
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('load control on a touch screen', () => {
  it('names the exact current load without confusing a configured rate with the profile target', () => {
    stubPointer(true);
    show(1000000, vi.fn());
    const input = () =>
      container.querySelector<HTMLInputElement>('.toolbar-load-input')!;
    expect(container.querySelector('.toolbar-load-picker details')).toBeNull();
    expect(container.querySelector('details.toolbar-load-picker')).toBeNull();
    expect(input().value).toBe('1M');
    expect(input().getAttribute('aria-label')).toBe(
      'Edit offered load: 1,000,000 requests per second',
    );
    act(() =>
      root.render(
        <TrafficControl
          rps={50}
          onRpsChange={() => {}}
          running
          onToggleRun={() => {}}
          onStep={() => {}}
          onReset={() => {}}
          system={SYSTEM}
          lost={0}
          empty={false}
          noTrafficSource={false}
          profileTargetRps={1000000}
        />,
      ),
    );
    expect(input().value).toBe('1M');
    expect(input().getAttribute('aria-label')).toBe(
      'Edit configured client rate: 50 requests per second. Profile target: 1,000,000 requests per second',
    );
    // Focusing edits the configured client base rate (50), not the live net target (1M).
    act(() => input().focus());
    expect(input().value).toBe('50');
  });

  it('edits in place: valid Enter commits and blurs; invalid Enter stays focused with error; Escape reverts', () => {
    stubPointer(true);
    const change = vi.fn();
    show(50, change);
    const picker = container.querySelector<HTMLElement>('.toolbar-load-picker')!;
    const input = picker.querySelector<HTMLInputElement>('.toolbar-load-input')!;
    expect(picker.tagName).toBe('DIV');
    act(() => input.focus());
    expect(input.value).toBe('50');

    const edit = (value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          input,
          value,
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    const key = (k: string) =>
      act(() =>
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
        ),
      );

    for (const bad of ['1000001', '-1', 'abc']) {
      edit(bad);
      key('Enter');
      expect(change).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(input);
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(picker.querySelector('[role="alert"]')?.textContent).toContain(
        '1,000,000',
      );
    }

    // Escape cancels invalid draft, clears error, and blurs cleanly.
    key('Escape');
    expect(change).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(input);
    expect(picker.querySelector('[role="alert"]')).toBeNull();
    expect(input.value).toBe('50');

    // Focus again, enter 1000000 + Enter -> commits and blurs.
    act(() => input.focus());
    edit('1000000');
    key('Enter');
    expect(change).toHaveBeenLastCalledWith(1000000);
    expect(document.activeElement).not.toBe(input);
    expect(picker.querySelector('[role="alert"]')).toBeNull();
  });

  it('commits valid draft on blur and reverts invalid draft on blur', () => {
    stubPointer(false);
    const change = vi.fn();
    show(50, change);
    const input = container.querySelector<HTMLInputElement>('.toolbar-load-input')!;
    const edit = (value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          input,
          value,
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });

    act(() => input.focus());
    edit('abc');
    act(() => input.blur());
    expect(change).not.toHaveBeenCalled();
    expect(input.value).toBe('50');
    expect(container.querySelector('[role="alert"]')).toBeNull();

    act(() => input.focus());
    edit('325');
    act(() => input.blur());
    expect(change).toHaveBeenLastCalledWith(325);
  });

  it('has exact numeric entry without a popup, slider, scale or coarse nudge buttons', () => {
    stubPointer(true);
    show(1000000, vi.fn());
    const input = container.querySelector<HTMLInputElement>('.toolbar-load-input')!;
    press(input);
    expect(container.querySelector('details.toolbar-load-picker')).toBeNull();
    expect(container.querySelector('input[type=range]')).toBeNull();
    expect(container.querySelector('.traffic-load-track')).toBeNull();
    expect(button('More load')).toBeNull();
    expect(button('Less load')).toBeNull();
    expect(input.getAttribute('inputmode')).toBe('numeric');
  });

  it('adds nothing for a mouse', () => {
    stubPointer(false);
    show(50, vi.fn());
    expect(button('More load')).toBeNull();
    expect(button('1k')).toBeNull();
  });
});

describe('p99 in an outage', () => {
  it('says no replies instead of n/a while requests fail and none return', () => {
    stubPointer(false);
    show(50, vi.fn(), { ...SYSTEM, goodputRps: 0, p99: 0, errorRate: 1 });
    expect(container.querySelector('.traffic-no-replies')?.textContent).toBe(
      'no replies',
    );
  });

  it('keeps the measured figure otherwise', () => {
    stubPointer(false);
    show(50, vi.fn());
    expect(container.querySelector('.traffic-no-replies')).toBeNull();
    expect(container.querySelector('.num-hero')?.textContent).toBe('120ms');
  });
});
