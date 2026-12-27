// The « … » menu of a project (pinned on top, renamed, its colour, put away, its folder, deleted) and « Vider l’historique ». What goes is moved to
// the Windows Recycle Bin, so the person can get it back (src/main/delete-game.js).
import { h, icon, toast, modal } from './ui.js';
import { state, update } from './store.js';
import { disposeTerm } from './xterms.js';
import { COLORS, colorOf } from './tile.js';

const DOTS = '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
const ON_PC = 'Pour supprimer un projet, fais-le sur le PC : il part dans la Corbeille de Windows, d’où tu peux le récupérer.';
const HISTORY_ON_PC = 'Pour vider l’historique, fais-le sur le PC : il part dans la Corbeille de Windows, d’où tu peux le récupérer.';

let shown = null; // the menu open now: { anchor, close }

// The « … » button of a game card.
export function gameMenu(project) {
  const button = h('button', {
    class: 'game-menu-btn', title: 'Plus d’actions', 'aria-label': `Plus d’actions pour ${project.name}`, 'aria-haspopup': 'menu', html: DOTS,
    onclick: (e) => { e.stopPropagation(); toggleMenu(button, project); },
  });
  return button;
}

function toggleMenu(anchor, project) {
  const same = shown?.anchor === anchor;
  shown?.close();
  if (same) return;
  const close = () => {
    menu.remove();
    anchor.classList.remove('open');
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', close);
    if (shown?.anchor === anchor) shown = null;
  };
  const outside = (e) => { if (!menu.contains(e.target) && !anchor.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === 'Escape') { close(); anchor.focus({ preventScroll: true }); } };
  // The page scrolled under the menu: it would float away from its card. A late scroll event that moved nothing (seen
  // right after opening) or the card's 2 px hover lift is not a scroll.
  const onScroll = () => {
    const now = anchor.getBoundingClientRect();
    if (Math.abs(now.top - r.top) > 4 || Math.abs(now.left - r.left) > 4) close();
  };
  const act = (name, label, run) => h('button', { role: 'menuitem', onclick: () => { close(); run(); } }, icon(name), label);
  const on = isPinned(project.id);
  const menu = h('div', { class: 'game-menu', role: 'menu' },
    act('pin', on ? 'Ne plus épingler' : 'Épingler en haut', () => pin(project.id, !on)),
    act('pencil', 'Renommer', () => rename(project)),
    act('box', project.range ? 'Sortir du rangement' : 'Ranger', () => putAway(project, !project.range)),
    window.brique.web ? null : act('folder', 'Ouvrir le dossier', () => window.brique.projects.reveal(project.id).catch((err) => toast(err.message, 'error'))),
    h('div', { class: 'menu-colors', role: 'group', 'aria-label': 'Couleur du projet' }, Object.entries(COLORS).map(([name, c]) => h('button', { class: colorOf(project) === name ? 'on' : '', style: { '--c': c }, title: `Couleur : ${name}`, 'aria-label': `Couleur ${name}`, 'data-color': name, onclick: () => { close(); change(project, { couleur: name }); } }))),
    h('hr'),
    h('button', { class: 'danger', role: 'menuitem', onclick: () => { close(); confirmRemove(project); } }, icon('trash'), project.linked ? 'Retirer de Brique' : 'Supprimer ce projet'));
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  const m = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.right - m.width, innerWidth - m.width - 8))}px`;
  menu.style.top = `${r.bottom + 6 + m.height > innerHeight ? Math.max(8, r.top - m.height - 6) : r.bottom + 6}px`;
  anchor.classList.add('open');
  shown = { anchor, close };
  // The menu sits at the end of the page: the keyboard goes straight to its choice.
  menu.querySelector('button').focus({ preventScroll: true });
  // The click that opened it is already past its pointerdown: listening now cannot close it at once.
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', onKey);
  document.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', close);
}

// The projects kept on top, on this device.
const PINS = 'brique-epingles';
const pins = () => { try { return JSON.parse(localStorage.getItem(PINS)) || []; } catch { return []; } };
export const isPinned = (id) => pins().includes(id);
function pin(id, on) {
  try { localStorage.setItem(PINS, JSON.stringify([...pins().filter((x) => x !== id), ...(on ? [id] : [])])); } catch { toast('Enregistrement impossible sur cet appareil.', 'error'); return; }
  update({ projets: true });
}

async function change(project, changes) {
  try {
    const now = await window.brique.projects.update(project.id, changes);
    update({ projets: true, ...(state.project?.id === now.id ? { project: { ...state.project, name: now.name, couleur: now.couleur, range: now.range } } : {}) });
    return true;
  } catch (err) { toast(err.message, 'error'); return false; }
}
// Out of the lists, nothing else changes: its files, its memory and its conversations stay.
async function putAway(project, range) {
  if (await change(project, { range })) toast(range ? `« ${project.name} » est rangé. Tu le retrouves dans Projets › Rangés.` : `« ${project.name} » est de retour dans tes projets.`, 'ok');
}

function rename(project) {
  const name = h('input', { class: 'input', value: project.name, maxlength: 60, 'aria-label': 'Nom du projet', onkeydown: (e) => { if (e.key === 'Enter') save(); } });
  const m = modal({
    title: 'Renommer ce projet', body: [name, h('small', { class: 'faint' }, 'Le nom change dans Brique. Le dossier garde le sien.')],
    footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler'), h('button', { class: 'btn primary rename-yes', onclick: save }, 'Renommer')],
  });
  name.select();
  async function save() {
    if (await change(project, { name: name.value })) m.close();
  }
}

// Says exactly what goes before anything moves; the game's agents are stopped first (by the PC).
export async function confirmRemove(project) {
  if (window.brique.web) { toast(ON_PC, 'error', 7000); return; }
  let running = 0;
  await window.brique.term.list(project.id)
    .then((list) => { running = list.filter((s) => s.meta?.kind === 'agent' && s.status !== 'exited').length; }, () => {});
  const status = h('div', { class: 'remove-status' });
  const go = h('button', { class: 'btn danger strong', onclick: remove });
  const too = h('input', { type: 'checkbox', class: 'remove-folder', onchange: name });
  function name() { go.replaceChildren(icon('trash'), project.linked && !too.checked ? 'Retirer de Brique' : 'Mettre à la Corbeille'); }
  name();
  const cancel = h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler');
  const m = modal({
    title: `${project.linked ? 'Retirer' : 'Supprimer'} « ${project.name} » ?`,
    body: project.linked ? h('div', { class: 'remove-body' },
      h('p', {}, 'Le projet quitte la liste de Brique. ', h('b', {}, 'Ton dossier et tous ses fichiers restent à leur place'), ', sauf si tu coches :'),
      h('label', { class: 'relay-toggle' }, too, h('span', {}, h('b', {}, 'Mettre aussi le dossier à la Corbeille'), h('span', { class: 'faint' }, project.dir))),
      project.depot ? h('p', { class: 'faint' }, `Le dépôt ${project.depot} sur GitHub ne change pas.`) : null,
      running ? h('p', { class: 'remove-warn' }, 'Les IA ouvertes dans ce projet seront arrêtées avant.') : null,
      status) : h('div', { class: 'remove-body' },
      h('p', {}, 'Brique met à la Corbeille de Windows :'),
      h('ul', { class: 'remove-list' },
        h('li', {}, h('b', {}, 'le dossier du projet'), ' : tous ses fichiers, le plan, la mémoire et l’historique ;'),
        h('li', {}, h('b', {}, 'les copies du jour'), ' de ce projet (Historique › Copies du jour) ;'),
        h('li', {}, h('b', {}, 'les conversations de Claude'), ' de ce projet, s’il y en a.')),
      running ? h('p', { class: 'remove-warn' }, running > 1
        ? `Les ${running} IA ouvertes dans ce projet seront arrêtées avant.`
        : 'L’IA ouverte dans ce projet sera arrêtée avant.') : null,
      h('p', { class: 'faint' }, 'Tu peux tout récupérer depuis la Corbeille tant qu’elle n’est pas vidée. '
        + 'Les conversations de Codex, Gemini, Antigravity et OpenCode restent sur l’ordinateur.'),
      status),
    footer: [h('div', { class: 'spacer' }), cancel, go],
  });
  async function remove() {
    go.disabled = true;
    cancel.disabled = true;
    status.replaceChildren(h('span', { class: 'spinner' }), h('span', {}, running ? project.linked ? 'Arrêt des IA…' : 'Arrêt des IA, puis mise à la Corbeille…' : project.linked ? '' : 'Mise à la Corbeille…'));
    try {
      const done = await window.brique.deleteGame.remove(project.id, { dossier: too.checked });
      m.close();
      if (done.linked && !done.corbeille) { toast(`« ${done.name} » n’est plus dans Brique. Ton dossier n’a pas bougé.`, 'ok', 7000); return; }
      toast(`« ${done.name} » est dans la Corbeille (dossier « ${done.folder || project.dir.split(/[\\/]/).pop()} »). Pour le récupérer : ouvre la Corbeille, clic droit sur ce dossier › Restaurer.`, 'ok', 10000);
      if (done.claude && !done.claude.moved) toast(done.claude.error, 'error', 10000);
    } catch (err) {
      go.disabled = false;
      cancel.disabled = false;
      if (m.box.isConnected) status.replaceChildren(h('span', { class: 'remove-error' }, err.message));
      else toast(err.message, 'error', 10000);
    }
  }
}

// One conversation: its terminal's id when it is open, else its own.
export function confirmForget(projectId, { id, title, open }, onGone) {
  if (window.brique.web) { toast('Pour supprimer une conversation, fais-le sur le PC.', 'error', 7000); return; }
  const go = h('button', { class: 'btn danger strong forget-yes', onclick: async () => {
    go.disabled = true;
    try { await window.brique.fil.remove(projectId, id); m.close(); toast('Conversation dans la Corbeille.', 'ok'); onGone(); } catch (err) { go.disabled = false; toast(err.message, 'error', 9000); }
  } }, icon('trash'), 'Supprimer');
  const m = modal({
    title: 'Supprimer cette conversation ?',
    body: h('div', { class: 'remove-body' }, h('p', {}, h('b', {}, title)),
      h('p', { class: 'muted' }, `${open ? 'L’IA s’arrête, puis la' : 'La'} conversation part dans la Corbeille de Windows. Les fichiers du projet et sa mémoire ne changent pas.`)),
    footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler'), go],
  });
}

// « Vider l’historique » in the Historique tab; onCleared reloads the list.
export function clearHistoryButton(project, onCleared) {
  return h('button', { class: 'btn subtle small danger', onclick: () => confirmClear(project, onCleared) }, icon('trash'), 'Vider l’historique');
}

function confirmClear(project, onCleared) {
  // The PC's Recycle Bin is the only way back: decided in front of the PC (remote.js PC_ONLY).
  if (window.brique.web) { toast(HISTORY_ON_PC, 'error', 7000); return; }
  const status = h('div', { class: 'remove-status' });
  const go = h('button', { class: 'btn danger strong', onclick: run }, icon('trash'), 'Vider l’historique');
  const cancel = h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler');
  const m = modal({
    title: 'Vider l’historique ?',
    body: h('div', { class: 'remove-body' },
      h('p', {}, `La liste des tâches de « ${project.name} » part dans la Corbeille de Windows : tu peux la récupérer tant que la Corbeille n’est pas vidée.`),
      h('p', { class: 'faint' }, 'Les totaux de tokens et de prix ne changent pas : Brique les lit dans les conversations des IA, qui restent.'),
      status),
    footer: [h('div', { class: 'spacer' }), cancel, go],
  });
  async function run() {
    go.disabled = true;
    cancel.disabled = true;
    try {
      const cleared = await window.brique.deleteGame.clearHistory(project.id);
      m.close();
      toast(cleared ? 'Historique vidé. Il est dans la Corbeille si tu en as besoin.' : 'L’historique était déjà vide.', 'ok');
      onCleared?.();
    } catch (err) {
      go.disabled = false;
      cancel.disabled = false;
      status.replaceChildren(h('span', { class: 'remove-error' }, err.message));
    }
  }
}

// A game deleted (from this window or another one): forget its agents and leave its workspace.
export function initDeleteGame() {
  window.brique.deleteGame.onRemoved(({ id }) => {
    const changes = {};
    for (const s of [...state.sessions.values()]) {
      if (s.meta?.projectId !== id) continue;
      state.sessions.delete(s.id);
      disposeTerm(s.id);
      changes.sessions = state.sessions;
      if (state.focusedId === s.id) changes.focusedId = null;
      if (state.maximizedId === s.id) changes.maximizedId = null;
    }
    if (state.project?.id === id) {
      changes.project = null;
      if (state.view === 'workspace') changes.view = 'home';
    }
    if (Object.keys(changes).length) update(changes);
  });
}
