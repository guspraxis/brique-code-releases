// « Supprimer ce projet » (the « … » menu of a game card on the home page) and « Vider l’historique ». What goes is moved
// to the Windows Recycle Bin, so the person can get it back (src/main/delete-game.js).
import { h, icon, toast, modal } from './ui.js';
import { state, update } from './store.js';
import { disposeTerm } from './xterms.js';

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
  const menu = h('div', { class: 'game-menu', role: 'menu' },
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

// Says exactly what goes before anything moves; the game's agents are stopped first (by the PC).
export async function confirmRemove(project) {
  if (window.brique.web) { toast(ON_PC, 'error', 7000); return; }
  let running = 0;
  await window.brique.term.list(project.id)
    .then((list) => { running = list.filter((s) => s.meta?.kind === 'agent' && s.status !== 'exited').length; }, () => {});
  const status = h('div', { class: 'remove-status' });
  const go = h('button', { class: 'btn danger strong', onclick: remove }, icon('trash'), project.linked ? 'Retirer de Brique' : 'Mettre à la Corbeille');
  const cancel = h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler');
  const m = modal({
    title: `${project.linked ? 'Retirer' : 'Supprimer'} « ${project.name} » ?`,
    body: project.linked ? h('div', { class: 'remove-body' },
      h('p', {}, 'Le projet quitte la liste de Brique. ', h('b', {}, 'Ton dossier et tous ses fichiers restent à leur place'), ' : tu pourras le rouvrir.'),
      h('p', { class: 'faint' }, 'Seules les copies du jour faites à la main, gardées par Brique, partent dans la Corbeille.'),
      running ? h('p', { class: 'remove-warn' }, 'Les agents ouverts dans ce projet seront arrêtés avant.') : null,
      status) : h('div', { class: 'remove-body' },
      h('p', {}, 'Brique met à la Corbeille de Windows :'),
      h('ul', { class: 'remove-list' },
        h('li', {}, h('b', {}, 'le dossier du projet'), ' : tous ses fichiers, le plan, la mémoire et l’historique ;'),
        h('li', {}, h('b', {}, 'les copies du jour'), ' de ce projet (Historique › Copies du jour) ;'),
        h('li', {}, h('b', {}, 'les conversations de Claude'), ' de ce projet, s’il y en a.')),
      running ? h('p', { class: 'remove-warn' }, running > 1
        ? `Les ${running} agents ouverts dans ce projet seront arrêtés avant.`
        : 'L’agent ouvert dans ce projet sera arrêté avant.') : null,
      h('p', { class: 'faint' }, 'Tu peux tout récupérer depuis la Corbeille tant qu’elle n’est pas vidée. '
        + 'Les conversations de Codex, Gemini, Antigravity et OpenCode restent sur l’ordinateur.'),
      status),
    footer: [h('div', { class: 'spacer' }), cancel, go],
  });
  async function remove() {
    go.disabled = true;
    cancel.disabled = true;
    status.replaceChildren(h('span', { class: 'spinner' }), h('span', {}, running ? project.linked ? 'Arrêt des agents…' : 'Arrêt des agents, puis mise à la Corbeille…' : project.linked ? '' : 'Mise à la Corbeille…'));
    try {
      const done = await window.brique.deleteGame.remove(project.id);
      m.close();
      if (done.linked) { toast(`« ${done.name} » n’est plus dans Brique. Ton dossier n’a pas bougé.`, 'ok', 7000); return; }
      toast(`« ${done.name} » est dans la Corbeille (dossier « ${done.folder} »). Pour le récupérer : ouvre la Corbeille, clic droit sur ce dossier › Restaurer.`, 'ok', 10000);
      if (done.claude && !done.claude.moved) toast(done.claude.error, 'error', 10000);
    } catch (err) {
      go.disabled = false;
      cancel.disabled = false;
      if (m.box.isConnected) status.replaceChildren(h('span', { class: 'remove-error' }, err.message));
      else toast(err.message, 'error', 10000);
    }
  }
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
