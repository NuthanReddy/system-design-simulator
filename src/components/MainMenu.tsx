import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { usePresence } from './presence';
import './MainMenu.css';

/* ==========================================================================
   The main menu.

   WHY IT EXISTS. Examples, Shortcuts, Settings and Glossary were four
   buttons competing for the top bar with the load control and the live
   metrics. They are all the same KIND of thing: reference and setup, reached
   between actions rather than during one. Folding them behind a single
   button leaves the bar carrying only what changes while the simulation
   runs, which is what a reader is actually watching.

   A menu, not a dialog: it opens beside its button, closes on the next click
   anywhere, and never covers the canvas. A dialog would be the wrong weight
   for "show me the shortcuts".
   ========================================================================== */

export interface MenuItem {
  label: string;
  /** Path data for a 24-box stroked icon, matching the rest of the app. */
  icon: string;
  /** Printed on the right, so a binding is learnable from the menu itself. */
  hint?: string;
  onSelect: () => void;
  /** Draws a rule after this row, closing a group. */
  divider?: boolean;
  href?: string;
  disabled?: boolean;
  current?: 'page' | 'step';
  external?: boolean;
  intercept?: boolean;
}

export interface MainMenuProps {
  open: boolean;
  onClose: () => void;
  items: MenuItem[];
  label?: string;
  anchor?: HTMLElement | null;
}

export function MainMenu({ open, onClose, items, label, anchor }: MainMenuProps) {
  const { mounted, closing, unmount } = usePresence(open);
  const listRef = useRef<HTMLDivElement | null>(null);
  const id = useId();
  const [position, setPosition] = useState<{
    left: number;
    top: number;
    maxHeight: number;
  } | null>(null);
  useLayoutEffect(() => {
    if (!mounted || !anchor) return;
    const measure = () => {
      const list = listRef.current;
      if (!list) return;
      const viewport = window.visualViewport;
      const leftEdge = (viewport?.offsetLeft ?? 0) + 8;
      const topEdge = (viewport?.offsetTop ?? 0) + 8;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const rect = anchor.getBoundingClientRect();
      const menuWidth = list.offsetWidth;
      const top = Math.max(topEdge, Math.min(rect.bottom + 6, topEdge + height - 60));
      setPosition({
        left: Math.max(
          leftEdge,
          Math.min(rect.left, leftEdge + width - menuWidth - 16),
        ),
        top,
        maxHeight: Math.max(44, topEdge + height - top - 16),
      });
    };
    measure();
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (listRef.current) observer?.observe(listRef.current);
    observer?.observe(anchor);
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('scroll', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('scroll', measure);
    };
  }, [mounted, anchor]);

  /*
   * Close on a press anywhere else, and on Escape.
   *
   * Pointerdown rather than click, so the menu is gone before whatever was
   * pressed reacts; a canvas gesture starting under an open menu that only
   * closes on click would run with the menu still painted over it.
   */
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const el = listRef.current;
      if (!el || !(e.target instanceof Node) || el.contains(e.target)) return;
      // A press on the button that OPENED this menu is left alone, so its
      // own onClick can toggle. Without this the two fight: the outside
      // handler closes on pointerdown and the click reopens a moment later,
      // and the menu appears stuck open.
      if (anchor?.contains(e.target)) {
        return;
      }
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    // Deferred a frame: the pointerdown that OPENED the menu would otherwise
    // be the one that closes it.
    const t = window.setTimeout(() => {
      document.addEventListener('pointerdown', onDown);
      document.addEventListener('keydown', onKey);
    }, 0);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, anchor]);

  /* Focus the first item on open and return focus to the opener on close,
     the same contract the dialogs keep. */
  const canFocus = mounted && (!anchor || position !== null);
  useEffect(() => {
    if (!open || !canFocus) return;
    const opener =
      anchor ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    // Captured now, not read in the cleanup: by the time cleanup runs the ref
    // may already point somewhere else, or nowhere.
    const list = listRef.current;
    list
      ?.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')
      ?.focus();
    return () => {
      const active = document.activeElement;
      if (!active || active === document.body || list?.contains(active)) {
        opener?.focus();
      }
    };
  }, [open, anchor, canFocus]);

  /** Arrow keys walk the list, which is what a menu role promises. */
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        anchor?.focus({ preventScroll: true });
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const buttons = Array.from(
        listRef.current?.querySelectorAll(
          '[role="menuitem"]:not([aria-disabled="true"])',
        ) ?? [],
      ) as HTMLElement[];
      if (buttons.length === 0) return;
      const i = buttons.indexOf(document.activeElement as HTMLElement);
      const next =
        e.key === 'Home'
          ? buttons[0]
          : e.key === 'End'
            ? buttons.at(-1)
            : e.key === 'ArrowDown'
              ? buttons[(i + 1 + buttons.length) % buttons.length]
              : buttons[(i - 1 + buttons.length) % buttons.length];
      next?.focus();
    },
    [onClose, anchor],
  );

  if (!mounted) return null;

  const menu = (
    <div
      ref={listRef}
      className={`mn${closing ? ' is-closing' : ''}`}
      role="menu"
      aria-label={label}
      aria-labelledby={label ? undefined : id}
      style={
        anchor
          ? {
              position: 'fixed',
              left: position?.left ?? 8,
              right: 'auto',
              top: position?.top ?? 8,
              maxWidth: 'calc(100vw - 16px)',
              maxHeight: position ? `${position.maxHeight}px` : 'calc(100dvh - 16px)',
              overflowY: 'auto',
              visibility: position ? 'visible' : 'hidden',
            }
          : undefined
      }
      onKeyDown={onKeyDown}
      onAnimationEnd={(e) => {
        if (closing && e.target === e.currentTarget) unmount();
      }}
    >
      {items.map((item) => {
        const Item = item.href ? 'a' : 'button';
        return (
          <Fragment key={item.label}>
            <Item
              type={item.href ? undefined : 'button'}
              href={item.href}
              target={item.external ? '_blank' : undefined}
              rel={item.external ? 'noopener noreferrer' : undefined}
              role="menuitem"
              className="mn-item"
              aria-current={item.current}
              aria-disabled={item.disabled || undefined}
              onClick={(e) => {
                if (item.href && (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey))
                  return;
                if (item.disabled) {
                  e.preventDefault();
                  return;
                }
                // Closed BEFORE the action runs, so a panel the action opens is
                // not competing with a menu still on screen.
                onClose();
                if (item.intercept) e.preventDefault();
                anchor?.focus({ preventScroll: true });
                item.onSelect();
              }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d={item.icon} />
              </svg>
              <span className="mn-label">{item.label}</span>
              {item.hint && (
                <kbd className="mn-hint" aria-hidden="true">
                  {item.hint}
                </kbd>
              )}
            </Item>
            {item.divider && <div className="mn-sep" role="separator" />}
          </Fragment>
        );
      })}
    </div>
  );
  return anchor ? createPortal(menu, document.body) : menu;
}
