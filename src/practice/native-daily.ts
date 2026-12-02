import { dailyFor, applyVariant, isDateStr, todayLocal } from '../../learning/compete/daily.js';
import { loadPracticeScenario, readNativeScenarioAttempt } from './scenario-catalog';
const banks = import.meta.glob<{ problems: Record<string, unknown>[] }>(
  '../../learning/content/data/lite.json', { eager: true, import: 'default' });
const bank = banks['../../learning/content/data/lite.json'].problems;
export function nativeDailyFor(date: string) {
  if (!isDateStr(date) || date > todayLocal()) throw new Error('This daily challenge date is unavailable.');
  const daily = dailyFor(date, bank);
  if (!daily.problemId) throw new Error('No authored scenario exists for this daily date.');
  return { ...daily, problemId: daily.problemId };
}
export async function loadNativeDailyScenario(date: string) {
  const daily = nativeDailyFor(date);
  const details = await loadPracticeScenario(daily.problemId);
  const variant = daily.variant;
  return { ...details, date, seed: daily.seed, variant,
    assumptions: [...details.assumptions,
      `Daily ${date}, seed ${daily.seed}: authored event times shift ${variant.shiftMin} minutes; event-effect magnitude ${variant.magnitude}.`,
      ...(variant.extraEventId ? [`Additional native event: ${variant.extraEventId} at ${variant.extraAt}.`] : [])] };
}
export function readNativeDailyAttempt(date: string, attemptId?: string,
  storage?: Pick<Storage, 'getItem' | 'key' | 'length'>) {
  try {
    const daily = nativeDailyFor(date);
    return readNativeScenarioAttempt(daily.problemId, 'challenge', daily.seed, attemptId, storage);
  } catch { return null; }
}
export { applyVariant };
