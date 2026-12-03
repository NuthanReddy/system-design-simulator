import { useId, useState } from 'react';
import type { NodeConfig, SimNode } from '../sim/types';
import {
  POSTGRES_ASSUMPTIONS,
  type PostgresProfile,
  type PostgresStats,
} from '../sim/postgres-profile';
import { InfoTip } from './InfoTip';

const SHARDING_HELP =
  'Each logical key keeps its partition through retries and delayed cache writes. Each partition has its own slots and queue. Change Client Key spread to create hot-key pressure; one hot key cannot use other partitions. Generic service times are illustrative, not a distributed database product. Does not model row locks, cross-partition transactions, replication or online migration. Shard-count edits remap queued keys, not stored data.';

const POSTGRES_HELP = `${POSTGRES_ASSUMPTIONS} Illustrative, not measured: indexed reads 4 ms, scans 128 ms, maintained-index updates 12 ms. Read/write mix belongs to each Client. Existing key skew controls contention. Slots are not calibrated PostgreSQL connections or hardware. Distributed PostgreSQL is not modeled; disable single-node PostgreSQL 17 before enabling generic sharding.`;

export function PostgresControls({
  node,
  onChange,
}: {
  node: SimNode;
  onChange: (id: string, patch: Partial<NodeConfig>) => void;
}) {
  const current =
    node.config.databaseSharding === 1 ? 'sharded' : (node.config.postgresProfile ?? 0);
  const [draft, setDraft] = useState<0 | PostgresProfile | 'sharded'>(current);
  const pathId = useId();
  const isPostgresCurrent = typeof current === 'number' && current !== 0;
  const isPostgresDraft = typeof draft === 'number' && draft !== 0;
  const isShardedCurrent = current === 'sharded';
  const mode =
    draft === 'sharded' ? 'sharded' : isPostgresDraft ? 'postgres' : 'generic';

  return (
    <section className="ins-section" aria-label="Engine and sharding">
      <div className="ins-section-head">
        <h2 className="label ins-section-title">Engine &amp; Sharding</h2>
        <InfoTip
          label="About database engine and sharding models"
          text={mode === 'sharded' ? SHARDING_HELP : POSTGRES_HELP}
        />
      </div>
      <div className="ins-edge-categories" role="group" aria-label="Database engine mode">
        <button
          type="button"
          aria-pressed={mode === 'generic'}
          onClick={() => setDraft(0)}
        >
          Generic
        </button>
        <button
          type="button"
          aria-pressed={mode === 'postgres'}
          disabled={isShardedCurrent}
          title={
            isShardedCurrent
              ? 'Switch back to Generic and apply before choosing PostgreSQL 17'
              : undefined
          }
          onClick={() => setDraft(isPostgresDraft ? draft : 1)}
        >
          PostgreSQL 17
        </button>
        <button
          type="button"
          aria-pressed={mode === 'sharded'}
          disabled={isPostgresCurrent}
          title={
            isPostgresCurrent
              ? 'Disable PostgreSQL 17 first; distributed PostgreSQL is not modeled'
              : undefined
          }
          onClick={() => setDraft('sharded')}
        >
          Sharded
        </button>
      </div>
      {isPostgresDraft && (
        <div className="ins-field-row ins-sub-row">
          <label htmlFor={pathId} className="row-k">
            Read access path
          </label>
          <select
            id={pathId}
            className="ins-number"
            aria-label="PostgreSQL read access path"
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value === '2' ? 2 : 1)}
          >
            <option value={1}>Indexed equality (4 ms)</option>
            <option value={2}>Forced scan (128 ms)</option>
          </select>
        </div>
      )}
      {draft !== current && (
        <div
          className="ins-confirm-bar"
          role="group"
          aria-label="Confirm database profile change"
        >
          <p className="ins-hint">
            Applying pauses and resets the run. Name and connections stay intact.
          </p>
          <div className="ins-confirm-actions">
            <button
              className="btn btn-sm"
              type="button"
              onClick={() =>
                onChange(node.id, {
                  postgresProfile:
                    typeof draft === 'number' && draft ? draft : undefined,
                  databaseSharding: draft === 'sharded' ? 1 : 0,
                  ...(draft === 'sharded' && node.config.databaseSharding === undefined
                    ? {
                        shardCapacity: Math.min(
                          512,
                          Math.max(1, Math.floor(node.config.capacity)),
                        ),
                      }
                    : {}),
                  ...(typeof draft === 'number' && draft ? { instances: 1 } : {}),
                })
              }
            >
              Apply profile and reset simulation
            </button>
            <button
              className="btn btn-sm btn-ghost"
              type="button"
              onClick={() => setDraft(current)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export function PostgresEvidence({ stats }: { stats: PostgresStats }) {
  const [showSamples, setShowSamples] = useState(false);
  return (
    <section
      aria-label="PostgreSQL operation evidence"
      className="ins-section postgres-evidence"
    >
      <div className="ins-section-head">
        <h2 className="label ins-section-title">PostgreSQL operation evidence</h2>
        <InfoTip
          label="About PostgreSQL operation evidence"
          text={`${stats.profile.id}. Physical attempts since simulator reset, not logical requests or just the measured window. Own-work finishes are not successful client outcomes. Phase totals are booked when each phase ends. ${stats.assumptions}`}
        />
      </div>
      <p className="ins-hint">
        {stats.profile.id} · {stats.lockWaiting} updates waiting for key locks.
      </p>
      {stats.operations.map((operation) => (
        <div key={operation.operationId} className="ins-pg-op">
          <h4>{operation.operationId}</h4>
          <p className="ins-hint">
            {operation.attempts} attempts · {operation.admitted} admitted ·{' '}
            {operation.workFinished} own-work finishes · {operation.interrupted}{' '}
            interrupted
          </p>
          {operation.attempts === 0 ? (
            <p className="ins-hint">Not exercised</p>
          ) : (
            <dl className="ins-pg-dl">
              <div>
                <dt>Own work consumed (ms)</dt>
                <dd>
                  {operation.workFinished + operation.interrupted > 0
                    ? operation.ownServiceMs.toFixed(2)
                    : 'Not finished'}
                </dd>
              </div>
              <div>
                <dt>Admission queue wait total (ms)</dt>
                <dd>{operation.queueWaitMs.toFixed(2)}</dd>
              </div>
              <div>
                <dt>Key-lock wait total (ms)</dt>
                <dd>{operation.lockWaitMs.toFixed(2)}</dd>
              </div>
            </dl>
          )}
        </div>
      ))}
      <button
        type="button"
        className="btn btn-sm btn-ghost"
        aria-expanded={showSamples}
        onClick={() => setShowSamples((v) => !v)}
      >
        {showSamples ? 'Hide' : 'Show'} first {stats.sampleLimit} admitted attempts
      </button>
      {showSamples && (
        <div style={{ overflowX: 'auto', maxWidth: '100%' }}>
          <table>
            <caption>Logical identity and separate physical attempt phases</caption>
            <thead>
              <tr>
                {[
                  'Request',
                  'Source operation',
                  'Local operation',
                  'Attempt',
                  'Key',
                  'Queue ms',
                  'Lock ms',
                  'Own ms',
                ].map((label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stats.samples.map((sample, index) => (
                <tr key={index}>
                  <td>{sample.logicalRequestId}</td>
                  <td>{sample.sourceOperationId}</td>
                  <td>{sample.operationId}</td>
                  <td>{sample.attempt + 1}</td>
                  <td>{sample.key}</td>
                  <td>
                    {sample.slotAtMs === undefined
                      ? 'Waiting'
                      : sample.queueWaitMs.toFixed(2)}
                  </td>
                  <td>
                    {sample.serviceAtMs === undefined
                      ? 'Waiting'
                      : sample.lockWaitMs.toFixed(2)}
                  </td>
                  <td>
                    {sample.finishedAtMs === undefined
                      ? 'Not finished'
                      : `${sample.ownServiceMs.toFixed(2)}${sample.workFinished ? '' : ' (interrupted)'}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
