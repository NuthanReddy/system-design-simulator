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
    (input) => input.parentElement?.textContent?.startsWith(label),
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
  toggle('Rate limiting');
  toggle('Sidecar');
  number('Rate limiting · Rate limit', '245');
  toggle('Rate limiting');
  expect(current.config.hostControls?.rateLimiter).toEqual({
    enabled: false,
    config: { rateLimitRps: 245, burst: 100 },
  });
  expect(current.config.hostControls?.sidecar?.enabled).toBe(true);
  toggle('Rate limiting');
  expect(current.config.hostControls?.rateLimiter?.config.rateLimitRps).toBe(245);
  expect(current.id).toBe(source.id);
  expect(JSON.stringify(source)).toBe(before);
});

it('validates cross-field autoscaling bounds without losing previous settings', () => {
  show(makeNode('worker', 0, 0));
  toggle('Autoscaling');
  const settings = host.querySelector('[aria-label="Autoscaling"] details')!;
  expect(settings.hasAttribute('open')).toBe(true);
  expect(settings.querySelector('summary')?.textContent).toBe(
    'Autoscaling settings · active',
  );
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
  toggle('Retry failed deliveries');
  number('Delivery retries', '7');
  toggle('Retry failed deliveries');
  expect(current.kind).toBe('queue');
  expect(current.config.deliveryRetry).toEqual({
    version: 1,
    enabled: false,
    config: { retries: 7 },
  });
  expect(host.textContent).toContain('visibility timeout');
  expect(host.textContent).toContain(
    'does not automatically implement exponential backoff',
  );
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
