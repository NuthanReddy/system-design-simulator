// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Inspector, TrafficControl } from './Inspector';
import { makeNode } from '../sim/presets';
import { lockedFieldsFor } from '../sim/challenge';
import { CHALLENGES } from '../sim/challenges';
import type { NodeKind, NodeStats, SimNode } from '../sim/types';

/**
 * What a brief holds still, in the panel. Each field a brief fixes is shown
 * and shown to be fixed, on one node and on a selection of many, and the
 * suggested fix stays out of the way while a brief is open.
 */

const brief = CHALLENGES[0]!;
const locks = (kind: NodeKind) => lockedFieldsFor(brief, kind);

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

/** The control a visible label names. */
function control(label: string): HTMLInputElement | null {
  const el = [...container.querySelectorAll('label')].find(
    (l) => l.textContent?.trim() === label,
  );
  const id = el?.getAttribute('for');
  return id
    ? (container.querySelector(`#${CSS.escape(id)}`) as HTMLInputElement)
    : null;
}

function node(kind: NodeKind, id: string): SimNode {
  return { ...makeNode(kind, 0, 0), id };
}

/** Past every default ceiling, so a node with one is the bottleneck. */
function overloaded(): NodeStats {
  return {
    inFlight: 1,
    queued: 0,
    throughput: 2_000_000,
    arrivalRate: 2_000_000,
    utilization: 0.99,
    errorRate: 0,
    shedRate: 0,
    timeoutRate: 0,
    hitRate: 0.8,
    totalCompleted: 0,
    totalFailed: 0,
    p50: 10,
    p95: 20,
    p99: 30,
    queueLimit: 256,
    staleReadRate: 0,
    maxShardUtilization: 0,
    minShardUtilization: 0,
    shardUtilization: [],
  };
}

describe('during a challenge', () => {
  it('holds the work still on a database and leaves its slots to the reader', () => {
    act(() =>
      root.render(
        <Inspector
          node={node('db', 'db')}
          stats={null}
          onChange={() => {}}
          onDelete={() => {}}
          onRename={() => {}}
          lockedFields={locks}
        />,
      ),
    );
    expect(control('Slots per instance')?.disabled).toBe(false);
    const fixed = container.querySelector('.is-locked');
    expect(fixed).not.toBeNull();
    expect(fixed?.querySelector('input')?.disabled).toBe(true);
    expect(fixed?.textContent).toContain('it describes the work, not your design');
  });

  it('holds a client still, and says it is the people sending requests', () => {
    act(() =>
      root.render(
        <Inspector
          node={node('client', 'c')}
          stats={null}
          onChange={() => {}}
          onDelete={() => {}}
          onRename={() => {}}
          lockedFields={locks}
        />,
      ),
    );
    const rows = [...container.querySelectorAll('.is-locked')];
    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const row of rows) {
      // The traffic shape is a select; every other client field an input.
      expect(
        row.querySelector<HTMLInputElement | HTMLSelectElement>('input, select')
          ?.disabled,
      ).toBe(true);
      expect(row.textContent).toContain('how the people sending requests behave');
    }
  });

  it('leaves a server retries and timeout to the reader', () => {
    act(() =>
      root.render(
        <Inspector
          node={node('service', 's')}
          stats={null}
          onChange={() => {}}
          onDelete={() => {}}
          onRename={() => {}}
          lockedFields={locks}
        />,
      ),
    );
    expect(control('Retries')?.disabled).toBe(false);
    expect(control('Timeout')?.disabled).toBe(false);
    expect(container.querySelector('.is-locked')).not.toBeNull();
  });

  it('holds the same fields on a selection of many', () => {
    const lockedLabels = () =>
      [...container.querySelectorAll('.is-locked label')].map((l) => l.textContent);
    act(() =>
      root.render(
        <Inspector
          node={node('db', 'a')}
          stats={null}
          onChange={() => {}}
          onDelete={() => {}}
          onRename={() => {}}
          lockedFields={locks}
        />,
      ),
    );
    const single = lockedLabels();
    act(() =>
      root.render(
        <Inspector
          node={null}
          stats={null}
          onChange={() => {}}
          onDelete={() => {}}
          onRename={() => {}}
          selectedNodes={[node('db', 'a'), node('db', 'b')]}
          onChangeMany={() => {}}
          lockedFields={locks}
        />,
      ),
    );
    expect(single.length).toBeGreaterThan(0);
    expect(lockedLabels()).toEqual(single);
    for (const row of container.querySelectorAll('.is-locked')) {
      expect(row.querySelector('input')?.disabled).toBe(true);
    }
    expect(control('Slots per instance')?.disabled).toBe(false);
  });

  it('offers no suggested fix, which would be the answer', () => {
    const render = (suggestions: boolean) => {
      act(() =>
        root.render(
          <Inspector
            node={node('db', 'db')}
            stats={overloaded()}
            onChange={() => {}}
            onDelete={() => {}}
            onRename={() => {}}
            lockedFields={locks}
            suggestions={suggestions}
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
    // The same overloaded database outside a brief does get one, so its
    // absence below is the flag and not the numbers.
    render(true);
    expect(container.querySelector('.ins-suggestion')).not.toBeNull();
    render(false);
    expect(container.querySelector('.ins-suggestion')).toBeNull();
  });

  it('locks exact load editing in a challenge without rendering a slider', () => {
    act(() =>
      root.render(
        <TrafficControl
          rps={200}
          onRpsChange={() => {}}
          running
          onToggleRun={() => {}}
          onStep={() => {}}
          onReset={() => {}}
          system={{
            timeMs: 0,
            offeredRps: 200,
            goodputRps: 200,
            errorRate: 0,
            p50: 1,
            p95: 1,
            p99: 1,
            totalRequests: 0,
            totalFailed: 0,
          }}
          lost={0}
          empty={false}
          noTrafficSource={false}
          locked
        />,
      ),
    );
    expect(container.querySelector('input[type="range"]')).toBeNull();
    const loadInput = container.querySelector<HTMLInputElement>('.toolbar-load-input')!;
    expect(loadInput.disabled).toBe(true);
    expect(loadInput.title).toBe('Set by the challenge you are in.');
    expect(
      document.getElementById(loadInput.getAttribute('aria-describedby') ?? '')
        ?.textContent,
    ).toBe('Set by the challenge you are in.');
  });

  it('keeps workload Options, Queue retries, Memory and LB/Anycast controls unlocked under challenge DEFAULT_LOCKS', () => {
    for (const kind of ['service', 'worker'] as const) {
      act(() =>
        root.render(
          <Inspector
            node={node(kind, kind)}
            stats={null}
            onChange={() => {}}
            onDelete={() => {}}
            onRename={() => {}}
            lockedFields={locks}
          />,
        ),
      );
      // Memory preset stays editable unless memoryMb is locked.
      act(() =>
        container
          .querySelector<HTMLButtonElement>('[role="tab"][data-tab="settings"]')!
          .click(),
      );
      const mem = container.querySelector<HTMLSelectElement>(
        '[aria-label="Memory limit preset"]',
      );
      expect(mem).not.toBeNull();
      expect(mem?.closest('fieldset')?.disabled).toBe(false);

      // Options tab exposes all 7 host options unlocked with zero nested <details>.
      const optionsTab = container.querySelector<HTMLButtonElement>(
        '[role="tab"][data-tab="options"]',
      )!;
      expect(optionsTab).not.toBeNull();
      act(() => optionsTab.click());
      expect(container.querySelectorAll('details')).toHaveLength(0);
      for (const name of [
        'Sidecar proxy',
        'Circuit breaker',
        'Rate limiting',
        'Load shedding',
        'Bulkheads',
        'Autoscaling',
        'Placement',
      ]) {
        const sw = container.querySelector<HTMLInputElement>(
          `[role="switch"][aria-label="${name}"]`,
        );
        expect(sw, `${kind}: ${name}`).not.toBeNull();
        expect(sw?.closest('fieldset')?.disabled).toBe(false);
      }
      // Legacy Gateway hidden on fresh node.
      expect(
        container.querySelector('[role="switch"][aria-label="Gateway"]'),
      ).toBeNull();
    }

    // Queue keeps Retry failed deliveries unlocked under DEFAULT_LOCKS.
    act(() =>
      root.render(
        <Inspector
          node={node('queue', 'q')}
          stats={null}
          onChange={() => {}}
          onDelete={() => {}}
          onRename={() => {}}
          lockedFields={locks}
        />,
      ),
    );
    const retrySw = container.querySelector<HTMLInputElement>(
      '[role="switch"][aria-label="Retry failed deliveries"]',
    );
    expect(retrySw).not.toBeNull();
    expect(retrySw?.closest('fieldset')?.disabled).toBe(false);

    // Load balancer and Anycast stay unlocked; Client attack mix locks because rps is locked.
    for (const kind of ['lb', 'anycast'] as const) {
      act(() =>
        root.render(
          <Inspector
            node={node(kind, kind)}
            stats={null}
            onChange={() => {}}
            onDelete={() => {}}
            onRename={() => {}}
            lockedFields={locks}
          />,
        ),
      );
      expect(
        container.querySelector<HTMLFieldSetElement>('fieldset.ins-edge-clean')
          ?.disabled,
      ).toBe(false);
    }
    act(() =>
      root.render(
        <Inspector
          node={node('client', 'c')}
          stats={null}
          onChange={() => {}}
          onDelete={() => {}}
          onRename={() => {}}
          lockedFields={locks}
        />,
      ),
    );
    expect(
      container.querySelector<HTMLFieldSetElement>(
        '[aria-label="Attack traffic mix"] fieldset',
      )?.disabled,
    ).toBe(true);

    // Database hides PostgresControls when serviceMs is locked.
    act(() =>
      root.render(
        <Inspector
          node={node('db', 'db')}
          stats={null}
          onChange={() => {}}
          onDelete={() => {}}
          onRename={() => {}}
          lockedFields={locks}
        />,
      ),
    );
    expect(container.querySelector('[aria-label="Engine and sharding"]')).toBeNull();
  });

  it('preserves active tab across compatible kinds and falls back to Settings when Options is unsupported', () => {
    const showNode = (n: SimNode) =>
      act(() =>
        root.render(
          <Inspector
            node={n}
            stats={null}
            onChange={() => {}}
            onDelete={() => {}}
            onRename={() => {}}
          />,
        ),
      );
    showNode(node('service', 's1'));
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[role="tab"][data-tab="options"]')!
        .click(),
    );
    expect(
      container
        .querySelector('[role="tab"][data-tab="options"]')
        ?.getAttribute('aria-selected'),
    ).toBe('true');

    // Switching from Service -> Worker preserves Options.
    showNode(node('worker', 'w1'));
    expect(
      container
        .querySelector('[role="tab"][data-tab="options"]')
        ?.getAttribute('aria-selected'),
    ).toBe('true');

    // Switching from Worker -> Database falls back cleanly to Settings.
    showNode(node('db', 'd1'));
    expect(container.querySelector('[role="tab"][data-tab="options"]')).toBeNull();
    expect(
      container
        .querySelector('[role="tab"][data-tab="settings"]')
        ?.getAttribute('aria-selected'),
    ).toBe('true');
  });
});
