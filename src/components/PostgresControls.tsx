import { useState } from 'react';
import type { NodeConfig, SimNode } from '../sim/types';
import {
  POSTGRES_ASSUMPTIONS,
  type PostgresProfile,
  type PostgresStats,
} from '../sim/postgres-profile';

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
  return (
    <section className="ins-section" aria-label="Database behavior profile">
      <h3>Database behavior</h3>
      <label>
        Behavior profile
        <select
          aria-label="Database behavior profile"
          value={draft !== 'sharded' && draft ? 'postgres' : 'generic'}
          disabled={current === 'sharded' || draft === 'sharded'}
          onChange={(event) =>
            setDraft(event.currentTarget.value === 'postgres' ? 1 : 0)
          }
        >
          <option value="generic">Generic teaching model</option>
          <option value="postgres">PostgreSQL 17 heap / B-tree (opt-in)</option>
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={draft === 'sharded'}
          disabled={typeof current === 'number' && current !== 0}
          onChange={(event) => setDraft(event.currentTarget.checked ? 'sharded' : 0)}
        />
        Sharding (generic key partitions)
      </label>
      {typeof current === 'number' && current !== 0 && (
        <p className="ins-hint">
          Disable the single-node PostgreSQL profile before enabling generic sharding.
          Distributed PostgreSQL is not modeled.
        </p>
      )}
      {typeof draft === 'number' && draft !== 0 && (
        <label>
          Read access path
          <select
            aria-label="PostgreSQL read access path"
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value === '2' ? 2 : 1)}
          >
            <option value={1}>Indexed equality (4 ms own work)</option>
            <option value={2}>Forced scan (128 ms own work)</option>
          </select>
        </label>
      )}
      {draft !== current && (
        <div role="group" aria-label="Confirm database profile change">
          <p>
            Applying this profile pauses and resets the simulation. The same Database,
            name and connections are kept. Undo also resets the run.
          </p>
          <button
            className="btn btn-sm"
            type="button"
            onClick={() =>
              onChange(node.id, {
                postgresProfile: typeof draft === 'number' && draft ? draft : undefined,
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
            className="btn btn-sm"
            type="button"
            onClick={() => setDraft(current)}
          >
            Cancel
          </button>
        </div>
      )}
      {current === 'sharded' && (
        <p className="ins-hint">
          Turn sharding off and apply before choosing a single-node profile. Each
          logical key keeps its partition through retries and delayed cache writes. Each
          partition has its own slots and queue. Change Client Key spread to create
          hot-key pressure; one hot key cannot use other partitions. Generic service
          times are illustrative, not a distributed database product. This does not
          model row locks, cross-partition transactions, replication or online data
          migration. Shard-count edits remap queued keys, not stored data.
        </p>
      )}
      {typeof current === 'number' && current !== 0 && (
        <>
          <p className="ins-hint">
            Illustrative, not measured: indexed reads 4 ms, scans 128 ms,
            maintained-index updates 12 ms. Read/write mix belongs to each Client.
            Capacity is abstract admission slots.
          </p>
          <details>
            <summary>Timing assumptions and unsupported mechanisms</summary>
            <p className="ins-hint">{POSTGRES_ASSUMPTIONS}</p>
            <p className="ins-hint">
              Existing key skew controls contention. Slots are not calibrated PostgreSQL
              connections or hardware. Product-size presets do not supply measured query
              timings. Legacy replication feeds do not model PostgreSQL ACK, apply or
              read visibility.
            </p>
          </details>
        </>
      )}
    </section>
  );
}

export function PostgresEvidence({ stats }: { stats: PostgresStats }) {
  return (
    <section aria-label="PostgreSQL operation evidence" className="postgres-evidence">
      <h3>PostgreSQL operation evidence</h3>
      <p>
        {stats.profile.id}. Physical attempts since simulator reset, not logical
        requests or necessarily just this measured window. Own-work finishes are not
        successful client outcomes.
      </p>
      <p>
        {stats.lockWaiting} updates waiting for key locks. Phase totals are booked when
        the phase ends; ongoing own work and unfinished waits are excluded, not
        zero-duration observations.
      </p>
      {stats.operations.map((operation) => (
        <div key={operation.operationId}>
          <h4>{operation.operationId}</h4>
          <p>
            {operation.attempts} attempts; {operation.admitted} admitted;{' '}
            {operation.workFinished} own-work finishes; {operation.interrupted}{' '}
            interrupted.
          </p>
          {operation.attempts === 0 ? (
            <p>Not exercised</p>
          ) : (
            <dl>
              <dt>Own work consumed (ms)</dt>
              <dd>
                {operation.workFinished + operation.interrupted > 0
                  ? operation.ownServiceMs.toFixed(2)
                  : 'Not finished'}
              </dd>
              <dt>Admission queue wait total (ms)</dt>
              <dd>{operation.queueWaitMs.toFixed(2)}</dd>
              <dt>Key-lock wait total (ms)</dt>
              <dd>{operation.lockWaitMs.toFixed(2)}</dd>
            </dl>
          )}
        </div>
      ))}
      <details>
        <summary>First {stats.sampleLimit} admitted attempts (bounded sample)</summary>
        <p className="ins-hint">
          Scroll the table horizontally for all identity and phase columns.
        </p>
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
      </details>
      <p className="ins-hint">{stats.assumptions}</p>
    </section>
  );
}
