// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { CloudEstimate } from './CloudEstimate';
import { makeNode } from '../sim/presets';

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function withDatabase() {
  const node = makeNode('service', 0, 0);
  node.config.instances = 6;
  act(() =>
    root.render(
      <CloudEstimate
        topology={{ nodes: [node], edges: [] }}
        budgetUsd={12000}
        onBudget={() => {}}
      />,
    ),
  );
  const toggle = [...container.querySelectorAll('label')]
    .find((label) => label.textContent?.includes('Price explicitly authored database'))!
    .querySelector<HTMLInputElement>('input')!;
  act(() => toggle.click());
}

function field(label: string) {
  const controlLabel = [...container.querySelectorAll('label')].find(
    (element) => element.textContent === label,
  )!;
  return document.getElementById(controlLabel.htmlFor) as HTMLInputElement;
}

function type(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      input,
      value,
    );
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const readsLabel = 'Monthly database reads after cache and retries';
const writesLabel = 'Monthly database writes including retries and indexes';

it('shows topology-based three-cloud partial estimates and keeps the cap separate', () => {
  const node = makeNode('service', 0, 0);
  node.config.instances = 6;
  const render = (budgetUsd: number) =>
    act(() =>
      root.render(
        <CloudEstimate
          topology={{ nodes: [node], edges: [] }}
          budgetUsd={budgetUsd}
          onBudget={() => {}}
        />,
      ),
    );
  render(12000);
  expect(container.textContent).toContain('$538.74');
  expect(container.textContent).toContain('$481.92');
  expect(container.textContent).toContain('$563.56');
  expect(container.textContent).toContain('Partial; not a full-design budget verdict');
  render(1);
  expect(container.textContent).toContain('$538.74');
  expect(container.textContent).toContain('2026-11-26');
  const toggle = [...container.querySelectorAll('label')]
    .find((label) => label.textContent?.includes('Price explicitly authored database'))!
    .querySelector<HTMLInputElement>('input')!;
  act(() => toggle.click());
  expect(container.textContent).toContain('Cosmos DB provisioned throughput');
  expect(container.textContent).toContain('$58.40');
});

it.each([readsLabel, writesLabel])(
  'rejects fractional %s drafts without losing the UI and recovers on blur/Escape',
  (label) => {
    withDatabase();
    const input = field(label);
    type(input, '1000000');
    const acceptedQuote = container.querySelector('table')!.textContent;
    for (const recovery of ['blur', 'Escape']) {
      expect(() => type(input, '1000000.5')).not.toThrow();
      expect(input.value).toBe('1000000.5');
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(container.querySelector('table')).toBeNull();
      expect(container.textContent).toContain('Correct the invalid billing draft');
      act(() =>
        input.dispatchEvent(
          recovery === 'blur'
            ? new FocusEvent('focusout', { bubbles: true })
            : new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        ),
      );
      expect(input.value).toBe('1000000');
      expect(input.getAttribute('aria-invalid')).toBeNull();
      expect(container.querySelector('table')!.textContent).toBe(acceptedQuote);
    }
  },
);

it('uses whole-operation ArrowUp steps and recovers a fractional draft by stepping', () => {
  withDatabase();
  for (const label of [readsLabel, writesLabel]) {
    const input = field(label);
    expect(input.step).toBe('1');
    const arrowUp = () =>
      act(() => {
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }),
        );
        // jsdom does not execute the native ArrowUp default action.
        input.stepUp();
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    expect(() => arrowUp()).not.toThrow();
    expect(input.value).toBe('1');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    type(input, '1.5');
    expect(container.querySelector('table')).toBeNull();
    expect(() => arrowUp()).not.toThrow();
    expect(input.value).toBe('2');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(container.querySelector('table')).not.toBeNull();
  }
});

it('commits safe integer counts to independent optional meter totals', () => {
  withDatabase();
  type(field(readsLabel), '1000000');
  type(field(writesLabel), '1000000');
  expect(container.querySelector('table')!.textContent).toContain('$482.67');
  expect(container.querySelector('table')!.textContent).toContain('$564.88');
  expect(container.textContent).toContain('independently supplied');
  const input = field(readsLabel);
  const acceptedQuote = container.querySelector('table')!.textContent;
  type(input, String(Number.MAX_SAFE_INTEGER + 1));
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(container.querySelector('table')).toBeNull();
  act(() =>
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  );
  expect(input.value).toBe('1000000');
  expect(container.querySelector('table')!.textContent).toBe(acceptedQuote);
});

it('keeps the default DynamoDB item size HTML-step-valid and restores invalid sizes', () => {
  withDatabase();
  const input = field('DynamoDB item size');
  expect(input.value).toBe('0.5');
  expect(input.min).toBe('0.001');
  expect(input.step).toBe('0.001');
  expect(input.validity.stepMismatch).toBe(false);
  expect(input.checkValidity()).toBe(true);
  type(input, '0');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(container.querySelector('table')).toBeNull();
  act(() => input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
  expect(input.value).toBe('0.5');
  expect(input.checkValidity()).toBe(true);
  expect(container.querySelector('table')).not.toBeNull();
});
