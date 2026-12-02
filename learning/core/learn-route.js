export function integratedLearnTarget(href) {
  const url = new URL(href),
    boundary = url.pathname.indexOf('/learning/');
  if (boundary < 0) return null;
  const route = /^#\/?(learn|intro|practice|simulator\/practice|challenge|beat|drill)(?:\/([^?#]*))?(?:\?(.*))?$/.exec(url.hash);
  const reading = /\/learning\/(learn|practice)\/([^/]+)\/(?:index\.html)?$/.exec(url.pathname);
  if (!route && !reading) return null;
  const query = new URLSearchParams(route?.[3] || url.search);
  const target = new URL(url.pathname.slice(0, boundary + 1), url.origin);
  target.searchParams.set('workspace', 'learn');
  const kind = route?.[1] || reading?.[1];
  if (!['learn', 'intro'].includes(kind)) {
    const contentKind = ['challenge', 'beat'].includes(kind) ? 'daily' : kind === 'drill' ? 'diagnostic' : 'practice';
    target.searchParams.set('collection', 'challenges');
    target.searchParams.set('kind', contentKind);
    let selected = route?.[2]?.replace(/\/$/, '') || reading?.[2] ||
      (contentKind === 'practice' ? query.get('scenario') || query.get('problem') :
        contentKind === 'daily' ? query.get('date') : query.get('lesson'));
    if (selected) {
      try { selected = decodeURIComponent(selected); } catch { /* Root presents an explicit unknown item. */ }
      if (contentKind === 'practice') {
        target.searchParams.set('scenario', selected);
        const attempt = query.get('attempt'), prefix = `native.attempt.practice.${selected}.`;
        if (attempt?.startsWith(prefix) && /^[a-zA-Z0-9._-]{1,128}$/.test(attempt.slice(prefix.length)))
          target.searchParams.set('attempt', attempt);
      } else target.searchParams.set('item', `${contentKind}:${selected}`);
    }
    if (query.get('q')) target.searchParams.set('q', query.get('q'));
    return target.href;
  }
  const opened =
    route?.[1] === 'intro' ? 'intro' : route?.[2]?.replace(/\/$/, '') || reading?.[2];
  const id = opened || query.get('lesson') || query.get('topic');
  if (id) {
    let decoded = id;
    try {
      if (opened) decoded = decodeURIComponent(id);
    } catch {
      /* Preserve malformed ids for an explicit root error. */
    }
    target.searchParams.set(opened ? 'lesson' : 'topic', decoded);
  }
  if (query.get('q')) target.searchParams.set('q', query.get('q'));
  if (opened && /^\d+$/.test(query.get('step') || ''))
    target.searchParams.set('step', String(Number(query.get('step'))));
  return target.href;
}
