// @vitest-environment jsdom
import { act, useState, type MutableRefObject, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RootPracticeWorkspace, type RootPracticeTransport, type RootPracticeRuntimeState } from './RootPracticeWorkspace';
import type { PracticeStage } from '../practice/scenario-catalog';
import { readPracticeAttempt } from '../practice/scenario-catalog';
import type { NativeDayResult } from '../practice/native-practice-session';
const roots: Root[] = [];
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => localStorage.clear());
afterEach(async () => { await act(async () => roots.splice(0).forEach(root => root.unmount())); document.body.replaceChildren(); });
async function mount(node: ReactNode) {
  const host = document.createElement('div'); document.body.appendChild(host);
  const root = createRoot(host); roots.push(root);
  await act(async () => root.render(node));
  return { host, async render(next: ReactNode) { await act(async () => root.render(next)); } };
}
async function until(check: () => boolean, timeout = 20000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout) throw new Error('Native UI did not reach its expected state.');
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  }
}
function button(host: HTMLElement, text: string) {
  const found = [...host.querySelectorAll('button')].find(node => node.textContent === text);
  if (!found) throw new Error(`Missing native button: ${text}`);
  return found;
}
it('does not create an attempt while inactive, then renders actual native design controls under a parent-owned transport', async () => {
  const transport: MutableRefObject<RootPracticeTransport | null> = { current: null };
  const view = await mount(<RootPracticeWorkspace active={false} scenarioId="payments-checkout" stage="design"
    transportRef={transport} onStage={() => {}} onReturn={() => {}} />);
  expect(localStorage.length).toBe(0);
  expect(transport.current).toBeNull();
  await view.render(<RootPracticeWorkspace active scenarioId="payments-checkout" stage="design"
    transportRef={transport} onStage={() => {}} onReturn={() => {}} />);
  await until(() => !!view.host.querySelector('h2'));
  expect(view.host.querySelector('h2')?.textContent).toBe('Checkout payments');
  expect(view.host.querySelector('[role=group][aria-label="Native scenario graph"]')).toBeTruthy();
  expect(view.host.querySelector('header,[role=banner],nav')).toBeNull();
  const field = [...view.host.querySelectorAll('label')].find(label => label.textContent?.startsWith('Native part'))?.querySelector('select');
  expect(field).toBeTruthy();
  await act(async () => { field!.value = 'vm-fleet'; field!.dispatchEvent(new Event('change', { bubbles: true })); });
  await act(async () => button(view.host, 'Add native part').click());
  const saved = readPracticeAttempt('payments-checkout');
  expect(saved?.graph.nodes.some(node => node.type === 'vm-fleet')).toBe(true);
  expect(saved?.canResumeClock).toBe(false);
  expect(typeof transport.current?.fit).toBe('function');
  const keys = localStorage.length;
  await view.render(<RootPracticeWorkspace active scenarioId="payments-checkout" attemptId={saved!.attemptId} stage="design"
    transportRef={transport} onStage={() => {}} onReturn={() => {}} />);
  expect(localStorage.length).toBe(keys);
  expect(readPracticeAttempt('payments-checkout')?.attemptId).toBe(saved!.attemptId);
  await view.render(<RootPracticeWorkspace active={false} scenarioId="payments-checkout" stage="design"
    transportRef={transport} onStage={() => {}} onReturn={() => {}} />);
  expect(transport.current).toBeNull();
});
it('runs an actual native day only through explicit transport, evaluates it and preserves an edited primary session', async () => {
  localStorage.setItem('breakscale.session.v1', '{"edited":"cache","ttl":0}');
  const transport: MutableRefObject<RootPracticeTransport | null> = { current: null };
  const returned = vi.fn(), states: RootPracticeRuntimeState[] = [];
  function Harness() {
    const [stage, setStage] = useState<PracticeStage>('goals');
    return <RootPracticeWorkspace active scenarioId="url-shortener" stage={stage} onStage={setStage}
      onReturn={returned} transportRef={transport} onRuntimeState={state => states.push(state)} />;
  }
  const { host } = await mount(<Harness />);
  await until(() => host.querySelector('h3')?.textContent === 'Set requirements');
  expect(localStorage.getItem('hotpath.v1.native.assessments.v1')).toBeNull();
  await act(async () => transport.current?.toggleRun());
  await until(() => host.querySelector('h3')?.textContent === 'Evaluate this native day');
  expect(host.textContent).toContain('Completed seeded native day');
  expect(host.textContent).toContain('Native day goals and actual model outcomes');
  expect(host.textContent).toContain('No served native latency evidence');
  expect(host.querySelector('[role=img][aria-label^="Completed native day hourly flow"]')).toBeTruthy();
  expect(states.at(-1)?.clockS).toBe(86400);
  expect(states.at(-1)?.phase).toBe('done');
  expect(localStorage.getItem('breakscale.session.v1')).toBe('{"edited":"cache","ttl":0}');
  await act(async () => button(host, 'Return to Learn').click());
  expect(returned).toHaveBeenCalledOnce();
  expect(JSON.parse(localStorage.getItem('hotpath.v1.native.assessments.v1')!)['practice:url-shortener:practice'].attempts).toBe(1);
});
it('shows actual missing native controls when zero lost writes alone does not meet the safety goal', async () => {
  const transport: MutableRefObject<RootPracticeTransport | null> = { current: null };
  function Harness() {
    const [stage, setStage] = useState<PracticeStage>('design');
    return <RootPracticeWorkspace active scenarioId="payments-checkout" stage={stage} onStage={setStage}
      onReturn={() => {}} transportRef={transport} />;
  }
  const { host } = await mount(<Harness />);
  await until(() => !!transport.current);
  await act(async () => transport.current?.toggleRun());
  await until(() => host.querySelector('h3')?.textContent === 'Evaluate this native day');
  const saved = readPracticeAttempt('payments-checkout')?.captured;
  const state = saved?.fields as { rootNativeState: { result: NativeDayResult } };
  const safety = state.rootNativeState.result.slo.safety;
  expect(safety.lostWrites).toBe(0);
  expect(safety.compliance?.failed.length).toBeGreaterThan(0);
  expect(host.textContent).toContain(`Missing native controls: ${safety.compliance!.failed.join(', ')}`);
});
