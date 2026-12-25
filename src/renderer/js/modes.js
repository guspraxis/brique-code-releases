// The Éco / Normal / À fond menu: next to the « + » buttons (the next agents) and on each agent's head (that one).
import { h, pickMenu, modal, icon } from './ui.js';

const MODES = [['eco', 'Éco'], ['normal', 'Normal'], ['fond', 'À fond']];
export const modeName = (id) => (MODES.find(([m]) => m === id) || MODES[1])[1];

export function modeMenu({ title, onPick, ...attrs }) {
  const el = h('select', { class: 'mode-menu', title, 'aria-label': 'Mode', ...attrs, onchange: () => onPick(el.value) },
    ...MODES.map(([id, label]) => h('option', { value: id }, label)));
  el.value = 'normal';
  return el;
}

// What an AI may do without asking (main droits.js).
const DROITS = {
  demander: ['help', 'Demander', 'Un oui avant chaque changement et chaque commande'],
  plan: ['plan', 'Plan', 'L’IA lit et propose un plan, sans rien changer'],
  auto: ['bolt', 'Auto', 'Elle travaille seule et ne demande que pour ce qui est risqué'],
  bypass: ['rocket', 'Bypass', 'Elle ne demande plus rien, même pour ce qui est risqué'],
};

export function droitsMenu({ onPick }) {
  let now = 'auto';
  const pick = (id) => { if (id !== now) (id === 'bypass' ? sure : (go) => go())(() => onPick(id)); };
  const m = pickMenu({
    title: 'Ce que l’IA peut faire sans te demander', cls: 'droits-btn',
    items: () => Object.entries(DROITS).map(([id, [name, label, hint]]) => ({ icon: name, label, hint, on: id === now, cls: `droits-${id}`, run: () => pick(id) })),
  });
  const show = (id) => { now = DROITS[id] ? id : 'auto'; m.show(DROITS[now][0], DROITS[now][1]); m.button.classList.toggle('risky', now === 'bypass'); };
  show('auto');
  return { el: m.el, show };
}

function sure(go) {
  const m = modal({
    title: 'Passer en Bypass ?',
    body: [h('p', { style: { margin: 0 } }, 'L’IA pourra lancer n’importe quelle commande sans te demander : supprimer un dossier entier, installer un programme, toucher à des fichiers hors du projet.'),
      h('p', { class: 'muted', style: { margin: '8px 0 0' } }, 'Seul GitHub garde un garde-fou : rendre un dépôt public, donner un accès ou effacer un historique attend toujours ton oui. En Auto, elle ne te demande déjà que le risqué.')],
    footer: [h('button', { class: 'btn', onclick: () => m.close() }, 'Rester comme avant'), h('div', { class: 'spacer' }), h('button', { class: 'btn danger strong bypass-yes', onclick: () => { m.close(); go(); } }, icon('rocket'), 'Passer en Bypass')],
  });
}
