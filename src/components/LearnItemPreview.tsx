import { useEffect, useState } from 'react';
import type { UnifiedLearnItem } from '../learn/unified-catalog';
import {
  loadNativeDailyScenario,
  readNativeDailyAttempt,
  readNativeDiagnosticAttempt,
  catalogStepVerb,
  practiceBrief,
} from '../learn/unified-catalog';
import { INCIDENTS } from '../sim/incidents';
import {
  loadPracticeScenario,
  readPracticeAttempt,
  type PracticeScenarioDetails,
} from '../practice/scenario-catalog';
import { readExerciseAttempt } from '../practice/primary-exercise';

export function LearnItemPreview({
  item,
  attemptId,
  onOpen,
  onOpenStep,
  onResume,
  onLaunchNative,
  onLaunchNativeDaily,
  onLaunchDiagnostic,
}: {
  item: UnifiedLearnItem;
  attemptId?: string;
  onOpen: (item: UnifiedLearnItem) => void;
  onOpenStep: (step: { id: string; kind: string }) => void;
  onResume: (item: UnifiedLearnItem, attemptId: string) => void;
  onLaunchNative?: (scenarioId: string, attemptId?: string) => void;
  onLaunchNativeDaily?: (date: string, attemptId?: string) => void;
  onLaunchDiagnostic?: (lessonId: string, attemptId?: string) => void;
}) {
  const [details, setDetails] = useState<PracticeScenarioDetails | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setDetails(null);
    setError('');
    if (item.kind === 'practice' || item.kind === 'daily')
      (item.kind === 'daily'
        ? loadNativeDailyScenario(item.id.slice(6))
        : loadPracticeScenario(item.action.id)
      ).then(
        (value) => {
          if (current) setDetails(value);
        },
        (reason) => {
          if (current)
            setError(
              reason instanceof Error ? reason.message : 'Scenario unavailable.',
            );
        },
      );
    return () => {
      current = false;
    };
  }, [item.id, item.kind, item.action.id]);
  let saved: ReturnType<typeof readPracticeAttempt> = null;
  let primarySaved: ReturnType<typeof readExerciseAttempt> = null;
  if (item.kind === 'practice' || item.kind === 'daily') {
    try {
      primarySaved = readExerciseAttempt({
        scenarioId:
          item.kind === 'daily' ? details?.id || item.action.id : item.action.id,
        dailyDate: item.kind === 'daily' ? item.id.slice(6) : undefined,
        attemptId,
      });
    } catch {
      /* Storage access can be blocked before the attempt reader is called. */
    }
  }
  if (attemptId) {
    try {
      saved =
        item.kind === 'daily'
          ? readNativeDailyAttempt(item.id.slice(6), attemptId)
          : item.kind === 'practice'
            ? readPracticeAttempt(item.action.id, attemptId)
            : null;
    } catch {
      /* The unavailable saved activity is disclosed below. */
    }
  }
  const diagnosticSaved =
    item.kind === 'diagnostic' && attemptId
      ? readNativeDiagnosticAttempt(item.action.id, attemptId)
      : null;
  const launchDesign = (savedId?: string) =>
    item.kind === 'daily'
      ? onLaunchNativeDaily?.(item.id.slice(6), savedId)
      : onLaunchNative?.(item.action.id, savedId);
  const canLaunch = item.kind === 'daily' ? !!onLaunchNativeDaily : !!onLaunchNative;
  const next = item.nextStep ?? item.steps?.[0];
  const brief = practiceBrief(item);
  const incident =
    item.kind === 'incident'
      ? INCIDENTS.find((entry) => entry.id === item.action.id)
      : undefined;
  return (
    <>
      <h2 className="catalog-detail-title">{item.title}</h2>
      <p className="root-learn-meta">
        {item.kind === 'incident' ? 'Ungraded story and replay' : item.progressLabel}
        {' · '}
        {item.kind === 'path'
          ? 'Ordered learning path'
          : item.kind === 'diagnostic'
            ? 'Knowledge checks · not a simulation grade'
            : item.kind === 'challenge'
              ? 'Graded run · fixed workload'
              : item.kind === 'incident'
                ? incident?.date
                : 'Guided design · authored targets, not a simulation grade'}
      </p>
      {item.kind !== 'diagnostic' && <p>{item.summary}</p>}
      {item.prerequisites.length > 0 && (
        <p>Prerequisites: {item.prerequisites.join(', ')}</p>
      )}
      {item.kind === 'path' ? (
        <>
          <button
            type="button"
            className="root-learn-primary"
            disabled={!next}
            onClick={() => next && onOpenStep(next)}
          >
            {item.steps?.some((step) => step.progressLabel !== 'Not started')
              ? 'Resume'
              : 'Start'}{' '}
            path
          </button>
          <h3>Ordered steps</h3>
          <ol className="root-learn-outline">
            {item.steps?.map((step) => (
              <li key={`${step.kind}:${step.id}`}>
                <div>
                  <strong>{step.title}</strong>
                  <p>{step.summary}</p>
                  <small>{step.progressLabel}</small>
                </div>
                <button type="button" onClick={() => onOpenStep(step)}>
                  {catalogStepVerb(step.kind)}: {step.title}
                </button>
              </li>
            ))}
          </ol>
        </>
      ) : item.kind === 'practice' || item.kind === 'daily' ? (
        <>
          <h3>Fixed brief</h3>
          {item.kind === 'daily' && (
            <p>
              Daily challenge for {item.id.slice(6)}. This dated scenario keeps its own
              seeded workload and saved attempts, separate from canonical scenario
              practice.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          {!details && !error && (
            <p role="status">Loading the authored fixed requirements…</p>
          )}
          {details && (
            <>
              <h3>Fixed workload</h3>
              <ul>
                {details.workload.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <h3>Authored targets</h3>
              <ul>
                {details.goals.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              {details.requiredParts.length > 0 && (
                <>
                  <h3>Functional requirements</h3>
                  <ul>
                    {details.requiredParts.map((part) => (
                      <li key={part}>{part}</li>
                    ))}
                  </ul>
                </>
              )}
              {details.assumptions.length > 0 && (
                <>
                  <h3>Assumptions</h3>
                  <ul>
                    {details.assumptions.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </>
              )}
              {details.calculations.length > 0 && (
                <>
                  <h3>Workload calculations</h3>
                  <dl>
                    {details.calculations.map((row) => (
                      <div key={row.label}>
                        <dt>{row.label}</dt>
                        <dd>
                          {String(row.value)} {row.unit}
                        </dd>
                        {row.how && <dd>{row.how}</dd>}
                      </div>
                    ))}
                  </dl>
                </>
              )}
              <h3>Allowed changes and checked scope</h3>
              <p>
                Edit the imported architecture and investigate the guided design steps.
                The Simulator checks those tasks and observations; the authored latency,
                availability and loss targets above are context, not a fresh pass/fail
                verdict.
              </p>
              <p role="status">
                {canLaunch && details.runtimeSupport.runner === 'supported'
                  ? 'Start opens an editable starter in the Simulator with guided design tasks. The authored goals are context, not a live simulation grade.'
                  : 'The exercise cannot be opened here. No placeholder design or grade is substituted.'}
              </p>
              <div className="practice-start-actions">
                <button
                  type="button"
                  className="root-learn-primary"
                  disabled={!canLaunch || details.runtimeSupport.runner !== 'supported'}
                  onClick={() => launchDesign()}
                >
                  {item.kind === 'daily' ? 'Start daily scenario' : 'Start scenario'}
                </button>
              </div>
            </>
          )}
          {item.attemptId && !attemptId && (
            <button type="button" onClick={() => onResume(item, item.attemptId!)}>
              {item.kind === 'daily'
                ? 'Review saved daily attempt'
                : 'Review saved attempt'}
            </button>
          )}
          {attemptId && !saved && !primarySaved && (
            <p role="alert">
              That saved native attempt is unavailable. No new attempt was created.
            </p>
          )}
          {primarySaved && canLaunch && (
            <>
              <p>
                Saved Simulator exercise: {primarySaved.topology.nodes.length}{' '}
                components, {primarySaved.topology.edges.length} links. Resume keeps
                your edits and task position; the run clock starts at zero, not from
                historical evidence.
              </p>
              <button type="button" onClick={() => launchDesign(primarySaved.id)}>
                Resume Simulator exercise
              </button>
            </>
          )}
          {saved && (
            <p>
              Historical native result: {saved.stage} stage, {saved.graph.nodes.length}{' '}
              parts and {saved.graph.edges.length} links. Records preserve graph,
              requirements and prior results, not a runnable engine snapshot. Importing
              this saved design does not resume the historical clock or create a new
              native grade.
            </p>
          )}
          {saved && canLaunch && (
            <button type="button" onClick={() => launchDesign(saved.attemptId)}>
              {item.kind === 'daily'
                ? 'Import saved daily design into Simulator'
                : 'Import saved design into Simulator'}
            </button>
          )}
        </>
      ) : item.kind === 'diagnostic' ? (
        <>
          <p>
            A real review round uses your selected topic and studied or introductory
            lesson mechanisms. Commit a prediction before viewing choices; explanations
            appear only after your choice. Short pools disclose their actual length,
            with one deferred skip.
          </p>
          <p>
            No simulation runs here. Your answers update review history, not scenario or
            simulation grades.
          </p>
          <button
            type="button"
            className="root-learn-primary"
            disabled={!onLaunchDiagnostic || item.canStart === false}
            onClick={() => onLaunchDiagnostic?.(item.action.id)}
          >
            Start diagnostic review
          </button>
          {item.attemptId && !attemptId && (
            <button type="button" onClick={() => onResume(item, item.attemptId!)}>
              Review saved diagnostic round
            </button>
          )}
          {attemptId && !diagnosticSaved && (
            <p role="alert">
              That saved diagnostic round is unavailable. No new round was created.
            </p>
          )}
          {diagnosticSaved && (
            <>
              <p>
                Saved diagnostic round retained. Resume restores its questions,
                committed predictions and choices, skip allowance and completion state.
              </p>
              <button
                type="button"
                disabled={!onLaunchDiagnostic}
                onClick={() =>
                  onLaunchDiagnostic?.(item.action.id, diagnosticSaved.attemptId)
                }
              >
                Resume diagnostic review
              </button>
            </>
          )}
        </>
      ) : (
        <>
          {incident && (
            <div className="root-learn-incident-story">
              <h3>What happened</h3>
              {incident.story.map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
              <h3>Replay timeline</h3>
              <ol className="root-learn-outline">
                {incident.captions.map((caption) => (
                  <li key={caption.atMs}>
                    <strong>{caption.atMs / 1000}s</strong> {caption.text}
                  </li>
                ))}
              </ol>
              <p>{incident.simNote}</p>
              <a href={incident.source.url} target="_blank" rel="noreferrer">
                {incident.source.title}
              </a>
            </div>
          )}
          {brief.challenge && (
            <div className="practice-brief-scope">
              <h3>Fixed workload</h3>
              <p>
                {brief.challenge.loadRps.toLocaleString()} requests/s ·{' '}
                {brief.challenge.warmupS ?? 15}s warm-up ·{' '}
                {brief.challenge.windowS ?? 45}s checked window
              </p>
              <h3>Checked goals</h3>
              <ul>
                {brief.goals.map((goal) => (
                  <li key={goal}>{goal}</li>
                ))}
              </ul>
              <h3>Allowed changes</h3>
              <p>
                {brief.challenge.budget === undefined
                  ? 'No extra-slot budget limit.'
                  : `Up to ${brief.challenge.budget} extra slots.`}{' '}
                Workload, goal thresholds and locked fields stay fixed; the original
                checker enforces the brief.
              </p>
              <p>
                Pass/fail uses this brief’s original event checks, including any fixed
                faults. Its check is separate from free-mode evaluation and daily
                scenarios.
              </p>
            </div>
          )}
          <button
            type="button"
            className="root-learn-primary"
            disabled={item.canStart === false}
            onClick={() => onOpen(item)}
          >
            {item.kind === 'incident'
              ? 'Open event walkthrough'
              : item.progressLabel === 'Saved primary attempt'
                ? 'Resume challenge'
                : 'Start challenge'}
          </button>
          {item.disabledReason && <p>{item.disabledReason}</p>}
          {item.kind === 'challenge' && (
            <p>Graded run · fixed workload and locked goals.</p>
          )}
          {incident && (
            <>
              <p>
                The replay is ungraded. The fix challenge is a separate goal-checked
                activity.
              </p>
              <button
                type="button"
                onClick={() =>
                  onOpen({
                    id: `challenge:${incident.brief.id}`,
                    title: incident.brief.name,
                    kind: 'challenge',
                    collection: 'challenges',
                    runtime: 'primary-event',
                    summary: incident.brief.brief,
                    topics: [],
                    prerequisites: [],
                    progressLabel: 'Not attempted',
                    action: { kind: 'challenge', id: incident.brief.id },
                  })
                }
              >
                Start fix challenge
              </button>
            </>
          )}
        </>
      )}
    </>
  );
}
