export const NATIVE_GOALS_POLICY = 'native-goals-v1';

export function assessNativeGoals(result) {
  const checks = Object.fromEntries(['availability', 'latency', 'safety'].map(key => [key,
    typeof result?.checks?.[key] === 'boolean' ? result.checks[key] : null]));
  if (!(result?.slo?.availability?.actual > 0)) checks.latency = null;
  const verdict = Object.values(checks).some(value => value === false) ? 'missed'
    : Object.values(checks).some(value => value === null) ? 'inconclusive' : 'met';
  return { policyVersion: NATIVE_GOALS_POLICY, checks, verdict, excluded: ['cost'], legacyScoreRecorded: false };
}

export function recordNativeAssessment(store, mode, caseId, seed, assessment) {
  const key = `${mode}:${caseId}:${seed}`, previous = store.get('native.assessments.v1', {}) || {};
  const record = previous[key] || {};
  return store.set('native.assessments.v1', { ...previous,
    [key]: { attempts: (record.attempts || 0) + 1, last: { ...assessment, at: Date.now() } } }) !== false;
}
