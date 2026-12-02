// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { logicalIntervals } from './RunTimeline';
import { RetainedChart } from './Metrics';

it('uses actual unequal interval durations and keeps no-settled percentages unmeasured', () => {
  const intervals = logicalIntervals([
    { atMs: 0, offered: 0, served: 0, failed: 0 },
    { atMs: 1000, offered: 100, served: 0, failed: 100 },
    { atMs: 101000, offered: 300, served: 0, failed: 300 },
    { atMs: 102000, offered: 300, served: 0, failed: 300 },
  ]);
  expect(intervals.map((point) => point.failedRps)).toEqual([100, 2, 0]);
  expect(intervals.map((point) => point.durationS)).toEqual([1, 100, 1]);
  expect(intervals.at(-1)!.errorPct).toBeNull();
});
it('renders true latency gaps and an actual simulated time domain without stretching text', () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <RetainedChart
        title="Window p99"
        unit="ms"
        fromMs={0}
        toMs={100000}
        series={[
          {
            label: 'Successful p99',
            className: 'mx-line-p99',
            values: [
              { fromMs: 0, toMs: 1000, value: 20 },
              { fromMs: 1000, toMs: 99000, value: null },
              { fromMs: 99000, toMs: 100000, value: 40 },
            ],
          },
        ]}
      />,
    ),
  );
  const path = host.querySelector('path')!.getAttribute('d')!;
  expect(path.match(/M/g)).toHaveLength(2);
  expect(path).toContain('L10.00,');
  expect(path).toContain('M990.00,');
  expect(host.textContent).toContain('100.0s');
  expect(host.querySelector('.mx-layer-scaled')!.textContent).toBe('');
  act(() => root.unmount());
  host.remove();
});
