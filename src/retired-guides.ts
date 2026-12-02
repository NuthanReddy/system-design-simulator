export function isRetiredGuidePath(pathname: string, base: string): boolean {
  if (!pathname.startsWith(base)) return false;
  const path = pathname.slice(base.length);
  return path === 'learning/guides' || path.startsWith('learning/guides/');
}
