// URL and preview helpers keep browse state separate from teaching progress.
import { buildHash } from './dom.js';
import { transferFor } from '../../content/transfers.js';

export const workspaceHash = (lesson, q = '') => buildHash('learn', { q, lesson });
export const lessonEntry = (lesson, q = '', step = 0) => buildHash(
  lesson.id === 'intro' ? 'intro' : `learn/${encodeURIComponent(lesson.id)}`,
  { q, ...(Number.isInteger(step) && step > 0 ? { step } : {}) });
export const lessonStatus = (ctx, lesson) => ctx.progress.isLessonDone(lesson.id) ? 'Completed'
  : Number.isInteger(ctx.store.get('lessonPositions', {})?.[lesson.id]) ? 'In progress' : 'Not started';

const FORMATS = { read: 'Read', figure: 'Interactive figure', demo: 'Live demo', numbers: 'Worked numbers', quiz: 'Check understanding', defend: 'Defend a choice', transfer: 'Apply to a new situation', script: 'Guided build' };
export function lessonOutline(lesson) {
  if (lesson.id === 'intro') return [{ title: 'Build and run your first system', format: 'Guided build' }];
  const transfer = lesson.transfer || transferFor(lesson.id);
  return [...(lesson.steps || []), ...(transfer ? [transfer] : [])].map(step => ({
    title: step.title || ({ numbers: 'Work through the numbers', quiz: 'Check your understanding', defend: 'Defend your choice', transfer: 'Try a new situation' }[step.kind] || 'Work through the idea'),
    format: FORMATS[step.kind] || 'Lesson step',
  })).concat({ title: 'Takeaway and next steps', format: 'Review' });
}

export function matchingLessons(lessons, query) {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return lessons.filter(l => {
    const text = [l.title, l.track, l.summary, ...(l.steps || []).map(s => `${s.title || ''} ${s.text || ''}`)]
      .join(' ').toLocaleLowerCase();
    return words.every(word => text.includes(word));
  });
}

export function rememberLesson(ctx, id, step) {
  const positions = ctx.store.get('lessonPositions', {});
  ctx.store.set('lessonPositions', { ...(positions && typeof positions === 'object' ? positions : {}), [id]: step });
}
