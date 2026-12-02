// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useEffect, useMemo, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ChaosWorkbench } from './ChaosWorkbench';
import { slowable } from './Inspector';
import type { ManualFaultTarget } from './faultWiring';
import { DEFAULT_PAUSE_MS, faultActionsFor, faultViewFor } from './faultWiring';
import { applyFaultChange, undoableFaultActions } from './faultUndo';
import type { FaultChange } from './faultUndo';
import { Engine } from '../sim/engine';
import { PRESETS, makeNode } from '../sim/presets';
import type { SimSnapshot, Topology } from '../sim/types';

/**
 * Stall and Cut answers only: choose a part or cable in Chaos lab, press
 * the button, and read the result back from the engine and the workbench.
 * Wired through the same faultViewFor, faultActionsFor and
 * undoableFaultActions the shell uses.
 */

class FakePointerEvent extends MouseEvent {
  pointerId: number;
  pointerType: string;
  width = 1;
  height = 1;
  constructor(
    type: string,
    init: MouseEventInit & { pointerId?: number; pointerType?: string } = {},
  ) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? 'mouse';
  }
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  vi.stubGlobal('PointerEvent', FakePointerEvent);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

function press(el: Element): void {
  const at = { bubbles: true, cancelable: true, button: 0, clientX: 10, clientY: 10 };
  act(() => {
    el.dispatchEvent(new FakePointerEvent('pointerdown', { ...at, buttons: 1 }));
    el.dispatchEvent(new MouseEvent('mousedown', { ...at, buttons: 1 }));
  });
  act(() => {
    el.dispatchEvent(new FakePointerEvent('pointerup', { ...at, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('mouseup', { ...at, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('click', { ...at, buttons: 0 }));
  });
}

const entries: FaultChange[] = [];
let refresh: () => void = () => {};

function Harness({ engine, topology }: { engine: Engine; topology: Topology }) {
  const [snapshot, setSnapshot] = useState<SimSnapshot>(() => engine.snapshot());
  const [target, setTarget] = useState<ManualFaultTarget | null>(null);
  const sel = new Set(target ? [target.id] : []);
  // Lets a test show a moment it advanced the engine to by hand.
  useEffect(() => {
    refresh = () => setSnapshot(engine.snapshot());
  }, [engine]);
  const nodes = topology.nodes.filter((n) => sel.has(n.id));
  const node = nodes.length === 1 ? (nodes[0] ?? null) : null;
  const actions = useMemo(
    () =>
      undoableFaultActions(
        engine,
        faultActionsFor(engine, () => setSnapshot(engine.snapshot())),
        {
          history: { commitFault: (_label, _before, change) => entries.push(change) },
          before: {
            topology,
            selectedIds: new Set(),
            rps: 0,
            presetId: null,
            challengeId: null,
          },
        },
      ),
    [engine, topology],
  );
  const faults = {
    ...faultViewFor(engine, topology, snapshot, {
      node,
      nodeCount: nodes.length,
      edgeCount: sel.size - nodes.length,
      ids: sel,
    }),
    ...actions,
  };
  return (
    <ChaosWorkbench
      topology={topology}
      workloadSeed={1}
      onConfig={() => {}}
      onStart={() => ({ ok: true })}
      onStop={() => {}}
      onClose={() => {}}
      onSpare={() => {}}
      manual={{
        target,
        onTarget: setTarget,
        faults,
        canSlow: node ? slowable(node.kind) : false,
        instances: node ? snapshot.nodes[node.id]?.instances : undefined,
      }}
    />
  );
}

function mount(): { engine: Engine; topology: Topology } {
  const preset = PRESETS.find((p) => p.id === 'circuit-breaker');
  if (!preset) throw new Error('circuit-breaker preset missing');
  const topology: Topology = {
    ...preset.topology,
    nodes: preset.topology.nodes.map((node) =>
      node.id === 'api'
        ? { ...node, config: { ...node.config, timeoutMs: 0, hostControls: undefined } }
        : node,
    ),
  };
  const engine = new Engine(topology);
  // Two seconds in, so recorded entries carry a time that is not zero.
  for (let i = 0; i < 20; i++) engine.advance(100);
  act(() => root.render(<Harness engine={engine} topology={topology} />));
  return { engine, topology };
}

function controllerTopology(): Topology {
  return {
    nodes: [
      { ...makeNode('autoscaler', 0, 0), id: 'scaler' },
      { ...makeNode('service', 240, 0), id: 'api' },
    ],
    edges: [{ id: 'scaler->api', from: 'scaler', to: 'api', weight: 1, control: true }],
  };
}

function selectTarget(kind: 'node' | 'edge', id: string): void {
  const select = container.querySelector<HTMLSelectElement>(
    'select[aria-label="Manual fault target"]',
  )!;
  act(() => {
    select.value = `${kind}:${id}`;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(select.value).toBe(`${kind}:${id}`);
}

function button(name: string): HTMLButtonElement | undefined {
  return [
    ...container.querySelectorAll<HTMLButtonElement>('.chaos-workbench button'),
  ].find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name);
}

/** Picks a fault in the segmented row with a real press on its segment. */
function fault(name: string): void {
  const opt = [...container.querySelectorAll<HTMLLabelElement>('.ins-seg-opt')].find(
    (l) => l.textContent?.replace(', in force', '').trim() === name,
  );
  const input = opt?.querySelector('input');
  if (!input) throw new Error(`no fault "${name}" in the row`);
  press(input);
}

function offers(name: string): boolean {
  return [...container.querySelectorAll('.ins-seg-opt')].some(
    (l) => l.textContent?.replace(', in force', '').trim() === name,
  );
}

function statuses(): string[] {
  return [...container.querySelectorAll('.ins-fault-status')].map(
    (p) => p.textContent ?? '',
  );
}

describe('Stall, on a selected part', () => {
  it('records a pause of the chosen length, says so, and it ends by itself', () => {
    entries.length = 0;
    const { engine } = mount();
    selectTarget('node', 'payments');
    fault('Stall');
    const select = container.querySelector<HTMLSelectElement>('select[id$="-pause"]');
    if (!select) throw new Error('no Stall for select');
    expect(Number(select.value)).toBe(DEFAULT_PAUSE_MS);
    expect([...select.options].map((o) => o.textContent)).toEqual([
      '0.2s',
      '0.5s',
      '1s',
      '2s',
      '5s',
    ]);
    act(() => {
      select.value = '1000';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const pause = button('Stall');
    if (!pause) throw new Error('no Stall button');
    const now = engine.snapshot().system.timeMs;
    press(pause);
    expect(engine.faultSchedule()).toEqual([
      {
        atMs: now,
        action: 'inject',
        nodeId: 'payments',
        kind: 'pause',
        opts: { pauseMs: 1000 },
      },
    ]);
    expect(statuses()[0]).toBe(
      "Stalled since 2.0s, until 3.0s. It keeps its work but does none of it, and new requests wait at the door. Callers' timeouts keep running, so they may give up and send the same request again.",
    );
    // A second press while paused changes nothing.
    expect(pause.getAttribute('aria-disabled')).toBe('true');
    press(pause);
    expect(engine.faultSchedule()).toHaveLength(1);
    expect(entries.map((e) => e.target)).toEqual(['node']);

    for (let i = 0; i < 11; i++) engine.advance(100);
    act(() => refresh());
    expect(engine.activeFailures()).toEqual([]);
    expect(statuses()[0]).toBe('Working normally.');
  });

  it('undoes a pause by letting it carry on now', () => {
    entries.length = 0;
    const { engine } = mount();
    selectTarget('node', 'payments');
    fault('Stall');
    const pause = button('Stall');
    if (!pause) throw new Error('no Stall button');
    press(pause);
    engine.advance(100);
    const entry = entries[0];
    if (!entry) throw new Error('no entry');
    applyFaultChange(engine, entry, 'undo', engine.now, () => {});
    expect(engine.activeFailures()).toEqual([]);
    expect(engine.faultSchedule().map((f) => f.action)).toEqual(['inject', 'clear']);
  });

  it('is not offered on the client, which serves nothing', () => {
    mount();
    selectTarget('node', 'client');
    expect(button('Crash')).toBeDefined();
    expect(offers('Crash')).toBe(true);
    expect(offers('Stall')).toBe(false);
    expect(button('Stall')).toBeUndefined();
  });
});

describe('Cut answers only, on a selected cable', () => {
  it('loses the answers, says so, and Let answers back stops it', () => {
    entries.length = 0;
    const { engine } = mount();
    selectTarget('edge', 'api->payments');
    const cut = button('Cut answers only');
    if (!cut) throw new Error('no Cut answers only button');
    const now = engine.snapshot().system.timeMs;
    press(cut);
    expect(engine.faultSchedule()).toEqual([
      { atMs: now, action: 'cut-replies', edgeId: 'api->payments' },
    ]);
    expect(statuses()[1]).toMatch(
      /^Losing every answer back across it since 2\.0s, 0 answers so far\. Requests still get through and do their work\. The caller /,
    );
    // The cable itself still carries requests.
    expect(statuses()[0]).toBe('Requests get through.');
    expect(button('Cut answers only')).toBeUndefined();

    const back = button('Let answers back');
    if (!back) throw new Error('no Let answers back button');
    press(back);
    expect(engine.faultSchedule().at(-1)).toEqual({
      atMs: now,
      action: 'restore-replies',
      edgeId: 'api->payments',
    });
    expect(engine.activeReplyCuts()).toEqual([]);
    // This fixture's caller has no timeout, so its lost replies remain waiting.
    // Advance so it has answers to lose, cut and restore again, and read.
    press(button('Cut answers only') as HTMLButtonElement);
    for (let i = 0; i < 10; i++) engine.advance(100);
    act(() => refresh());
    press(button('Let answers back') as HTMLButtonElement);
    const waiting = engine.strandedReplies()[0]?.waiting ?? 0;
    expect(waiting).toBeGreaterThan(0);
    expect(statuses()).toEqual([
      'Requests get through.',
      `Answers get through again, but ${waiting} calls are still waiting for answers it lost. The caller has no timeout, so they wait for good and each keeps a slot. Crash and fix the caller, or Reset, to free them.`,
    ]);
    // Undo below works on the first restore.
    entries.splice(2);

    expect(entries.map((e) => e.target)).toEqual(['replies', 'replies']);
    const last = entries[1];
    if (!last) throw new Error('no entry');
    applyFaultChange(engine, last, 'undo', now, () => {});
    expect(engine.activeReplyCuts().map((r) => r.edgeId)).toEqual(['api->payments']);
  });

  it('keeps its status lines mounted, so a screen reader hears them change', () => {
    mount();
    selectTarget('edge', 'api->payments');
    const live = () =>
      [...container.querySelectorAll('#chaos-panel-manual [role="status"]')].map(
        (p) => p.textContent,
      );
    const before = container.querySelectorAll('#chaos-panel-manual [role="status"]');
    expect(live()).toEqual(['Connected.', '', '']);
    press(button('Cut answers only') as HTMLButtonElement);
    const after = container.querySelectorAll('#chaos-panel-manual [role="status"]');
    // The same three elements, with only their words changed.
    expect([...after]).toEqual([...before]);
    expect(live()[2]).toMatch(/^Losing every answer back/);
  });

  it('is not offered on a controller cable, which carries no requests', () => {
    const topology = controllerTopology();
    const engine = new Engine(topology);
    act(() => root.render(<Harness engine={engine} topology={topology} />));
    selectTarget('edge', 'scaler->api');
    expect(button('Cut connection')).toBeDefined();
    expect(button('Cut answers only')).toBeUndefined();
  });
});

describe('cable faults from a part, without selecting the connection', () => {
  it('duplicates and cuts answers from the connection list, and stops them again', () => {
    entries.length = 0;
    const { engine } = mount();
    selectTarget('node', 'payments');
    // The rarer cable faults sit behind the row's menu.
    expect(button('Duplicate 5% of requests from API Server')).toBeUndefined();
    press(button('More for the connection from API Server') as HTMLButtonElement);
    const dup = button('Duplicate 5% of requests from API Server');
    if (!dup) throw new Error('no Duplicate in the connection list');
    // A real button, so Tab reaches it.
    expect(dup.tagName).toBe('BUTTON');
    const now = engine.snapshot().system.timeMs;
    press(dup);
    expect(engine.faultSchedule()).toEqual([
      { atMs: now, action: 'duplicate', edgeId: 'api->payments', rate: 0.05 },
    ]);
    const once = button('Deliver once from API Server');
    if (!once) throw new Error('no Deliver once in the connection list');
    press(once);
    expect(engine.activeDuplicates()).toEqual([]);

    const cut = button('Cut answers only from API Server');
    if (!cut) throw new Error('no Cut answers in the connection list');
    press(cut);
    expect(engine.activeReplyCuts().map((r) => r.edgeId)).toEqual(['api->payments']);
    press(button('Let answers back from API Server') as HTMLButtonElement);
    expect(engine.activeReplyCuts()).toEqual([]);
    expect(engine.faultSchedule().map((f) => f.action)).toEqual([
      'duplicate',
      'undup',
      'cut-replies',
      'restore-replies',
    ]);
    expect(entries.map((e) => e.target)).toEqual(['dup', 'dup', 'replies', 'replies']);
  });

  it('offers only Cut connection on a controller cable', () => {
    const topology = controllerTopology();
    const engine = new Engine(topology);
    act(() => root.render(<Harness engine={engine} topology={topology} />));
    selectTarget('node', 'api');
    const row = [...container.querySelectorAll('.ins-fault-cable')].find((li) =>
      li.textContent?.startsWith('From Autoscaler'),
    );
    if (!row) throw new Error('no autoscaler cable row');
    expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Cut',
    ]);
  });
});
