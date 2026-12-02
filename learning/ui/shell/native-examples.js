import { nativeDesignIndex, variantId } from './native-designs.js';

export function nativeExampleEntries(problems) {
  return problems.map(problem => ({
    id: `native:${problem.id}`, caseId: problem.id, title: problem.title,
    problem: problem.brief || '', group: problem.group, difficulty: problem.difficulty,
    concepts: problem.concepts || [], runtime: 'native', protectedSolution: true,
    variants: (problem.editorial?.designs || []).map(design => ({ id: variantId(design), name: design.name })),
    limitations: 'Worked architecture blueprint. Worked architectures require explicit spoiler consent and open only a personal Free copy; never replace a guided attempt.',
  }));
}

export async function loadNativeExampleEntries(baseHref = '/') {
  const base = new URL(baseHref, globalThis.location?.href || 'http://localhost/');
  const data = new URL('learning/content/data/', base);
  const get = async relative => {
    const response = await fetch(new URL(relative, data));
    if (!response.ok) throw new Error(`Native Examples could not load (${response.status}).`);
    return response.json();
  };
  const lite = await get('lite.json');
  return nativeExampleEntries(await Promise.all(lite.problems.map(problem => get(`p/${encodeURIComponent(problem.id)}.json`))));
}

export async function nativeExamplesForContent(content) {
  const index = await nativeDesignIndex(content);
  return nativeExampleEntries([...new Map(index.map(entry => [entry.caseId, entry.problem])).values()]);
}

export function nativeExampleHash(entry, variantId = entry.variants?.[0]?.id) {
  return '#/simulator/practice?' + new URLSearchParams({ example: entry.caseId, ...(variantId ? { variant: variantId } : {}) });
}

// Framework-neutral picker: metadata only. onOpen transfers a named selection,
// never a graph or an implicit spoiler acknowledgement.
export function mountNativeExamplePicker(host, options) {
  let entries = options.entries || [], query = options.query || '', selected = options.selectedCase || '';
  let dead = false;
  const chosenVariants = new Map();
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const region = element('section', '', 'native-example-picker');
  region.setAttribute('aria-label', 'Native teaching examples');
  const search = element('input');
  search.type = 'search'; search.value = query; search.placeholder = 'Search native scenarios and variants';
  search.setAttribute('aria-label', 'Search native examples');
  search.hidden = options.hideSearch === true;
  const count = element('p', '', 'workspace-purpose'), list = element('div', '', 'native-example-list');
  region.append(search, count, list); host.append(region);
  function draw() {
    list.replaceChildren();
    const needle = query.trim().toLowerCase();
    const found = entries.filter(entry => `${entry.title} ${entry.problem} ${entry.group || ''} ${(entry.concepts || []).join(' ')} ${entry.variants.map(v => v.name).join(' ')}`.toLowerCase().includes(needle));
    const native = entries[0]?.runtime !== 'event';
    region.setAttribute('aria-label', native ? 'Native teaching examples' : 'Event-engine examples');
    count.textContent = `${entries.length} ${native ? 'native scenarios' : 'event starters'} · ${entries.reduce((sum, entry) => sum + entry.variants.length, 0)} named variants · ${found.length} matches`;
    for (const entry of found) {
      const row = element('details', '', 'native-example-row');
      row.open = (entry.caseId || entry.id) === selected;
      const summary = element('summary', `${entry.title}${entry.difficulty ? ` · ${entry.difficulty}` : ''}`);
      row.append(summary, element('p', entry.problem), element('p', entry.limitations, 'workspace-purpose'));
      const variants = element('select');
      variants.setAttribute('aria-label', `${entry.title} worked variant`);
      const ownStarter = entry.runtime === 'event' ? entry.id.replace(/^event:/, '') : null;
      const requested = chosenVariants.get(entry.id) ||
        ((!options.selectedCase || (entry.caseId || entry.id) === options.selectedCase) ? options.selectedVariant : null);
      const defaultVariant = entry.variants.find(variant => variant.id === requested)?.id
        || entry.variants.find(variant => variant.id === ownStarter)?.id || entry.variants[0]?.id;
      for (const variant of entry.variants) {
        const option = element('option', variant.name); option.value = variant.id;
        option.selected = variant.id === defaultVariant; variants.append(option);
      }
      variants.addEventListener('change', () => chosenVariants.set(entry.id, variants.value));
      const open = element('button', 'Select example', 'workspace-example-open');
      open.type = 'button';
      open.addEventListener('click', () => options.onOpen(entry, variants.value));
      row.append(variants, open); list.append(row);
    }
  }
  search.addEventListener('input', () => { query = search.value; draw(); });
  draw();
  if (!options.entries) loadNativeExampleEntries(options.baseHref).then(result => {
    if (!dead) { entries = result; draw(); }
  }).catch(error => { if (!dead) { count.textContent = error.message; count.setAttribute('role', 'alert'); } });
  return {
    update(next = {}) { query = next.query ?? query; selected = next.selectedCase ?? selected; search.value = query; draw(); },
    destroy() { dead = true; region.remove(); },
  };
}
