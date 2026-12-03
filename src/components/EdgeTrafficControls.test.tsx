// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { EdgeTrafficControls } from './EdgeTrafficControls';
import { makeNode } from '../sim/presets';
import type { NodeConfig } from '../sim/types';
import { Engine } from '../sim/engine';
import { Inspector } from './Inspector';

it('opts into three category profiles and shows only layer-appropriate controls', () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  const host = document.createElement('div'),
    root = createRoot(host);
  let node = makeNode('lb', 0, 0);
  const render = () =>
    root.render(<EdgeTrafficControls node={node} locked={false} onChange={change} />);
  const change = vi.fn((_id: string, patch: Partial<NodeConfig>) => {
    node = { ...node, config: { ...node.config, ...patch } };
    render();
  });
  try {
    act(render);
    expect(host.textContent).toContain('Legacy profile retained');
    const click = (text: string) =>
      act(() =>
        [...host.querySelectorAll('button')]
          .find((b) => b.textContent === text)!
          .click(),
      );
    click('L4 TCP/IP');
    expect(node.config).toMatchObject({
      lbCategory: 'l4',
      capacity: 512,
      serviceMs: 0.2,
    });
    expect(host.querySelector('[aria-pressed="true"]')?.textContent).toBe('L4 TCP/IP');
    expect(host.textContent).toContain('IP / CIDR filtering');
    expect(host.textContent).not.toContain('Header / Path inspection');
    click('L7 HTTP/Header');
    expect(node.config).toMatchObject({
      lbCategory: 'l7',
      capacity: 128,
      serviceMs: 1.8,
    });
    expect(host.textContent).toContain('Header / Path inspection');
    expect(host.textContent).not.toContain('IP / CIDR filtering');
    click('DNS / GSLB');
    expect(host.textContent).toContain('Cached DNS TTL');
    expect(host.textContent).not.toContain('rate limiting');
    expect(host.textContent).not.toContain('Selected');
  } finally {
    act(() => root.unmount());
  }
});

it('shows Anycast scrubbing and convergence independently of HTTP inspection', () => {
  const host = document.createElement('div'),
    root = createRoot(host),
    change = vi.fn();
  const node = makeNode('anycast', 0, 0);
  try {
    act(() =>
      root.render(<EdgeTrafficControls node={node} locked={false} onChange={change} />),
    );
    expect(host.textContent).toContain('Edge L3/L4 DDoS scrubbing');
    expect(host.textContent).toContain('BGP convergence delay');
    expect(host.textContent).toContain('not HTTP headers');
    act(() => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    expect(change).toHaveBeenCalledWith(node.id, { ddosMitigation: false });
  } finally {
    act(() => root.unmount());
  }
});

it.each([
  { total: 1, active: 1, converging: 0, withdrawn: 0 },
  { total: 2, active: 2, converging: 1, withdrawn: 0 },
  { total: 2, active: 1, converging: 0, withdrawn: 1 },
])(
  'shows Anycast downstream route health alongside healthy PoPs: %j',
  ({ total, active, converging, withdrawn }) => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    const host = document.createElement('div');
    const root = createRoot(host);
    const node = makeNode('anycast', 0, 0);
    const topology = { nodes: [node], edges: [] };
    const stats = {
      ...new Engine(topology).snapshot().nodes[node.id]!,
      healthyPops: 6,
      routesTotal: total,
      routesActive: active,
      routesConverging: converging,
    };
    try {
      act(() =>
        root.render(
          <Inspector
            node={node}
            stats={stats}
            topology={topology}
            onChange={() => {}}
            onDelete={() => {}}
            onRename={() => {}}
          />,
        ),
      );
      act(() =>
        host.querySelector<HTMLButtonElement>('[role="tab"][data-tab="metrics"]')?.click(),
      );
      const value = (label: string) =>
        [...host.querySelectorAll('.ins-stat')]
          .find((row) => row.querySelector('.row-k')?.textContent === label)
          ?.querySelector('.row-v')?.textContent;
      expect(value('Healthy edge PoPs')).toBe('6');
      expect(value('Downstream origins active')).toBe(`${active}/${total}`);
      expect(value('Routes converging')).toBe(String(converging));
      expect(value('Routes withdrawn')).toBe(String(withdrawn));
    } finally {
      act(() => root.unmount());
    }
  },
);
