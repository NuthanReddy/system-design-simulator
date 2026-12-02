import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { isCoarsePointer } from '../useCoarsePointer';
import { CloseButton } from './CloseButton';
import { trapTab } from './trapTab';
import './PickerDialog.css';

export function PickerDialog({
  open,
  mounted,
  closing,
  onExit,
  onClose,
  title,
  description,
  actions,
  query,
  onQueryChange,
  searchLabel,
  children,
  cardRef: suppliedCard,
  searchRef: suppliedSearch,
  titleId: suppliedTitleId,
  showSearch = true,
  className = '',
}: {
  open: boolean;
  mounted: boolean;
  closing: boolean;
  onExit: () => void;
  onClose: () => void;
  title: string;
  description: string;
  actions?: ReactNode;
  query: string;
  onQueryChange: (query: string) => void;
  searchLabel: string;
  children: ReactNode;
  cardRef?: RefObject<HTMLDivElement | null>;
  searchRef?: RefObject<HTMLInputElement | null>;
  titleId?: string;
  showSearch?: boolean;
  className?: string;
}) {
  const ownCard = useRef<HTMLDivElement>(null);
  const ownSearch = useRef<HTMLInputElement>(null);
  const cardRef = suppliedCard ?? ownCard;
  const searchRef = suppliedSearch ?? ownSearch;
  const generatedTitleId = useId();
  const titleId = suppliedTitleId || generatedTitleId;
  const showSearchRef = useRef(showSearch);
  useEffect(() => {
    showSearchRef.current = showSearch;
  }, [showSearch]);
  useEffect(() => {
    if (!open || !mounted) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const active = document.activeElement;
      if (
        active !== document.body &&
        active !== null &&
        !cardRef.current?.contains(active)
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [open, mounted, onClose, cardRef]);
  useEffect(() => {
    if (!open || !mounted) return;
    const opener =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const card = cardRef.current;
    if (isCoarsePointer()) card?.focus({ preventScroll: true });
    else if (showSearchRef.current) searchRef.current?.focus({ preventScroll: true });
    else card?.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      if (card?.contains(active) || active === document.body || active === null)
        if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, mounted, cardRef, searchRef]);
  if (!mounted) return null;
  return createPortal(
    <div
      className={`ex-root${closing ? ' is-closing' : ''}`}
      inert={closing || undefined}
    >
      <div className="ex-scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={cardRef}
        className={`ex-card ${className}`}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          } else trapTab(e, cardRef.current);
        }}
        onAnimationEnd={(e) => {
          if (closing && e.target === e.currentTarget) onExit();
        }}
      >
        <div className="ex-head">
          <div>
            <h2 id={titleId} className="ex-title">
              {title}
            </h2>
            <p className="ex-sub">{description}</p>
          </div>
          <CloseButton onClick={onClose} className="picker-close" />
          {actions && <div className="ex-head-actions">{actions}</div>}
        </div>
        {showSearch && (
          <input
            ref={searchRef}
            type="text"
            className="ex-search"
            placeholder={searchLabel}
            aria-label={searchLabel}
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
          />
        )}
        <div className="ex-scroll">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
