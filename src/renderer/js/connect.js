// The cards of the sign-ins under way (main: connexion.js), over any page and never in the way.
import { h, icon, toast, modal } from './ui.js';
import { state } from './store.js';
import { ensureTerm, mount, disposeTerm, copyHere } from './xterms.js';
import { helpers } from './helper-window.js';

const api = window.brique.connexion;
const box = h('div', { class: 'connects' });
const waiting = new Map(); // agentId -> what waits for its sign-in
let list = [];
const nameOf = (id) => state.catalog.find((a) => a.id === id)?.name || id;
const run = (p) => p.catch((err) => toast(err.message, 'error', 8000));

// Resolves true once signed in, false when the card is closed or the sign-in fails.
export async function connect(agentId, { byCode = false, change = false } = {}) {
  if (agentId === 'codex' && !change) {
    // Codex signs the current account out before it signs in.
    const now = await window.brique.agents.loginInfo('codex').catch(() => null);
    if (now?.ok && !now.perdu && !(await askChange())) return true;
  }
  const end = new Promise((resolve) => waiting.set(agentId, [...(waiting.get(agentId) || []), resolve]));
  // The card of an earlier try is not the end of this one.
  if (['fait', 'erreur'].includes(list.find((c) => c.agentId === agentId)?.etat)) list = list.filter((c) => c.agentId !== agentId);
  try { draw(await api.start(agentId, { parCode: byCode })); } catch (err) { toast(err.message, 'error', 8000); settle(agentId, false); }
  return end;
}

function settle(agentId, value) {
  for (const resolve of waiting.get(agentId) || []) resolve(value);
  waiting.delete(agentId);
}

function askChange() {
  return new Promise((resolve) => {
    let yes = false;
    const m = modal({
      title: 'Codex est déjà connecté',
      body: h('p', { style: { margin: 0 } }, 'Changer de compte déconnecte d’abord le compte actuel de Codex.'),
      footer: [h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Garder ce compte'), h('div', { class: 'spacer' }),
        h('button', { class: 'btn', onclick: () => { yes = true; m.close(); } }, 'Changer de compte')],
      onClose: () => resolve(yes),
    });
  });
}

// The maker's own program, for the one that asks something Brique does not know.
function details(c) {
  const host = h('div', { class: 'modal-term' });
  const m = modal({
    title: `Connexion de ${nameOf(c.agentId)}`, wide: true, body: [host],
    footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn', onclick: () => m.close() }, 'Fermer')],
    onClose: () => { helpers.delete(c.termId); disposeTerm(c.termId); },
  });
  helpers.set(c.termId, () => {});
  ensureTerm(c.termId);
  mount(c.termId, host);
}

function card(c) {
  const name = nameOf(c.agentId);
  const b = (label, name2, onclick, cls = 'subtle') => h('button', { class: `btn small ${cls}`, onclick }, name2 ? icon(name2) : null, label);
  const open = () => run(window.brique.openExternal(c.lien));
  const body = [];
  if (c.etat === 'ouverture') body.push(h('span', { class: 'muted' }, 'Ton navigateur s’ouvre…'));
  if (c.etat === 'page') {
    body.push(h('span', {}, 'Accepte dans ton navigateur. Brique le verra tout seul. Rien ne s’est ouvert ? Rouvre la page.'));
    body.push(h('div', { class: 'row' }, b('Rouvrir la page', 'external', open), b('Copier le lien', 'copy', () => copyHere(c.lien)),
      c.agentId === 'codex' ? b('Par code', null, () => run(api.start('codex', { parCode: true }))) : null));
    if (c.agentId === 'claude') {
      const input = h('input', { class: 'input', type: 'password', placeholder: 'La page donne un code ? Colle-le ici', autocomplete: 'off' });
      body.push(h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); run(api.paste(c.agentId, input.value)); input.value = ''; } }, input, h('button', { class: 'btn small' }, 'Valider')));
    }
  }
  if (c.etat === 'code') {
    body.push(h('span', {}, 'Tape ce code sur la page :'), h('b', { class: 'connect-code' }, c.code));
    body.push(h('div', { class: 'row' }, c.lien ? b('Copier et ouvrir la page', 'external', async () => { await copyHere(c.code); open(); }, 'primary') : b('Copier', 'copy', () => copyHere(c.code))));
  }
  if (c.etat === 'question') body.push(h('span', {}, `${name} te pose une question avant d’ouvrir la page.`), h('div', { class: 'row' }, b('Répondre', null, () => details(c), 'primary')));
  if (c.etat === 'erreur') body.push(h('span', { class: 'bad' }, c.message), h('div', { class: 'row' }, b('Réessayer', 'refresh', () => run(api.start(c.agentId)), 'primary'), b('Détails', null, () => details(c))));
  if (c.etat === 'fait') body.push(h('span', { class: 'ok' }, `Connecté${c.compte ? ` : ${c.compte}` : ''}`));
  return h('div', { class: `connect ${c.etat}`, 'data-agent': c.agentId },
    h('div', { class: 'row' }, h('b', {}, name), h('div', { class: 'spacer' }), h('button', { class: 'btn subtle icon small', title: 'Annuler', onclick: () => run(api.cancel(c.agentId)) }, icon('x'))), ...body);
}

// The maker's program did not manage to open the browser: Brique's window still has the focus, so Brique opens the page.
const tried = new Set();
function makeSure(c) {
  if (c.etat !== 'page' || !c.lien || tried.has(c.lien)) return;
  tried.add(c.lien);
  setTimeout(() => {
    if (document.hasFocus() && list.some((x) => x.lien === c.lien && x.etat === 'page')) window.brique.openExternal(c.lien).catch(() => toast('Ton navigateur ne s’ouvre pas : clique sur « Copier le lien » et colle-le dedans.', 'error', 12000));
  }, 4000);
}

function draw(next) {
  const before = new Map(list.map((c) => [c.agentId, JSON.stringify(c)]));
  list = next;
  // Only what changed is drawn again: a code being pasted stays.
  for (const el of [...box.children]) if (!list.some((c) => c.agentId === el.dataset.agent)) el.remove();
  for (const c of list) {
    makeSure(c);
    const old = [...box.children].find((el) => el.dataset.agent === c.agentId);
    if (old && before.get(c.agentId) === JSON.stringify(c)) continue;
    if (old) old.replaceWith(card(c)); else box.append(card(c));
  }
  for (const id of [...waiting.keys()]) {
    const c = list.find((x) => x.agentId === id);
    if (c?.etat === 'fait') settle(id, true); else if (before.has(id) && !c) settle(id, false);
  }
}

if (api && !window.brique.web) {
  document.body.append(box);
  api.onChange(draw);
  api.list().then(draw).catch(() => {});
}
