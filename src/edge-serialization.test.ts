import { describe, expect, it } from 'vitest';
import { buildClipboardText, isTopology, parseClipboardText } from './clipboard';
import { encodeTopology, decodeTopology } from './share';
import { makeNode } from './sim/presets';
import type { Topology } from './sim/types';

describe('edge routing persistence', () => {
  const topology = (): Topology => {
    const source = makeNode('client', 0, 0);
    source.config.badIpFraction = 0.3;
    source.config.badHeaderFraction = 0.2;
    const edge = makeNode('anycast', 200, 0);
    edge.config.ddosMitigation = false;
    edge.config.lbRoutingMode = 'least-loaded';
    const lb = makeNode('lb', 400, 0);
    Object.assign(lb.config, {
      lbCategory: 'l7',
      lbHeaderFilter: true,
      lbWafEnabled: true,
      lbRateLimitEnabled: true,
      lbDdosMitigation: false,
      lbIpFilter: false,
      rateLimitRps: 200,
      burst: 40,
      lbRoutingMode: 'affinity',
      dnsTtlMs: 30000,
    });
    return { nodes: [source, edge, lb], edges: [] };
  };
  it('round-trips Anycast, category enums and protection booleans through share links', async () => {
    const t = topology(),
      result = await decodeTopology(await encodeTopology(t));
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') throw new Error('Share round-trip failed');
    expect(result.topology.nodes.map((n) => n.config)).toEqual(
      t.nodes.map((n) => n.config),
    );
    expect(result.topology.nodes.map((n) => n.kind)).toEqual([
      'client',
      'anycast',
      'lb',
    ]);
  });
  it('round-trips clipboard and the saved-session topology guard', () => {
    const t = topology();
    const text = buildClipboardText(t, new Set(t.nodes.map((n) => n.id)));
    expect(text).not.toBeNull();
    expect(parseClipboardText(text!)).toEqual(t);
    const stored = JSON.parse(JSON.stringify(t));
    expect(isTopology(stored)).toBe(true);
    expect(stored).toEqual(t);
  });
  it('rejects invalid categories, booleans and attack fractions instead of silently losing them', () => {
    for (const patch of [
      { lbCategory: 'unknown' },
      { lbWafEnabled: 1 },
      { dnsTtlMs: -1 },
    ]) {
      const t = topology();
      Object.assign(t.nodes[2].config, patch);
      expect(isTopology(t)).toBe(false);
    }
    const t = topology();
    t.nodes[0].config.badIpFraction = 0.9;
    expect(isTopology(t)).toBe(false);
  });
});
