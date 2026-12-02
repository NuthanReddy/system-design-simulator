export interface NativeExampleEntry {
  id: string;
  caseId: string;
  title: string;
  problem: string;
  group: string;
  difficulty: string;
  concepts: string[];
  runtime: 'native';
  protectedSolution: true;
  variants: { id: string; name: string }[];
  limitations: string;
}
export function loadNativeExampleEntries(baseHref?: string): Promise<NativeExampleEntry[]>;
export function nativeExampleHash(entry: NativeExampleEntry, variantId?: string): string;
export function mountNativeExamplePicker(host: HTMLElement, options: {
  baseHref?: string;
  entries?: NativeExampleEntry[];
  query?: string;
  hideSearch?: boolean;
  selectedCase?: string;
  selectedVariant?: string;
  onOpen: (entry: NativeExampleEntry, variantId: string) => void;
}): { update(next?: { query?: string; selectedCase?: string }): void; destroy(): void };
