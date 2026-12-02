// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimulatorWorkspaceNav } from './SimulatorWorkspaceNav';

let host: HTMLDivElement;
let root: Root;
const experiment = vi.fn();
const starting = vi.fn();
const legacy = vi.fn();
function show(props: { legacyChallenge?: string; saving?: boolean } = {}) {
  act(() =>
    root.render(
      <SimulatorWorkspaceNav
        {...props}
        onExperiment={experiment}
        onExamples={starting}
        onLegacyChallenges={legacy}
      />,
    ),
  );
}
function button(name: string) {
  return [...host.querySelectorAll('button')].find(
    (element) => element.textContent?.trim() === name,
  )!;
}
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  vi.clearAllMocks();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
describe('one Simulator destination', () => {
  it('separates Learn from simulator modes and keeps free work on the current canvas', () => {
    show();
    expect(host.querySelector('.simulator-product')?.textContent).toBe(
      'System Design Simulator',
    );
    const main = host.querySelector('[aria-label="Main navigation"]')!;
    expect(
      [...main.querySelectorAll('a')].map((link) => link.textContent?.trim()),
    ).toEqual(['Learn', 'Simulator']);
    expect(main.querySelector('a')?.getAttribute('href')).toContain('?workspace=learn');
    expect(main.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe(
      'Simulator',
    );
    expect(host.querySelector('.workspace-mode[href]')?.getAttribute('href')).toContain(
      'workspace=practice',
    );
    const free = button('Experiment freely');
    expect(free.getAttribute('aria-current')).toBe('page');
    act(() => free.click());
    expect(experiment).toHaveBeenCalledOnce();
    expect(host.textContent).toContain('without a grade');
  });
  it('offers one Examples home, not competing starting-design catalogues', () => {
    show();
    expect(host.textContent).not.toContain('Starting designs');
    act(() => button('Examples').click());
    expect(starting).toHaveBeenCalledOnce();
  });
  it('does not describe a legacy graded challenge as free or as a native Day', () => {
    show({ legacyChallenge: 'Hold the line' });
    expect(button('Experiment freely').hasAttribute('aria-current')).toBe(false);
    expect(host.textContent).toContain(
      'Legacy event challenge · graded: Hold the line',
    );
    expect(host.textContent).toContain('not native scenario Days');
    expect(host.textContent).toContain('Monetary budgets are not assessed');
    act(() => button('Legacy event challenges · graded').click());
    expect(legacy).toHaveBeenCalledOnce();
  });
  it('waits for existing autosave before leaving for another runtime', () => {
    show({ saving: true });
    const link = host.querySelector<HTMLAnchorElement>('.workspace-mode[href]')!;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    act(() => link.dispatchEvent(click));
    expect(click.defaultPrevented).toBe(true);
    expect(link.getAttribute('aria-disabled')).toBe('true');
    show();
    expect(link.hasAttribute('aria-disabled')).toBe(false);
  });
});
