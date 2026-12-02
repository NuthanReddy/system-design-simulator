import { isTopology } from '../clipboard';
import { runInputKey } from '../sim/measured-run';
import type { Topology } from '../sim/types';

export const PRIMARY_POLICY_VERSION = 2;
export interface PrimaryCompletion {
  version: 1;
  policyVersion: number;
  inputKey: string;
  outcome: string;
  taskCount: number;
}
const PREFIX = 'breakscale.primary-exercise.v1.';
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export function primaryCompletionMatches(
  topology: Topology,
  completion: PrimaryCompletion,
): boolean {
  try {
    const inputs = object(JSON.parse(completion.inputKey));
    return (
      typeof inputs.seed === 'number' &&
      Number.isFinite(inputs.seed) &&
      runInputKey(topology, inputs.seed, 10) === completion.inputKey
    );
  } catch {
    return false;
  }
}

export function readPrimaryLessonCompletion(
  lesson: string,
  step: number,
  storage: Pick<Storage, 'getItem'> = localStorage,
): PrimaryCompletion | null {
  try {
    const identity = `lesson:${lesson}:${step}`;
    const active = object(JSON.parse(storage.getItem(PREFIX + 'active') || '{}'));
    const id = active[identity];
    if (typeof id !== 'string') return null;
    const attempt = object(JSON.parse(storage.getItem(PREFIX + id) || 'null'));
    const completion = object(attempt.completion),
      evidence = object(attempt.evidence);
    if (
      attempt.identity !== identity ||
      attempt.id !== id ||
      attempt.policyVersion !== PRIMARY_POLICY_VERSION ||
      completion.version !== 1 ||
      completion.policyVersion !== PRIMARY_POLICY_VERSION ||
      typeof completion.inputKey !== 'string' ||
      completion.inputKey !== evidence.runInputKey ||
      typeof completion.outcome !== 'string' ||
      typeof completion.taskCount !== 'number' ||
      !Number.isInteger(completion.taskCount) ||
      completion.taskCount < 2 ||
      attempt.step !== completion.taskCount ||
      typeof evidence.startMs !== 'number' ||
      typeof evidence.endMs !== 'number' ||
      !Number.isFinite(evidence.startMs) ||
      !Number.isFinite(evidence.endMs) ||
      evidence.endMs - evidence.startMs < 10_000 ||
      typeof evidence.completed !== 'number' ||
      !Number.isFinite(evidence.completed) ||
      evidence.completed <= 0
    )
      return null;
    const result: PrimaryCompletion = {
      version: 1,
      policyVersion: PRIMARY_POLICY_VERSION,
      inputKey: completion.inputKey,
      outcome: completion.outcome,
      taskCount: completion.taskCount,
    };
    return isTopology(attempt.topology) &&
      primaryCompletionMatches(attempt.topology, result)
      ? result
      : null;
  } catch {
    return null;
  }
}

export function primaryReadingCompleted(lesson: string): boolean {
  try {
    return (
      localStorage.getItem(`breakscale.primary-reading.v1.${lesson}`) === 'completed'
    );
  } catch {
    return false;
  }
}
export function savePrimaryReadingCompletion(lesson: string): boolean {
  try {
    localStorage.setItem(`breakscale.primary-reading.v1.${lesson}`, 'completed');
    return true;
  } catch {
    return false;
  }
}
