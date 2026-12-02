import { KIND_GROUPS } from './nodeVisuals';
import { isStorageKind } from './storageType';
import { isRetiredComponent } from '../sim/retired-components';

const HOST_OWNED = new Set([
  'ratelimiter',
  'loadshedder',
  'breaker',
  'bulkhead',
  'autoscaler',
  'region',
  'apigateway',
  'sidecar',
  'retryqueue',
]);
/** Creation UI only. Existing designs and their runtime kinds remain untouched. */
export const CREATION_GROUPS = KIND_GROUPS.map((group) => ({
  ...group,
  kinds: group.kinds.filter(
    (kind) => (!isStorageKind(kind) || kind === 'db') && !HOST_OWNED.has(kind) &&
      !isRetiredComponent(kind),
  ),
})).filter((group) => group.kinds.length > 0);
