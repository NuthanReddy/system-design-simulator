import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  checkedStep,
  createRootLearnProgress,
  lessonSteps,
  loadLessonFigure,
  matchRootLessons,
  rootLessonById,
  rootLessons,
  unfinishedCheck,
} from '../learn/root-learn';
import type {
  LessonFigureModel,
  LessonStep,
  LessonWork,
  RootLearnNavigation,
  RootLesson,
} from '../learn/root-learn';
import lessonLicense from '../../learning/LICENSE?raw';
import './RootLearnWorkspace.css';
import {
  getUnifiedCatalog,
  type LearnCollection,
  type UnifiedLearnItem,
} from '../learn/unified-catalog';
import { LearnItemPreview } from './LearnItemPreview';
import { readExerciseAttempt } from '../practice/primary-exercise';
import { readPrimaryLessonCompletion } from '../practice/exercise-completion';
import { PickerDialog } from './PickerDialog';
import { usePresence } from './presence';
import { INCIDENTS } from '../sim/incidents';

export interface RootLearnWorkspaceProps {
  active: boolean;
  popup?: boolean;
  onReturn: () => void;
  initialLessonId?: string;
  initialQuery?: string;
  initialStep?: number;
  initialView?: 'library' | 'lesson';
  initialCollection?: LearnCollection;
  initialItemId?: string;
  initialScenarioId?: string;
  initialAttemptId?: string;
  onOpenItem?: (item: UnifiedLearnItem) => void;
  onOpenStep?: (step: { id: string; kind: string }) => void;
  onLaunchNative?: (scenarioId: string, attemptId?: string) => void;
  onLaunchNativeDaily?: (date: string, attemptId?: string) => void;
  onLaunchDiagnostic?: (lessonId: string, attemptId?: string) => void;
  onLaunchLessonExercise?: (lessonId: string, step: number, resume: boolean) => void;
  onNavigate?: (state: RootLearnLocation) => void;
}
export interface RootLearnLocation extends RootLearnNavigation {
  collection?: LearnCollection;
  itemId?: string;
  kind?: string;
  scenarioId?: string;
  attemptId?: string;
}
const COLLECTIONS: readonly [LearnCollection, string][] = [
  ['lessons', 'Lessons'],
  ['paths', 'Learning paths'],
  ['walkthroughs', 'Event walkthroughs'],
];
const learnCollection = (collection: LearnCollection): LearnCollection =>
  collection === 'challenges' ? 'lessons' : collection;
const paragraphs = (text?: string) =>
  text?.split(/\n\s*\n/).map((part, index) => <p key={index}>{part}</p>);
const titleOf = (step: LessonStep, index: number) =>
  step.title ||
  step.q ||
  {
    demo: 'Run an experiment',
    script: 'Build your first system',
    defend: 'Defend your choice',
    transfer: 'Try a new situation',
    numbers: 'Work through the numbers',
    takeaway: 'Takeaway',
  }[step.kind] ||
  `Step ${index + 1}`;
const selectedFor = (id: string | undefined, query: string) =>
  id || matchRootLessons(query)[0]?.id || '';

export function RootLearnWorkspace({
  active,
  popup = false,
  onReturn,
  initialLessonId,
  initialQuery = '',
  initialStep,
  initialView,
  initialCollection = 'lessons',
  initialItemId,
  initialScenarioId,
  initialAttemptId,
  onOpenItem,
  onOpenStep,
  onLaunchNative,
  onLaunchNativeDaily,
  onLaunchDiagnostic,
  onLaunchLessonExercise,
  onNavigate,
}: RootLearnWorkspaceProps) {
  const presence = usePresence(active);
  const progress = useMemo(() => createRootLearnProgress(), []);
  const [query, setQuery] = useState(initialQuery);
  const [collection, setCollection] = useState<LearnCollection>(
    learnCollection(initialCollection),
  );
  const [selectedId, setSelectedId] = useState(() =>
    initialScenarioId
      ? `practice:${initialScenarioId}`
      : initialItemId ||
        (learnCollection(initialCollection) === 'lessons'
          ? selectedFor(initialLessonId, initialQuery)
          : getUnifiedCatalog().find((item) => item.collection === initialCollection)
              ?.id || ''),
  );
  const [view, setView] = useState<'library' | 'lesson'>(
    initialView || (initialLessonId ? 'lesson' : 'library'),
  );
  const [stepIndex, setStepIndex] = useState(
    initialStep ?? progress.position(initialLessonId || '') ?? 0,
  );
  const [work, setWork] = useState<Record<number, LessonWork>>(() =>
    progress.work(selectedId),
  );
  const workCache = useRef<Record<string, Record<number, LessonWork>>>({
    [selectedId]: work,
  });
  const [topicsOpen, setTopicsOpen] = useState(!initialLessonId && !initialItemId);
  const [saveError, setSaveError] = useState(false);
  const [catalogVersion, refresh] = useState(0);
  const detail = useRef<HTMLDivElement>(null),
    heading = useRef<HTMLHeadingElement>(null),
    body = useRef<HTMLDivElement>(null);
  const previousLocation = useRef(
    JSON.stringify([
      initialLessonId,
      initialQuery,
      initialStep,
      initialView,
      initialCollection,
      initialItemId,
      initialScenarioId,
    ]),
  );
  const catalog = useMemo(() => getUnifiedCatalog(), [active, catalogVersion]);
  const selectedItem = catalog.find(
    (item) =>
      item.id === selectedId &&
      item.collection === collection &&
      collection !== 'lessons',
  );
  const lesson = collection === 'lessons' ? rootLessonById.get(selectedId) : undefined;
  const matches: {
    id: string;
    title: string;
    track?: string;
    minutes?: number;
    item?: UnifiedLearnItem;
  }[] =
    collection === 'lessons'
      ? matchRootLessons(query)
      : catalog
          .filter(
            (item) =>
              item.collection === collection &&
              [item.title, item.summary, ...item.topics]
                .join(' ')
                .toLowerCase()
                .includes(query.trim().toLowerCase()),
          )
          .map((item) => ({
            ...item,
            track:
              item.kind === 'path' ? 'Choose a learning path' : 'Incident timeline',
            item,
          }));
  const steps = lesson ? lessonSteps(lesson) : [];
  const index = Math.max(
    0,
    Math.min(
      Number.isInteger(stepIndex) ? stepIndex : 0,
      Math.max(0, steps.length - 1),
    ),
  );
  const step = steps[index],
    currentWork = work[index] || {};
  const primaryCompletion = lesson
    ? readPrimaryLessonCompletion(lesson.id, index)
    : null;
  const groups = [...new Set(matches.map((lesson) => lesson.track || 'Topics'))];
  const completed = rootLessons.filter((lesson) =>
    progress.completed(lesson.id),
  ).length;
  const nextLesson = lesson
    ? rootLessons[rootLessons.findIndex((entry) => entry.id === lesson.id) + 1]
    : undefined;
  const emit = (
    nextView = view,
    id = selectedId,
    nextQuery = query,
    nextStep = index,
  ) =>
    onNavigate?.({
      view: nextView,
      query: nextQuery,
      ...(collection === 'lessons'
        ? {
            lessonId: id || undefined,
            ...(nextView === 'lesson' ? { step: nextStep } : {}),
          }
        : {
            collection,
            itemId: id || undefined,
            ...(id.startsWith('practice:')
              ? { kind: 'practice', scenarioId: id.slice(9) }
              : {}),
          }),
    });

  useLayoutEffect(() => {
    const location = JSON.stringify([
      initialLessonId,
      initialQuery,
      initialStep,
      initialView,
      initialCollection,
      initialItemId,
      initialScenarioId,
    ]);
    if (location === previousLocation.current) return;
    previousLocation.current = location;
    const id = initialScenarioId
      ? `practice:${initialScenarioId}`
      : initialItemId ||
        (learnCollection(initialCollection) === 'lessons'
          ? selectedFor(initialLessonId, initialQuery)
          : getUnifiedCatalog().find((item) => item.collection === initialCollection)
              ?.id || '');
    setCollection(learnCollection(initialCollection));
    setSelectedId(id);
    setQuery(initialQuery);
    setWork(workCache.current[id] || progress.work(id));
    setView(initialView || (initialLessonId ? 'lesson' : 'library'));
    if (!id && !initialLessonId) setTopicsOpen(true);
    setStepIndex(initialStep ?? progress.position(id) ?? 0);
  }, [
    initialLessonId,
    initialQuery,
    initialStep,
    initialView,
    initialCollection,
    initialItemId,
    initialScenarioId,
    progress,
  ]);
  useEffect(() => {
    if (active && view === 'lesson' && lesson) {
      setSaveError(!progress.remember(lesson.id, index));
      heading.current?.focus({ preventScroll: true });
      detail.current?.scrollTo?.({ top: 0 });
      body.current?.scrollTo?.({ top: 0 });
    }
  }, [active, view, lesson, index, progress]);
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key?.startsWith('hotpath.v1.')) refresh((version) => version + 1);
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, []);
  const update = (patch: LessonWork) => {
    const previous = workCache.current[selectedId] || work;
    const next = { ...previous, [index]: { ...previous[index], ...patch } };
    workCache.current[selectedId] = next;
    setWork(next);
    setSaveError(!progress.saveWork(selectedId, next));
  };
  const select = (id: string, focusDetail = true) => {
    setSelectedId(id);
    setWork(workCache.current[id] || progress.work(id));
    if (focusDetail) setTopicsOpen(false);
    emit('library', id);
    if (focusDetail)
      requestAnimationFrame(() => {
        detail.current?.scrollTo?.({ top: 0 });
        detail.current?.focus({ preventScroll: false });
      });
  };
  const search = (value: string) => {
    const found =
        collection === 'lessons'
          ? matchRootLessons(value)
          : catalog.filter(
              (item) =>
                item.collection === collection &&
                [item.title, item.summary, ...item.topics]
                  .join(' ')
                  .toLowerCase()
                  .includes(value.trim().toLowerCase()),
            ),
      id = found.some((item) => item.id === selectedId)
        ? selectedId
        : found[0]?.id || '';
    setQuery(value);
    setSelectedId(id);
    setWork(workCache.current[id] || progress.work(id));
    setTopicsOpen(true);
    emit('library', id, value);
  };
  const open = () => {
    const position = progress.position(selectedId) ?? 0;
    setView('lesson');
    setStepIndex(position);
    setTopicsOpen(false);
    emit('lesson', selectedId, query, position);
  };
  const move = (next: number) => {
    setStepIndex(next);
    emit('lesson', selectedId, query, next);
  };
  const finish = () => {
    if (!lesson || !progress.finish(lesson)) {
      setSaveError(true);
      return;
    }
    refresh((version) => version + 1);
    setView('library');
    emit('library');
  };
  const changeCollection = (key: LearnCollection) => {
    const id =
      key === 'lessons'
        ? selectedFor(undefined, '')
        : catalog.find((item) => item.collection === key)?.id || '';
    setCollection(key);
    setSelectedId(id);
    setWork(workCache.current[id] || progress.work(id));
    setTopicsOpen(true);
    setQuery('');
    onNavigate?.({
      view: 'library',
      query: '',
      collection: key,
      ...(key === 'lessons' ? { lessonId: id } : { itemId: id }),
    });
  };
  const content = (
    <section
      className="root-learn"
      data-collection={collection}
      data-view={view}
      data-detail={!topicsOpen || undefined}
      data-popup={popup || undefined}
      hidden={!active && !popup}
      aria-label="Learn workspace"
    >
      {(collection === 'lessons' || !popup) && (
        <div className="root-learn-tools">
          {!popup && (
            <button type="button" onClick={onReturn}>
              Return to my simulator
            </button>
          )}
          {view === 'lesson' && (
            <button
              type="button"
              onClick={() => {
                setView('library');
                setTopicsOpen(true);
                emit('library');
              }}
            >
              Back to lessons
            </button>
          )}
          {collection === 'lessons' && (
            <span>
              {completed} / {rootLessons.length} lessons completed
            </span>
          )}
        </div>
      )}
      {lesson && progress.completed(lesson.id) && (
        <div
          className="root-learn-completion"
          role="group"
          aria-label="Lesson complete"
        >
          <strong>{lesson.title} complete</strong>
          {nextLesson ? (
            <button
              type="button"
              className="root-learn-primary"
              onClick={() => {
                const position = progress.position(nextLesson.id) ?? 0;
                setSelectedId(nextLesson.id);
                setWork(
                  workCache.current[nextLesson.id] || progress.work(nextLesson.id),
                );
                setCollection('lessons');
                setQuery('');
                setView('lesson');
                setStepIndex(position);
                setTopicsOpen(false);
                onNavigate?.({
                  view: 'lesson',
                  lessonId: nextLesson.id,
                  query: '',
                  step: position,
                });
              }}
            >
              Next lesson: {nextLesson.title}
            </button>
          ) : (
            <>
              <span>
                {completed === rootLessons.length
                  ? 'All lessons complete'
                  : 'End of curriculum'}
              </span>
              <button type="button" onClick={onReturn}>
                Return to my simulator
              </button>
            </>
          )}
        </div>
      )}
      {view === 'library' && (
        <>
          <nav
            className="root-learn-collections"
            aria-label="Learn collections"
            role="tablist"
            onKeyDown={(event) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
                return;
              const tabs = [
                ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  '[role="tab"]',
                ),
              ];
              const index = tabs.indexOf(event.target as HTMLButtonElement);
              if (index < 0) return;
              event.preventDefault();
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? tabs.length - 1
                    : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) %
                      tabs.length;
              tabs[next].focus();
              changeCollection(COLLECTIONS[next][0]);
            }}
          >
            {COLLECTIONS.map(([key, title]) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`root-learn-tab-${key}`}
                aria-controls="root-learn-library-panel"
                aria-selected={collection === key}
                tabIndex={collection === key ? 0 : -1}
                aria-current={collection === key ? 'page' : undefined}
                onClick={() => changeCollection(key)}
              >
                {title}
              </button>
            ))}
          </nav>
          <label className="root-learn-mobile-collection">
            <span>Collection</span>
            <select
              value={collection}
              onChange={(event) =>
                changeCollection(event.target.value as LearnCollection)
              }
            >
              {COLLECTIONS.map(([key, title]) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {view === 'library' && (
        <div className="root-learn-search">
          <label htmlFor="root-learn-search">
            Find{' '}
            {collection === 'lessons'
              ? 'a lesson'
              : collection === 'paths'
                ? 'a path'
                : 'an incident'}
          </label>
          <div>
            <input
              id="root-learn-search"
              type="search"
              value={query}
              placeholder="Search this Learn collection"
              onChange={(event) => search(event.target.value)}
            />
            {query && (
              <button type="button" onClick={() => search('')}>
                Clear search
              </button>
            )}
          </div>
          <p role="status">
            {matches.length}{' '}
            {collection === 'lessons'
              ? matches.length === 1
                ? 'lesson'
                : 'lessons'
              : 'items'}
            {query ? ` matching “${query}”` : ' available'}
          </p>
          <button
            type="button"
            className="root-learn-mobile-topics"
            aria-expanded={topicsOpen}
            aria-controls="root-learn-topics"
            onClick={() => setTopicsOpen(!topicsOpen)}
          >
            Back to{' '}
            {collection === 'lessons'
              ? 'lessons'
              : collection === 'paths'
                ? 'paths'
                : 'walkthroughs'}
          </button>
          <button
            type="button"
            className="root-learn-skip"
            onClick={() => {
              setTopicsOpen(false);
              detail.current?.focus();
            }}
          >
            Go to selected {collection === 'lessons' ? 'lesson' : 'item'}
          </button>
        </div>
      )}
      <div
        className={`root-learn-body root-learn-body--${view}`}
        ref={body}
        id={view === 'library' ? 'root-learn-library-panel' : undefined}
        role={view === 'library' ? 'tabpanel' : undefined}
        aria-labelledby={
          view === 'library' ? `root-learn-tab-${collection}` : undefined
        }
      >
        {view === 'library' && (
          <nav
            id="root-learn-topics"
            className="root-learn-topics"
            data-open={topicsOpen}
            aria-label={collection === 'lessons' ? 'Lesson topics' : 'Learn items'}
            onKeyDown={(event) => {
              if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
              const rows = [
                ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  'button[data-lesson]',
                ),
              ];
              const current = rows.indexOf(event.target as HTMLButtonElement);
              if (current < 0) return;
              event.preventDefault();
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? rows.length - 1
                    : Math.max(
                        0,
                        Math.min(
                          rows.length - 1,
                          current + (event.key === 'ArrowDown' ? 1 : -1),
                        ),
                      );
              rows[next].focus();
              select(rows[next].dataset.lesson!, false);
            }}
          >
            {groups.map((group) => (
              <div key={group}>
                <h3>{group}</h3>
                <ul className={`root-learn-list root-learn-list--${collection}`}>
                  {matches
                    .filter((lesson) => (lesson.track || 'Topics') === group)
                    .map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className="root-learn-row"
                          data-lesson={item.id}
                          tabIndex={
                            selectedId === item.id ||
                            (!matches.some((item) => item.id === selectedId) &&
                              item.id === matches[0]?.id)
                              ? 0
                              : -1
                          }
                          aria-current={selectedId === item.id ? 'true' : undefined}
                          onClick={() => select(item.id)}
                        >
                          <span>{item.title}</span>
                          {item.item?.kind === 'incident' && (
                            <time>
                              {
                                INCIDENTS.find(
                                  (incident) => incident.id === item.item!.action.id,
                                )?.date
                              }
                            </time>
                          )}
                          {item.item?.difficulty && (
                            <small>{item.item.difficulty}</small>
                          )}
                          <small>
                            {item.item
                              ? item.item.kind === 'incident'
                                ? 'Story · ungraded replay'
                                : item.item.progressLabel
                              : `${item.minutes || 'n/a'} min · ${progress.completed(item.id) ? 'Completed' : progress.position(item.id) !== undefined ? 'In progress' : 'Not started'}`}
                          </small>
                          {item.item && (
                            <span className="root-learn-row-summary">
                              {item.item.summary}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
            {!matches.length && (
              <p>
                No matching{' '}
                {collection === 'lessons'
                  ? 'lessons'
                  : collection === 'paths'
                    ? 'paths'
                    : 'walkthroughs'}
                . Try a shorter query or clear the search.
              </p>
            )}
          </nav>
        )}
        <div
          className="root-learn-detail"
          id="root-learn-detail"
          ref={detail}
          tabIndex={-1}
        >
          {selectedItem && view === 'library' ? (
            <LearnItemPreview
              item={selectedItem}
              attemptId={initialAttemptId}
              onOpen={(item) => onOpenItem?.(item)}
              onOpenStep={(step) => onOpenStep?.(step)}
              onLaunchNative={onLaunchNative}
              onLaunchNativeDaily={onLaunchNativeDaily}
              onLaunchDiagnostic={onLaunchDiagnostic}
              onResume={(item, attemptId) =>
                onNavigate?.({
                  view: 'library',
                  query,
                  collection: 'challenges',
                  itemId: item.id,
                  kind: 'practice',
                  scenarioId: item.action.id,
                  attemptId,
                })
              }
            />
          ) : !lesson ? (
            <>
              <h2 className="catalog-detail-title">
                {collection === 'lessons'
                  ? 'Choose a lesson'
                  : collection === 'paths'
                    ? 'Choose a learning path'
                    : 'Choose an event walkthrough'}
              </h2>
              <p>
                {selectedId
                  ? 'That Learn item was not found.'
                  : collection === 'lessons'
                    ? 'No lesson matches this search.'
                    : 'Select an item from this collection.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setView('library');
                  search('');
                }}
              >
                {collection === 'lessons' ? 'Show all lessons' : 'Show all items'}
              </button>
            </>
          ) : view === 'library' ? (
            <>
              <h2 className="catalog-detail-title">{lesson.title}</h2>
              <p className="root-learn-meta">
                {lesson.track} · {lesson.minutes} min · {steps.length} steps
              </p>
              {paragraphs(lesson.summary)}
              <button type="button" className="root-learn-primary" onClick={open}>
                {progress.completed(lesson.id)
                  ? 'Review lesson'
                  : progress.position(lesson.id) !== undefined
                    ? 'Continue reading'
                    : 'Start lesson'}
              </button>
              <h3>In this lesson</h3>
              <ol className="root-learn-outline">
                {steps.map((item, position) => (
                  <li key={position}>
                    <span>{titleOf(item, position)}</span>
                    <small>
                      {item.kind === 'figure'
                        ? 'Interactive model'
                        : item.kind === 'demo' || item.kind === 'script'
                          ? 'Experiment'
                          : item.kind}
                    </small>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <>
              <p className="root-learn-meta">
                {lesson.title} · Step {index + 1} of {steps.length}
              </p>
              <h2 className="catalog-detail-title" ref={heading} tabIndex={-1}>
                {titleOf(step, index)}
              </h2>
              <LessonContent
                key={`${lesson.id}:${index}`}
                lesson={lesson}
                step={step}
                work={currentWork}
                update={update}
                stepIndex={index}
                onLaunchExercise={
                  onLaunchLessonExercise
                    ? (resume) => onLaunchLessonExercise(lesson.id, index, resume)
                    : undefined
                }
              />
              {primaryCompletion && !currentWork.goalReached && (
                <p role="status">
                  Primary exercise investigation completed. Continue reading is
                  unlocked; the independent native experiment is not marked passed.{' '}
                  {primaryCompletion.outcome}
                </p>
              )}
              {step.kind === 'takeaway' && (
                <>
                  {unfinishedCheck(lesson, work, true) >= 0 ? (
                    <p role="status">
                      Complete the lesson’s checks before recording completion.{' '}
                      <button
                        type="button"
                        onClick={() => move(unfinishedCheck(lesson, work, true))}
                      >
                        Go to the next unfinished check
                      </button>
                    </p>
                  ) : (
                    <button
                      type="button"
                      className="root-learn-primary"
                      onClick={finish}
                    >
                      Finish {lesson.title}
                    </button>
                  )}
                </>
              )}
              <div className="root-learn-step-nav">
                <button
                  type="button"
                  disabled={index === 0}
                  onClick={() => move(index - 1)}
                >
                  Previous step
                </button>
                {index < steps.length - 1 && (
                  <button
                    type="button"
                    className="root-learn-primary"
                    disabled={!checkedStep(step, currentWork, !!primaryCompletion)}
                    onClick={() => move(index + 1)}
                  >
                    {primaryCompletion && !currentWork.goalReached
                      ? 'Continue reading'
                      : step.kind === 'demo' && !currentWork.goalReached
                        ? 'Skip experiment (not passed)'
                        : 'Next step'}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      {saveError && (
        <p role="alert">
          Browser storage could not save this change. Keep this workspace open to retain
          this session.
        </p>
      )}
      <details className="root-learn-attribution">
        <summary>Teaching content © 2026 Aditya Reddy · MIT license</summary>
        <pre>{lessonLicense}</pre>
      </details>
    </section>
  );
  return popup ? (
    <PickerDialog
      open={active}
      mounted={presence.mounted}
      closing={presence.closing}
      onExit={presence.unmount}
      onClose={onReturn}
      title="Learn"
      description="Read lessons, follow a path, or replay an incident."
      query={query}
      onQueryChange={search}
      searchLabel="Search this Learn collection"
      showSearch={false}
      className="learn-picker"
    >
      {content}
    </PickerDialog>
  ) : (
    content
  );
}

function Prediction({
  work,
  update,
}: {
  work: LessonWork;
  update: (patch: LessonWork) => void;
}) {
  return (
    <div className="root-learn-prediction">
      <label htmlFor="root-learn-prediction">Your prediction and reasoning</label>
      <textarea
        id="root-learn-prediction"
        rows={3}
        maxLength={6000}
        value={work.prediction || ''}
        readOnly={work.predictionCommitted}
        onChange={(event) => update({ prediction: event.target.value })}
      />
      <button
        type="button"
        disabled={!work.prediction?.trim() || work.predictionCommitted}
        onClick={() => update({ predictionCommitted: true })}
      >
        {work.predictionCommitted ? 'Prediction committed' : 'Commit prediction'}
      </button>
    </div>
  );
}

function LessonContent({
  lesson,
  step,
  work,
  update,
  stepIndex,
  onLaunchExercise,
}: {
  lesson: RootLesson;
  step: LessonStep;
  work: LessonWork;
  update: (patch: LessonWork) => void;
  stepIndex: number;
  onLaunchExercise?: (resume: boolean) => void;
}) {
  const [checked, setChecked] = useState(false);
  if (step.kind === 'quiz' || step.kind === 'transfer') {
    const passed = checkedStep(step, work);
    return (
      <div className="root-learn-check">
        {step.title && paragraphs(step.q)}
        <Prediction work={work} update={update} />
        <fieldset disabled={!work.predictionCommitted || passed}>
          <legend>Choose your answer</legend>
          {step.choices?.map((choice, index) => (
            <label key={index}>
              <input
                type="radio"
                name="root-learn-answer"
                checked={work.choice === index}
                onChange={() => {
                  update({ choice: index, answerChecked: false });
                  setChecked(false);
                }}
              />
              {choice}
            </label>
          ))}
        </fieldset>
        {step.kind === 'transfer' && (
          <label className="root-learn-calculation">
            {step.calculation}
            <input
              type="number"
              step="any"
              value={work.calculation ?? ''}
              disabled={!work.predictionCommitted || passed}
              onChange={(event) => {
                update({
                  calculation:
                    event.target.value === '' ? undefined : Number(event.target.value),
                  answerChecked: false,
                });
                setChecked(false);
              }}
            />
            <span>{step.unit}</span>
          </label>
        )}
        <button
          type="button"
          disabled={!work.predictionCommitted || work.choice === undefined || passed}
          onClick={() => {
            update({ answerChecked: true });
            setChecked(true);
          }}
        >
          Check answer
        </button>
        {(checked || work.answerChecked) && (
          <div role="status">
            <strong>{passed ? 'Correct.' : 'Not yet. Try again.'}</strong>
            {paragraphs(step.why)}
          </div>
        )}
      </div>
    );
  }
  if (step.kind === 'figure')
    return (
      <>
        {paragraphs(step.text)}
        <FigureInstrument
          id={step.figure || lesson.id}
          step={step}
          work={work}
          update={update}
        />
      </>
    );
  if (step.kind === 'numbers')
    return (
      <>
        {paragraphs(step.text)}
        <table>
          <thead>
            <tr>
              <th>Quantity</th>
              <th>Value</th>
              <th>How</th>
            </tr>
          </thead>
          <tbody>
            {step.rows?.map((row, index) => (
              <tr key={index}>
                <th scope="row">{row.label}</th>
                <td>{row.value}</td>
                <td>{row.how}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    );
  if (step.kind === 'defend')
    return (
      <>
        {paragraphs(step.q)}
        <label htmlFor="root-learn-defense">Your answer</label>
        <textarea
          id="root-learn-defense"
          rows={6}
          maxLength={6000}
          value={work.reflection || ''}
          readOnly={work.observed}
          onChange={(event) => update({ reflection: event.target.value })}
        />
        <p>Your answer is kept on this device, not graded.</p>
        <button
          type="button"
          disabled={!work.reflection?.trim() || work.observed}
          onClick={() => update({ observed: true })}
        >
          Reveal the model answer
        </button>
        {work.observed && (
          <>
            <h2>Compare your answer</h2>
            {paragraphs(step.model)}
            <fieldset>
              <legend>Which points did you cover?</legend>
              {step.checklist?.map((point) => (
                <label key={point}>
                  <input type="checkbox" />
                  {point}
                </label>
              ))}
            </fieldset>
            <p>
              This is self-review. An unticked point is something to try in your next
              answer.
            </p>
          </>
        )}
      </>
    );
  if (step.kind === 'demo' || step.kind === 'script')
    return (
      <>
        {paragraphs(step.prompt)}
        {step.kind === 'demo' && (
          <>
            <Prediction work={work} update={update} />
            {paragraphs(step.estimate)}
          </>
        )}
        {(step.kind === 'script' || work.predictionCommitted) &&
          step.setup?.starter && (
            <>
              <p>
                Open this lesson’s authored starter on the main Simulator canvas. Guided
                design checks and primary observations are saved separately; they do not
                replace this lesson’s native held-goal evidence.
              </p>
              <button
                type="button"
                className="root-learn-primary"
                disabled={!onLaunchExercise}
                onClick={() => onLaunchExercise?.(false)}
              >
                Open starter in Simulator
              </button>
              {readExerciseAttempt({
                scenarioId: lesson.id,
                lessonStep: stepIndex,
              }) && (
                <button
                  type="button"
                  disabled={!onLaunchExercise}
                  onClick={() => onLaunchExercise?.(true)}
                >
                  Resume Simulator exercise
                </button>
              )}
            </>
          )}
      </>
    );
  return (
    <>
      {paragraphs(step.text)}
      {step.tap && <LatencySamples />}
    </>
  );
}

function FigureInstrument({
  id,
  step,
  work,
  update,
}: {
  id: string;
  step: LessonStep;
  work: LessonWork;
  update: (patch: LessonWork) => void;
}) {
  const [model, setModel] = useState<LessonFigureModel>(),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let disposed = false;
    loadLessonFigure(id)
      .then((model) => {
        if (!disposed) setModel(model);
      })
      .catch((error) => {
        if (!disposed) setError(String(error.message || error));
      });
    return () => {
      disposed = true;
    };
  }, [id, retry]);
  if (error)
    return (
      <div role="alert">
        {error}
        <button
          type="button"
          onClick={() => {
            setError('');
            setRetry(retry + 1);
          }}
        >
          Retry figure
        </button>
      </div>
    );
  if (!model) return <p role="status">Loading the interactive model…</p>;
  const state = work.figureState || model.initial(step.view);
  const observed = model.view(state);
  const act = (action: string, value?: unknown) =>
    update({ figureState: model.update(state, action, value) });
  return (
    <div className="root-learn-instrument">
      <p>{model.note}</p>
      <div className="root-learn-model-controls">
        {model.controls
          .filter((control) => !control.when || control.when(state))
          .map((control) => {
            const value = state[control.id] ?? control.value ?? '';
            if (control.type === 'button')
              return (
                <button type="button" key={control.id} onClick={() => act(control.id)}>
                  {control.label}
                </button>
              );
            return (
              <label key={control.id}>
                {control.label}
                {control.type === 'range' ? (
                  <>
                    <input
                      type="range"
                      min={control.min}
                      max={control.max}
                      step={control.step || 1}
                      value={Number(value)}
                      onChange={(event) => act(control.id, Number(event.target.value))}
                    />
                    <output>{String(value)}</output>
                  </>
                ) : control.type === 'checkbox' ? (
                  <input
                    type="checkbox"
                    checked={!!value}
                    onChange={(event) => act(control.id, event.target.checked)}
                  />
                ) : (
                  <select
                    value={String(value)}
                    onChange={(event) => act(control.id, event.target.value)}
                  >
                    {control.options?.map((option) => (
                      <option
                        key={Array.isArray(option) ? option[0] : option}
                        value={Array.isArray(option) ? option[0] : option}
                      >
                        {Array.isArray(option) ? option[1] : option}
                      </option>
                    ))}
                  </select>
                )}
              </label>
            );
          })}
      </div>
      {id === 'copies-quorums' && Array.isArray(state.values) && (
        <table>
          <thead>
            <tr>
              <th>Replica</th>
              <th>Status</th>
              <th>Version</th>
            </tr>
          </thead>
          <tbody>
            {state.values.slice(0, Number(state.n)).map((value, index) => (
              <tr key={index}>
                <th scope="row">Replica {String.fromCharCode(65 + index)}</th>
                <td>
                  {Array.isArray(state.dead) && state.dead.includes(index)
                    ? 'Stopped'
                    : 'Live'}
                </td>
                <td>v{String(value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <dl className="root-learn-observations">
        {Object.entries(observed.stats || {}).map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p role="status">{observed.caption}</p>
    </div>
  );
}
function LatencySamples() {
  const samples = [84, 96, 72, 110, 91, 640, 78, 103, 88, 121, 85, 760, 93, 99];
  const [count, setCount] = useState(0);
  return (
    <div className="root-learn-instrument">
      <button
        type="button"
        disabled={count === samples.length}
        onClick={() => setCount(count + 1)}
      >
        Inspect next request sample
      </button>
      <p role="status">
        {count
          ? `Sample ${count}: ${samples[count - 1]} ms. ${count} / ${samples.length} samples inspected.`
          : 'Inspect the authored latency samples one at a time.'}
      </p>
      <p>These are teaching samples, not measurements from your primary design.</p>
    </div>
  );
}
