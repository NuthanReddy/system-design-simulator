export type RunStage = 'goals' | 'run' | 'summary';
export type SavedRunStage = RunStage | 'design';

export const RUN_STAGES: readonly [RunStage, string][] = [
  ['goals', 'Set requirements'],
  ['run', 'Simulate'],
  ['summary', 'Evaluate'],
];

export function normalizeRunStage(
  value: unknown,
  fallback: RunStage = 'run',
): RunStage {
  if (value === 'design') return 'run';
  return value === 'goals' || value === 'run' || value === 'summary' ? value : fallback;
}
