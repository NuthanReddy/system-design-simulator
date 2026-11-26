// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ChaosWorkbench } from './ChaosWorkbench';
import { SimulationNumber } from './NetworkControls';
import { defaultChaosConfig, parseChaosConfig } from '../sim/chaos';
import type { ChaosConfig, ChaosReport } from '../sim/chaos';
import { PRESETS } from '../sim/presets';

let container: HTMLDivElement;
let root: Root;
let current: ChaosConfig;
const onStart = vi.fn(() => ({ ok: true as const }));
const onConfig = vi.fn();

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function mount(patch: Partial<ChaosConfig> = {}, active = false) {
  const initial = structuredClone(PRESETS[0].topology);
  initial.chaos = { ...defaultChaosConfig(initial), ...patch };
  function Harness() {
    const [topology, setTopology] = useState(initial);
    current = topology.chaos!;
    const report: ChaosReport | undefined = active
      ? {
          config: current,
          workloadSeed: 1,
          phase: 'baseline',
          startedAtMs: 0,
          measurements: [],
          timeline: [],
        }
      : undefined;
    return (
      <ChaosWorkbench
        topology={topology}
        report={report}
        workloadSeed={1}
        onConfig={(config) => {
          onConfig(config);
          setTopology({ ...topology, chaos: config });
        }}
        onStart={onStart}
        onStop={() => {}}
        onClose={() => {}}
        onSpare={() => {}}
      />
    );
  }
  act(() => root.render(<Harness />));
}

function input(label: string): HTMLInputElement {
  const node = [...container.querySelectorAll('label')].find(
    (element) => element.textContent === label,
  );
  const field = document.getElementById(node?.htmlFor ?? '');
  if (!(field instanceof HTMLInputElement)) throw new Error(`No input: ${label}`);
  return field;
}

function start(): HTMLButtonElement {
  return [...container.querySelectorAll('button')].find(
    (button) => button.textContent === 'Reset and run experiment',
  )!;
}

function edit(field: HTMLInputElement, text: string, focus = true) {
  act(() => {
    if (focus) field.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      field,
      text,
    );
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function blur(field: HTMLInputElement) {
  act(() => field.blur());
}

function escape(field: HTMLInputElement) {
  act(() => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
}

describe('chaos numeric drafts', () => {
  it.each([
    ['Experiment rounds', '21'],
    ['Experiment rounds', '-1'],
    ['Experiment rounds', '1.5'],
    ['Experiment rounds', '0'],
    ['Maximum simultaneous targets', '0'],
    ['Maximum phase p99', '0'],
    ['Steady-state baseline', '999'],
    ['Fault-selection seed', '-1'],
    ['Injection probability per round', '101'],
    ['Final recovery observation', ''],
  ])('blocks %s draft %s, then recovers on blur', (label, text) => {
    mount();
    const field = input(label);
    const saved = field.value;
    const savedConfig = current;
    edit(field, text);
    expect(field.value).toBe(text);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(start().disabled).toBe(true);
    act(() => start().click());
    expect(onStart).not.toHaveBeenCalled();
    expect(onConfig).not.toHaveBeenCalled();
    expect(current).toEqual(savedConfig);
    blur(field);
    expect(field.value).toBe(saved);
    expect(field.hasAttribute('aria-invalid')).toBe(false);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(start().disabled).toBe(false);
    act(() => start().click());
    expect(onStart).toHaveBeenCalledWith(savedConfig);
  });

  it('tracks independent invalid drafts without another valid edit clearing them', () => {
    mount();
    const rounds = input('Experiment rounds');
    const duration = input('Fault duration');
    edit(rounds, '2.5');
    edit(duration, '999', false);
    expect(rounds.getAttribute('aria-invalid')).toBe('true');
    expect(duration.getAttribute('aria-invalid')).toBe('true');
    escape(rounds);
    expect(start().disabled).toBe(true);
    expect(duration.getAttribute('aria-invalid')).toBe('true');
    edit(input('Fault-selection seed'), '7', false);
    expect(current.seed).toBe(7);
    expect(start().disabled).toBe(true);
    escape(duration);
    expect(start().disabled).toBe(false);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it.each([
    ['Fault duration', '6000', 'durationMs', 'blur'],
    ['Injection interval', '1000', 'intervalMs', 'Escape'],
  ] as const)(
    'keeps a rejected %s draft %s visibly invalid until recovery',
    (label, text, fieldName, recovery) => {
      mount();
      const field = input(label);
      const saved = current[fieldName];
      edit(field, text);
      expect(current[fieldName]).toBe(saved);
      expect(field.value).toBe(text);
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(container.textContent).toContain(
        'Fault duration cannot exceed injection interval',
      );
      expect(start().disabled).toBe(true);
      edit(input('Fault-selection seed'), '7', false);
      expect(start().disabled).toBe(true);
      expect(field.getAttribute('aria-invalid')).toBe('true');
      if (recovery === 'blur') blur(field);
      else escape(field);
      expect(field.value).toBe(String(saved));
      expect(field.hasAttribute('aria-invalid')).toBe(false);
      expect(container.querySelector('[role="alert"]')).toBeNull();
      expect(start().disabled).toBe(false);
      edit(input('Injection interval'), '6000');
      blur(input('Injection interval'));
      edit(input('Fault duration'), '6000');
      blur(input('Fault duration'));
      expect(parseChaosConfig(current)).not.toBeNull();
      act(() => start().click());
      expect(onStart).toHaveBeenCalledWith(current);
      expect(current.durationMs).toBe(6000);
    },
  );

  it('accepts minimum rounds and decimal durations allowed by the parser', () => {
    mount();
    const rounds = input('Experiment rounds');
    expect(rounds.min).toBe('1');
    edit(rounds, '1');
    blur(rounds);
    const duration = input('Fault duration');
    expect(duration.min).toBe('1000');
    edit(duration, '1000.5');
    blur(duration);
    expect(current.rounds).toBe(1);
    expect(current.durationMs).toBe(1000.5);
    expect(parseChaosConfig(current)).not.toBeNull();
    expect(start().disabled).toBe(false);
  });

  it('preserves raw percentage drafts and displays seven percent stably after blur', () => {
    mount({ probability: 0.07, maxErrorRate: 0.07 });
    for (const label of [
      'Injection probability per round',
      'Maximum completion errors',
    ]) {
      const field = input(label);
      expect(field.value).toBe('7');
      expect(field.getAttribute('aria-invalid')).toBeNull();
      edit(field, '07');
      expect(field.value).toBe('07');
      blur(field);
      expect(field.value).toBe('7');
      edit(field, '7.5');
      blur(field);
      expect(field.value).toBe('7.5');
    }
    expect(current.probability).toBe(0.075);
    expect(current.maxErrorRate).toBe(0.075);
    expect(start().disabled).toBe(false);
  });

  it('keeps settings and Start disabled during an active run', () => {
    mount({}, true);
    expect(start().disabled).toBe(true);
    expect(input('Experiment rounds').matches(':disabled')).toBe(true);
    expect(input('Injection probability per round').matches(':disabled')).toBe(true);
    act(() => start().click());
    expect(onStart).not.toHaveBeenCalled();
  });

  it('clears validity for a domain field when that field is no longer visible', () => {
    mount({ kind: 'zone-outage' });
    const region = input('Target region');
    edit(region, '-1');
    expect(start().disabled).toBe(true);
    const preset = container.querySelector<HTMLSelectElement>(
      '[aria-label="Experiment preset"]',
    )!;
    act(() => {
      preset.value = 'instance-crash';
      preset.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(start().disabled).toBe(false);
    expect(container.querySelector('[aria-invalid="true"]')).toBeNull();
  });
});

describe('existing network numeric behavior', () => {
  it('retains invalid drafts on blur, allows Escape, and clears optional overrides', () => {
    const onChange = vi.fn();
    act(() =>
      root.render(
        <SimulationNumber label="Delay" value={12} fallback={5} onChange={onChange} />,
      ),
    );
    const field = input('Delay');
    edit(field, '-1');
    blur(field);
    expect(field.value).toBe('-1');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(onChange).not.toHaveBeenCalled();
    escape(field);
    expect(field.value).toBe('12');
    edit(field, '');
    blur(field);
    expect(onChange).toHaveBeenCalledWith(undefined);
    expect(field.hasAttribute('aria-invalid')).toBe(false);
    expect(field.value).toBe('12');
  });
});
