import { useEffect, useRef, useState, type MutableRefObject, type PointerEvent } from 'react';
import { createNativePracticeSession, type NativePracticeSession, type NativeDayResult } from '../practice/native-practice-session';
import { nativeRequestName, type PracticeStage } from '../practice/scenario-catalog';
import type { NativeNode } from '../../learning/sim/engine.js';
import nativeLicense from '../../learning/LICENSE?raw';
import './RootPracticeWorkspace.css';
import { normalizeRunStage } from '../run-stage';

export interface RootPracticeTransport { toggleRun: () => void; beforeLeave: () => boolean; fit: () => void }
export interface RootPracticeRuntimeState {
  running: boolean; canRun: boolean; clockS: number; totalDayS: number; runLabel: string; phase: string;
  summaryLabel?: string; attemptId: string;
}
export interface RootPracticeWorkspaceProps {
  active: boolean; scenarioId: string; attemptId?: string; dailyDate?: string; stage: PracticeStage;
  onStage: (stage: PracticeStage) => void; onReturn: () => void;
  onRuntimeState?: (state: RootPracticeRuntimeState) => void;
  transportRef?: MutableRefObject<RootPracticeTransport | null>;
}
export function RootPracticeWorkspace(props: RootPracticeWorkspaceProps) {
  const { active, scenarioId, attemptId, dailyDate, stage, transportRef } = props;
  const currentStage = normalizeRunStage(stage);
  const callbacks = useRef(props); callbacks.current = props;
  const current = useRef<NativePracticeSession | null>(null);
  const fitGraph = useRef<(() => void) | null>(null);
  const [session, setSession] = useState<NativePracticeSession | null>(null);
  const [error, setError] = useState(''), [opening, setOpening] = useState(false), [retry, setRetry] = useState(0);
  const [revision, refresh] = useState(0), [selected, select] = useState('');
  useEffect(() => {
    if (!active) return;
    const existing = current.current;
    if (existing?.id === scenarioId && existing.dailyDate === dailyDate && (attemptId === existing.attemptId || attemptId === existing.resumedFrom ||
      (!attemptId && !existing.resumedFrom))) return;
    existing?.pause();
    setSession(null);
    let cancelled = false;
    const controller = new AbortController();
    setOpening(true); setError('');
    void createNativePracticeSession(scenarioId, attemptId, { signal: controller.signal, dailyDate }).then(model => {
      if (cancelled) { model.dispose(); return; }
      current.current?.dispose();
      current.current = model; model.setStage(callbacks.current.stage); model.begin();
      setSession(model); select(model.graph.nodes[0]?.id || ''); setOpening(false);
    }).catch(reason => {
      if (!cancelled) { setError(reason instanceof Error ? reason.message : String(reason)); setOpening(false); }
    });
    return () => { cancelled = true; controller.abort(); };
  }, [active, scenarioId, attemptId, dailyDate, retry]);
  useEffect(() => {
    if (!session) return;
    return session.subscribe(() => refresh(value => value + 1));
  }, [session]);
  useEffect(() => { if (!active) current.current?.pause(); }, [active]);
  useEffect(() => () => { current.current?.dispose(); }, []);
  useEffect(() => { if (active && session && session.stage !== stage) session.setStage(stage); }, [active, session, stage]);
  const run = () => {
    const model = current.current;
    if (!model || !callbacks.current.active) return;
    if (model.running) model.pause();
    else {
      callbacks.current.onStage('run');
      void model.runDay().then(() => {
        if (callbacks.current.active && model.phase === 'done') callbacks.current.onStage('summary');
      }).catch(reason => setError(reason instanceof Error ? reason.message : String(reason)));
    }
  };
  useEffect(() => {
    if (!transportRef) return;
    transportRef.current = active && session ? { toggleRun: run, fit: () => fitGraph.current?.(), beforeLeave: () => {
      session.pause(); return session.persist();
    } } : null;
    return () => { transportRef.current = null; };
    // The transport reads current props/session through refs, not a stale stage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, session, transportRef]);
  useEffect(() => {
    if (!active || !session) return;
    callbacks.current.onRuntimeState?.({
      running: session.running, canRun: !opening, clockS: session.clockMs / 1000, totalDayS: session.dayMs / 1000,
      phase: session.phase, attemptId: session.attemptId,
      runLabel: session.running ? 'Pause native day' : session.phase === 'paused' ? 'Resume native day' :
        session.phase === 'done' ? 'Run new native day' : 'Run native day',
      summaryLabel: session.outcome?.assessment ? `${session.phase === 'done' ? 'Native' : 'Previous native'} goals ${session.outcome.assessment.verdict}` : undefined,
    });
  }, [active, session, opening, revision]);
  if (!active) return null;
  const edit = (action: () => void) => {
    try { action(); setError(''); refresh(value => value + 1); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };
  return <section className="root-practice-workspace" aria-label="Native scenario simulator">
    {/* An actual native graph and day model beneath the incumbent toolbar, not another application shell. */}
    {opening && <p role="status">Opening the authored native scenario…</p>}
    {error && <div role="alert">{error}{!session && <button className="btn" onClick={() => setRetry(value => value + 1)}>Retry scenario</button>}</div>}
    {session && !opening && <>
      <div className="root-practice-context"><h2>{session.details.title}</h2>
        <p>Native 99-part model · fixed seeded day · separate from your primary event-engine design.</p>
        {session.dailyDate && <p>Daily {session.dailyDate} · seed {session.seed}. Its authored event variant and goal records are separate from canonical Practice.</p>}
        {session.resumedFrom && <p>Saved graph and stage restored; any retained result remains available. The stored simulation clock is not restorable; this native activity starts at 00:00.</p>}
        {session.saveError && <div role="alert"><p>{session.saveError}</p>
          <button className="btn" onClick={() => edit(() => { session.retrySave(); })}>Retry native save</button></div>}
      </div>
      {currentStage === 'goals' ? <NativeRequirements session={session} /> :
        currentStage === 'summary' ? <NativeEvaluate session={session} /> :
          <div className="root-practice-design">
            <div className="root-practice-graph-pane">
              <NativeGraph session={session} selected={selected} onSelect={select} edit={edit} fitRef={fitGraph} />
              <p className="root-practice-caption">{currentStage === 'run' ?
                'Current native logical-flow rates are model observations, not primary measured-run cohorts.' :
                'Select a part to edit its native settings. Connections use the native model’s own rules.'}</p>
              {currentStage === 'run' && <dl className="root-practice-rate">
                <div><dt>Offered native flow</dt><dd>{Math.round(session.state.traffic.offeredRps).toLocaleString()} req/s</dd></div>
                <div><dt>Successful native flow</dt><dd>{Math.round(session.state.traffic.successRps).toLocaleString()} req/s</dd></div>
              </dl>}
            </div>
            <NativeEditor session={session} selected={selected} onSelect={select} edit={edit} />
          </div>}
      <footer className="root-practice-return"><button className="btn" onClick={() => {
        session.pause();
        if (session.persist()) callbacks.current.onReturn();
      }}>Return to Learn</button><span>No changes are made to your primary canvas. Native records remain separate.</span></footer>
      <details className="root-practice-license"><summary>Teaching content licence</summary><pre>{nativeLicense}</pre></details>
    </>}
  </section>;
}
function NativeRequirements({ session }: { session: NativePracticeSession }) {
  const details = session.details;
  return <div className="root-practice-requirements"><h3>Set requirements</h3><p>{details.prompt}</p>
    <div><section><h4>Fixed workload</h4><ul>{details.workload.map(text => <li key={text}>{text}</li>)}</ul></section>
      <section><h4>Native day goals</h4><ul>{[...details.goals, ...details.requiredParts].map(text => <li key={text}>{text}</li>)}</ul></section></div>
    <h4>Fixed assumptions</h4><ul>{details.assumptions.map(text => <li key={text}>{text}</li>)}</ul>
    <p>These authored requirements are locked. A run evaluates availability, latency and safety using native-goals-v1; no monetary score or primary-run metrics are substituted.</p>
  </div>;
}
function NativeGraph({ session, selected, onSelect, edit, fitRef }: {
  session: NativePracticeSession; selected: string; onSelect: (id: string) => void; edit: (action: () => void) => void;
  fitRef: MutableRefObject<(() => void) | null>;
}) {
  const graph = session.graph, byId = new Map(graph.nodes.map(node => [node.id, node]));
  const drag = useRef<{ id: string; x: number; y: number; pointer: number } | null>(null);
  const bounds = () => {
    const minX = graph.nodes.length ? Math.min(...graph.nodes.map(node => node.x - 28)) : 0;
    const minY = graph.nodes.length ? Math.min(...graph.nodes.map(node => node.y - 28)) : 0;
    return { x: minX, y: minY, width: Math.max(360, ...graph.nodes.map(node => node.x + 190 - minX)),
      height: Math.max(250, ...graph.nodes.map(node => node.y + 86 - minY)) };
  };
  const [view, setView] = useState(bounds);
  const fit = () => setView(bounds());
  // Adding/removing a part reveals the real graph; dragging does not continuously refit the camera.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setView(bounds()); }, [graph.nodes.length]);
  useEffect(() => { fitRef.current = fit; return () => { fitRef.current = null; }; });
  const zoom = (factor: number) => setView(previous => ({ ...previous,
    x: previous.x + previous.width * (1 - factor) / 2, y: previous.y + previous.height * (1 - factor) / 2,
    width: previous.width * factor, height: previous.height * factor }));
  const point = (event: PointerEvent<SVGSVGElement>) => {
    const svg = event.currentTarget, matrix = svg.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const p = svg.createSVGPoint(); p.x = event.clientX; p.y = event.clientY;
    return p.matrixTransform(matrix.inverse());
  };
  return <><div className="root-practice-view-controls">
    <button className="btn" onClick={fit}>Fit native graph</button>
    <button className="btn" onClick={() => zoom(0.8)} aria-label="Zoom in native graph">+</button>
    <button className="btn" onClick={() => zoom(1.25)} aria-label="Zoom out native graph">−</button>
    {([['left', -1, 0], ['right', 1, 0], ['up', 0, -1], ['down', 0, 1]] as const).map(([direction, dx, dy]) =>
      <button className="btn" key={direction} onClick={() => setView(previous => ({ ...previous,
        x: previous.x + previous.width * dx / 4, y: previous.y + previous.height * dy / 4 }))}>Pan {direction}</button>)}
  </div><svg className="root-practice-graph" viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} role="group" aria-label="Native scenario graph"
    onPointerMove={event => {
      const held = drag.current;
      if (!held || held.pointer !== event.pointerId || !session.canEdit) return;
      const p = point(event); edit(() => session.move(held.id, p.x - held.x, p.y - held.y));
    }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
    <defs><marker id="native-practice-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7" /></marker></defs>
    {graph.edges.map(edge => {
      const from = byId.get(edge.from), to = byId.get(edge.to);
      if (!from || !to) return null;
      const dx = to.x - from.x, dy = to.y - from.y;
      const boundary = 1 / Math.max(Math.abs(dx) / 80, Math.abs(dy) / 29, 1);
      return <g key={edge.id}><line x1={from.x + 80 + dx * boundary} y1={from.y + 29 + dy * boundary}
        x2={to.x + 80 - dx * boundary} y2={to.y + 29 - dy * boundary}
        markerEnd="url(#native-practice-arrow)" className={edge.kind === 'flow' ? '' : 'is-side-link'} />
        <text x={(from.x + to.x) / 2 + 80} y={(from.y + to.y) / 2 + 20}>{edge.kind}</text></g>;
    })}
    {graph.nodes.map(node => {
      const element = session.catalog.elementById.get(node.type);
      const state = session.state.nodes.find(value => value.id === node.id);
      return <g key={node.id} className={selected === node.id ? 'is-selected' : ''} transform={`translate(${node.x},${node.y})`}
        role="button" tabIndex={0} aria-label={`Select ${node.label || element?.name || node.type} ${node.id}`} aria-pressed={selected === node.id}
        onClick={() => onSelect(node.id)} onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(node.id); }
          const moves: Record<string, [number, number]> = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };
          if (session.canEdit && moves[event.key]) { event.preventDefault(); const [x, y] = moves[event.key]; edit(() => session.move(node.id, node.x + x, node.y + y)); }
        }} onPointerDown={event => {
          onSelect(node.id);
          if (!session.canEdit) return;
          const svg = event.currentTarget.ownerSVGElement;
          if (!svg?.getScreenCTM()) return;
          const p = svg.createSVGPoint(); p.x = event.clientX; p.y = event.clientY;
          const local = p.matrixTransform(svg.getScreenCTM()!.inverse());
          drag.current = { id: node.id, x: local.x - node.x, y: local.y - node.y, pointer: event.pointerId };
          svg.setPointerCapture(event.pointerId);
        }}>
        <title>{node.label || element?.name || node.type} ({node.id})</title>
        <rect className="native-hit-target" x="-8" y="-12" width="176" height="84" />
        <rect width="160" height="58" rx="8" /><text x="12" y="23">{(node.label || element?.name || node.type).slice(0, 23)}</text>
        <text className="node-detail" x="12" y="43">{node.region} · {node.units} units{state ? ` · ${Math.round(state.util * 100)}% busy` : ''}</text>
      </g>;
    })}
  </svg></>;
}
function NativeEditor({ session, selected, onSelect, edit }: {
  session: NativePracticeSession; selected: string; onSelect: (id: string) => void; edit: (action: () => void) => void;
}) {
  const [query, setQuery] = useState(''), [type, setType] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState('');
  const graph = session.graph, node = graph.nodes.find(value => value.id === selected);
  const elements = session.catalog.elements.filter(element => `${element.name} ${element.kind}`.toLowerCase().includes(query.toLowerCase()));
  return <aside className="root-practice-editor" aria-label="Native design controls">
    <label>Inspect native part<select className="field" value={selected} onChange={event => onSelect(event.target.value)}>
      <option value="">Choose a part to inspect</option>{graph.nodes.map(value => <option key={value.id} value={value.id}>
        {session.catalog.elementById.get(value.type)?.name} ({value.id})</option>)}</select></label>
    {!session.canEdit && <div><p>The native day’s design is retained. Stage changes do not reset it.</p>
      <button className="btn" disabled={session.running} onClick={() => edit(() => session.revise())}>Revise for a new day</button>
      <p>This explicit action starts a new native trial at 00:00; the last completed result remains available.</p></div>}
    <fieldset disabled={!session.canEdit}><legend>Add native part</legend>
      <label>Find native parts<input className="field" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label>Native part<select className="field" value={type} onChange={event => setType(event.target.value)}>
        <option value="">Choose a supported native part</option>{elements.map(element => <option key={element.id} value={element.id}>{element.name}</option>)}</select></label>
      <button className="btn" disabled={!type} onClick={() => edit(() => onSelect(session.add(type)))}>Add native part</button>
    </fieldset>
    <fieldset disabled={!session.canEdit}><legend>Connect native parts</legend>
      <label>From<select className="field" value={from} onChange={event => setFrom(event.target.value)}><option value="">Choose source</option>
        {graph.nodes.map(value => <option key={value.id} value={value.id}>{session.catalog.elementById.get(value.type)?.name} ({value.id})</option>)}</select></label>
      <label>To<select className="field" value={to} onChange={event => setTo(event.target.value)}><option value="">Choose destination</option>
        {graph.nodes.map(value => <option key={value.id} value={value.id}>{session.catalog.elementById.get(value.type)?.name} ({value.id})</option>)}</select></label>
      <button className="btn" disabled={!from || !to} onClick={() => edit(() => session.connect(from, to))}>Connect parts</button>
      {graph.edges.map(edge => <div className="root-practice-link" key={edge.id}><span>{edge.from} → {edge.to} · {edge.kind}</span>
        <button className="btn" aria-label={`Remove connection ${edge.from} to ${edge.to}`} onClick={() => edit(() => session.disconnect(edge.id))}>Remove</button></div>)}
    </fieldset>
    {node && <fieldset disabled={!session.canEdit}><legend>{session.catalog.elementById.get(node.type)?.name} ({node.id})</legend>
      {(session.catalog.elementById.get(node.type)?.knobs || []).map(knob =>
        <NativeKnob key={`${node.id}:${knob}`} session={session} node={node} knob={knob} edit={edit} />)}
      <button className="btn" disabled={node.locked} onClick={() => edit(() => { session.remove(node.id); onSelect(''); })}>Remove selected part</button>
    </fieldset>}
    <details><summary>Native graph validation</summary><ul>{session.validate().map((issue, index) =>
      <li key={`${issue.code}:${index}`}>{issue.message || issue.text || issue.code}</li>)}</ul></details>
  </aside>;
}
function NativeKnob({ session, node, knob, edit }: { session: NativePracticeSession; node: NativeNode; knob: string; edit: (action: () => void) => void }) {
  const definition = session.catalog.knobs[knob], value = node[knob] ?? node.knobs[knob] ?? definition?.default;
  const [draft, setDraft] = useState(JSON.stringify(value ?? {}));
  useEffect(() => { setDraft(JSON.stringify(value ?? {})); }, [value]);
  if (!definition) return null;
  const set = (next: unknown) => edit(() => session.setKnob(node.id, knob, next));
  if (definition.type === 'bool') return <label className="root-practice-checkbox"><input type="checkbox" checked={!!value} onChange={event => set(event.target.checked)} />{definition.label}</label>;
  if (definition.type === 'enum' || definition.type === 'region') {
    const options = definition.type === 'region' ? session.catalog.world.regions.map(region => region.id) : definition.options || [];
    return <label>{definition.label}<select className="field" value={String(value)} onChange={event =>
      set(options.find(option => String(option) === event.target.value) ?? event.target.value)}>
      {options.map(option => <option key={String(option)} value={String(option)}>{String(option)}</option>)}</select></label>;
  }
  if (definition.type === 'object') return <label>{definition.label} (native JSON)<textarea className="field" rows={3} value={draft}
    onChange={event => setDraft(event.target.value)} onBlur={() => edit(() => session.setKnob(node.id, knob, JSON.parse(draft)))} /></label>;
  return <label>{definition.label}<input className="field" type="number" value={Number(value || 0)}
    min={knob === 'units' ? session.catalog.elementById.get(node.type)?.units.min : definition.min}
    max={knob === 'units' ? session.catalog.elementById.get(node.type)?.units.max : definition.max}
    step={definition.type === 'int' ? 1 : 'any'} onChange={event => { if (event.target.value) set(Number(event.target.value)); }} /></label>;
}
function NativeEvaluate({ session }: { session: NativePracticeSession }) {
  const outcome = session.outcome;
  if (!outcome) return <div className="root-practice-evaluate"><h3>Evaluate</h3><p>No completed native day exists for this activity. Run the fixed day explicitly; preview flow and partial captures cannot pass its goals.</p></div>;
  const result = outcome.result, assessment = outcome.assessment;
  const hasLatency = Object.values(result.slo.latency.byType || {}).some(row => row.measured);
  return <div className="root-practice-evaluate"><h3>Evaluate this native day</h3>
    <p>{outcome.provenance === 'saved-native-attempt' ? 'Historical native result; its graph and evidence are retained, but its engine clock was not restored.' :
      'Completed seeded native day. These are native logical-flow model outcomes, not primary measured-run cohorts.'}</p>
    {session.phase !== 'done' && <p>This retained result belongs to the previous completed day, not the current unrun or incomplete native trial.</p>}
    <p><strong>{assessment ? `Native goals ${assessment.verdict} · native-goals-v1` : 'Saved legacy result · not regraded as native-goals-v1'}</strong></p>
    <table><caption>Native day goals and actual model outcomes</caption><thead><tr><th scope="col">Goal</th><th scope="col">Outcome</th><th scope="col">Check</th></tr></thead>
      <tbody><tr><th scope="row">Availability</th><td>{(result.slo.availability.actual * 100).toFixed(3)}% / {(result.slo.availability.target * 100).toFixed(3)}% target</td><td>{check(assessment?.checks.availability)}</td></tr>
        <tr><th scope="row">Successful-request native latency</th><td>{hasLatency ?
          <>Worst modeled p99 {result.slo.latency.worstP99Ms} ms · {(result.slo.latency.shareOk * 100).toFixed(2)}% within native targets</> :
          'No served native latency evidence'}</td><td>{check(assessment?.checks.latency)}</td></tr>
        <tr><th scope="row">Data safety</th><td>{result.slo.safety.lostWrites} lost writes · {result.slo.safety.duplicates} duplicate effects · {result.slo.safety.staleReads} stale reads
          {!!result.slo.safety.compliance?.failed?.length && <p>Missing native controls: {result.slo.safety.compliance.failed.join(', ')}.</p>}
          {!!result.slo.safety.promiseFailures?.length && <ul>{result.slo.safety.promiseFailures.map((failure, index) => <li key={index}>{failure.message}</li>)}</ul>}
        </td><td>{check(assessment?.checks.safety)}</td></tr></tbody></table>
    <NativeDayChart result={result} />
    <details><summary>Captured native run design</summary><ul>{outcome.runGraph.nodes.map(node =>
      <li key={node.id}>{node.label || session.catalog.elementById.get(node.type)?.name || node.type} ({node.id}) · {node.region} · {node.units} units</li>)}</ul>
      <ul>{outcome.runGraph.edges.map(edge => <li key={edge.id}>{edge.from} → {edge.to} · {edge.kind}</li>)}</ul></details>
    <details><summary>Native per-type latency evidence</summary><table><thead><tr><th scope="col">Request</th><th scope="col">Served logical count</th><th scope="col">Native p99</th></tr></thead>
      <tbody>{Object.entries(result.slo.latency.byType || {}).map(([id, row]) => <tr key={id}><th scope="row">{nativeRequestName(id)}</th><td>{row.servedCount?.toLocaleString() || 'Unavailable'}</td><td>{row.measured ? `${row.p99Ms ?? 'Unavailable'} ms` : 'No served native samples'}</td></tr>)}</tbody></table></details>
    <p>Budget is excluded from native-goals-v1. No primary recorder output, estimated preview or incomplete native day is written as an official native verdict.
      The native engine models logical flow; it does not execute application protocols or certify implementation-level correctness.</p>
  </div>;
}
const check = (value: boolean | null | undefined) => value === true ? 'Met' : value === false ? 'Missed' : 'Inconclusive';
function NativeDayChart({ result }: { result: NativeDayResult }) {
  const rows = result.timeline || [], max = Math.max(1, ...rows.map(row => row.offeredRps));
  const line = (key: 'offeredRps' | 'successRps') => rows.map((row, index) => `${24 + index * 24},${155 - row[key] / max * 130}`).join(' ');
  return <figure className="root-practice-day-chart"><figcaption>Actual native hourly offered / successful logical flow</figcaption>
    <svg viewBox="0 0 620 184" role="img" aria-label="Completed native day hourly flow, with equivalent values in the table">
      <line x1="24" y1="155" x2="595" y2="155" /><polyline className="offered" points={line('offeredRps')} />
      <polyline className="successful" points={line('successRps')} /><text x="24" y="177">00:00</text><text x="550" y="177">23:00</text></svg>
    <p>Dashed: offered flow. Solid: successful flow. Rates average each native model hour.</p>
    <details><summary>Hourly native flow values</summary><table><thead><tr><th scope="col">Hour</th><th scope="col">Offered req/s</th><th scope="col">Successful req/s</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.hour}><th scope="row">{String(row.hour).padStart(2, '0')}:00</th><td>{row.offeredRps}</td><td>{row.successRps}</td></tr>)}</tbody></table></details>
  </figure>;
}
