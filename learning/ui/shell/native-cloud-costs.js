import { estimateCloudCosts } from '../../../src/content/cloudCosts.ts';

// Loaded only after explicit billing assumptions; the release bundler handles TS.
export function quoteAuthoredHosts({ authored, scope, input }) {
  if (authored !== true || typeof scope !== 'string' || !scope.trim()) {
    throw new Error('Explicitly author the physical billable host scope before requesting a quote.');
  }
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Number.isSafeInteger(input.instances) || input.instances < 0 ||
      ['instanceHoursPerMonth', 'diskGiBPerInstance', 'budgetUsd'].some(key => !Number.isFinite(input[key]) || input[key] < 0)) {
    throw new Error('Supply authored safe-integer VM hosts, monthly hours, disk GiB per host and a USD budget. No graph or traffic defaults are inferred.');
  }
  return estimateCloudCosts(input);
}
