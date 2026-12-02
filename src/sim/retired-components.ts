import type { NodeKind, Topology } from './types';

const RETIRED_NAMES: Partial<Record<NodeKind, string>> = {
  breaker: 'Circuit Breaker',
  ratelimiter: 'Rate Limiter',
  loadshedder: 'Load Shedder',
  bulkhead: 'Bulkhead',
  autoscaler: 'Autoscaler',
  apigateway: 'API Gateway',
  sidecar: 'Sidecar',
  retryqueue: 'Retry Queue',
  region: 'Region Router (legacy failover; placement is not failover)',
  transcoder: 'Transcoder',
  writebehind: 'Write-Behind Cache',
  shard: 'Sharded Store',
};

export function isRetiredComponent(kind: NodeKind): boolean {
  return RETIRED_NAMES[kind] !== undefined;
}

export function retiredComponentNames(topology: Pick<Topology, 'nodes'>): string[] {
  return [
    ...new Set(
      topology.nodes.flatMap((node) => {
        const name = RETIRED_NAMES[node.kind];
        return name ? [name] : [];
      }),
    ),
  ];
}

export function examplePlaybackName(example: {
  name: string;
  topology: Pick<Topology, 'nodes'>;
}): string {
  return retiredComponentNames(example.topology).length
    ? `${example.name} (Legacy playback)`
    : example.name;
}
