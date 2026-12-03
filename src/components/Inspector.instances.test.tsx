// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Inspector } from './Inspector';
import { ChaosWorkbench } from './ChaosWorkbench';
import { faultActionsFor, faultViewFor } from './faultWiring';
import { Engine } from '../sim/engine';
import { makeNode } from '../sim/presets';
import { defaultHostControls } from '../sim/host-controls';
import type { SimNode, SimSnapshot, Topology } from '../sim/types';

/**
 * The fleet knobs and the fault that only a fleet has. `instances` and
 * `lockMs` were listed for their kinds but in no field group, so the panel
 * never drew them, and Crash one instance only means something on a node
 * with more than one machine.
 */

/** jsdom has no PointerEvent, so provide the parts the handlers read. */
class FakePointerEvent extends MouseEvent {
  pointerId: number;
  pointerType: string;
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

function labelled(text: string): HTMLInputElement | null {
  const label = [...container.querySelectorAll('label')].find(
    (l) => l.textContent?.trim() === text,
  );
  const id = label?.getAttribute('for');
  return id
    ? (container.querySelector(`#${CSS.escape(id)}`) as HTMLInputElement)
    : null;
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

function button(name: string): HTMLButtonElement | null {
  return (
    [...container.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === name,
    ) ?? null
  );
}

function db(instances: number): SimNode {
  const node = { ...makeNode('db', 200, 0), id: 'db' };
  node.config = { ...node.config, instances, capacity: 12 };
  return node;
}

function Harness({ engine, topology }: { engine: Engine; topology: Topology }) {
  const [snapshot, setSnapshot] = useState<SimSnapshot>(() => engine.snapshot());
  const [chaosOpen, setChaosOpen] = useState(false);
  const node = topology.nodes[1];
  const faults = {
    ...faultViewFor(engine, topology, snapshot, {
      node,
      nodeCount: 1,
      edgeCount: 0,
      ids: new Set([node.id]),
    }),
    ...faultActionsFor(engine, () => setSnapshot(engine.snapshot())),
  };
  return (
    <>
      <Inspector
        node={node}
        stats={snapshot.nodes[node.id] ?? null}
        onChange={() => {}}
        onDelete={() => {}}
        onRename={() => {}}
        faults={faults}
        onOpenChaos={() => setChaosOpen(true)}
      />
      {chaosOpen && (
        <ChaosWorkbench
          topology={topology}
          workloadSeed={1}
          onConfig={() => {}}
          onStart={() => ({ ok: true })}
          onStop={() => {}}
          onClose={() => setChaosOpen(false)}
          onSpare={() => {}}
          manual={{
            target: { kind: 'node', id: node.id },
            onTarget: () => {},
            faults,
            canSlow: true,
            instances: snapshot.nodes[node.id]?.instances,
          }}
        />
      )}
    </>
  );
}

function mount(instances: number): Engine {
  const client = { ...makeNode('client', 0, 0), id: 'client' };
  client.config = { ...client.config, rps: 300 };
  const topology: Topology = {
    nodes: [client, db(instances)],
    edges: [{ id: 'client->db', from: 'client', to: 'db', weight: 1 }],
  };
  const engine = new Engine(topology, 1);
  for (let i = 0; i < 20; i++) engine.advance(100);
  act(() => root.render(<Harness engine={engine} topology={topology} />));
  return engine;
}

describe('the fleet in the inspector', () => {
  it.each(['worker', 'service'] as const)(
    'keeps %s live, warming and paused counts separate from the editable baseline',
    (kind) => {
      const client = { ...makeNode('client', 0, 0), id: 'client' };
      client.config.rps = 3000;
      const node = { ...makeNode(kind, 200, 0), id: 'app' };
      const controls = defaultHostControls();
      controls.autoscaler!.enabled = true;
      Object.assign(controls.autoscaler!.config, {
        minCapacity: 1,
        maxCapacity: 5,
        targetUtil: 0.45,
        cooldownMs: 1000,
        warmupMs: 750,
      });
      Object.assign(node.config, {
        instances: 1,
        capacity: 1,
        serviceMs: 100,
        hostControls: controls,
      });
      const topology: Topology = {
        nodes: [client, node],
        edges: [{ id: 'in', from: client.id, to: node.id, weight: 1 }],
      };
      const saved = JSON.stringify(topology);
      const engine = new Engine(topology, 7);
      const onChange = vi.fn();
      const render = () =>
        act(() =>
          root.render(
            <Inspector
              node={node}
              stats={engine.snapshot().nodes.app}
              onChange={onChange}
              onDelete={() => {}}
              onRename={() => {}}
            />,
          ),
        );
      const openTab = (tab: 'settings' | 'metrics') => {
        const el = container.querySelector<HTMLButtonElement>(
          `[role="tab"][data-tab="${tab}"]`,
        );
        if (el && el.getAttribute('aria-selected') !== 'true') act(() => el.click());
      };
      const serving = () => {
        openTab('metrics');
        return [...container.querySelectorAll('.ins-stat')].find((row) =>
          row.textContent?.includes(
            kind === 'worker' ? 'VM instances serving now' : 'Pod replicas serving now',
          ),
        )?.textContent;
      };
      render();
      expect(serving()).toContain('1');
      let sawWarming = false;
      while (engine.now < 10000 && engine.snapshot().nodes.app.instances !== 5) {
        engine.advance(100);
        const stats = engine.snapshot().nodes.app;
        const pending =
          stats.instancesPending ??
          stats.hostControls?.autoscaler?.pendingInstances ??
          0;
        if (pending > 0 && !sawWarming) {
          render();
          expect(serving()).toContain(String(stats.instances));
          expect(container.textContent).toContain('Booting now');
          expect(container.textContent).toContain('Autoscaler desired instances');
          expect(container.textContent).toContain('warming');
          openTab('settings');
          expect(labelled('Starting instances')?.value).toBe('1');
          sawWarming = true;
        }
      }
      expect(sawWarming).toBe(true);
      expect(engine.snapshot().nodes.app.instances).toBe(5);
      render();
      expect(serving()).toContain('5');
      expect(container.textContent).toContain(
        '5 serving / 5 allocated · 1 starting',
      );
      openTab('settings');
      expect(labelled('Starting instances')?.value).toBe('1');
      expect(container.querySelector('.ins-live-instances')?.textContent).toContain(
        'Running now: 5',
      );
      expect(container.querySelector('.ins-live-instances')?.textContent).toContain(
        'autoscaled from starting count 1; Reset restores 1',
      );
      const pausedAt = engine.now;
      render();
      expect(serving()).toContain('5');
      expect(engine.now).toBe(pausedAt);
      expect(onChange).not.toHaveBeenCalled();
      expect(JSON.stringify(topology)).toBe(saved);
      expect(controls.autoscaler!.config.minCapacity).toBe(1);
      expect(controls.autoscaler!.config.maxCapacity).toBe(5);
      openTab('settings');
      press(container.querySelector(`[aria-label="Increase Starting instances"]`)!);
      expect(onChange).toHaveBeenLastCalledWith('app', { instances: 2 });
      expect(labelled('Starting instances')?.value).toBe('1');
      expect(engine.now).toBe(pausedAt);
      // Reload/reset starts from the saved design, not the last autoscaled fleet.
      const reloaded = new Engine(JSON.parse(saved) as Topology, 7);
      expect(reloaded.snapshot().nodes.app.instances).toBe(1);
      expect(reloaded.now).toBe(0);
    },
  );

  it.each(['crash', 'restart'] as const)(
    'does not label a %s fleet as serving',
    (kind) => {
      const engine = mount(3);
      engine.injectFailure('db', kind);
      const node = db(3);
      const topology: Topology = { nodes: [makeNode('client', 0, 0), node], edges: [] };
      act(() =>
        root.render(<Harness key={kind} engine={engine} topology={topology} />),
      );
      act(() =>
        container
          .querySelector<HTMLButtonElement>('[role="tab"][data-tab="metrics"]')
          ?.click(),
      );
      expect(container.textContent).toContain('0 serving / 3 allocated');
      expect(container.textContent).toContain('Instances down3');
      expect(container.textContent).toContain('Instances serving0');
    },
  );

  it.each(['service', 'worker'] as const)(
    'labels the immediate running %s count as Instances without autoscaling',
    (kind) => {
      const node = makeNode(kind, 0, 0);
      node.config.instances = 32;
      const engine = new Engine({ nodes: [node], edges: [] }, 7);
      act(() =>
        root.render(
          <Inspector
            node={node}
            stats={engine.snapshot().nodes[node.id]}
            onChange={() => {}}
            onDelete={() => {}}
            onRename={() => {}}
          />,
        ),
      );
      expect(labelled('Instances')?.value).toBe('32');
      expect(labelled('Starting instances')).toBeNull();
      expect(container.querySelector('.ins-live-instances')).toBeNull();
      act(() =>
        container
          .querySelector<HTMLButtonElement>('[role="tab"][data-tab="metrics"]')
          ?.click(),
      );
      expect(container.textContent).toContain(
        `${kind === 'service' ? 'Pod replicas' : 'VM instances'} serving now32`,
      );
      expect(container.textContent).not.toContain(
        'paused runs retain the last snapshot',
      );
    },
  );

  it('explains the live fleet beside a connected legacy autoscaler baseline', () => {
    const node = makeNode('service', 0, 0);
    node.config.instances = 32;
    const scaler = makeNode('autoscaler', 240, 0);
    const topology: Topology = {
      nodes: [node, scaler],
      edges: [{ id: 'scale', from: scaler.id, to: node.id, weight: 1, control: true }],
    };
    const engine = new Engine(topology, 7);
    act(() =>
      root.render(
        <Inspector
          node={node}
          topology={topology}
          stats={{ ...engine.snapshot().nodes[node.id], instances: 3 }}
          onChange={() => {}}
          onDelete={() => {}}
          onRename={() => {}}
        />,
      ),
    );
    expect(labelled('Starting instances')?.value).toBe('32');
    expect(container.querySelector('.ins-live-instances')?.textContent).toContain(
      'Running now: 3 Pod replicas (autoscaled from starting count 32; Reset restores 32)',
    );
  });

  it('lets you set how many machines a database runs, and its lock wait', () => {
    const onChange = vi.fn();
    act(() =>
      root.render(
        <Inspector
          node={db(3)}
          stats={null}
          onChange={onChange}
          onDelete={() => {}}
          onRename={() => {}}
        />,
      ),
    );
    const instances = labelled('Instances');
    expect(instances?.value).toBe('3');
    expect(labelled('Lock wait per concurrent write')).not.toBeNull();
  });

  it('offers Crash one instance on a node with more than one machine', () => {
    const engine = mount(3);
    expect(container.querySelector('.ins .ins-seg')).toBeNull();
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[role="tab"][data-tab="metrics"]')
        ?.click(),
    );
    press(button('Open in Chaos lab')!);
    expect(engine.faultSchedule()).toEqual([]);
    fault('Crash one');
    const crashOne = button('Crash one instance');
    if (!crashOne) throw new Error('no Crash one instance button');
    expect(crashOne.getAttribute('aria-disabled')).toBe('false');
    press(crashOne);
    expect(engine.faultSchedule()).toEqual([
      { atMs: 2000, action: 'inject', nodeId: 'db', kind: 'crash-instance' },
    ]);
    expect(container.textContent).toContain('One instance crashed at');
    expect(button('One instance down')?.getAttribute('aria-disabled')).toBe('true');
    expect(button('One instance down')?.getAttribute('aria-pressed')).toBe('true');
    // The ceiling counts the machines still up.
    expect(container.textContent).toContain('2 running instances × 12 slots');
    expect(container.textContent).toContain('2 serving / 3 allocated · 3 starting');
    expect(container.textContent).toContain('Instances serving2');
    expect(container.textContent).toContain('anonymous concurrency pools');
  });

  it('does not offer it on a node with one machine, where it would be Crash', () => {
    const engine = mount(1);
    expect(button('Crash')).toBeNull();
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[role="tab"][data-tab="metrics"]')
        ?.click(),
    );
    press(button('Open in Chaos lab')!);
    expect(engine.faultSchedule()).toEqual([]);
    expect(button('Crash')).not.toBeNull();
    expect(container.querySelectorAll('.ins-seg-opt').length).toBeGreaterThan(0);
    expect(() => fault('Crash one')).toThrow();
    expect(button('Crash one instance')).toBeNull();
  });
});
