// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Inspector } from './Inspector';
import { defaultConfig, makeNode } from '../sim/presets';
import { NETWORK_DEFAULTS } from '../sim/network';
import { WIRE_KINDS } from '../share/wire';
import type { NodeConfig, NodeKind, SimNode } from '../sim/types';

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

function node(
  kind: NodeKind,
  config: Partial<NodeConfig> = {},
  id = 'selected',
): SimNode {
  const n = makeNode(kind, 0, 0);
  return { ...n, id, config: { ...n.config, ...config } };
}

function show(n: SimNode, locked: readonly string[] = [], selectedNodes?: SimNode[]) {
  const onChange = vi.fn();
  const onChangeMany = vi.fn();
  act(() =>
    root.render(
      <Inspector
        node={n}
        stats={null}
        onChange={onChange}
        onChangeMany={onChangeMany}
        onDelete={() => {}}
        onRename={() => {}}
        lockedFields={() => locked}
        selectedNodes={selectedNodes}
      />,
    ),
  );
  return { onChange, onChangeMany };
}

function control(text: string): HTMLInputElement | HTMLSelectElement {
  const label = [...container.querySelectorAll('label')].find(
    (l) => l.textContent?.trim() === text,
  );
  const id = label?.htmlFor;
  const input = id
    ? document.getElementById(id)
    : (label?.querySelector('input') ??
      container.querySelector(`[aria-label="${text}"]`));
  if (!input) throw new Error(`Missing ${text}`);
  return input as HTMLInputElement | HTMLSelectElement;
}

function prominent(text: string) {
  expect(control(text).closest('details')).toBeNull();
}

const slots = ['Slots per instance', 'Service time'];
const fleet = ['Instances', ...slots];
const essentials: Record<NodeKind, string[]> = {
  client: ['Offered load', 'Traffic shape', 'Key spread', 'Timeout', 'Retries'],
  lb: fleet,
  anycast: fleet,
  service: [...fleet, 'Timeout', 'Retries'],
  cache: [...fleet, 'Cache read policy', 'Hit rate'],
  db: [...fleet, 'Reads, as a share of traffic', 'Lock wait per concurrent write'],
  queue: ['Most that can wait in line', 'Service time'],
  worker: fleet,
  replica: [
    ...slots,
    'Read replicas',
    'Replication lag',
    'Reads, as a share of traffic',
  ],
  shard: ['Shards', 'Slots per shard', 'Traffic hitting one hot key', 'Service time'],
  autoscaler: ['Keep utilisation near', 'Never scale below', 'Never scale above'],
  region: ['Regions', 'Serving from region', 'Failover takes'],
  cdn: [...fleet, 'Hit rate'],
  ratelimiter: ['Rate limit', 'Burst allowance'],
  breaker: [
    'Trip when errors reach',
    'Measured over',
    'Stay open for',
    'Test requests before closing',
  ],
  objectstore: [...slots, 'Ceiling per key prefix'],
  searchindex: [
    ...fleet,
    'Reads, as a share of traffic',
    'Indexing cost per write',
    'Searchable after',
  ],
  timeseriesdb: [...fleet, 'Traffic that is range queries', 'Range query costs'],
  graphdb: [...fleet, 'Traversal depth'],
  coldstorage: slots,
  vectordb: [...fleet, 'Index size', 'Recall target'],
  streambroker: ['Partitions', 'Retention', 'Service time'],
  pubsub: ['Service time'],
  websocket: [
    'Instances',
    'Connections per instance',
    'Connection lifetime',
    'Service time',
  ],
  apigateway: [...fleet, 'Rate limit', 'Burst allowance', 'Failing auth'],
  sidecar: [...fleet, 'Eject after', 'Stay open for', 'Retries', 'Timeout'],
  lambda: ['Cold start costs', 'Instances stay warm', 'Slots, at most', 'Service time'],
  cron: ['Fires every', 'Requests per firing'],
  bulkhead: [
    'Calls in flight, at most',
    'When the pool is full',
    'Waiting acquires, at most',
    'Acquire timeout',
  ],
  retryqueue: [...fleet, 'Retries', 'Timeout', 'Most that can wait in line'],
  transcoder: [...fleet, 'Renditions per job'],
  edgecompute: [...fleet, 'Answered at the edge', 'CPU budget per request'],
  writebehind: ['Writes sit dirty for', 'Dirty writes held', 'Service time'],
  loadshedder: [
    'Rate limit',
    'Burst allowance',
    'Low-priority traffic',
    'Reserved for high priority',
  ],
};

describe('Inspector progressive disclosure', () => {
  it.each(WIRE_KINDS)(
    'keeps %s role and capacity controls directly reachable',
    (kind) => {
      show(node(kind));
      for (const label of essentials[kind]) prominent(label);
      prominent('Node name');
      expect(container.querySelector('.ins-what')).not.toBeNull();
      for (const detail of container.querySelectorAll('details.ins-advanced')) {
        expect(detail.hasAttribute('open')).toBe(false);
        expect(detail.querySelector('summary')?.textContent).toContain('Advanced');
        expect(detail.querySelector('input, select')).not.toBeNull();
      }
    },
  );

  it('keeps conditional workload and cache freshness/durability knobs prominent', () => {
    for (const traffic of ['ramp', 'spike', 'diurnal', 'herd'] as const) {
      show(node('client', { traffic }));
      prominent('Cycle length');
      if (traffic === 'herd') {
        prominent('Callers in the herd');
        prominent('Spread the herd over');
      } else {
        expect(container.textContent).not.toContain('Callers in the herd');
      }
    }
    show(node('client', { traffic: 'bursty' }));
    prominent('Average clump');
    show(
      node('cache', {
        cacheReadPolicy: 'stale-while-revalidate',
        cacheWritePolicy: 'write-back',
        cacheTtlMs: 0,
        cacheStaleMs: 4200,
        flushDelayMs: 700,
      }),
    );
    for (const label of [
      'Cache read policy',
      'Cache write policy',
      'Reads, as a share of traffic',
      'Cache TTL',
      'Invalidation lag',
      'Stale serving window',
      'Writes sit dirty for',
    ]) {
      prominent(label);
    }
    expect(control('Cache TTL').value).toBe('0');
    expect(control('Stale serving window').value).toBe('4200');
    expect(container.querySelectorAll('label')).not.toContainEqual(
      expect.objectContaining({ textContent: 'Hit rate' }),
    );
  });

  it('reveals custom values, unsafe no-buffer settings and default-valued challenge locks while closed', () => {
    show(node('service', { serviceCv: 1.25, queueLimit: 0, errorRate: 0.2 }), [
      'serviceCv',
      'errorRate',
    ]);
    const summaries = [...container.querySelectorAll('details > summary')]
      .map((s) => s.textContent)
      .join(' ');
    expect(summaries).toContain('How uneven the work is: 1.25');
    expect(summaries).toContain('Most that can wait in line: 0 requests');
    expect(summaries).toContain('No waiting buffer');
    expect(summaries).toContain('Random errors: 20%');
    expect(summaries).toContain(
      'Fixed for this challenge: it describes the work, not your design.',
    );
    show(node('autoscaler'), ['cooldownMs']);
    const summary = control('Wait between changes')
      .closest('details')
      ?.querySelector('summary');
    expect(summary?.textContent).toContain('Wait between changes');
    expect(summary?.textContent).toContain('Fixed for this challenge');
    expect(control('Wait between changes').disabled).toBe(true);
    show(node('cache', { cacheReadPolicy: 'read-through' }), ['hitRate']);
    expect(container.textContent).toContain('Hit rate:');
    expect(container.textContent).toContain(
      'This control does not apply to the current policy or traffic shape.',
    );
  });

  it('preserves config while opening, closing and switching selections; batch edits keep mixed values honest', () => {
    const a = node('service', { serviceCv: 1.25, queueLimit: 17 }, 'a');
    const b = node('service', { serviceCv: 0.5, queueLimit: 23 }, 'b');
    const saved = structuredClone([a.config, b.config]);
    const single = show(a);
    const disclosure = control('Most that can wait in line').closest('details')!;
    act(() => disclosure.querySelector('summary')!.click());
    expect(disclosure.open).toBe(true);
    act(() => disclosure.querySelector('summary')!.click());
    expect(disclosure.open).toBe(false);
    expect(single.onChange).not.toHaveBeenCalled();
    show(b);
    expect(control('Most that can wait in line').value).toBe('23');
    const batch = show(a, [], [a, b]);
    const summary = control('Most that can wait in line')
      .closest('details')!
      .querySelector('summary')!;
    expect(summary.textContent).toContain('mixed (17 requests; 23 requests)');
    act(() => summary.click());
    act(() =>
      control('Most that can wait in line').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }),
      ),
    );
    expect(batch.onChangeMany).toHaveBeenCalledExactlyOnceWith(['a', 'b'], {
      queueLimit: 18,
    });
    expect([a.config, b.config]).toEqual(saved);
  });

  it('reads legacy optional defaults without materializing them when toggled', () => {
    const n = node('autoscaler', { cooldownMs: undefined, warmupMs: undefined });
    const { onChange } = show(n);
    expect(control('Wait between changes').value).toBe(
      String(defaultConfig('autoscaler').cooldownMs),
    );
    expect(control('New capacity takes').value).toBe(
      String(defaultConfig('autoscaler').warmupMs),
    );
    const disclosure = control('Wait between changes').closest('details')!;
    act(() => disclosure.querySelector('summary')!.click());
    act(() => disclosure.querySelector('summary')!.click());
    expect(onChange).not.toHaveBeenCalled();
    expect(n.config.cooldownMs).toBeUndefined();
    show(
      node('cache', {
        cacheReadPolicy: 'stale-while-revalidate',
        cacheWritePolicy: 'write-back',
        cacheTtlMs: undefined,
        cacheStaleMs: undefined,
        flushDelayMs: undefined,
      }),
    );
    expect(control('Cache TTL').value).toBe('5000');
    expect(control('Stale serving window').value).toBe('5000');
    expect(control('Writes sit dirty for').value).toBe('200');
  });

  it('consolidates placement, correctness and disk safety into one Advanced disclosure with active indicators', () => {
    show(node('db'));
    expect(container.querySelectorAll('details.ins-advanced')).toHaveLength(1);
    expect(container.querySelectorAll('details details')).toHaveLength(0);
    expect(container.textContent).not.toContain('Region ID');
    show(
      node('db', {
        placementRegion: 0,
        placementZone: 0,
        crossRegionMs: 0,
        chargeable: 1,
        idempotencyKeys: 1,
        flushEveryMs: 100,
      }),
      ['chargeable'],
    );
    const advanced = container.querySelector<HTMLDetailsElement>('details.ins-advanced')!;
    expect(advanced).not.toBeNull();
    expect(advanced.querySelector('summary')?.textContent).toContain(
      'Placed in region 0, zone 0.',
    );
    expect(advanced.querySelector('summary')?.textContent).toContain(
      'Idempotency keys enabled.',
    );
    expect(advanced.querySelector('summary')?.textContent).toContain(
      'Writes reach disk within 100ms.',
    );
    expect(control('Region ID').value).toBe('0');
    expect(control('Cross-region one-way delay').value).toBe('0');
    expect(control('Same-zone one-way delay').value).toBe(
      String(NETWORK_DEFAULTS.sameZoneMs),
    );
    expect(control('Writes reach disk').value).toBe('100');
    expect(container.textContent).toContain('A crash or restart');
    expect(container.querySelectorAll('details details')).toHaveLength(0);
  });
});
