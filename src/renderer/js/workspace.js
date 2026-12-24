// A project's workspace: its conversations on the left, its name and folder on top, then its tabs and the open page.
import { everywhere } from './regard.js';
import { h, icon, clear, toast, moreMenu } from './ui.js';
import { state, update, subscribe, liveSessions, vue, setVue } from './store.js';
import { resumeAgents, pauseAgents } from './agents.js';
import { sidebar } from './sidebar.js';
import { projectHead } from './project-head.js';
import { showTeams } from './teams-ui.js';
import { modeMenu } from './modes.js';
import { renderTasks } from './tasks.js';
import { renderFiles } from './files.js';
import { renderGraph } from './graph.js';
import { renderMemory } from './memory.js';
import { renderPreview } from './preview.js';
import { renderSwarm } from './swarm.js';
import { renderGame } from './game-view.js';
import { renderChanges, loadCopies, toDecide } from './changes.js';
import { renderHistory } from './history.js';
import { gitBox } from './git-ui.js';
import { sharedNotice } from './shared-game.js';

// The five tabs of a project; « Historique » holds pages. The memory and the map are in « … ».
const PARENTS = [
  { id: 'swarm', label: 'Conversation', icon: 'chat' },
  { id: 'game', label: 'Plan', icon: 'plan' },
  { id: 'files', label: 'Fichiers', icon: 'folder', pc: true },
  { id: 'preview', label: 'Aperçu', icon: 'monitor', pc: true },
  { id: 'historique', label: 'Historique', icon: 'history' },
].filter((p) => !p.pc || !window.brique.web);
// Every page: state.tab is always one of these ids.
export const PAGES = [
  { id: 'swarm', label: 'Conversation', icon: 'chat', render: renderSwarm },
  { id: 'game', label: 'Plan', icon: 'plan', render: (root) => renderPlan(root) },
  { id: 'tasks', in: 'game', label: 'Tâches', icon: 'grid', render: (root) => renderPlan(root, true) },
  { id: 'files', label: 'Fichiers', icon: 'folder', render: renderFiles, pc: true },
  { id: 'preview', label: 'Aperçu', icon: 'monitor', render: renderPreview, pc: true },
  { id: 'memory', label: 'Mémoire', icon: 'sparkles', render: renderMemory, pc: true },
  { id: 'graph', label: 'Carte', icon: 'graph', render: renderGraph, pc: true },
  { id: 'history', in: 'historique', label: 'Versions et tâches', icon: 'history', render: renderHistory },
  { id: 'changes', in: 'historique', label: 'À valider', icon: 'check', render: renderChanges },
  { id: 'github', in: 'historique', label: 'GitHub', icon: 'send', render: renderGithub, pc: true },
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
  const offs = [renderGame(plan), renderTasks(tasks)];
  if (toTasks) tasks.scrollIntoView();
  return () => offs.forEach((f) => f?.());
}

export function renderWorkspace(root, { openProject, share }) {
  const tabs = h('div', { class: 'row', style: { gap: '2px' } });
  let picked = false;
  const mode = modeMenu({
    title: 'Mode des prochaines IA. Éco : rapide et économe. Normal : le réglage conseillé. À fond : pour les problèmes durs, bien plus cher.',
    onPick: (value) => { picked = true; window.brique.agents.nextMode(value).catch((err) => toast(err.message, 'error')); },
  });
  window.brique.agents.nextMode().then((value) => { if (!picked) mode.value = value; }, () => {});
  const resume = h('button', { class: 'ghost-btn', onclick: resumeAgents, title: 'Relance les agents de la dernière fois et reprend leur conversation' }, icon('history'), 'Reprendre');
  // One conversation, or every AI's terminal.
  const look = h('button', { class: 'ghost-btn look-btn', onclick: () => { setVue(vue() === 'terminal' ? 'conversation' : 'terminal'); update({ tab: 'swarm' }); } });
  const more = moreMenu([
    window.brique.web ? null : ['Mémoire', 'sparkles', 'Ce que tes IA savent du projet, et tes règles', '', () => update({ tab: 'memory' })],
    window.brique.web ? null : ['Carte', 'graph', 'Les fichiers et leurs liens, avec ce que chaque IA touche', '', () => update({ tab: 'graph' })],
    ['Pause', 'pause', 'Garde la conversation de chaque agent et les arrête : « Reprendre » les ramène, même demain', 'pause-item', pauseAgents],
    ['Équipes', 'swarm', 'Tes équipes d’agents enregistrées, relancées en un clic', '', showTeams],
    window.brique.web ? null : ['La main partout', 'key', 'Laisser tes IA travailler dans tous tes dossiers et installer des programmes', 'everywhere', everywhere],
    window.brique.web ? null : ['Partager ce projet', 'send', 'Un fichier .zip à envoyer, sans tes clés ni tes comptes', '', share],
  ], 'Plus : mémoire, carte, pause, équipes, partager');
  const pause = more.menu.querySelector('.pause-item');
  const side = sidebar({ openProject });
  // Narrow screens: the left column opens over the page, and leaves with the next touch.
  const head = projectHead({ onMenu: () => side.el.classList.add('open') });
  side.el.addEventListener('click', (e) => { if (e.target.closest('.side-row, .agent-add')) side.el.classList.remove('open'); });
  const subtabs = h('div', { class: 'subtabs' });
  const view = h('div', { class: 'view' });
  // A shared game not looked at yet: why the agents ask, and the button that lets them act alone.
  const notice = sharedNotice();
  clear(root).append(h('div', { class: 'workspace' },
    side.el,
    h('div', { class: 'workspace-main', onpointerdown: () => side.el.classList.remove('open') },
      head.el,
      h('div', { class: 'tabsbar' }, tabs, h('div', { class: 'spacer' }), resume, mode, look, more.el),
      subtabs,
      notice.el,
      view)));

  let cleanup = null;
  let shown = null;

  const waiting = () => state.copies.filter(toDecide).length;
  const count = (id) => (id === 'changes' && waiting() ? h('span', { class: 'count', title: 'Travaux à valider' }, waiting()) : null);
  const page = () => PAGES.find((p) => p.id === state.tab) || PAGES[0];
  const parentOf = (p) => p.in || p.id;
  function openParent(id) {
    if (parentOf(page()) === id && state.tab !== 'tasks') return;
    if (id !== 'historique') { update({ tab: id }); return; }
    update({ tab: waiting() ? 'changes' : lastPages.get(state.project.id) || 'history' });
  }
  function renderTabs() {
    const now = page();
    const parent = parentOf(now);
    tabs.replaceChildren(...PARENTS.map((t) => h('button', {
      class: `tab${parent === t.id ? ' on' : ''}`,
      onclick: () => openParent(t.id),
    }, icon(t.icon), t.label, t.id === 'historique' ? count('changes') : null)));
    subtabs.hidden = now.in !== 'historique';
    subtabs.replaceChildren(...PAGES.filter((p) => now.in === 'historique' && p.in === now.in).map((p) => h('button', {
      class: `subtab${p === now ? ' on' : ''}`,
      onclick: () => update({ tab: p.id }),
    }, p.label, count(p.id))));
  }

  function renderButtons() {
    resume.style.display = liveSessions().length || !(state.project?.agents?.length) ? 'none' : '';
    pause.style.display = liveSessions().length ? '' : 'none';
    const terminals = vue() === 'terminal';
    look.replaceChildren(icon(terminals ? 'chat' : 'swarm'), terminals ? 'Voir la conversation' : 'Voir les terminaux');
    look.title = terminals ? 'Une conversation claire, une IA à la fois' : 'Les vrais terminaux de tes IA, côte à côte';
    look.style.display = liveSessions().length ? '' : 'none';
    mode.style.display = terminals || !liveSessions().length ? '' : 'none';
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
  return () => { off(); offs.forEach((f) => f?.()); clearTimeout(timer); cleanup?.(); side.dispose(); head.dispose(); };
}
