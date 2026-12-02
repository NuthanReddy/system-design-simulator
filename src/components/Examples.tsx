import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Incident } from '../sim/incidents';
import type { Preset } from '../sim/presets';
import type { Topology } from '../sim/types';
import { examplePlaybackName, retiredComponentNames } from '../sim/retired-components';
import { isCoarsePointer } from '../useCoarsePointer';
import {
  USE_CASE_DESIGNS,
  createUseCaseDesign,
  type UseCaseId,
} from '../content/useCaseDesigns';
import { eventExampleVariants } from '../content/exampleCatalog';
import {
  loadNativeExampleEntries,
  type NativeExampleEntry,
} from '../../learning/ui/shell/native-examples.js';
import { EventExampleDetails } from './EventExampleDetails';
import { usePresence } from './presence';
import { PickerDialog } from './PickerDialog';
import { KIND_NAME } from './nodeVisuals';
import './Examples.css';

export interface ExamplesProps {
  open: boolean;
  onClose: () => void;
  presets: readonly Preset[];
  activePresetId: string | null;
  onLoad: (preset: Preset) => void;
  onOpenPath?: () => void;
  incidents?: readonly Incident[];
  onOpenIncident?: (id: string) => void;
  selectedCase?: string | null;
  onSelectCase?: (id: UseCaseId | '') => void;
  onOpenWorkedExample?: (topology: Topology, title: string) => string | null;
  selectedPreset?: string | null;
  selectedVariant?: string | null;
  onSelectPreset?: (id: string, variant?: string) => void;
  /** Clear preview URL fields while keeping the Examples catalog open. */
  onBackToList?: () => void;
  onOpenNativeExample?: (
    entry: NativeExampleEntry,
    variantId: string,
  ) => Promise<string | null>;
}

type Selection =
  | { kind: 'preset'; id: string; variantId: string }
  | { kind: 'worked'; id: UseCaseId }
  | { kind: 'native'; entry: NativeExampleEntry; variantId: string };

function componentNames(topology: Topology) {
  return [...new Set(topology.nodes.map((node) => KIND_NAME[node.kind]))];
}

function ComponentChips({ topology }: { topology: Topology }) {
  return (
    <span className="ex-components" aria-label="Components">
      {componentNames(topology).map((name) => (
        <span key={name}>{name}</span>
      ))}
    </span>
  );
}

function TopologySummary({ topology }: { topology: Topology }) {
  const label = (id: string) =>
    topology.nodes.find((node) => node.id === id)?.label ?? id;
  return (
    <>
      <ComponentChips topology={topology} />
      <p>
        {topology.nodes.length} components · {topology.edges.length} connections
      </p>
      <details>
        <summary>Topology connections</summary>
        <ul>
          {topology.edges.map((edge) => (
            <li key={edge.id}>
              {label(edge.from)} → {label(edge.to)}
              {edge.control ? ' (control)' : ''}
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}

export function Examples({
  open,
  onClose,
  presets,
  activePresetId,
  onLoad,
  selectedCase = null,
  onSelectCase,
  onOpenWorkedExample,
  selectedPreset = null,
  selectedVariant = null,
  onSelectPreset,
  onBackToList,
  onOpenNativeExample,
}: ExamplesProps) {
  const { mounted, closing, unmount } = usePresence(open);
  const cardRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLElement>(null);
  const consentHintId = useId();
  const [query, setQuery] = useState('');
  const [section, setSection] = useState<'starters' | 'worked'>('starters');
  const [selection, setSelection] = useState<Selection | null>(null);
  const initializedPreview = useRef(false);
  const [variants, setVariants] = useState<Record<string, string>>({});
  const [nativeEntries, setNativeEntries] = useState<NativeExampleEntry[]>([]);
  const [nativeStatus, setNativeStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );
  const [nativeError, setNativeError] = useState('');
  const [consented, setConsented] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [nativePreview, setNativePreview] = useState<{
    topology: Topology | null;
    components: string[];
    connections: string[];
    nodeCount: number;
    why: string;
    compatibilityError: string | null;
    limitations: string[];
  } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const dismissedRoute = useRef<string | null>(null);
  const previousSelection = useRef<Selection | null>(null);
  const focusChosenPreview = useRef(false);

  useEffect(() => {
    if (!open) return;
    focusChosenPreview.current = false;
    dismissedRoute.current = null;
    setQuery('');
    setSelection(null);
    setSection('starters');
    setConsented(false);
    setStartError(null);
  }, [open]);
  useEffect(() => {
    setNativePreview(null);
    setPreviewError(null);
    if (!open || !consented || selection?.kind !== 'native') return;
    let cancelled = false;
    // The existing adapter builds an isolated free graph, not a saved attempt.
    Promise.all([
      import('../practice/native-practice-session'),
      import('../practice/primary-exercise'),
    ])
      .then(async ([sourceLoader, adapter]) => {
        const source = await sourceLoader.loadNativeWorkedGraph(
          selection.entry.caseId,
          selection.variantId,
        );
        let topology: Topology | null = null;
        let compatibilityError: string | null = null;
        let limitations: string[] = [];
        try {
          const imported = adapter.importExerciseGraph(
            source.graph,
            source.catalog,
            source.requirements,
            source.traffic,
          );
          topology = imported.topology;
          limitations = imported.limitations;
        } catch (error) {
          compatibilityError =
            error instanceof Error
              ? error.message
              : 'This source graph cannot be imported faithfully.';
        }
        const label = (id: string) =>
          source.graph.nodes.find((node) => node.id === id)?.label ?? id;
        if (!cancelled)
          setNativePreview({
            topology,
            why: source.why,
            compatibilityError,
            limitations,
            components: [
              ...new Set(
                source.graph.nodes.map(
                  (node) =>
                    source.catalog.elementById.get(node.type)?.name ?? node.type,
                ),
              ),
            ],
            connections: source.graph.edges.map(
              (edge) => `${label(edge.from)} → ${label(edge.to)}`,
            ),
            nodeCount: source.graph.nodes.length,
          });
      })
      .catch((error) => {
        if (!cancelled)
          setPreviewError(
            error instanceof Error
              ? error.message
              : 'The worked preview could not load.',
          );
      });
    return () => {
      cancelled = true;
    };
  }, [open, consented, selection]);
  useEffect(() => {
    if (!open) {
      initializedPreview.current = false;
      return;
    }
    const firstOpen = !initializedPreview.current;
    initializedPreview.current = true;
    const route = JSON.stringify([selectedCase, selectedPreset, selectedVariant]);
    if (dismissedRoute.current === route) return;
    dismissedRoute.current = null;
    if (selectedCase && USE_CASE_DESIGNS.some((entry) => entry.id === selectedCase)) {
      setSelection({ kind: 'worked', id: selectedCase as UseCaseId });
      setSection('worked');
    } else if (selectedPreset) {
      const preset = presets.find((entry) => entry.id === selectedPreset);
      if (preset) {
        const choices = eventExampleVariants(preset, presets).choices;
        setSelection({
          kind: 'preset',
          id: preset.id,
          variantId:
            choices.find((entry) => entry.id === selectedVariant)?.id ?? preset.id,
        });
        setVariants((current) => ({
          ...current,
          [preset.id]:
            choices.find((entry) => entry.id === selectedVariant)?.id ?? preset.id,
        }));
        setSection('starters');
      }
    } else if (firstOpen && window.innerWidth > 720) {
      const preset = presets.find((entry) => entry.id === activePresetId) ?? presets[0];
      if (preset)
        setSelection(
          (current) =>
            current ?? { kind: 'preset', id: preset.id, variantId: preset.id },
        );
    }
    setConsented(false);
    setStartError(null);
  }, [open, selectedCase, selectedPreset, selectedVariant, presets, activePresetId]);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setNativeStatus('loading');
    loadNativeExampleEntries(import.meta.env.BASE_URL)
      .then((entries) => {
        if (!cancelled) {
          setNativeEntries(entries);
          setNativeStatus('ready');
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setNativeError(
            error instanceof Error ? error.message : 'Worked designs could not load.',
          );
          setNativeStatus('error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !mounted) return;
    const previous = previousSelection.current;
    previousSelection.current = selection;
    const identity = (item: Selection | null) =>
      item?.kind === 'native'
        ? `native:${item.entry.id}`
        : item
          ? `${item.kind}:${item.id}`
          : '';
    if (selection && identity(selection) !== identity(previous)) {
      if (previewRef.current) previewRef.current.scrollTop = 0;
      if (focusChosenPreview.current)
        previewRef.current?.focus({ preventScroll: true });
    } else if (!selection && previous) {
      const target = isCoarsePointer()
        ? cardRef.current?.querySelector<HTMLButtonElement>('[aria-label="Close"]')
        : searchRef.current;
      (target ?? cardRef.current)?.focus({ preventScroll: true });
    }
  }, [selection, open, mounted]);

  if (!mounted) return null;
  const q = query.trim().toLowerCase();
  const matches = (...texts: string[]) => texts.join(' ').toLowerCase().includes(q);
  const shown = presets.filter((preset) =>
    matches(
      preset.name,
      preset.tagline,
      preset.description,
      ...componentNames(preset.topology),
      ...eventExampleVariants(preset, presets).choices.map((entry) => entry.name),
    ),
  );
  const worked = onOpenWorkedExample
    ? USE_CASE_DESIGNS.filter((entry) =>
        matches(
          entry.title,
          entry.problem,
          ...componentNames(createUseCaseDesign(entry.id).topology),
        ),
      )
    : [];
  const native = nativeEntries.filter((entry) =>
    matches(
      entry.title,
      entry.problem,
      ...entry.concepts,
      ...entry.variants.map((variant) => variant.name),
    ),
  );
  const topics = [
    ...new Set([
      ...worked.map((entry) => entry.title),
      ...native.map((entry) => entry.title),
    ]),
  ].sort((a, b) => a.localeCompare(b));
  const searching = q.length > 0;
  const showStarters = searching || section === 'starters';
  const showWorked = searching || section === 'worked';
  const workedCount = worked.length + native.length;
  const resultCount =
    (showStarters ? shown.length : 0) + (showWorked ? workedCount : 0);
  const preset =
    selection?.kind === 'preset'
      ? presets.find((entry) => entry.id === selection.id)
      : null;
  const chosen =
    selection?.kind === 'preset'
      ? presets.find((entry) => entry.id === selection.variantId)
      : null;
  const choose = (next: Selection) => {
    focusChosenPreview.current = true;
    dismissedRoute.current = null;
    setSelection(next);
    setConsented(false);
    setStartError(null);
    if (next.kind === 'preset') onSelectPreset?.(next.id, next.variantId);
    else if (next.kind === 'worked') onSelectCase?.(next.id);
  };
  const back = () => {
    dismissedRoute.current = JSON.stringify([
      selectedCase,
      selectedPreset,
      selectedVariant,
    ]);
    setSelection(null);
    setConsented(false);
    setStartError(null);
    onBackToList?.();
  };
  const start = async () => {
    if (!selection || starting) return;
    setStarting(true);
    setStartError(null);
    try {
      if (selection.kind === 'native') {
        if (!consented || !onOpenNativeExample) return;
        const error = await onOpenNativeExample(selection.entry, selection.variantId);
        if (error) {
          setStartError(error);
          return;
        }
      } else if (chosen) onLoad(chosen);
      onClose();
    } catch (error) {
      setStartError(
        error instanceof Error ? error.message : 'The design could not be opened.',
      );
    } finally {
      setStarting(false);
    }
  };
  return (
    <PickerDialog
      open={open}
      mounted={mounted}
      closing={closing}
      onExit={unmount}
      onClose={onClose}
      cardRef={cardRef}
      searchRef={searchRef}
      title="Examples"
      titleId="ex-title"
      description="Preview a blueprint. Start an editable, ungraded copy."
      query={query}
      onQueryChange={setQuery}
      searchLabel="Search examples"
      className={`ex-browser${selection ? ' has-selection' : ''}`}
    >
      <nav className="ex-collections" aria-label="Example collections">
        {(['starters', 'worked'] as const).map((collection) => (
          <button
            key={collection}
            type="button"
            className="btn"
            aria-pressed={section === collection}
            onClick={() => {
              setSection(collection);
              back();
            }}
          >
            {collection === 'starters' ? 'Starter architectures' : 'Worked solutions'}
          </button>
        ))}
      </nav>
      <div className="ex-browser-layout">
        <div className="ex-browser-list">
          <p className="ex-sub" role="status">
            {resultCount} results
            {searching && (
              <>
                {' '}
                · {shown.length} starter architectures · {workedCount} worked solutions
              </>
            )}
          </p>
          {showStarters && (
            <section
              className="ex-results-group"
              aria-labelledby="ex-starter-results-title"
            >
              <h3 id="ex-starter-results-title">
                Starter architectures · {shown.length}
              </h3>
              <ul className="ex-browser-rows">
                {shown.map((entry) => (
                  <li key={entry.id} data-preset={entry.id}>
                    <button
                      type="button"
                      className="ex-item"
                      aria-pressed={
                        selection?.kind === 'preset' && selection.id === entry.id
                      }
                      data-active={activePresetId === entry.id || undefined}
                      onClick={() =>
                        choose({
                          kind: 'preset',
                          id: entry.id,
                          variantId: variants[entry.id] ?? entry.id,
                        })
                      }
                    >
                      <span className="ex-item-name">{examplePlaybackName(entry)}</span>
                      <span className="ex-item-tagline">{entry.tagline}</span>
                      <ComponentChips topology={entry.topology} />
                    </button>
                  </li>
                ))}
              </ul>
              {searching && !shown.length && (
                <p className="ex-sub">No starter architectures match.</p>
              )}
            </section>
          )}
          {showWorked && (
            <section
              className="ex-results-group"
              aria-labelledby="ex-worked-results-title"
            >
              <h3 id="ex-worked-results-title">Worked solutions · {workedCount}</h3>
              {nativeStatus === 'loading' && (
                <p role="status">Loading imported worked designs…</p>
              )}
              {nativeStatus === 'error' && <p role="alert">{nativeError}</p>}
              {topics.map((topic) => (
                <section key={topic} className="ex-topic" aria-label={topic}>
                  <h4>{topic}</h4>
                  {worked
                    .filter((entry) => entry.title === topic)
                    .map((entry) => (
                      <button
                        key={`event:${entry.id}`}
                        type="button"
                        className="ex-item"
                        aria-pressed={
                          selection?.kind === 'worked' && selection.id === entry.id
                        }
                        onClick={() => choose({ kind: 'worked', id: entry.id })}
                      >
                        <span className="ex-item-name">
                          {entry.title} · Event blueprint
                        </span>
                        <ComponentChips
                          topology={createUseCaseDesign(entry.id).topology}
                        />
                      </button>
                    ))}
                  {native
                    .filter((entry) => entry.title === topic)
                    .map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        className="ex-item"
                        aria-label={`${entry.title} worked architectures`}
                        aria-pressed={
                          selection?.kind === 'native' &&
                          selection.entry.id === entry.id
                        }
                        onClick={() =>
                          choose({
                            kind: 'native',
                            entry,
                            variantId:
                              entry.variants.find((v) => v.id === selectedVariant)
                                ?.id ??
                              entry.variants[0]?.id ??
                              '',
                          })
                        }
                      >
                        <span className="ex-item-name">Worked architectures</span>
                        <span className="ex-item-tagline">
                          {entry.variants.length} named{' '}
                          {entry.variants.length === 1
                            ? 'implementation'
                            : 'implementations'}
                        </span>
                      </button>
                    ))}
                </section>
              ))}
            </section>
          )}
          {resultCount === 0 && (!showWorked || nativeStatus !== 'loading') && (
            <p className="ex-empty">No examples match “{query}”. Try cache or queue.</p>
          )}
        </div>
        <article
          ref={previewRef}
          tabIndex={-1}
          className="ex-selection"
          aria-label="Selected example"
        >
          {selection ? (
            <>
              <button
                type="button"
                className="btn ex-back"
                onClick={back}
                disabled={starting}
              >
                Back to examples
              </button>
              {selection.kind === 'worked' && onOpenWorkedExample ? (
                <EventExampleDetails
                  key={selection.id}
                  selectedId={selection.id}
                  onOpen={onOpenWorkedExample}
                />
              ) : (
                <>
                  <h3>
                    {chosen
                      ? examplePlaybackName(chosen)
                      : selection.kind === 'native'
                        ? selection.entry.title
                        : ''}
                  </h3>
                  <p>
                    {chosen?.description ??
                      (selection.kind === 'native' ? selection.entry.problem : '')}
                  </p>
                  {preset && selection.kind === 'preset' && (
                    <>
                      <label className="ex-variant-label">
                        Variant for {preset.name}
                        <select
                          value={selection.variantId}
                          onChange={(event) => {
                            const variantId = event.target.value;
                            setSelection({ ...selection, variantId });
                            setVariants((current) => ({
                              ...current,
                              [selection.id]: variantId,
                            }));
                            setStartError(null);
                            onSelectPreset?.(selection.id, variantId);
                          }}
                        >
                          {eventExampleVariants(preset, presets).choices.map(
                            (entry) => (
                              <option key={entry.id} value={entry.id}>
                                {examplePlaybackName(entry)}
                              </option>
                            ),
                          )}
                        </select>
                      </label>
                      {chosen && (
                        <>
                          <TopologySummary topology={chosen.topology} />
                          <p>{eventExampleVariants(preset, presets).question}</p>
                          {retiredComponentNames(chosen.topology).length > 0 && (
                            <p>
                              Legacy playback:{' '}
                              {retiredComponentNames(chosen.topology).join(', ')}.
                              Retired components cannot be newly placed.
                            </p>
                          )}
                        </>
                      )}
                    </>
                  )}
                  {selection.kind === 'native' && (
                    <>
                      <label className="ex-variant-label">
                        Worked variant
                        <select
                          value={selection.variantId}
                          onChange={(event) => {
                            setSelection({
                              ...selection,
                              variantId: event.target.value,
                            });
                            setConsented(false);
                            setStartError(null);
                          }}
                        >
                          {selection.entry.variants.map((entry) => (
                            <option key={entry.id} value={entry.id}>
                              {entry.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <p>
                        Worked example. Authored targets are not a live Simulator grade.
                        Fixed-day curves and business SLOs are not reproduced in the
                        editable Simulator copy.
                      </p>
                      <p>{selection.entry.limitations}</p>
                      <label className="ex-reveal-consent">
                        <input
                          type="checkbox"
                          checked={consented}
                          aria-describedby={!consented ? consentHintId : undefined}
                          onChange={(event) => setConsented(event.target.checked)}
                        />
                        Reveal worked architecture for a personal free copy
                      </label>
                      {consented &&
                        (nativePreview ? (
                          <>
                            {nativePreview.topology ? (
                              <TopologySummary topology={nativePreview.topology} />
                            ) : (
                              <>
                                <p>
                                  Source worked topology · {nativePreview.nodeCount}{' '}
                                  components · {nativePreview.connections.length}{' '}
                                  connections
                                </p>
                                <span className="ex-components" aria-label="Components">
                                  {nativePreview.components.map((name) => (
                                    <span key={name}>{name}</span>
                                  ))}
                                </span>
                                <details>
                                  <summary>Topology connections</summary>
                                  <ul>
                                    {nativePreview.connections.map(
                                      (connection, index) => (
                                        <li key={index}>{connection}</li>
                                      ),
                                    )}
                                  </ul>
                                </details>
                              </>
                            )}
                            {nativePreview.compatibilityError && (
                              <p role="alert">{nativePreview.compatibilityError}</p>
                            )}
                            {nativePreview.limitations.length > 0 && (
                              <details>
                                <summary>Simulator model limits</summary>
                                <ul>
                                  {nativePreview.limitations.map((limitation) => (
                                    <li key={limitation}>{limitation}</li>
                                  ))}
                                </ul>
                              </details>
                            )}
                            {nativePreview.why && (
                              <p>
                                <strong>Design choice:</strong> {nativePreview.why}
                              </p>
                            )}
                          </>
                        ) : previewError ? (
                          <p role="alert">{previewError}</p>
                        ) : (
                          <p role="status">Loading worked topology preview…</p>
                        ))}
                    </>
                  )}
                  <h4>Next steps</h4>
                  <p>
                    Start paused, inspect connections and component settings, then run
                    when ready. Edit your own ungraded copy; no practice attempt is
                    changed.
                  </p>
                  <div className="ex-start-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={start}
                      disabled={
                        starting ||
                        (selection.kind === 'native' &&
                          (!consented || !onOpenNativeExample || !selection.variantId))
                      }
                    >
                      {starting ? 'Opening…' : 'Start in Simulator'}
                    </button>
                    {selection.kind === 'native' && !consented && (
                      <p id={consentHintId} className="ex-reveal-hint">
                        Confirm &quot;Reveal worked architecture&quot; above to preview
                        and enable Start in Simulator.
                      </p>
                    )}
                    {startError && <p role="alert">{startError}</p>}
                  </div>
                </>
              )}
            </>
          ) : (
            <>
              <h3>Preview an architecture</h3>
              <p>
                Select a row to inspect its topology or named implementations. Only
                Start in Simulator replaces your canvas.
              </p>
            </>
          )}
        </article>
      </div>
    </PickerDialog>
  );
}
