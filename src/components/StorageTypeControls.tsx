import { useState } from 'react';
import type { SimNode } from '../sim/types';
import { PaletteGlyph } from './Palette';
import { STORAGE_TYPES, type StorageKind } from './storageType';

export function StorageTypeControls({
  node,
  onChangeKind,
}: {
  node: SimNode;
  onChangeKind: (id: string, kind: StorageKind) => boolean;
}) {
  const [pending, setPending] = useState<StorageKind | null>(null);
  const [error, setError] = useState('');
  const nextLabel = STORAGE_TYPES.find(([kind]) => kind === pending)?.[1];
  const selectedLabel = STORAGE_TYPES.find(([kind]) => kind === node.kind)?.[1];
  return (
    <fieldset className="ins-storage">
      <legend>Storage type · {selectedLabel}</legend>
      <div className="ins-storage-options">
        {STORAGE_TYPES.map(([kind, label]) => (
          <button
            key={kind}
            type="button"
            aria-label={label}
            aria-pressed={node.kind === kind}
            onClick={() => {
              setError('');
              setPending(kind === node.kind ? null : kind);
            }}
          >
            <PaletteGlyph kind={kind} />
            <span className="ins-storage-option-label" aria-hidden="true">
              {label}
            </span>
          </button>
        ))}
      </div>
      {pending && (
        <div className="ins-storage-confirm">
          <p>
            Change to {nextLabel}? Storage settings, including performance and
            correctness options, reset to this type’s defaults. Name, position,
            placement and connections stay unchanged. Existing connections keep their
            operations; the new storage model may not support the same correctness
            guarantees. Undo restores the previous settings.
          </p>
          <button
            type="button"
            onClick={() => {
              if (onChangeKind(node.id, pending)) setPending(null);
              else
                setError(
                  'Cannot change this storage type without losing incompatible policies or autoscaler support. Nothing was changed. Keep the current type or explicitly edit its control relationships first.',
                );
            }}
          >
            Apply {nextLabel} defaults
          </button>
          <button type="button" onClick={() => setPending(null)}>
            Keep current storage
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
