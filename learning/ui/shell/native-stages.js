import { h } from './dom.js';
import { nativeGuideStage } from './native-guide-context.js';

export const NATIVE_STAGES = Object.freeze([
  ['requirements', 'Set requirements'], ['design', 'Design'], ['simulate', 'Simulate'], ['evaluate', 'Evaluate'],
]);
export function nativeStageFromStep(step) { return nativeGuideStage(step); }
export function mountNativeStages(host, onSelect) {
  const buttons = new Map();
  const nav = h('nav', { class: 'native-stages', 'aria-label': 'Simulator stages' });
  for (const [id, label] of NATIVE_STAGES) {
    const button = h('button', { type: 'button', text: label, 'data-native-stage': id, onclick: () => onSelect(id) });
    buttons.set(id, button); nav.append(button);
  }
  host.append(nav);
  return { el: nav, set(stage, available = {}) {
    for (const [id, button] of buttons) {
      button.disabled = available[id] === false;
      if (stage === id) button.setAttribute('aria-current', 'step'); else button.removeAttribute('aria-current');
    }
  } };
}
