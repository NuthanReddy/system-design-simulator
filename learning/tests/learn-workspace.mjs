// Original Learn workspace: metadata search, safe navigation, and browse-vs-start.
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { lessons } from '../content/lessons/index.js';
import { renderLearn } from '../ui/shell/learn.js';
import { matchingLessons, lessonEntry, workspaceHash, lessonOutline, rememberLesson, lessonStatus } from '../ui/shell/learn-workspace.js';

const dom = new JSDOM('<main></main>', { url: 'http://localhost/learning/#/learn' });
globalThis.document = dom.window.document;
globalThis.Node = dom.window.Node;
const saved = new Map();
const ctx = {
  content: { lessons },
  progress: { isLessonDone: id => id === 'intro' },
  store: { get: (key, fallback) => saved.get(key) ?? fallback, set: (key, value) => saved.set(key, value) },
};
const host = document.querySelector('main');
let view;
const parse = hash => ({ query: Object.fromEntries(new URLSearchParams(hash.split('?')[1] || '')) });
ctx.router = { go(hash) { this.hash = hash; view.update(parse(hash)); }, replace(hash) { this.hash = hash; view.update(parse(hash)); } };
view = renderLearn(host, ctx, { query: {} });
const quorum = lessons.find(l => l.id === 'copies-quorums');
assert(matchingLessons(lessons, 'ACKNOWLEDGEMENTS').includes(quorum), 'summary terms find a lesson without knowing its track');
assert(matchingLessons(lessons, 'quorum overlap').includes(quorum), 'step text is searchable with multiple terms');
assert.equal(matchingLessons(lessons, 'unfindable-system-idea').length, 0);
assert.equal(matchingLessons(lessons, '  ').length, lessons.length);

const search = document.querySelector('#study-search');
search.value = 'quorum';
search.dispatchEvent(new dom.window.Event('input'));
assert(document.querySelector('#study-count').textContent.includes('lessons match'));
const row = [...document.querySelectorAll('.study-lesson-row')].find(a => a.textContent.includes('Copies and quorums'));
row.click();
assert.equal(document.querySelector('#study-lesson-title').textContent, quorum.title);
assert.equal(document.querySelector('.study-enter').textContent, 'Start: Copies and quorums');
assert.equal(saved.size, 0, 'search, track browsing and previewing never record lesson progress');
assert(!document.querySelector('#study-preview').textContent.includes('null'), 'optional resume note does not leak null into the page');
assert.equal(document.querySelector('.study-enter').getAttribute('href'), '#/learn/copies-quorums?q=quorum');
assert(document.querySelector('.study-outline').textContent.includes('What overlap proves'));
assert.equal(lessonOutline(quorum).filter(s => s.format === 'Live demo').length, 0, 'interactive figures are not advertised as live demos');

rememberLesson(ctx, quorum.id, 2);
view.update(parse(workspaceHash(quorum.id, 'quorum')));
assert.equal(lessonStatus(ctx, quorum), 'In progress');
assert.equal(document.querySelector('.study-enter').textContent, 'Resume: Copies and quorums');
assert(document.querySelector('.study-enter').href.endsWith('q=quorum&step=2'));
view.update({ query: { q: 'unfindable-system-idea', lesson: quorum.id } });
assert.equal(document.querySelector('.study-enter'), null, 'zero matches do not start an unrelated lesson');
assert(document.querySelector('.study-empty').textContent.includes('clear your search'));
document.querySelector('.study-clear').click();
assert.equal(search.value, '');
assert.equal(document.querySelectorAll('.study-lesson-row').length, lessons.length);
assert.equal(document.querySelector('.study-lesson-row').querySelector('.study-row-meta span').textContent, 'Completed');

const hostile = 'quorum & ? # <img src=x onerror=alert(1)> /';
assert.equal(parse(workspaceHash(quorum.id, hostile)).query.q, hostile);
view.update({ query: { q: hostile } });
assert.equal(document.querySelector('img'), null, 'query text is never interpreted as markup');
assert(lessonEntry(lessons.find(l => l.id === 'intro'), hostile).startsWith('#/intro?'));
view.update({ query: { lesson: 'unknown-id', q: 'quorum' } });
assert(document.querySelector('.study-enter').getAttribute('href').startsWith('#/learn/'), 'invalid selections safely fall back to a matching lesson');
const first = document.querySelector('.study-lesson-row');
first.focus();
first.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'End', bubbles: true }));
assert.equal(document.activeElement, [...document.querySelectorAll('.study-lesson-row')].at(-1), 'keyboard movement reaches the final visible match');
console.log('Learn workspace: search, selection, safe URLs, bookmark resume, empty/clear and keyboard checks passed.');
