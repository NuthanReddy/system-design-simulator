// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import {
  DemandProfileEditor,
  defaultTrafficFunction,
  type DemandSettings,
} from './DemandProfile';
import { makeNode } from '../sim/presets';

it('sums a 120-second ramp and one-minute surge, syncs duration and caps five editable functions', () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host),
    onRun = vi.fn();
  const client = { ...makeNode('client', 0, 0), id: 'source' };
  client.config.rps = 50;
  let seconds = 60;
  function Harness() {
    const [duration, setDuration] = useState(60);
    const [settings, setSettings] = useState<DemandSettings>({
      enabled: true,
      profile: {
        version: 2,
        functions: [defaultTrafficFunction('constant', 60, 50, 'function-1')],
      },
      seed: 1,
      dayStartS: 0,
      clients: null,
    });
    return (
      <DemandProfileEditor
        settings={settings}
        onChange={setSettings}
        clients={[client]}
        durationS={duration}
        onDuration={(n) => {
          seconds = n;
          setDuration(n);
        }}
        locked={false}
        running={false}
        onRun={onRun}
        onFinish={() => {}}
      />
    );
  }
  const edit = (label: string, value: string) => {
    const input = [...host.querySelectorAll('label')]
      .find((el) => el.textContent === label)!
      .querySelector('input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        value,
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const click = (text: string) =>
    act(() =>
      [...host.querySelectorAll('button')].find((b) => b.textContent === text)!.click(),
    );
  try {
    act(() => root.render(<Harness />));
    edit('Duration (seconds)', '120');
    const select = host.querySelector<HTMLSelectElement>(
      '[aria-label="Function 1 type"]',
    )!;
    act(() => {
      select.value = 'linear';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    click('+ Add function');
    expect(seconds).toBe(120);
    expect(host.textContent).toContain('Estimated total requests: 33,000');
    expect(host.querySelector('[data-net-sum]')).not.toBeNull();
    click('+ Add function');
    click('+ Add function');
    click('+ Add function');
    expect(host.querySelectorAll('.experiment-function')).toHaveLength(5);
    expect(
      [...host.querySelectorAll('button')].find(
        (b) => b.textContent === '+ Add function',
      )!.disabled,
    ).toBe(true);
    click('Run experiment');
    expect(onRun).toHaveBeenCalledOnce();
    edit('Start req/s', '1000000');
    edit('End req/s', '1000000');
    expect(host.querySelector('[role=alert]')).not.toBeNull();
    expect(
      [...host.querySelectorAll('button')].find(
        (b) => b.textContent === 'Run experiment',
      )!.disabled,
    ).toBe(true);
    expect(host.querySelector('input[type=range]')).toBeNull();
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
