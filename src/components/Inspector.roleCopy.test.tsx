// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Inspector } from './Inspector';
import { makeNode } from '../sim/presets';
import { Engine } from '../sim/engine';

it('distinguishes intended Pod and VM roles from the unchanged engine measurements', () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const change = vi.fn();
  for (const [kind, intended, units] of [
    [
      'service',
      'containerized application, with Pod replicas',
      'Pod replicas · modeled pools',
    ],
    [
      'worker',
      'VM-backed background worker, with VM instances',
      'VM instances · modeled pools',
    ],
  ] as const) {
    const node = makeNode(kind, 0, 0);
    const before = JSON.stringify(node);
    const engine = new Engine({ nodes: [node], edges: [] });
    act(() =>
      root.render(
        <Inspector
          node={node}
          stats={engine.snapshot().nodes[node.id]}
          onChange={change}
          onDelete={() => {}}
          onRename={() => {}}
        />,
      ),
    );
    expect(host.textContent).toContain(intended);
    expect(host.textContent).toContain(units);
    expect(host.textContent).toContain('cross-host isolation');
    expect(host.textContent).toContain('runtime behavior remains deferred');
    act(() =>
      host.querySelector<HTMLButtonElement>('[role="tab"][data-tab="metrics"]')?.click(),
    );
    expect(host.textContent).toContain('measured here as abstract concurrency pools');
    expect(host.textContent).not.toContain(
      'anonymous concurrency pools, not Kubernetes Pods',
    );
    act(() =>
      host.querySelector<HTMLButtonElement>('[role="tab"][data-tab="settings"]')?.click(),
    );
    expect(change).not.toHaveBeenCalled();
    expect(JSON.stringify(node)).toBe(before);
  }
  act(() => root.unmount());
  host.remove();
});
