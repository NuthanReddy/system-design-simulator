// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Engine } from '../sim/engine';
import { DataSafetySampler } from '../sim/data-safety';
import { MeasuredRunRecorder } from '../sim/measured-run';
import { RunReview, RunStages } from './RunReview';
import { makeNode } from '../sim/presets';

afterEach(() => {
  document.body.innerHTML = '';
});
describe('honest primary run briefs', () => {
  it.each(['inactive', 'chargeable', 'writebehind', 'replica', 'violated'] as const)(
    'grades normal-user SLOs separately while preserving %s safety scope',
    (safetyScope) => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
        true;
      const engine = new Engine({ nodes: [], edges: [] });
      const safety = new DataSafetySampler();
      safety.begin(engine, 'scrubbed');
      const recorder = new MeasuredRunRecorder('scrubbed', engine, {
        p99Ms: 1000,
        maxErrorPct: 1,
        durationS: 1,
      });
      for (let i = 0; i < 10; i++) engine.advance(100);
      const result = structuredClone(
        recorder.finish(
          engine,
          safety.sample(engine, 'scrubbed', {}, true),
          'completed',
        ),
      );
      result.offered = 1011;
      result.served = 792;
      result.failed = 219;
      result.p99Ms = 2;
      result.latencyFullRun = true;
      result.measurement.normalOutcomes = {
        ...result.measurement.outcomes,
        offered: 792,
        served: 792,
        failed: 0,
        unresolved: 0,
      };
      result.measurement.attacks = {
        offered: 219,
        blockedAtEdge: 219,
        leakedToOrigin: 0,
      };
      result.goalChecks = result.goalChecks.map((check) =>
        check.metric === 'latency' || check.metric === 'success'
          ? {
              ...check,
              actual: check.metric === 'latency' ? 2 : 0,
              eligible: 792,
              samples: 792,
              state: 'pass' as const,
            }
          : check,
      );
      if (safetyScope === 'chargeable') {
        const node = makeNode('service', 0, 0);
        node.config.chargeable = 1;
        result.design.nodes = [node];
      } else if (safetyScope === 'writebehind') {
        result.design.nodes = [makeNode('writebehind', 0, 0)];
      } else if (safetyScope === 'replica') {
        const node = makeNode('replica', 0, 0);
        node.config.replicationLagMs = 100;
        result.design.nodes = [node];
      } else if (safetyScope === 'violated') {
        result.goalChecks = result.goalChecks.map((check) =>
          check.metric === 'doubleCharges'
            ? { ...check, actual: 1, eligible: 1, samples: 1, state: 'fail' as const }
            : check,
        );
      }
      const host = document.createElement('div');
      const root = createRoot(host);
      act(() =>
        root.render(<RunReview result={result} onEdit={() => {}} onRerun={() => {}} />),
      );
      const headline = host.querySelector('.run-review__lead')!.textContent;
      if (safetyScope === 'inactive')
        expect(headline).toBe('Requirements held within the checked scope.');
      else expect(headline).not.toContain('Requirements held');
      expect(host.textContent).toContain('219 blocked at edge · 0 leaked to origin');
      expect(host.textContent).toContain('not safety passes');
      act(() => root.unmount());
    },
  );

  it('distinguishes sampled bytes from payload forecasts and labels resource failures', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    const engine = new Engine({
      nodes: [],
      edges: [],
      packetSize: { kind: 'fixed', requestBytes: 4096, responseBytes: 16384 },
    });
    const safety = new DataSafetySampler();
    safety.begin(engine, 'payload');
    const recorder = new MeasuredRunRecorder('payload', engine, {
      p99Ms: 1000,
      maxErrorPct: 1,
      durationS: 1,
    });
    for (let i = 0; i < 10; i++) engine.advance(100);
    const result = structuredClone(
      recorder.finish(engine, safety.sample(engine, 'payload', {}, true), 'completed'),
    );
    result.bytesOffered = 1048576;
    result.bytesServed = 524288;
    result.bytesTransferred = 2097152;
    result.payloadCompression = {
      preset: 'gzip',
      requestInflationRatio: 4,
      responseInflationRatio: 4,
      codecCpuMsPerMib: 1,
    };
    result.bytesDecompressed = 2 * 1024 ** 3;
    result.measurement.failuresByReason = {
      bandwidth: 3,
      oom: 2,
      'payload-too-large': 5,
    };
    result.measurement.normalOutcomes = {
      ...result.measurement.outcomes,
      offered: 80,
      served: 80,
      failed: 0,
      unresolved: 0,
    };
    result.measurement.attacks = { offered: 20, blockedAtEdge: 18, leakedToOrigin: 2 };
    result.p99Ms = 2;
    result.measurement.normalWholeRun = {
      successfulSamples: 100001,
      p99Ms: 2,
      coverage: 'complete',
      quantileMethod: 'bounded-histogram',
      relativeErrorBound: 0.01,
      absoluteResolutionMs: 0.000001,
    };
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() =>
      root.render(<RunReview result={result} onEdit={() => {}} onRerun={() => {}} />),
    );
    expect(host.textContent).toContain('Offered data: 1.00 MiB');
    expect(host.textContent).toContain('Served data: 512.00 KiB');
    expect(host.textContent).toContain('Transferred data: 2.00 MiB');
    expect(host.textContent).toContain(
      'Observed offered / served / transferred Gbps: 0.008 / 0.004 / 0.017',
    );
    expect(host.textContent).toContain('not target count × mean-size forecasts');
    expect(host.textContent).toContain('Bandwidth exhausted: 3');
    expect(host.textContent).toContain('Out of memory: 2');
    expect(host.textContent).toContain('HTTP 413): 5');
    expect(host.textContent).toContain(
      'Decompressed payload volume expanded in compute: 2.00 GiB',
    );
    expect(host.textContent).toContain('Request size4.00 KiB');
    expect(
      host.querySelector('[aria-label="Observed payload throughput"]')?.textContent,
    ).not.toContain('requestBytes');
    expect(host.textContent).toContain('18 blocked at edge · 2 leaked to origin');
    expect(host.textContent).toContain('80 offered, 80 served, 0 failed');
    expect(host.textContent).toContain('Approximate p99');
    expect(host.textContent).toContain('rounded up by at most 1%');
    act(() => root.unmount());
  });
  it('labels safety metrics and separates untested zero from sampled zero, with an explicitly paused rerun', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    const engine = new Engine({ nodes: [], edges: [] });
    const safety = new DataSafetySampler();
    safety.begin(engine, 'labels');
    const recorder = new MeasuredRunRecorder('labels', engine, {
      p99Ms: 1000,
      maxErrorPct: 1,
      durationS: 1,
    });
    engine.advance(1000);
    const captured = recorder.finish(
      engine,
      safety.sample(engine, 'labels', {}, true),
      'completed',
    );
    const result = {
      ...captured,
      goalChecks: [
        {
          metric: 'lostAckedWrites',
          unit: 'count',
          actual: 0,
          limit: 0,
          eligible: 0,
          samples: 0,
          numerator: 0,
          denominator: null,
          state: 'not-measured',
        },
        {
          metric: 'doubleCharges',
          unit: 'count',
          actual: 0,
          limit: 0,
          eligible: 3,
          samples: 3,
          numerator: 0,
          denominator: 3,
          state: 'pass',
        },
        {
          metric: 'staleReads',
          unit: 'fraction',
          actual: 0,
          limit: 0,
          eligible: 0,
          samples: 0,
          numerator: 0,
          denominator: null,
          state: 'unsupported',
        },
        {
          metric: 'latency',
          unit: 'ms',
          actual: 0,
          limit: 1000,
          eligible: 0,
          samples: 0,
          numerator: null,
          denominator: null,
          state: 'not-measured',
        },
        {
          metric: 'success',
          unit: '%',
          actual: null,
          limit: 1,
          eligible: 0,
          samples: 0,
          numerator: null,
          denominator: null,
          state: 'pending',
        },
      ],
    } as typeof captured;
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host),
      onRerun = vi.fn();
    act(() =>
      root.render(<RunReview result={result} onEdit={() => {}} onRerun={onRerun} />),
    );
    const rows = [
      ...host.querySelectorAll('.run-review > .run-review__table tbody tr'),
    ];
    expect(rows[0].textContent).toContain('Lost acknowledged writes');
    expect(rows[0].textContent).toContain('Not tested');
    expect(rows[0].textContent).toContain('No eligible samples');
    expect(rows[1].textContent).toContain('Duplicate committed charges');
    expect(rows[1].textContent).toContain('0.00');
    expect(rows[1].textContent).toContain('Held');
    expect(rows[2].textContent).toContain('Stale read-your-writes');
    expect(rows[2].textContent).not.toContain('0.00');
    expect(
      rows.map((row) => row.querySelectorAll('td')[2].textContent?.trim()),
    ).toEqual([
      'Not tested',
      'Held',
      'Not modeled',
      'Not tested',
      'Pending unresolved requests',
    ]);
    const button = [...host.querySelectorAll('button')].find(
      (button) => button.textContent === 'Prepare rerun with current design',
    )!;
    act(() => button.click());
    expect(onRerun).toHaveBeenCalledOnce();
    expect(host.textContent).toContain('current design paused');
    expect(host.textContent).toContain('Press Run experiment');
    act(() => root.unmount());
  });
  it('uses the four requested stage names without changing their existing action keys', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    const onStage = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    act(() =>
      root.render(
        <RunStages
          stage="goals"
          onStage={onStage}
          goals={{ p99Ms: 1000, maxErrorPct: 1, durationS: 60 }}
          onGoals={() => {}}
          active={false}
          running={false}
          hasResult
          onStart={() => {}}
          onFinish={() => {}}
        />,
      ),
    );
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('nav button')];
    expect(
      buttons.map((button) =>
        [...button.childNodes]
          .filter(
            (node) => !(node instanceof Element && node.hasAttribute('aria-hidden')),
          )
          .map((node) => node.textContent)
          .join('')
          .trim(),
      ),
    ).toEqual(['Set requirements', 'Simulate', 'Evaluate']);
    for (const button of buttons) act(() => button.click());
    expect(onStage.mock.calls.map(([stage]) => stage)).toEqual([
      'goals',
      'run',
      'summary',
    ]);
    expect(host.textContent).toContain('Personal evaluation requirements');
    act(() => root.unmount());
  });

  for (const status of ['completed', 'captured', 'aborted'] as const) {
    it(`does not turn ${status} empty evidence into a pass`, () => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
        true;
      const engine = new Engine({ nodes: [], edges: [] });
      const safety = new DataSafetySampler();
      safety.begin(engine, status);
      const recorder = new MeasuredRunRecorder(status, engine, {
        p99Ms: 1000,
        maxErrorPct: 1,
        durationS: 1,
      });
      for (let i = 0; i < 10; i++) engine.advance(100);
      const result = recorder.finish(
        engine,
        safety.sample(engine, status, {}, true),
        status,
      );
      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      act(() =>
        root.render(<RunReview result={result} onEdit={() => {}} onRerun={() => {}} />),
      );
      expect(host.querySelector('.run-review__lead')?.textContent).not.toContain(
        'Requirements held',
      );
      expect(
        host.querySelector('[aria-label="Evaluate"] h2')?.textContent?.trim(),
      ).toBe('Evaluate');
      expect(host.querySelector('[aria-label="Evaluate"] h3')?.textContent).toBe(
        'Summary & recommendations',
      );
      expect(host.textContent).toContain('N/A (no successful samples)');
      expect(host.textContent).toContain('not proof');
      expect(host.textContent).toContain('Per-operation requirements are unsupported');
      act(() => root.unmount());
    });
  }
});
