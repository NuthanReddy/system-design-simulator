import { h } from './util.js';
import { operationEvidence, operationShare } from '../shell/native-designs.js';

export function renderOrganizedDebrief(host, { result, problem, catalog, retainedResult, retainedOnly = false, onInspect, onRetry, onExperiment, onExamples }) {
  const assessment = result.organizedAssessment;
  const label = { met: 'Current goals met', missed: 'Some current goals missed', inconclusive: 'Current evidence is inconclusive' };
  const checks = h('ul', { class: 'organized-goals' });
  const names = { availability: 'Availability', latency: 'Interactive latency', safety: 'Data safety, promises and required proofs' };
  for (const [key, value] of Object.entries(assessment.checks)) checks.append(h('li', {},
    h('strong', { text: names[key] }), `: ${value === null ? 'Unavailable / not demonstrated' : value ? 'Met in this model' : 'Missed in this model'}`));
  const operations = h('ul');
  for (const [id, share] of Object.entries(problem.requirements.mix || {}).filter(([, value]) => value > 0)) {
    const type = catalog.requestById.get(id);
    operations.append(h('li', { text: `${type?.name || id} · ${operationShare(share)}. ${operationEvidence(type, result.slo?.latency?.byType?.[id])}` }));
  }
  const action = (text, onClick) => h('button', { type: 'button', class: 'pl-btn', onClick }, text);
  const observations = h('section', {}, h('h2', { text: 'Observed capacity' }));
  for (const node of (result.nodes || []).filter(node => node.minutesOverloaded > 0)) {
    const name = catalog.elementById?.get(node.type)?.name || node.type;
    observations.append(h('p', { text: `${name} · ${node.minutesOverloaded} simulated minutes above capacity in this run. More available capacity is a hypothesis to test, not a guaranteed repair.` }));
    if (onInspect) observations.append(action(`Inspect ${name}`, () => onInspect(node.id)));
  }
  if (!observations.querySelector('p')) observations.append(h('p', { text: 'No above-capacity component interval was recorded. This alone does not establish that other goals were met.' }));
  const timeline = h('details', {}, h('summary', { text: 'Observed workload and event timeline' }));
  const rows = h('tbody');
  for (const hour of result.timeline || []) rows.append(h('tr', {},
    ...[`${hour.hour}:00`, hour.offeredRps, hour.successRps, hour.failRps].map(text => h('td', { text: String(text) }))));
  timeline.append(h('p', { text: 'Hourly average request rates from this completed native run, rounded to requests/s; these are observations, not the demand preview.' }),
    h('table', {}, h('thead', {}, h('tr', {}, ...['Hour', 'Offered/s', 'Successful/s', 'Failed/s'].map(text => h('th', { scope: 'col', text })))), rows));
  for (const event of result.events || []) timeline.append(h('p', { text: `${event.name || event.id} · ${Math.round(event.atMs / 60000)} simulated minutes after start` }));
  const retained = retainedResult ? h('details', {},
    h('summary', { text: 'Earlier retained run' }), h('p', { text: `${(retainedResult.slo?.availability?.actual * 100 || 0).toFixed(2)}% of offered requests served in the earlier run. Its evidence is not replaced by current graph edits.` })) : null;
  host.replaceChildren(h('article', { class: 'pl-debrief organized-debrief' },
    h('h1', { text: 'Evaluate' }), h('h2', { text: 'Summary & recommendations' }),
    h('p', { text: label[assessment.verdict] }),
    retainedOnly ? h('p', { text: 'Retained completed run. Newer graph edits have not been simulated; this is not a result for the edited design.' }) : null,
    h('p', { class: 'organized-policy', text: `Assessment policy ${assessment.policyVersion}: availability, latency and safety goals only. Financial goals are excluded. No legacy 1,000-point score, stars or old challenge-history result is recorded.` }),
    h('p', { text: `${problem.title} · ${(result.slo?.availability?.actual * 100 || 0).toFixed(2)}% of offered requests served successfully in this run.` }),
    checks, observations, timeline, retained, h('h2', { text: 'Per-operation evidence' }), operations,
    h('p', { text: 'These are native teaching-model checks, not proof of production durability, end-to-end business correctness or real-time retention. Missing served-success latency samples are unavailable, never a zero-millisecond pass.' }),
    h('div', { class: 'organized-actions' }, action(retainedOnly ? 'Return to Design' : 'Design another run · keep result', onRetry), action('Open a personal copy of this native-only graph', onExperiment), action('Examples', onExamples))));
}
