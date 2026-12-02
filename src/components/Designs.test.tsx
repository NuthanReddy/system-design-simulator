// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Designs } from './Designs';
import { listDesigns, saveDesign } from '../savedDesigns';
import { PRESETS } from '../sim/presets';

let root: Root;
let host: HTMLDivElement;
function show(props: Partial<Parameters<typeof Designs>[0]> = {}) {
  act(() =>
    root.render(
      <Designs
        open
        onClose={() => {}}
        onOpen={() => {}}
        onSave={() => {}}
        suggestedName="Current"
        {...props}
      />,
    ),
  );
}
function button(text: string) {
  return [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (entry) => entry.textContent === text,
  )!;
}
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  localStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
});

it('exposes explicit save/file/blank actions and lets the parent cancel blank replacement without closing', () => {
  const blank = vi.fn();
  const close = vi.fn();
  const save = vi.fn();
  const file = vi.fn();
  show({ onNewBlank: blank, onClose: close, onSave: save, onOpenFile: file });
  act(() => button('Save current design').click());
  expect(save).toHaveBeenCalledWith('Current');
  act(() => button('New blank design').click());
  expect(blank).toHaveBeenCalledOnce();
  expect(close).not.toHaveBeenCalled();
  act(() => button('Open design file').click());
  expect(file).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
});

it('requires confirmation, preserves storage on cancel and focuses the next document after delete', () => {
  saveDesign('First', PRESETS[0]!.topology);
  saveDesign('Second', PRESETS[0]!.topology);
  show();
  const before = localStorage.getItem('breakscale.designs.v1');
  const firstRow = document.querySelector<HTMLElement>('.dz-item')!;
  act(() => firstRow.querySelector<HTMLButtonElement>('.dz-delete')!.click());
  expect(localStorage.getItem('breakscale.designs.v1')).toBe(before);
  act(() => button('Cancel').click());
  expect(localStorage.getItem('breakscale.designs.v1')).toBe(before);
  expect(document.activeElement).toBe(firstRow.querySelector('.dz-open'));
  act(() => firstRow.querySelector<HTMLButtonElement>('.dz-delete')!.click());
  act(() => button('Confirm delete').click());
  expect(listDesigns()).toHaveLength(1);
  expect(document.activeElement).toBe(document.querySelector('.dz-open'));
  act(() => document.querySelector<HTMLButtonElement>('.dz-delete')!.click());
  act(() => button('Confirm delete').click());
  expect(listDesigns()).toHaveLength(0);
  expect(document.activeElement).toBe(button('Save current design'));
});

it('retains the twenty-entry format and delegates full-shelf blank handling without mutating it', () => {
  for (let i = 0; i < 20; i++) saveDesign(`Design ${i}`, PRESETS[0]!.topology);
  const before = localStorage.getItem('breakscale.designs.v1');
  const blank = vi.fn();
  show({ onNewBlank: blank });
  expect(document.querySelector('.dz-foot')?.textContent).toContain('20 of 20 used');
  act(() => button('New blank design').click());
  expect(blank).toHaveBeenCalledOnce();
  expect(localStorage.getItem('breakscale.designs.v1')).toBe(before);
});
