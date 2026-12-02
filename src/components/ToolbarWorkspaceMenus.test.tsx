// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ToolbarWorkspaceMenus, WorkspaceContext } from './ToolbarWorkspaceMenus';

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

it('exposes three direct numbered stages, normalizes Design and retains pointer focus', () => {
  const onStage = vi.fn();
  act(() => root.render(<ToolbarWorkspaceMenus stage="design" onStage={onStage} />));
  const items = [...host.querySelectorAll<HTMLButtonElement>('button')];
  expect(items.map((item) => item.textContent)).toEqual([
    '1. Set requirements', '2. Simulate', '3. Evaluate',
  ]);
  expect(items[1].getAttribute('aria-current')).toBe('step');
  for (const [index, stage] of ['goals', 'run', 'summary'].entries()) {
    items[index].focus();
    act(() => items[index].click());
    expect(onStage).toHaveBeenLastCalledWith(stage);
    expect(document.activeElement).toBe(items[index]);
  }
});

it('keeps context passive and provides a specific activity return rather than a catalog menu', () => {
  const back = vi.fn();
  act(() => root.render(<WorkspaceContext title="Exercise · URL shortener" returnLabel="Back to brief" onReturn={back} />));
  expect(host.textContent).toContain('Simulator');
  expect(host.querySelector('[aria-haspopup]')).toBeNull();
  act(() => host.querySelector<HTMLButtonElement>('button')!.click());
  expect(back).toHaveBeenCalledOnce();
});

it('hides stages while reading without losing the current stage on return', () => {
  act(() => root.render(<ToolbarWorkspaceMenus stage="summary" onStage={() => {}} hidden />));
  expect(host.querySelector('nav')?.hidden).toBe(true);
  act(() => root.render(<ToolbarWorkspaceMenus stage="summary" onStage={() => {}} />));
  expect(host.querySelector('[aria-current]')?.textContent).toBe('3. Evaluate');
});
