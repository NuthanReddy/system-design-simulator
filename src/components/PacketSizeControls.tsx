import { useState } from 'react';
import {
  parsePacketSizeDistribution,
  packetSizeSummary,
  type PacketSizeDistribution,
  COMPRESSION_PRESETS,
  type CompressionCodecPreset,
  type PayloadCompressionConfig,
  decompressedPayloadBytes,
} from '../sim/packet-size';
import { SimulationNumber } from './NetworkControls';
import { formatPayloadBytes, PAYLOAD_FIELD_LABELS } from './format';

const FIXED = { kind: 'fixed' as const, requestBytes: 4096, responseBytes: 16384 };
const PRESETS: Record<string, PacketSizeDistribution> = {
  default: FIXED,
  small: { kind: 'fixed', requestBytes: 2048, responseBytes: 8192 },
  rich: { kind: 'fixed', requestBytes: 16384, responseBytes: 131072 },
  upload: { kind: 'fixed', requestBytes: 2097152, responseBytes: 4096 },
  media: { kind: 'fixed', requestBytes: 4096, responseBytes: 10485760 },
  bimodal: {
    kind: 'bimodal',
    smallShare: 0.9,
    smallRequestBytes: 4096,
    smallResponseBytes: 16384,
    largeRequestBytes: 4194304,
    largeResponseBytes: 4194304,
  },
  lognormal: {
    kind: 'lognormal',
    medianRequestBytes: 16384,
    medianResponseBytes: 16384,
    sigma: 1.2,
    maxRequestBytes: 104857600,
    maxResponseBytes: 104857600,
  },
};
const SHAPES: Record<PacketSizeDistribution['kind'], PacketSizeDistribution> = {
  fixed: FIXED,
  uniform: {
    kind: 'uniform',
    minRequestBytes: 2048,
    maxRequestBytes: 16384,
    minResponseBytes: 8192,
    maxResponseBytes: 131072,
  },
  lognormal: PRESETS.lognormal,
  bimodal: PRESETS.bimodal,
};
const COMPRESSION_LABELS: Record<CompressionCodecPreset, string> = {
  none: 'Uncompressed · 1× (binary / protobuf / media)',
  zstd: 'zstd · 3.5× inflation',
  gzip: 'gzip · 4× inflation',
  'brotli-reply': 'Brotli replies · 1× request / 5× reply',
  'ingest-batch': 'Compressed ingest · 8× request / 1× ACK',
  'zip-bomb': 'Dense / zip-bomb stress · 25× request / 1× ACK',
  custom: 'Custom ratios',
};

export function PacketSizeControls({
  value,
  onChange,
  locked,
  compression,
  onCompressionChange,
}: {
  value?: PacketSizeDistribution;
  onChange: (next: PacketSizeDistribution | undefined) => void;
  locked: boolean;
  compression?: PayloadCompressionConfig;
  onCompressionChange?: (next: PayloadCompressionConfig | undefined) => void;
}) {
  const [unit, setUnit] = useState(1024);
  const [custom, setCustom] = useState(false);
  return (
    <fieldset disabled={locked} className="demand-editor packet-size-controls">
      <legend>Packet / payload distribution</legend>
      <label className="ins-owned-field">
        <span>Payload preset</span>
        <select
          aria-label="Payload preset"
          value={
            value && !custom
              ? (Object.entries(PRESETS).find(
                  ([, p]) => JSON.stringify(p) === JSON.stringify(value),
                )?.[0] ?? 'custom')
              : value
                ? 'custom'
                : 'off'
          }
          onChange={(e) => {
            setCustom(e.target.value === 'custom');
            onChange(
              e.target.value === 'off'
                ? undefined
                : (PRESETS[e.target.value] ?? value ?? FIXED),
            );
          }}
        >
          <option value="off">Off / legacy (no explicit payload)</option>
          <option value="default">Default · 4 / 16 KiB</option>
          <option value="small">Small API · 2 / 8 KiB</option>
          <option value="rich">Rich JSON · 16 / 128 KiB</option>
          <option value="upload">Large upload · 2 MiB / 4 KiB</option>
          <option value="media">Media download · 4 KiB / 10 MiB</option>
          <option value="bimodal">Bimodal · 90% small / 10% 4 MiB</option>
          <option value="lognormal">Lognormal · 16 KiB median, σ 1.2</option>
          <option value="custom">Custom</option>
        </select>
      </label>
      {value && (
        <>
          <label className="ins-owned-field">
            <span>Distribution shape</span>
            <select
              aria-label="Distribution shape"
              value={value.kind}
              onChange={(e) => {
                const shape = SHAPES[e.target.value as PacketSizeDistribution['kind']];
                if (shape) onChange(shape);
              }}
            >
              {Object.keys(SHAPES).map((kind) => (
                <option key={kind} value={kind}>
                  {kind}
                </option>
              ))}
            </select>
          </label>
          <label className="ins-owned-field">
            <span>Wire payload size units</span>
            <select
              aria-label="Payload size units"
              value={unit}
              onChange={(e) => setUnit(Number(e.target.value))}
            >
              <option value={1024}>KiB (1,024 bytes)</option>
              <option value={1048576}>MiB (1,048,576 bytes)</option>
            </select>
          </label>
          {Object.entries(value)
            .filter((entry): entry is [string, number] => typeof entry[1] === 'number')
            .map(([field, n]) => {
              const bytes = field.endsWith('Bytes');
              return (
                <SimulationNumber
                  key={`${value.kind}-${field}-${unit}`}
                  label={PAYLOAD_FIELD_LABELS[field] ?? field}
                  required
                  value={bytes ? n / unit : n}
                  min={bytes ? 64 / unit : field === 'smallShare' ? 0 : 0.01}
                  max={bytes ? 104857600 / unit : field === 'smallShare' ? 1 : 8}
                  step={0.001}
                  unit={
                    bytes
                      ? unit === 1024
                        ? 'KiB'
                        : 'MiB'
                      : field === 'smallShare'
                        ? '0–1'
                        : 'σ'
                  }
                  rejectionHint="Minimum must not exceed maximum; payload sizes must stay within 64 bytes–100 MiB."
                  onChange={(next) => {
                    if (next === undefined) return false;
                    const parsed = parsePacketSizeDistribution({
                      ...value,
                      [field]: bytes ? Math.round(next * unit) : next,
                    });
                    if (!parsed) return false;
                    onChange(parsed);
                    return true;
                  }}
                />
              );
            })}
        </>
      )}
      {onCompressionChange && (
        <>
          <label className="ins-owned-field">
            <span>Wire compression</span>
            <select
              aria-label="Wire compression"
              value={compression?.preset ?? 'none'}
              onChange={(event) => {
                const preset = event.target.value as CompressionCodecPreset;
                onCompressionChange(
                  preset === 'none'
                    ? undefined
                    : preset === 'custom'
                      ? {
                          preset,
                          requestInflationRatio:
                            compression?.requestInflationRatio ?? 2,
                          responseInflationRatio:
                            compression?.responseInflationRatio ?? 1,
                          codecCpuMsPerMib: compression?.codecCpuMsPerMib ?? 0,
                        }
                      : { ...COMPRESSION_PRESETS[preset], preset },
                );
              }}
            >
              {Object.entries(COMPRESSION_LABELS).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {compression && compression.preset !== 'none' && (
            <>
              {(
                [
                  'requestInflationRatio',
                  'responseInflationRatio',
                  'codecCpuMsPerMib',
                ] as const
              ).map((field) => (
                <SimulationNumber
                  key={field}
                  label={
                    field === 'requestInflationRatio'
                      ? 'Request inflation in RAM'
                      : field === 'responseInflationRatio'
                        ? 'Reply inflation in RAM'
                        : 'Codec CPU per decompressed MiB'
                  }
                  required
                  value={compression[field] ?? 0}
                  min={field === 'codecCpuMsPerMib' ? 0 : 1}
                  max={field === 'codecCpuMsPerMib' ? 20 : 64}
                  step={0.1}
                  unit={field === 'codecCpuMsPerMib' ? 'ms/MiB' : '×'}
                  onChange={(next) => {
                    if (next === undefined) return false;
                    onCompressionChange({
                      ...compression,
                      preset: 'custom',
                      [field]: next,
                    });
                    return true;
                  }}
                />
              ))}
            </>
          )}
        </>
      )}
      <p className="ins-hint">
        Sizes above are bytes on the wire, before decompression. Request and reply sizes
        are sampled independently of arrivals and service times. Off preserves legacy
        behavior without resource limits. Configured limits use a runtime 4 KiB request
        / 16 KiB reply fallback; presets explicitly configure byte-throughput and memory
        working-set modeling. Downstream calls inherit the root request and reply
        payload sizes; they are not separately sized RPCs.
      </p>
    </fieldset>
  );
}

export function PayloadForecast({
  value,
  peakRps,
  requests,
  compression,
}: {
  value?: PacketSizeDistribution;
  peakRps: number;
  requests: number;
  compression?: PayloadCompressionConfig;
}) {
  if (!value) return null;
  const s = packetSizeSummary(value);
  const raw = decompressedPayloadBytes(
    s.meanRequestBytes,
    s.meanResponseBytes,
    compression,
  );
  return (
    <div className="experiment-preview" aria-label="Payload target forecast">
      <p>
        Wire target forecast · Peak request{' '}
        {((peakRps * s.meanRequestBytes * 8) / 1e9).toFixed(3)} Gbps · Peak reply{' '}
        {((peakRps * s.meanResponseBytes * 8) / 1e9).toFixed(3)} Gbps
      </p>
      <p>
        In-memory inflated mean · Request {formatPayloadBytes(raw.requestBytes)} (
        {formatPayloadBytes(s.meanRequestBytes)} wire ×{' '}
        {compression?.requestInflationRatio ?? 1}) · Reply{' '}
        {formatPayloadBytes(raw.responseBytes)} (
        {formatPayloadBytes(s.meanResponseBytes)} wire ×{' '}
        {compression?.responseInflationRatio ?? 1})
      </p>
      <p>
        Estimated request data: {formatPayloadBytes(requests * s.meanRequestBytes)} ·
        Reply data: {formatPayloadBytes(requests * s.meanResponseBytes)}
      </p>
      <p>
        Mean request / reply: {formatPayloadBytes(s.meanRequestBytes)} /{' '}
        {formatPayloadBytes(s.meanResponseBytes)} · p99 request / reply:{' '}
        {formatPayloadBytes(s.p99RequestBytes)} /{' '}
        {formatPayloadBytes(s.p99ResponseBytes)}
      </p>
      <p className="ins-hint">
        Target request count × mean payload. This forecast is not sampled or observed
        traffic; retries and downstream crossings can increase transferred bytes.
      </p>
    </div>
  );
}
