import type { NodeKind, SimNode, Topology } from '../sim/types';
import { defaultConfig } from '../sim/presets';
import { isTopology } from '../clipboard';
import { behaviourFor } from '../sim/behaviour';

export const STORAGE_TYPES = [
  ['db', 'Database'],
  ['objectstore', 'Object storage'],
  ['searchindex', 'Search index'],
  ['timeseriesdb', 'Time-series'],
  ['graphdb', 'Graph'],
  ['vectordb', 'Vector'],
  ['coldstorage', 'Cold'],
] as const;
export type StorageKind = (typeof STORAGE_TYPES)[number][0];
export function isStorageKind(kind: NodeKind): kind is StorageKind {
  return STORAGE_TYPES.some(([value]) => value === kind);
}

/** Explicitly requested replacement, never a lossy graph migration. */
export function changeStorageType(
  topology: Topology,
  id: string,
  kind: StorageKind,
): Topology | null {
  const source = topology.nodes.find((node) => node.id === id);
  if (!source || !isStorageKind(source.kind)) return null;
  if (source.kind === kind) return topology;
  // These opt-ins belong only to hosts/queues. Refuse malformed imports rather
  // than silently discarding their policies during a storage conversion.
  if (source.config.hostControls || source.config.deliveryRetry) return null;
  if (
    !behaviourFor(kind).scaleField &&
    topology.edges.some((edge) => {
      if (edge.to !== id) return false;
      const caller = topology.nodes.find((node) => node.id === edge.from);
      return caller?.kind === 'autoscaler';
    })
  )
    return null;
  const node: SimNode = {
    ...source,
    kind,
    config: {
      ...defaultConfig(kind),
      ...Object.fromEntries(
        Object.entries(source.config).filter(([key]) =>
          [
            'placementRegion',
            'placementZone',
            'sameZoneMs',
            'interZoneMs',
            'crossRegionMs',
            'networkJitterMs',
          ].includes(key),
        ),
      ),
    },
  };
  const next = {
    ...topology,
    nodes: topology.nodes.map((value) => (value.id === id ? node : value)),
  };
  return isTopology(next) ? next : null;
}
