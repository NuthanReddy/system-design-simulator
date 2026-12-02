import { describe, expect, it } from 'vitest';
import {
  packetSizeSummary,
  parsePacketSizeDistribution,
  samplePacketSize,
  type PacketSizeDistribution,
} from './packet-size';
import { Rng } from './random';

const distributions: PacketSizeDistribution[] = [
  { kind: 'fixed', requestBytes: 4096, responseBytes: 16384 },
  {
    kind: 'uniform',
    minRequestBytes: 64,
    maxRequestBytes: 6400,
    minResponseBytes: 128,
    maxResponseBytes: 12800,
  },
  {
    kind: 'lognormal',
    medianRequestBytes: 4096,
    medianResponseBytes: 16384,
    sigma: 1,
    maxRequestBytes: 65536,
    maxResponseBytes: 262144,
  },
  {
    kind: 'bimodal',
    smallShare: 0.9,
    smallRequestBytes: 64,
    smallResponseBytes: 128,
    largeRequestBytes: 6400,
    largeResponseBytes: 12800,
  },
];
describe('packet distribution contracts', () => {
  it.each(distributions)('roundtrips and samples reproducibly: $kind', (dist) => {
    expect(parsePacketSizeDistribution(dist)).toEqual(dist);
    const a = new Rng(42),
      b = new Rng(42);
    for (let i = 0; i < 100; i++)
      expect(samplePacketSize(dist, a)).toEqual(samplePacketSize(dist, b));
  });
  it.each([
    null,
    {},
    { kind: 'fixed', requestBytes: 63, responseBytes: 128 },
    { kind: 'fixed', requestBytes: Infinity, responseBytes: 128 },
    { kind: 'fixed', requestBytes: 128, responseBytes: 104857601 },
    { ...distributions[0], extra: 1 },
    { ...distributions[1], minRequestBytes: 99999 },
    { ...distributions[2], sigma: 0 },
    { ...distributions[2], sigma: 8.1 },
    { ...distributions[3], smallShare: 1.1 },
  ])('rejects malformed distribution %#', (value) =>
    expect(parsePacketSizeDistribution(value)).toBeNull(),
  );
  it('forecasts clamped lognormal analytically without taking RNG draws', () => {
    const dist = distributions[2];
    const forecast = packetSizeSummary(dist);
    const rng = new Rng(111);
    const draws = Array.from(
      { length: 100000 },
      () => samplePacketSize(dist, rng).requestBytes,
    ).sort((a, b) => a - b);
    const mean = draws.reduce((a, b) => a + b, 0) / draws.length;
    expect(Math.abs(mean / forecast.meanRequestBytes - 1)).toBeLessThan(0.015);
    expect(Math.abs(draws[98999] / forecast.p99RequestBytes - 1)).toBeLessThan(0.03);
    expect(forecast.meanResponseBytes / forecast.meanRequestBytes).toBeCloseTo(4, 5);
  });
  it('remains accurate for sigma eight at the lower clamp', () => {
    const dist: PacketSizeDistribution = {
      kind: 'lognormal',
      medianRequestBytes: 64,
      medianResponseBytes: 64,
      maxRequestBytes: 104857600,
      maxResponseBytes: 104857600,
      sigma: 8,
    };
    const summary = packetSizeSummary(dist);
    const rng = new Rng(19);
    let total = 0;
    for (let i = 0; i < 100000; i++) total += samplePacketSize(dist, rng).requestBytes;
    expect(Math.abs(total / 100000 / summary.meanRequestBytes - 1)).toBeLessThan(0.03);
    expect(summary.p99RequestBytes).toBe(104857600);
  });
  it('uses a shared class for bimodal request and reply', () => {
    const dist = distributions[3];
    if (dist.kind !== 'bimodal') throw new Error('fixture');
    const rng = new Rng(18);
    for (let i = 0; i < 100; i++) {
      const p = samplePacketSize(dist, rng);
      expect(p.responseBytes).toBe(p.requestBytes * 2);
    }
    expect(packetSizeSummary(dist).meanRequestBytes).toBeCloseTo(697.6, 8);
    expect(packetSizeSummary(dist).meanResponseBytes).toBeCloseTo(1395.2, 8);
    expect(packetSizeSummary(dist).p99RequestBytes).toBe(6400);
    expect(packetSizeSummary(dist).p99ResponseBytes).toBe(12800);
  });
});
