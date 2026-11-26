import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { makeNode } from './presets';
import type { Topology } from './types';

const SEED = 7;

function makeEngine(): Engine {
  const client = { ...makeNode('client', 0, 0), id: 'client' };
  client.config = {
    ...client.config,
    rps: 0,
    traffic: 'herd',
    trafficPeriodS: 1,
    herdSize: 1,
    herdSpreadMs: 0,
    retries: 0,
    timeoutMs: 0,
  };
  const ws = { ...makeNode('websocket', 200, 0), id: 'ws' };
  ws.config = {
    ...ws.config,
    instances: 1,
    capacity: 2,
    connectionMs: 10_000,
    serviceMs: 5,
    serviceCv: 0,
    errorRate: 0,
  };
  const topology: Topology = {
    nodes: [client, ws],
    edges: [{ id: 'connect', from: 'client', to: 'ws', weight: 1 }],
  };
  return new Engine(topology, SEED);
}

function at(engine: Engine, timeMs: number) {
  // advance() clamps each call to 100ms; keep the exact integer tick grid.
  while (engine.now < timeMs) engine.advance(Math.min(100, timeMs - engine.now));
  // Engine snapshot node records are reused, so retain independent evidence.
  return structuredClone(engine.snapshot());
}

function stopConnections(engine: Engine) {
  engine.updateNodeConfig('client', { traffic: 'steady', rps: 0 });
}

describe('M-02 baseline characterization: WebSocket live-edit expiry ordering', () => {
  it('retains an expired short connection behind an older long connection, then recovers', () => {
    const engine = makeEngine();
    const first = at(engine, 1100);
    expect(first.nodes.ws.connectionsOpen).toBe(1);
    expect(first.system.totalRequests).toBe(1);
    expect(first.nodes.ws.totalCompleted).toBe(1);

    // This is the public live-update path used by App.handleConfigChange,
    // not a mutation of engine internals. Existing holds keep acceptance-time
    // lifetimes: t=1000 expires at 11000; t=2000 expires at 3000.
    engine.updateNodeConfig('ws', { connectionMs: 1000 });
    const second = at(engine, 2100);
    expect(second.nodes.ws.connectionsOpen).toBe(2);
    expect(second.nodes.ws.totalCompleted).toBe(2);
    stopConnections(engine);

    const expiredShort = at(engine, 3100);
    const expectedOpen = [11_000, 3000].filter((expiry) => expiry > 3100).length;
    expect(expectedOpen).toBe(1);
    // Intentionally characterize the unfixed baseline, not desired behavior.
    expect(expiredShort.nodes.ws.connectionsOpen).toBe(2);
    expect(expiredShort.nodes.ws.maxConnections).toBe(2);
    expect(expiredShort.system.totalFailed).toBe(0);
    expect(engine.snapshot().nodes.ws.connectionsOpen).toBe(2);

    at(engine, 3500);
    engine.updateNodeConfig('client', { traffic: 'herd' });
    const refused = at(engine, 4100);
    stopConnections(engine);
    // At t=4000 the expired short hold should leave a slot for this caller.
    // The actual admission rejects it, so this is not just a stale readout.
    expect(refused.system.totalRequests).toBe(3);
    expect(refused.system.totalFailed).toBe(1);
    expect(refused.failuresByReason['conn-refused']).toBe(1);
    expect(refused.nodes.ws.totalCompleted).toBe(2);
    expect(refused.nodes.ws.totalFailed).toBe(1);
    expect(refused.nodes.ws.connectionRejectRate).toBeGreaterThan(0);
    expect(refused.nodes.ws.connectionsOpen).toBe(2);
    expect(refused.nodes.ws.utilization).toBeGreaterThan(0.9);

    expect(at(engine, 10_900).nodes.ws.connectionsOpen).toBe(2);
    const recovered = at(engine, 11_000);
    expect(recovered.nodes.ws.connectionsOpen).toBe(0);
    expect(recovered.system.totalFailed).toBe(1);

    at(engine, 11_100);
    engine.updateNodeConfig('client', { traffic: 'herd' });
    const acceptedAgain = at(engine, 12_100);
    stopConnections(engine);
    expect(acceptedAgain.system.totalRequests).toBe(4);
    expect(acceptedAgain.system.totalFailed).toBe(1);
    expect(acceptedAgain.nodes.ws.totalCompleted).toBe(3);
    expect(acceptedAgain.nodes.ws.connectionsOpen).toBe(1);
    expect(at(engine, 13_000).nodes.ws.connectionsOpen).toBe(0);
  });

  it('releases constant-duration connections individually at their normal expiry', () => {
    const engine = makeEngine();
    expect(at(engine, 2100).nodes.ws.connectionsOpen).toBe(2);
    stopConnections(engine);

    expect(at(engine, 10_900).nodes.ws.connectionsOpen).toBe(2);
    expect(at(engine, 11_000).nodes.ws.connectionsOpen).toBe(1);
    expect(at(engine, 11_900).nodes.ws.connectionsOpen).toBe(1);
    const closed = at(engine, 12_000);
    expect(closed.nodes.ws.connectionsOpen).toBe(0);
    expect(closed.system.totalRequests).toBe(2);
    expect(closed.system.totalFailed).toBe(0);
    expect(closed.nodes.ws.totalCompleted).toBe(2);
  });
});
