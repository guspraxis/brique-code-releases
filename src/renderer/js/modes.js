// The Éco / Normal / À fond menu: next to the « + » buttons (the next agents) and on each agent's head (that one).
import { h } from './ui.js';

const MODES = [['eco', 'Éco'], ['normal', 'Normal'], ['fond', 'À fond']];
export const modeName = (id) => (MODES.find(([m]) => m === id) || MODES[1])[1];

export function modeMenu({ title, onPick, ...attrs }) {
  const el = h('select', { class: 'mode-menu', title, 'aria-label': 'Mode', ...attrs, onchange: () => onPick(el.value) },
    ...MODES.map(([id, label]) => h('option', { value: id }, label)));
  el.value = 'normal';
  return el;
}
