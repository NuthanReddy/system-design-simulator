import { useEffect, useMemo, useRef, useState } from 'react';
import { createRootLessonExperiment } from '../learn/root-lesson-experiment';
import type { LessonStep, LessonWork, RootLesson } from '../learn/root-learn';

export function RootLessonExperiment({
  lesson,
  step,
  work,
  update,
  active,
}: {
  lesson: RootLesson;
  step: LessonStep;
  work: LessonWork;
  update: (patch: LessonWork) => void;
  active: boolean;
}) {
  const [retry, setRetry] = useState(0),
    [error, setError] = useState(''),
    [, refresh] = useState(0);
  const [type, setType] = useState(''),
    [edge, setEdge] = useState('');
  const [from, setFrom] = useState(''),
    [to, setTo] = useState('');
  const [duration, setDuration] = useState('60000');
  const disposed = useRef(false),
    activity = useRef(active);
  activity.current = active;
  const construction = useMemo(() => {
    try {
      return { session: createRootLessonExperiment(lesson, step, work.graph) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
    // Saved edits update within the existing engine, not by repeatedly recreating it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson, step, retry]);
  const session = construction.session;
  useEffect(() => {
    disposed.current = false;
    return () => {
      disposed.current = true;
      session?.stop();
    };
  }, [session]);
  useEffect(() => {
    if (!active) session?.stop();
  }, [active, session]);
  if (!session)
    return (
      <div role="alert">
        The saved lesson exercise could not be loaded: {construction.error}{' '}
        <button
          type="button"
          onClick={() => {
            update({ graph: undefined, goalReached: false, beat: 0 });
            setRetry(retry + 1);
          }}
        >
          Retry with the lesson starter
        </button>
      </div>
    );
  const graph = session.sim.getGraph(),
    state = session.observation;
  const beat = work.beat || 0,
    intro = step.kind === 'script';
  const task = step.beats?.[beat];
  const instruction =
    task?.waitFor?.action === 'place' && Array.isArray(task.waitFor.path)
      ? `Choose ${session.catalog.elementById.get(String(task.waitFor.type))?.name || task.waitFor.type}, choose ${task.waitFor.path.join(' → ')}, then Insert component.`
      : task?.waitFor?.knob === 'units'
        ? `Set the app's Units to at least ${task.waitFor.min}. The day waits until the build tasks are complete.`
        : task?.waitFor?.knob === 'autoscale'
          ? 'Enable Autoscale on the app. Starting new servers still takes time.'
          : task?.at === 'trigger:event-start'
            ? 'Run until the authored viral spike arrives, then inspect the observations and server count.'
            : task?.at === 'trigger:day-end'
              ? 'Run to the end of the day, then compare the observed requests served and latency.'
              : task?.caption.replace(
                  'Each moving dot is a request from a person using your app.',
                  'Requests come from people using your app.',
                );
  const goal = intro ? undefined : session.goal();
  const changed = () => {
    if (disposed.current || !activity.current) return;
    update({
      graph: session.sim.getGraph(),
      ...(goal?.passed ? { goalReached: true } : {}),
    });
    refresh((value) => value + 1);
  };
  const edit = (fn: () => void) => {
    try {
      fn();
      setError('');
      changed();
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    }
  };
  const run = (milliseconds: number) => {
    refresh((value) => value + 1);
    void session
      .run(milliseconds, () => {
        if (disposed.current || !activity.current) return;
        const observed = intro ? undefined : session.goal();
        update({
          graph: session.sim.getGraph(),
          ...(observed?.passed ? { goalReached: true } : {}),
        });
        refresh((value) => value + 1);
      })
      .catch((error) => setError(String(error.message || error)));
  };
  const available = session.catalog.elements.filter(
    (element) =>
      element.kind !== 'source' &&
      (!session.sim.problem.palette ||
        session.sim.problem.palette.includes(element.id)),
  );
  return (
    <div className="root-learn-instrument">
      <p>
        Isolated lesson model. Your primary graph and its simulation are not changed.
        Only explicit Run actions advance time.
      </p>
      {intro && (
        <div>
          <h2>
            Task {Math.min(beat + 1, step.beats!.length)} of {step.beats!.length}
          </h2>
          <p>{instruction || 'The guided experiment is complete.'}</p>
          {beat < step.beats!.length && (
            <button
              type="button"
              disabled={!session.introReady(beat) || session.running}
              onClick={() =>
                update({ beat: beat + 1, goalReached: beat + 1 === step.beats!.length })
              }
            >
              Confirm and continue task
            </button>
          )}
        </div>
      )}
      {graph.nodes.map((node) => {
        const element = session.catalog.elementById.get(node.type);
        return (
          <div className="root-learn-node" key={node.id}>
            <strong>
              {node.label || element?.name || node.id} ({node.id})
            </strong>
            <div>
              {(element?.knobs || []).map((knob) => {
                const definition = session.catalog.knobs[knob],
                  value = node[knob] ?? node.knobs[knob] ?? definition.default;
                if (definition.type === 'object' && knob === 'autoscale') {
                  const autoscale =
                    value && typeof value === 'object'
                      ? (value as Record<string, unknown>)
                      : {};
                  return (
                    <label key={knob}>
                      <input
                        type="checkbox"
                        checked={!!autoscale.on}
                        onChange={(event) =>
                          edit(() =>
                            session.sim.setKnob(node.id, knob, {
                              ...autoscale,
                              on: event.target.checked,
                            }),
                          )
                        }
                      />
                      Autoscale
                    </label>
                  );
                }
                if (definition.type === 'bool')
                  return (
                    <label key={knob}>
                      <input
                        type="checkbox"
                        checked={!!value}
                        onChange={(event) =>
                          edit(() =>
                            session.sim.setKnob(node.id, knob, event.target.checked),
                          )
                        }
                      />
                      {definition.label}
                    </label>
                  );
                if (definition.type === 'enum' || definition.type === 'region') {
                  const options =
                    definition.type === 'region'
                      ? session.catalog.world.regions.map((region) => region.id)
                      : definition.options;
                  return (
                    <label key={knob}>
                      {definition.label}
                      <select
                        value={String(value)}
                        onChange={(event) =>
                          edit(() =>
                            session.sim.setKnob(
                              node.id,
                              knob,
                              typeof value === 'number'
                                ? Number(event.target.value)
                                : event.target.value,
                            ),
                          )
                        }
                      >
                        {options?.map((option) => (
                          <option key={String(option)} value={String(option)}>
                            {String(option)}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                }
                if (definition.type === 'int' || definition.type === 'number')
                  return (
                    <label key={knob}>
                      {definition.label}
                      <input
                        type="number"
                        min={knob === 'units' ? element?.units.min : definition.min}
                        max={knob === 'units' ? element?.units.max : definition.max}
                        step={definition.type === 'int' ? 1 : 'any'}
                        value={Number(value || 0)}
                        onChange={(event) =>
                          edit(() =>
                            session.sim.setKnob(
                              node.id,
                              knob,
                              Number(event.target.value),
                            ),
                          )
                        }
                      />
                    </label>
                  );
                return null;
              })}
              {!node.locked && (
                <button
                  type="button"
                  onClick={() => edit(() => session.sim.removeNode(node.id))}
                >
                  Remove {session.nodeName(node.id)}
                </button>
              )}
            </div>
          </div>
        );
      })}
      <h2>Connections</h2>
      <ul>
        {graph.edges.map((edge) => (
          <li key={edge.id}>
            {session.nodeName(edge.from)} → {session.nodeName(edge.to)} ({edge.kind}){' '}
            <button
              type="button"
              disabled={session.running}
              onClick={() => edit(() => session.sim.disconnect(edge.id))}
            >
              Disconnect
            </button>
          </li>
        ))}
      </ul>
      <div className="root-learn-model-controls">
        <label>
          Add a component on a connection
          <select value={type} onChange={(event) => setType(event.target.value)}>
            <option value="">Choose a component</option>
            {available.map((element) => (
              <option key={element.id} value={element.id}>
                {element.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Connection
          <select value={edge} onChange={(event) => setEdge(event.target.value)}>
            <option value="">Choose a connection</option>
            {graph.edges
              .filter((edge) => edge.kind === 'flow')
              .map((edge) => (
                <option key={edge.id} value={edge.id}>
                  {session.nodeName(edge.from)} → {session.nodeName(edge.to)}
                </option>
              ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!type || !edge || session.running}
          onClick={() =>
            edit(() => {
              session.insert(type, edge);
              setEdge('');
            })
          }
        >
          Insert component
        </button>
        <button
          type="button"
          disabled={!type || session.running}
          onClick={() =>
            edit(() => {
              session.sim.addNode(type, 0, 0);
            })
          }
        >
          Add unconnected component
        </button>
      </div>
      <div className="root-learn-model-controls">
        <label>
          Connect from
          <select value={from} onChange={(event) => setFrom(event.target.value)}>
            <option value="">Choose a component</option>
            {graph.nodes.map((node) => (
              <option key={node.id} value={node.id}>
                {session.nodeName(node.id)} ({node.id})
              </option>
            ))}
          </select>
        </label>
        <label>
          Connect to
          <select value={to} onChange={(event) => setTo(event.target.value)}>
            <option value="">Choose a component</option>
            {graph.nodes.map((node) => (
              <option key={node.id} value={node.id}>
                {session.nodeName(node.id)} ({node.id})
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!from || !to || from === to || session.running}
          onClick={() =>
            edit(() => {
              session.sim.connect(from, to);
            })
          }
        >
          Connect components
        </button>
      </div>
      <div className="root-learn-model-controls">
        <label>
          Simulated duration
          <select
            value={duration}
            onChange={(event) => setDuration(event.target.value)}
          >
            <option value="60000">1 minute</option>
            <option value="3600000">1 hour</option>
            <option value="day">Rest of the day</option>
          </select>
        </label>
        <button
          type="button"
          className="root-learn-primary"
          disabled={
            session.running || session.sim.phase === 'done' || (intro && beat < 8)
          }
          onClick={() =>
            run(
              duration === 'day'
                ? session.catalog.world.sim.dayMs - session.sim.clockMs
                : Number(duration),
            )
          }
        >
          Run lesson experiment
        </button>
        {session.running && (
          <button type="button" onClick={() => session.stop()}>
            Stop advancing
          </button>
        )}
      </div>
      {intro && beat < 8 && <p>Complete the build tasks before running the day.</p>}
      <h2>Last observation</h2>
      <p>Editing changes the lesson design. Run again to observe those changes.</p>
      <dl className="root-learn-observations">
        <div>
          <dt>Simulated time</dt>
          <dd>{Math.floor(state.clockMs / 60000)} min</dd>
        </div>
        <div>
          <dt>Offered load</dt>
          <dd>{Math.round(state.traffic?.offeredRps || 0)} req/s</dd>
        </div>
        <div>
          <dt>Requests served</dt>
          <dd>
            {state.clockMs && state.traffic?.offeredRps
              ? `${(((state.traffic.successRps || 0) / state.traffic.offeredRps) * 100).toFixed(1)}%`
              : 'Not measured'}
          </dd>
        </div>
        <div>
          <dt>System p99</dt>
          <dd>
            {state.clockMs &&
            state.traffic?.successRps > 0 &&
            Number.isFinite(state.slo?.latency?.p99Ms)
              ? `${Math.round(state.slo.latency.p99Ms)} ms`
              : 'Not measured'}
          </dd>
        </div>
      </dl>
      {!intro && <p role="status">{goal?.reason}</p>}
      {work.goalReached && !goal?.passed && !intro && (
        <p>
          A goal was recorded in your earlier lesson work; this fresh run has not passed
          yet.
        </p>
      )}
      {step.hint && (
        <details>
          <summary>Show the authored hint</summary>
          <p>{step.hint}</p>
        </details>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
