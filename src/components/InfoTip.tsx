import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp } from 'lucide-react';

interface PopPosition {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

const VIEWPORT_PAD = 8;
const TRIGGER_GAP = 6;
const MAX_POP_WIDTH = 280;
const MAX_POP_HEIGHT = 280;

/**
 * Compact `?` info button with a portal-rendered, viewport-clamped popover.
 * Flips above the trigger when space below is tight (including above mobile
 * bottom navigation), scrolls when content exceeds available height, and
 * swallows Escape in capture phase so closing it never deselects the canvas.
 */
export function InfoTip({
  id: explicitId,
  label,
  text,
}: {
  id?: string;
  label: string;
  text: string;
}) {
  const generatedId = useId();
  const descId = explicitId ?? generatedId;
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopPosition | null>(null);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    const btn = btnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Respect the mobile bottom navigation bar ("Build / Inspect / Charts") when visible.
    const tabbar = document.querySelector<HTMLElement>('.app-tabbar');
    const barRect = tabbar ? tabbar.getBoundingClientRect() : null;
    const safeBottom =
      barRect && barRect.height > 0 && barRect.top > vh * 0.5 && barRect.top < vh
        ? Math.min(vh - 12, barRect.top - VIEWPORT_PAD)
        : vh - 12;

    const width = Math.min(MAX_POP_WIDTH, Math.max(160, vw - VIEWPORT_PAD * 2));
    const left = Math.max(
      VIEWPORT_PAD,
      Math.min(rect.right - width, vw - VIEWPORT_PAD - width),
    );

    const spaceBelow = Math.max(0, safeBottom - (rect.bottom + TRIGGER_GAP));
    const spaceAbove = Math.max(0, rect.top - TRIGGER_GAP - VIEWPORT_PAD);
    const naturalHeight = popRef.current?.scrollHeight || 160;

    if (spaceBelow >= Math.min(naturalHeight, 160) || spaceBelow >= spaceAbove) {
      const top = Math.max(VIEWPORT_PAD, rect.bottom + TRIGGER_GAP);
      const maxHeight = Math.min(MAX_POP_HEIGHT, Math.max(64, safeBottom - top));
      setPos({ top, left, width, maxHeight });
    } else {
      const anchorBottom = Math.max(
        VIEWPORT_PAD + 64,
        Math.min(safeBottom, rect.top - TRIGGER_GAP),
      );
      const maxHeight = Math.min(
        MAX_POP_HEIGHT,
        Math.max(64, anchorBottom - VIEWPORT_PAD),
      );
      setPos({ bottom: vh - anchorBottom, left, width, maxHeight });
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const raf = window.requestAnimationFrame(place);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place, text]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        (target && wrapRef.current?.contains(target)) ||
        (target && popRef.current?.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      setOpen(false);
      btnRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  return (
    <span ref={wrapRef} className={open ? 'ins-more is-open' : 'ins-more'}>
      <button
        ref={btnRef}
        type="button"
        className="ins-more-btn"
        aria-label={label}
        aria-describedby={descId}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <CircleHelp size={14} strokeWidth={2} aria-hidden="true" />
      </button>
      <span id={descId} className="sr-only">
        {text}
      </span>
      {open &&
        createPortal(
          <div
            ref={popRef}
            role="tooltip"
            className="ins-more-portal"
            style={
              pos
                ? {
                    ...(pos.top !== undefined ? { top: `${pos.top}px` } : {}),
                    ...(pos.bottom !== undefined ? { bottom: `${pos.bottom}px` } : {}),
                    left: `${pos.left}px`,
                    width: `${pos.width}px`,
                    maxHeight: `${pos.maxHeight}px`,
                  }
                : { visibility: 'hidden', top: 0, left: 0 }
            }
          >
            {text}
          </div>,
          document.body,
        )}
    </span>
  );
}
