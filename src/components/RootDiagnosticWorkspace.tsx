import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { createNativeDiagnosticSession, type NativeDiagnosticSession } from '../learn/native-diagnostic-session';
import './RootPracticeWorkspace.css';
export interface RootDiagnosticTransport { beforeLeave: () => boolean }
export interface RootDiagnosticWorkspaceProps {
  active: boolean; lessonId: string; attemptId?: string; onReturn: () => void; onAttempt?: (id: string) => void;
  transportRef?: MutableRefObject<RootDiagnosticTransport | null>;
}
export function RootDiagnosticWorkspace(props: RootDiagnosticWorkspaceProps) {
  const callbacks = useRef(props); callbacks.current = props;
  const current = useRef<NativeDiagnosticSession | null>(null);
  const [session, setSession] = useState<NativeDiagnosticSession | null>(null);
  const [prediction, setPrediction] = useState(''), [error, setError] = useState(''), [, refresh] = useState(0);
  const [restart, setRestart] = useState(0);
  const lastRestart = useRef(0);
  useEffect(() => {
    if (!props.active) { current.current?.persist(); return; }
    const existing = current.current;
    if (existing?.lessonId === props.lessonId && lastRestart.current === restart &&
      (props.attemptId === existing.attemptId || props.attemptId === existing.resumedFrom || !props.attemptId && !existing.resumedFrom)) return;
    try {
      existing?.persist();
      const freshRound = lastRestart.current !== restart;
      const model = createNativeDiagnosticSession(props.lessonId, freshRound ? undefined : props.attemptId, { random: freshRound });
      current.current = model; lastRestart.current = restart; model.begin(); setSession(model); setPrediction(''); setError('');
      callbacks.current.onAttempt?.(model.attemptId);
    } catch (reason) { current.current = null; setSession(null); setError(String(reason)); }
  }, [props.active, props.lessonId, props.attemptId, restart]);
  useEffect(() => {
    if (!props.transportRef) return;
    props.transportRef.current = props.active && session ? { beforeLeave: () => {
      const ok = session.persist(); refresh(value => value + 1); return ok;
    } } : null;
    return () => { if (props.transportRef) props.transportRef.current = null; };
  }, [props.active, props.transportRef, session]);
  useEffect(() => () => { current.current?.persist(); }, []);
  if (!props.active) return null;
  const act = (action: () => void) => {
    try { action(); setError(''); refresh(value => value + 1); } catch (reason) { setError(String(reason)); }
  };
  const question = session?.question;
  const numeric = question?.kind === 'num' && !!question.calculation;
  const context = numeric ? question.q.replace(/^Calculate before choosing:\s*/, '')
    .replace(/(?:^|\s+)(?:Which|What|How|Choose)\b[^.!?]*[.!?]?\s*$/, '').trim() : '';
  const prompt = numeric ? question.calculation : question?.q;
  return <section className="root-practice-workspace root-diagnostic-workspace" aria-label="Diagnostic round">
    <h2>{session ? `${session.title} diagnostic review` : 'Diagnostic review'}</h2>
    <p>One decision at a time using the original lesson mechanisms. No simulator is running, and these results do not grade a native day or a primary measured run.</p>
    {error && <p role="alert">{error}</p>}
    {session && <>
      {session.saveError && <div role="alert">{session.saveError}<button className="btn" onClick={() => act(() => { session.retrySave(); })}>Retry diagnostic save</button></div>}
      <p>{session.daily ? `Today's review, ${session.date}` : 'Practice review'} · {session.finished ? session.total : session.index + 1}/{session.total} questions.</p>
      {session.total < 10 && <p>This short set covers {session.total} distinct studied or introductory mechanisms, including your selected topic. Completing more lessons makes the review pool larger.</p>}
      {question ? <div className="root-diagnostic-question">
        <h3>{question.lesson}</h3>
        {context && <p>{context}</p>}
        <p data-diagnostic-prompt>{prompt}</p>
        {question.measures && <p>What it measures: {question.measures}</p>}
        {!question.prediction ? <form onSubmit={event => {
          event.preventDefault(); act(() => session.commit(prediction));
        }}><label>{numeric ? 'Your calculation or prediction' : question.calculation || 'What do you expect, and why?'}<textarea className="field" aria-label="Your calculation or prediction"
            rows={3} value={prediction} onChange={event => setPrediction(event.target.value)} /></label>
          <button className="btn" disabled={!prediction.trim()}>Commit prediction and see choices</button></form> :
          <><p>Your prediction (not graded): {question.prediction}</p><div role="group" aria-label="Diagnostic answers">
            {question.choices.map((choice, index) => <button className="btn" key={choice} disabled={question.selected !== null}
              onClick={() => act(() => session.choose(index))}>{index + 1}. {choice}</button>)}</div></>}
        {question.feedback && <div role="status"><p>{question.feedback.correct ? 'Your choice is correct.' : 'Revisit your choice.'} Correct choice: {question.feedback.correctChoice}. {question.feedback.why}</p>
          <button className="btn" onClick={() => act(() => { session.next(); setPrediction(''); })}>{session.index + 1 === session.total ? 'See result' : 'Next question'}</button></div>}
        {!question.feedback && <button className="btn" disabled={!session.skipLeft || session.index >= session.total - 1}
          onClick={() => act(() => { session.skip(); setPrediction(''); })}>Skip ({session.skipLeft} left)</button>}
      </div> : <div role="status"><h3>Round done</h3><p>{session.result.right} of {session.result.total} correct. Longest run: {session.result.bestStreak} in a row.</p>
        <p>Drill day streak: {session.streak()}. Aggregate drill history remains separate from lesson completion and scenario grades.</p>
        <button className="btn" onClick={() => { setRestart(value => value + 1); }}>Another round</button></div>}
      <button className="btn" onClick={() => act(() => { if (session.persist()) callbacks.current.onReturn(); })}>Return to Learn</button>
    </>}
  </section>;
}
