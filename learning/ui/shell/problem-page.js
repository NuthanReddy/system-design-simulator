// Problem page frame: slim header around the play canvas for one Practice problem.
import { h, ico, problemOf, diffBadge } from './dom.js';
import { mountPlayHost } from './playhost.js';
import { nextProblem } from './home.js';
import { nativePractice } from './simulator-workspace.js';
import { nativeGuideReturn } from './native-guide-context.js';

export function nativeInterviewChoice(problem, query = {}, attempt) {
  return ['Medium', 'Hard'].includes(problem.difficulty) &&
    (query.interview === '1' || (query.interview !== '0' && !!(attempt?.interview || attempt?.interviewState)));
}

export function renderProblem(host, ctx, route) {
  const problem = problemOf(ctx, route.parts[1]);
  if (!problem) {
    host.append(h('div', { class: 'sh-page sh-page--narrow sh-empty' },
      h('h1', { class: 'sh-h1', text: 'Problem not found' }),
      h('p', { class: 'sh-muted', text: 'That problem is not in the bank.' }),
      h('a', { class: 'sh-btn sh-btn--primary', href: '#/practice' }, 'All problems')));
    return {};
  }
  const next = nextProblem(ctx, problem.id);
  const wrap = h('div', { class: 'sh-problem' });
  const nextLink = next && next.id !== problem.id
    ? h('a', { class: 'sh-btn sh-btn--ghost sh-problem-next', href: nativePractice(next.id), title: `Next: ${next.title}` }, h('span', { class: 'sh-hide-sm', text: 'Next problem' }), ico('ui.chevron-right', 18))
    : null;
  const bar = h('div', { class: 'sh-problem-bar' },
    h('a', { class: 'sh-back', href: nativePractice(), 'aria-label': 'Back to all problems' }, ico('ui.chevron-left', 18), h('span', { class: 'sh-hide-sm', text: 'Scenarios' })),
    h('div', { class: 'sh-problem-title' }, h('h1', { class: 'sh-problem-h1', text: problem.title }), h('span', { class: 'sh-problem-like sh-hide-sm', text: problem.like || '' })),
    diffBadge(problem.difficulty), nextLink);
  const saved = ctx.store.get(`native.attempt.practice.${problem.id}.practice`, null);
  const attempt = saved?.version === 1 && saved.mode === 'practice' && saved.caseId === problem.id && saved.seed === 'practice'
    && Array.isArray(saved.graph?.nodes) && saved.problem?.id === problem.id ? saved : null;
  const interview = nativeInterviewChoice(problem, route.query, attempt);
  if (['Medium', 'Hard'].includes(problem.difficulty)) bar.append(h('a', { class: 'sh-btn sh-interview-toggle',
    href: nativePractice(problem.id, { ...route.query, interview: interview ? '0' : '1' }),
    'aria-pressed': String(interview), text: interview ? 'Interview mode on' : 'Interview mode' }));
  const guideReturn = interview && nativeGuideReturn(problem.id, route.query);
  if (guideReturn) bar.append(h('a', { class: 'sh-btn', href: guideReturn, text: 'Return to this scenario guide' }));
  wrap.append(bar); host.append(wrap);
  const play = mountPlayHost(wrap, ctx, { mode: 'practice', problem, seed: 'practice', interview, attempt,
    workspaceQuery: route.query, fixedScenario: true, assessmentPolicy: 'native-goals-v1' });
  function beforeUnload(event) {
    if (play.controller?.saveAttempt() === false) { event.preventDefault(); event.returnValue = ''; }
  }
  window.addEventListener('beforeunload', beforeUnload);
  return {
    get immersive() { return play.isGuidedWorkspace ? play.immersive : true; },
    nav: true,
    keepForExperiment: true,
    beforeLeave: () => play.controller?.saveAttempt() !== false,
    pauseForLeave: () => { play.controller?.pause(); play.controller?.saveAttempt(); },
    title: problem.title,
    destroy() { window.removeEventListener('beforeunload', beforeUnload); play.destroy(); },
    // Exposed for the integrator's test hooks.
    get play() { return play; },
  };
}
