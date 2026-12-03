// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Palette } from './Palette';
import { setGlossaryNavigate } from './Tooltip';
import type { NodeKind } from '../sim/types';
import { CREATION_GROUPS } from './creationKinds';

/**
 * The palette's "what is this?" card, driven with real pointer sequences:
 * it must explain a component without changing how one is placed.
 */

class FakePointerEvent extends MouseEvent {
  pointerId: number;
  pointerType: string;
  isPrimary = true;
  constructor(
    type: string,
    init: MouseEventInit & { pointerId?: number; pointerType?: string } = {},
  ) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? 'mouse';
  }
}

let container: HTMLDivElement;
let root: Root;
let onAdd: ReturnType<typeof vi.fn<(kind: NodeKind) => void>>;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  vi.useFakeTimers();
  vi.stubGlobal('PointerEvent', FakePointerEvent);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  onAdd = vi.fn<(kind: NodeKind) => void>();
  act(() => root.render(<Palette onAdd={onAdd} />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
  setGlossaryNavigate(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function row(kind: string): HTMLButtonElement {
  const el = container.querySelector<HTMLButtonElement>(
    `.pal-row[data-kind="${kind}"]`,
  );
  if (!el) throw new Error(`no row ${kind}`);
  return el;
}

const card = () => document.querySelector('.pal-card');

function fire(el: Element, type: string, pointerType: string, x = 10, y = 10): void {
  const init = { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y };
  act(() => {
    el.dispatchEvent(
      type.startsWith('pointer')
        ? new FakePointerEvent(type, { ...init, pointerType })
        : new MouseEvent(type, init),
    );
  });
}

/** A tap or click: down, up, click, with `holdMs` between down and up. */
function press(el: Element, pointerType: string, holdMs = 0): void {
  fire(el, 'pointerdown', pointerType);
  fire(el, 'mousedown', pointerType);
  act(() => vi.advanceTimersByTime(holdMs));
  fire(el, 'pointerup', pointerType);
  fire(el, 'mouseup', pointerType);
  fire(el, 'click', pointerType);
}

describe('the palette card', () => {
  it('restores every catalog kind after clearing search and after remount, excluding annotations from the count', () => {
    const expected = CREATION_GROUPS.flatMap((group) => group.kinds);
    act(() => root.render(<Palette onAdd={onAdd} onAddAnnotation={() => {}} />));
    expect(container.querySelectorAll('.pal-row[data-kind]')).toHaveLength(
      expected.length,
    );
    expect(
      container.querySelectorAll(
        '.pal-row[data-row="note"], .pal-row[data-row="section"]',
      ),
    ).toHaveLength(2);
    expect(container.querySelector('.pal-heading-count')?.textContent).toBe(
      String(expected.length),
    );
    const input = container.querySelector<HTMLInputElement>(
      '[aria-label="Search components"]',
    )!;
    const set = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!;
    act(() => {
      set.call(input, 'lambda');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.querySelectorAll('.pal-row[data-kind]')).toHaveLength(1);
    expect(row('lambda')).not.toBeNull();
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[aria-label="Clear search"]')!
        .click(),
    );
    expect(container.querySelectorAll('.pal-row[data-kind]')).toHaveLength(
      expected.length,
    );
    press(row('lambda'), 'touch');
    expect(onAdd).toHaveBeenCalledWith('lambda');
    act(() => root.render(<Palette key="reopened" onAdd={onAdd} />));
    expect(
      [...container.querySelectorAll<HTMLButtonElement>('.pal-row[data-kind]')].map(
        (el) => el.dataset.kind,
      ),
    ).toEqual(expected);
    expect(container.querySelector('.pal-catalog-toggle')).toBeNull();
  });
  it('offers normal components while inspector-owned storage and policies have no creation rows', () => {
    const expectedKinds = CREATION_GROUPS.flatMap((group) => group.kinds);
    expect(container.querySelector('.pal-catalog-toggle')).toBeNull();
    expect(container.querySelectorAll('.pal-row[data-kind]')).toHaveLength(
      expectedKinds.length,
    );
    expect(container.querySelectorAll('.pal-row[data-kind="cdn"]')).toHaveLength(1);
    press(row('cdn'), 'mouse');
    expect(onAdd).toHaveBeenCalledWith('cdn');
    expect(row('cache')).not.toBeNull();
    const input = container.querySelector<HTMLInputElement>(
      '[aria-label="Search components"]',
    )!;
    const set = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!;
    act(() => {
      set.call(input, 'cache');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(row('cache')).not.toBeNull();
    press(row('cache'), 'mouse');
    expect(onAdd).toHaveBeenCalledWith('cache');
    act(() => {
      set.call(input, '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const kinds = [
      ...container.querySelectorAll<HTMLButtonElement>('.pal-row[data-kind]'),
    ].map((button) => button.dataset.kind);
    expect(kinds).toEqual(expectedKinds);
    expect(new Set(kinds).size).toBe(expectedKinds.length);
    expect(kinds).toContain('apigateway');
    const trafficGroup = CREATION_GROUPS.find((g) => g.id === 'traffic');
    expect(trafficGroup?.kinds).toEqual([
      'client',
      'lb',
      'apigateway',
      'anycast',
      'cdn',
      'edgecompute',
    ]);
    for (const kind of [
      'objectstore',
      'vectordb',
      'retryqueue',
      'sidecar',
      'autoscaler',
      'region',
      'transcoder',
      'writebehind',
      'shard',
    ])
      expect(kinds).not.toContain(kind);
    expect(container.querySelectorAll('.pal-row[tabindex="0"]')).toHaveLength(1);
    const calls = onAdd.mock.calls.length;
    for (const query of ['transcoder', 'write-behind', 'sharded']) {
      act(() => {
        set.call(input, query);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(container.querySelectorAll('.pal-row[data-kind]')).toHaveLength(0);
    }
    expect(onAdd).toHaveBeenCalledTimes(calls);
  });

  it('opens on hover after a short delay with the beginner words', () => {
    const r = row('cache');
    fire(r, 'pointerover', 'mouse'); // React builds pointerenter from it
    expect(card()).toBeNull();
    act(() => vi.advanceTimersByTime(450));
    const text = card()?.textContent ?? '';
    expect(text).toContain('Cache');
    expect(text).toContain('Example: Redis');
    expect(text).toContain('When to use it:');
    expect(r.getAttribute('aria-describedby')).toBeTruthy();
    expect(r.getAttribute('title')).toBeNull();
    fire(r, 'pointerout', 'mouse');
    act(() => vi.advanceTimersByTime(200));
    expect(card()).toBeNull();
  });

  it('explains Service Pod intent and Worker VM intent without claiming different host scheduling', () => {
    for (const [kind, role] of [
      ['service', 'containerized application, with Pod replicas'],
      ['worker', 'VM-backed background worker, with VM instances'],
    ]) {
      act(() => row(kind).focus());
      expect(card()?.textContent).toContain(role);
      expect(card()?.textContent).toContain('abstract concurrency pools');
      expect(card()?.textContent).toContain('cross-host isolation');
      expect(card()?.textContent).toContain('runtime behavior remains deferred');
    }
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('leaves a click adding the component, and closes for it', () => {
    const r = row('cache');
    fire(r, 'pointerover', 'mouse'); // React builds pointerenter from it
    act(() => vi.advanceTimersByTime(450));
    expect(card()).not.toBeNull();
    press(r, 'mouse');
    expect(onAdd).toHaveBeenCalledWith('cache');
    expect(card()).toBeNull();
  });

  it('a tap still adds, and a long press explains without adding', () => {
    press(row('db'), 'touch', 100);
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(card()).toBeNull();

    press(row('db'), 'touch', 600);
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(card()?.textContent).toContain('PostgreSQL');

    // The next tap is an ordinary one again.
    press(row('replica'), 'touch', 50);
    expect(onAdd).toHaveBeenLastCalledWith('replica');
    expect(onAdd).toHaveBeenCalledTimes(2);
  });

  it('a long press that moves is a scroll, not a card', () => {
    const r = row('pubsub');
    fire(r, 'pointerdown', 'touch');
    fire(r, 'pointermove', 'touch', 10, 40);
    act(() => vi.advanceTimersByTime(600));
    expect(card()).toBeNull();
  });

  it('Learn more opens the glossary on that entry', () => {
    const go = vi.fn();
    setGlossaryNavigate(go);
    const r = row('cache');
    act(() => r.focus());
    const learn = card()?.querySelector('button');
    expect(learn?.textContent).toBe('Learn more');
    act(() => learn?.click());
    expect(go).toHaveBeenCalledWith('cache');
    expect(document.activeElement).toBe(r);
    expect(onAdd).not.toHaveBeenCalled();
  });
});
