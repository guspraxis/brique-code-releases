import { openIntelligence } from './intelligence.js';
// A project's workspace: its tabs and what is done with it in the top bar, then the open page.
import { everywhere } from './regard.js';
import { h, icon, clear, moreMenu } from './ui.js';
import { state, update, subscribe, liveSessions, vue, setVue } from './store.js';
import { pauseAgents } from './agents.js';
import { projectActions } from './project-head.js';
import { showTeams } from './teams-ui.js';
import { renderTasks } from './tasks.js';
import { renderFiles } from './files.js';
import { renderCarte } from './carte.js';
import { renderMemory } from './memory.js';
import { renderPreview } from './preview.js';
import { renderSwarm } from './swarm.js';
import { renderGame } from './game-view.js';
import { renderChanges, loadCopies, toDecide } from './changes.js';
import { renderCompare } from './compare.js';
import { renderHistory } from './history.js';
import { gitBox } from './git-ui.js';
import { sharedNotice } from './shared-game.js';

// The five tabs of a project; « Historique » holds pages. The memory and the map are in « … ».
const PARENTS = [
  { id: 'swarm', label: 'Conversation' },
  { id: 'game', label: 'Plan' },
  { id: 'files', label: 'Fichiers', pc: true },
  { id: 'preview', label: 'Aperçu', pc: true },
  { id: 'historique', label: 'Historique' },
].filter((p) => !p.pc || !window.brique.web);
// Every page: state.tab is always one of these ids.
export const PAGES = [
  { id: 'swarm', label: 'Conversation', icon: 'chat', render: renderSwarm },
  { id: 'compare', in: 'swarm', label: 'Comparaison', icon: 'swarm', render: renderCompare },
  { id: 'game', label: 'Plan', icon: 'plan', render: (root) => renderPlan(root) },
  { id: 'tasks', in: 'game', label: 'Tâches', icon: 'grid', render: (root) => renderPlan(root, true) },
  { id: 'files', label: 'Fichiers', icon: 'folder', render: renderFiles, pc: true },
  { id: 'preview', label: 'Aperçu', icon: 'monitor', render: renderPreview, pc: true },
  { id: 'memory', label: 'Mémoire', icon: 'book', render: renderMemory, pc: true },
  { id: 'graph', label: 'Carte', icon: 'graph', render: renderCarte, pc: true },
  { id: 'history', in: 'historique', label: 'Versions et tâches', icon: 'history', render: renderHistory },
  { id: 'changes', in: 'historique', label: 'À valider', icon: 'check', render: renderChanges },
  { id: 'github', in: 'historique', label: 'GitHub', icon: 'branch', render: renderGithub, pc: true },
].filter((p) => !p.pc || !window.brique.web);
const lastPages = new Map(); // project id -> the page last open in « Historique »

function renderGithub(root) {
  const box = gitBox(state.project.id);
  clear(root).append(h('div', { class: 'content' }, h('div', { class: 'wrap', style: { maxWidth: '1000px' } }, box)));
  return () => box.dispose?.();
}

// The plan, then its tasks, on one page. toTasks: opened at the tasks.
function renderPlan(root, toTasks = false) {
  const plan = h('div');
  const tasks = h('div');
  clear(root).append(h('div', { class: 'plan-page' }, plan, tasks));
  const offs = [renderGame(plan), renderTasks(tasks, toTasks)];
  if (toTasks) tasks.scrollIntoView();
  return () => offs.forEach((f) => f?.());
}

export function renderWorkspace(root, { top, share }) {
  const tabs = h('nav', { class: 'tabs' });
  // One conversation, or every AI's terminal.
  const look = h('button', { class: 'top-btn look-btn', onclick: () => { setVue(vue() === 'terminal' ? 'conversation' : 'terminal'); update({ tab: 'swarm' }); } });
  const pc = !window.brique.web;
  const more = moreMenu([
    pc && ['Cerveau', 'graph', 'Explorer la mémoire, les demandes et les versions', '', openIntelligence],
    pc && ['Mémoire', 'book', 'Ce que tes IA savent du projet, et tes règles', '', () => update({ tab: 'memory' })],
    pc && ['Carte', 'graph', 'Les fichiers et leurs liens, avec ce que chaque IA touche', '', () => update({ tab: 'graph' })],
    ['Pause', 'pause', 'Garde la conversation de chaque IA et les arrête : « Reprendre » les ramène, même demain', 'pause-item', pauseAgents],
    ['Équipes', 'swarm', 'Tes équipes d’IA enregistrées, relancées en un clic', '', showTeams],
    pc && ['La main partout', 'key', 'Laisser tes IA travailler dans tous tes dossiers et installer des programmes', 'everywhere', everywhere],
    pc && ['Partager ce projet', 'external', 'Un fichier .zip à envoyer, sans tes clés ni tes comptes', '', share],
  ], 'Plus : mémoire, carte, pause, équipes, partager');
  const pause = more.menu.querySelector('.pause-item');
  const actions = projectActions();
  const subtabs = h('div', { class: 'subtabs' });
  const view = h('div', { class: 'view' });
  // A shared game not looked at yet: why the agents ask, and the button that lets them act alone.
  const notice = sharedNotice();
  top.append(
    h('b', { class: 'head-name', title: state.project.dir }, state.project.name),
    tabs, h('span', { class: 'spacer' }), look, ...actions.els, more.el);
  clear(root).append(h('div', { class: 'workspace' }, subtabs, notice.el, view));

  let cleanup = null;
  let shown = null;

  const waiting = () => state.copies.filter(toDecide).length;
  const count = (id) => (id === 'changes' && waiting() ? h('span', { class: 'count', title: 'Travaux à valider' }, waiting()) : null);
  const page = () => PAGES.find((p) => p.id === state.tab) || PAGES[0];
  const parentOf = (p) => p.in || p.id;
  function openParent(id) {
    if (parentOf(page()) === id && !['tasks', 'compare'].includes(state.tab)) return;
    if (id !== 'historique') { update({ tab: id }); return; }
    update({ tab: waiting() ? 'changes' : lastPages.get(state.project.id) || 'history' });
  }
  function renderTabs() {
    const now = page();
    const parent = parentOf(now);
    tabs.replaceChildren(...PARENTS.map((t) => h('button', {
      class: `tab${parent === t.id ? ' on' : ''}`,
      onclick: () => openParent(t.id),
    }, t.label, t.id === 'historique' ? count('changes') : null)));
    subtabs.hidden = now.in !== 'historique';
    subtabs.replaceChildren(...PAGES.filter((p) => now.in === 'historique' && p.in === now.in).map((p) => h('button', {
      class: `subtab${p === now ? ' on' : ''}`,
      onclick: () => update({ tab: p.id }),
    }, p.label, count(p.id))));
  }

  function renderButtons() {
    pause.style.display = liveSessions().length ? '' : 'none';
    const terminals = vue() === 'terminal';
    look.replaceChildren(icon(terminals ? 'chat' : 'swarm'), h('span', {}, terminals ? 'Conversation' : 'Terminaux'));
    look.title = terminals ? 'Une conversation claire, une IA à la fois' : 'Les vrais terminaux de tes IA, côte à côte';
    look.style.display = liveSessions().length ? '' : 'none';
  }

  function showTab() {
    if (shown === state.tab) return;
    cleanup?.();
    cleanup = null;
    shown = state.tab;
    const now = page();
    if (now.in === 'historique') lastPages.set(state.project.id, now.id);
    cleanup = now.render(view) || null;
  }

  state.copies = [];
  renderTabs();
  renderButtons();
  showTab();
  const off = subscribe((_s, changes) => {
    if ('copies' in changes) renderTabs();
    if ('tab' in changes) { renderTabs(); showTab(); }
    if ('sessions' in changes || 'vue' in changes || 'project' in changes) renderButtons();
    if ('project' in changes) notice.draw();
  });
  let timer = null;
  const soon = (info) => { if (info?.projectId === state.project?.id) { clearTimeout(timer); timer = setTimeout(loadCopies, 200); } };
  const offs = [window.brique.espaces.onChanged(soon), window.brique.espaces.onState(soon), window.brique.term.onStatus(() => soon({ projectId: state.project?.id }))];
  loadCopies();
  return () => { off(); offs.forEach((f) => f?.()); clearTimeout(timer); cleanup?.(); actions.dispose(); };
}
