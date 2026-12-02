import { exp, log } from './fdlibm';
import type { Rng } from './random';

export type CompressionCodecPreset =
  'none' | 'zstd' | 'gzip' | 'brotli-reply' | 'ingest-batch' | 'zip-bomb' | 'custom';
export interface PayloadCompressionConfig {
  preset: CompressionCodecPreset;
  requestInflationRatio: number;
  responseInflationRatio: number;
  codecCpuMsPerMib?: number;
}
export const COMPRESSION_PRESETS: Record<
  CompressionCodecPreset,
  PayloadCompressionConfig
> = {
  none: { preset: 'none', requestInflationRatio: 1, responseInflationRatio: 1 },
  zstd: {
    preset: 'zstd',
    requestInflationRatio: 3.5,
    responseInflationRatio: 3.5,
    codecCpuMsPerMib: 0.4,
  },
  gzip: {
    preset: 'gzip',
    requestInflationRatio: 4,
    responseInflationRatio: 4,
    codecCpuMsPerMib: 1,
  },
  'brotli-reply': {
    preset: 'brotli-reply',
    requestInflationRatio: 1,
    responseInflationRatio: 5,
    codecCpuMsPerMib: 2.2,
  },
  'ingest-batch': {
    preset: 'ingest-batch',
    requestInflationRatio: 8,
    responseInflationRatio: 1,
    codecCpuMsPerMib: 0.8,
  },
  'zip-bomb': {
    preset: 'zip-bomb',
    requestInflationRatio: 25,
    responseInflationRatio: 1,
    codecCpuMsPerMib: 1,
  },
  custom: { preset: 'custom', requestInflationRatio: 1, responseInflationRatio: 1 },
};
export function parsePayloadCompressionConfig(
  value: unknown,
): PayloadCompressionConfig | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (![Object.prototype, null].includes(Object.getPrototypeOf(value))) return null;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (!Object.values(descriptors).every((d) => 'value' in d && d.enumerable))
    return null;
  const v = value as Record<string, unknown>;
  if (
    Reflect.ownKeys(v).some(
      (k) =>
        ![
          'preset',
          'requestInflationRatio',
          'responseInflationRatio',
          'codecCpuMsPerMib',
        ].includes(k as string),
    ) ||
    typeof v.preset !== 'string' ||
    !Object.hasOwn(COMPRESSION_PRESETS, v.preset)
  )
    return null;
  for (const k of ['requestInflationRatio', 'responseInflationRatio'] as const)
    if (typeof v[k] !== 'number' || !Number.isFinite(v[k]) || v[k] < 1 || v[k] > 64)
      return null;
  if (
    v.codecCpuMsPerMib !== undefined &&
    (typeof v.codecCpuMsPerMib !== 'number' ||
      !Number.isFinite(v.codecCpuMsPerMib) ||
      v.codecCpuMsPerMib < 0 ||
      v.codecCpuMsPerMib > 20)
  )
    return null;
  return { ...v } as unknown as PayloadCompressionConfig;
}
/** Effective no-op compression is omitted to preserve legacy input identities. */
export function normalizePayloadCompression(
  value?: PayloadCompressionConfig | null,
): PayloadCompressionConfig | undefined {
  if (
    !value ||
    (value.requestInflationRatio === 1 &&
      value.responseInflationRatio === 1 &&
      !value.codecCpuMsPerMib)
  )
    return undefined;
  return { ...value };
}
export function decompressedPayloadBytes(
  requestBytes: number,
  responseBytes: number,
  compression?: PayloadCompressionConfig,
) {
  const req = compression?.requestInflationRatio ?? 1;
  const resp = compression?.responseInflationRatio ?? 1;
  return {
    requestBytes: requestBytes * req,
    responseBytes: responseBytes * resp,
    codecScratchBytes: (req > 1 ? requestBytes : 0) + (resp > 1 ? responseBytes : 0),
  };
}
export function codecCpuMs(
  requestBytes: number,
  responseBytes: number,
  compression?: PayloadCompressionConfig,
): number {
  if (!compression?.codecCpuMsPerMib) return 0;
  return (
    (compression.codecCpuMsPerMib *
      ((compression.requestInflationRatio > 1
        ? requestBytes * compression.requestInflationRatio
        : 0) +
        (compression.responseInflationRatio > 1
          ? responseBytes * compression.responseInflationRatio
          : 0))) /
    1048576
  );
}

export type PacketSizeDistribution =
  | { kind: 'fixed'; requestBytes: number; responseBytes: number }
  | {
      kind: 'uniform';
      minRequestBytes: number;
      maxRequestBytes: number;
      minResponseBytes: number;
      maxResponseBytes: number;
    }
  | {
      kind: 'lognormal';
      medianRequestBytes: number;
      sigma: number;
      maxRequestBytes: number;
      medianResponseBytes: number;
      maxResponseBytes: number;
    }
  | {
      kind: 'bimodal';
      smallShare: number;
      smallRequestBytes: number;
      smallResponseBytes: number;
      largeRequestBytes: number;
      largeResponseBytes: number;
    };

export const MIN_PACKET_BYTES = 64;
export const MAX_PACKET_BYTES = 104857600;
export const DEFAULT_PACKET_SIZE: PacketSizeDistribution = {
  kind: 'fixed',
  requestBytes: 4096,
  responseBytes: 16384,
};
const fields = {
  fixed: ['requestBytes', 'responseBytes'],
  uniform: [
    'minRequestBytes',
    'maxRequestBytes',
    'minResponseBytes',
    'maxResponseBytes',
  ],
  lognormal: [
    'medianRequestBytes',
    'sigma',
    'maxRequestBytes',
    'medianResponseBytes',
    'maxResponseBytes',
  ],
  bimodal: [
    'smallShare',
    'smallRequestBytes',
    'smallResponseBytes',
    'largeRequestBytes',
    'largeResponseBytes',
  ],
} as const;

/** Strict import boundary; never fills absent fields or accepts unknown fields. */
export function parsePacketSizeDistribution(
  value: unknown,
): PacketSizeDistribution | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== null
  )
    return null;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (!Object.values(descriptors).every((d) => 'value' in d && d.enumerable))
    return null;
  const v = value as Record<string, unknown>;
  if (!Object.hasOwn(fields, String(v.kind))) return null;
  const expected = fields[v.kind as keyof typeof fields] as readonly string[];
  if (
    Reflect.ownKeys(v).length !== expected.length + 1 ||
    Object.keys(v).some((k) => k !== 'kind' && !expected.includes(k))
  )
    return null;
  for (const k of expected) {
    const n = v[k];
    if (typeof n !== 'number' || !Number.isFinite(n)) return null;
    if (
      k === 'sigma'
        ? n <= 0 || n > 8
        : k === 'smallShare'
          ? n < 0 || n > 1
          : n < MIN_PACKET_BYTES || n > MAX_PACKET_BYTES
    )
      return null;
  }
  if (
    v.kind === 'uniform' &&
    ((v.minRequestBytes as number) > (v.maxRequestBytes as number) ||
      (v.minResponseBytes as number) > (v.maxResponseBytes as number))
  )
    return null;
  if (
    v.kind === 'lognormal' &&
    ((v.medianRequestBytes as number) > (v.maxRequestBytes as number) ||
      (v.medianResponseBytes as number) > (v.maxResponseBytes as number))
  )
    return null;
  if (
    v.kind === 'bimodal' &&
    ((v.smallRequestBytes as number) > (v.largeRequestBytes as number) ||
      (v.smallResponseBytes as number) > (v.largeResponseBytes as number))
  )
    return null;
  return { ...v } as PacketSizeDistribution;
}

export function samplePacketSize(
  dist: PacketSizeDistribution,
  rng: Rng,
): { requestBytes: number; responseBytes: number } {
  const clamp = (n: number, max = MAX_PACKET_BYTES) =>
    Math.round(Math.max(MIN_PACKET_BYTES, Math.min(max, n)));
  switch (dist.kind) {
    case 'fixed':
      return {
        requestBytes: clamp(dist.requestBytes),
        responseBytes: clamp(dist.responseBytes),
      };
    case 'uniform':
      return {
        requestBytes: clamp(
          dist.minRequestBytes +
            rng.next() * (dist.maxRequestBytes - dist.minRequestBytes),
        ),
        responseBytes: clamp(
          dist.minResponseBytes +
            rng.next() * (dist.maxResponseBytes - dist.minResponseBytes),
        ),
      };
    case 'lognormal':
      return {
        requestBytes: clamp(
          dist.medianRequestBytes * exp(dist.sigma * rng.normal()),
          dist.maxRequestBytes,
        ),
        responseBytes: clamp(
          dist.medianResponseBytes * exp(dist.sigma * rng.normal()),
          dist.maxResponseBytes,
        ),
      };
    case 'bimodal': {
      const small = rng.next() < dist.smallShare;
      return {
        requestBytes: clamp(small ? dist.smallRequestBytes : dist.largeRequestBytes),
        responseBytes: clamp(small ? dist.smallResponseBytes : dist.largeResponseBytes),
      };
    }
  }
}

// Series near zero and a Mills-ratio continued fraction in the tails avoid
// cancellation when the clamped-lognormal moment multiplies tiny probabilities.
function phi(x: number): number {
  const z = Math.abs(x);
  const density = exp((-z * z) / 2) / Math.sqrt(2 * Math.PI);
  let tail: number;
  if (z >= 3) {
    let fraction = 0;
    for (let n = 200; n >= 1; n--) fraction = n / (z + fraction);
    tail = density / (z + fraction);
  } else {
    let term = z;
    let sum = term;
    for (let n = 1; n < 100; n++) {
      term *= (z * z) / (2 * n + 1);
      sum += term;
      if (Math.abs(term) < 1e-16 * Math.max(1, sum)) break;
    }
    tail = 0.5 - density * sum;
  }
  return x < 0 ? tail : 1 - tail;
}

/** Analytical continuous forecasts (integer sampling rounds by at most 0.5 byte). */
export function packetSizeSummary(dist: PacketSizeDistribution): {
  meanRequestBytes: number;
  meanResponseBytes: number;
  p99RequestBytes: number;
  p99ResponseBytes: number;
} {
  function summary(response: boolean): [number, number] {
    switch (dist.kind) {
      case 'fixed': {
        const n = response ? dist.responseBytes : dist.requestBytes;
        return [n, n];
      }
      case 'uniform': {
        const min = response ? dist.minResponseBytes : dist.minRequestBytes;
        const max = response ? dist.maxResponseBytes : dist.maxRequestBytes;
        return [(min + max) / 2, min + 0.99 * (max - min)];
      }
      case 'bimodal': {
        const small = response ? dist.smallResponseBytes : dist.smallRequestBytes;
        const large = response ? dist.largeResponseBytes : dist.largeRequestBytes;
        return [
          small * dist.smallShare + large * (1 - dist.smallShare),
          dist.smallShare >= 0.99 ? small : large,
        ];
      }
      case 'lognormal': {
        const median = response ? dist.medianResponseBytes : dist.medianRequestBytes;
        const max = response ? dist.maxResponseBytes : dist.maxRequestBytes;
        const s = dist.sigma;
        const a = log(MIN_PACKET_BYTES / median) / s;
        const b = log(max / median) / s;
        const mean =
          MIN_PACKET_BYTES * phi(a) +
          median * exp((s * s) / 2) * (phi(b - s) - phi(a - s)) +
          max * (1 - phi(b));
        return [
          Math.max(MIN_PACKET_BYTES, Math.min(max, mean)),
          Math.max(
            MIN_PACKET_BYTES,
            Math.min(max, median * exp(s * 2.3263478740408408)),
          ),
        ];
      }
    }
  }
  const [meanRequestBytes, p99RequestBytes] = summary(false);
  const [meanResponseBytes, p99ResponseBytes] = summary(true);
  return { meanRequestBytes, meanResponseBytes, p99RequestBytes, p99ResponseBytes };
}
