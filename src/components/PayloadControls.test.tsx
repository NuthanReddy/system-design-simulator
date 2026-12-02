// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NetworkEdgeControls, type NetworkEdgeView } from './NetworkControls';
import { MemoryControls } from './MemoryControls';
import { PacketSizeControls, PayloadForecast } from './PacketSizeControls';
import { OwnedLiveStats } from './Inspector';
import { OwnedControls } from './OwnedControls';
import {
  DEMAND_KEY,
  DemandProfileEditor,
  demandSpec,
  readDemandSettings,
  type DemandSettings,
} from './DemandProfile';
import { makeNode } from '../sim/presets';
import { defaultHostControls } from '../sim/host-controls';
import type { NodeStats, SimEdge, SimNode } from '../sim/types';
import {
  COMPRESSION_PRESETS,
  normalizePayloadCompression,
  type PacketSizeDistribution,
  type PayloadCompressionConfig,
} from '../sim/packet-size';
import { formatPayloadBytes } from './format';

let host: HTMLDivElement, root: Root;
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
function select(label: string, value: string) {
  const input = host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
  expect(input).toBeTruthy();
  act(() => {
    input.value = value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
function number(label: string, value: string, blur = false) {
  const lab = [...host.querySelectorAll('label')].find((l) =>
    l.textContent?.startsWith(label),
  )!;
  const input = lab.htmlFor
    ? host.querySelector<HTMLInputElement>(`[id="${lab.htmlFor}"]`)!
    : lab.querySelector<HTMLInputElement>('input')!;
  expect(input).toBeTruthy();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      input,
      value,
    );
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  if (blur)
    act(() => input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
  return input;
}

it('leaves unlimited links untouched, validates custom bandwidth and clears it', () => {
  const changed = vi.fn();
  let edge: SimEdge = { id: 'a-b', from: 'a', to: 'b', weight: 1 };
  function Harness() {
    const [value, setValue] = useState(edge);
    edge = value;
    return (
      <NetworkEdgeControls
        network={{
          edge: value,
          profile: { scope: 'unplaced', requestMs: 10, responseMs: 0, jitterMs: 0 },
          observed: undefined,
        }}
        onChange={(patch) => {
          changed(patch);
          setValue({ ...value, ...patch });
        }}
      />
    );
  }
  act(() => root.render(<Harness />));
  expect(changed).not.toHaveBeenCalled();
  expect(edge.bandwidthGbps).toBeUndefined();
  select('Connection bandwidth', '1000');
  expect(edge.bandwidthGbps).toBe(1000);
  select('Connection bandwidth', 'custom');
  expect(
    host.querySelector<HTMLSelectElement>('[aria-label="Connection bandwidth"]')?.value,
  ).toBe('custom');
  const input = number('Bandwidth limit', '0.0001');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(edge.bandwidthGbps).toBe(1000);
  number('Bandwidth limit', '250');
  expect(edge.bandwidthGbps).toBe(250);
  number('Bandwidth limit', '', true);
  expect(edge.bandwidthGbps).toBeUndefined();
  expect(host.textContent).toContain('250 ms TX');
  expect(host.querySelector('[type="range"]')).toBeNull();
});

it('names the 100 Mbps preset and shows observed peak against the configured full-duplex limit', () => {
  const edge: SimEdge = {
    id: 'a-b',
    from: 'a',
    to: 'b',
    weight: 1,
    bandwidthGbps: 0.1,
  };
  const observed = {
    throughputGbps: 0.09,
    requestGbps: 0.09,
    responseGbps: 0.01,
    bandwidthUtil: 0.9,
    txQueueWaitMs: 10,
    bandwidthDropRate: 0,
  } as NonNullable<NetworkEdgeView['observed']>;
  act(() =>
    root.render(
      <NetworkEdgeControls
        network={{
          edge,
          profile: { scope: 'unplaced', requestMs: 10, responseMs: 0, jitterMs: 0 },
          observed,
        }}
        onChange={() => {}}
      />,
    ),
  );
  expect(
    host.querySelector<HTMLOptionElement>(
      '[aria-label="Connection bandwidth"] option:checked',
    )?.textContent,
  ).toBe('100 Mbps');
  expect(host.textContent).toContain(
    'Peak direction: 0.090 Gbps / 0.1 Gbps limit · 90.0% utilization',
  );
});

it('normalizes lowered memory presets, rejects invalid baselines and retains disabled settings', () => {
  let node = makeNode('worker', 0, 0);
  const changed = vi.fn();
  function Harness() {
    const [value, setValue] = useState(node);
    node = value;
    return (
      <MemoryControls
        node={value}
        stats={null}
        onChange={(_, patch) => {
          changed(patch);
          setValue({ ...value, config: { ...value.config, ...patch } });
        }}
      />
    );
  }
  act(() => root.render(<Harness />));
  expect(changed).not.toHaveBeenCalled();
  select('Memory limit preset', '256');
  expect(node.config.memoryMb).toBe(256);
  expect(node.config.baseMemoryMb).toBeLessThan(256);
  select('Memory limit preset', 'custom');
  expect(
    host.querySelector<HTMLSelectElement>('[aria-label="Memory limit preset"]')?.value,
  ).toBe('custom');
  const prior = node.config.baseMemoryMb;
  const input = number('Baseline memory', '256');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(node.config.baseMemoryMb).toBe(prior);
  number('Per-request memory overhead', '128');
  select('Memory limit preset', 'off');
  expect(node.config.memoryMb).toBeUndefined();
  expect(node.config.memoryPerReqKb).toBe(128);
});

it('forecasts an effective limit fallback without opting an unset distribution into saved settings', () => {
  const onChange = vi.fn();
  const settings: DemandSettings = {
    enabled: false,
    profile: { version: 2, functions: [] },
    seed: 1,
    dayStartS: 0,
    clients: null,
  };
  act(() =>
    root.render(
      <DemandProfileEditor
        settings={settings}
        onChange={onChange}
        clients={[makeNode('client', 0, 0)]}
        durationS={60}
        onDuration={() => {}}
        effectivePacketSize={{
          kind: 'fixed',
          requestBytes: 4096,
          responseBytes: 16384,
        }}
        locked
        running
        onRun={() => {}}
        onFinish={() => {}}
      />,
    ),
  );
  expect(onChange).not.toHaveBeenCalled();
  expect(settings.profile.packetSize).toBeUndefined();
  expect(
    host.querySelector<HTMLSelectElement>('[aria-label="Payload preset"]')?.value,
  ).toBe('off');
  expect(host.querySelector('[aria-label="Payload target forecast"]')).toBeTruthy();
  expect(host.textContent).toContain('No explicit distribution has been saved');
  expect(
    host.querySelector('[aria-label="Payload preset"]')?.closest('fieldset')?.disabled,
  ).toBe(true);
});

it('uses binary units, validates distribution bounds and forecasts count times mean bytes', () => {
  let value: PacketSizeDistribution | undefined;
  const changed = vi.fn();
  function Harness() {
    const [packet, setPacket] = useState<PacketSizeDistribution>();
    value = packet;
    return (
      <>
        <PacketSizeControls
          value={packet}
          locked={false}
          onChange={(next) => {
            changed(next);
            setPacket(next);
          }}
        />
        <PayloadForecast value={packet} peakRps={1000} requests={1000} />
      </>
    );
  }
  act(() => root.render(<Harness />));
  expect(changed).not.toHaveBeenCalled();
  expect(host.querySelector('[aria-label="Payload target forecast"]')).toBeNull();
  select('Payload preset', 'default');
  expect(value).toEqual({ kind: 'fixed', requestBytes: 4096, responseBytes: 16384 });
  expect(host.textContent).toContain('Peak request 0.033 Gbps');
  expect(host.textContent).toContain('3.91 MiB');
  select('Distribution shape', 'uniform');
  const input = number('Minimum request', '32');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(value?.kind).toBe('uniform');
  if (value?.kind === 'uniform') expect(value.minRequestBytes).toBe(2048);
  select('Distribution shape', 'bimodal');
  number('Small packet share', '.8');
  expect(value?.kind).toBe('bimodal');
  select('Distribution shape', 'lognormal');
  number('Lognormal sigma', '2');
  if (value?.kind === 'lognormal') expect(value.sigma).toBe(2);
  select('Payload preset', 'off');
  expect(value).toBeUndefined();
});

it.each([1, 2] as const)(
  'preserves v%s payload through function changes without enabling default-client demand',
  (version) => {
    let settings: DemandSettings = {
      enabled: false,
      profile:
        version === 1
          ? {
              version: 1,
              baseline: { kind: 'steady', rps: 100 },
              surges: [],
              packetSize: { kind: 'fixed', requestBytes: 4096, responseBytes: 16384 },
              payloadCompression: COMPRESSION_PRESETS.gzip,
            }
          : {
              version: 2,
              functions: [],
              packetSize: { kind: 'fixed', requestBytes: 4096, responseBytes: 16384 },
              payloadCompression: COMPRESSION_PRESETS.gzip,
            },
      seed: 1,
      dayStartS: 0,
      clients: null,
    };
    function Harness() {
      const [current, setCurrent] = useState(settings);
      settings = current;
      return (
        <DemandProfileEditor
          settings={current}
          clients={[makeNode('client', 0, 0)]}
          durationS={60}
          onDuration={() => {}}
          onChange={setCurrent}
          locked={false}
          running={false}
          onRun={() => {}}
          onFinish={() => {}}
        />
      );

      it('restores canonical profile payloads, emits profile changes, and removes them on Off', () => {
        const packetSize: PacketSizeDistribution = {
          kind: 'fixed',
          requestBytes: 2097152,
          responseBytes: 10485760,
        };
        const client = makeNode('client', 0, 0);
        client.config.rps = 5000;
        localStorage.setItem(
          DEMAND_KEY,
          JSON.stringify({
            version: 1,
            settings: {
              enabled: true,
              profile: { version: 2, functions: [], packetSize },
              seed: 1,
              dayStartS: 0,
              clients: null,
            },
          }),
        );
        let current = readDemandSettings();
        const emitted = vi.fn();
        function Harness() {
          const [settings, setSettings] = useState(current);
          current = settings;
          return (
            <DemandProfileEditor
              settings={settings}
              onChange={(next) => {
                emitted(next);
                setSettings(next);
              }}
              clients={[client]}
              durationS={60}
              onDuration={() => {}}
              locked={false}
              running={false}
              onRun={() => {}}
              onFinish={() => {}}
              effectivePacketSize={packetSize}
            />
          );
        }
        try {
          act(() => root.render(<Harness />));
          expect(emitted).not.toHaveBeenCalled();
          expect(current.profile.packetSize).toEqual(packetSize);
          expect(
            host.querySelector<HTMLSelectElement>('[aria-label="Payload preset"]')
              ?.value,
          ).toBe('custom');
          expect(
            host.querySelector<HTMLSelectElement>('[aria-label="Distribution shape"]')
              ?.value,
          ).toBe('fixed');
          expect(host.textContent).toContain('Peak request 83.886 Gbps');
          expect(host.textContent).toContain('Peak reply 419.430 Gbps');
          expect(host.textContent).not.toContain(
            'No explicit distribution has been saved',
          );
          select('Payload preset', 'small');
          expect(current.profile.packetSize).toEqual({
            kind: 'fixed',
            requestBytes: 2048,
            responseBytes: 8192,
          });
          expect(Object.hasOwn(emitted.mock.calls.at(-1)![0], 'packetSize')).toBe(
            false,
          );
          const mode = [...host.querySelectorAll('select')].find((s) =>
            [...s.options].some((o) => o.value === 'functions'),
          )!;
          act(() => {
            mode.value = 'functions';
            mode.dispatchEvent(new Event('change', { bubbles: true }));
          });
          expect(demandSpec(current, [client], 60)?.profile.packetSize).toEqual(
            current.profile.packetSize,
          );
          select('Payload preset', 'off');
          expect(Object.hasOwn(current.profile, 'packetSize')).toBe(false);
          expect(demandSpec(current, [client], 60)?.profile.packetSize).toBeUndefined();
          expect(
            host.querySelector<HTMLSelectElement>('[aria-label="Payload preset"]')
              ?.value,
          ).toBe('off');
        } finally {
          localStorage.removeItem(DEMAND_KEY);
        }
      });
    }
    act(() => root.render(<Harness />));
    select('Payload preset', 'small');
    expect(settings.enabled).toBe(false);
    expect(settings.profile.payloadCompression).toEqual(COMPRESSION_PRESETS.gzip);
    const mode = [...host.querySelectorAll('select')].find((s) =>
      [...s.options].some((o) => o.value === 'functions'),
    )!;
    act(() => {
      mode.value = 'functions';
      mode.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(settings.profile.payloadCompression).toEqual(COMPRESSION_PRESETS.gzip);
    expect(settings.profile.packetSize).toEqual({
      kind: 'fixed',
      requestBytes: 2048,
      responseBytes: 8192,
    });
  },
);

it.each([
  { used: 128, smoothed: 0, percentage: '25.0%' },
  { used: 356.64, smoothed: 0.646, percentage: '69.7%' },
])(
  'shows instant memory usage $percentage rather than the smoothed controller signal',
  ({ used, smoothed, percentage }) => {
    const node = makeNode('service', 0, 0);
    node.config.memoryMb = 512;
    const stats = {
      memoryMb: 512,
      memoryUsedPerInstanceMb: used,
      memoryUtilization: smoothed,
      oomRate: 0,
    } as NodeStats;
    act(() =>
      root.render(<MemoryControls node={node} stats={stats} onChange={() => {}} />),
    );
    expect(host.textContent).toContain(
      `${used.toFixed(1)} / 512 MiB · ${percentage} instant usage`,
    );
    expect(host.querySelector('meter')?.value).toBe(used / 512);
  },
);

it('shows measured memory and autoscaler warming/cooldown targets with an unconfigured warning', () => {
  const node = makeNode('service', 0, 0);
  node.config.memoryMb = 512;
  const stats = {
    memoryMb: 512,
    memoryUsedPerInstanceMb: 460,
    memoryUtilization: 0.9,
    oomRate: 4,
    hostControls: {
      autoscaler: {
        enabled: true,
        watchedMetric: 'memory',
        watchedMemoryUtil: 0.9,
        memorySetpoint: 0.75,
        memoryUnconfigured: true,
        watchedUtil: 0.1,
        setpoint: 0.7,
        scalePhase: 'warming',
        phaseRemainingMs: 1200,
        watchedInstances: 2,
        targetInstances: 4,
        pendingInstances: 2,
      },
    },
  } as NodeStats;
  act(() =>
    root.render(
      <>
        <MemoryControls node={node} stats={stats} onChange={() => {}} />
        <OwnedLiveStats stats={stats} config={node.config} />
      </>,
    ),
  );
  expect(host.textContent).toContain('460.0 / 512 MiB');
  expect(host.textContent).toContain('Out-of-memory refusals: 4.0/s');
  expect(host.querySelector('meter')?.value).toBe(460 / 512);
  expect(host.textContent).toContain(
    'Watched memory utilization (smoothed, 500 ms) / target',
  );
  expect(host.textContent).toContain('Warming · 1.2s remaining');
  expect(host.textContent).toContain('2 / 4');
  expect(host.textContent).toContain('no configured memory limit');
  stats.hostControls!.autoscaler!.scalePhase = 'cooldown';
  act(() => root.render(<OwnedLiveStats stats={stats} config={node.config} />));
  expect(host.textContent).toContain('Cooldown · 1.2s remaining');
});

it('exposes a typed scaling metric and only relevant memory targets', () => {
  let node: SimNode = makeNode('service', 0, 0);
  node.config.hostControls = defaultHostControls();
  node.config.hostControls.autoscaler!.enabled = true;
  function Harness() {
    const [value, setValue] = useState(node);
    node = value;
    return (
      <OwnedControls
        node={value}
        onChange={(_, patch) =>
          setValue({ ...value, config: { ...value.config, ...patch } })
        }
      />
    );
  }
  act(() => root.render(<Harness />));
  expect(host.textContent).not.toContain('Target memory utilization');
  expect(host.textContent).toContain('Target CPU utilization');
  select('Scaling metric', 'memory');
  expect(host.textContent).not.toContain('Target CPU utilization');
  expect(node.config.hostControls?.autoscaler?.config.metric).toBe('memory');
  expect(host.textContent).toContain('Memory scaling needs a memory limit');
  number('Autoscaling · Target memory utilization', '0', true);
  expect(node.config.hostControls?.autoscaler?.config.targetMemoryUtil).toBe(0.75);
  number('Autoscaling · Target memory utilization', '.8', true);
  expect(node.config.hostControls?.autoscaler?.config.targetMemoryUtil).toBe(0.8);
});

it('keeps wire forecasts unchanged while compression inflates compute and supports custom codec costs', () => {
  let compression: PayloadCompressionConfig | undefined;
  const packet = { kind: 'fixed' as const, requestBytes: 524288, responseBytes: 4096 };
  function Harness() {
    const [value, setValue] = useState<PayloadCompressionConfig>();
    compression = value;
    return (
      <>
        <PacketSizeControls
          value={packet}
          onChange={() => {}}
          locked={false}
          compression={value}
          onCompressionChange={(next) => setValue(normalizePayloadCompression(next))}
        />
        <PayloadForecast
          value={packet}
          compression={value}
          peakRps={100}
          requests={100}
        />
      </>
    );
  }
  act(() => root.render(<Harness />));
  select('Wire compression', 'custom');
  expect(compression).toMatchObject({
    preset: 'custom',
    requestInflationRatio: 2,
    responseInflationRatio: 1,
  });
  expect(host.textContent).toContain('Request inflation in RAM');
  select('Wire compression', 'gzip');
  expect(compression).toEqual(COMPRESSION_PRESETS.gzip);
  expect(host.textContent).toContain('Peak request 0.419 Gbps');
  expect(host.textContent).toContain('Request 2.00 MiB (512.00 KiB wire × 4)');
  number('Request inflation in RAM', '8', true);
  number('Codec CPU per decompressed MiB', '2', true);
  expect(compression).toMatchObject({
    preset: 'custom',
    requestInflationRatio: 8,
    codecCpuMsPerMib: 2,
  });
  expect(host.textContent).toContain('Request 4.00 MiB');
  select('Wire compression', 'none');
  expect(compression).toBeUndefined();
  expect(host.textContent).toContain('Request 512.00 KiB');
});

it('explains wire to raw to resident memory and allows a 413 guard without enabling memory admission', () => {
  let node = makeNode('service', 0, 0);
  node.config.memoryMb = 512;
  node.config.baseMemoryMb = 128;
  function Harness() {
    const [value, setValue] = useState(node);
    node = value;
    return (
      <MemoryControls
        node={value}
        stats={null}
        packetSize={{ kind: 'fixed', requestBytes: 524288, responseBytes: 4096 }}
        payloadCompression={COMPRESSION_PRESETS['ingest-batch']}
        onChange={(_, patch) =>
          setValue({ ...value, config: { ...value.config, ...patch } })
        }
      />
    );
  }
  act(() => root.render(<Harness />));
  expect(host.textContent).toContain(
    '516.00 KiB wire → 4.00 MiB decompressed → 8.57 MiB resident RAM',
  );
  expect(host.textContent).toContain('Max ~44 concurrent/instance');
  number('Max decompressed payload', '4', true);
  expect(node.config.maxDecompressedPayloadMb).toBe(4);
  select('Memory limit preset', 'off');
  expect(node.config.memoryMb).toBeUndefined();
  expect(node.config.maxDecompressedPayloadMb).toBe(4);
  expect(host.textContent).toContain('HTTP 413');
  expect(formatPayloadBytes(1024 ** 3)).toBe('1.00 GiB');
  expect(formatPayloadBytes(1.5 * 1024 ** 4)).toBe('1.50 TiB');
});
