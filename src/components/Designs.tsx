import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePresence } from './presence';
import {
  MAX_NAME,
  MAX_SAVED,
  deleteDesign,
  listDesigns,
  renameDesign,
  savedAgo,
} from '../savedDesigns';
import type { SavedSummary } from '../savedDesigns';
import './Designs.css';
import { CloseButton } from './CloseButton';
import { trapTab } from './trapTab';

/* ==========================================================================
   Your designs.

   WHY IT EXISTS. The session autosaves, so work survives a reload, and a
   file export keeps a design forever. Neither lets a student hold two ideas
   at once, which is exactly what they do: build something, wonder what a
   cache would change, and want both afterwards.

   A dialog rather than a rail: this is consulted between actions, like the
   examples gallery it sits beside in the menu, and it should not take
   permanent room from the canvas to do it.
   ========================================================================== */

export interface DesignsProps {
  open: boolean;
  onClose: () => void;
  /** Load a saved design onto the canvas. */
  onOpen: (id: string) => void;
  /** Save what is on the canvas now, under this name. */
  onSave: (name: string) => void;
  /** Suggested name for a new save, usually the loaded example's. */
  suggestedName?: string;
  /** False while the canvas has nothing on it: an empty save is a blank row. */
  canSave?: boolean;
  /** Open a design file. Omitted, the button is not shown. */
  onOpenFile?: () => void;
  /** Parent owns preservation, cancellation and paused blank replacement. */
  onNewBlank?: () => void;
}

export function Designs({
  open,
  onClose,
  onOpen,
  onSave,
  suggestedName = '',
  canSave = true,
  onOpenFile,
  onNewBlank,
}: DesignsProps) {
  const { mounted, closing, unmount } = usePresence(open);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [items, setItems] = useState<SavedSummary[]>([]);
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const focusAfterUpdate = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = focusAfterUpdate.current;
    if (id === null) return;
    focusAfterUpdate.current = null;
    const row = [
      ...(cardRef.current?.querySelectorAll<HTMLElement>('[data-design-id]') ?? []),
    ].find((element) => element.dataset.designId === id);
    (
      row?.querySelector<HTMLButtonElement>('.dz-open') ??
      cardRef.current?.querySelector<HTMLButtonElement>('.dz-save button')
    )?.focus({ preventScroll: true });
  }, [items, renaming, deleting]);

  /* Read the shelf on open, not on mount: another tab may have saved
     something since, and this is the moment the reader is looking. */
  const refresh = useCallback(() => setItems(listDesigns()), []);
  useEffect(() => {
    if (!open) return;
    refresh();
    setName(suggestedName);
    setError(null);
    setRenaming(null);
    setDeleting(null);
  }, [open, refresh, suggestedName]);

  useEffect(() => {
    if (!open) return;
    const opener =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const card = cardRef.current;
    card?.focus();
    return () => {
      const active = document.activeElement;
      if (!active || active === document.body || card?.contains(active)) {
        opener?.focus();
      }
    };
  }, [open, mounted]);

  const doSave = useCallback(() => {
    if (!canSave) return;
    const clean = name.trim();
    if (!clean) {
      setError('Give the design a name first.');
      return;
    }
    try {
      onSave(clean);
      setError(null);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'The design could not be saved.',
      );
      return;
    }
    // Deferred a tick so the shell's write has landed before it is read
    // back; reading synchronously would show the list as it was.
    setTimeout(refresh, 0);
  }, [canSave, name, onSave, refresh]);

  if (!mounted) return null;

  return createPortal(
    <div
      className={`dz-root${closing ? ' is-closing' : ''}`}
      inert={closing || undefined}
    >
      <div className="dz-scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={cardRef}
        className="dz-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dz-title"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
            return;
          }
          trapTab(e, cardRef.current);
        }}
        onAnimationEnd={(e) => {
          if (closing && e.target === e.currentTarget) unmount();
        }}
      >
        <div className="dz-head">
          <h2 id="dz-title" className="dz-title">
            Your designs
          </h2>
          <CloseButton onClick={onClose} />
        </div>

        <div className="dz-content">
          <div className="dz-save">
            <input
              className="dz-name"
              type="text"
              value={name}
              maxLength={MAX_NAME}
              placeholder="Name this design"
              aria-label="Design name"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter') {
                  e.stopPropagation();
                  e.preventDefault();
                  doSave();
                }
              }}
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={doSave}
              // aria-disabled, not disabled: the button keeps its focus stop, so
              // a keyboard or screen reader user still hears the hint. doSave
              // ignores the press.
              aria-disabled={canSave ? undefined : true}
              aria-describedby={canSave ? undefined : 'dz-save-hint'}
            >
              Save current design
            </button>
            {onOpenFile && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  // The picker opens first, while the press still counts as a
                  // user gesture; closing the dialog cannot take that away.
                  onOpenFile();
                  onClose();
                }}
              >
                Open design file
              </button>
            )}
            {onNewBlank && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onNewBlank}
              >
                New blank design
              </button>
            )}
          </div>
          {!canSave && (
            <p id="dz-save-hint" className="dz-hint">
              Add something to the canvas first.
            </p>
          )}

          {error && (
            <p className="dz-error" role="alert">
              {error}
            </p>
          )}

          <div className="dz-body">
            {items.length === 0 ? (
              <p className="dz-empty">
                Nothing saved yet. Name what is on the canvas and press Save current
                design, and it will wait here for you.
              </p>
            ) : (
              <ul className="dz-list">
                {items.map((d) => (
                  <li key={d.id} className="dz-item" data-design-id={d.id}>
                    {renaming === d.id ? (
                      <input
                        className="dz-name dz-rename"
                        type="text"
                        defaultValue={d.name}
                        maxLength={MAX_NAME}
                        aria-label={`Rename ${d.name}`}
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                          if (e.key === 'Escape') {
                            e.stopPropagation();
                            e.preventDefault();
                            focusAfterUpdate.current = d.id;
                            setRenaming(null);
                          } else if (e.key === 'Enter') {
                            e.stopPropagation();
                            e.preventDefault();
                            if (!renameDesign(d.id, e.currentTarget.value)) {
                              setError('That name is already taken.');
                            } else {
                              setError(null);
                            }
                            focusAfterUpdate.current = d.id;
                            setRenaming(null);
                            refresh();
                          }
                        }}
                        onBlur={() => setRenaming(null)}
                      />
                    ) : (
                      <button
                        type="button"
                        className="dz-open"
                        onClick={() => {
                          onOpen(d.id);
                          onClose();
                        }}
                      >
                        <span className="dz-item-name">{d.name}</span>
                        <span className="dz-item-meta">
                          {d.nodeCount} component{d.nodeCount === 1 ? '' : 's'} ·{' '}
                          {savedAgo(d.savedAt)}
                        </span>
                      </button>
                    )}

                    <div className="dz-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setDeleting(null);
                          setRenaming(d.id);
                        }}
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm dz-delete"
                        onClick={() => {
                          setRenaming(null);
                          setDeleting(d.id);
                        }}
                      >
                        Delete
                      </button>
                    </div>
                    {deleting === d.id && (
                      <div
                        className="dz-confirm"
                        role="group"
                        aria-label={`Delete ${d.name}?`}
                      >
                        <p>
                          Delete “{d.name}” from this browser? Your current canvas is
                          unchanged.
                        </p>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            try {
                              deleteDesign(d.id);
                              if (listDesigns().some((entry) => entry.id === d.id)) {
                                setError(
                                  'The design could not be deleted. Browser storage may be unavailable.',
                                );
                                return;
                              }
                              const index = items.findIndex(
                                (entry) => entry.id === d.id,
                              );
                              focusAfterUpdate.current =
                                items[index + 1]?.id ?? items[index - 1]?.id ?? '';
                              setDeleting(null);
                              setError(null);
                              refresh();
                            } catch (error) {
                              setError(
                                error instanceof Error
                                  ? error.message
                                  : 'The design could not be deleted.',
                              );
                            }
                          }}
                        >
                          Confirm delete
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            focusAfterUpdate.current = d.id;
                            setDeleting(null);
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <footer className="dz-foot">
          {/* Said plainly, because "saved" invites the assumption that it
              went somewhere. Nothing here leaves the machine, so clearing
              site data takes these with it and another browser will not see
              them. A file is the way to move one. */}
          Saved in this browser only, on this computer. Nothing is uploaded. Clearing
          your browser data will remove them. {items.length} of {MAX_SAVED} used. To
          keep a design somewhere safer, download a design file from Share.
        </footer>
      </div>
    </div>,
    document.body,
  );
}
