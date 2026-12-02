// One browser-local product bookmark shared by the root and native workspaces.
export const WORKSPACE_BOOKMARK = 'system-design-simulator.workspace.v1';
function rootPath(baseHref) {
  const path = baseHref || globalThis.location?.pathname || '/';
  if (path.includes('/learning/')) return path.slice(0, path.indexOf('/learning/') + 1);
  return path.endsWith('/') ? path : path.slice(0, path.lastIndexOf('/') + 1);
}
function safeHref(href, baseHref) {
  if (typeof href !== 'string' || href.length > 4096 || /^(?:[a-z]+:|\/\/)/i.test(href) || /(?:^|\/)\.\.(?:\/|$)|\\|%(?:2f|5c|2e)/i.test(href.split(/[?#]/)[0])) return null;
  const base = rootPath(baseHref);
  try {
    const url = new URL(href, 'https://local.invalid' + base);
    if (url.origin !== 'https://local.invalid') return null;
    if (url.pathname === base) return url.pathname + url.search + url.hash;
    if (url.pathname !== base + 'learning/' || !/^#\/simulator(?:\/(?:practice|free|designs|daily|beat)(?:\/[a-zA-Z0-9_.%-]+)*)?(?:\?[^#]*)?$/.test(url.hash)) return null;
    return url.pathname + url.search + url.hash;
  } catch { return null; }
}
export function rememberWorkspace(mode, relativeHref) {
  if (!['practice', 'experiment'].includes(mode)) return false;
  const href = safeHref(relativeHref);
  if (!href) return false;
  try {
    localStorage.setItem(WORKSPACE_BOOKMARK, JSON.stringify({ version: 1, mode, href }));
    return true;
  } catch { return false; }
}
export function workspaceLinks(baseHref) {
  const base = rootPath(baseHref);
  const practice = base + '?paused=1&workspace=practice&collection=challenges';
  // Global Simulator and generic Experiment are always the primary workspace.
  // Native bookmarks and preset-bearing URLs must not reinstall a graph here.
  const primary = base + '?paused=1&workspace=resume';
  return { learn: base + '?workspace=learn', simulator: primary, practice, experiment: primary,
    designs: base + 'learning/#/simulator/designs' };
}
