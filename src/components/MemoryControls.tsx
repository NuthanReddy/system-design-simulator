import type { NodeConfig, NodeStats, SimNode } from '../sim/types';
import { useId, useState } from 'react';
import { SimulationNumber } from './NetworkControls';
import { formatPayloadBytes, memoryUsageFraction } from './format';
import {
  decompressedPayloadBytes,
  packetSizeSummary,
  type PacketSizeDistribution,
  type PayloadCompressionConfig,
} from '../sim/packet-size';
import { requestMemoryBytes } from '../sim/memory';
import { InfoTip } from './InfoTip';

export function MemoryControls({
  node,
  stats,
  onChange,
  locked = false,
  packetSize,
  payloadCompression,
}: {
  node: SimNode;
  stats: NodeStats | null;
  onChange: (id: string, patch: Partial<NodeConfig>) => void;
  locked?: boolean;
  packetSize?: PacketSizeDistribution;
  payloadCompression?: PayloadCompressionConfig;
}) {
  const [customMemoryId, setCustomMemoryId] = useState<string | null>(null);
  const selectId = useId();
  const customMemory = customMemoryId === node.id;
  if (node.kind !== 'service' && node.kind !== 'worker') return null;
  const c = node.config;
  const mean = packetSize
    ? packetSizeSummary(packetSize)
    : { meanRequestBytes: 4096, meanResponseBytes: 16384 };
  const wireBytes = mean.meanRequestBytes + mean.meanResponseBytes;
  const raw = decompressedPayloadBytes(
    mean.meanRequestBytes,
    mean.meanResponseBytes,
    payloadCompression,
  );
  const resident = requestMemoryBytes(
    c,
    mean.meanRequestBytes,
    mean.meanResponseBytes,
    payloadCompression,
  );
  const baseline =
    c.baseMemoryMb ??
    Math.min(node.kind === 'worker' ? 256 : 128, (c.memoryMb ?? Infinity) * 0.9);
  const patch = (next: Partial<NodeConfig>) => onChange(node.id, next);
  const limit = (memoryMb: number | undefined) =>
    patch({
      memoryMb,
      ...(memoryMb !== undefined && baseline >= memoryMb
        ? { baseMemoryMb: Math.min(node.kind === 'worker' ? 256 : 128, memoryMb / 2) }
        : {}),
    });
  const presets = [256, 512, 1024, 2048, 4096, 8192, 16384];
  const memoryUtilization = memoryUsageFraction(
    stats?.memoryUsedPerInstanceMb,
    stats?.memoryMb ?? c.memoryMb,
  );
  const enabled = c.memoryMb !== undefined || customMemory;
  const hasPayloadGuard = c.maxDecompressedPayloadMb !== undefined;

  return (
    <section className="ins-section" aria-label="Memory">
      <div className="ins-section-head">
        <h2 className="label ins-section-title">Memory · per instance</h2>
        <InfoTip
          label="About per-instance memory limits"
          text="Binary units: 1 MiB = 1,048,576 bytes. Baseline must be below the limit; lowering the limit normalizes an oversized baseline. Off disables memory admission limits and retains working-set settings. Working-set multiplier applies after wire decompression (2× models raw buffers + parsed JSON/objects; 0.5× models streaming). Oversized payloads past Max decompressed payload are rejected with HTTP 413 before allocating working set."
        />
      </div>
      <fieldset disabled={locked} className="ins-fields">
        <div className="ins-field-row">
          <label htmlFor={selectId} className="row-k">
            Memory limit
          </label>
          <select
            id={selectId}
            className="ins-number"
            aria-label="Memory limit preset"
            value={
              c.memoryMb === undefined
                ? 'off'
                : !customMemory && presets.includes(c.memoryMb)
                  ? String(c.memoryMb)
                  : 'custom'
            }
            onChange={(e) => {
              setCustomMemoryId(e.target.value === 'custom' ? node.id : null);
              limit(
                e.target.value === 'off'
                  ? undefined
                  : e.target.value === 'custom'
                    ? (c.memoryMb ?? 1024)
                    : Number(e.target.value),
              );
            }}
          >
            <option value="off">Off</option>
            {presets.map((n) => (
              <option value={n} key={n}>
                {n < 1024 ? `${n} MiB` : `${n / 1024} GiB`}
              </option>
            ))}
            <option value="custom">Custom</option>
          </select>
        </div>
        {enabled && (
          <>
            <SimulationNumber
              label="Memory limit per instance"
              value={c.memoryMb}
              blankWhenUnset
              min={64}
              max={1048576}
              step={1}
              unit="MiB"
              onChange={(memoryMb) => {
                setCustomMemoryId(memoryMb !== undefined ? node.id : null);
                limit(memoryMb);
              }}
            />
            {c.memoryMb !== undefined && (
              <>
                <SimulationNumber
                  label="Baseline memory"
                  value={baseline}
                  required
                  min={0}
                  max={c.memoryMb - 0.001}
                  unit="MiB"
                  onChange={(baseMemoryMb) => patch({ baseMemoryMb })}
                />
                <SimulationNumber
                  label="Parsed working-set multiplier"
                  value={c.memoryWorkingSetMultiplier}
                  fallback={2}
                  required
                  min={0.5}
                  max={32}
                  unit="×"
                  onChange={(memoryWorkingSetMultiplier) =>
                    patch({ memoryWorkingSetMultiplier })
                  }
                />
                <SimulationNumber
                  label="Per-request memory overhead"
                  value={c.memoryPerReqKb}
                  fallback={64}
                  required
                  min={0}
                  max={1048576}
                  unit="KiB"
                  onChange={(memoryPerReqKb) => patch({ memoryPerReqKb })}
                />
              </>
            )}
          </>
        )}
        {(enabled || hasPayloadGuard) && (
          <SimulationNumber
            label="Max decompressed payload"
            value={c.maxDecompressedPayloadMb}
            blankWhenUnset
            min={1}
            max={1024}
            unit="MiB"
            onChange={(maxDecompressedPayloadMb) => patch({ maxDecompressedPayloadMb })}
          />
        )}
      </fieldset>
      {c.memoryMb !== undefined && (
        <p className="ins-hint" aria-live="polite">
          {formatPayloadBytes(wireBytes)} wire →{' '}
          {formatPayloadBytes(raw.requestBytes + raw.responseBytes)} decompressed →{' '}
          {formatPayloadBytes(resident)} resident RAM · Max ~
          {Math.max(0, Math.floor(((c.memoryMb - baseline) * 1048576) / resident))}{' '}
          concurrent/instance before OOM.
        </p>
      )}
      {stats && memoryUtilization !== undefined && (
        <div className="ins-stats" aria-live="polite">
          <p
            className={`ins-hint ${(stats.oomRate ?? 0) > 0 ? 'is-danger' : memoryUtilization >= 0.85 ? 'is-warn' : ''}`}
          >
            Memory used per instance: {(stats.memoryUsedPerInstanceMb ?? 0).toFixed(1)}{' '}
            / {stats.memoryMb ?? c.memoryMb} MiB ·{' '}
            {(memoryUtilization * 100).toFixed(1)}% instant usage
          </p>
          <meter
            aria-label="Memory utilization"
            min={0}
            max={1}
            value={Math.min(1, memoryUtilization)}
          />
          <p className="ins-hint">
            Out-of-memory refusals: {(stats.oomRate ?? 0).toFixed(1)}/s
          </p>
        </div>
      )}
    </section>
  );
}
