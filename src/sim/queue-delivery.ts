import type { NodeConfig, NodeKind } from './types';

/** Simulator relay/retry mode, not SQS visibility-timeout semantics. */
export interface QueueDeliveryRetry {
  version: 1;
  enabled: boolean;
  config: { retries: number };
}
export function defaultQueueDeliveryRetry(): QueueDeliveryRetry {
  return { version: 1, enabled: false, config: { retries: 3 } };
}
export function parseQueueDeliveryRetry(value: unknown): QueueDeliveryRetry | null {
  const plain = (v: unknown): v is Record<string, unknown> =>
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    (Object.getPrototypeOf(v) === Object.prototype ||
      Object.getPrototypeOf(v) === null) &&
    Reflect.ownKeys(v).every((key) => typeof key === 'string') &&
    Object.values(Object.getOwnPropertyDescriptors(v)).every(
      (d) => 'value' in d && d.enumerable,
    );
  if (!plain(value)) return null;
  const v = value as Record<string, unknown>;
  if (
    v.version !== 1 ||
    typeof v.enabled !== 'boolean' ||
    Object.keys(v).some((key) => !['version', 'enabled', 'config'].includes(key)) ||
    !plain(v.config)
  )
    return null;
  const config = v.config as Record<string, unknown>;
  if (
    Object.keys(config).length !== 1 ||
    !Number.isInteger(config.retries) ||
    (config.retries as number) < 0 ||
    (config.retries as number) > 20
  )
    return null;
  return {
    version: 1,
    enabled: v.enabled,
    config: { retries: config.retries as number },
  };
}
export function queueBehaviourKind(kind: NodeKind, config: NodeConfig): NodeKind {
  return kind === 'queue' && config.deliveryRetry?.enabled ? 'retryqueue' : kind;
}
export function applyQueueDeliveryConfig(
  kind: NodeKind,
  config: NodeConfig,
): NodeConfig {
  if (kind === 'queue' && config.deliveryRetry?.enabled)
    config.retries = config.deliveryRetry.config.retries;
  return config;
}
