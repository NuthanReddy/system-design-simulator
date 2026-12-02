import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { Engine } from './engine';
import { defaultConfig, PRESETS } from './presets';
import { behaviourFor } from './behaviour';
import type { BehaviourCtx, NodeStateLike, ReqLike } from './engine-types';
import type { NodeConfig, NodeKind, SimEdge, Topology } from './types';
import {
  compileTrafficSpec,
  OfferedTrafficClock,
  parseTrafficProfile,
  type TrafficClass,
  type TrafficProfile,
} from './traffic-profile';

function node(id: string, kind: NodeKind, config: Partial<NodeConfig> = {}) {
  return {
    id,
    kind,
    label: id,
    x: 0,
    y: 0,
    config: { ...defaultConfig(kind), ...config },
  };
}

function topology(
  kind: 'lb' | 'anycast',
  config: Partial<NodeConfig>,
  client: Partial<NodeConfig> = {},
): Topology {
  return {
    nodes: [
      node('c', 'client', { rps: 500, timeoutMs: 5000, ...client }),
      node('edge', kind, { ...config }),
      node('a', 'service', { capacity: 100, serviceMs: 10, serviceCv: 0 }),
      node('b', 'service', { capacity: 100, serviceMs: 10, serviceCv: 0 }),
    ],
    edges: [
      { id: 'ce', from: 'c', to: 'edge', weight: 1 },
      { id: 'ea', from: 'edge', to: 'a', weight: 1 },
      { id: 'eb', from: 'edge', to: 'b', weight: 1 },
    ],
  };
}

function advance(engine: Engine, ms = 4000): void {
  for (let t = 0; t < ms; t += 10) engine.advance(Math.min(10, ms - t));
}

function run(
  kind: 'lb' | 'anycast',
  config: Partial<NodeConfig>,
  client: Partial<NodeConfig> = {},
) {
  const engine = new Engine(topology(kind, config, client), 42);
  advance(engine);
  return engine.snapshot();
}

describe('opt-in edge traffic processing', () => {
  it('scrubs bad IPs cheaply at L4 without slots or backend arrivals', () => {
    const s = run(
      'lb',
      { lbCategory: 'l4', lbIpFilter: true, capacity: 1, serviceMs: 1000 },
      { badIpFraction: 1 },
    );
    expect(s.nodes.edge.filteredRate).toBeGreaterThan(400);
    expect(s.nodes.edge.utilization).toBe(0);
    expect(s.nodes.edge.queued).toBe(0);
    expect(s.nodes.edge.forwardedRate).toBe(0);
    expect(s.nodes.a.arrivalRate + s.nodes.b.arrivalRate).toBe(0);
  });

  it('L4 passes bad headers; L7 pays parsing cost before filtering', () => {
    const l4 = run(
      'lb',
      { lbCategory: 'l4', lbHeaderFilter: true, serviceMs: 0.2 },
      { badHeaderFraction: 1 },
    );
    const l7 = run(
      'lb',
      {
        lbCategory: 'l7',
        lbHeaderFilter: true,
        capacity: 1,
        serviceMs: 1.8,
        serviceCv: 0,
      },
      { badHeaderFraction: 1 },
    );
    expect(l4.nodes.edge.filteredRate).toBe(0);
    expect(l4.nodes.edge.forwardedRate).toBeGreaterThan(400);
    expect(l7.nodes.edge.filteredRate).toBeGreaterThan(300);
    expect(l7.nodes.edge.forwardedRate).toBe(0);
    expect(l7.nodes.edge.utilization).toBeGreaterThan(0.9);
    expect(l7.nodes.a.arrivalRate + l7.nodes.b.arrivalRate).toBe(0);
  });

  it('L7 DDoS filtering also pays the parse/WAF work', () => {
    const s = run(
      'lb',
      {
        lbCategory: 'l7',
        lbDdosMitigation: true,
        capacity: 1,
        serviceMs: 1.8,
        serviceCv: 0,
      },
      { badIpFraction: 1 },
    );
    expect(s.nodes.edge.filteredRate).toBeGreaterThan(300);
    expect(s.nodes.edge.utilization).toBeGreaterThan(0.9);
    expect(s.nodes.edge.forwardedRate).toBe(0);
    const noDdos = run(
      'lb',
      { lbCategory: 'l7', lbIpFilter: true },
      { badIpFraction: 1 },
    );
    expect(noDdos.nodes.edge.filteredRate).toBe(0);
    expect(noDdos.nodes.edge.forwardedRate).toBeGreaterThan(400);
  });

  it('L4 throttles before slots whereas L7 throttles after parsing', () => {
    const config = {
      lbRateLimitEnabled: true,
      rateLimitRps: 10,
      burst: 1,
      capacity: 1000,
      serviceMs: 1.8,
      serviceCv: 0,
    };
    const l4 = run('lb', { ...config, lbCategory: 'l4' });
    const l7 = run('lb', { ...config, lbCategory: 'l7' });
    for (const s of [l4, l7]) {
      expect(s.nodes.edge.throttledRate).toBeGreaterThan(400);
      expect(s.nodes.edge.forwardedRate).toBeLessThan(11);
      expect(s.nodes.edge.forwardedRate).toBeGreaterThan(8);
    }
    expect(l7.nodes.edge.utilization).toBeGreaterThan(l4.nodes.edge.utilization * 20);
  });

  it('preserves all legacy LB snapshots with absent category and zero fractions', () => {
    const t = topology('lb', {
      lbIpFilter: true,
      lbRateLimitEnabled: true,
      rateLimitRps: 1,
    });
    const a = new Engine(t, 17);
    const zero = structuredClone(t);
    zero.nodes[0].config.badIpFraction = 0;
    zero.nodes[0].config.badHeaderFraction = 0;
    const b = new Engine(zero, 17);
    advance(a);
    advance(b);
    expect(a.snapshot()).toEqual(b.snapshot());
    expect(a.snapshot().nodes.edge.filteredRate).toBeUndefined();
    const legacy = new Engine(
      structuredClone(PRESETS.find((p) => p.id === 'load-balanced')!.topology),
      42,
    );
    for (let i = 0; i < 100; i++) legacy.advance(20);
    expect(
      createHash('sha256').update(JSON.stringify(legacy.snapshot())).digest('hex'),
    ).toBe('133da3e09ea42743e4d99a36729ff494ac8b592eb54000ad2abea0fc887ced77');
  });

  it('preserves classes through detached relay delivery', () => {
    const t = topology('lb', { lbCategory: 'l4', lbIpFilter: true });
    const queue = node('q', 'retryqueue', {
      capacity: 1000,
      queueLimit: 5000,
      serviceMs: 0.1,
      serviceCv: 0,
    });
    t.nodes.push(queue);
    t.nodes[0].config.badIpFraction = 1;
    t.nodes[0].config.retries = 2;
    t.edges[0].to = 'q';
    t.edges.push({ id: 'qe', from: 'q', to: 'edge', weight: 1 });
    const e = new Engine(t, 3);
    advance(e);
    expect(e.snapshot().nodes.edge.filteredRate).toBeGreaterThan(400);
    expect(e.snapshot().nodes.edge.forwardedRate).toBe(0);
    expect(e.snapshot().nodes.a.arrivalRate + e.snapshot().nodes.b.arrivalRate).toBe(0);
  });

  it('preserves class on retries without redrawing classification', () => {
    const e = new Engine(
      topology(
        'lb',
        { lbCategory: 'l4', lbIpFilter: true },
        { badIpFraction: 1, retries: 2 },
      ),
      3,
    );
    advance(e);
    const s = e.snapshot();
    expect(s.nodes.edge.filteredRate).toBeGreaterThan(s.nodes.c.arrivalRate * 2);
    expect(s.nodes.edge.forwardedRate).toBe(0);
  });

  it('rejects invalid combined client fractions at construction and live edit', () => {
    expect(
      () =>
        new Engine(
          topology('lb', {}, { badIpFraction: 0.7, badHeaderFraction: 0.4 }),
          1,
        ),
    ).toThrow(/fractions/);
    const e = new Engine(topology('lb', {}, { badIpFraction: 0.5 }), 1);
    expect(() => e.updateNodeConfig('c', { badHeaderFraction: 0.6 })).toThrow(
      /fractions/,
    );
  });
});

describe('Anycast PoPs and convergence', () => {
  it('shares default traffic across zero-occupancy Region switches and their origins', () => {
    const t = topology(
      'anycast',
      {},
      { rps: 300, badIpFraction: 0.3, timeoutMs: 10000 },
    );
    t.nodes[2].config = { ...t.nodes[2].config, capacity: 512, serviceMs: 1 };
    t.nodes[3].config = { ...t.nodes[3].config, capacity: 512, serviceMs: 1 };
    t.nodes.push(
      node('west', 'region', { regions: 1, activeRegion: 0, failoverMs: 0 }),
      node('east', 'region', { regions: 1, activeRegion: 0, failoverMs: 0 }),
    );
    t.edges[1].to = 'west';
    t.edges[2].to = 'east';
    t.edges.push(
      { id: 'wa', from: 'west', to: 'a', weight: 1 },
      { id: 'eb-origin', from: 'east', to: 'b', weight: 1 },
    );
    const e = new Engine(t, 42);
    advance(e, 18000);
    const s = e.snapshot();
    for (const id of ['west', 'east', 'a', 'b'])
      expect(s.nodes[id].arrivalRate).toBeGreaterThan(80);
    expect(Math.abs(s.nodes.a.arrivalRate - s.nodes.b.arrivalRate)).toBeLessThan(2);
    expect(s.nodes.edge.healthyPops).toBe(6);
    e.injectFailure('west', 'crash');
    advance(e, 3100);
    expect(e.snapshot().edgeState.ea).toBe('withdrawn');
    advance(e, 1500);
    expect(e.snapshot().nodes.b.arrivalRate).toBeGreaterThan(150);
    e.clearFailure('west');
    advance(e, 1500);
    expect(e.snapshot().edgeState.ea).not.toBe('withdrawn');
    expect(e.snapshot().nodes.a.arrivalRate).toBeGreaterThan(80);
  });

  it('uses real instance capacity and actively distributes backend traffic', () => {
    const s = run('anycast', { capacity: 1, serviceMs: 10, lbRoutingMode: 'weighted' });
    expect(s.nodes.edge.instances).toBe(6);
    expect(s.nodes.edge.healthyPops).toBe(6);
    expect(s.nodes.a.arrivalRate).toBeGreaterThan(150);
    expect(s.nodes.b.arrivalRate).toBeGreaterThan(150);
    expect(s.nodes.edge.perInstance!.filter((v) => v > 0).length).toBe(6);
  });

  it('retains failed routes until convergence, withdraws them, and restores automatically', () => {
    const t = topology('anycast', { failoverMs: 200, lbRoutingMode: 'weighted' });
    t.edges[1].weight = 9;
    const e = new Engine(t, 42);
    advance(e, 100);
    e.injectFailure('a', 'crash');
    advance(e, 190);
    expect(e.snapshot().edgeState.ea).not.toBe('withdrawn');
    expect(e.snapshot().nodes.c.errorRate).toBeGreaterThan(0);
    advance(e, 20);
    expect(e.snapshot().edgeState.ea).toBe('withdrawn');
    advance(e, 1500);
    expect(e.snapshot().nodes.b.arrivalRate).toBeGreaterThan(400);
    e.clearFailure('a');
    advance(e, 1500);
    expect(e.snapshot().edgeState.ea).not.toBe('withdrawn');
    expect(e.snapshot().nodes.a.arrivalRate).toBeGreaterThan(300);
  });

  it('withdraws partitioned routes and reports surviving PoPs after instance loss', () => {
    const e = new Engine(topology('anycast', { failoverMs: 100 }), 2);
    e.cutEdge('ea');
    e.injectFailure('edge', 'crash-instance');
    advance(e, 120);
    expect(e.snapshot().edgeState.ea).toBe('withdrawn');
    expect(e.snapshot().nodes.edge.healthyPops).toBe(5);
    e.restoreEdge('ea');
    e.clearFailure('edge');
    expect(e.snapshot().edgeState.ea).not.toBe('withdrawn');
    expect(e.snapshot().nodes.edge.healthyPops).toBe(6);
  });

  it('keeps snapshots observational during convergence', () => {
    const t = topology('anycast', { failoverMs: 200, lbRoutingMode: 'weighted' });
    const a = new Engine(t, 17);
    const b = new Engine(t, 17);
    a.injectFailure('a', 'crash');
    b.injectFailure('a', 'crash');
    for (let i = 0; i < 80; i++) {
      a.advance(10);
      b.advance(10);
      b.snapshot();
      b.snapshot();
    }
    expect(a.snapshot()).toEqual(b.snapshot());
  });

  it('scrubs bad IP before PoP slots, permits bad headers, and supports disabling scrub', () => {
    const scrub = run(
      'anycast',
      { capacity: 1, serviceMs: 1000 },
      { badIpFraction: 1 },
    );
    expect(scrub.nodes.edge.filteredRate).toBeGreaterThan(400);
    expect(scrub.nodes.edge.utilization).toBe(0);
    expect(scrub.nodes.a.arrivalRate + scrub.nodes.b.arrivalRate).toBe(0);
    const headers = run('anycast', {}, { badHeaderFraction: 1 });
    expect(headers.nodes.edge.forwardedRate).toBeGreaterThan(400);
    const off = run('anycast', { ddosMitigation: false }, { badIpFraction: 1 });
    expect(off.nodes.edge.filteredRate).toBe(0);
    expect(off.nodes.edge.forwardedRate).toBeGreaterThan(400);
  });
});

describe('DNS TTL and routing policies', () => {
  function fixture(
    category: 'dns' | 'l4',
    mode: NodeConfig['lbRoutingMode'] = 'affinity',
  ) {
    const t = topology('lb', {
      lbCategory: category,
      lbRoutingMode: mode,
      dnsTtlMs: 1000,
      failoverMs: 200,
    });
    const state = {
      id: 'edge',
      kind: 'lb',
      config: t.nodes[1].config,
      out: t.edges.slice(1),
      busy: 0,
      parked: 0,
      sources: [],
      ext: null,
    } as NodeStateLike;
    const behavior = behaviourFor('lb', state.config);
    state.ext = behavior.initState!(state);
    let now = 0;
    let down: number | null = null;
    const ctx = {
      get now() {
        return now;
      },
      nodeState: () => state,
      routeUnavailableSince: (edge: SimEdge) => (edge.id === 'ea' ? down : null),
      routingLoad: (id: string) => (id === 'a' ? 10 : 0),
      roll: () => 0.1,
      countCustom: () => {},
    } as unknown as BehaviourCtx;
    const req = { key: 1 } as ReqLike;
    return {
      behavior,
      state,
      ctx,
      req,
      set: (time: number, since: number | null) => {
        now = time;
        down = since;
      },
    };
  }

  it('keeps cached destination through TTL despite health convergence, then reroutes', () => {
    const f = fixture('dns', 'weighted');
    const pick = () => f.behavior.pickEdge!(f.ctx, f.state, f.req, f.state.out);
    expect(pick()!.id).toBe('ea');
    f.set(250, 10);
    expect(pick()!.id).toBe('ea');
    f.set(1000, 10);
    expect(pick()!.id).toBe('eb');
    const e = new Engine(
      topology('lb', { lbCategory: 'dns', capacity: 1, serviceMs: 9999 }),
      3,
    );
    advance(e);
    expect(e.snapshot().nodes.edge.utilization).toBe(0);
    expect(e.snapshot().nodes.edge.forwardedRate).toBeGreaterThan(400);
  });

  it('retains uncached failed routes only through health-detection lag', () => {
    const f = fixture('dns', 'weighted');
    f.state.config.lbRoutingMode = undefined;
    f.state.out[0].weight = 9;
    f.set(100, 0);
    expect(
      f.behavior.pickEdge!(f.ctx, f.state, { key: 2 } as ReqLike, f.state.out)!.id,
    ).toBe('ea');
    f.set(200, 0);
    expect(
      f.behavior.pickEdge!(f.ctx, f.state, { key: 3 } as ReqLike, f.state.out)!.id,
    ).toBe('eb');
  });

  it('least-loaded uses normalized pool occupancy; affinity stays stable and rehomes failures', () => {
    const f = fixture('l4', 'least-loaded');
    expect(f.behavior.pickEdge!(f.ctx, f.state, f.req, f.state.out)!.id).toBe('eb');
    const a = fixture('l4');
    const first = a.behavior.pickEdge!(a.ctx, a.state, a.req, a.state.out);
    expect(
      a.behavior.pickEdge!(a.ctx, a.state, { ...a.req, attempt: 2 }, a.state.out),
    ).toEqual(first);
    a.set(10, 0);
    expect(a.behavior.pickEdge!(a.ctx, a.state, a.req, a.state.out)!.id).toBe('eb');
  });
});

describe('v2 traffic-function classes', () => {
  function arrivals(profile: TrafficProfile) {
    const spec = compileTrafficSpec(profile, 123, 4, 0, [{ id: 'c', weight: 1 }]);
    const clock = new OfferedTrafficClock(spec);
    const out: {
      time: number;
      source: string;
      trafficClass: TrafficClass | undefined;
    }[] = [];
    let time = 0;
    for (;;) {
      const next = clock.nextCandidate(time);
      if (!next) break;
      time = next.atS;
      if (next.arrival) {
        const source = clock.accept(time);
        if (source)
          out.push({ time, source, trafficClass: clock.acceptedTrafficClass });
      }
    }
    return out;
  }

  it('parses optional tags, rejects invalid tags, and keeps v1 schema unchanged', () => {
    const fn = {
      id: 'f',
      enabled: true,
      kind: 'constant',
      rps: 1,
      startS: 0,
      durationS: 4,
    };
    expect(
      parseTrafficProfile({
        version: 2,
        functions: [{ ...fn, trafficClass: 'bad-header' }],
      }),
    ).not.toBeNull();
    expect(
      parseTrafficProfile({
        version: 2,
        functions: [{ ...fn, trafficClass: 'invalid' }],
      }),
    ).toBeNull();
    expect(
      parseTrafficProfile({
        version: 1,
        baseline: { kind: 'steady', rps: 1, trafficClass: 'bad-ip' },
        surges: [],
      }),
    ).toBeNull();
  });

  it('classifies by event-time rate contribution, without changing arrival/source RNG streams', () => {
    const profile: TrafficProfile = {
      version: 2,
      functions: [
        {
          id: 'normal',
          enabled: true,
          kind: 'constant',
          rps: 100,
          startS: 0,
          durationS: 4,
        },
        {
          id: 'attack',
          enabled: true,
          kind: 'constant',
          rps: 300,
          startS: 1,
          durationS: 2,
          trafficClass: 'bad-ip',
        },
      ],
    };
    const tagged = arrivals(profile);
    const untagged = arrivals({
      version: 2,
      functions: profile.functions.map(({ trafficClass: _, ...fn }) => fn),
    });
    expect(tagged.map(({ trafficClass: _, ...e }) => e)).toEqual(
      untagged.map(({ trafficClass: _, ...e }) => e),
    );
    expect(
      tagged
        .filter((e) => e.time < 1 || e.time >= 3)
        .every((e) => e.trafficClass === 'normal'),
    ).toBe(true);
    const during = tagged.filter((e) => e.time >= 1 && e.time < 3);
    const fraction =
      during.filter((e) => e.trafficClass === 'bad-ip').length / during.length;
    expect(fraction).toBeGreaterThan(0.69);
    expect(fraction).toBeLessThan(0.81);
    expect(
      arrivals({
        version: 1,
        baseline: { kind: 'steady', rps: 100 },
        surges: [],
      }).every((e) => e.trafficClass === undefined),
    ).toBe(true);
  });

  it('carries selected function classes into engine filtering', () => {
    const e = new Engine(topology('anycast', {}, { rps: 0 }), 2);
    e.beginTrafficRun(
      compileTrafficSpec(
        {
          version: 2,
          functions: [
            {
              id: 'attack',
              kind: 'constant',
              enabled: true,
              rps: 200,
              startS: 0,
              durationS: 4,
              trafficClass: 'bad-ip',
            },
          ],
        },
        4,
        4,
        0,
        [{ id: 'c', weight: 1 }],
      ),
    );
    advance(e, 3500);
    expect(e.snapshot().nodes.edge.filteredRate).toBeGreaterThan(150);
    expect(e.snapshot().nodes.edge.forwardedRate).toBe(0);
  });
});
