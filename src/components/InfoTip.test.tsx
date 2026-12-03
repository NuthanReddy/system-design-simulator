// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { InfoTip } from './InfoTip';

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('InfoTip portal and Escape handling', () => {
  it('renders open popover in a document.body portal and swallows Escape in capture phase without bubbling to canvas listeners', () => {
    const canvasEscape = vi.fn();
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') canvasEscape();
    };
    window.addEventListener('keydown', onWindowKeyDown);
    document.addEventListener('keydown', onWindowKeyDown);

    try {
      act(() =>
        root.render(
          <InfoTip
            label="About Sidecar proxy"
            text="Dependency outlier protection and retries."
          />,
        ),
      );
      const trigger = host.querySelector<HTMLButtonElement>(
        'button[aria-label="About Sidecar proxy"]',
      )!;
      expect(trigger).not.toBeNull();
      expect(document.querySelector('.ins-more-portal')).toBeNull();

      // Open popover via click
      act(() => trigger.click());
      const portal = document.querySelector<HTMLElement>('.ins-more-portal');
      expect(portal).not.toBeNull();
      expect(portal?.parentElement).toBe(document.body);
      expect(portal?.getAttribute('role')).toBe('tooltip');
      expect(trigger.getAttribute('aria-expanded')).toBe('true');

      // Press Escape: closes only the popover, stops propagation, restores focus to trigger
      const esc = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      act(() => {
        document.body.dispatchEvent(esc);
      });
      expect(esc.defaultPrevented).toBe(true);
      expect(canvasEscape).not.toHaveBeenCalled();
      expect(document.querySelector('.ins-more-portal')).toBeNull();
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(trigger);
    } finally {
      window.removeEventListener('keydown', onWindowKeyDown);
      document.removeEventListener('keydown', onWindowKeyDown);
    }
  });

  it('flips above the trigger and clamps within viewport and mobile bottom tabbar bounds', () => {
    Object.defineProperty(window, 'innerWidth', { value: 320, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });

    const tabbar = document.createElement('nav');
    tabbar.className = 'app-tabbar';
    vi.spyOn(tabbar, 'getBoundingClientRect').mockReturnValue({
      top: 788,
      bottom: 844,
      left: 0,
      right: 320,
      width: 320,
      height: 56,
      x: 0,
      y: 788,
      toJSON: () => ({}),
    });
    document.body.appendChild(tabbar);

    act(() =>
      root.render(
        <InfoTip
          label="About Database engine"
          text="Long explanation that would otherwise clip past the bottom bar."
        />,
      ),
    );
    const trigger = host.querySelector<HTMLButtonElement>(
      'button[aria-label="About Database engine"]',
    )!;
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({
      top: 740,
      bottom: 760,
      left: 280,
      right: 300,
      width: 20,
      height: 20,
      x: 280,
      y: 740,
      toJSON: () => ({}),
    });

    act(() => trigger.click());
    const portal = document.querySelector<HTMLElement>('.ins-more-portal')!;
    expect(portal).not.toBeNull();
    const bottom = parseFloat(portal.style.bottom);
    const left = parseFloat(portal.style.left);
    const width = parseFloat(portal.style.width);
    const maxHeight = parseFloat(portal.style.maxHeight);
    const bottomEdge = 844 - bottom;

    expect(left).toBeGreaterThanOrEqual(8);
    expect(left + width).toBeLessThanOrEqual(312);
    // Flipped above trigger (bottomEdge < trigger.top = 740) and stays above mobile tabbar (788).
    expect(bottomEdge).toBeLessThan(740);
    expect(bottomEdge).toBeLessThanOrEqual(780);
    expect(bottomEdge - maxHeight).toBeGreaterThanOrEqual(8);
  });
});
