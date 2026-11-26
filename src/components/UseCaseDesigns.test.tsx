// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { UseCaseDesigns } from './UseCaseDesigns';
import { createUseCaseDesign } from '../content/useCaseDesigns';
import type { Topology } from '../sim/types';

it('applies edited workload/fleet to the copy and estimate, but rejects invalid drafts', () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const copies: Topology[] = [];
  const change = (label: string, value: string) => {
    const fieldLabel = [...container.querySelectorAll('label')].find(
      (element) => element.textContent === label,
    )!;
    const input = document.getElementById(fieldLabel.htmlFor) as HTMLInputElement;
    act(() => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        value,
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    return input;
  };
  try {
    vi.stubEnv('BASE_URL', '/system-design-simulator/');
    act(() =>
      root.render(
        <UseCaseDesigns
          selectedId="url-shortener"
          onSelect={() => {}}
          onBack={() => {}}
          onOpen={(topology) => {
            copies.push(topology);
            return null;
          }}
        />,
      ),
    );
    const nativeGallery = container.querySelector<HTMLAnchorElement>(
      'a[href="/system-design-simulator/learning/#/designs"]',
    )!;
    expect(nativeGallery.textContent).toContain('all native worked designs');
    expect(nativeGallery.target).toBe('_blank');
    expect(nativeGallery.rel).toBe('noreferrer');
    const open = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Open editable copy',
    )!;
    const empty = change('Peak requests', '');
    expect(open.disabled).toBe(true);
    act(() => empty.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    expect(open.disabled).toBe(false);
    change('Peak requests', '1000');
    const label = createUseCaseDesign('url-shortener').topology.nodes.find(
      (node) => node.id === 'resolve-api',
    )!.label;
    const fractional = change(`${label} instances`, '2.5');
    expect(open.disabled).toBe(true);
    act(() => fractional.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    change(`${label} instances`, '4');
    expect(container.textContent).toContain('5 authored app instances');
    expect(container.textContent).toContain('$448.95');
    expect(open.disabled).toBe(false);
    act(() => open.click());
    expect(copies).toHaveLength(1);
    expect(
      copies[0]!.nodes.find((node) => node.id === 'creators')!.config.rps,
    ).toBeCloseTo(10);
    expect(
      copies[0]!.nodes.find((node) => node.id === 'redirects')!.config.rps,
    ).toBeCloseTo(990);
    expect(
      copies[0]!.nodes.find((node) => node.id === 'resolve-api')!.config.instances,
    ).toBe(4);
    const ceiling = change(`${label} instances`, '513');
    expect(open.disabled).toBe(true);
    act(() => ceiling.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    change('Peak requests', '100');
    change('Read share', '57');
    act(() => open.click());
    expect(copies[1]!.nodes.find((node) => node.id === 'creators')!.config.rps).toBe(
      43,
    );
    expect(copies[1]!.nodes.find((node) => node.id === 'redirects')!.config.rps).toBe(
      57,
    );
    const creatorLabel = copies[1]!.nodes.find((node) => node.id === 'creators')!.label;
    change(creatorLabel, '10.5');
    const peakLabel = [...container.querySelectorAll('label')].find(
      (element) => element.textContent === 'Peak requests',
    )!;
    const peak = document.getElementById(peakLabel.htmlFor) as HTMLInputElement;
    expect(peak.value).toBe('67.5');
    expect(peak.validity.stepMismatch).toBe(false);
    const audience = change('North America audience', '57');
    act(() => audience.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    expect(audience.value).toBe('57');
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllEnvs();
  }
});
