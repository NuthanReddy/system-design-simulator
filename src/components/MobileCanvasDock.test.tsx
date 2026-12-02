// @vitest-environment jsdom
import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { MobileCanvasDock } from './MobileCanvasDock';

it('stacks phone helpers above Key/Fit and suppresses overlap with a task', () => {
  let update = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        update = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const host = document.createElement('div');
  host.innerHTML =
    '<div class="app-body"><div class="stage-canvas"></div><div class="canvas-transport"></div><div class="cv-cue-fit"></div><div class="fp" style="position:fixed"><div class="fp-actions"></div></div><div class="task-card"></div></div>';
  const body = host.querySelector<HTMLElement>('.app-body')!;
  const canvas = body.querySelector<HTMLElement>('.stage-canvas')!;
  const task = body.querySelector<HTMLElement>('.task-card')!;
  const actions = body.querySelector<HTMLElement>('.fp-actions')!;
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 320, 788);
  body.querySelector<HTMLElement>('.canvas-transport')!.getBoundingClientRect = () =>
    new DOMRect(12, 165, 296, 102);
  body.querySelector<HTMLElement>('.cv-cue-fit')!.getBoundingClientRect = () =>
    new DOMRect(264, 676, 44, 44);
  Object.defineProperty(actions, 'offsetHeight', { value: 96 });
  Object.defineProperty(actions, 'offsetWidth', { value: 135 });
  let taskTop = 700;
  task.getBoundingClientRect = () =>
    new DOMRect(8, taskTop, window.innerWidth - 16, 88);
  const ref = createRef<HTMLElement>();
  ref.current = host;
  const mount = document.createElement('div');
  host.append(mount);
  document.body.append(host);
  const root = createRoot(mount);
  try {
    act(() => root.render(<MobileCanvasDock rootRef={ref} />));
    expect(body.hasAttribute('data-mobile-finder-obscured')).toBe(false);
    taskTop = 600;
    act(() => update());
    expect(body.hasAttribute('data-mobile-finder-obscured')).toBe(true);
    task.classList.add('is-closing');
    act(() => update());
    expect(body.hasAttribute('data-mobile-finder-obscured')).toBe(false);
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it('starts measuring after its parent root ref is attached', () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host),
    ref = createRef<HTMLDivElement>();
  try {
    act(() =>
      root.render(
        <div ref={ref}>
          <div className="app-body" />
          <MobileCanvasDock rootRef={ref} />
        </div>,
      ),
    );
    expect(
      host
        .querySelector<HTMLElement>('.app-body')!
        .style.getPropertyValue('--mobile-drawer-clear'),
    ).toBe('0px');
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
it('updates measured drawer and task lanes when drawers start closing', async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  let update = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        update = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const host = document.createElement('div');
  host.innerHTML =
    '<div class="app-body"><div class="app-slot" style="position:fixed"></div><div class="task"><section class="task-card"></section></div></div>';
  document.body.append(host);
  const body = host.querySelector<HTMLElement>('.app-body')!;
  const drawer = body.querySelector<HTMLElement>('.app-slot')!;
  const card = body.querySelector<HTMLElement>('.task-card')!;
  const task = body.querySelector<HTMLElement>('.task')!;
  drawer.getBoundingClientRect = () => ({ height: 320 }) as DOMRect;
  let cardHeight = 180;
  card.getBoundingClientRect = () => ({ height: cardHeight }) as DOMRect;
  task.getBoundingClientRect = () =>
    ({ height: card.isConnected ? cardHeight : 32 }) as DOMRect;
  const ref = createRef<HTMLElement>();
  ref.current = host;
  const mount = document.createElement('div');
  host.append(mount);
  const root = createRoot(mount);
  try {
    act(() => root.render(<MobileCanvasDock rootRef={ref} />));
    expect(body.style.getPropertyValue('--mobile-drawer-clear')).toBe('328px');
    expect(body.style.getPropertyValue('--task-open-h')).toBe('180px');
    expect(body.style.getPropertyValue('--task-chrome-h')).toBe('180px');
    drawer.classList.add('is-closing');
    await act(async () => {
      await Promise.resolve();
    });

    expect(body.style.getPropertyValue('--mobile-drawer-clear')).toBe('0px');
    cardHeight = 240;
    act(() => update());
    expect(body.style.getPropertyValue('--task-open-h')).toBe('240px');
    expect(body.style.getPropertyValue('--task-chrome-h')).toBe('240px');
    drawer.remove();
    await act(async () => {
      await Promise.resolve();
    });
    expect(body.style.getPropertyValue('--mobile-drawer-clear')).toBe('0px');
    const chip = document.createElement('button');
    chip.className = 'task-chip';
    card.replaceWith(chip);
    await act(async () => {
      await Promise.resolve();
    });
    expect(body.style.getPropertyValue('--task-open-h')).toBe('0px');
    expect(body.style.getPropertyValue('--task-chrome-h')).toBe('32px');
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it('hides an obstructed Key without oscillating and restores it when chrome clearance changes', async () => {
  let update = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        update = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const host = document.createElement('div');
  host.innerHTML =
    '<div class="app-body"><div class="primary-run-actions"></div><div class="cv-key"><button class="cv-key-toggle">Key</button></div></div>';
  document.body.append(host);
  const body = host.querySelector<HTMLElement>('.app-body')!;
  const key = body.querySelector<HTMLElement>('.cv-key-toggle')!;
  let keyTop = 400;
  key.getBoundingClientRect = () => new DOMRect(251, keyTop, 57, 44);
  body.querySelector<HTMLElement>('.primary-run-actions')!.getBoundingClientRect = () =>
    new DOMRect(12, 297, 296, 54);
  body.style.setProperty('--task-viewport-clear', '363px');
  const ref = createRef<HTMLElement>();
  ref.current = host;
  const mount = document.createElement('div');
  host.append(mount);
  const root = createRoot(mount);
  try {
    act(() => root.render(<MobileCanvasDock rootRef={ref} />));
    expect(body.hasAttribute('data-mobile-key-obscured')).toBe(false);
    keyTop = 311;
    act(() => update());
    expect(body.hasAttribute('data-mobile-key-obscured')).toBe(true);
    act(() => update());
    expect(body.hasAttribute('data-mobile-key-obscured')).toBe(true);
    keyTop = 400;
    body.style.setProperty('--task-viewport-clear', '420px');
    await act(async () => {
      await Promise.resolve();
    });
    expect(body.hasAttribute('data-mobile-key-obscured')).toBe(true);
    body.style.setProperty('--task-viewport-clear', '363px');
    await act(async () => {
      await Promise.resolve();
    });
    expect(body.hasAttribute('data-mobile-key-obscured')).toBe(false);
    const strip = document.createElement('div');
    strip.className = 'chaos-workbench chaos-compact';
    strip.getBoundingClientRect = () => new DOMRect(8, 390, 304, 150);
    body.append(strip);
    act(() => update());
    expect(body.hasAttribute('data-mobile-key-obscured')).toBe(true);
    strip.style.visibility = 'hidden';
    await act(async () => {
      await Promise.resolve();
    });

    expect(body.hasAttribute('data-mobile-key-obscured')).toBe(false);
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it('restores Key after position-only motion and reserves its lane for Fit', () => {
  let update = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        update = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const host = document.createElement('div');
  host.innerHTML =
    '<div class="app-body"><div class="stage-canvas"><div class="cv-key"><button class="cv-key-toggle">Key</button></div></div><div class="app-slot is-closing" style="position:fixed"></div></div>';
  document.body.append(host);
  const body = host.querySelector<HTMLElement>('.app-body')!;
  const key = body.querySelector<HTMLElement>('.cv-key-toggle')!;
  const box = body.querySelector<HTMLElement>('.cv-key')!;
  let keyTop = 400;
  let legendTop: number | undefined;
  key.getBoundingClientRect = () => new DOMRect(251, keyTop, 57, 44);
  box.getBoundingClientRect = () => new DOMRect(251, legendTop ?? keyTop, 57, 44);
  body.querySelector<HTMLElement>('.stage-canvas')!.getBoundingClientRect = () =>
    new DOMRect(0, 165, 320, 623);
  body.querySelector<HTMLElement>('.app-slot')!.getBoundingClientRect = () =>
    new DOMRect(0, 375, 320, 413);
  body.style.setProperty('--task-viewport-clear', '363px');
  const ref = createRef<HTMLElement>();
  ref.current = host;
  const mount = document.createElement('div');
  host.append(mount);
  const root = createRoot(mount);
  try {
    act(() => root.render(<MobileCanvasDock rootRef={ref} />));
    expect(body.style.getPropertyValue('--mobile-drawer-clear')).toBe('0px');
    expect(body.hasAttribute('data-mobile-key-obscured')).toBe(false);
    expect(body.style.getPropertyValue('--mobile-key-clear')).toBe('388px');
    expect(body.style.getPropertyValue('--mobile-cue-max-clear')).toBe('369px');
    keyTop = 311;
    act(() => update());
    expect(body.hasAttribute('data-mobile-key-obscured')).toBe(true);
    expect(body.style.getPropertyValue('--mobile-key-clear')).toBe('0px');
    keyTop = 400;
    act(() => box.dispatchEvent(new Event('transitionend', { bubbles: true })));
    expect(body.hasAttribute('data-mobile-key-obscured')).toBe(false);
    expect(body.style.getPropertyValue('--mobile-key-clear')).toBe('388px');
    keyTop = 500;
    act(() => box.dispatchEvent(new Event('animationend', { bubbles: true })));
    expect(body.style.getPropertyValue('--mobile-key-clear')).toBe('288px');
    legendTop = 220;
    act(() => update());
    expect(body.hasAttribute('data-mobile-key-obscured')).toBe(false);
    expect(body.style.getPropertyValue('--mobile-key-clear')).toBe('288px');
    expect(body.style.getPropertyValue('--mobile-cue-max-clear')).toBe('369px');
    legendTop = 420;
    act(() => update());
    expect(body.style.getPropertyValue('--mobile-key-clear')).toBe('368px');
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
