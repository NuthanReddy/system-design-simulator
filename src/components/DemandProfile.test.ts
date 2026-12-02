import { describe, expect, it } from 'vitest';
import { makeNode } from '../sim/presets';
import { trafficTarget, trafficTargetVolume } from '../sim/traffic-profile';
import { demandSpec, type DemandSettings } from './DemandProfile';

const client = { ...makeNode('client', 0, 0), id: 'existing-client' };
const settings = (): DemandSettings => ({
  enabled: true,
  profile: {
    version: 1,
    baseline: { kind: 'steady', rps: 400 },
    surges: [{ id: 'morning', startS: 0, durationS: 900, extraRps: 300 }],
  },
  seed: 7,
  dayStartS: 9 * 3600,
  clients: [{ id: client.id, weight: 1 }],
});
describe('Design demand profile bridge', () => {
  it('uses the core compiler for the 09:00–09:15 EXTRA target, not observed counts', () => {
    const spec = demandSpec(settings(), [client], 1000)!;
    expect(trafficTarget(spec, 0)).toEqual({ baselineRps: 400, combinedRps: 700 });
    expect(trafficTarget(spec, 900)).toEqual({ baselineRps: 400, combinedRps: 400 });
    expect(trafficTargetVolume(spec).extraRequests).toBe(270000);
    expect(spec.dayStartS).toBe(9 * 3600);
    expect(client.config.rps).not.toBe(700);
  });
  it('leaves legacy client traffic alone unless explicitly enabled', () => {
    expect(demandSpec({ ...settings(), enabled: false }, [], 1000)).toBeNull();
  });
  it('refuses a removed client instead of swapping in a different topology/source', () => {
    expect(() => demandSpec(settings(), [], 1000)).toThrow('no longer on this canvas');
  });
});
