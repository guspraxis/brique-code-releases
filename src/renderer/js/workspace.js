// A project's workspace: tab bar (and the pages of the open tab) with quick "add agent" chips, and the current tab.
import { h, icon, clear, toast } from './ui.js';
import { state, update, subscribe, liveSessions } from './store.js';
import { startAgent, resumeAgents, pauseAgents } from './agents.js';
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

// The three tabs of a project; « Projet » and « Historique » hold pages.
const PARENTS = [
  { id: 'swarm', label: 'Essaim', icon: 'swarm' },
  { id: 'projet', label: 'Projet', icon: 'folder' },
  { id: 'historique', label: 'Historique', icon: 'history' },
];
// Every page: state.tab is always one of these ids.
export const PAGES = [
  { id: 'swarm', label: 'Essaim', icon: 'swarm', render: renderSwarm },
  { id: 'game', in: 'projet', label: 'Plan', icon: 'plan', render: renderGame },
  { id: 'tasks', in: 'projet', label: 'Tâches', icon: 'grid', render: renderTasks },
  { id: 'files', in: 'projet', label: 'Fichiers', icon: 'folder', render: renderFiles, pc: true },
  { id: 'preview', in: 'projet', label: 'Aperçu', icon: 'monitor', render: renderPreview, pc: true },
  { id: 'memory', in: 'projet', label: 'Mémoire', icon: 'sparkles', render: renderMemory, pc: true },
  { id: 'graph', in: 'projet', label: 'Carte', icon: 'graph', render: renderGraph, pc: true },
  { id: 'changes', in: 'historique', label: 'À valider', icon: 'check', render: renderChanges },
  { id: 'history', in: 'historique', label: 'Tâches faites et versions', icon: 'history', render: renderHistory },
  { id: 'github', in: 'historique', label: 'GitHub', icon: 'send', render: renderGithub, pc: true },
].filter((p) => !p.pc || !window.brique.web);
const lastPages = new Map(); // `project id:parent` -> the page last open there

function renderGithub(root) {
  const box = gitBox(state.project.id);
  clear(root).append(h('div', { class: 'content' }, h('div', { class: 'wrap', style: { maxWidth: '1000px' } }, box)));
  return () => box.dispose?.();
}

export function renderWorkspace(root) {
  const tabs = h('div', { class: 'row', style: { gap: '2px' } });
  const adders = h('div', { class: 'row adders', style: { gap: '6px' } });
  let picked = false;
  const mode = modeMenu({
    title: 'Mode des prochaines IA. Éco : rapide et économe. Normal : le réglage conseillé. À fond : pour les problèmes durs, bien plus cher.',
    onPick: (value) => { picked = true; window.brique.agents.nextMode(value).catch((err) => toast(err.message, 'error')); },
  });
  window.brique.agents.nextMode().then((value) => { if (!picked) mode.value = value; }, () => {});
  const resume = h('button', { class: 'ghost-btn', onclick: resumeAgents, title: 'Relance les agents de la dernière fois et reprend leur conversation' }, icon('history'), 'Reprendre');
  const teamsButton = h('button', { class: 'ghost-btn', onclick: showTeams, title: 'Tes équipes d’agents enregistrées, relancées en un clic' }, icon('swarm'), 'Équipes');
  const pause = h('button', { class: 'ghost-btn', onclick: pauseAgents, title: 'Garde la conversation de chaque agent et les arrête : « Reprendre » les ramène, même demain' }, icon('pause'), 'Pause');
  const subtabs = h('div', { class: 'subtabs' });
  const view = h('div', { class: 'view' });
  // A shared game not looked at yet: why the agents ask, and the button that lets them act alone.
  const notice = sharedNotice();
  clear(root).append(h('div', { class: 'workspace' },
    h('div', { class: 'tabsbar' }, tabs, h('div', { class: 'divider' }), adders, mode, h('div', { class: 'spacer' }), teamsButton, pause, resume),
    subtabs,
    notice.el,
    view));

  let cleanup = null;
  let shown = null;

  const waiting = () => state.copies.filter(toDecide).length;
  const count = (id) => (id === 'changes' && waiting() ? h('span', { class: 'count', title: 'Travaux à valider' }, waiting()) : null);
  const page = () => PAGES.find((p) => p.id === state.tab) || PAGES[0];
  const parentOf = (p) => p.in || p.id;
  function openParent(id) {
    if (parentOf(page()) === id) return;
    const last = id === 'historique' && waiting() ? 'changes' : lastPages.get(`${state.project.id}:${id}`);
    update({ tab: last || (id === 'historique' ? 'history' : PAGES.find((p) => parentOf(p) === id).id) });
  }
  function renderTabs() {
    const now = page();
    const parent = parentOf(now);
    tabs.replaceChildren(...PARENTS.map((t) => h('button', {
      class: `tab${parent === t.id ? ' on' : ''}`,
      onclick: () => openParent(t.id),
    }, icon(t.icon), t.label, t.id === 'historique' ? count('changes') : null)));
    subtabs.hidden = !now.in;
    subtabs.replaceChildren(...PAGES.filter((p) => now.in && p.in === now.in).map((p) => h('button', {
      class: `subtab${p === now ? ' on' : ''}`,
      onclick: () => update({ tab: p.id }),
    }, p.label, count(p.id))));
  }

  function renderAdders() {
    adders.replaceChildren(...state.catalog.map((a) => h('button', {
      class: `agent-add${a.installed ? '' : ' missing'}`,
      style: { '--agent': a.color },
      title: a.installed ? `Lancer un agent ${a.name}` : `${a.name} n’est pas installé`,
      onclick: () => { update({ tab: 'swarm' }); startAgent(a.id); },
    }, h('span', { class: 'plus' }, '+'), a.name)));
    resume.style.display = liveSessions().length || !(state.project?.agents?.length) ? 'none' : '';
    pause.style.display = liveSessions().length ? '' : 'none';
  }

  function showTab() {
    if (shown === state.tab) return;
    cleanup?.();
    cleanup = null;
    shown = state.tab;
    const now = page();
    if (now.in) lastPages.set(`${state.project.id}:${now.in}`, now.id);
    cleanup = now.render(view) || null;
  }

  state.copies = [];
  renderTabs();
  renderAdders();
  showTab();
  const off = subscribe((_s, changes) => {
    if ('copies' in changes) renderTabs();
    if ('tab' in changes) { renderTabs(); showTab(); }
    if ('catalog' in changes || 'sessions' in changes) renderAdders();
    if ('project' in changes) notice.draw();
  });
  let timer = null;
  const soon = (info) => { if (info?.projectId === state.project?.id) { clearTimeout(timer); timer = setTimeout(loadCopies, 200); } };
  const offs = [window.brique.espaces.onChanged(soon), window.brique.espaces.onState(soon), window.brique.term.onStatus(() => soon({ projectId: state.project?.id }))];
  loadCopies();
  return () => { off(); offs.forEach((f) => f?.()); clearTimeout(timer); cleanup?.(); };
}
