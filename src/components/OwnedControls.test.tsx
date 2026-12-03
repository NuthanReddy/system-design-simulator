// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { OwnedControls } from './OwnedControls';
import { makeNode } from '../sim/presets';
import type { SimNode } from '../sim/types';

let host: HTMLDivElement, root: Root, current: SimNode;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
function show(initial: SimNode) {
  function Harness() {
    const [node, setNode] = useState(initial);
    current = node;
    return (
      <OwnedControls
        node={node}
        onChange={(_, patch) =>
          setNode({
            ...node,
            config: { ...node.config, ...patch },
          })
        }
      />
    );
  }
  act(() => root.render(<Harness />));
}
function toggle(label: string) {
  const input = [...host.querySelectorAll<HTMLInputElement>('[role="switch"]')].find(
    (input) => input.getAttribute('aria-label') === label,
  );
  expect(input).toBeTruthy();
  act(() => input!.click());
}
function number(label: string, value: string) {
  const input = [
    ...host.querySelectorAll<HTMLInputElement>('input[type="number"]'),
  ].find((input) => input.parentElement?.textContent?.startsWith(label))!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      input,
      value,
    );
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
}

it('allows concurrent host controls, retains edited disabled values and never mutates the source graph', () => {
  const source = makeNode('service', 8, 24),
    before = JSON.stringify(source);
  show(source);
  expect(host.querySelectorAll('details')).toHaveLength(0);
  // Legacy Gateway option is hidden unless already enabled on an existing node.
  expect(host.querySelector('[role="switch"][aria-label="Gateway"]')).toBeNull();
  toggle('Rate limiting');
  toggle('Sidecar proxy');
  number('Rate limiting · Rate limit', '245');
  toggle('Rate limiting');
  expect(current.config.hostControls?.rateLimiter).toEqual({
    enabled: false,
    config: { rateLimitRps: 245, burst: 100 },
  });
  expect(current.config.hostControls?.sidecar?.enabled).toBe(true);
  // Disabled option collapses its inputs inline while retaining saved settings.
  expect(
    host.querySelector('[aria-label="Rate limiting"] input[type="number"]'),
  ).toBeNull();
  toggle('Rate limiting');
  expect(current.config.hostControls?.rateLimiter?.config.rateLimitRps).toBe(245);
  expect(current.id).toBe(source.id);
  expect(JSON.stringify(source)).toBe(before);
});

it('validates cross-field autoscaling bounds without losing previous settings', () => {
  show(makeNode('worker', 0, 0));
  expect(host.querySelector('[aria-label="Autoscaling"] input[type="number"]')).toBeNull();
  toggle('Autoscaling');
  expect(host.querySelectorAll('details')).toHaveLength(0);
  expect(
    host.querySelector('[aria-label="Autoscaling"] input[type="number"]'),
  ).not.toBeNull();
  number('Autoscaling · Minimum instances', '100');
  expect(current.config.hostControls?.autoscaler?.config.minCapacity).toBe(1);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(
    'Previous value retained',
  );
  number('Autoscaling · Maximum instances', '120');
  number('Autoscaling · Minimum instances', '100');
  expect(current.config.hostControls?.autoscaler?.config).toMatchObject({
    minCapacity: 100,
    maxCapacity: 120,
  });
});

it('opts a normal Queue into existing delivery semantics and retains retry settings while off', () => {
  show(makeNode('queue', 0, 0));
  expect(host.querySelectorAll('details')).toHaveLength(0);
  expect(host.querySelector('input[type="number"]')).toBeNull();
  toggle('Retry failed deliveries');
  number('Delivery retries', '7');
  toggle('Retry failed deliveries');
  expect(current.kind).toBe('queue');
  expect(current.config.deliveryRetry).toEqual({
    version: 1,
    enabled: false,
    config: { retries: 7 },
  });
  expect(host.querySelector('input[type="number"]')).toBeNull();
  expect(host.textContent).toContain('About retries');
  toggle('Retry failed deliveries');
  expect(current.config.deliveryRetry?.config.retries).toBe(7);
});

it('does not reinterpret a legacy Retry Queue or standalone policy', () => {
  for (const kind of ['retryqueue', 'sidecar', 'region'] as const) {
    const node = makeNode(kind, 0, 0);
    const before = JSON.stringify(node);
    show(node);
    expect(host.querySelector('[role="switch"]')).toBeNull();
    expect(JSON.stringify(node)).toBe(before);
  }
});

it('shows legacy Gateway option only when already enabled on an existing node and respects locked prop', () => {
  const existing = makeNode('service', 0, 0);
  existing.config = {
    ...existing.config,
    hostControls: {
      version: 1,
      apiGateway: {
        enabled: true,
        config: { rateLimitRps: 200, burst: 50, authFailRate: 0.02, overheadMs: 2 },
      },
    },
  };
  act(() =>
    root.render(<OwnedControls node={existing} locked onChange={() => {}} />),
  );
  const gw = host.querySelector<HTMLInputElement>(
    '[role="switch"][aria-label="Gateway"]',
  );
  expect(gw).not.toBeNull();
  expect(gw?.checked).toBe(true);
  expect(gw?.closest('fieldset')?.disabled).toBe(true);
});
