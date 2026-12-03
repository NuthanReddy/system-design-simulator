// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import App from './App';
import { makeNode } from './sim/presets';
import type { Topology } from './sim/types';
import { DEMAND_KEY } from './components/DemandProfile';

/**
 * Pause, Step and Reset stay reachable in canvas controls without duplicate
 * overflow rows, including on a touch screen with no Space or S key.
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

function openMenu(): HTMLButtonElement[] {
  press(document.querySelector('[aria-label="Menu"]')!);
  return [...document.querySelectorAll<HTMLButtonElement>('.mn-item')];
}

function control(label: string): HTMLButtonElement {
  const el = document.querySelector<HTMLButtonElement>(
    `.canvas-transport [aria-label="${label}"]`,
  );
  if (!el) throw new Error(`no canvas control ${label}`);
  return el;
}

const toggle = () =>
  document.querySelector('.transport-toggle')!.getAttribute('aria-label');
const clock = () => document.querySelector('.cv-ledger-time')?.textContent;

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
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({ topology: ownDesign(), rps: 50, presetId: null }),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('restores the authored payload model into Experiment and keeps memory and bandwidth through autosave', () => {
  const topology = ownDesign();
  topology.packetSize = {
    kind: 'fixed',
    requestBytes: 2097152,
    responseBytes: 10485760,
  };
  topology.nodes[1].config.memoryMb = 512;
  topology.nodes[1].config.maxDecompressedPayloadMb = 64;
  topology.payloadCompression = {
    preset: 'gzip',
    requestInflationRatio: 4,
    responseInflationRatio: 4,
    codecCpuMsPerMib: 1,
  };
  topology.edges[0].bandwidthGbps = 100;
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({ topology, rps: 50, presetId: null }),
  );
  window.history.replaceState(null, '', '/?paused=1');
  mount();
  act(() => vi.advanceTimersByTime(1000));
  const saved = JSON.parse(localStorage.getItem(SESSION_KEY)!);
  expect(saved.topology.packetSize).toEqual(topology.packetSize);
  expect(saved.topology.nodes[1].config.memoryMb).toBe(512);
  expect(saved.topology.nodes[1].config.maxDecompressedPayloadMb).toBe(64);
  expect(saved.topology.payloadCompression).toEqual(topology.payloadCompression);
  expect(saved.topology.edges[0].bandwidthGbps).toBe(100);
  const demand = JSON.parse(localStorage.getItem(DEMAND_KEY)!);
  expect(demand.settings.profile.packetSize).toEqual(topology.packetSize);
  expect(demand.settings.profile.payloadCompression).toEqual(
    topology.payloadCompression,
  );
  const experiment = [
    ...document.querySelectorAll<HTMLButtonElement>('.canvas-transport button'),
  ].find((button) => button.textContent?.trim() === 'Experiment');
  if (!experiment) throw new Error('Missing Experiment control');
  press(experiment);
  const preset = document.querySelector<HTMLSelectElement>(
    '[aria-label="Payload preset"]',
  );
  expect(preset?.value).toBe('custom');
  expect(
    JSON.parse(localStorage.getItem(DEMAND_KEY)!).settings.profile.packetSize,
  ).toEqual(topology.packetSize);
  const smallApi = [...preset!.options].find((option) =>
    option.text.startsWith('Small API'),
  )!;
  act(() => {
    preset!.value = smallApi.value;
    preset!.dispatchEvent(new Event('change', { bubbles: true }));
  });
  act(() => vi.advanceTimersByTime(1000));
  expect(JSON.parse(localStorage.getItem(SESSION_KEY)!).topology.packetSize).toEqual({
    kind: 'fixed',
    requestBytes: 2048,
    responseBytes: 8192,
  });
  press(document.querySelector('[aria-label="Undo"]')!);
  expect(preset!.value).toBe('custom');
  expect(
    JSON.parse(localStorage.getItem(DEMAND_KEY)!).settings.profile.packetSize,
  ).toEqual(topology.packetSize);
});

it('keeps Experiment and Chaos lab mutually exclusive in both directions', () => {
  window.history.replaceState(null, '', '/?paused=1');
  mount();
  const experiment = [
    ...document.querySelectorAll<HTMLButtonElement>('.canvas-transport button'),
  ].find((button) => button.textContent?.trim() === 'Experiment')!;
  press(experiment);
  expect(document.querySelector('.primary-traffic-panel')).not.toBeNull();
  const chaos = document.querySelector<HTMLButtonElement>('[aria-label="Chaos lab"]')!;
  press(chaos);
  expect(document.querySelector('.primary-traffic-panel')).toBeNull();
  expect(document.querySelector('.chaos-workbench')).not.toBeNull();
  press(experiment);
  act(() => vi.advanceTimersByTime(300));
  expect(document.querySelector('.primary-traffic-panel')).not.toBeNull();
  expect(document.querySelector('.chaos-workbench')).toBeNull();
});

it('refreshes paused instance edits and Undo/Redo without advancing the clock', () => {
  const topology = ownDesign();
  topology.nodes[1].config.instances = 3;
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({ topology, rps: 50, presetId: null }),
  );
  window.history.replaceState(null, '', '/?paused=1');
  mount();
  const card = document.querySelector('[data-hit="node"][data-id="mine-svc"]');
  if (!card) throw new Error('missing service card');
  act(() =>
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })),
  );
  const label = [...document.querySelectorAll('label')].find(
    (l) => l.textContent === 'Instances',
  );
  const input = document.getElementById(label!.htmlFor) as HTMLInputElement;
  const before = clock();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      input,
      '32',
    );
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
  act(() => vi.advanceTimersByTime(1000));
  expect(card.querySelector('.cv-node-badge')?.textContent).toBe('32x');
  press(document.querySelector('[role="tab"][data-tab="metrics"]')!);
  expect(document.querySelector('.ins')?.textContent).toContain(
    'Pod replicas serving now32',
  );
  expect(clock()).toBe(before);
  press(document.querySelector('[aria-label="Undo"]')!);
  expect(card.querySelector('.cv-node-badge')?.textContent).toBe('3x');
  press(document.querySelector('[aria-label="Redo"]')!);
  expect(card.querySelector('.cv-node-badge')?.textContent).toBe('32x');
  expect(clock()).toBe(before);
});

describe('the canvas run controls', () => {
  it('returns an example preview launched from Search actions to Menu', () => {
    mount();
    const menu = document.querySelector<HTMLButtonElement>('[aria-label="Menu"]')!;
    const search = openMenu().find((row) =>
      row.textContent?.includes('Search actions'),
    )!;
    press(search);
    const input = document.querySelector<HTMLInputElement>('.cp-input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        'Single server',
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const example = [...document.querySelectorAll('.cp-row')].find(
      (row) => row.querySelector('.cp-label')?.textContent === 'Single server',
    )!;
    press(example);
    act(() => vi.advanceTimersByTime(300));
    const dialog = document.querySelector<HTMLElement>('.ex-card')!;
    act(() =>
      dialog.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    act(() => vi.advanceTimersByTime(300));
    expect(document.activeElement).toBe(menu);
  });

  it('do not duplicate transport actions in the overflow menu or header', () => {
    mount();
    const rows = openMenu().map((b) => b.querySelector('.mn-label')?.textContent);
    expect(rows[0]).toBe('Search actions');
    for (const label of ['Run', 'Pause', 'Step', 'Reset']) {
      expect(rows).not.toContain(label);
    }
    expect(document.querySelector('.app-bar .canvas-transport')).toBeNull();
    expect(document.querySelector('.app-body .canvas-transport')).not.toBeNull();
  });

  it('pause and play the run', () => {
    mount();
    expect(toggle()).toBe('Run');
    expect(control('Run').textContent).toBe('');
    expect(control('Run').querySelector('.lucide-play')).not.toBeNull();
    expect(control('Run').title).toContain('Start simulation');
    press(control('Run'));
    expect(toggle()).toBe('Pause');
    expect(control('Pause').querySelector('.lucide-square')).not.toBeNull();
    expect(control('Pause').querySelector('.lucide-pause')).toBeNull();
    expect(control('Pause').title).toContain('Stop simulation');
    press(control('Pause'));
    expect(toggle()).toBe('Run');
    press(control('Run'));
    expect(toggle()).toBe('Pause');
  });

  it('step one tick from a stopped clock, and reset it to zero', () => {
    mount();
    expect(
      document.querySelector('.traffic-expand, .traffic[data-expanded]'),
    ).toBeNull();
    for (const label of ['Step one tick', 'Reset simulation']) {
      expect(control(label).title).toContain(label);
      expect(control(label).textContent).toBe('');
    }
    expect(clock()).toBe('0.0s');
    press(control('Step one tick'));
    expect(clock()).toBe('0.1s');
    expect(toggle()).toBe('Run');
    press(control('Step one tick'));
    expect(clock()).toBe('0.2s');
    press(control('Reset simulation'));
    expect(clock()).toBe('0.0s');
  });
});
