// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Inspector } from './Inspector';
import { takesCorrectness } from '../sim/behaviour';
import { makeNode } from '../sim/presets';
import { Engine } from '../sim/engine';
import { WIRE_KINDS, packTopology, unpackTopology } from '../share/wire';
import * as vendorHook from '../content/vendors/useVendor';
import { AWS } from '../content/vendors/aws';
import type { NodeConfig, NodeKind, NodeStats, SimNode } from '../sim/types';

/**
 * The correctness settings: shown where a call finishes its work, written
 * as 1 when on and removed when off, so a design that never used them
 * saves and shares exactly as before.
 */

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
});

function show(
  kind: NodeKind,
  patch: Partial<NodeConfig> = {},
  operationModelActive = false,
) {
  const n: SimNode = { ...makeNode(kind, 0, 0), id: 'x' };
  const node = { ...n, config: { ...n.config, ...patch } };
  const onChange = vi.fn();
  act(() =>
    root.render(
      <Inspector
        operationModelActive={operationModelActive}
        node={node}
        stats={null}
        onChange={onChange}
        onDelete={() => {}}
        onRename={() => {}}
      />,
    ),
  );
  return onChange;
}

function box(text: string): HTMLInputElement | null {
  const label = [...container.querySelectorAll('label.ins-toggle')].find((l) =>
    l.textContent?.includes(text),
  );
  return label?.querySelector('input') ?? null;
}

describe('Inspector: correctness', () => {
  it('separates configured partitions from retained snapshot readings until new telemetry arrives', () => {
    const base = makeNode('db', 0, 0);
    const node = {
      ...base,
      id: 'db',
      config: { ...base.config, databaseSharding: 1 as const, shardCount: 4 },
    };
    const initial = new Engine({ nodes: [node], edges: [] }).snapshot().nodes.db;
    const sampled: NodeStats = {
      ...initial,
      perInstance: [0.8, 0.6, 0.4, 0.2],
      maxShardUtilization: 0.8,
      minShardUtilization: 0.2,
      utilization: 0.5,
    };
    const untouched = structuredClone(sampled);
    const onChange = vi.fn();
    const render = (count: number, stats = sampled) => {
      act(() =>
        root.render(
          <Inspector
            node={{ ...node, config: { ...node.config, shardCount: count } }}
            stats={stats}
            onChange={onChange}
            onDelete={() => {}}
            onRename={() => {}}
          />,
        ),
      );
      const tab = container.querySelector<HTMLButtonElement>(
        '[role="tab"][data-tab="metrics"]',
      );
      if (tab && tab.getAttribute('aria-selected') !== 'true') {
        act(() => tab.click());
      }
    };
    const section = () =>
      [...container.querySelectorAll('section')].find(
        (element) =>
          element.querySelector('h2')?.textContent === 'Across the partitions',
      )!;
    const value = (label: string) =>
      [...section().querySelectorAll('.ins-stat')]
        .find((row) => row.querySelector('.row-k')?.textContent === label)
        ?.querySelector('.row-v')?.textContent;
    render(4);
    expect(value('Configured partitions')).toBe('4');
    expect(value('Snapshot partitions')).toBe('4');
    render(2);
    expect(value('Configured partitions')).toBe('2');
    expect(value('Snapshot partitions')).toBe('4');
    expect(section().textContent).toContain(
      'last snapshot of 4 partitions, not the current 2-partition configuration',
    );
    expect(value('Busiest one')).toBe('80%');
    expect(value('Quietest one')).toBe('20%');
    expect(value('Average')).toBe('50%');
    expect(sampled).toEqual(untouched);
    expect(onChange).not.toHaveBeenCalled();
    render(2, {
      ...sampled,
      perInstance: sampled.perInstance!.slice(0, 2),
      maxShardUtilization: 0.3,
      minShardUtilization: 0.1,
      utilization: 0.2,
    });
    expect(value('Snapshot partitions')).toBe('2');
    expect(value('Busiest one')).toBe('30%');
    expect(value('Average')).toBe('20%');
    expect(section().textContent).not.toContain('not the current');
    render(2, { ...sampled, perInstance: undefined });
    expect(value('Configured partitions')).toBe('2');
    expect(value('Snapshot partitions')).toBe('not available');
    expect(value('Busiest one')).toBeUndefined();
    expect(section().textContent).toContain(
      'Utilization is not inferred from configuration',
    );
  });

  it('derives partition capacity from active controls instead of hidden pool or stale snapshot fields', () => {
    const base = { ...makeNode('db', 0, 0), id: 'db' };
    const render = (patch: Partial<NodeConfig>) => {
      const node = {
        ...base,
        config: {
          ...base.config,
          capacity: 6,
          serviceMs: 30,
          databaseSharding: 1 as const,
          shardCount: 4,
          shardCapacity: 6,
          ...patch,
        },
      };
      const stats = {
        ...new Engine({ nodes: [node], edges: [] }).snapshot().nodes.db,
        instances: 4,
        arrivalRate: 100,
      };
      act(() =>
        root.render(
          <Inspector
            node={node}
            stats={stats}
            onChange={() => {}}
            onDelete={() => {}}
            onRename={() => {}}
          />,
        ),
      );
      const tab = container.querySelector<HTMLButtonElement>(
        '[role="tab"][data-tab="metrics"]',
      );
      if (tab && tab.getAttribute('aria-selected') !== 'true') {
        act(() => tab.click());
      }
    };
    const text = () => container.textContent ?? '';
    render({});
    expect(text()).toContain('800/s');
    expect(text()).toContain('4 partitions × 6 slots per partition');
    expect(text()).toContain('8×');
    render({ shardCapacity: 12 });
    expect(text()).toContain('1.6k/s');
    expect(text()).toContain('16×');
    render({ shardCount: 2, shardCapacity: 12 });
    expect(text()).toContain('800/s');
    expect(text()).toContain('2 partitions × 12 slots per partition');
    render({ shardCount: 2, shardCapacity: 12, serviceMs: 60 });
    expect(text()).toContain('400/s');
    expect(text()).not.toContain('Lock wait per write');
    expect(text()).not.toContain('Fleet units are anonymous');
    render({ databaseSharding: 0 });
    expect(text()).toContain('Derived service ceiling');
    expect(text()).toContain('4 instances × 6 slots');
    expect(text()).toContain('Lock wait per write');
  });

  it('does not offer an ineffective product-size action for generic Database partitions', () => {
    const vendor = vi.spyOn(vendorHook, 'useVendor').mockReturnValue(AWS);
    try {
      show('db', { databaseSharding: 1 });
      expect(container.querySelector('.vp-select')).toBeNull();
      expect(container.textContent).toContain('product-size presets do not configure');
      show('db');
      expect(container.querySelector('.vp-select')).not.toBeNull();
    } finally {
      vendor.mockRestore();
    }
  });
  it('exposes ingress reads as an essential Client control only while the profile is active', () => {
    show('client');
    const reads = () => {
      const label = [...container.querySelectorAll<HTMLLabelElement>('label')].find(
        (label) => label.textContent === 'Reads, as a share of traffic',
      );
      return label ? document.getElementById(label.htmlFor) : undefined;
    };
    expect(reads()).toBeUndefined();
    show('client', {}, true);
    expect(reads()).toBeDefined();
    expect(reads()?.closest('details')).toBeNull();
  });
  it('requires explicit profile application; cancel never changes the actual database', () => {
    const change = show('db');
    const select = (name: string, value: string) =>
      act(() => {
        const input = container.querySelector<HTMLSelectElement>(
          `select[aria-label="${name}"]`,
        )!;
        input.value = value;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    const click = (text: string) =>
      act(() => {
        const button = [...container.querySelectorAll('button')].find(
          (button) => button.textContent === text,
        );
        if (!button) throw new Error(`Missing ${text}`);
        button.click();
      });
    click('PostgreSQL 17');
    select('PostgreSQL read access path', '2');
    expect(change).not.toHaveBeenCalled();
    click('Cancel');
    expect(
      container.querySelector('select[aria-label="PostgreSQL read access path"]'),
    ).toBeNull();
    expect(change).not.toHaveBeenCalled();
    click('PostgreSQL 17');
    select('PostgreSQL read access path', '2');
    click('Apply profile and reset simulation');
    expect(change).toHaveBeenCalledExactlyOnceWith('x', {
      postgresProfile: 2,
      databaseSharding: 0,
      instances: 1,
    });
  });
  it('turns idempotency keys and charging on as 1 and off by removing them', () => {
    const onChange = show('service');
    const keys = box('Ignore repeats with an idempotency key');
    const charges = box('Each finished call charges money');
    if (!keys || !charges) throw new Error('no correctness settings');
    expect(keys.checked).toBe(false);
    act(() => keys.click());
    expect(onChange).toHaveBeenLastCalledWith('x', { idempotencyKeys: 1 });
    act(() => charges.click());
    expect(onChange).toHaveBeenLastCalledWith('x', { chargeable: 1 });

    const off = show('service', { idempotencyKeys: 1 });
    const on = box('Ignore repeats with an idempotency key');
    expect(on?.checked).toBe(true);
    act(() => on?.click());
    expect(off).toHaveBeenLastCalledWith('x', { idempotencyKeys: undefined });
    expect(on?.getAttribute('aria-describedby')).toBeTruthy();
  });

  it('confirms sharding on the same Database and exposes only effective partition controls', () => {
    const change = show('db');
    const shardedButton = () =>
      [...container.querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => button.textContent === 'Sharded',
      )!;
    const click = (text: string) =>
      act(() => {
        [...container.querySelectorAll('button')]
          .find((button) => button.textContent === text)!
          .click();
      });
    act(() => shardedButton().click());
    expect(change).not.toHaveBeenCalled();
    click('Cancel');
    expect(shardedButton().getAttribute('aria-pressed')).toBe('false');
    act(() => shardedButton().click());
    click('Apply profile and reset simulation');
    expect(change).toHaveBeenCalledExactlyOnceWith(
      'x',
      expect.objectContaining({
        databaseSharding: 1,
        postgresProfile: undefined,
      }),
    );
    show('db', { databaseSharding: 1 });
    for (const name of ['Shards', 'Slots per shard']) {
      const label = [...container.querySelectorAll('label')].find(
        (label) => label.textContent === name,
      );
      expect(label).toBeDefined();
      expect(label!.closest('details')).toBeNull();
    }
    expect(container.textContent).not.toContain('Write contention penalty');
    show('db', { postgresProfile: 1 });
    expect(shardedButton().disabled).toBe(true);
    expect(container.textContent).toContain('Distributed PostgreSQL is not modeled');
  });

  it('is offered only where a call finishes its work', () => {
    show('client');
    expect(box('Each finished call charges money')).toBeNull();
    show('writebehind');
    expect(box('Each finished call charges money')).toBeNull();
    show('db');
    expect(box('Each finished call charges money')).not.toBeNull();
  });

  it('only offers settings a share link can carry', () => {
    for (const kind of WIRE_KINDS) {
      if (!takesCorrectness(kind)) continue;
      const onChange = show(kind);
      for (const [label, field] of [
        ['Each finished call charges money', 'chargeable'],
        ['Ignore repeats with an idempotency key', 'idempotencyKeys'],
      ] as const) {
        const control = box(label);
        expect(control, `${kind}: ${label}`).not.toBeNull();
        act(() => control!.click());
        expect(onChange).toHaveBeenLastCalledWith('x', { [field]: 1 });
      }
      const node = makeNode(kind, 0, 0);
      node.config = { ...node.config, chargeable: 1, idempotencyKeys: 1 };
      const restored = unpackTopology(packTopology({ nodes: [node], edges: [] }));
      expect(restored?.nodes[0]?.config).toMatchObject({
        chargeable: 1,
        idempotencyKeys: 1,
      });
    }
  });
});
