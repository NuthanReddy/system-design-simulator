import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  getNativeDaily,
  getUnifiedCatalog,
  practiceBrief,
  type UnifiedLearnItem,
} from '../learn/unified-catalog';
import { readExerciseAttempt } from '../practice/primary-exercise';
import { LearnItemPreview } from './LearnItemPreview';
import { PickerDialog } from './PickerDialog';
import { usePresence } from './presence';
import './PracticeLibrary.css';

export type PracticeCollection = 'challenges' | 'scenarios' | 'diagnostics';
export interface PracticeLocation {
  collection: PracticeCollection;
  view: 'library';
  query: string;
  itemId?: string;
  kind?: string;
  scenarioId?: string;
  attemptId?: string;
}
export interface PracticeLibraryProps {
  active: boolean;
  onReturn: () => void;
  onNavigate?: (location: PracticeLocation) => void;
  initialCollection?: PracticeCollection;
  initialQuery?: string;
  initialItemId?: string;
  initialScenarioId?: string;
  initialAttemptId?: string;
  onOpenItem?: (item: UnifiedLearnItem) => void;
  onLaunchNative?: (scenarioId: string, attemptId?: string) => void;
  onLaunchNativeDaily?: (date: string, attemptId?: string) => void;
  onLaunchDiagnostic?: (lessonId: string, attemptId?: string) => void;
}
const collections: readonly [PracticeCollection, string][] = [
  ['challenges', 'Challenges'],
  ['scenarios', 'Scenarios'],
  ['diagnostics', 'Diagnostics'],
];
const PAGE_SIZE = 25;
const belongs = (item: UnifiedLearnItem, collection: PracticeCollection) =>
  collection === 'challenges'
    ? item.kind === 'challenge'
    : collection === 'scenarios'
      ? item.kind === 'practice' || item.kind === 'daily'
      : item.kind === 'diagnostic';
const searchable = (item: UnifiedLearnItem, query: string) =>
  [item.title, item.summary, ...item.topics]
    .join(' ')
    .toLowerCase()
    .includes(query.trim().toLowerCase());
function exerciseFor(item: UnifiedLearnItem) {
  if (item.kind !== 'practice' && item.kind !== 'daily') return null;
  try {
    return readExerciseAttempt({
      scenarioId: practiceBrief(item).scenario?.id || item.action.id,
      ...(item.kind === 'daily' ? { dailyDate: item.id.slice(6) } : {}),
    });
  } catch {
    return null;
  }
}
function attemptLabel(item: UnifiedLearnItem) {
  const exercise = exerciseFor(item);
  if (exercise)
    return exercise.completion
      ? 'Saved exercise · investigation complete'
      : 'Saved Simulator exercise';
  if (item.kind === 'practice' || item.kind === 'daily')
    return item.progressLabel === 'Not attempted'
      ? 'Not attempted'
      : `Historical native result · ${item.progressLabel}`;
  return item.progressLabel;
}

export function PracticeLibrary({
  active,
  onReturn,
  onNavigate,
  initialCollection = 'challenges',
  initialQuery = '',
  initialItemId,
  initialScenarioId,
  initialAttemptId,
  onOpenItem,
  onLaunchNative,
  onLaunchNativeDaily,
  onLaunchDiagnostic,
}: PracticeLibraryProps) {
  const presence = usePresence(active);
  const [collection, setCollection] = useState(initialCollection);
  const [query, setQuery] = useState(initialQuery);
  const [selectedId, setSelectedId] = useState(
    initialItemId || (initialScenarioId ? `practice:${initialScenarioId}` : ''),
  );
  const [difficulty, setDifficulty] = useState('');
  const [attemptFilter, setAttemptFilter] = useState('');
  const [page, setPage] = useState(0);
  const [detailOpen, setDetailOpen] = useState(!!initialItemId || !!initialScenarioId);
  const [version, refresh] = useState(0);
  const detailRef = useRef<HTMLDivElement>(null);
  const queueRef = useRef<HTMLElement>(null);
  const today = getNativeDaily().date;
  const archivedDate =
    selectedId.startsWith('daily:') &&
    /^\d{4}-\d{2}-\d{2}$/.test(selectedId.slice(6)) &&
    selectedId.slice(6) < today
      ? selectedId.slice(6)
      : undefined;
  const catalog = useMemo(() => {
    const items = getUnifiedCatalog();
    if (archivedDate) {
      const archived = getUnifiedCatalog(undefined, archivedDate).find(
        (item) => item.kind === 'daily',
      );
      if (archived) items.push(archived);
    }
    return items;
  }, [active, version, archivedDate]);
  const items = catalog.filter((item) => belongs(item, collection));
  const levels = [
    ...new Set(
      items
        .filter((item) => item.kind !== 'daily')
        .map(
          (item) =>
            item.difficulty ||
            (practiceBrief(item).challenge
              ? `Tier ${practiceBrief(item).challenge!.tier || 1}`
              : ''),
        ),
    ),
  ].filter(Boolean);
  const filtered = items.filter(
    (item) =>
      searchable(item, query) &&
      (!difficulty ||
        item.difficulty === difficulty ||
        `Tier ${practiceBrief(item).challenge?.tier || 1}` === difficulty) &&
      (!attemptFilter ||
        (attemptFilter === 'saved'
          ? !!exerciseFor(item) ||
            !!item.attemptId ||
            item.progressLabel === 'Saved primary attempt'
          : attemptFilter === 'passed'
            ? item.kind === 'challenge' && item.progressLabel === 'Passed current brief'
            : item.progressLabel === 'Not attempted' &&
              !exerciseFor(item) &&
              !item.attemptId)),
  );
  const selected =
    items.find((item) => item.id === selectedId) ||
    (!selectedId ? filtered[0] : undefined);
  const dailyRows = filtered.filter((item) => item.kind === 'daily');
  const queue = filtered.filter((item) => item.kind !== 'daily');
  const pageSize = filtered.length > 50 ? PAGE_SIZE : Math.max(1, queue.length);
  const pageCount = Math.max(1, Math.ceil(queue.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const windowRows = queue.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const selectedQueueItem = queue.find((item) => item.id === selected?.id);
  const rows =
    selectedQueueItem && !windowRows.some((item) => item.id === selectedQueueItem.id)
      ? [selectedQueueItem, ...windowRows]
      : windowRows;
  const rowFocusId = rows.some((item) => item.id === selected?.id)
    ? selected?.id
    : rows[0]?.id;
  const previousLocation = useRef('');
  useLayoutEffect(() => {
    const id =
      initialItemId || (initialScenarioId ? `practice:${initialScenarioId}` : '');
    const location = JSON.stringify([
      initialCollection,
      initialQuery,
      id,
      initialAttemptId,
    ]);
    if (location === previousLocation.current) return;
    previousLocation.current = location;
    setCollection(initialCollection);
    setQuery(initialQuery);
    setSelectedId(id);
    setDetailOpen(!!id);
    setDifficulty('');
    setAttemptFilter('');
    const all = getUnifiedCatalog().filter(
      (item) =>
        belongs(item, initialCollection) &&
        item.kind !== 'daily' &&
        searchable(item, initialQuery),
    );
    setPage(
      Math.max(0, Math.floor(all.findIndex((item) => item.id === id) / PAGE_SIZE)),
    );
  }, [
    initialCollection,
    initialQuery,
    initialItemId,
    initialScenarioId,
    initialAttemptId,
  ]);
  useEffect(() => {
    const changed = () => refresh((value) => value + 1);
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, []);
  const navigate = (
    item?: UnifiedLearnItem,
    attemptId?: string,
    nextQuery = query,
    nextCollection = collection,
  ) => {
    previousLocation.current = JSON.stringify([
      nextCollection,
      nextQuery,
      item?.id || '',
      attemptId,
    ]);
    onNavigate?.({
      view: 'library',
      collection: nextCollection,
      query: nextQuery,
      ...(item
        ? {
            itemId: item.id,
            kind: item.kind,
            ...(item.kind === 'practice' ? { scenarioId: item.action.id } : {}),
          }
        : {}),
      ...(attemptId ? { attemptId } : {}),
    });
  };
  const select = (item: UnifiedLearnItem, focusDetail = true) => {
    setSelectedId(item.id);
    setDetailOpen(focusDetail);
    navigate(item);
    if (focusDetail)
      requestAnimationFrame(() => {
        detailRef.current?.scrollTo?.({ top: 0 });
        detailRef.current?.focus();
      });
  };
  const search = (value: string) => {
    setQuery(value);
    setSelectedId('');
    setPage(0);
    setDetailOpen(false);
    navigate(undefined, undefined, value);
  };
  const changeCollection = (value: PracticeCollection) => {
    setCollection(value);
    setSelectedId('');
    setQuery('');
    setDifficulty('');
    setAttemptFilter('');
    setPage(0);
    setDetailOpen(false);
    navigate(undefined, undefined, '', value);
  };
  const renderRow = (item: UnifiedLearnItem) => {
    const brief = practiceBrief(item);
    const daily = item.kind === 'daily';
    return (
      <li key={item.id}>
        <button
          type="button"
          data-practice-item={item.id}
          tabIndex={daily || rowFocusId === item.id ? 0 : -1}
          aria-current={selected?.id === item.id ? 'true' : undefined}
          onClick={() => select(item)}
        >
          <span className="practice-row-title">{item.title}</span>
          <span className="practice-row-meta">
            {daily
              ? `${item.id.slice(6)} · ${item.id.slice(6) < today ? 'Archived daily scenario' : 'Current daily scenario'}`
              : item.kind === 'challenge'
                ? `Tier ${brief.challenge?.tier || 1} · Graded run`
                : item.kind === 'diagnostic'
                  ? 'Knowledge check · not a simulation grade'
                  : `${item.difficulty} · Guided design`}
          </span>
          <span className="practice-row-status">{attemptLabel(item)}</span>
          {brief.goals.length > 0 && (
            <span className="practice-row-goals" aria-label={brief.scope}>
              <small>{brief.scope}</small>
              {brief.goals.slice(0, 2).map((goal) => (
                <span key={goal}>{goal}</span>
              ))}
            </span>
          )}
        </button>
      </li>
    );
  };
  return (
    <PickerDialog
      open={active}
      mounted={presence.mounted}
      closing={presence.closing}
      onExit={presence.unmount}
      onClose={onReturn}
      title="Practice"
      description="Work toward a goal and check your result."
      query={query}
      onQueryChange={search}
      searchLabel="Search practice briefs"
      showSearch={false}
      className="practice-picker"
    >
      <section
        className="practice-library"
        data-detail={detailOpen || undefined}
        aria-label="Practice library"
      >
        <nav
          className="practice-collections"
          role="tablist"
          aria-label="Practice collections"
          onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            const index = collections.findIndex(([key]) => key === collection);
            const next =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? collections.length - 1
                  : (index +
                      (event.key === 'ArrowRight' ? 1 : -1) +
                      collections.length) %
                    collections.length;
            event.preventDefault();
            changeCollection(collections[next][0]);
            event.currentTarget
              .querySelectorAll<HTMLButtonElement>('button')
              [next].focus();
          }}
        >
          {collections.map(([key, title]) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`practice-tab-${key}`}
              aria-controls="practice-library-panel"
              aria-selected={key === collection}
              tabIndex={key === collection ? 0 : -1}
              data-secondary={key === 'diagnostics' || undefined}
              onClick={() => changeCollection(key)}
            >
              {title}
            </button>
          ))}
        </nav>
        <label className="practice-mobile-collection">
          Collection
          <select
            aria-label="Practice collection"
            value={collection}
            onChange={(event) =>
              changeCollection(event.target.value as PracticeCollection)
            }
          >
            {collections.map(([key, title]) => (
              <option key={key} value={key}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <div
          className="practice-layout"
          id="practice-library-panel"
          role="tabpanel"
          aria-labelledby={`practice-tab-${collection}`}
        >
          <div className="practice-browse">
            <div className="practice-filters">
              <label htmlFor="practice-query">Find a brief</label>
              <input
                id="practice-query"
                type="search"
                value={query}
                placeholder="Search this collection"
                onChange={(event) => search(event.target.value)}
              />
              <div className="practice-filter-options">
                {levels.length > 0 && (
                  <label>
                    {collection === 'challenges' ? 'Tier' : 'Difficulty'}
                    <select
                      value={difficulty}
                      onChange={(event) => {
                        setDifficulty(event.target.value);
                        setSelectedId('');
                        setPage(0);
                        setDetailOpen(false);
                      }}
                    >
                      <option value="">All</option>
                      {levels.map((level) => (
                        <option key={level}>{level}</option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Attempt
                  <select
                    value={attemptFilter}
                    onChange={(event) => {
                      setAttemptFilter(event.target.value);
                      setSelectedId('');
                      setPage(0);
                      setDetailOpen(false);
                    }}
                  >
                    <option value="">All</option>
                    <option value="new">Not attempted</option>
                    <option value="saved">Saved</option>
                    {collection === 'challenges' && (
                      <option value="passed">Passed current brief</option>
                    )}
                  </select>
                </label>
              </div>
              <p role="status">
                {queue.length}{' '}
                {collection === 'challenges'
                  ? 'graded challenges'
                  : collection === 'scenarios'
                    ? 'guided scenarios'
                    : 'knowledge checks'}
                {query && ` matching “${query}”`}
                {dailyRows.length > 0 &&
                  ` · ${dailyRows.length} daily ${dailyRows.length === 1 ? 'row' : 'rows'}`}
              </p>
              {collection === 'diagnostics' && (
                <p>Knowledge checks · not a simulation grade</p>
              )}
            </div>
            <nav
              ref={queueRef}
              className="practice-queue"
              aria-label="Practice briefs"
              onKeyDown={(event) => {
                if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key))
                  return;
                const id = (event.target as HTMLElement).closest<HTMLButtonElement>(
                  '[data-practice-item]',
                )?.dataset.practiceItem;
                const index = queue.findIndex((item) => item.id === id);
                if (index < 0) return;
                event.preventDefault();
                const next =
                  event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? queue.length - 1
                      : Math.max(
                          0,
                          Math.min(
                            queue.length - 1,
                            index + (event.key === 'ArrowDown' ? 1 : -1),
                          ),
                        );
                setPage(Math.floor(next / pageSize));
                select(queue[next], false);
                requestAnimationFrame(() =>
                  queueRef.current
                    ?.querySelector<HTMLButtonElement>(
                      `[data-practice-item="${queue[next].id}"]`,
                    )
                    ?.focus(),
                );
              }}
            >
              {dailyRows.length > 0 && (
                <section className="practice-daily">
                  <h3>Daily challenge</h3>
                  <ul>{dailyRows.map(renderRow)}</ul>
                </section>
              )}
              <ul id="practice-scenario-results">{rows.map(renderRow)}</ul>
              {!filtered.length && (
                <p>
                  No matching briefs.{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setDifficulty('');
                      setAttemptFilter('');
                      search('');
                    }}
                  >
                    Clear filters
                  </button>
                </p>
              )}
            </nav>
            {pageCount > 1 && (
              <nav className="practice-pagination" aria-label="Brief pages">
                <button
                  type="button"
                  disabled={currentPage === 0}
                  onClick={() => setPage(currentPage - 1)}
                >
                  Previous
                </button>
                <span>
                  Page {currentPage + 1} of {pageCount}
                </span>
                <button
                  type="button"
                  disabled={currentPage === pageCount - 1}
                  aria-controls="practice-scenario-results"
                  onClick={() => setPage(currentPage + 1)}
                >
                  Next
                </button>
              </nav>
            )}
          </div>
          <div className="practice-detail" ref={detailRef} tabIndex={-1}>
            <button
              type="button"
              className="practice-back"
              onClick={() => {
                setDetailOpen(false);
                requestAnimationFrame(() =>
                  queueRef.current
                    ?.querySelector<HTMLButtonElement>('[tabindex="0"]')
                    ?.focus(),
                );
              }}
            >
              Back to {collection}
            </button>
            {selected ? (
              <LearnItemPreview
                key={selected.id}
                item={selected}
                attemptId={selected.id === selectedId ? initialAttemptId : undefined}
                onOpen={(item) => onOpenItem?.(item)}
                onOpenStep={() => {}}
                onResume={(item, attemptId) => {
                  setSelectedId(item.id);
                  navigate(item, attemptId);
                }}
                onLaunchNative={onLaunchNative}
                onLaunchNativeDaily={onLaunchNativeDaily}
                onLaunchDiagnostic={onLaunchDiagnostic}
              />
            ) : (
              <>
                <h2 className="catalog-detail-title">
                  {selectedId ? 'Brief unavailable' : 'No matching briefs'}
                </h2>
                <p>
                  {selectedId
                    ? 'That item is not in this collection. No activity or replacement attempt was started.'
                    : 'Try a shorter query or clear your filters.'}
                </p>
              </>
            )}
          </div>
        </div>
      </section>
    </PickerDialog>
  );
}
