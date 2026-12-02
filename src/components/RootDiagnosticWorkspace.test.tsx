// @vitest-environment jsdom
import { act, type MutableRefObject } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { RootDiagnosticWorkspace, type RootDiagnosticTransport } from './RootDiagnosticWorkspace';
import { readNativeDiagnosticAttempt } from '../learn/native-diagnostic-session';
import { rootLessons } from '../learn/root-learn';
import { buildPool, pickRound } from '../../learning/ui/shell/drill.js';
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
it('creates only on explicit launch, keeps the original prediction gate and accepts its URL identity without restarting', async () => {
  localStorage.clear();
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host), transport: MutableRefObject<RootDiagnosticTransport | null> = { current: null };
  let accepted = '';
  const props = { lessonId: 'copies-quorums', onReturn() {}, onAttempt(id: string) { accepted = id; }, transportRef: transport };
  try {
    await act(async () => root.render(<RootDiagnosticWorkspace {...props} active={false} />));
    expect(localStorage.length).toBe(0);
    await act(async () => root.render(<RootDiagnosticWorkspace {...props} active />));
    expect(accepted).toBeTruthy();
    expect(host.querySelector('header,nav')).toBeNull();
    expect(host.querySelector('[role=group]')).toBeNull();
    const first = accepted, saved = localStorage.getItem(first);
    await act(async () => root.render(<RootDiagnosticWorkspace {...props} active attemptId={first} />));
    expect(accepted).toBe(first); expect(localStorage.getItem(first)).toBe(saved);
    const input = host.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'I expect quorum intersection.');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(host.querySelector('[role=group]')).toBeTruthy();
    expect(host.textContent).not.toContain('Correct choice:');
    await act(async () => (host.querySelector('[role=group] button') as HTMLButtonElement).click());
    expect(host.textContent).toContain('Correct choice:');
    expect(readNativeDiagnosticAttempt('copies-quorums', accepted)?.index).toBe(0);
    expect(transport.current?.beforeLeave()).toBe(true);
    expect(localStorage.getItem('hotpath.v1.drill')).toBeNull();
    expect(localStorage.getItem('hotpath.v1.native.assessments.v1')).toBeNull();
  } finally { await act(async () => root.unmount()); host.remove(); localStorage.clear(); }
});
it('keeps the authored numeric latency question tied to its choices through prediction, feedback and saved resume', async () => {
  localStorage.clear();
  const lessonId = 'requests-and-latency';
  const question = pickRound(buildPool(rootLessons.filter(lesson => lesson.id === lessonId)), 1, () => 0)[0];
  expect(question.kind).toBe('num');
  const sourceKey = `hotpath.v1.native.diagnostic.attempt.${lessonId}.authored-numeric-latency`;
  const original = JSON.stringify({ version: 1, lessonId, date: '2026-11-26', daily: true, roundId: sourceKey,
    index: 0, skipLeft: 1, aggregateRecorded: false,
    questions: [{ question, prediction: '', selected: null }] });
  localStorage.setItem(sourceKey, original);
  const host = document.createElement('div'); document.body.append(host);
  let root = createRoot(host), accepted = '';
  const props = { lessonId, active: true, onReturn() {}, onAttempt(id: string) { accepted = id; } };
  const expectPrompt = () => {
    expect(host.querySelector('[data-diagnostic-prompt]')?.textContent).toBe(question.calculation);
    expect(host.textContent).toContain('The ocean trip takes 80 ms and database work takes 20 ms.');
    expect(host.textContent).not.toContain('Which change can get below 50 ms?');
  };
  try {
    await act(async () => root.render(<RootDiagnosticWorkspace {...props} attemptId={sourceKey} />));
    expectPrompt();
    expect(host.querySelector('[role=group]')).toBeNull();
    const input = host.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '80 ms plus 20 ms is 100 ms.');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expectPrompt();
    const choices = [...host.querySelectorAll<HTMLButtonElement>('[role=group] button')];
    expect(choices.map(button => button.textContent)).toEqual(question.choices.map((choice, index) => `${index + 1}. ${choice}`));
    expect(host.textContent).not.toContain('Correct choice:');
    await act(async () => choices[question.answer].click());
    expectPrompt();
    expect(host.textContent).toContain('Your choice is correct. Correct choice: 100 ms.');
    expect(localStorage.getItem(sourceKey)).toBe(original);
    const savedKey = accepted;
    await act(async () => root.unmount());
    root = createRoot(host);
    await act(async () => root.render(<RootDiagnosticWorkspace {...props} attemptId={savedKey} />));
    expectPrompt();
    expect(host.textContent).toContain('Your choice is correct. Correct choice: 100 ms.');
    expect([...host.querySelectorAll<HTMLButtonElement>('[role=group] button')].every(button => button.disabled)).toBe(true);
    expect(localStorage.getItem('hotpath.v1.drill')).toBeNull();
    expect(localStorage.getItem('hotpath.v1.native.assessments.v1')).toBeNull();
  } finally { await act(async () => root.unmount()); host.remove(); localStorage.clear(); }
});
