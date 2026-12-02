import { describe, expect, it } from 'vitest';
import { Engine } from '../sim/engine';
import { PRESETS } from '../sim/presets';
import type { FailureKind, FailureOpts, SimSnapshot, Topology } from '../sim/types';
import { formatCount } from '../components/format';
import { findBottleneck, type Verdict } from './bottleneck';
import { currentFinding, spotlightOf, type Finding } from './finding';

/**
 * Every case drives the real engine, seed 1, so the sentence is checked
 * against the same numbers the canvas would be showing at that moment.
 */

function scaled(t: Topology, factor: number): Topology {
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.kind === 'client' && n.config.rps !== undefined
        ? { ...n, config: { ...n.config, rps: n.config.rps * factor } }
        : n,
    ),
  };
}

function preset(id: string): Topology {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(`no preset ${id}`);
  return p.topology;
}

function idOf(t: Topology, label: string): string {
  const n = t.nodes.find((x) => x.label === label);
  if (!n) throw new Error(`no node ${label}`);
  return n.id;
}

interface Run {
  topology: Topology;
  snapshot: SimSnapshot;
  verdict: Verdict;
}

function runFor(
  topology: Topology,
  seconds: number,
  fault?: { at: number; label: string; kind: FailureKind; opts?: FailureOpts },
): Run {
  const engine = new Engine(topology, 1);
  for (let s = 0; s < seconds; s += 1) {
    if (fault && s === fault.at) {
      engine.injectFailure(idOf(topology, fault.label), fault.kind, fault.opts);
    }
    for (let i = 0; i < 10; i += 1) engine.advance(100);
  }
  const snapshot = engine.snapshot();
  return { topology, snapshot, verdict: findBottleneck(topology, snapshot) };
}

function problemAt(run: Run): string {
  if (run.verdict.kind !== 'problem') {
    throw new Error(`expected a problem, got ${run.verdict.kind}: ${run.verdict.text}`);
  }
  return run.verdict.nodeId;
}

describe('findBottleneck', () => {
  it('spotlights the exact saturated edge and clears a finding when that edge is removed', () => {
    const t = preset('single-server');
    const edge = t.edges[0];
    const snapshot = new Engine(t, 1).snapshot();
    const finding: Finding = {
      atMs: 0,
      verdict: {
        kind: 'problem',
        nodeId: edge.to,
        edgeId: edge.id,
        text: 'Bandwidth saturated',
      },
    };
    expect(spotlightOf(finding)).toBe(edge.id);
    expect(currentFinding(finding, t, snapshot)).toBe(finding);
    expect(
      currentFinding(finding, { ...t, edges: t.edges.slice(1) }, snapshot),
    ).toBeNull();
  });

  it('identifies the saturated connection and directional bandwidth rather than blaming compute', () => {
    const t = structuredClone(preset('single-server'));
    t.packetSize = { kind: 'fixed', requestBytes: 4096, responseBytes: 10485760 };
    t.edges[0].bandwidthGbps = 1;
    t.nodes.forEach((node) => {
      if (node.kind === 'client') node.config.rps = 200;
      else Object.assign(node.config, { capacity: 100, serviceMs: 1 });
    });
    const run = runFor(t, 10);
    expect(run.verdict).toMatchObject({ kind: 'problem', edgeId: t.edges[0].id });
    expect(run.verdict.text).toMatch(
      /link bandwidth saturated.*replies.*bandwidth drops\/s/,
    );
    expect(run.verdict.text).toContain(
      'Upgrade the connection or reduce payload sizes',
    );
  });

  it('reports payload-driven OOM even when CPU is idle and names the memory remediation', () => {
    const t = structuredClone(preset('single-server'));
    const service = t.nodes.find((node) => node.kind === 'service')!;
    service.config.memoryMb = 256;
    service.config.baseMemoryMb = 128;
    t.packetSize = { kind: 'fixed', requestBytes: 52428800, responseBytes: 52428800 };
    const run = runFor(t, 5);
    expect(problemAt(run)).toBe(service.id);
    expect(run.snapshot.nodes[service.id].utilization).toBeLessThan(0.3);
    expect(run.verdict.text).toContain('out-of-memory (OOM) refusals/s');
    expect(run.verdict.text).toContain('enable memory autoscaling');
  });

  it('pairs the instantaneous MiB ratio with its percentage rather than smoothed utilization', () => {
    const t = structuredClone(preset('single-server'));
    const service = t.nodes.find((node) => node.kind === 'service')!;
    service.config.memoryMb = 512;
    const { snapshot } = runFor(t, 1);
    Object.assign(snapshot.nodes[service.id], {
      memoryUsedPerInstanceMb: 481,
      memoryUtilization: 0.64,
      oomRate: 2,
    });

    const verdict = findBottleneck(t, snapshot);
    expect(verdict).toMatchObject({ kind: 'problem', nodeId: service.id });
    expect(verdict.text).toContain('481 MiB used per instance / 512 MiB limit (94%)');
    expect(verdict.text).not.toContain('(64%)');
  });

  it('explains compressed wire expansion separately from parsed resident memory', () => {
    const t = structuredClone(preset('single-server'));
    const service = t.nodes.find((node) => node.kind === 'service')!;
    service.config.memoryMb = 512;
    t.packetSize = { kind: 'fixed', requestBytes: 524288, responseBytes: 512 };
    t.payloadCompression = {
      preset: 'ingest-batch',
      requestInflationRatio: 8,
      responseInflationRatio: 1,
      codecCpuMsPerMib: 0.8,
    };
    const { snapshot } = runFor(t, 1);
    Object.assign(snapshot.nodes[service.id], {
      memoryUsedPerInstanceMb: 490,
      memoryUtilization: 0.96,
      oomRate: 4,
    });
    const verdict = findBottleneck(t, snapshot);
    expect(verdict.text).toMatch(
      /Compression inflation: .* wire → .* decompressed → .* resident RAM/,
    );
    expect(verdict.text).toContain('Stream-parse payloads');
    expect(verdict.text).toContain('max decompressed payload guard');
  });

  it('finds nothing struggling in any example at its starting load', () => {
    const wrong: string[] = [];
    for (const p of PRESETS) {
      const engine = new Engine(p.topology, 1);
      for (let s = 1; s <= 20; s += 1) {
        for (let i = 0; i < 10; i += 1) engine.advance(100);
        if (s % 5 !== 0) continue;
        const v = findBottleneck(p.topology, engine.snapshot());
        if (v.kind === 'problem') wrong.push(`${p.id} at ${s}s: ${v.text}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it.each(['service', 'worker'] as const)(
    'names the %s decompressed-payload guard rather than generic failures',
    (kind) => {
      const t = structuredClone(
        preset(kind === 'worker' ? 'async-workers' : 'single-server'),
      );
      const compute = t.nodes.find((node) => node.kind === kind)!;
      compute.config.maxDecompressedPayloadMb = 3;
      t.packetSize = { kind: 'fixed', requestBytes: 524288, responseBytes: 512 };
      t.payloadCompression = {
        preset: 'ingest-batch',
        requestInflationRatio: 8,
        responseInflationRatio: 1,
        codecCpuMsPerMib: 0.8,
      };
      const run = runFor(t, 5);
      expect(run.snapshot.nodes[compute.id].payloadTooLargeRate).toBeGreaterThan(0);
      expect(run.snapshot.nodes[compute.id].oomRate ?? 0).toBe(0);
      expect(problemAt(run)).toBe(compute.id);
      expect(run.verdict.text).toContain('payload size guard active (HTTP 413)');
      expect(run.verdict.text).toContain(
        '3 MiB max decompressed payload limit before heap allocation',
      );
    },
  );

  it('names the database in the single server example at 270 a second', () => {
    const run = runFor(scaled(preset('single-server'), 5.4), 10);
    const db = idOf(run.topology, 'Database');
    expect(problemAt(run)).toBe(db);
    const s = run.snapshot.nodes[db];
    expect(run.verdict.text).toContain('Database: all 6 slots busy');
    // The line in the sentence is the snapshot's own number.
    expect(run.verdict.text).toContain(`${formatCount(s?.queued)} waiting in line`);
    expect(run.verdict.text).toMatch(
      /API Server is stuck behind it, with \d+ requests waiting on its calls\./,
    );
  });

  it('names the workers, not the queue, when async jobs pile up', () => {
    const run = runFor(scaled(preset('async-workers'), 3), 6);
    expect(problemAt(run)).toBe(idOf(run.topology, 'Workers'));
    expect(run.verdict.text).toMatch(
      /^Workers: all 10 slots taken, \d+ working and \d+ waiting on its calls, [\d,]+ waiting in Message Queue\./,
    );
    // Its slots are full only with held ones counted, so the sentence splits
    // them the way the box does rather than calling all ten busy.
    const s = run.snapshot.nodes[idOf(run.topology, 'Workers')];
    expect(run.verdict.text).toContain(
      `${formatCount(s?.inFlight)} working and ${formatCount(s?.waitingOnDownstream)} waiting on its calls`,
    );
    expect(run.verdict.text).toMatch(
      /Message Queue takes in \d+ a second but only \d+ a second get done, so the line keeps growing\.$/,
    );
  });

  it('blames the database, not the caller giving up on it, in a retry storm', () => {
    const run = runFor(scaled(preset('retry-storm'), 2), 10);
    expect(problemAt(run)).toBe(idOf(run.topology, 'Database'));
    expect(run.verdict.text).toMatch(
      /API Server is giving up on it, \d+ timeouts a second\./,
    );
  });

  it('says a rate limiter refusing work is doing its job', () => {
    const run = runFor(scaled(preset('rate-limited-api'), 3), 10);
    expect(run.verdict.kind).toBe('on-purpose');
    expect(run.verdict.text).toMatch(
      /^Nothing is full\. API Server is turning away \d+ a second on purpose/,
    );
  });

  it('names an injected fault first, with what it caused', () => {
    const slowed = runFor(preset('single-server'), 8, {
      at: 3,
      label: 'Database',
      kind: 'slow',
      opts: { factor: 5 },
    });
    expect(problemAt(slowed)).toBe(idOf(slowed.topology, 'Database'));
    expect(slowed.verdict.text).toMatch(
      /^Database: you slowed it 5×\. Now all 6 slots busy/,
    );

    const crashed = runFor(preset('single-server'), 6, {
      at: 3,
      label: 'Database',
      kind: 'crash',
    });
    expect(crashed.verdict.text).toBe(
      'Database: you crashed it, so everything sent to it fails.',
    );
  });

  it('says a part that lost a machine is coping when it is', () => {
    const run = runFor(preset('load-balanced'), 8, {
      at: 3,
      label: 'API 1',
      kind: 'crash-instance',
    });
    expect(run.verdict.text).toBe(
      'API 1: you crashed one of its machines, and it is keeping up for now.',
    );
  });

  it('names the busiest part when healthy', () => {
    const run = runFor(preset('single-server'), 10);
    expect(run.verdict.kind).toBe('healthy');
    expect(run.verdict.text).toMatch(
      /^Nothing is struggling right now\. The busiest part is Database at \d+%\.$/,
    );
  });

  it('has nothing to judge with no traffic', () => {
    const t = preset('single-server');
    const snapshot = new Engine(t, 1).snapshot();
    expect(findBottleneck(t, snapshot).kind).toBe('idle');
  });

  it('never writes an em dash', () => {
    const run = runFor(scaled(preset('async-workers'), 4), 20);
    expect(run.verdict.text).not.toMatch(/—/);
  });
});
