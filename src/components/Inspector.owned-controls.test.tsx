// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Inspector } from './Inspector';
import { Engine } from '../sim/engine';
import { makeNode, PRESETS } from '../sim/presets';
import { defaultHostControls, type HostControlKey } from '../sim/host-controls';
import type { SimNode } from '../sim/types';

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
});
function advance(e: Engine, ms: number) {
  const end = e.now + ms;
  while (e.now < end) e.advance(Math.min(25, end - e.now));
}
function render(e: Engine, node: SimNode) {
  act(() =>
    root.render(
      <Inspector
        node={node}
        stats={e.snapshot().nodes[node.id]}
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
}
function live(title: string) {
  return [...container.querySelectorAll('section')].find(
    (s) => s.querySelector('h2')?.textContent === `${title} · live`,
  )!;
}
function rig(key: HostControlKey) {
  const controls = defaultHostControls();
  controls[key]!.enabled = true;
  if (key === 'apiGateway') controls.apiGateway!.config.authFailRate = 0.5;
  const host = { ...makeNode('service', 0, 0), id: 'host' };
  host.config = { ...host.config, capacity: 512, serviceMs: 1, hostControls: controls };
  const dependency = { ...makeNode('service', 200, 0), id: 'dependency' };
  dependency.config = { ...dependency.config, capacity: 512, serviceMs: 50 };
  const client = { ...makeNode('client', 0, 0), id: 'client' };
  client.config.rps = 500;
  const e = new Engine(
    {
      nodes: [client, host, dependency],
      edges: [
        { id: 'in', from: 'client', to: 'host', weight: 1 },
        { id: 'out', from: 'host', to: 'dependency', weight: 1 },
      ],
    },
    9,
  );
  return { e, host };
}

describe('Inspector owned control telemetry from the real engine', () => {
  it('shows the API circuit state, measured window errors, refusal rate and trips through crash and recovery', () => {
    const t = structuredClone(
      PRESETS.find((p) => p.id === 'circuit-breaker')!.topology,
    );
    const host = t.nodes.find((n) => n.id === 'api')!;
    const e = new Engine(t, 7);
    advance(e, 4000);
    render(e, host);
    expect(live('Circuit breaker').textContent).toContain('closed');
    e.injectFailure('payments', 'crash');
    advance(e, 5000);
    render(e, host);
    const panel = live('Circuit breaker');
    expect(panel.textContent).toContain('open');
    expect(panel.textContent).toContain('Downstream errors, windowed');
    expect(panel.textContent).toContain('Circuit refusals');
    expect(panel.textContent).toContain('Times tripped');
    expect(panel.textContent).toContain('All outgoing dependency attempts');
    e.clearFailure('payments');
    advance(e, 9000);
    render(e, host);
    expect(live('Circuit breaker').textContent).toContain('closed');
  });

  it.each([
    ['rateLimiter', 'Rate limiting', 'Throttled'],
    ['loadShedder', 'Load shedding', 'Best-effort shed'],
    ['apiGateway', 'Gateway', 'Authentication failures'],
  ] as const)('shows actual %s inbound counters on its host', (key, title, label) => {
    const { e, host } = rig(key);
    advance(e, 4000);
    render(e, host);
    expect(live(title).textContent).toContain(label);
    expect(live(title).textContent).toContain('Admitted');
    expect(e.snapshot().nodes.host.hostControls?.[key]?.enabled).toBe(true);
  });

  it('shows occupied dependency groups and real rejections for the owned bulkhead', () => {
    const { e, host } = rig('bulkhead');
    advance(e, 4000);
    render(e, host);
    expect(
      e.snapshot().nodes.host.hostControls?.bulkhead?.bulkheadRejectedRate,
    ).toBeGreaterThan(0);
    expect(live('Bulkheads').textContent).toContain('Dependency groups in use');
    expect(live('Bulkheads').textContent).toContain('Pool rejections');
  });

  it('shows real outlier ejection and labels the retry budget as configuration, not invented telemetry', () => {
    const { e, host } = rig('sidecar');
    e.injectFailure('dependency', 'crash');
    advance(e, 1000);
    render(e, host);
    expect(live('Sidecar proxy').textContent).toContain('open');
    expect(live('Sidecar proxy').textContent).toContain('Consecutive outlier failures');
    expect(live('Sidecar proxy').textContent).toContain('Dependency retry budget');
    expect(live('Sidecar proxy').textContent).toContain(
      'retry attempts are not separately measured',
    );
  });
});
