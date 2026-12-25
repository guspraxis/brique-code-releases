// « Connexions »: everything Brique is plugged to, on one page.
import { h, icon, clear } from './ui.js';
import { state, update } from './store.js';
import { renderAccounts } from './accounts.js';
import { accountBox } from './git-ui.js';
import { renderServices } from './services-ui.js';
import { renderKeys } from './cles-ui.js';

const renderGithub = (root) => { clear(root).append(h('p', { class: 'muted' }, 'GitHub garde ton code en ligne : tu le retrouves sur un autre PC, et tes IA peuvent créer un dépôt, envoyer et récupérer pour toi. Un compte gratuit suffit.'), accountBox()); };
const TABS = [['ia', 'user', 'IA', renderAccounts], ['github', 'branch', 'GitHub', renderGithub], ['services', 'box', 'Services', renderServices], ['cles', 'key', 'Clés', renderKeys]];

export const tabNow = () => (window.brique.web ? 'ia' : TABS.some(([id]) => id === state.branche) ? state.branche : 'ia');

export function renderConnexions(root) {
  const now = tabNow();
  const panel = h('div', { class: 'plugs-panel' });
  clear(root).append(h('div', { class: 'page' }, h('div', { class: 'wrap', style: { maxWidth: '820px' } },
    h('div', { class: 'view-head' }, h('h1', {}, 'Connexions')),
    window.brique.web ? null : h('div', { class: 'tabs plugs-tabs' }, TABS.map(([id, name, label]) => h('button', { class: `tab${id === now ? ' on' : ''}`, 'data-tab': id, onclick: () => update({ branche: id }) }, icon(name), label))),
    panel)));
  return TABS.find(([id]) => id === now)[3](panel);
}
