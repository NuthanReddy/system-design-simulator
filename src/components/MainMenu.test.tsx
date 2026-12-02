// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainMenu } from './MainMenu';

let container: HTMLDivElement;
let anchor: HTMLButtonElement;
let root: Root;
const items = [
  { label: 'Search actions', icon: '', onSelect: () => {} },
  { label: 'Source on GitHub', icon: '', href: 'https://github.com/NuthanReddy/system-design-simulator', external: true, onSelect: () => {} },
];
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement('div');
  anchor = document.createElement('button');
  document.body.append(anchor, container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  anchor.remove();
  vi.restoreAllMocks();
});

describe('MainMenu focus and measured bounds', () => {
  it('handles Escape on first focus without waiting for the deferred document listener', () => {
    const onClose = vi.fn();
    act(() => root.render(<MainMenu open onClose={onClose} anchor={anchor} items={items} />));
    const row = document.querySelector<HTMLElement>('[role="menuitem"]')!;
    act(() => row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(onClose).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(anchor);
  });

  it('hands the surviving trigger to a dialog action instead of the disappearing menu item', () => {
    let dialogOpener: Element | null = null;
    act(() => root.render(<MainMenu open onClose={() => {}} anchor={anchor} items={[
      { label: 'Your designs', icon: '', onSelect: () => { dialogOpener = document.activeElement; } },
    ]} />));
    const row = document.querySelector<HTMLElement>('[role="menuitem"]')!;
    expect(document.activeElement).toBe(row);
    act(() => row.click());
    expect(dialogOpener).toBe(anchor);
  });

  it('focuses after first presence mount, reaches outbound links and restores the actual trigger', () => {
    const render = (open: boolean) => act(() => root.render(
      <MainMenu open={open} onClose={() => {}} items={items} anchor={anchor} />,
    ));
    render(false);
    anchor.focus();
    render(true);
    const rows = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(document.activeElement).toBe(rows[0]);
    act(() => rows[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })));
    expect(document.activeElement).toBe(rows[1]);
    act(() => rows[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })));
    expect(document.activeElement).toBe(rows[0]);
    render(false);
    expect(document.activeElement).toBe(anchor);
  });

  it('uses the actual width to keep a narrow anchored menu within the viewport', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(240);
    vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue({
      x: window.innerWidth - 44, y: 8, left: window.innerWidth - 44,
      right: window.innerWidth, top: 8, bottom: 52, width: 44, height: 44,
      toJSON: () => ({}),
    });
    act(() => root.render(<MainMenu open onClose={() => {}} items={items} anchor={anchor} />));
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(Number.parseFloat(menu.style.left)).toBe(window.innerWidth - 248);
    expect(Number.parseFloat(menu.style.left) + 240).toBeLessThan(window.innerWidth);
    expect(menu.style.visibility).toBe('visible');
  });
});
