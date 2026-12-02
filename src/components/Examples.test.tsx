// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Examples } from './Examples';
import { PRESETS } from '../sim/presets';

const { graphLoader, adapter } = vi.hoisted(() => ({
  graphLoader: vi.fn(),
  adapter: vi.fn(),
}));
vi.mock('../practice/native-practice-session', () => ({
  loadNativeWorkedGraph: graphLoader,
}));
vi.mock('../practice/primary-exercise', () => ({ importExerciseGraph: adapter }));
let root: Root;
let host: HTMLDivElement;
const load = vi.fn();
const nativeOpen = vi.fn();
const nativeCase = {
  id: 'url-shortener',
  title: 'URL shortener',
  group: 'data',
  difficulty: 'Easy',
  brief: 'A scenario workload, not an event topology.',
  concepts: ['cache'],
  editorial: { designs: [{ name: 'Fresh cache' }, { name: 'Direct database' }] },
};
const settle = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};
function show(props: Partial<Parameters<typeof Examples>[0]> = {}) {
  act(() =>
    root.render(
      <Examples
        open
        onClose={() => {}}
        presets={PRESETS}
        activePresetId={null}
        onLoad={load}
        onOpenNativeExample={nativeOpen}
        {...props}
      />,
    ),
  );
}
function button(text: string) {
  return [...document.querySelectorAll<HTMLButtonElement>('button')].find((entry) =>
    entry.textContent?.includes(text),
  )!;
}
function change(select: HTMLSelectElement, value: string) {
  act(() => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
function worked() {
  act(() => button('Worked solutions').click());
}
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  vi.clearAllMocks();
  nativeOpen.mockResolvedValue(null);
  graphLoader.mockResolvedValue({
    graph: { nodes: [{ id: 'cache', type: 'cache', label: 'Cache' }], edges: [] },
    catalog: { elementById: new Map([['cache', { name: 'Cache' }]]) },
    requirements: {},
    traffic: {},
    why: 'Keep reads cached.',
  });
  adapter.mockReturnValue({
    topology: PRESETS.find((entry) => entry.id === 'cache-aside')!.topology,
    limitations: ['Omitted non-request-path operational tooling (Metrics).'],
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL) => ({
      ok: true,
      json: async () =>
        input.pathname.endsWith('lite.json')
          ? { problems: [{ id: nativeCase.id }] }
          : nativeCase,
    })),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('groups sibling implementations by topic, keeps original identities and gates native graph preview', async () => {
  show({ onOpenWorkedExample: vi.fn() });
  await settle();
  worked();
  expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
  const topic = document.querySelector('[aria-label="URL shortener"]')!;
  expect(topic.textContent).toContain('URL shortener · Event blueprint');
  expect(topic.textContent).toContain('Worked architectures');
  expect(topic.textContent).not.toContain('Easy');
  act(() => button('Worked architectures').click());
  change(
    document.querySelector<HTMLSelectElement>('.ex-variant-label select')!,
    'direct-database',
  );
  expect(nativeOpen).not.toHaveBeenCalled();
  expect(graphLoader).not.toHaveBeenCalled();
  expect(button('Start in Simulator').disabled).toBe(true);
  expect(document.querySelector('.ex-reveal-hint')?.textContent).toContain(
    'Confirm "Reveal worked architecture"',
  );
  expect(document.querySelector('.ex-reveal-consent input')).not.toBeNull();
  act(() =>
    document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(),
  );
  await settle();
  expect(graphLoader).toHaveBeenCalledWith('url-shortener', 'direct-database');
  expect(document.querySelector('.ex-selection')?.textContent).toContain(
    'Omitted non-request-path operational tooling (Metrics).',
  );
  expect(document.querySelector('.ex-selection')?.textContent).toContain(
    'Keep reads cached.',
  );
  expect(
    document.querySelector('.ex-selection [aria-label="Components"]')?.textContent,
  ).toContain('Cache');
  expect(nativeOpen).not.toHaveBeenCalled();
  act(() => button('Start in Simulator').click());
  await settle();
  const [entry, variantId] = nativeOpen.mock.calls[0]!;
  expect(entry.id).toBe('native:url-shortener');
  expect(entry).not.toHaveProperty('topology');
  expect(variantId).toBe('direct-database');
  expect(load).not.toHaveBeenCalled();
});

it('previews the active starter on desktop without loading it or changing its route', async () => {
  const onSelectPreset = vi.fn();
  show({ activePresetId: 'cache-aside', onSelectPreset });
  await settle();
  expect(document.querySelector('.ex-selection h3')?.textContent).toContain('Cache');
  expect(
    document
      .querySelector('[data-preset="cache-aside"] button')
      ?.getAttribute('aria-pressed'),
  ).toBe('true');
  expect(document.querySelector('.ex-start-actions')?.textContent).toContain(
    'Start in Simulator',
  );
  expect(load).not.toHaveBeenCalled();
  expect(onSelectPreset).not.toHaveBeenCalled();
});

it('preselects and switches a real starter variant without installing; only Start loads it', async () => {
  const select = vi.fn();
  show({
    selectedPreset: 'single-server',
    selectedVariant: 'load-balanced',
    onSelectPreset: select,
  });
  await settle();
  const pane = document.querySelector('.ex-selection')!;
  expect(pane.textContent).toContain('Load balanced');
  expect(document.querySelector('[data-preset="single-server"]')).not.toBeNull();
  expect(load).not.toHaveBeenCalled();
  change(pane.querySelector<HTMLSelectElement>('select')!, 'sharded-database');
  expect(select).toHaveBeenCalledWith('single-server', 'sharded-database');
  expect(load).not.toHaveBeenCalled();
  expect(pane.textContent).not.toContain('Legacy playback');
  act(() => button('Start in Simulator').click());
  await settle();
  expect(load).toHaveBeenCalledWith(
    PRESETS.find((preset) => preset.id === 'sharded-database'),
  );
});

it('keeps list mounted, focuses list search on Back and never loads on Escape or Close', async () => {
  const close = vi.fn();
  show({ onClose: close });
  await settle();
  const preview = document.querySelector<HTMLButtonElement>(
    '[data-preset="load-balanced"] .ex-item',
  )!;
  act(() => {
    preview.focus();
    preview.click();
  });
  expect(document.activeElement).toBe(document.querySelector('.ex-selection'));
  expect(preview.isConnected).toBe(true);
  act(() => button('Back to examples').click());
  expect(document.activeElement).toBe(document.querySelector('.ex-search'));
  act(() => (document.activeElement as HTMLElement).blur());
  act(() =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    ),
  );
  expect(close).toHaveBeenCalledOnce();
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());
  expect(close).toHaveBeenCalledTimes(2);
  expect(load).not.toHaveBeenCalled();
  expect(nativeOpen).not.toHaveBeenCalled();
});

it.each([false, true])(
  'returns to the list without closing or reselecting a controlled variant (touch=%s)',
  async (touch) => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: touch })),
    );
    window.history.replaceState(null, '', '/?paused=1&view=examples');
    const close = vi.fn();
    const selectCase = vi.fn();
    const back = vi.fn();
    const beforeGraph = JSON.stringify(PRESETS[0]!.topology);
    function ControlledExamples() {
      const [search, setSearch] = useState(window.location.search);
      const params = new URLSearchParams(search);
      return (
        <Examples
          open
          onClose={close}
          presets={[...PRESETS]}
          activePresetId={null}
          onLoad={load}
          onOpenNativeExample={nativeOpen}
          onSelectCase={selectCase}
          selectedCase={params.get('case')}
          selectedPreset={params.get('starter')}
          selectedVariant={params.get('variant')}
          onSelectPreset={(id, variant) => {
            const url = new URL(window.location.href);
            url.searchParams.set('starter', id);
            if (variant) url.searchParams.set('variant', variant);
            window.history.replaceState(null, '', url);
            setSearch(url.search);
          }}
          onBackToList={() => {
            back();
            const url = new URL(window.location.href);
            for (const key of ['case', 'starter', 'variant'])
              url.searchParams.delete(key);
            url.searchParams.set('view', 'examples');
            window.history.replaceState(null, '', url);
            setSearch(url.search);
          }}
        />
      );
    }
    act(() => root.render(<ControlledExamples />));
    await settle();
    act(() =>
      document
        .querySelector<HTMLButtonElement>('[data-preset="single-server"] .ex-item')!
        .click(),
    );
    change(
      document.querySelector<HTMLSelectElement>('.ex-selection select')!,
      'load-balanced',
    );
    expect(new URLSearchParams(window.location.search).get('variant')).toBe(
      'load-balanced',
    );
    act(() => button('Back to examples').click());
    await settle();
    expect(back).toHaveBeenCalledOnce();
    expect(close).not.toHaveBeenCalled();
    expect(selectCase).not.toHaveBeenCalled();
    expect(document.querySelector('.ex-browser.has-selection')).toBeNull();
    expect(document.querySelector('.ex-collections')).not.toBeNull();
    expect(document.querySelector('.ex-search')).not.toBeNull();
    expect(document.activeElement).toBe(
      document.querySelector(touch ? '[aria-label="Close"]' : '.ex-search'),
    );
    const params = new URLSearchParams(window.location.search);
    expect(params.get('view')).toBe('examples');
    expect(params.has('case') || params.has('starter') || params.has('variant')).toBe(
      false,
    );
    expect(JSON.stringify(PRESETS[0]!.topology)).toBe(beforeGraph);
    expect(load).not.toHaveBeenCalled();
    expect(nativeOpen).not.toHaveBeenCalled();
  },
);

it('does not reopen a dismissed route during a stale controlled rerender', async () => {
  const props = { selectedPreset: 'single-server', selectedVariant: 'load-balanced' };
  show(props);
  await settle();
  act(() => button('Back to examples').click());
  show({ ...props, presets: [...PRESETS] });
  expect(document.querySelector('.ex-browser.has-selection')).toBeNull();
  expect(document.activeElement).toBe(document.querySelector('.ex-search'));
  expect(load).not.toHaveBeenCalled();
  show({ selectedPreset: 'cache-aside', presets: [...PRESETS] });
  expect(document.querySelector('.ex-browser.has-selection')).not.toBeNull();
  expect(document.querySelector('.ex-selection h3')?.textContent).toContain('Cache');
});

it('revokes native consent on variant change and retains callback errors without dismissing', async () => {
  const close = vi.fn();
  nativeOpen.mockResolvedValue('Your shelf is full.');
  show({ onClose: close });
  await settle();
  worked();
  act(() => button('Worked architectures').click());
  act(() =>
    document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(),
  );
  await settle();
  change(
    document.querySelector<HTMLSelectElement>('.ex-variant-label select')!,
    'direct-database',
  );
  expect(button('Start in Simulator').disabled).toBe(true);
  expect(document.querySelector('.ex-selection')?.textContent).not.toContain(
    'Keep reads cached.',
  );
  act(() =>
    document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(),
  );
  await settle();
  act(() => button('Start in Simulator').click());
  await settle();
  expect(document.querySelector('[role="alert"]')?.textContent).toBe(
    'Your shelf is full.',
  );
  expect(close).not.toHaveBeenCalled();
});

it('requires event worked consent and preserves worked start errors and original case callback', async () => {
  const select = vi.fn();
  const openWorked = vi.fn(() => 'Save failed.');
  show({ onSelectCase: select, onOpenWorkedExample: openWorked });
  await settle();
  worked();
  act(() => button('URL shortener · Event blueprint').click());
  expect(select).toHaveBeenCalledWith('url-shortener');
  expect(document.querySelector('.event-example-details h3')?.textContent).toBe(
    'URL shortener',
  );
  expect(button('Start in Simulator').disabled).toBe(true);
  expect(document.querySelector('.ex-reveal-hint')?.textContent).toContain(
    'Confirm "Reveal worked architecture"',
  );
  expect(openWorked).not.toHaveBeenCalled();
  act(() =>
    document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(),
  );
  expect(openWorked).not.toHaveBeenCalled();
  expect(
    document.querySelector<HTMLInputElement>('.ex-reveal-consent input')?.checked,
  ).toBe(true);
  expect(document.querySelector('.ex-reveal-hint')).toBeNull();
  act(() => button('Start in Simulator').click());
  expect(openWorked).toHaveBeenCalledOnce();
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('Save failed.');
});

it('searches actual topology and variants while keeping preview selected', async () => {
  show({ selectedPreset: 'single-server' });
  await settle();
  const input = document.querySelector<HTMLInputElement>('.ex-search')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      input,
      'cache',
    );
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(document.querySelector('.ex-selection h3')?.textContent).toContain(
    'Single server',
  );
  const cache = document.querySelector(
    '[data-preset="cache-aside"] [aria-label="Components"]',
  )!;
  expect(cache.textContent).toContain('Cache');
  expect(load).not.toHaveBeenCalled();
});

it('finds both URL shortener worked implementations from default Starters without guessing a collection', async () => {
  const openWorked = vi.fn(() => null);
  const back = vi.fn();
  const selectCase = vi.fn();
  show({
    onOpenWorkedExample: openWorked,
    onBackToList: back,
    onSelectCase: selectCase,
  });
  await settle();
  expect(button('Starter architectures').getAttribute('aria-pressed')).toBe('true');
  const search = document.querySelector<HTMLInputElement>('.ex-search')!;
  const setSearch = (value: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        search,
        value,
      );
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
  setSearch('URL shortener');
  const starterResults = document.querySelector(
    '[aria-labelledby="ex-starter-results-title"]',
  )!;
  const workedResults = document.querySelector(
    '[aria-labelledby="ex-worked-results-title"]',
  )!;
  expect(starterResults.querySelector('h3')?.textContent).toBe(
    'Starter architectures · 0',
  );
  expect(workedResults.querySelector('h3')?.textContent).toBe('Worked solutions · 2');
  expect(workedResults.querySelectorAll('.ex-item')).toHaveLength(2);
  expect(
    document.querySelector('.ex-browser-list > [role="status"]')?.textContent,
  ).toContain('2 results');
  expect(document.querySelector('.ex-empty')).toBeNull();
  expect(workedResults.querySelector('[aria-label="Components"]')).not.toBeNull();
  expect(button('Starter architectures').getAttribute('aria-pressed')).toBe('true');
  const before = JSON.stringify(Object.entries(localStorage));
  act(() => button('URL shortener · Event blueprint').click());
  expect(selectCase).toHaveBeenCalledWith('url-shortener');
  expect(button('Start in Simulator').disabled).toBe(true);
  act(() =>
    document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(),
  );
  expect(button('Start in Simulator').disabled).toBe(false);
  expect(openWorked).not.toHaveBeenCalled();
  act(() => button('Back to examples').click());
  expect(back).toHaveBeenCalledOnce();
  expect(search.value).toBe('URL shortener');
  expect(document.querySelector('.ex-browser.has-selection')).toBeNull();
  expect(button('Worked architectures')).toBeDefined();
  expect(JSON.stringify(Object.entries(localStorage))).toBe(before);
  expect(load).not.toHaveBeenCalled();
  expect(nativeOpen).not.toHaveBeenCalled();
  expect(graphLoader).not.toHaveBeenCalled();
  setSearch('');
  expect(
    document.querySelector('[aria-labelledby="ex-worked-results-title"]'),
  ).toBeNull();
  expect(document.querySelectorAll('[data-preset]')).toHaveLength(PRESETS.length);
});

it('also exposes matching starters when searching from Worked solutions', async () => {
  show({ onOpenWorkedExample: vi.fn() });
  await settle();
  worked();
  const search = document.querySelector<HTMLInputElement>('.ex-search')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      search,
      'Single server',
    );
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(button('Worked solutions').getAttribute('aria-pressed')).toBe('true');
  expect(
    document.querySelector('[data-preset="single-server"] .ex-item'),
  ).not.toBeNull();
  expect(
    document.querySelector('[aria-labelledby="ex-starter-results-title"]')?.textContent,
  ).toContain('Starter architectures');
  expect(load).not.toHaveBeenCalled();
  expect(nativeOpen).not.toHaveBeenCalled();
});

it('reports catalog loading failure and never enables dormant incident or path actions', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: false, status: 503 })),
  );
  const incident = vi.fn();
  const path = vi.fn();
  show({ onOpenIncident: incident, onOpenPath: path });
  await settle();
  worked();
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('503');
  expect(button('Incidents')).toBeUndefined();
  expect(button('Learning path')).toBeUndefined();
  expect(incident).not.toHaveBeenCalled();
  expect(path).not.toHaveBeenCalled();
});

it('reveals an actual importable worked graph without writing browser progress', async () => {
  const authored = (await import('../../learning/content/data/p/url-shortener.json'))
    .default;
  const actualLoader = await vi.importActual<
    typeof import('../practice/native-practice-session')
  >('../practice/native-practice-session');
  const actualAdapter = await vi.importActual<
    typeof import('../practice/primary-exercise')
  >('../practice/primary-exercise');
  graphLoader.mockImplementation(actualLoader.loadNativeWorkedGraph);
  adapter.mockImplementation(actualAdapter.importExerciseGraph);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL) => ({
      ok: true,
      json: async () =>
        input.pathname.endsWith('lite.json')
          ? { problems: [{ id: authored.id }] }
          : authored,
    })),
  );
  localStorage.setItem('preview-attempt-sentinel', '{"attempt":"unchanged"}');
  const before = JSON.stringify(Object.entries(localStorage));
  show();
  await settle();
  worked();
  act(() => button('Worked architectures').click());
  const checkbox = document.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  await act(async () => {
    checkbox.click();
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
  expect(graphLoader).toHaveBeenCalledOnce();
  expect(document.querySelector('.ex-selection [role="alert"]')).toBeNull();
  expect(
    document.querySelector('.ex-selection [aria-label="Components"]')?.textContent,
  ).toBeTruthy();
  expect(document.querySelector('.ex-selection')?.textContent).toContain(
    'Topology connections',
  );
  expect(JSON.stringify(Object.entries(localStorage))).toBe(before);
  expect(nativeOpen).not.toHaveBeenCalled();
  expect(load).not.toHaveBeenCalled();
  localStorage.removeItem('preview-attempt-sentinel');
});
