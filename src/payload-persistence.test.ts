import { describe, expect, it } from 'vitest';
import {
  buildClipboardText,
  cloneSubgraph,
  isTopology,
  parseClipboardText,
} from './clipboard';
import { buildDesignFile, parseDesignFile } from './designFile';
import { decodeTopology, encodeTopology } from './share';
import { packTopology, unpackTopology } from './share/wire';
import { defaultConfig } from './sim/presets';
import { Engine } from './sim/engine';
import type { Topology } from './sim/types';

function topology(): Topology {
  return {
    nodes: [
      {
        id: 'client',
        kind: 'client',
        label: 'Users',
        x: 0,
        y: 0,
        config: defaultConfig('client'),
      },
      {
        id: 'service',
        kind: 'service',
        label: 'API',
        x: 240,
        y: 0,
        config: {
          ...defaultConfig('service'),
          memoryMb: 512,
          baseMemoryMb: 128,
          memoryWorkingSetMultiplier: 2,
          memoryPerReqKb: 64,
          maxDecompressedPayloadMb: 128,
          hostControls: {
            version: 1,
            autoscaler: {
              enabled: true,
              config: {
                minCapacity: 1,
                maxCapacity: 16,
                targetUtil: 0.7,
                cooldownMs: 5000,
                warmupMs: 2000,
                scaleStepPct: 1,
                metric: 'memory',
                targetMemoryUtil: 0.7,
              },
            },
          },
        },
      },
    ],
    edges: [
      { id: 'wire', from: 'client', to: 'service', weight: 1, bandwidthGbps: 100 },
    ],
    packetSize: {
      kind: 'bimodal',
      smallShare: 0.9,
      smallRequestBytes: 4096,
      smallResponseBytes: 16384,
      largeRequestBytes: 4194304,
      largeResponseBytes: 4194304,
    },
    payloadCompression: {
      preset: 'ingest-batch',
      requestInflationRatio: 8,
      responseInflationRatio: 1,
      codecCpuMsPerMib: 0.8,
    },
  };
}

function expectModels(original: Topology, restored: Topology): void {
  expect(restored.packetSize).toEqual(original.packetSize);
  expect(restored.payloadCompression).toEqual(original.payloadCompression);
  expect(restored.nodes[1].config).toMatchObject(original.nodes[1].config);
  expect(restored.edges[0].bandwidthGbps).toBe(100);
}

describe('payload-aware design persistence', () => {
  it('keeps global payload metadata in the engine export used by loaded designs', () => {
    const t = topology();
    expect(new Engine(t, 1).exportTopology().packetSize).toEqual(t.packetSize);
    expect(new Engine(t, 1).exportTopology().payloadCompression).toEqual(
      t.payloadCompression,
    );
  });
  it('round-trips memory, scaling, bandwidth and payload distribution through the wire and share URL', async () => {
    const t = topology();
    expect(isTopology(t)).toBe(true);
    const wire = unpackTopology(packTopology(t));
    expect(wire).not.toBeNull();
    expectModels(t, wire!);
    const shared = await decodeTopology(await encodeTopology(t));
    expect(shared.status).toBe('ok');
    if (shared.status !== 'ok') throw new Error('Expected a decoded design');
    expectModels(t, shared.topology);
  });

  it('preserves payload models in design export/import and full-copy paste without sharing references', () => {
    const t = topology();
    const parsed = parseDesignFile(buildDesignFile(t));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.error);
    expectModels(t, parsed.topology);
    const text = buildClipboardText(t, new Set(t.nodes.map((node) => node.id)));
    const copied = parseClipboardText(text!);
    expect(copied).not.toBeNull();
    const cloned = cloneSubgraph(copied!, t, 48, 48);
    expectModels(t, cloned);
    if (cloned.packetSize?.kind === 'bimodal') cloned.packetSize.smallShare = 0.5;
    expect(t.packetSize).toMatchObject({ smallShare: 0.9 });
    const partial = parseClipboardText(buildClipboardText(t, new Set(['service']))!);
    expect(partial?.packetSize).toBeUndefined();
    expect(partial?.payloadCompression).toBeUndefined();
    expect(partial?.nodes[0].config.memoryMb).toBe(512);
  });

  it('rejects malformed optional models at the shared persistence boundary', () => {
    for (const patch of [
      { memoryMb: 63 },
      { memoryMb: Infinity },
      { baseMemoryMb: 512 },
      { memoryWorkingSetMultiplier: 33 },
      { memoryPerReqKb: -1 },
      { maxDecompressedPayloadMb: 0 },
      { maxDecompressedPayloadMb: 1025 },
    ]) {
      const bad = topology();
      Object.assign(bad.nodes[1].config, patch);
      expect(isTopology(bad)).toBe(false);
      expect(() => packTopology(bad)).toThrow();
      expect(parseDesignFile(buildDesignFile(bad)).ok).toBe(false);
    }
    for (const bandwidthGbps of [0, 0.0009, 100001, NaN]) {
      const bad = topology();
      bad.edges[0].bandwidthGbps = bandwidthGbps;
      expect(isTopology(bad)).toBe(false);
      expect(() => packTopology(bad)).toThrow();
    }
    const bad = topology();
    bad.packetSize = { kind: 'fixed', requestBytes: 63, responseBytes: 16384 };
    expect(isTopology(bad)).toBe(false);
    expect(() => packTopology(bad)).toThrow();
    bad.nodes[0].config.memoryMb = 512;
    expect(isTopology(bad)).toBe(false);
    for (const payloadCompression of [
      { preset: 'custom', requestInflationRatio: 0, responseInflationRatio: 1 },
      { preset: 'custom', requestInflationRatio: 65, responseInflationRatio: 1 },
      {
        preset: 'custom',
        requestInflationRatio: 2,
        responseInflationRatio: 1,
        codecCpuMsPerMib: 21,
      },
      { preset: 'unknown', requestInflationRatio: 2, responseInflationRatio: 1 },
    ]) {
      const invalid = { ...topology(), payloadCompression };
      expect(isTopology(invalid)).toBe(false);
    }
  });

  it('omits the new wire tail and clipboard property when models are unset', () => {
    const modeled = topology();
    const legacy: Topology = {
      nodes: modeled.nodes.map((node) => ({
        ...node,
        config: defaultConfig(node.kind),
      })),
      edges: modeled.edges.map(({ bandwidthGbps: _bandwidth, ...edge }) => edge),
    };
    const before = packTopology(legacy);
    const explicitUnset = {
      ...legacy,
      packetSize: undefined,
      payloadCompression: undefined,
      edges: legacy.edges.map((edge) => ({ ...edge, bandwidthGbps: undefined })),
      nodes: legacy.nodes.map((node) => ({
        ...node,
        config: {
          ...node.config,
          memoryMb: undefined,
          baseMemoryMb: undefined,
          memoryWorkingSetMultiplier: undefined,
          memoryPerReqKb: undefined,
          maxDecompressedPayloadMb: undefined,
        },
      })),
    };
    expect(packTopology(explicitUnset)).toEqual(before);
    expect(
      packTopology({
        ...legacy,
        payloadCompression: {
          preset: 'none',
          requestInflationRatio: 1,
          responseInflationRatio: 1,
        },
      }),
    ).toEqual(before);
    expect(
      buildClipboardText(explicitUnset, new Set(legacy.nodes.map((node) => node.id))),
    ).not.toContain('"packetSize"');
  });

  it('rejects malformed payload tails rather than partially applying their models', () => {
    const modeled = topology();
    const legacy: Topology = {
      nodes: modeled.nodes.map((node) => ({
        ...node,
        config: defaultConfig(node.kind),
      })),
      edges: modeled.edges.map(({ bandwidthGbps: _bandwidth, ...edge }) => edge),
    };
    const prefix = packTopology(legacy);
    for (const payload of [
      { version: 2, nodes: [{ index: 1, config: { memoryMb: 512 } }] },
      { version: 1, nodes: [{ index: 1, config: { memoryMb: 512, unknown: 1 } }] },
      {
        version: 1,
        nodes: [
          { index: 1, config: { memoryMb: 512 } },
          { index: 1, config: { memoryMb: 256 } },
        ],
      },
      { version: 1, edges: [{ index: 5, bandwidthGbps: 100 }] },
      { version: 1, edges: [{ index: 0, bandwidthGbps: 0 }] },
      {
        version: 1,
        packetSize: { kind: 'fixed', requestBytes: 63, responseBytes: 16384 },
      },
      { version: 1 },
    ]) {
      const json = new TextEncoder().encode(JSON.stringify(payload));
      const length: number[] = [];
      let n = json.length;
      do {
        const byte = n & 127;
        n >>>= 7;
        length.push(byte | (n ? 128 : 0));
      } while (n);
      const bytes = new Uint8Array([...prefix, 32, ...length, ...json]);
      expect(unpackTopology(bytes)).toBeNull();
    }
  });

  it('preserves memory metrics on legacy standalone autoscalers without extending old literal tables', () => {
    const t = topology();
    t.nodes.push({
      id: 'scaler',
      kind: 'autoscaler',
      label: 'Scaler',
      x: 240,
      y: 180,
      config: {
        ...defaultConfig('autoscaler'),
        metric: 'cpu-or-memory',
        targetMemoryUtil: 0.8,
      },
    });
    const restored = unpackTopology(packTopology(t));
    expect(restored?.nodes[2].config).toMatchObject({
      metric: 'cpu-or-memory',
      targetMemoryUtil: 0.8,
    });
    t.nodes[1].config.targetMemoryUtil = 0.8;
    expect(isTopology(t)).toBe(false);
  });
});
