import { h } from './dom.js';

export function nativeRequirementFacts(problem, catalog) {
  const req = problem.requirements || {};
  const facts = [];
  if (Number.isFinite(req.peakRps)) facts.push(`${req.peakRps.toLocaleString('en-US')} peak req/s`);
  for (const [id, share] of Object.entries(req.mix || {}).filter(([, share]) => share > 0)) {
    const name = problem.id === 'url-shortener' ? { read: 'redirects', write: 'link creations' }[id] : null;
    facts.push(`${+(share * 100).toFixed(4)}% ${name || catalog?.requestById?.get(id)?.name || id}`);
  }
  const goals = [];
  for (const [id, ms] of Object.entries(req.latencyP99Ms || {})) {
    goals.push(`Successful-request p99 ≤ ${ms} ms${id === 'default' ? '' : ` · ${catalog?.requestById?.get(id)?.name || id}`}`);
  }
  if (Number.isFinite(req.availability)) goals.push(`${+(req.availability * 100).toFixed(4)}% success`);
  if (req.dataSafety === 'no-loss') goals.push('No acknowledged-write loss');
  if (req.readYourWrites) goals.push('Read your writes');
  for (const promise of req.compliance || []) goals.push(`Required proof: ${promise}`);
  const assumptions = problem.id === 'url-shortener'
    ? ['Links are immutable: a created short link keeps its destination.']
    : (problem.clarify || []).map(item => item.a).filter(text => text && !/\bbudget\b|\$\s*\d/i.test(text));
  return { facts, goals, assumptions };
}
export function renderNativeRequirements(host, problem, catalog, onDesign) {
  const { facts, goals, assumptions } = nativeRequirementFacts(problem, catalog);
  const list = items => h('ul', {}, items.map(text => h('li', { text })));
  host.replaceChildren(
    h('h2', { text: 'Set requirements' }),
    h('p', { class: 'native-case-brief', text: problem.brief }),
    h('section', { 'aria-label': 'Fixed assumptions' }, h('h3', { text: 'Fixed assumptions' }), list(assumptions)),
    h('div', { class: 'native-requirement-columns' },
      h('section', { 'aria-label': 'Fixed workload' }, h('h3', { text: 'Fixed workload' }), list(facts)),
      h('section', { 'aria-label': 'Measurable goals' }, h('h3', { text: 'Measurable goals' }), list(goals))),
    h('p', { class: 'workspace-purpose', text: 'Practice uses these authored requirements. Design opens your saved graph or the case scaffold; it does not start a simulation.' }),
    h('button', { type: 'button', class: 'sh-btn sh-btn--primary native-design-action', text: 'Design', onclick: onDesign }),
  );
  const rows = (problem.numbers || []).filter(row => !/\bbudget\b|\bcost\b|\$\s*\d/i.test(row.label || ''));
  if (rows.length) host.append(h('details', { class: 'native-inline-calculations' },
    h('summary', { text: 'Optional inline calculations' }), h('ul', {}, rows.map(row => h('li', {
      text: `${row.label}: ${row.value} ${row.unit || ''}${row.how ? ` · ${row.how}` : ''}`,
    })))));
}
