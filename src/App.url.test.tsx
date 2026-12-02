// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import App from './App';
import { encodeTopology } from './share';
import { CHALLENGES, challengeById } from './sim/challenges';
import { PRESETS, makeNode } from './sim/presets';
import { NODE_H } from './components/Canvas';
import { defaultChaosConfig } from './sim/chaos';
import { listDesigns, getDesign, saveDesign, MAX_SAVED } from './savedDesigns';
import type { Topology } from './sim/types';

/**
 * The address bar says what is open. An example nobody has changed is
 * `?example=<id>`, a brief is `?challenge=<id>`, and Back and Forward move
 * through briefs the way they move through pages. A share link goes first.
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

const SESSION_KEY = 'breakscale.session.v1';

/** The reader's own design: something they made, not an example. */
function ownDesign(): Topology {
  const client = { ...makeNode('client', 0, 0), id: 'mine-client', label: 'My client' };
  const svc = { ...makeNode('service', 240, 0), id: 'mine-svc', label: 'My service' };
  svc.config = { ...svc.config, capacity: 7 };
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

function unmount(): void {
  act(() => root.unmount());
  container.remove();
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/** A press the way a finger or a mouse makes one, ending in the click. */
function press(el: Element): void {
  const at = { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: 5 };
  act(() => {
    el.dispatchEvent(new FakePointerEvent('pointerdown', { ...at, buttons: 1 }));
    el.dispatchEvent(new MouseEvent('mousedown', { ...at, buttons: 1 }));
  });
  act(() => {
    el.dispatchEvent(new FakePointerEvent('pointerup', { ...at, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('mouseup', { ...at, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('click', { ...at, buttons: 0 }));
  });
}

function byName(name: string, root: ParentNode = document): HTMLElement | null {
  return (
    [...root.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find(
      (b) =>
        b.getAttribute('aria-label') === name ||
        b.textContent?.trim() === name ||
        b.querySelector('.ex-item-name')?.textContent === name,
    ) ?? null
  );
}

function must(name: string): HTMLElement {
  const el = byName(name);
  if (!el) throw new Error(`no control named ${name}`);
  return el;
}

function startMeasuredRun(): void {
  selectStage('Simulate');
  if (!document.querySelector('.primary-traffic-panel')) press(must('Experiment'));
  press(must('Run experiment'));
}

function openDemandControls(): void {
  selectStage('Simulate');
  if (!document.querySelector('.primary-traffic-panel')) press(must('Experiment'));
}

function selectStage(name: string): void {
  const item = [
    ...document.querySelectorAll<HTMLElement>('.toolbar-stages button'),
  ].find((el) => el.textContent?.trim().replace(/^\d+\.\s*/, '') === name)!;
  press(item);
}
function openMenu(item: string): void {
  if (['Learn', 'Practice', 'Examples', 'Your designs'].includes(item)) {
    const destination = [...document.querySelectorAll<HTMLElement>('.toolbar-destinations .btn')]
      .find((el) => el.textContent === item)!;
    press(destination);
    return;
  }
  press(must('Menu'));
  press(must(item));
}

function startChallenge(name: string): void {
  const brief = CHALLENGES.find((item) => item.name === name)!;
  act(() => {
    window.history.pushState(null, '', `/?challenge=${brief.id}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  advance(400);
}

const panel = () => document.querySelector('section.chal');
const canvasIds = () =>
  [...document.querySelectorAll('[data-hit="node"]')].map((n) =>
    n.getAttribute('data-id'),
  );
const canvasKinds = () =>
  [...document.querySelectorAll('[data-hit="node"]')].map((n) =>
    n.getAttribute('data-kind'),
  );

const hold = challengeById('hold-the-line')!;
const holdPreset = PRESETS.find((p) => p.id === hold.presetId)!;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  vi.useFakeTimers();
  vi.stubGlobal('PointerEvent', FakePointerEvent);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('offline'))),
  );
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({ topology: ownDesign(), rps: 50, presetId: null }),
  );
});

afterEach(() => {
  if (container?.isConnected) unmount();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('free workspace entry', () => {
  it('normalizes a legacy Design URL and keeps ordinary live Run/Pause independent of measured capture', () => {
    window.history.replaceState(null, '', '/?paused=1&stage=design');
    mount();
    expect(document.querySelector('.app')?.getAttribute('data-stage')).toBe('run');
    expect(new URL(window.location.href).searchParams.get('stage')).toBe('run');
    expect(canvasIds()).toContain('mine-svc');
    press(document.querySelector<HTMLElement>('.transport-toggle')!);
    advance(400);
    press(document.querySelector<HTMLElement>('.transport-toggle')!);
    const pausedClock = document.querySelector('.cv-ledger-time')?.textContent;
    expect(pausedClock).not.toBe('0.0s');
    expect(byName('Finish & evaluate')).toBeNull();
    press(document.querySelector<HTMLElement>('.transport-toggle')!);
    advance(300);
    press(document.querySelector<HTMLElement>('.transport-toggle')!);
    expect(document.querySelector('.cv-ledger-time')?.textContent).not.toBe(
      pausedClock,
    );
    selectStage('Evaluate');
    expect(document.querySelector('.primary-evaluate h2')?.textContent).toBe(
      'No evaluation yet',
    );
  });
  it('returns from the Learn popup to its opener without browser scrolling', () => {
    mount();
    advance(1000);
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    const opener = document.querySelector<HTMLElement>('.toolbar-destinations .btn')!;
    act(() => opener.focus());
    const focus = vi.spyOn(opener, 'focus');
    press(opener);
    expect(document.querySelector('.app')?.getAttribute('data-activity')).toBe('learn');
    advance(250);
    press(must('Close'));
    act(() => frames.slice().forEach((callback) => callback(0)));
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });
  it('shows an honest empty evaluation without running or dereferencing a missing result', () => {
    mount();
    selectStage('Evaluate');
    expect(document.querySelector('.primary-evaluate h2')?.textContent).toBe(
      'No evaluation yet',
    );
    expect(document.querySelector('.run-review__charts')).toBeNull();
    const before = document.querySelector('.cv-ledger-time')?.textContent;
    press(must('Back to Simulate'));
    expect(must('Step one tick')).not.toBeNull();
    expect(must('Reset simulation')).not.toBeNull();
    expect(byName('More simulation controls')).toBeNull();
    advance(1000);
    expect(document.querySelector('.cv-ledger-time')?.textContent).toBe(before);
    expect(must('Experiment')).not.toBeNull();
  });
  it('opens integrated Learn in the existing shell and returns the exact mounted saved design without running it', () => {
    mount();
    advance(1000);
    const surface = document.querySelector('.cv-surface');
    const ids = canvasIds();
    const saved = localStorage.getItem(SESSION_KEY);
    const primaryUrl = window.location.href;
    openMenu('Learn');
    expect(new URL(window.location.href).searchParams.get('workspace')).toBe('learn');
    expect(
      document.querySelector('.primary-design-workspace')?.hasAttribute('inert'),
    ).toBe(true);
    expect(document.querySelector('.cv-surface')).toBe(surface);
    expect(document.querySelectorAll('.app-bar')).toHaveLength(1);
    expect(document.querySelector('iframe')).toBeNull();
    expect(canvasIds()).toEqual(ids);
    expect(localStorage.getItem(SESSION_KEY)).toBe(saved);
    press(must('Close'));
    expect(window.location.href).toBe(primaryUrl);
    expect(
      document.querySelector('.primary-design-workspace')?.hasAttribute('inert'),
    ).toBe(false);
    expect(document.querySelector('.cv-surface')).toBe(surface);
    expect(canvasIds()).toEqual(ids);
    expect(localStorage.getItem(SESSION_KEY)).toBe(saved);
    expect(document.querySelector('.cv-ledger-clock')?.textContent).toContain('0.0');
  });

  it('composes requirements and editable Simulate without replacing the canvas or starting its clock', () => {
    mount();
    const surface = document.querySelector('.cv-surface');
    const nodes = canvasIds();
    const saved = localStorage.getItem(SESSION_KEY);
    selectStage('Set requirements');
    expect(
      document.querySelector('.primary-requirements input[type="number"]'),
    ).not.toBeNull();
    expect(document.querySelector('#diagram')?.hasAttribute('inert')).toBe(true);
    expect(document.querySelector('.app-body.has-library')).toBeNull();
    selectStage('Simulate');
    expect(document.querySelector('#diagram')?.hasAttribute('inert')).toBe(false);
    openDemandControls();
    expect(document.querySelector('.simulator-chrome-host .demand-editor')).toBeNull();
    expect(
      document.querySelector('.primary-traffic-panel .demand-editor'),
    ).not.toBeNull();
    expect(document.querySelector('.primary-run-actions')).toBeNull();
    expect(
      document.querySelector('.canvas-transport .transport-experiment')?.textContent,
    ).toBe('Experiment');
    expect(document.querySelector('.cv-surface')).toBe(surface);
    expect(canvasIds()).toEqual(nodes);
    expect(localStorage.getItem(SESSION_KEY)).toBe(saved);
    expect(document.querySelector('.cv-ledger-clock')?.textContent).toContain('0.0');
    expect(must('Run experiment')).not.toBeNull();
  });

  it('acknowledges a paused immediate demand surge at the actual clock without resetting or auto-running', () => {
    mount();
    openDemandControls();
    startMeasuredRun();
    expect(document.querySelector('.traffic-load-head > .label')?.textContent).toBe(
      'Net load',
    );
    expect(
      document.querySelector('.toolbar-load-picker summary .num')?.textContent,
    ).toBe('50');
    advance(400);
    press(must('Pause'));
    openDemandControls();
    const clock = document.querySelector('.cv-ledger-time')?.textContent;
    const immediate = [...document.querySelectorAll('details')].find((detail) =>
      detail.querySelector('summary')?.textContent?.includes('Immediate mid-run surge'),
    )!;
    press(immediate.querySelector('summary')!);
    const surgeDuration = [...immediate.querySelectorAll('label')]
      .find((label) => label.textContent?.includes('Surge duration'))!
      .querySelector('input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        surgeDuration,
        '10',
      );
      surgeDuration.dispatchEvent(new Event('input', { bubbles: true }));
    });
    press(must('Apply surge now'));
    expect(document.querySelector('.cv-ledger-time')?.textContent).toBe(clock);
    expect(immediate.textContent).toContain('Added +300 req/s');
    expect(immediate.textContent).toContain('Paused until Run');
    expect(
      document.querySelector('.toolbar-load-picker summary .num')?.textContent,
    ).toBe('350');
    expect(must('Run')).not.toBeNull();
    press(must('Finish & evaluate'));
    expect(document.querySelector('[aria-label="Evaluate"]')?.textContent).toContain(
      'actual-time demand interventions were applied',
    );
    expect(document.querySelector('[aria-label="Evaluate"]')?.textContent).toContain(
      'exact dynamic replay and completed comparison are unavailable',
    );
  });

  it('ends a bounded measured run at the captured time without converting Pause into completion', () => {
    localStorage.setItem(
      'system-design-simulator.run-goals.v1',
      JSON.stringify({
        version: 1,
        goals: { p99Ms: 1000, maxErrorPct: 1, durationS: 1 },
      }),
    );
    mount();
    startMeasuredRun();
    advance(1600);
    expect(
      document.querySelector('[aria-label="Evaluate"]'),
      `${document.querySelector('.run-stages')?.textContent}; clock ${document.querySelector('.cv-ledger-time')?.textContent}`,
    ).not.toBeNull();
    expect(
      document
        .querySelector('[aria-label="Evaluate"]')
        ?.closest('.primary-evaluate-content'),
    ).not.toBeNull();
    expect(
      document.querySelector('[aria-label="Evaluate"]')?.closest('.mx'),
    ).toBeNull();
    expect(document.querySelector('.app-body.has-metrics')).toBeNull();
    expect(document.querySelector('#diagram')?.hasAttribute('inert')).toBe(true);
    expect(document.querySelector('[aria-label="Evaluate"]')?.textContent).toContain(
      '1.0s observed',
    );
    expect(
      document.querySelector('[aria-label="Evaluate"]')?.textContent,
    ).not.toContain('Captured early');
    expect(document.querySelector('.cv-ledger-time')?.textContent).toBe('1.0s');
    expect(must('Run')).not.toBeNull();
  });

  it('reports an ended profile horizon as zero target and restores legacy load labels on design install', () => {
    localStorage.setItem(
      'system-design-simulator.run-goals.v1',
      JSON.stringify({
        version: 1,
        goals: { p99Ms: 1000, maxErrorPct: 1, durationS: 1 },
      }),
    );
    mount();
    openDemandControls();
    startMeasuredRun();
    advance(1600);
    expect(document.querySelector('[aria-label="Evaluate"]')).not.toBeNull();
    expect(
      document.querySelector('.toolbar-load-picker summary .num')?.textContent,
    ).toBe('0');
    openMenu('Examples');
    press(must('Load balanced'));
    press(must('Start in Simulator'));
    advance(400);
    expect(document.querySelector('.traffic-profile-target')).toBeNull();
    expect(document.querySelector('.traffic-load-head > .label')?.textContent).toBe(
      'Offered load',
    );
    openMenu('Practice');
    press(document.querySelector<HTMLElement>(`[data-practice-item="challenge:${hold.id}"]`)!);
    press(must('Start challenge'));
    advance(400);
    expect(panel()).not.toBeNull();
    expect(document.querySelector('.learn-runtime-host .app.is-reviewing')).toBeNull();
    expect(
      document.querySelector('.learn-runtime-host [aria-label="Evaluate"]'),
    ).toBeNull();
  });

  it('keeps opt-in aggregate demand separate from legacy topology shares and captures its actual run', () => {
    mount();
    openDemandControls();
    const demand = document.querySelector<HTMLElement>('.experiment-editor')!;
    expect(demand.textContent).toContain('Net sum');
    expect(demand.querySelector('input[type=range]')).toBeNull();
    startMeasuredRun();
    advance(400);
    press(must('Finish & evaluate'));
    const result = document.querySelector('[aria-label="Evaluate"]')!;
    expect(result.textContent).toContain('Captured demand target');
    expect(result.textContent).toContain('"spikeSchedule"');
    expect(canvasIds()).toContain('mine-svc');
  });

  it('keeps Pause separate from explicit measured capture and retains the first result for reruns', () => {
    mount();
    expect(document.querySelectorAll('.toolbar-stages button')).toHaveLength(3);
    startMeasuredRun();
    advance(500);
    press(must('Pause'));
    expect(
      document.querySelector('.transport-toggle')?.getAttribute('aria-label'),
    ).toBe('Run');
    expect(document.querySelector('[aria-label="Evaluate"]')).toBeNull();
    const pausedClock = document.querySelector('.cv-ledger-time')?.textContent;
    press(document.querySelector<HTMLElement>('.transport-toggle')!);
    expect(document.querySelector('.cv-ledger-time')?.textContent).toBe(pausedClock);
    advance(300);
    expect(document.querySelector('.cv-ledger-time')?.textContent).not.toBe(
      pausedClock,
    );
    press(document.querySelector<HTMLElement>('.transport-toggle')!);
    expect(byName('Finish & evaluate')).not.toBeNull();
    press(must('Finish & evaluate'));
    expect(document.querySelector('[aria-label="Evaluate"]')?.textContent).toContain(
      'Captured early',
    );
    const firstId = document.querySelector('[aria-label="Evaluate"]')?.textContent;
    press(must('Prepare rerun with current design'));
    expect(document.querySelector('.app')?.getAttribute('data-stage')).toBe('run');
    expect(byName('Experiment')).not.toBeNull();
    advance(300);
    expect(byName('Experiment')).not.toBeNull();
    selectStage('Evaluate');
    expect(document.querySelector('[aria-label="Evaluate"]')?.textContent).toBe(
      firstId,
    );
    press(must('Edit in Simulate'));
    expect(document.querySelector('[aria-label="Evaluate"]')).toBeNull();
    startMeasuredRun();
    advance(300);
    press(must('Finish & evaluate'));
    expect(document.querySelector('[aria-label="Evaluate"]')?.textContent).toContain(
      'Previous result',
    );
    expect(firstId).toContain('run-2');
    expect(
      document.querySelector('select[aria-label="Retained result"]'),
    ).not.toBeNull();
  });

  it('starts safety coverage before warmup and resets evidence without changing the saved canvas', async () => {
    const { Engine } = await import('./sim/engine');
    const calls: string[] = [];
    const start = Engine.prototype.startOpLog;
    const tick = Engine.prototype.advance;
    vi.spyOn(Engine.prototype, 'startOpLog').mockImplementation(function (
      this: InstanceType<typeof Engine>,
      ...args
    ) {
      calls.push('log');
      return start.apply(this, args);
    });
    vi.spyOn(Engine.prototype, 'advance').mockImplementation(function (
      this: InstanceType<typeof Engine>,
      ...args
    ) {
      calls.push('advance');
      return tick.apply(this, args);
    });
    window.history.replaceState(null, '', '/?warmup=1&paused=1');
    mount();
    expect(calls[0]).toBe('log');
    expect(calls).toContain('advance');
    startMeasuredRun();
    advance(300);
    press(must('Finish & evaluate'));
    expect(
      document.querySelectorAll('[aria-label="Data safety"]').length,
    ).toBeGreaterThan(0);
    expect(canvasIds()).toContain('mine-svc');
    expect(Engine.prototype.startOpLog).toHaveBeenCalledTimes(2);
  });

  it('opens event Examples preselection without installing the chosen starter over saved work', () => {
    window.history.replaceState(
      null,
      '',
      '/?paused=1&view=examples&starter=single-server&variant=load-balanced',
    );
    mount();
    expect(document.querySelector('#ex-title')?.textContent).toBe('Examples');
    expect(canvasIds()).toContain('mine-svc');
    expect(
      document.querySelector<HTMLSelectElement>('.ex-selection select')
        ?.value,
    ).toBe('load-balanced');
    advance(500);
    expect(localStorage.getItem(SESSION_KEY)).toContain('mine-svc');
    expect(document.querySelector('.cv-ledger-time')?.textContent).toBe('0.0s');
    press(must('Back to examples'));
    expect(document.querySelector('#ex-title')?.textContent).toBe('Examples');
    expect(new URLSearchParams(window.location.search).get('view')).toBe('examples');
    expect(new URLSearchParams(window.location.search).has('starter')).toBe(false);
    expect(new URLSearchParams(window.location.search).has('variant')).toBe(false);
    expect(canvasIds()).toContain('mine-svc');
    press(must('Close'));
    expect(canvasIds()).toContain('mine-svc');
  });

  it('measures wrapped workspace chrome separately from the transport strip', () => {
    let chromeHeight = 180;
    let transportHidden = false;
    const observers: ResizeObserverCallback[] = [];
    const observed: Element[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          observers.push(callback);
        }
        observe(element: Element) {
          observed.push(element);
        }
        unobserve() {}
        disconnect() {}
      },
    );
    const original = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: HTMLElement) {
        if (this.classList.contains('simulator-chrome-host'))
          return {
            ...original.call(this),
            bottom: chromeHeight,
            height: chromeHeight,
          } as DOMRect;
        if (this.classList.contains('app-bar')) {
          if (transportHidden)
            return {
              ...original.call(this),
              top: 0,
              bottom: 0,
              height: 0,
            } as DOMRect;
          const top =
            Number.parseFloat(
              this.closest<HTMLElement>('.app')!.style.getPropertyValue(
                '--workspace-clear',
              ),
            ) || 0;
          return {
            ...original.call(this),
            top,
            bottom: top + 72,
            height: 72,
          } as DOMRect;
        }
        return original.call(this);
      },
    );
    mount();
    const app = document.querySelector<HTMLElement>('.app')!;
    const body = document.querySelector<HTMLElement>('.app-body')!;
    expect(app.style.getPropertyValue('--workspace-clear')).toBe('180px');
    expect(
      Number.parseFloat(body.style.getPropertyValue('--bar-clear')),
    ).toBeGreaterThan(252);
    expect(
      observed.some((element) => element.classList.contains('simulator-chrome-host')),
    ).toBe(true);
    chromeHeight = 120;
    act(() => observers.forEach((callback) => callback([], {} as ResizeObserver)));
    expect(app.style.getPropertyValue('--workspace-clear')).toBe('120px');
    expect(
      Number.parseFloat(body.style.getPropertyValue('--bar-clear')),
    ).toBeGreaterThan(192);
    expect(Number.parseFloat(body.style.getPropertyValue('--bar-clear'))).toBeLessThan(
      220,
    );
    transportHidden = true;
    chromeHeight = 210;
    act(() => observers.forEach((callback) => callback([], {} as ResizeObserver)));
    expect(app.style.getPropertyValue('--workspace-clear')).toBe('210px');
    expect(
      Number.parseFloat(body.style.getPropertyValue('--bar-clear')),
    ).toBeGreaterThan(210);
    expect(Number.parseFloat(body.style.getPropertyValue('--bar-clear'))).toBeLessThan(
      230,
    );
  });

  it('starts the saved canvas paused and requires an explicit Run', () => {
    mount();
    expect(canvasIds()).toContain('mine-svc');
    expect(must('Run').getAttribute('aria-label')).toBe('Run');
    const clock = () => document.querySelector('.cv-ledger-time')?.textContent;
    advance(1000);
    expect(clock()).toBe('0.0s');
    expect(localStorage.getItem('system-design-simulator.workspace.v1')).toContain(
      '?paused=1',
    );
    press(must('Run'));
    advance(1000);
    expect(clock()).not.toBe('0.0s');
    expect(byName('Pause')).not.toBeNull();
  });

  it('frames a late-laid-out example on open and reload below changing chrome without editing or running it', () => {
    const preset = PRESETS.find((item) => item.id === 'cache-policies')!;
    const originalTopology = JSON.stringify(preset.topology);
    let savedWork = localStorage.getItem(SESSION_KEY);
    let laidOut = false;
    let surfaceLate = false;
    let chromeHeight = 308;
    const observers: { callback: ResizeObserverCallback; targets: Element[] }[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        entry: (typeof observers)[number];
        constructor(callback: ResizeObserverCallback) {
          this.entry = { callback, targets: [] };
          observers.push(this.entry);
        }
        observe(target: Element) {
          this.entry.targets.push(target);
        }
        unobserve() {}
        disconnect() {}
      },
    );
    const originalRect = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: HTMLElement) {
        let left = 0;
        let top = 0;
        let width = 1440;
        let height = 960;
        if (this.classList.contains('simulator-chrome-host')) {
          height = chromeHeight;
        } else if (this.classList.contains('app-bar')) {
          top =
            Number.parseFloat(
              this.closest<HTMLElement>('.app')!.style.getPropertyValue(
                '--workspace-clear',
              ),
            ) || 0;
          height = 137;
        } else if (this.classList.contains('cv-surface')) {
          if (!laidOut && surfaceLate) width = height = 0;
        } else if (this.classList.contains('stage-safe')) {
          left = 240;
          top =
            Number.parseFloat(
              this.closest<HTMLElement>('.app-body')!.style.getPropertyValue(
                '--bar-clear',
              ),
            ) || 80;
          width = laidOut ? 836 : 0;
          height = laidOut ? 960 - top : 0;
        } else {
          return originalRect.call(this);
        }
        return {
          ...originalRect.call(this),
          left,
          top,
          width,
          height,
          right: left + width,
          bottom: top + height,
        } as DOMRect;
      },
    );
    const resize = (onlyClass?: string) => {
      act(() => {
        for (const { callback, targets } of observers) {
          const entries = targets
            .filter((target) => !onlyClass || target.classList.contains(onlyClass))
            .map((target) => ({ target }) as ResizeObserverEntry);
          if (entries.length) callback(entries, {} as ResizeObserver);
        }
      });
      advance(50);
    };
    const view = () => {
      const transform = document
        .querySelector('.cv-svg > g')!
        .getAttribute('transform')!;
      const match = /translate\(([-\d.e]+),([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(
        transform,
      )!;
      return { x: Number(match[1]), y: Number(match[2]), k: Number(match[3]) };
    };
    const expectUncovered = () => {
      const viewport = view();
      const top = Number.parseFloat(
        document
          .querySelector<HTMLElement>('.app-body')!
          .style.getPropertyValue('--bar-clear'),
      );
      for (const node of preset.topology.nodes) {
        expect(viewport.y + node.y * viewport.k).toBeGreaterThanOrEqual(top);
        expect(viewport.y + (node.y + NODE_H) * viewport.k).toBeLessThanOrEqual(960);
        expect(
          document
            .querySelector(`[data-hit="node"][data-id="${node.id}"]`)
            ?.getAttribute('transform'),
        ).toBe(`translate(${node.x},${node.y})`);
      }
      expect(document.querySelector('.cv-ledger-time')?.textContent).toBe('0.0s');
      expect(
        document.querySelector('.toolbar-load-picker summary .num')?.textContent,
      ).toBe('250');
      expect(JSON.stringify(preset.topology)).toBe(originalTopology);
      expect(localStorage.getItem(SESSION_KEY)).toBe(savedWork);
    };
    for (let load = 0; load < 2; load++) {
      laidOut = false;
      surfaceLate = load === 1;
      chromeHeight = 308;
      observers.length = 0;
      window.history.replaceState(null, '', '/?paused=1&example=cache-policies');
      mount();
      laidOut = true;
      resize(surfaceLate ? 'cv-surface' : 'stage-safe');
      expectUncovered();
      // Let the existing example-install autosave settle before checking
      // that subsequent view changes leave the saved graph alone.
      advance(450);
      savedWork = localStorage.getItem(SESSION_KEY);
      expect(JSON.parse(savedWork!).topology).toEqual(preset.topology);
      chromeHeight = 408;
      resize();
      expectUncovered();
      const selectedNode = preset.topology.nodes[0].id;
      press(document.querySelector(`[data-hit="node"][data-id="${selectedNode}"]`)!);
      advance(250);
      expect(
        document
          .querySelector(`[data-hit="node"][data-id="${selectedNode}"]`)
          ?.classList.contains('is-selected'),
      ).toBe(true);
      const fitted = view();
      act(() => {
        document
          .querySelector('.cv-surface')!
          .dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 35 }));
      });
      const panned = view();
      expect(panned).not.toEqual(fitted);
      chromeHeight = 388;
      resize();
      expect(view()).toEqual(panned);
      expect(
        document
          .querySelector(`[data-hit="node"][data-id="${selectedNode}"]`)
          ?.classList.contains('is-selected'),
      ).toBe(true);
      expect(document.querySelector('.cv-ledger-time')?.textContent).toBe('0.0s');
      expect(localStorage.getItem(SESSION_KEY)).toBe(savedWork);
      if (load === 0) unmount();
    }
  });

  it('opening Examples and returning neither replaces nor resumes saved work', () => {
    mount();
    press(must('Run'));
    advance(1000);
    const before = canvasIds();
    openMenu('Examples');
    expect(document.querySelector('.workspace-context')?.textContent).toContain(
      'Experiment freely',
    );
    expect(document.querySelector('.simulator-global-nav')).toBeNull();
    press(must('Close'));
    expect(canvasIds()).toEqual(before);
    expect(byName('Run')).not.toBeNull();
    const clock = document.querySelector('.cv-ledger-time')?.textContent;
    advance(1000);
    expect(document.querySelector('.cv-ledger-time')?.textContent).toBe(clock);
  });
});

const netflix = PRESETS.find((p) => p.id === 'netflix')!;

function openExample(name: string): void {
  openMenu('Examples');
  const preset = PRESETS.find((entry) => entry.name === name)!;
  press(document.querySelector(`[data-preset="${preset.id}"] .ex-item`)!);
  press(must('Start in Simulator'));
  advance(400);
}

/** A press on a node, then its inspector's Delete: an edit. */
function deleteFirstNode(): void {
  press(document.querySelector('[data-hit="node"]')!);
  press(document.querySelector('.ins-delete')!);
  advance(10);
}

/** What a Back or Forward press does: the URL moves, then popstate. */
function travel(to: string): void {
  act(() => {
    window.history.replaceState(null, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  advance(10);
}

describe('chaos workspace persistence and panel switching', () => {
  const lab = () => document.querySelector('.chaos-workbench');

  it('restores local session settings without a shared URL or auto-start', () => {
    const topology = ownDesign();
    topology.chaos = { ...defaultChaosConfig(topology), seed: 79, rounds: 3 };
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ topology, rps: 50, presetId: null }),
    );
    mount();
    advance(10);
    press(must('Chaos lab'));
    const seedLabel = [...lab()!.querySelectorAll('label')].find(
      (label) => label.textContent?.trim() === 'Fault-selection seed',
    )!;
    const seed = document.getElementById(seedLabel.htmlFor) as HTMLInputElement;
    expect(seed.value).toBe('79');
    expect(lab()?.textContent).not.toContain('Experiment: baseline');
    expect(window.location.hash).toBe('');
  });

  it('running untouched shared experiment settings does not overwrite the own session', () => {
    const shared = structuredClone(
      PRESETS.find((p) => p.id === 'chaos-resilience')!.topology,
    );
    const own = localStorage.getItem(SESSION_KEY);
    window.history.replaceState(null, '', `/#${encodeTopology(shared)}`);
    mount();
    advance(10);
    press(must('Chaos lab'));
    press(document.querySelector('#chaos-tab-scheduled')!);
    press(must('Reset and run experiment'));
    advance(20);
    expect(window.location.hash).not.toBe('');
    expect(localStorage.getItem(SESSION_KEY)).toBe(own);
  });

  it('omits Chaos lab from Menu and opens its Manual faults tab from canvas', () => {
    mount();
    advance(10);
    press(must('Menu'));
    expect(document.querySelector('[role="menu"]')?.textContent).not.toContain(
      'Chaos lab',
    );
    press(must('Menu'));
    press(must('Chaos lab'));
    expect(lab()).not.toBeNull();
    expect(
      document.querySelector('#chaos-tab-manual')?.getAttribute('aria-selected'),
    ).toBe('true');
    expect(document.querySelector('.brk')).not.toBeNull();
  });

  it('switches through the failure shortcut and keeps the launcher closable on an incomplete graph', () => {
    mount();
    advance(10);
    press(must('Chaos lab'));
    act(() =>
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'f',
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    expect(lab()).not.toBeNull();
    expect(
      document.querySelector('#chaos-tab-break')?.getAttribute('aria-selected'),
    ).toBe('true');
    expect(document.querySelector('.brk')).not.toBeNull();
    press(document.querySelector('#chaos-tab-manual')!);
    deleteFirstNode();
    expect((must('Chaos lab') as HTMLButtonElement).disabled).toBe(false);
    press(must('Chaos lab'));
    expect(lab()).toBeNull();
  });
});

function selectWorkedExample() {
  press(must('Worked solutions'));
  press(must('URL shortener · Event blueprint'));
  press(document.querySelector('.event-example-details input[type="checkbox"]')!);
}

describe('worked Examples in the Simulator picker', () => {
  it.each(['share', 'preset'])(
    'protects the stored own workspace when copying over a %s view',
    async (source) => {
      const shared = PRESETS.find((preset) => preset.id === 'cache-aside')!.topology;
      const href =
        source === 'share'
          ? `/#${await encodeTopology(shared)}`
          : '/?preset=cache-aside';
      window.history.replaceState(null, '', href);
      vi.useRealTimers();
      mount();
      await act(async () => {
        await new Promise((resolve) => window.setTimeout(resolve, 25));
      });
      expect(canvasIds()).not.toContain('mine-svc');
      expect(localStorage.getItem(SESSION_KEY)).toContain('mine-svc');
      vi.useFakeTimers();
      openMenu('Examples');
      selectWorkedExample();
      press(must('Start in Simulator'));
      advance(500);
      expect(canvasIds()).toContain('resolve-api');
      expect(
        getDesign(listDesigns()[0]!.id)!.topology.nodes.some(
          (node) => node.id === 'mine-svc',
        ),
      ).toBe(true);
      expect(window.location.hash).toBe('');
      expect(new URLSearchParams(window.location.search).has('preset')).toBe(false);
      press(must('Undo'));
      expect(canvasIds()).toContain('mine-svc');
      press(must('Redo'));
      advance(500);
      expect(window.location.search).toBe('?stage=run&paused=1');
      expect(localStorage.getItem(SESSION_KEY)).toContain('resolve-api');
      unmount();
      mount();
      expect(canvasIds()).toContain('resolve-api');
    },
  );

  it('suspends virtual time and presentation shortcuts while browsing Examples', () => {
    mount();
    advance(300);
    const readTime = () => container.textContent?.match(/Time\s*(\d+(?:\.\d+)?)s/)?.[1];
    const before = readTime();
    expect(before).toBeDefined();
    openMenu('Examples');
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'P',
          code: 'KeyP',
          shiftKey: true,
          bubbles: true,
        }),
      );
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'x', code: 'KeyX', bubbles: true }),
      );
    });
    advance(5000);
    press(must('Close'));
    expect(readTime()).toBe(before);
    press(must('Menu'));
    const menuLabels = [...document.querySelectorAll('button, [role="menuitem"]')].map(
      (button) => button.textContent?.trim() ?? '',
    );
    expect(menuLabels.some((label) => label.startsWith('Start presenting'))).toBe(true);
    expect(menuLabels.some((label) => label.startsWith('Stop presenting'))).toBe(false);
    press(must('Menu'));
  });

  it('shelves the own canvas, not a challenge attempt', () => {
    mount();
    startChallenge(hold.name);
    openMenu('Examples');
    selectWorkedExample();
    press(must('Start in Simulator'));
    expect(
      getDesign(listDesigns()[0]!.id)!.topology.nodes.some(
        (node) => node.id === 'mine-svc',
      ),
    ).toBe(true);
    press(must('Undo'));
    expect(canvasIds()).toContain('mine-svc');
    expect(panel()).toBeNull();
  });

  it('handles an empty prior canvas without claiming it was shelved', () => {
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ topology: { nodes: [], edges: [] }, rps: 1, presetId: null }),
    );
    mount();
    openMenu('Examples');
    selectWorkedExample();
    press(must('Start in Simulator'));
    expect(listDesigns()).toHaveLength(0);
    expect(document.querySelector('.app-toast')?.textContent).toContain(
      'previous empty canvas',
    );
  });
  it('browses without replacing work, then saves an editable copy with one undo', () => {
    mount();
    advance(10);
    const original = localStorage.getItem(SESSION_KEY);
    openMenu('Examples');
    expect(document.querySelector('#ex-title')?.textContent).toBe('Examples');
    expect(document.querySelector('.uc-root')).toBeNull();
    expect(document.querySelectorAll('[data-preset]')).toHaveLength(PRESETS.length);
    expect(localStorage.getItem(SESSION_KEY)).toBe(original);
    expect(document.querySelector('a[href*="#/designs"]')).toBeNull();
    selectWorkedExample();
    press(must('Start in Simulator'));
    advance(400);
    expect(canvasIds()).toContain('resolve-api');
    expect(canvasIds()).toContain('create-api');
    expect(window.location.search).not.toContain('use-case-designs');
    expect(listDesigns().some((saved) => saved.nodeCount === 2)).toBe(true);
    press(must('Undo'));
    advance(400);
    expect(canvasIds()).toContain('mine-svc');
  });

  it('supports old catalog aliases as Examples preselection and refuses to evict saved work', () => {
    window.history.replaceState(
      null,
      '',
      '/system-design-simulator/?view=use-case-designs&case=chat',
    );
    mount();
    advance(10);
    expect(document.querySelector('.uc-content > h3')?.textContent).toBe(
      'Store-and-forward chat',
    );
    travel('/system-design-simulator/?view=use-case-designs&case=url-shortener');
    expect(document.querySelector('.uc-content > h3')?.textContent).toBe('URL shortener');
    press(document.querySelector('.event-example-details input[type="checkbox"]')!);
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }),
      );
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'k',
          code: 'KeyK',
          ctrlKey: true,
          bubbles: true,
        }),
      );
    });
    for (let index = 0; index < MAX_SAVED; index++)
      saveDesign(`Saved ${index}`, ownDesign());
    press(must('Start in Simulator'));
    expect(document.querySelector('.uc-content [role="alert"]')?.textContent).toContain(
      'shelf is full',
    );
    expect(listDesigns()).toHaveLength(MAX_SAVED);
    press(must('Close'));
    expect(canvasIds()).toContain('mine-svc');
    expect(byName('Run')).not.toBeNull();
    expect(window.location.pathname).toBe('/system-design-simulator/');
  });
});

describe('single-header stage routes', () => {
  it('keeps numbered direct stages in the URL and restores them on history navigation', () => {
    mount();
    selectStage('Set requirements');
    expect(new URLSearchParams(window.location.search).get('stage')).toBe('goals');
    selectStage('Evaluate');
    expect(new URLSearchParams(window.location.search).get('stage')).toBe('summary');
    act(() => {
      window.history.replaceState(null, '', '/?paused=1&stage=run');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(document.querySelector('.app')?.getAttribute('data-stage')).toBe('run');
    expect(document.querySelectorAll('.toolbar-stages button')).toHaveLength(3);
  });

  it('shows the legacy challenge fixed goals and uses the same existing evaluator', () => {
    window.history.replaceState(null, '', `/?paused=1&challenge=${hold.id}`);
    mount();
    selectStage('Set requirements');
    expect(document.querySelector('[aria-label="Fixed checked goals"]')?.textContent)
      .toContain('200ms or less');
    expect(document.querySelector('.challenge-requirements')?.textContent)
      .toContain(`${hold.loadRps} requests/s`);
    selectStage('Evaluate');
    expect(document.querySelector('.primary-evaluate .chal')).not.toBeNull();
    expect(document.querySelectorAll('.toolbar-stages')).toHaveLength(1);
  });
});

describe('an example on the URL', () => {
  it('names an example nobody has changed, and an edit takes it off', () => {
    mount();
    advance(10);
    expect(window.location.search).toBe('');
    const before = window.history.length;
    openExample(netflix.name);
    expect(window.location.search).toBe('?example=netflix&stage=run&paused=1');
    // Browse adds one entry; installing replaces that preview entry.
    expect(window.history.length).toBe(before + 1);
    deleteFirstNode();
    expect(window.location.search).toBe('?stage=run&paused=1');
    press(must('Undo'));
    advance(10);
    expect(window.location.search).toBe('?stage=run&paused=1&example=netflix');
  });

  it('opens from a link as one undo step, and says how to get back', () => {
    window.history.replaceState(null, '', '/?example=netflix');
    mount();
    advance(10);
    expect(canvasIds()).toEqual(netflix.topology.nodes.map((n) => n.id));
    expect(document.querySelector('.app-toast')?.textContent).toBe(
      `Opened ${netflix.name}. Undo brings your design back.`,
    );
    press(must('Undo'));
    advance(10);
    expect(canvasIds()).toEqual(['mine-client', 'mine-svc']);
    expect(window.location.search).toBe('');
  });

  it('ignores an example it does not know', () => {
    window.history.replaceState(null, '', '/?example=nope');
    mount();
    advance(10);
    expect(canvasIds()).toEqual(['mine-client', 'mine-svc']);
    expect(window.location.search).toBe('');
  });

  it('lets a share link go first', async () => {
    const shared = PRESETS.find((p) => p.id === 'cache-aside')!.topology;
    const hash = await encodeTopology(shared);
    window.history.replaceState(null, '', `/?example=netflix#${hash}`);
    vi.useRealTimers();
    mount();
    await act(async () => {
      for (let i = 0; i < 50 && canvasKinds().length !== shared.nodes.length; i++) {
        await new Promise((r) => setTimeout(r, 10));
      }
    });
    expect(canvasKinds()).toEqual(shared.nodes.map((n) => n.kind));
    // The link on screen keeps its own address.
    expect(window.location.hash).toBe(`#${hash}`);
  });

  it('takes a share link off once an example replaces it', async () => {
    const shared = PRESETS.find((p) => p.id === 'cache-aside')!.topology;
    window.history.replaceState(null, '', `/#${await encodeTopology(shared)}`);
    vi.useRealTimers();
    mount();
    await act(async () => {
      for (let i = 0; i < 50 && canvasKinds().length !== shared.nodes.length; i++) {
        await new Promise((r) => setTimeout(r, 10));
      }
    });
    openMenu('Examples');
    press(must(netflix.name));
    press(must('Start in Simulator'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 450));
    });
    expect(window.location.hash).toBe('');
    expect(window.location.search).toBe('?example=netflix&stage=run&paused=1');
  });
});

describe('a challenge on the URL', () => {
  it('pushes a brief, and Back brings the design that was set aside', () => {
    mount();
    advance(10);
    const before = window.history.length;
    startChallenge(hold.name);
    expect(window.location.search).toBe('?challenge=hold-the-line');
    expect(window.history.length).toBe(before + 1);

    travel('/');
    expect(panel()).toBeNull();
    expect(canvasIds()).toEqual(['mine-client', 'mine-svc']);

    travel('/?challenge=hold-the-line');
    expect(panel()?.textContent).toContain(hold.name);
    expect(canvasIds()).toEqual(holdPreset.topology.nodes.map((n) => n.id));
  });

  it('leaving by the button is a step too, and an example comes back named', () => {
    mount();
    openExample(netflix.name);
    startChallenge(hold.name);
    const inside = window.history.length;
    press(must('Back to my design'));
    advance(10);
    expect(window.location.search).toBe('?example=netflix');
    expect(window.history.length).toBe(inside + 1);
  });

  it('follows Back to a brief it was never in this session', () => {
    mount();
    advance(10);
    travel('/?challenge=keep-it-warm');
    expect(panel()?.textContent).toContain(challengeById('keep-it-warm')!.name);
    travel('/?challenge=not-a-brief');
    expect(panel()).toBeNull();
  });

  it('copies a link that opens only this brief', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    mount();
    startChallenge(hold.name);
    press(must('Copy link'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/?challenge=hold-the-line`,
    );
    expect(document.querySelector('.app-toast')?.textContent).toBe(
      'Copied a link to this challenge.',
    );
  });
});
