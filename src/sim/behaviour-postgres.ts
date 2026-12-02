import type { BehaviourCtx, NodeStateLike, ReqLike } from './engine-types';
import type { AdmitAction } from './behaviour';
import type { NodeStats } from './types';
import type { ServiceProfile } from './operation-model';
import {
  POSTGRES_ASSUMPTIONS,
  postgresServiceProfile,
  type PostgresAttempt,
  type PostgresOperationStats,
} from './postgres-profile';

interface Pending {
  req: ReqLike;
  evidence: PostgresAttempt;
  totals: PostgresOperationStats;
  meanMs: number;
}
interface PgState {
  busy: number;
  queue: Pending[];
  queueHead: number;
  profile: ServiceProfile;
  locks: Map<number, Pending[]>;
  totals: PostgresOperationStats[];
  samples: PostgresAttempt[];
}
const SAMPLE_LIMIT = 128;
const memory = (state: NodeStateLike) => state.ext as PgState;
export function initPostgres(state: NodeStateLike): PgState {
  return {
    busy: 0,
    queue: [],
    queueHead: 0,
    profile: postgresServiceProfile(state.config.postgresProfile!),
    locks: new Map(),
    samples: [],
    totals: postgresServiceProfile(state.config.postgresProfile!).operations.map(
      (o) => ({
        operationId: o.id,
        attempts: 0,
        admitted: 0,
        workFinished: 0,
        interrupted: 0,
        queueWaitMs: 0,
        lockWaitMs: 0,
        ownServiceMs: 0,
      }),
    ),
  };
}
function startOwnWork(ctx: BehaviourCtx, state: NodeStateLike, pending: Pending): void {
  const { req, evidence, totals } = pending;
  evidence.serviceAtMs = ctx.now;
  evidence.lockWaitMs = ctx.now - evidence.slotAtMs!;
  totals.lockWaitMs += evidence.lockWaitMs;
  ctx.countCustom(state, 'lockWaitMs', evidence.lockWaitMs);
  ctx.serveWithin(
    state,
    req,
    (nextCtx, nextState) => finish(nextCtx, nextState, pending),
    pending.meanMs,
  );
}
function grantSlot(ctx: BehaviourCtx, state: NodeStateLike, pending: Pending): void {
  const ext = memory(state);
  ext.busy++;
  pending.evidence.slotAtMs = ctx.now;
  pending.evidence.queueWaitMs = ctx.now - pending.evidence.admittedAtMs;
  pending.totals.queueWaitMs += pending.evidence.queueWaitMs;
  if (pending.req.isWrite) {
    const owners = ext.locks.get(pending.req.key);
    if (owners) {
      owners.push(pending);
      return;
    }
    ext.locks.set(pending.req.key, [pending]);
  }
  startOwnWork(ctx, state, pending);
}
function finish(ctx: BehaviourCtx, state: NodeStateLike, pending: Pending): void {
  const ext = memory(state);
  pending.evidence.finishedAtMs = ctx.now;
  pending.evidence.ownServiceMs = ctx.now - pending.evidence.serviceAtMs!;
  pending.evidence.workFinished =
    pending.evidence.ownServiceMs + 1e-8 >=
    (pending.req.ownMs ?? pending.evidence.workUnits);
  if (pending.evidence.workFinished) pending.totals.workFinished++;
  else pending.totals.interrupted++;
  pending.totals.ownServiceMs += pending.evidence.ownServiceMs;
  ext.busy--;
  if (pending.req.isWrite) {
    const owners = ext.locks.get(pending.req.key)!;
    owners.shift();
    if (owners.length) startOwnWork(ctx, state, owners[0]!);
    else ext.locks.delete(pending.req.key);
  }
  while (ext.busy < ctx.effectiveCapacity(state) && ext.queueHead < ext.queue.length)
    grantSlot(ctx, state, ext.queue[ext.queueHead++]!);
  if (ext.queueHead > 1024 && ext.queueHead * 2 >= ext.queue.length) {
    ext.queue = ext.queue.slice(ext.queueHead);
    ext.queueHead = 0;
  }
}
export function admitPostgres(
  ctx: BehaviourCtx,
  state: NodeStateLike,
  req: ReqLike,
): AdmitAction {
  const ext = memory(state);
  const totals = ext.totals[req.isWrite ? 1 : 0]!;
  const operation = ext.profile.operations[req.isWrite ? 1 : 0]!;
  if (operation.meanMs === null)
    throw new Error('PostgreSQL own-service operation has no defined teaching time.');
  totals.attempts++;
  ctx.countCustom(state, req.isWrite ? 'write' : 'read', 1);
  if (
    ext.busy >= ctx.effectiveCapacity(state) &&
    ext.queue.length - ext.queueHead >= ctx.effectiveQueueLimit(state)
  )
    return 'shed';
  totals.admitted++;
  const evidence: PostgresAttempt = {
    logicalRequestId: req.rid ?? 0,
    sourceOperationId: req.sourceOperationId ?? 'background-unclassified',
    operationId: totals.operationId,
    attempt: req.attempt,
    key: req.key,
    admittedAtMs: ctx.now,
    queueWaitMs: 0,
    lockWaitMs: 0,
    ownServiceMs: 0,
    workUnits: operation.meanMs,
  };
  if (ext.samples.length < SAMPLE_LIMIT) ext.samples.push(evidence);
  const pending = { req, evidence, totals, meanMs: operation.meanMs };
  if (ext.busy < ctx.effectiveCapacity(state)) grantSlot(ctx, state, pending);
  else ext.queue.push(pending);
  return 'handled';
}
export function discardPostgres(ctx: BehaviourCtx, state: NodeStateLike): void {
  const ext = memory(state);
  const waiting = [
    ...ext.queue.slice(ext.queueHead),
    ...[...ext.locks.values()].flatMap((list) => list.slice(1)),
  ];
  ext.queue = [];
  ext.queueHead = 0;
  ext.locks.clear();
  for (const p of waiting) ctx.fail(p.req, 'no-route', 0);
}
export function decoratePostgres(
  ctx: BehaviourCtx,
  state: NodeStateLike,
  stats: NodeStats,
): void {
  const ext = memory(state);
  const locked = [...ext.locks.values()].reduce(
    (sum, list) => sum + list.length - 1,
    0,
  );
  stats.inFlight = ext.busy;
  stats.queued = ext.queue.length - ext.queueHead;
  stats.readRate = ctx.counterRate(state, 'read');
  stats.writeRate = ctx.counterRate(state, 'write');
  stats.lockWaitMs =
    stats.writeRate > 0 ? ctx.counterRate(state, 'lockWaitMs') / stats.writeRate : 0;
  stats.postgres = {
    profile: postgresServiceProfile(state.config.postgresProfile!),
    assumptions: POSTGRES_ASSUMPTIONS,
    operations: ext.totals.map((t) => ({ ...t })),
    lockWaiting: locked,
    samples: ext.samples.map((s) => ({ ...s })),
    sampleLimit: SAMPLE_LIMIT,
  };
}
export function postgresLoad(ctx: BehaviourCtx, state: NodeStateLike): number {
  const ext = memory(state);
  return (
    (ext.busy + ext.queue.length - ext.queueHead) /
    Math.max(1, ctx.effectiveCapacity(state))
  );
}
