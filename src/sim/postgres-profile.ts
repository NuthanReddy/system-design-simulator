import type { NodeConfig, NodeKind, Topology } from './types';
import {
  validateOperationModel,
  type OperationModel,
  type ServiceProfile,
} from './operation-model';

export type PostgresProfile = 1 | 2;
export class PostgresConfigError extends Error {}
export const POSTGRES_REVISION = 'postgresql17-heap-btree/1.0';
export const POSTGRES_ASSUMPTIONS =
  'Illustrative deterministic own work, not PostgreSQL measurements: indexed equality reads touch 3 B-tree + 1 heap page at 1 ms/page; forced scans touch 128 heap pages at 1 ms/page. Updates use 8 ms heap/WAL work + 4 ms B-tree maintenance. Single-key statement teaching subset: updates hold an exclusive key lock through own work; ordinary reads do not wait on update locks. Slot queue and lock wait are separate. No SQL planner, MVCC visibility/isolation guarantee, multi-statement transactions, deadlocks, fsync, replication, remote ACK/apply/read visibility or calibrated hardware model.';

export function validatePostgresConfig(
  kind: NodeKind,
  config: Pick<NodeConfig, 'postgresProfile' | 'databaseSharding'> &
    Partial<Pick<NodeConfig, 'shardCount' | 'shardCapacity'>>,
): void {
  if (config.databaseSharding !== undefined &&
      (kind !== 'db' || (config.databaseSharding !== 0 && config.databaseSharding !== 1)))
    throw new PostgresConfigError('Sharding requires a Database and supported setting (0 off, 1 keyed partitions).');
  if (config.databaseSharding === 1 && config.postgresProfile !== undefined)
    throw new PostgresConfigError('The single-node PostgreSQL profile does not model distributed sharding. Disable it before enabling generic partitions.');
  if (config.databaseSharding === 1) {
    const {shardCount, shardCapacity} = config;
    if (typeof shardCount !== 'number' || !Number.isInteger(shardCount) || shardCount < 1 || shardCount > 64 ||
        typeof shardCapacity !== 'number' || !Number.isInteger(shardCapacity) || shardCapacity < 1 || shardCapacity > 512)
      throw new PostgresConfigError('Database sharding needs 1-64 partitions and 1-512 slots per partition.');
  }
  if (
    config.postgresProfile !== undefined &&
    (kind !== 'db' || (config.postgresProfile !== 1 && config.postgresProfile !== 2))
  )
    throw new PostgresConfigError(
      'PostgreSQL profile requires a Database and supported profile revision (1 indexed, 2 scan).',
    );
}

export function postgresServiceProfile(mode: PostgresProfile): ServiceProfile {
  return {
    id: `${POSTGRES_REVISION}/${mode === 1 ? 'indexed' : 'scan'}`,
    revision: '1.0',
    product: 'PostgreSQL heap + B-tree',
    productVersion: '17',
    boundary: 'own-service',
    operations: [
      {
        id: mode === 1 ? 'indexed-key-read' : 'sequential-key-scan',
        class: 'read' as const,
        meanMs: mode === 1 ? 4 : 128,
      },
      { id: 'indexed-key-update', class: 'write' as const, meanMs: 12 },
    ].map((op) => ({
      ...op,
      unit: 'one-component-request',
      requestRatio: '1:1',
      cv: 0,
      cvAssumption: 'deterministic',
      evidence: 'illustrative',
      provenance: {
        source: 'Simulator teaching work units; not vendor timing',
        scenario:
          'Single-key statement teaching work: indexed read 3 B-tree + 1 heap page, scan 128 heap pages, at 1 ms/page; update 8 ms heap/WAL + 4 ms B-tree maintenance. Queue/lock wait is extra. No vendor calibration, MVCC visibility, full transactions, durability or replication.',
      },
    })),
  };
}

/** v1 remains an own-service contract; keyed locking is the explicit profile policy, not a v1 capability. */
export function compilePostgresOperations(
  topology: Topology,
): OperationModel | undefined {
  for (const n of topology.nodes) validatePostgresConfig(n.kind, n.config);
  if (topology.nodes.some(n=>n.config.databaseSharding === 1)) {
    for (const client of topology.nodes.filter(n=>n.kind === 'client')) {
      const read = client.config.readFraction ?? 0.9;
      if (!Number.isFinite(read) || read < 0 || read > 1)
        throw new PostgresConfigError('Keyed Database ingress reads must be a fraction from 0 to 1.');
    }
  }
  const stores = topology.nodes.filter(
    (n) => n.kind === 'db' && n.config.postgresProfile !== undefined,
  );
  if (!stores.length) return undefined;
  const clients = topology.nodes.filter((n) => n.kind === 'client');
  const reads = [...new Set(clients.map((n) => n.config.readFraction ?? 0.9))];
  const mixes = reads.map((read, i) => {
    if (!Number.isFinite(read) || read < 0 || read > 1)
      throw new PostgresConfigError(
        'PostgreSQL ingress reads must be a fraction from 0 to 1.',
      );
    return {
      id: `pg-ingress-${i}`,
      entries: [
        ...(read > 0
          ? [
              {
                sourceOperationId: 'business.read',
                class: 'read' as const,
                weight: read,
              },
            ]
          : []),
        ...(read < 1
          ? [
              {
                sourceOperationId: 'business.write',
                class: 'write' as const,
                weight: 1 - read,
              },
            ]
          : []),
      ],
    };
  });
  const sources = [
    ...new Set(mixes.flatMap((m) => m.entries.map((e) => e.sourceOperationId))),
  ];
  const profiles = [...new Set(stores.map((n) => n.config.postgresProfile!))].map(
    postgresServiceProfile,
  );
  const model: OperationModel = {
    version: 1,
    ingressMixes: mixes,
    serviceProfiles: profiles,
    ingressAssignments: clients.map((n) => ({
      nodeId: n.id,
      mixId: mixes[reads.indexOf(n.config.readFraction ?? 0.9)]!.id,
    })),
    serviceAssignments: stores.map((n) => {
      const profile = postgresServiceProfile(n.config.postgresProfile!);
      return {
        nodeId: n.id,
        profileId: profile.id,
        acceptedClasses: 'both',
        selectors: sources.flatMap((sourceOperationId) =>
          (['read', 'write'] as const).map((incomingClass) => ({
            sourceOperationId,
            incomingClass,
            operationId: profile.operations.find((o) => o.class === incomingClass)!.id,
          })),
        ),
      };
    }),
  };
  const checked = validateOperationModel(model, topology);
  if (!checked.ok) throw new PostgresConfigError(checked.error);
  return checked.model;
}

export interface PostgresAttempt {
  logicalRequestId: number;
  sourceOperationId: string;
  operationId: string;
  /** Zero-based retry index inherited from the engine. */
  attempt: number;
  key: number;
  admittedAtMs: number;
  slotAtMs?: number;
  serviceAtMs?: number;
  finishedAtMs?: number;
  workFinished?: boolean;
  queueWaitMs: number;
  lockWaitMs: number;
  ownServiceMs: number;
  workUnits: number;
}
export interface PostgresOperationStats {
  operationId: string;
  attempts: number;
  admitted: number;
  workFinished: number;
  interrupted: number;
  queueWaitMs: number;
  lockWaitMs: number;
  ownServiceMs: number;
}
export interface PostgresStats {
  profile: ServiceProfile;
  assumptions: string;
  operations: PostgresOperationStats[];
  lockWaiting: number;
  samples: PostgresAttempt[];
  sampleLimit: number;
}
