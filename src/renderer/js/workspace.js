// A project's workspace: its tabs and what is done with it in the top bar, then the open page.
import { everywhere } from './regard.js';
import { h, icon, clear, moreMenu } from './ui.js';
import { state, update, subscribe, liveSessions, vue, setVue } from './store.js';
import { pauseAgents } from './agents.js';
import { projectActions } from './project-head.js';
import { showTeams } from './teams-ui.js';
import { renderFiles } from './files.js';
import { renderCarte } from './carte.js';
import { renderBrain, brainView } from './brain.js';
import { renderCheck } from './check.js';
import { renderMemory } from './memory.js';
import { renderPreview } from './preview.js';
import { renderSwarm } from './swarm.js';
import { renderGame } from './game-view.js';
import { renderChanges, loadCopies, toDecide } from './changes.js';
import { renderCompare } from './compare.js';
import { renderHistory } from './history.js';
import { gitBox } from './git-ui.js';
import { sharedNotice } from './shared-game.js';

// The tabs of a project. « Cerveau » and « Historique » hold pages.
const PARENTS = [
  { id: 'swarm', label: 'Conversation' },
  { id: 'game', label: 'Plan' },
  { id: 'files', label: 'Fichiers', pc: true },
  { id: 'preview', label: 'Aperçu', pc: true },
  { id: 'cerveau', label: 'Cerveau', pc: true },
  { id: 'historique', label: 'Historique' },
].filter((p) => !p.pc || !window.brique.web);
// Every page: state.tab is always one of these ids.
export const PAGES = [
  { id: 'swarm', label: 'Conversation', icon: 'chat', render: renderSwarm },
  { id: 'compare', in: 'swarm', label: 'Comparaison', icon: 'swarm', render: renderCompare },
  { id: 'game', label: 'Plan', icon: 'plan', render: renderGame },
  { id: 'files', label: 'Fichiers', icon: 'folder', render: renderFiles, pc: true },
  { id: 'preview', label: 'Aperçu', icon: 'monitor', render: renderPreview, pc: true },
  { id: 'brain', in: 'cerveau', label: 'Vue d’ensemble', icon: 'brain', render: renderBrain, pc: true },
  { id: 'graph', in: 'cerveau', label: 'Carte', icon: 'graph', render: renderCarte, pc: true },
  { id: 'memory', in: 'cerveau', label: 'Règles et fiches', icon: 'book', render: renderMemory, pc: true },
  { id: 'check', in: 'cerveau', label: 'Contrôle', icon: 'check', render: renderCheck, pc: true },
  { id: 'history', in: 'historique', label: 'Versions et demandes', icon: 'history', render: renderHistory },
  { id: 'changes', in: 'historique', label: 'À valider', icon: 'check', render: renderChanges },
  { id: 'github', in: 'historique', label: 'GitHub', icon: 'branch', render: renderGithub, pc: true },
].filter((p) => !p.pc || !window.brique.web);
const lastPages = new Map(); // project id + tab -> the page last open in it

function renderGithub(root) {
  const box = gitBox(state.project.id);
  clear(root).append(h('div', { class: 'content' }, h('div', { class: 'wrap wide' }, box)));
  return () => box.dispose?.();
}

export function renderWorkspace(root, { top, share }) {
  const tabs = h('nav', { class: 'tabs' });
  const pc = !window.brique.web;
  const looks = [['cote', 'columns', 'Côte à côte : toutes les conversations du projet'], ['conversation', 'chat', 'Une seule conversation, en grand'], ['terminal', 'terminal', 'Les vrais terminaux de tes IA']]
    .map(([id, name, title]) => h('button', { class: 'look-btn', 'data-vue': id, title, 'aria-label': title, onclick: () => { setVue(id); update({ tab: 'swarm' }); } }, icon(name)));
  const look = h('div', { class: 'looks', role: 'group', 'aria-label': 'Affichage des conversations' }, ...looks);
  const brainBtn = h('button', { class: 'top-btn brain-btn', title: 'Garder le cerveau du projet à côté (Ctrl+B)', 'aria-label': 'Cerveau à côté', onclick: () => keepBrain(!besideOn()) }, icon('brain'));
  const more = moreMenu([
    ['Pause', 'pause', 'Garde la conversation de chaque IA et les arrête : « Reprendre » les ramène, même demain', 'pause-item', pauseAgents],
    ['Équipes', 'swarm', 'Tes équipes d’IA enregistrées, relancées en un clic', '', showTeams],
    pc && ['La main partout', 'key', 'Laisser tes IA travailler dans tous tes dossiers et installer des programmes', 'everywhere', everywhere],
    pc && ['Partager ce projet', 'external', 'Un fichier .zip à envoyer, sans tes clés ni tes comptes', '', share],
  ], 'Plus : équipes, pause, partager');
  const pause = more.menu.querySelector('.pause-item');
  const actions = projectActions();
  const subtabs = h('div', { class: 'subtabs' });
  const view = h('div', { class: 'view' });
  // A shared game not looked at yet: why the agents ask, and the button that lets them act alone.
  const notice = sharedNotice();
  top.append(
    h('b', { class: 'head-name', title: state.project.dir }, state.project.name),
    tabs, h('span', { class: 'spacer' }), look, pc ? brainBtn : '', ...actions.els, more.el);
  const work = h('div', { class: 'work' }, subtabs, notice.el, view);
  clear(root).append(h('div', { class: 'workspace' }, work));

  // The brain kept beside the page, on this device. Its own page shows it whole.
  let beside = null;
  const besideOn = () => { try { return localStorage.getItem('brique-cerveau') === '1'; } catch { return Boolean(beside); } };
  function keepBrain(on) {
    try { localStorage.setItem('brique-cerveau', on ? '1' : ''); } catch { /* private mode */ }
    drawBeside(on);
  }
  function drawBeside(on = besideOn()) {
    const wanted = pc && on && page().in !== 'cerveau';
    brainBtn.hidden = page().in === 'cerveau';
    brainBtn.classList.toggle('on', wanted);
    if (wanted === Boolean(beside)) return;
    if (beside) { beside.dispose(); beside.el.remove(); beside = null; } else {
      beside = brainView({ compact: true, onClose: () => keepBrain(false) });
      work.after(beside.el);
    }
    window.dispatchEvent(new Event('resize'));
  }
  const onKey = (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b' && pc && !brainBtn.hidden && !document.querySelector('.modal')) { e.preventDefault(); keepBrain(!besideOn()); }
  };
  document.addEventListener('keydown', onKey);

  let cleanup = null;
  let shown = null;

  const waiting = () => state.copies.filter(toDecide).length;
  const count = (id) => (id === 'changes' && waiting() ? h('span', { class: 'count', title: 'Travaux à valider' }, waiting()) : null);
  const page = () => PAGES.find((p) => p.id === state.tab) || PAGES[0];
  const parentOf = (p) => p.in || p.id;
  const pagesOf = (id) => PAGES.filter((p) => p.in === id && p.id !== 'compare');
  const lastOf = (id) => `${state.project.id} ${id}`;
  function openParent(id) {
    if (parentOf(page()) === id && state.tab !== 'compare') return;
    const pages = pagesOf(id);
    update({ tab: !pages.length ? id : id === 'historique' && waiting() ? 'changes' : lastPages.get(lastOf(id)) || pages[0].id });
  }
  function renderTabs() {
    const now = page();
    const parent = parentOf(now);
    tabs.replaceChildren(...PARENTS.map((t) => h('button', {
      class: `tab${parent === t.id ? ' on' : ''}`,
      onclick: () => openParent(t.id),
    }, t.label, t.id === 'historique' ? count('changes') : null)));
    const pages = pagesOf(parent);
    subtabs.hidden = !pages.length;
    subtabs.replaceChildren(...pages.map((p) => h('button', {
      class: `subtab${p === now ? ' on' : ''}`,
      onclick: () => update({ tab: p.id }),
    }, p.label, count(p.id))));
  }

  function renderButtons() {
    pause.style.display = liveSessions().length ? '' : 'none';
    for (const b of looks) { b.classList.toggle('on', b.dataset.vue === vue()); b.setAttribute('aria-pressed', String(b.dataset.vue === vue())); }
    look.style.display = liveSessions().length && page().id === 'swarm' ? '' : 'none';
  }

  function showTab() {
    if (shown === state.tab) return;
    cleanup?.();
    cleanup = null;
    shown = state.tab;
    const now = page();
    if (pagesOf(now.in).length) lastPages.set(lastOf(now.in), now.id);
    cleanup = now.render(view) || null;
  }

  state.copies = [];
  renderTabs();
  renderButtons();
  showTab();
  drawBeside();
  const off = subscribe((_s, changes) => {
    if ('copies' in changes) renderTabs();
    if ('tab' in changes) { renderTabs(); renderButtons(); showTab(); drawBeside(); }
    if ('sessions' in changes || 'vue' in changes || 'project' in changes) renderButtons();
    if ('project' in changes) notice.draw();
  });
  let timer = null;
  const soon = (info) => { if (info?.projectId === state.project?.id) { clearTimeout(timer); timer = setTimeout(loadCopies, 200); } };
  const offs = [window.brique.espaces.onChanged(soon), window.brique.espaces.onState(soon), window.brique.term.onStatus(() => soon({ projectId: state.project?.id }))];
  loadCopies();
  return () => { off(); offs.forEach((f) => f?.()); clearTimeout(timer); document.removeEventListener('keydown', onKey); beside?.dispose(); cleanup?.(); actions.dispose(); };
}
