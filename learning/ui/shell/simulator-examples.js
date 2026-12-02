import { h, clear } from './dom.js';
import { nativeDesignIndex, personalProblem, copyHash } from './native-designs.js';
import { nativeExamplesForContent, mountNativeExamplePicker } from './native-examples.js';
import { createPersonalDesigns } from '../../core/personal-designs.js';
import { nativePractice } from './simulator-workspace.js';
import { workspaceLinks } from './workspace-navigation.js';

export function createSimulatorExamples(ctx, beforeOpen) {
  let picker, rootPicker, dialog, dead = false, generation = 0;
  async function open(selection = {}) {
    if (beforeOpen?.() === false) return;
    if (dialog && !selection.caseId) { dialog.showModal(); return; }
    if (dialog) { picker?.destroy(); rootPicker?.destroy(); dialog.remove(); dialog = null; }
    const mine = ++generation;
    const error = h('p', { role: 'alert', class: 'workspace-mode-error' });
    const close = h('button', { type: 'button', class: 'sh-btn', text: 'Close Examples', onclick: () => dialog.close() });
    const search = h('input', { type: 'search', class: 'sh-input', 'aria-label': 'Search all examples', placeholder: 'Search scenarios, starters and variants' });
    const list = h('div', { class: 'workspace-examples-list' });
    const preview = h('section', { class: 'workspace-example-preview', 'aria-live': 'polite' });
    dialog = h('dialog', { class: 'workspace-examples', 'aria-label': 'Simulator Examples' },
      h('header', {}, h('h2', { text: 'Examples' }), close),
      h('p', { text: 'Choose a named starting point. Native scenarios use the native teaching engine; event starters use the event engine. No automatic conversion or run.' }),
      search, error, h('div', { class: 'workspace-examples-body' }, list, preview));
    document.body.append(dialog); dialog.showModal();
    function select(entry, variantId) {
      clear(preview);
      preview.append(h('h3', { text: entry.title }), h('p', { text: entry.problem }),
        h('p', { class: 'workspace-purpose', text: entry.limitations }));
      const guided = h('button', { type: 'button', class: 'sh-btn sh-btn--primary', text: `Start guided scenario: ${entry.title}`,
        onclick: () => { dialog.close(); ctx.router.go(nativePractice(entry.caseId)); } });
      const acknowledge = h('input', { type: 'checkbox', 'aria-label': 'Reveal this worked solution in a separate personal Free copy' });
      const copy = h('button', { type: 'button', class: 'sh-btn', disabled: true, text: 'Open native worked example as a personal copy',
        onclick: async () => {
          if (!acknowledge.checked || beforeOpen?.() === false) return;
          try {
            const index = await nativeDesignIndex(ctx.content);
            const chosen = index.find(item => item.caseId === entry.caseId && item.variantId === variantId);
            if (!chosen) throw new Error('This named worked variant is unavailable.');
            const personal = createPersonalDesigns().create(chosen, personalProblem(chosen.problem));
            dialog.close(); ctx.router.go(copyHash(personal.id));
          } catch (e) { error.textContent = `Workspace unchanged: ${e.message}`; }
        } });
      acknowledge.addEventListener('change', () => { copy.disabled = !acknowledge.checked; });
      preview.append(guided, h('h4', { text: `Worked variant: ${entry.variants.find(v => v.id === variantId)?.name || variantId}` }),
        h('p', { text: 'The architecture is a spoiler. Explicit consent creates a new browser-local Free copy, never replaces your graded attempt and never unlocks a Practice editorial.' }),
        h('label', {}, acknowledge, ' Reveal this worked solution in a separate personal Free copy'), copy);
      preview.scrollIntoView({ block: 'nearest' });
    }
    search.addEventListener('input', () => { picker?.update({ query: search.value }); rootPicker?.update({ query: search.value }); });
    try {
      const entries = await nativeExamplesForContent(ctx.content);
      if (dead || mine !== generation) return;
      picker = mountNativeExamplePicker(list, { entries, query: search.value, hideSearch: true, selectedCase: selection.caseId,
        selectedVariant: selection.variantId, onOpen: select });
      if (selection.caseId) {
        const entry = entries.find(item => item.caseId === selection.caseId);
        if (entry) select(entry, selection.variantId || entry.variants[0]?.id);
        else error.textContent = 'Unknown native Example selection; no graph has been loaded.';
      }
      const { rootExampleEntries, rootExampleHref } = await import('../../../src/content/exampleCatalog.ts');
      if (dead || mine !== generation) return;
      rootPicker = mountNativeExamplePicker(list, { entries: rootExampleEntries(), query: search.value, hideSearch: true,
        onOpen(entry, variantId) {
          const href = rootExampleHref(entry.id, variantId, workspaceLinks().experiment.split('?')[0]);
          if (href && beforeOpen?.() !== false) { dialog.close(); location.assign(href); }
          else error.textContent = 'This event starter is unavailable; the native workspace was not replaced.';
        } });
      const saved = h('details', {}, h('summary', { text: 'Saved personal experiments' }));
      try {
        for (const copy of createPersonalDesigns().list()) saved.append(h('p', {}, h('a', { href: copyHash(copy.id), text: `${copy.problem.title} · ${copy.name}`,
          onclick: () => dialog.close() })));
      } catch (e) { saved.append(h('p', { text: `Saved experiments unavailable: ${e.message}` })); }
      list.append(saved);
    } catch (e) { error.textContent = `Examples unavailable: ${e.message}`; }
    close.focus();
  }
  return { open, destroy() { dead = true; generation++; picker?.destroy(); rootPicker?.destroy(); dialog?.remove(); } };
}
