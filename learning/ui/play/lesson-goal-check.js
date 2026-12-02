import { replicaReadsActive } from './lesson-replica.js';

const reach = (graph, from) => {
  const seen = new Set([from]),
    queue = [from];
  while (queue.length) {
    const node = queue.pop();
    for (const edge of graph.edges)
      if (edge.from === node && !seen.has(edge.to)) {
        seen.add(edge.to);
        queue.push(edge.to);
      }
  }
  return seen;
};

// The lesson engine's live goal rules, separated from canvas/DOM presentation.
export function checkLessonGoal({
  sim,
  catalog,
  lessonId,
  ledger,
  goal,
  state = sim.state(),
}) {
  const problem = sim.problem;
  if (!goal)
    return {
      passed: false,
      reason: 'This exercise has no automatic goal.',
      value: undefined,
    };
  if (ledger.observationClock === state.clockMs && ledger.outcome)
    return ledger.outcome;
  ledger.observationClock = state.clockMs;
  const record = (outcome) => {
    ledger.outcome = outcome;
    return outcome;
  };
  if (ledger.passed)
    return { passed: true, value: ledger.value, reason: 'Goal reached in this run.' };
  const graph = sim.getGraph(),
    offered = state.traffic?.offeredRps || 0;
  const last = ledger.lastClock || 0;
  ledger.lastClock = state.clockMs || 0;
  const waiting = (reason) => {
    ledger.holdMs = 0;
    return record({ passed: false, reason, value: undefined });
  };
  if (!(state.clockMs > 0 && offered > 0 && state.traffic?.successRps > 0))
    return waiting('Waiting for served traffic.');
  const events = state.events || [],
    active = events.find((event) => event.active);
  const from = active
    ? active.atMs + Math.min(300000, Math.max(0, (active.endMs - active.atMs) / 2))
    : 0;
  const node =
    state.nodes?.find((node) => node.id === goal.node) ||
    state.nodes?.find((node) => node.type === goal.node);
  let value;
  switch (goal.metric) {
    case 'availability':
      value = (state.traffic.successRps || 0) / offered;
      break;
    case 'p99':
      value = state.slo?.latency?.p99Ms;
      break;
    case 'cost':
      value = state.cost?.perMonth;
      break;
    case 'util':
      value = node?.util;
      break;
    case 'errors': {
      const stale = state.slo?.safety?.staleReads || 0;
      value =
        (state.traffic.failRps || 0) / offered +
        (problem.requirements?.readYourWrites && stale > (ledger.staleSeen ?? stale)
          ? 1
          : 0);
      ledger.staleSeen = stale;
      break;
    }
    case 'duplicates': {
      const total = state.slo?.safety?.duplicates || 0;
      value = Math.max(0, total - (ledger.dupSeen ?? total));
      ledger.dupSeen = total;
      break;
    }
    case 'compliance': {
      const need = problem.requirements?.compliance?.length || 0;
      value = need
        ? Math.max(0, need - (state.slo?.safety?.complianceFailed?.length || 0)) / need
        : 1;
      break;
    }
    case 'hitRate': {
      if (!node) break;
      if (node.hitRate != null) {
        value = node.hitRate;
        break;
      }
      const flows = sim.flows(),
        index = flows.nodeIds.indexOf(node.id),
        types = flows.typeIds.length;
      let hits = 0,
        incoming = 0;
      for (let type = 0; type < types; type++)
        hits += flows.nodeHitRps[index * types + type];
      flows.edgeIds.forEach((edge, edgeIndex) => {
        if (edge.endsWith('>' + node.id))
          for (let type = 0; type < types; type++)
            incoming += flows.edgeRps[edgeIndex * types + type];
      });
      value = incoming > 0 ? hits / incoming : 0;
      break;
    }
  }
  ledger.value = value;
  if (problem.events?.length && !events.some((event) => event.active || event.done))
    return waiting(
      'Waiting for the authored event; calm traffic does not pass this check.',
    );
  if (problem.events?.length && active && state.clockMs < from)
    return waiting('The authored event is still building up.');
  if (lessonId === 'replication-lag' && !replicaReadsActive(graph, sim.flows()))
    return waiting('Read traffic must actually reach the replica.');
  const queues = graph.nodes.filter((node) => node.type === 'queue');
  if (
    goal.drain &&
    !queues.every((queue) =>
      graph.nodes.some(
        (node) => node.type === 'worker-pool' && reach(graph, queue.id).has(node.id),
      ),
    )
  ) {
    return waiting('Connect workers after every queue.');
  }
  if (
    goal.drain &&
    state.nodes.reduce((sum, node) => sum + (node.queueDepth || 0), 0) / offered > 600
  )
    return waiting('The backlog exceeds ten minutes of arrivals.');
  if (goal.between) {
    const between = goal.between,
      types = between.types || [between.type];
    const froms = graph.nodes.filter(
      (node) => node.id === between.from || node.type === between.from,
    );
    const tos = graph.nodes.filter(
      (node) => node.id === between.to || node.type === between.to,
    );
    const placed = graph.nodes.some(
      (node) =>
        types.includes(node.type) &&
        froms.some((from) => reach(graph, from.id).has(node.id)) &&
        tos.some((to) => reach(graph, node.id).has(to.id)),
    );
    if (!placed)
      return waiting(between.note || 'Place the component on the requested path.');
  }
  const peak = sim.estimate();
  if (
    goal.maxUtil != null &&
    !state.nodes
      .filter((node) => node.type === 'vm-fleet')
      .every(
        (node) =>
          node.util <= goal.maxUtil &&
          peak.nodes?.find((peak) => peak.id === node.id)?.util <= goal.maxUtil,
      )
  ) {
    return waiting(
      'Leave the requested spare capacity at peak, not just at the current load.',
    );
  }
  if (
    goal.maxTtlSec != null &&
    !graph.nodes
      .filter(
        (node) =>
          node.type === 'cache' &&
          state.nodes.some((live) => live.id === node.id && live.incomingRps > 0),
      )
      .every(
        (node) =>
          (node.knobs?.ttlSec ?? catalog.knobs.ttlSec.default) <= goal.maxTtlSec,
      )
  )
    return waiting('The active cache TTL exceeds the freshness requirement.');
  const ok =
    value != null &&
    {
      '<=': value <= goal.value,
      '>=': value >= goal.value,
      '<': value < goal.value,
      '>': value > goal.value,
      '==': value === goal.value,
    }[goal.op];
  ledger.holdMs = ok
    ? (ledger.holdMs || 0) + Math.max(0, state.clockMs - Math.max(last, from))
    : 0;
  ledger.passed = !!ok && ledger.holdMs >= (goal.holdSec || 0) * 1000;
  return record({
    passed: ledger.passed,
    value,
    reason: ledger.passed
      ? 'Goal reached in this run.'
      : ok
        ? `Holding: ${Math.floor(ledger.holdMs / 1000)} / ${goal.holdSec || 0} simulated seconds.`
        : `Measured ${goal.metric}: ${value ?? 'not available'}; target ${goal.op} ${goal.value}.`,
  });
}
