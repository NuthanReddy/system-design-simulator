/** Authored simulated demand, never a real-network request limit. */
export const MAX_OFFERED_RPS = 1_000_000;
export const MAX_RECORDED_LATENCIES = 100000;
export const MAX_BUCKET_LATENCIES = 10000;

/** Global baseline is divided among clients, not repeated on every client. */
export function allocateOfferedRps(
  totalRps: number,
  clients: readonly { id: string; weight: number }[],
): { id: string; rps: number }[] {
  if (
    !Number.isFinite(totalRps) ||
    totalRps < 0 ||
    totalRps > MAX_OFFERED_RPS ||
    clients.length === 0 ||
    clients.length > 256 ||
    new Set(clients.map((client) => client.id)).size !== clients.length ||
    clients.some(
      (client) => !client.id || !Number.isFinite(client.weight) || client.weight < 0,
    )
  )
    throw new Error('Invalid aggregate simulated offered rate or client weights.');
  const maximum = Math.max(...clients.map((client) => client.weight));
  const weights = clients.map((client) => (maximum > 0 ? client.weight / maximum : 1));
  const weight = weights.reduce((sum, value) => sum + value, 0);
  const lastPositive = weights.findLastIndex((value) => value > 0);
  let assigned = 0;
  return clients.map((client, index) => {
    const remaining = Math.max(0, totalRps - assigned);
    const rps =
      index === lastPositive
        ? remaining
        : Math.min(remaining, totalRps * (weights[index] / weight));
    assigned += rps;
    return { id: client.id, rps };
  });
}

export interface AdvanceProgress {
  fromMs: number;
  toMs: number;
  requestedDeltaMs: number;
  /** Requested delta after the existing 100 ms per-call clamp. */
  boundedDeltaMs: number;
  advancedMs: number;
  eventsProcessed: number;
  eventBudget: number;
  status: 'complete' | 'event-budget' | 'memory-pressure' | 'invalid-delta';
  pendingEvents: number;
  liveRequests: number;
  pendingAtCurrentTime: boolean;
}

export interface SimulationRuntimeStatus {
  lastAdvance: AdvanceProgress | null;
  eventBudgetYields: number;
  memoryPressureStops: number;
  /** Generated inside an oversized synchronous batch but not modeled past memory protection. */
  unmodeledOffered: number;
  /** Historical memory pressure makes a retained assessment incomplete. */
  modelLimited: boolean;
}
