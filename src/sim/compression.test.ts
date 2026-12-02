import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { defaultConfig } from './presets';
import {
  COMPRESSION_PRESETS,
  codecCpuMs,
  decompressedPayloadBytes,
  normalizePayloadCompression,
  parsePayloadCompressionConfig,
  type PayloadCompressionConfig,
} from './packet-size';
import { parseMemoryConfig, requestMemoryBytes } from './memory';
import {
  compileTrafficSpec,
  parseRunTrafficSpec,
  parseTrafficProfile,
} from './traffic-profile';
import { defaultHostControls } from './host-controls';
import { DataSafetySampler } from './data-safety';
import { MeasuredRunRecorder, comparableRuns, runInputKey } from './measured-run';
import type { NodeConfig, NodeKind, Topology } from './types';
import { RunMeasurementCapture } from './run-measurement';
import { MAX_RECORDED_LATENCIES } from './traffic-limits';

const MiB = 1048576;
const gzip: PayloadCompressionConfig = {
  preset: 'custom',
  requestInflationRatio: 4,
  responseInflationRatio: 1,
  codecCpuMsPerMib: 2,
};
function node(id: string, kind: NodeKind, config: Partial<NodeConfig> = {}) {
  return {
    id,
    kind,
    label: id,
    x: 0,
    y: 0,
    config: {
      ...defaultConfig(kind),
      serviceMs: 1,
      serviceCv: 0,
      capacity: 100,
      queueLimit: 10000,
      timeoutMs: 0,
      retries: 0,
      errorRate: 0,
      ...config,
    },
  };
}
function topology(): Topology {
  return {
    nodes: [node('client', 'client', { rps: 1 }), node('svc', 'service')],
    edges: [{ id: 'cs', from: 'client', to: 'svc', weight: 1 }],
  };
}
function advance(e: Engine, ms: number) {
  const until = e.now + ms;
  while (e.now < until) e.advance(Math.min(100, until - e.now));
}
function offered(t: Topology, rps = 100, durationS = 1): Engine {
  const e = new Engine(t, 42);
  e.beginTrafficRun(
    compileTrafficSpec(
      {
        version: 2,
        functions: [
          { id: 'normal', kind: 'constant', enabled: true, rps, startS: 0, durationS },
        ],
      },
      42,
      30,
      0,
      [{ id: 'client', weight: 1 }],
    ),
  );
  return e;
}
function queued(): Topology {
  return {
    nodes: [
      node('client', 'client'),
      node('queue', 'queue', { serviceMs: 0 }),
      node('worker', 'worker', { capacity: 8, serviceMs: 100 }),
    ],
    edges: [
      { id: 'publish', from: 'client', to: 'queue', weight: 1 },
      { id: 'pull', from: 'queue', to: 'worker', weight: 1 },
    ],
    packetSize: { kind: 'fixed', requestBytes: 2 * MiB, responseBytes: 4096 },
  };
}

describe('wire compression stays orthogonal to heap and codec work', () => {
  it('models directional inflation, simultaneous compressed scratch, and codec work exactly', () => {
    expect(decompressedPayloadBytes(MiB, 64, gzip)).toEqual({
      requestBytes: 4 * MiB,
      responseBytes: 64,
      codecScratchBytes: MiB,
    });
    expect(requestMemoryBytes({}, MiB, 64, gzip)).toBe(64 * 1024 + 9 * MiB + 128);
    expect(requestMemoryBytes({ memoryWorkingSetMultiplier: 0.5 }, MiB, 64, gzip)).toBe(
      64 * 1024 + 3 * MiB + 32,
    );
    expect(codecCpuMs(MiB, 64, gzip)).toBe(8);
    expect(codecCpuMs(MiB, MiB, COMPRESSION_PRESETS['brotli-reply'])).toBe(11);
  });
  it('validates explicit ratios and CPU while rejecting getter and unknown-key imports', () => {
    expect(parsePayloadCompressionConfig(gzip)).toEqual(gzip);
    for (const patch of [
      { requestInflationRatio: 0.9 },
      { responseInflationRatio: 65 },
      { codecCpuMsPerMib: 21 },
      { codecCpuMsPerMib: NaN },
      { preset: 'fake' },
      { other: 1 },
    ])
      expect(parsePayloadCompressionConfig({ ...gzip, ...patch })).toBeNull();
    const getter = { ...gzip };
    Object.defineProperty(getter, 'requestInflationRatio', {
      get: () => {
        throw Error('read');
      },
      enumerable: true,
    });
    expect(parsePayloadCompressionConfig(getter)).toBeNull();
    expect(
      parsePayloadCompressionConfig({
        ...gzip,
        requestInflationRatio: 64,
        codecCpuMsPerMib: 20,
      }),
    ).not.toBeNull();
    expect(normalizePayloadCompression(COMPRESSION_PRESETS.none)).toBeUndefined();
    expect(parseMemoryConfig({ maxDecompressedPayloadMb: 1 }, 'worker')).toEqual({
      maxDecompressedPayloadMb: 1,
    });
    expect(parseMemoryConfig({ maxDecompressedPayloadMb: 1025 }, 'service')).toBeNull();
    expect(parseMemoryConfig({ maxDecompressedPayloadMb: 2 }, 'db')).toBeNull();
  });
  it('preserves legacy snapshots, RNG, payload opt-out, and input hash for explicit none', () => {
    const t = topology();
    const none = { ...t, payloadCompression: COMPRESSION_PRESETS.none };
    const a = new Engine(t, 42),
      b = new Engine(none, 42);
    advance(a, 2000);
    advance(b, 2000);
    expect(b.snapshot()).toEqual(a.snapshot());
    expect(b.packetSizeDistribution()).toBeNull();
    expect(b.exportTopology().payloadCompression).toBeUndefined();
    expect(runInputKey(none, 42, 2)).toBe(runInputKey(t, 42, 2));
    expect(runInputKey({ ...t, payloadCompression: gzip }, 42, 2)).not.toBe(
      runInputKey(t, 42, 2),
    );
    const profile = {
      version: 1 as const,
      baseline: { kind: 'steady' as const, rps: 1 },
      surges: [],
    };
    expect(
      parseTrafficProfile({ ...profile, payloadCompression: COMPRESSION_PRESETS.none }),
    ).toEqual(profile);
  });
  it('parses profile/run overrides and applies live compression changes without mutating sampled work', () => {
    const e = offered(topology(), 1);
    const spec = e.readTrafficSpec()!;
    spec.payloadCompression = gzip;
    expect(parseRunTrafficSpec(spec)?.payloadCompression).toEqual(gzip);
    e.beginTrafficRun(spec);
    expect(e.payloadCompressionConfig()).toEqual(gzip);
    e.setPayloadCompression(COMPRESSION_PRESETS['ingest-batch']);
    expect(e.readTrafficSpec()?.profile.payloadCompression).toEqual(
      COMPRESSION_PRESETS['ingest-batch'],
    );
    expect(e.payloadCompressionConfig()).toEqual(COMPRESSION_PRESETS['ingest-batch']);
    e.setPayloadCompression(null);
    expect(e.payloadCompressionConfig()).toBeNull();
  });
  it('keeps wire byte counters exact while adding codec CPU to real own-work latency', () => {
    const t = topology();
    t.packetSize = { kind: 'fixed', requestBytes: MiB, responseBytes: 64 };
    t.payloadCompression = gzip;
    t.edges[0].bandwidthGbps = 1;
    const e = new Engine(t, 17);
    while (e.snapshot().nodes.client.totalCompleted === 0 && e.now < 5000) e.advance(1);
    expect(e.snapshot().system.p50).toBeCloseTo(1 + 8 + ((MiB + 64) * 8) / 1e6, 8);
    expect(e.snapshot().network!.cs.requestBytesSerialized).toBe(MiB);
    expect(e.snapshot().network!.cs.responseBytesSerialized).toBe(64);
  });
  it('counts decompressed volume at actual Service/Worker starts, not offered packets or edge proxies', () => {
    const t = topology();
    t.packetSize = { kind: 'fixed', requestBytes: MiB, responseBytes: 64 };
    t.payloadCompression = gzip;
    const e = offered(t, 20, 0.2);
    const capture = e.startRunMeasurement('expanded', 1000);
    advance(e, 1000);
    const completed = e.snapshot().nodes.svc.totalCompleted;
    expect(completed).toBeGreaterThan(0);
    expect(capture.read(e.now).bytesDecompressed).toBe(completed * (4 * MiB + 64));
    expect(capture.read(e.now).bytesOffered).toBe(completed * (MiB + 64));
  });
  it.each([undefined, 64])(
    'guards expanded payload before allocation with memoryMb=%s',
    (memoryMb) => {
      const t = topology();
      t.packetSize = { kind: 'fixed', requestBytes: MiB, responseBytes: 64 };
      t.payloadCompression = gzip;
      Object.assign(t.nodes[1].config, {
        maxDecompressedPayloadMb: 2,
        memoryMb,
        baseMemoryMb: 0,
      });
      const e = offered(t, 20, 0.2);
      const capture = e.startRunMeasurement('guard', 1000);
      advance(e, 1000);
      expect(e.snapshot().failuresByReason['payload-too-large']).toBe(
        e.snapshot().system.totalRequests,
      );
      expect(e.snapshot().nodes.svc.totalCompleted).toBe(0);
      expect(e.snapshot().failuresByReason.oom ?? 0).toBe(0);
      expect(capture.read(e.now).bytesDecompressed).toBe(0);
    },
  );
  it('propagates compression through downstream services and detached queue/worker messages', () => {
    const t = queued();
    t.payloadCompression = gzip;
    t.nodes.splice(1, 0, node('svc', 'service'));
    t.edges[0] = { id: 'input', from: 'client', to: 'svc', weight: 1 };
    t.edges.push({ id: 'enqueue', from: 'svc', to: 'queue', weight: 1 });
    t.nodes.find((n) => n.id === 'worker')!.config.maxDecompressedPayloadMb = 4;
    const e = offered(t, 20, 0.2);
    const capture = e.startRunMeasurement('queue-compression', 1000);
    advance(e, 1000);
    const count = e.snapshot().system.totalRequests;
    expect(e.snapshot().nodes.worker.totalFailed).toBe(count);
    expect(e.snapshot().nodes.worker.totalCompleted).toBe(0);
    expect(e.snapshot().nodes.client.totalCompleted).toBe(count);
    expect(capture.read(e.now).bytesDecompressed).toBe(count * (8 * MiB + 4096));
  });
});

describe('refusal envelopes and inbound doors', () => {
  it.each(['oom', 'payload-too-large'] as const)(
    'uses <=512 byte %s replies in serializer and transferred accounting',
    (reason) => {
      const t = topology();
      t.packetSize = { kind: 'fixed', requestBytes: 64, responseBytes: 10 * MiB };
      t.edges[0].bandwidthGbps = 0.1;
      Object.assign(
        t.nodes[1].config,
        reason === 'oom'
          ? { memoryMb: 64, baseMemoryMb: 63 }
          : { maxDecompressedPayloadMb: 1 },
      );
      const e = offered(t, 20, 0.2);
      const capture = e.startRunMeasurement('refused', 1000);
      advance(e, 1000);
      const count = e.snapshot().system.totalRequests;
      expect(e.snapshot().failuresByReason[reason]).toBe(count);
      expect(e.snapshot().network!.cs.responseBytesSerialized).toBe(512 * count);
      expect(e.snapshot().network!.cs.requestBytesSerialized).toBe(64 * count);
      expect(capture.read(e.now).bytesTransferred).toBe((64 + 512) * count);
      expect(e.snapshot().failuresByReason.bandwidth ?? 0).toBe(0);
    },
  );
  it('counts small error envelopes on unlimited links too', () => {
    const t = topology();
    t.packetSize = { kind: 'fixed', requestBytes: 64, responseBytes: 10 * MiB };
    t.nodes[1].config.maxDecompressedPayloadMb = 1;
    const e = offered(t, 20, 0.2),
      capture = e.startRunMeasurement('unlimited', 1000);
    advance(e, 1000);
    expect(capture.read(e.now).bytesTransferred).toBe(
      e.snapshot().system.totalRequests * 576,
    );
  });
  it('rate limits before either OOM or decompression-guard allocation', () => {
    const t = topology();
    t.packetSize = { kind: 'fixed', requestBytes: MiB, responseBytes: 64 };
    t.payloadCompression = gzip;
    const controls = defaultHostControls();
    controls.rateLimiter!.enabled = true;
    Object.assign(controls.rateLimiter!.config, { rateLimitRps: 10, burst: 1 });
    Object.assign(t.nodes[1].config, {
      hostControls: controls,
      memoryMb: 64,
      baseMemoryMb: 63,
      maxDecompressedPayloadMb: 2,
    });
    const e = offered(t);
    advance(e, 2000);
    expect(e.snapshot().failuresByReason.throttled).toBeGreaterThan(60);
    expect(e.snapshot().failuresByReason['payload-too-large']).toBeLessThanOrEqual(11);
    expect(e.snapshot().failuresByReason.oom ?? 0).toBe(0);
    expect(e.snapshot().nodes.svc.memoryUsedMb).toBe(57.6);
  });
});

describe('queue pull backpressure', () => {
  it('retains memory-blocked messages and eventually drains them without OOM', () => {
    const t = queued();
    Object.assign(t.nodes[2].config, { memoryMb: 264, baseMemoryMb: 240 });
    const e = offered(t, 400);
    advance(e, 1000);
    expect(e.snapshot().nodes.queue.queued).toBeGreaterThan(200);
    expect(e.snapshot().nodes.worker.totalFailed).toBe(0);
    expect(e.snapshot().nodes.worker.inFlight).toBeLessThanOrEqual(6);
    advance(e, 12000);
    expect(e.snapshot().nodes.queue.queued).toBe(0);
    expect(e.snapshot().nodes.worker.totalCompleted).toBe(
      e.snapshot().system.totalRequests,
    );
    expect(e.snapshot().nodes.worker.totalFailed).toBe(0);
  });
  it('buffers 2MiB pulls on a 100Mbps link without tail-dropping the broker backlog', () => {
    const t = queued();
    t.edges[1].bandwidthGbps = 0.1;
    const e = offered(t);
    advance(e, 1000);
    expect(e.snapshot().nodes.queue.queued).toBeGreaterThan(70);
    expect(e.snapshot().network!.pull.bandwidthDropRate).toBe(0);
    expect(e.snapshot().nodes.worker.totalFailed).toBe(0);
    expect(e.snapshot().nodes.worker.totalCompleted).toBeGreaterThan(0);
    expect(e.snapshot().nodes.worker.totalCompleted).toBeLessThan(7);
    advance(e, 30000);
    expect(e.snapshot().nodes.queue.queued).toBe(0);
    expect(e.snapshot().nodes.worker.totalCompleted).toBe(
      e.snapshot().system.totalRequests,
    );
    expect(e.snapshot().nodes.worker.totalFailed).toBe(0);
  });
  it('rejects individually impossible messages rather than deadlocking the queue', () => {
    const t = queued();
    t.packetSize = { kind: 'fixed', requestBytes: 8 * MiB, responseBytes: 4096 };
    Object.assign(t.nodes[2].config, { memoryMb: 64, baseMemoryMb: 63 });
    const e = offered(t, 20, 0.2);
    advance(e, 1000);
    expect(e.snapshot().nodes.queue.queued).toBe(0);
    expect(e.snapshot().nodes.worker.totalFailed).toBe(
      e.snapshot().system.totalRequests,
    );
    expect(e.snapshot().nodes.worker.totalCompleted).toBe(0);
  });
  it('waits for memory release even when the last CPU slot is freed just before resolution', () => {
    const t = queued();
    Object.assign(t.nodes[2].config, { memoryMb: 64, baseMemoryMb: 63 });
    const e = offered(t, 100, 0.2);
    advance(e, 5000);
    expect(e.snapshot().nodes.queue.queued).toBe(0);
    expect(e.snapshot().nodes.worker.totalFailed).toBe(0);
    expect(e.snapshot().nodes.worker.totalCompleted).toBe(
      e.snapshot().system.totalRequests,
    );
  });
  it('clears pending-pull reservations on reset and discard', () => {
    const t = queued();
    t.edges[1].bandwidthGbps = 0.1;
    t.nodes[2].config.memoryMb = 264;
    const e = offered(t);
    advance(e, 50);
    expect(e.snapshot().nodes.worker.memoryUsedMb).toBeGreaterThan(237.6);
    e.reset();
    expect(e.snapshot().nodes.worker.memoryUsedMb).toBeCloseTo(237.6);
    advance(e, 50);
    e.setTopology({
      ...t,
      nodes: t.nodes.filter((n) => n.id !== 'worker'),
      edges: t.edges.filter((edge) => edge.to !== 'worker'),
    });
    advance(e, 1000);
    expect(e.snapshot().nodes.worker).toBeUndefined();
    expect(e.runtimeStatus().modelLimited).toBe(false);
  });
});

describe('normal-user SLO and explicit attack cohorts', () => {
  it.each([0, 10, 1e8])(
    'keeps bounded whole-run and normal-cohort p99 beyond the exact cap (%s ms)',
    (tailMs) => {
      const capture = new RunMeasurementCapture('histogram', 0, 2000);
      for (let rid = 1; rid <= MAX_RECORDED_LATENCIES + 1; rid++) {
        capture.offer(1, rid, 'normal');
        capture.settle(100, 1, true, rid > 98000 ? tailMs : 0, 'error', rid, 'normal');
      }
      capture.offer(1, MAX_RECORDED_LATENCIES + 2, 'bad-ip');
      capture.settle(
        100,
        1,
        false,
        0.05,
        'rejected',
        MAX_RECORDED_LATENCIES + 2,
        'bad-ip',
      );
      const result = capture.read(1000);
      for (const whole of [result.wholeRun, result.normalWholeRun!]) {
        expect(whole.coverage).toBe('complete');
        expect(whole.successfulSamples).toBe(MAX_RECORDED_LATENCIES + 1);
        expect(whole.quantileMethod).toBe('bounded-histogram');
        expect(whole.p99Ms).toBeGreaterThanOrEqual(tailMs);
        expect(whole.p99Ms).toBeLessThanOrEqual(tailMs * 1.01);
      }
      capture.stop(1000, 'Model coverage invalidated', true);
      expect(capture.read(1000).wholeRun.p99Ms).toBeNull();
      expect(capture.read(1000).normalWholeRun!.p99Ms).toBeNull();
    },
  );

  function scrubbed(kind: 'anycast' | 'lb', enabled: boolean) {
    const t = topology();
    t.nodes.splice(
      1,
      0,
      node(
        'edge',
        kind,
        kind === 'anycast'
          ? { ddosMitigation: enabled }
          : { lbCategory: 'l7', lbWafEnabled: enabled, lbHeaderFilter: enabled },
      ),
    );
    t.edges = [
      { id: 'ce', from: 'client', to: 'edge', weight: 1 },
      { id: 'es', from: 'edge', to: 'svc', weight: 1 },
    ];
    const e = new Engine(t, 42);
    e.beginTrafficRun(
      compileTrafficSpec(
        {
          version: 2,
          functions: [
            {
              id: 'normal',
              enabled: true,
              kind: 'constant',
              rps: 80,
              startS: 0,
              durationS: 1,
              trafficClass: 'normal',
            },
            {
              id: 'attack',
              enabled: true,
              kind: 'constant',
              rps: 20,
              startS: 0,
              durationS: 1,
              trafficClass: kind === 'anycast' ? 'bad-ip' : 'bad-header',
            },
          ],
        },
        42,
        2,
        0,
        [{ id: 'client', weight: 1 }],
      ),
    );
    const safety = new DataSafetySampler();
    safety.begin(e, 'attack');
    const recorder = new MeasuredRunRecorder('attack', e, {
      p99Ms: 1000,
      maxErrorPct: 1,
      durationS: 2,
    });
    advance(e, 2000);
    return {
      e,
      result: recorder.finish(e, safety.sample(e, 'attack', {}, true), 'completed'),
    };
  }
  it.each(['anycast', 'lb'] as const)(
    'does not punish %s for filtering only attacks',
    (kind) => {
      const { e, result } = scrubbed(kind, true);
      expect(result.measurement.attacks!.offered).toBeGreaterThan(0);
      expect(result.measurement.attacks!.blockedAtEdge).toBe(
        result.measurement.attacks!.offered,
      );
      expect(result.measurement.attacks!.leakedToOrigin).toBe(0);
      expect(result.measurement.normalOutcomes!.failed).toBe(0);
      expect(
        result.measurement.normalOutcomes!.offered +
          result.measurement.attacks!.offered,
      ).toBe(result.offered);
      expect(result.failed).toBe(result.measurement.attacks!.offered);
      expect(result.goalChecks.find((check) => check.metric === 'success')!.state).toBe(
        'pass',
      );
      expect(
        result.goalChecks.find((check) => check.metric === 'success')!.actual,
      ).toBe(0);
      expect(e.snapshot().nodes.client.errorRate).toBe(0);
      expect(e.snapshot().nodes.edge.errorRate).toBe(0);
    },
  );
  it('records leaked attacks explicitly when edge scrubbing is disabled', () => {
    const { result } = scrubbed('anycast', false);
    expect(result.measurement.attacks!.blockedAtEdge).toBe(0);
    expect(result.measurement.attacks!.leakedToOrigin).toBe(
      result.measurement.attacks!.offered,
    );
    expect(result.measurement.normalOutcomes!.failed).toBe(0);
  });
  it('captures effective compression and prevents comparing differently encoded runs', () => {
    const run = (compression?: PayloadCompressionConfig) => {
      const e = offered({ ...topology(), payloadCompression: compression }, 20, 0.2);
      const safety = new DataSafetySampler();
      safety.begin(e, 'compressed-run');
      const r = new MeasuredRunRecorder('compressed-run', e, {
        p99Ms: 1000,
        maxErrorPct: 1,
        durationS: 1,
      });
      advance(e, 1000);
      return r.finish(e, safety.sample(e, 'compressed-run', {}, true), 'completed');
    };
    const a = run(),
      b = run(gzip);
    expect(b.payloadCompression).toEqual(gzip);
    expect(b.bytesDecompressed).toBeGreaterThan(0);
    expect(a.payloadCompression).toBeUndefined();
    expect(a.bytesDecompressed).toBeUndefined();
    expect(comparableRuns(a, b)).toBe(false);
  });
});
