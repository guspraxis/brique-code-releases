// The model and the effort of an AI, in the request bar: the real choices of its program (main modeles.js).
import { h, icon, popover } from './ui.js';
import { chooseModel } from './agents.js';

const EFFORT = { minimal: 'Minimal', low: 'Faible', medium: 'Moyen', high: 'Élevé', xhigh: 'Très élevé', max: 'Maximum', ultra: 'Ultra', persistent: 'Persistant', none: 'Aucun' };
const effortName = (id) => EFFORT[id] || id;
const MANY = 12;

const lists = new Map(); // agent id -> { modeles, efforts, compte, choix }
const menus = new Set();
const redraw = () => menus.forEach((m) => m.draw());
const load = (agentId) => window.brique.agents.modeles(agentId).then((info) => { lists.set(agentId, info); redraw(); }, () => {});
window.brique.agents.onModeles((agentId) => { if (lists.has(agentId)) load(agentId); });

const find = (info, id) => id && info?.modeles.find((m) => m.id === id || m.vrai === id || id.startsWith(`${m.id}[`));

// What the choice gives: real is what an open conversation says it works with.
function resolve(info, choix = {}, real = null) {
  const usual = info?.modeles.find((m) => m.defaut);
  const id = choix.modele || real?.modele || info?.compte?.modele || usual?.id || null;
  const model = find(info, id);
  return { id, model, nom: model?.nom || id, effort: choix.effort || real?.effort || info?.compte?.effort || model?.effort || null };
}

export function reglageName(agentId, reglage) {
  if (!reglage?.modele && !reglage?.effort) return '';
  return ` ${[reglage.modele && (find(lists.get(agentId), reglage.modele)?.nom || reglage.modele), reglage.effort && effortName(reglage.effort)].filter(Boolean).join(' · ')}`;
}

// of(): the open conversation it is for ({ session }), or the AI of the next one ({ agentId }).
export function modeleMenu({ of }) {
  let picked = null; // while the menu is open
  let words = '';
  const now = () => {
    const { session = null, agentId = session?.meta.agentId } = of() || {};
    const info = lists.get(agentId);
    return { session, agentId, info, choix: { modele: null, effort: null, ...(session && !session.meta.prete ? session.meta.reglage : info?.choix) } };
  };
  const pop = popover({
    title: 'Modèle et effort de cette IA', cls: 'modele-btn', draw: drawMenu,
    onClose: (kept) => {
      const { session, agentId, info, choix } = now();
      const wanted = picked;
      picked = null;
      words = '';
      if (kept && wanted && (wanted.modele !== choix.modele || wanted.effort !== choix.effort)) {
        if (info) info.choix = wanted;
        chooseModel(agentId, wanted, session?.id || null).finally(() => load(agentId));
      }
      draw();
    },
  });
  pop.el.classList.add('modele-menu');

  function draw() {
    const { session, agentId, info, choix } = now();
    pop.el.hidden = !agentId;
    if (!agentId) return;
    if (!lists.has(agentId)) { lists.set(agentId, null); load(agentId); }
    const { nom, effort } = resolve(info, picked || choix, picked ? null : session?.meta.modele);
    pop.button.replaceChildren(h('span', {}, [nom || 'Modèle', effort && effortName(effort)].filter(Boolean).join(' · ')), h('i', { class: 'pick-arrow' }));
    if (!pop.menu.contains(document.activeElement) || document.activeElement.tagName !== 'INPUT') pop.redraw();
  }

  const pick = (more) => {
    picked = { ...(picked || now().choix), ...more };
    const model = resolve(now().info, picked).model;
    const efforts = model?.efforts || now().info?.efforts;
    if (picked.effort && efforts && !efforts.includes(picked.effort)) picked.effort = null;
    draw();
  };

  function drawMenu(menu) {
    const { info, choix } = now();
    const mine = picked || choix;
    const own = resolve(info, { ...mine, modele: null });
    const row = (on, label, hint, modele) => h('button', { role: 'menuitemradio', 'aria-checked': String(on), class: on ? 'on' : '', 'data-modele': modele || '', onclick: () => pick({ modele }) },
      h('span', {}, h('b', {}, label), hint ? h('small', {}, hint) : null), on ? icon('check') : null);
    const all = info?.modeles || [];
    const rows = h('div', {});
    const fill = () => {
      const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
      const seen = all.filter((m) => wanted.every((w) => `${m.nom} ${m.id}`.toLowerCase().includes(w)));
      rows.replaceChildren(...seen.slice(0, 40).map((m) => row(mine.modele === m.id, m.nom, m.detail, m.id)));
    };
    fill();
    const { model } = resolve(info, mine);
    const efforts = model?.efforts || info?.efforts || [];
    const chip = (id, label, title) => h('button', { role: 'menuitemradio', 'aria-checked': String(mine.effort === id), class: mine.effort === id ? 'on' : '', 'data-effort': id || '', title, onclick: () => pick({ effort: id }) }, label);
    menu.replaceChildren(...[
      h('h4', {}, 'Modèle'),
      row(!mine.modele, 'Comme dans ton compte', own.nom, null),
      all.length > MANY ? h('input', { class: 'input', placeholder: 'Chercher un modèle', value: words, oninput: (e) => { words = e.target.value; fill(); } }) : null,
      rows,
      all.length ? null : h('p', {}, 'La liste de ses modèles arrive quand cette IA est installée et connectée.'),
      efforts.length ? h('h4', {}, 'Effort') : null,
      efforts.length ? h('div', { class: 'efforts' }, chip(null, 'Auto', 'Comme dans ton compte'), ...efforts.map((id) => chip(id, effortName(id), null))) : null,
      efforts.length ? h('p', {}, 'Plus haut : elle réfléchit plus longtemps et use plus de ton abonnement.') : null,
    ].filter(Boolean));
  }

  const me = { draw };
  menus.add(me);
  draw();
  return { el: pop.el, refresh: draw, dispose: () => menus.delete(me) };
}
