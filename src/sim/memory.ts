import type { NodeConfig, NodeKind } from './types';
import { decompressedPayloadBytes, type PayloadCompressionConfig } from './packet-size';

export type MemoryConfig = Pick<
  NodeConfig,
  | 'memoryMb'
  | 'baseMemoryMb'
  | 'memoryWorkingSetMultiplier'
  | 'memoryPerReqKb'
  | 'maxDecompressedPayloadMb'
>;
const bounds = {
  memoryMb: [64, 1048576],
  baseMemoryMb: [0, 1048576],
  memoryWorkingSetMultiplier: [0.5, 32],
  memoryPerReqKb: [0, 1048576],
  maxDecompressedPayloadMb: [1, 1024],
} as const;

/** Validates optional fields in a full node config without adding defaults. */
export function parseMemoryConfig(
  value: unknown,
  kind?: NodeKind,
): MemoryConfig | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const out: MemoryConfig = {};
  for (const k of Object.keys(bounds) as (keyof MemoryConfig)[]) {
    if (!Object.hasOwn(v, k)) continue;
    const d = Object.getOwnPropertyDescriptor(v, k);
    if (!d || !('value' in d)) return null;
    const n = d.value;
    if (n === undefined) continue;
    if (kind !== undefined && kind !== 'service' && kind !== 'worker') return null;
    const [min, max] = bounds[k];
    if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) return null;
    out[k] = n;
  }
  if (
    out.baseMemoryMb !== undefined &&
    out.memoryMb !== undefined &&
    out.baseMemoryMb >= out.memoryMb
  )
    return null;
  return out;
}

export function memoryBaselineMb(config: MemoryConfig, kind: NodeKind): number {
  return Math.min(
    0.9 * (config.memoryMb ?? 0),
    config.baseMemoryMb ?? (kind === 'worker' ? 256 : 128),
  );
}
export function requestMemoryBytes(
  config: MemoryConfig,
  requestBytes: number,
  responseBytes: number,
  compression?: PayloadCompressionConfig,
): number {
  const expanded = decompressedPayloadBytes(requestBytes, responseBytes, compression);
  return Math.round(
    (config.memoryPerReqKb ?? 64) * 1024 +
      expanded.codecScratchBytes +
      (expanded.requestBytes + expanded.responseBytes) *
        (config.memoryWorkingSetMultiplier ?? 2),
  );
}
