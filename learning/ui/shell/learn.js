// Original systems-study workspace: browse first, then enter a named lesson.
import { h, clear, append } from './dom.js';
import { workspaceHash, lessonEntry, lessonStatus, lessonOutline, matchingLessons } from './learn-workspace.js';

export function renderLearn(host, ctx, route = { query: {} }) {
  const lessons = ctx.content.lessons || [];
  let query = route.query.q || '';
  let selected = route.query.lesson || '';
  let browsing = false;
  let focusSelection = false;
  const done = lessons.filter(l => ctx.progress.isLessonDone(l.id)).length;
  const root = h('div', { class: 'study-workspace sh-learn-page' });
  root.append(document.createComment('Original direction: systems-study workspace. Own world: a quiet working desk, not a chapter gallery. Story: find → inspect → enter → return. First viewport: topic navigator beside one named lesson. Form: grouped rows, an open reading preview, restrained blue controls.'));
  const heading = h('header', { class: 'study-heading' },
    h('div', null, h('h1', { text: 'Learn' }), h('p', { text: 'Find a system idea. Read it, work through it, then test your understanding.' })),
    h('p', { class: 'study-total', text: `${done} of ${lessons.length} lessons completed` }));
  const input = h('input', { id: 'study-search', type: 'search', placeholder: 'Try quorum, latency, or retries', value: query, autocomplete: 'off', 'aria-describedby': 'study-count' });
  const clearButton = h('button', { type: 'button', class: 'study-clear', text: 'Clear search', onclick: () => {
    ctx.router.replace(workspaceHash(selected, ''));
    input.focus();
  } });
  const count = h('p', { id: 'study-count', class: 'study-count', role: 'status' });
  const browse = h('button', { type: 'button', class: 'study-browse', 'aria-expanded': 'false', 'aria-controls': 'study-navigator', onclick: () => {
    browsing = !browsing;
    root.dataset.browsing = String(browsing);
    browse.setAttribute('aria-expanded', String(browsing));
    if (browsing) navigator.querySelector('a[aria-current]')?.focus();
  } });
  const tools = h('div', { class: 'study-tools' },
    h('label', { for: 'study-search', text: 'Search all lessons' }),
    h('div', { class: 'study-search-field' }, input, clearButton),
    h('div', { class: 'study-search-meta' }, count, browse));
  const navigator = h('nav', { id: 'study-navigator', class: 'study-navigator', 'aria-label': 'Topics and lessons' });
  const preview = h('section', { id: 'study-preview', class: 'study-preview', 'aria-labelledby': 'study-lesson-title' });
  root.append(heading, tools, h('div', { class: 'study-columns' }, navigator, preview));
  host.append(root);

  function draw(r) {
    query = r.query.q || '';
    const matches = matchingLessons(lessons, query);
    const requested = matches.find(l => l.id === r.query.lesson);
    const chosen = requested || matches.find(l => l.id === selected)
      || matches.find(l => lessonStatus(ctx, l) === 'In progress')
      || matches.find(l => !ctx.progress.isLessonDone(l.id)) || matches[0];
    selected = chosen?.id || '';
    if (input.value !== query) input.value = query;
    clearButton.hidden = !query;
    count.textContent = query ? `${matches.length} of ${lessons.length} lessons match` : `${lessons.length} lessons · any order`;
    browse.textContent = browsing ? 'Hide lesson list' : `Browse ${matches.length} lessons`;
    root.dataset.browsing = String(browsing);
    clear(navigator);
    navigator.append(h('div', { class: 'study-nav-heading' }, h('h2', { text: 'Topics & lessons' }),
      h('a', { class: 'study-preview-jump', href: '#study-preview', onclick: e => { e.preventDefault(); focusPreview(); } }, 'Jump to preview')));
    const tracks = Map.groupBy(matches, l => l.track || 'Lessons');
    for (const [track, items] of tracks) {
      const details = h('details', { class: 'study-track', open: true },
        h('summary', null, h('span', { text: track }), h('span', { class: 'study-track-count', text: String(items.length) })));
      details.append(h('ul', null, items.map(l => h('li', null,
        h('a', { class: 'study-lesson-row', href: workspaceHash(l.id, query), 'aria-current': l.id === selected ? 'true' : null,
          onclick: e => {
            if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            browsing = false;
            focusSelection = !!globalThis.matchMedia?.('(max-width: 760px)').matches;
            browse.setAttribute('aria-expanded', 'false');
            ctx.router.go(workspaceHash(l.id, query));
          } },
        h('span', { class: 'study-row-title', text: l.title }),
        h('span', { class: 'study-row-meta' }, `${l.minutes || 3} min`, h('span', { text: lessonStatus(ctx, l) })))))));
      navigator.append(details);
    }
    clear(preview);
    if (!chosen) {
      navigator.append(h('p', { class: 'study-empty', text: 'No matching lessons. Try a broader term or clear your search.' }));
      preview.append(h('h2', { id: 'study-lesson-title', tabindex: '-1', text: lessons.length ? 'No lessons match your search' : 'Lessons could not be found' }),
        h('p', { text: lessons.length ? 'Try a broader term or clear your search. Search titles, topics, summaries, and lesson steps. No lesson has been started.' : 'Reload this page to try loading the lesson collection again.' }));
      return;
    }
    const status = lessonStatus(ctx, chosen);
    const outline = lessonOutline(chosen);
    const position = ctx.store.get('lessonPositions', {})?.[chosen.id];
    const action = status === 'In progress' ? 'Resume' : status === 'Completed' ? 'Revisit' : 'Start';
    append(preview, [
      h('div', { class: 'study-preview-location' }, h('span', { text: chosen.track || 'Lessons' }), h('span', { class: 'study-status', text: status })),
      h('h2', { id: 'study-lesson-title', tabindex: '-1', text: chosen.title }),
      h('p', { class: 'study-summary', text: chosen.summary || '' }),
      h('dl', { class: 'study-facts' },
        h('div', null, h('dt', { text: 'Time' }), h('dd', { text: `About ${chosen.minutes || 3} minutes` })),
        h('div', null, h('dt', { text: 'Format' }), h('dd', { text: chosen.id === 'intro' ? 'Guided build' : `${outline.length} steps, including takeaway` }))),
      h('a', { class: 'study-enter', href: lessonEntry(chosen, query, status === 'In progress' ? position : 0), text: `${action}: ${chosen.title}` }),
      status === 'In progress' ? h('p', { class: 'study-resume-note', text: chosen.id === 'intro' ? 'The guided build restarts from its beginning.' : `Continue at step ${Number(position) + 1} of ${outline.length}. Progress is saved on this device.` }) : null,
      h('section', { class: 'study-outline', 'aria-labelledby': 'study-outline-title' },
        h('h3', { id: 'study-outline-title', text: 'Inside this lesson' }),
        h('ol', null, outline.map((step, i) => h('li', { 'aria-current': status === 'In progress' && i === position ? 'step' : null },
          h('span', { text: step.title }), h('span', { class: 'study-step-kind', text: step.format }))))),
      h('p', { class: 'study-next-use', text: 'Take lessons in any order. Practice scenarios run in Simulator; opening a lesson does not reveal worked solutions.' })]);
    if (focusSelection) { focusSelection = false; focusPreview(); }
  }
  function focusPreview() {
    preview.querySelector('h2')?.focus({ preventScroll: true });
    preview.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }
  input.addEventListener('input', () => ctx.router.replace(workspaceHash(selected, input.value)));
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape' && input.value) { e.preventDefault(); ctx.router.replace(workspaceHash(selected, '')); }
    if (e.key === 'Enter') { e.preventDefault(); focusPreview(); }
  });
  navigator.addEventListener('keydown', e => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || !e.target.matches('.study-lesson-row')) return;
    const rows = [...navigator.querySelectorAll('details[open] .study-lesson-row')];
    const index = rows.indexOf(e.target);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)));
    e.preventDefault(); rows[next]?.focus();
  });
  draw(route);
  return { title: 'Learn', update: draw };
}
