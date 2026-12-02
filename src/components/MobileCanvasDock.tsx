import { useEffect, type RefObject } from 'react';

export function MobileCanvasDock({
  rootRef,
}: {
  rootRef: RefObject<HTMLElement | null>;
}) {
  useEffect(() => {
    const body = rootRef.current?.querySelector<HTMLElement>('.app-body');
    if (!body) return;
    const resize =
      typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    function update() {
      let drawer = 0;
      for (const slot of body!.querySelectorAll<HTMLElement>(
        '.app-slot, .primary-traffic-panel',
      )) {
        resize?.observe(slot);
        if (
          !slot.classList.contains('is-closing') &&
          getComputedStyle(slot).position === 'fixed'
        )
          drawer = Math.max(drawer, slot.getBoundingClientRect().height);
      }
      const card = body!.querySelector<HTMLElement>('.task-card');
      if (card) resize?.observe(card);
      const task = body!.querySelector<HTMLElement>('.task');
      if (task) resize?.observe(task);
      const values = {
        '--mobile-drawer-clear': drawer ? `${Math.ceil(drawer) + 8}px` : '0px',
        '--task-open-h': `${Math.ceil(card?.getBoundingClientRect().height || 0)}px`,
        '--task-chrome-h': `${Math.ceil(task?.getBoundingClientRect().height || 0)}px`,
      };
      for (const [name, value] of Object.entries(values))
        if (body!.style.getPropertyValue(name) !== value)
          body!.style.setProperty(name, value);
      const key = body!.querySelector<HTMLElement>('.cv-key-toggle');
      let keyClear = 0;
      let cueMaxClear: number | undefined;
      if (key) {
        resize?.observe(key);
        const bounds = key.getBoundingClientRect();
        const style = getComputedStyle(body!);
        let topClear = Math.max(
          parseFloat(style.getPropertyValue('--run-actions-clear')) || 0,
          parseFloat(style.getPropertyValue('--task-viewport-clear')) || 0,
        );
        for (const chrome of body!.querySelectorAll<HTMLElement>(
          '.canvas-transport, .primary-run-actions',
        )) {
          resize?.observe(chrome);
          const rect = chrome.getBoundingClientRect();
          if (rect.height) topClear = Math.max(topClear, rect.bottom + 8);
        }
        const overlaps = [
          ...body!.querySelectorAll<HTMLElement>(
            '.app-slot, .primary-traffic-panel, .task-card, .chaos-workbench.chaos-compact',
          ),
        ].some((overlay) => {
          resize?.observe(overlay);
          const style = getComputedStyle(overlay);
          if (
            overlay.classList.contains('is-closing') ||
            style.visibility === 'hidden' ||
            style.display === 'none'
          )
            return false;
          const rect = overlay.getBoundingClientRect();
          return (
            rect.height > 0 &&
            bounds.left < rect.right &&
            bounds.right > rect.left &&
            bounds.top < rect.bottom &&
            bounds.bottom > rect.top
          );
        });
        // Visibility keeps the candidate measurable, avoiding hide/show oscillation.
        const obscured = bounds.height > 0 && (bounds.top < topClear || overlaps);
        body!.toggleAttribute('data-mobile-key-obscured', obscured);
        const canvas = body!.querySelector<HTMLElement>('.stage-canvas');
        const keyBox = key.closest<HTMLElement>('.cv-key');
        if (canvas)
          cueMaxClear = Math.max(
            0,
            canvas.getBoundingClientRect().bottom - topClear - 56,
          );
        if (!obscured && bounds.height > 0 && canvas && keyBox) {
          const legendTop = keyBox.getBoundingClientRect().top;
          keyClear = Math.max(
            0,
            canvas.getBoundingClientRect().bottom -
              (legendTop - 56 >= topClear ? legendTop : bounds.top),
          );
        }
      }
      for (const [name, value] of Object.entries({
        '--mobile-key-clear': `${Math.ceil(keyClear)}px`,
        '--mobile-cue-max-clear':
          cueMaxClear === undefined ? '' : `${Math.floor(cueMaxClear)}px`,
      }))
        if (body!.style.getPropertyValue(name) !== value)
          body!.style.setProperty(name, value);
      const finder = body!.querySelector<HTMLElement>('.fp');
      const actions = finder?.querySelector<HTMLElement>('.fp-actions');
      const canvas = body!.querySelector<HTMLElement>('.stage-canvas');
      if (finder && actions) {
        resize?.observe(finder);
        resize?.observe(actions);
        const stackClear = `${Math.ceil(finder.getBoundingClientRect().height) + 8}px`;
        if (body!.style.getPropertyValue('--finder-stack-clear') !== stackClear)
          body!.style.setProperty('--finder-stack-clear', stackClear);
      }
      if (
        finder &&
        actions &&
        canvas &&
        getComputedStyle(finder).position === 'fixed'
      ) {
        let anchor = canvas.getBoundingClientRect().bottom - 12;
        let topClear = 0;
        for (const chrome of body!.querySelectorAll<HTMLElement>('.canvas-transport')) {
          const rect = chrome.getBoundingClientRect();
          if (rect.height) topClear = Math.max(topClear, rect.bottom + 8);
        }
        for (const control of body!.querySelectorAll<HTMLElement>(
          '.cv-key, .cv-cue-fit, .cv-zoom',
        )) {
          resize?.observe(control);
          const style = getComputedStyle(control);
          if (style.visibility === 'hidden' || style.display === 'none') continue;
          const rect = control.getBoundingClientRect();
          if (rect.height > 0) anchor = Math.min(anchor, rect.top - 8);
        }
        const bottom = `${Math.ceil(window.innerHeight - anchor)}px`;
        if (body!.style.getPropertyValue('--mobile-finder-bottom') !== bottom)
          body!.style.setProperty('--mobile-finder-bottom', bottom);
        const candidate = {
          left: window.innerWidth - 12 - actions.offsetWidth,
          right: window.innerWidth - 12,
          top: anchor - actions.offsetHeight,
          bottom: anchor,
        };
        const collision = [
          ...body!.querySelectorAll<HTMLElement>(
            '.app-slot, .primary-traffic-panel, .task-card, .task-chip, .chaos-workbench.chaos-compact',
          ),
        ].some((overlay) => {
          const style = getComputedStyle(overlay),
            rect = overlay.getBoundingClientRect();
          return (
            !overlay.classList.contains('is-closing') &&
            style.visibility !== 'hidden' &&
            style.display !== 'none' &&
            rect.height > 0 &&
            candidate.left < rect.right &&
            candidate.right > rect.left &&
            candidate.top < rect.bottom &&
            candidate.bottom > rect.top
          );
        });
        body!.toggleAttribute(
          'data-mobile-finder-obscured',
          candidate.top < topClear || collision,
        );
        const maxAnswer = `${Math.max(0, Math.floor(candidate.top - topClear - 8))}px`;
        if (body!.style.getPropertyValue('--finder-answer-max') !== maxAnswer)
          body!.style.setProperty('--finder-answer-max', maxAnswer);
      } else body!.removeAttribute('data-mobile-finder-obscured');
    }
    const mutations = new MutationObserver((changes) => {
      if (
        changes.some(
          (change) =>
            (change.target === body && change.attributeName === 'style') ||
            (change.target as Element).closest(
              '.task, .app-slot, .primary-traffic-panel, .cv-key, .cv-cue-fit, .fp, .chaos-workbench',
            ) ||
            [...change.addedNodes, ...change.removedNodes].some(
              (node) =>
                node instanceof Element &&
                (node.matches(
                  '.task, .app-slot, .primary-traffic-panel, .cv-key, .cv-cue-fit, .fp, .chaos-workbench',
                ) ||
                  node.querySelector(
                    '.task, .app-slot, .primary-traffic-panel, .cv-key, .cv-cue-fit, .fp, .chaos-workbench',
                  )),
            ),
        )
      )
        update();
    });
    mutations.observe(body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style'],
    });
    update();
    const settle = (event: Event) => {
      if (
        event.target instanceof Element &&
        event.target.closest(
          '.cv-key, .cv-cue-fit, .fp, .task, .app-slot, .primary-traffic-panel, .chaos-workbench',
        )
      )
        update();
    };
    body.addEventListener('transitionend', settle);
    body.addEventListener('animationend', settle);
    window.addEventListener('resize', update);
    return () => {
      resize?.disconnect();
      mutations.disconnect();
      body.removeAttribute('data-mobile-key-obscured');
      body.removeAttribute('data-mobile-finder-obscured');
      body.style.removeProperty('--mobile-finder-bottom');
      body.style.removeProperty('--finder-stack-clear');
      body.style.removeProperty('--finder-answer-max');
      body.style.removeProperty('--mobile-key-clear');
      body.style.removeProperty('--mobile-cue-max-clear');
      body.removeEventListener('transitionend', settle);
      body.removeEventListener('animationend', settle);
      window.removeEventListener('resize', update);
    };
  }, [rootRef]);
  return null;
}
