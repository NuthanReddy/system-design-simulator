// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PickerDialog } from './PickerDialog';
let root: Root;
let host: HTMLDivElement;
let opener: HTMLButtonElement;
function show(showSearch = true) {
  act(() =>
    root.render(
      <PickerDialog
        open
        mounted
        closing={false}
        onExit={() => {}}
        onClose={() => {}}
        title="Library"
        description="Browse safely"
        query=""
        onQueryChange={() => {}}
        searchLabel="Search"
        showSearch={showSearch}
        actions={<button>Extra action</button>}
      >
        <button>Last action</button>
      </PickerDialog>,
    ),
  );
}
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  host = document.createElement('div');
  opener = document.createElement('button');
  document.body.append(opener, host);
  opener.focus();
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  opener.remove();
  vi.unstubAllGlobals();
});
it('keeps Close independent of auxiliary actions, traps Tab and restores the actual opener', () => {
  show();
  const close = document.querySelector<HTMLButtonElement>('.picker-close')!;
  expect(close.parentElement?.className).toBe('ex-head');
  expect(close.closest('.ex-head-actions')).toBeNull();
  expect(document.activeElement).toBe(document.querySelector('.ex-search'));
  const last = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
  ].at(-1)!;
  act(() => {
    last.focus();
    last.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
    );
  });
  expect(document.activeElement).toBe(close);
  act(() => root.render(null));
  expect(document.activeElement).toBe(opener);
});
it('does not summon a touchscreen keyboard and does not refocus search as composition changes', () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: true })),
  );
  show();
  expect(document.activeElement).toBe(document.querySelector('[role="dialog"]'));
  const last = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
  ].at(-1)!;
  act(() => last.focus());
  show(false);
  show(true);
  expect(document.activeElement).toBe(last);
});
