export type CatalogDestination = 'learn' | 'practice' | 'examples' | 'designs';
export type PracticeCollection = 'challenges' | 'scenarios' | 'diagnostics';
export type CatalogCollection =
  | 'lessons'
  | 'paths'
  | 'walkthroughs'
  | PracticeCollection;

export function practiceCollection(
  itemId?: string,
  kind?: string,
): PracticeCollection {
  if (kind === 'diagnostic' || itemId?.startsWith('diagnostic:'))
    return 'diagnostics';
  if (
    kind === 'practice' ||
    kind === 'daily' ||
    itemId?.startsWith('practice:') ||
    itemId?.startsWith('daily:')
  )
    return 'scenarios';
  return 'challenges';
}

export function catalogWorkspace(
  collection?: CatalogCollection,
): 'learn' | 'practice' {
  return collection && ['challenges', 'scenarios', 'diagnostics'].includes(collection)
    ? 'practice'
    : 'learn';
}

export function sameDocumentOrigin(href: string | undefined, current: URL): string | null {
  if (!href) return null;
  try {
    const origin = new URL(href, current);
    return origin.origin === current.origin && origin.pathname === current.pathname
      ? origin.href
      : null;
  } catch {
    return null;
  }
}
