// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { StorageTypeControls } from './StorageTypeControls';
import { makeNode } from '../sim/presets';

it('offers seven accessible choices and requires explicit default-reset consent', () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const change = vi.fn(() => true);
  act(() =>
    root.render(
      <StorageTypeControls node={makeNode('db', 0, 0)} onChangeKind={change} />,
    ),
  );
  expect(host.querySelectorAll('button[aria-pressed]')).toHaveLength(7);
  expect(
    host.querySelector('[aria-label="Database"]')?.getAttribute('aria-pressed'),
  ).toBe('true');
  expect(host.querySelector('legend')?.textContent).toBe('Storage type · Database');
  expect(host.textContent).not.toContain('Selected');
  act(() => (host.querySelector('[aria-label="Vector"]') as HTMLButtonElement).click());
  expect(change).not.toHaveBeenCalled();
  expect(
    host.querySelector('[aria-label="Database"]')?.getAttribute('aria-pressed'),
  ).toBe('true');
  expect(
    host.querySelector('[aria-label="Vector"]')?.getAttribute('aria-pressed'),
  ).toBe('false');
  expect(host.textContent).toContain('connections stay unchanged');
  act(() =>
    [...host.querySelectorAll('button')]
      .find((button) => button.textContent === 'Keep current storage')!
      .click(),
  );
  expect(change).not.toHaveBeenCalled();
  expect(
    host.querySelector('[aria-label="Database"]')?.getAttribute('aria-pressed'),
  ).toBe('true');
  act(() => (host.querySelector('[aria-label="Vector"]') as HTMLButtonElement).click());
  act(() =>
    [...host.querySelectorAll('button')]
      .find((button) => button.textContent === 'Apply Vector defaults')!
      .click(),
  );
  expect(change).toHaveBeenCalledWith(expect.any(String), 'vectordb');
  act(() => root.unmount());
  host.remove();
});

it('keeps the selection and reports an incompatible relationship without silently applying defaults', () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const change = vi.fn(() => false);
  act(() =>
    root.render(
      <StorageTypeControls node={makeNode('db', 0, 0)} onChangeKind={change} />,
    ),
  );
  act(() => (host.querySelector('[aria-label="Cold"]') as HTMLButtonElement).click());
  act(() =>
    [...host.querySelectorAll('button')]
      .find((button) => button.textContent === 'Apply Cold defaults')!
      .click(),
  );
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(
    'Nothing was changed',
  );
  expect(
    host.querySelector('[aria-label="Database"]')?.getAttribute('aria-pressed'),
  ).toBe('true');
  expect(change).toHaveBeenCalledOnce();
  act(() => root.unmount());
  host.remove();
});
