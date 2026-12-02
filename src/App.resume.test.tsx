// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from './App';
import {
  CHALLENGES_KEY,
  EMPTY_STORE,
  freshStart,
  saveChallengeStore,
  withActive,
  withAttempt,
} from './challengeWorkspace';
import { challengeById } from './sim/challenges';
import { PRESETS } from './sim/presets';
import { encodeTopology } from './share';

const sessionKey = 'breakscale.session.v1';
const challenge = challengeById('hold-the-line')!;
const primary = structuredClone(
  PRESETS.find((preset) => preset.id === 'cache-policies')!.topology,
);
const cache = primary.nodes.find((node) => node.kind === 'cache')!;
cache.config.cacheTtlMs = 0;
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('offline'))),
  );
  localStorage.clear();
  localStorage.setItem(
    sessionKey,
    JSON.stringify({ topology: primary, rps: 250, presetId: 'cache-policies' }),
  );
  saveChallengeStore(
    withActive(
      withAttempt(EMPTY_STORE, challenge, freshStart(challenge)),
      challenge.id,
    ),
  );
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
const ids = () =>
  [...container.querySelectorAll('[data-hit="node"]')].map((node) =>
    node.getAttribute('data-id'),
  );

it.each(['resume', 'learn'])(
  'restores primary TTL-zero work for %s without reinstalling a preset or deleting a legacy attempt',
  (activity) => {
    window.history.replaceState(
      null,
      '',
      `/?paused=1&workspace=${activity}&example=cache-policies`,
    );
    act(() => root.render(<App />));
    if (activity === 'learn') {
      const close = document.querySelector<HTMLButtonElement>(
        '[role="dialog"] [aria-label="Close"]',
      )!;
      act(() => close.click());
    }
    expect(container.querySelector('section.chal')).toBeNull();
    expect(ids()).toEqual(primary.nodes.map((node) => node.id));
    expect(container.querySelector('.toolbar-load-picker summary .num')?.textContent).toBe(
      '250',
    );
    expect(container.querySelector('.cv-ledger-time')?.textContent).toContain('0.0');
    expect(
      container.querySelector('.traffic-actions button')?.getAttribute('aria-label'),
    ).toBe('Run');
    expect(
      JSON.parse(localStorage.getItem(sessionKey)!).topology.nodes.find(
        (node: { id: string }) => node.id === cache.id,
      ).config.cacheTtlMs,
    ).toBe(0);
    const history = JSON.parse(localStorage.getItem(CHALLENGES_KEY)!);
    expect(history.active).toBeNull();
    expect(history.attempts[challenge.id].topology).toEqual(freshStart(challenge));
  },
);

it('keeps an explicit challenge ahead of primary resume', () => {
  window.history.replaceState(
    null,
    '',
    '/?paused=1&workspace=resume&challenge=hold-the-line',
  );
  act(() => root.render(<App />));
  expect(container.querySelector('section.chal')?.textContent).toContain(
    challenge.name,
  );
  expect(ids()).toEqual(freshStart(challenge).nodes.map((node) => node.id));
  expect(JSON.parse(localStorage.getItem(sessionKey)!).topology.nodes).toEqual(
    primary.nodes,
  );
});

it('keeps an explicit share ahead of both primary resume and a challenge', async () => {
  const shared = PRESETS.find((preset) => preset.id === 'cache-aside')!.topology;
  const hash = await encodeTopology(shared);
  window.history.replaceState(
    null,
    '',
    `/?paused=1&workspace=resume&challenge=hold-the-line#${hash}`,
  );
  act(() => root.render(<App />));
  await act(async () => {
    for (let i = 0; i < 50 && ids().length !== shared.nodes.length; i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
  });
  expect(container.querySelector('section.chal')).toBeNull();
  expect(ids()).toEqual(shared.nodes.map((node) => node.id));
  expect(JSON.parse(localStorage.getItem(sessionKey)!).topology.nodes).toEqual(
    primary.nodes,
  );
});
