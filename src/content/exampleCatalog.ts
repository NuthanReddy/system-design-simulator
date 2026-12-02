import { PRESETS, type Preset } from '../sim/presets';
import { examplePlaybackName } from '../sim/retired-components';
import { USE_CASE_DESIGNS } from './useCaseDesigns';

// These choices change the workload path, failure handling or consistency
// behavior, rather than offering a second picture of the same system.
const families = [
  {
    ids: ['single-server', 'load-balanced', 'read-replicas', 'sharded-database'],
    question:
      'Compare app scaling, read replicas and partitioning. More app servers still share the original database bottleneck.',
  },
  {
    ids: ['cache-aside', 'cache-policies', 'cdn-origin'],
    question:
      'Compare probabilistic cache hits, per-key freshness/write policies and origin bypass.',
  },
  {
    ids: ['retry-storm', 'rate-limited-api', 'circuit-breaker'],
    question:
      'Compare retries that amplify overload, admission that refuses excess work and a breaker that stops calling a failed dependency.',
  },
  {
    ids: ['discord', 'whatsapp'],
    question:
      'Compare live socket fan-out with store-and-forward delivery. Watch connection occupancy and offline queue depth, not only errors.',
  },
  {
    ids: ['checkout', 'stripe'],
    question:
      'Compare duplicated payment effects with idempotent refusal during dependency failures.',
  },
  {
    ids: ['network-geography', 'multi-region'],
    question:
      'Compare per-link propagation/loss with region failover delay and standby capacity.',
  },
];

export function eventExampleVariants(preset: Preset, presets: readonly Preset[]) {
  const family = families.find((entry) => entry.ids.includes(preset.id));
  return {
    question: family?.question ?? '',
    choices: family
      ? family.ids.flatMap((id) => {
          const choice = presets.find((entry) => entry.id === id);
          return choice ? [choice] : [];
        })
      : [preset],
  };
}

export function workedReferenceForPreset(id: string) {
  return USE_CASE_DESIGNS.find((entry) => entry.sourcePresetId === id);
}

export const DISTINCT_EVENT_EXAMPLES = USE_CASE_DESIGNS.filter(
  (entry) => !entry.sourcePresetId,
);

export function rootExampleEntries() {
  return [
    ...PRESETS.map((preset) => ({
      id: `event:${preset.id}`,
      title: examplePlaybackName(preset),
      problem: preset.description,
      variants: eventExampleVariants(preset, PRESETS).choices.map((choice) => ({
        id: choice.id,
        name: examplePlaybackName(choice),
      })),
      runtime: 'event' as const,
      protectedSolution: false,
      limitations:
        'Event engine: request-level traffic, faults and diagnostics. Selection opens Examples without replacing or running your canvas.',
    })),
    ...DISTINCT_EVENT_EXAMPLES.map((entry) => ({
      id: `event:${entry.id}`,
      title: entry.title,
      problem: entry.problem,
      variants: [{ id: entry.id, name: entry.keyChoice }],
      runtime: 'event' as const,
      protectedSolution: true,
      limitations: entry.modelLimitations.join(' '),
    })),
  ];
}

/** Picker preselection, not ?example= which installs a topology on load. */
export function rootExampleHref(id: string, variantId?: string, baseHref = '/') {
  const entry = rootExampleEntries().find((candidate) => candidate.id === id);
  if (!entry) return null;
  if (variantId && !entry.variants.some((variant) => variant.id === variantId))
    return null;
  const key = id.slice('event:'.length);
  const query = new URLSearchParams({ paused: '1', view: 'examples' });
  query.set(PRESETS.some((preset) => preset.id === key) ? 'starter' : 'case', key);
  if (variantId) query.set('variant', variantId);
  return `${baseHref}?${query}`;
}
