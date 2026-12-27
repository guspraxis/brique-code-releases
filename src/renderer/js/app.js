// Brique window: routing between Home, a project's workspace and the AI accounts page.
import { initUpdates } from './update-ui.js';
import { h, icon, toast, modal } from './ui.js';
import { state, update, subscribe, setVue } from './store.js';
import { writeData, setTrust, claimShown, sizeOf, setAgentSize } from './xterms.js';
import { askAgent, initTeam, adoptRunning } from './agents.js';
import { renderHome } from './home.js';
import { renderDirect } from './direct.js';
import { renderWorkspace, PAGES } from './workspace.js';
import { initPalette } from './help.js';
import { initSidebar } from './sidebar.js';
import { initHud } from './hud.js';
import { renderConnexions, tabNow } from './connexions.js';
import { renderSettings } from './reglages.js';
import { refreshCatalog } from './brancher.js';
import { helpers } from './helper-window.js';
import { initVoice } from './voice-ui.js';
import { renderSetup } from './setup.js';
import { initAsks } from './asks-ui.js';
import { renderSkills } from './skills-ui.js';
import { initDeleteGame } from './delete-game.js';
import { initFreshConversation } from './fresh-conversation.js';
import { initIdeas } from './memory.js';

const app = document.getElementById('app');
const top = document.getElementById('topbar');
let cleanup = null;
let shownView = null;

function route() {
  if (shownView === viewKey()) return;
  shownView = viewKey();
  try { cleanup?.(); } catch (err) { console.error(err); }
  cleanup = null;
  top.replaceChildren(h('button', { class: 'icon-btn head-menu', title: 'Projets et conversations', onclick: () => document.getElementById('sidebar').classList.add('open') }, icon('plan')));
  document.body.dataset.view = state.view === 'workspace' && !state.project ? 'home' : state.view;
  try { cleanup = page(); } catch (err) {
    console.error(err);
    app.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Cet écran a planté'), h('p', { class: 'muted' }, 'Tes IA continuent de travailler. L’erreur est notée dans le journal.'),
      h('div', { class: 'row', style: { justifyContent: 'center' } }, h('button', { class: 'btn primary', onclick: () => location.reload() }, 'Recharger'),
        state.view === 'home' ? null : h('button', { class: 'btn', onclick: () => update({ view: 'home' }) }, 'Accueil'))));
  }
  document.title = state.view === 'workspace' && state.project ? `${state.project.name} · Brique Code` : 'Brique Code';
}

function page() {
  if (state.view === 'workspace' && state.project) return renderWorkspace(app, { top, share: shareGame });
  if (state.view === 'direct') return renderDirect(app, { top, openTalk });
  if (state.view === 'accounts') return renderConnexions(app);
  if (state.view === 'settings') return renderSettings(app);
  if (state.view === 'skills' && !window.brique.web) return renderSkills(app);
  if (state.view === 'setup') return renderSetup(app, { done: () => update({ view: state.project ? 'workspace' : 'home' }) });
  return renderHome(app, { openProject, openTalk });
}

function viewKey() {
  return `${state.view}:${state.project?.id || ''}:${state.view === 'accounts' ? tabNow() : ''}`;
}

// Two games clicked one after the other: only the last one asked for opens (the first answer can come back last).
let openSeq = 0;
export async function openProject(project, { firstPrompt = null, ready = true, tab = 'projet' } = {}) {
  const seq = ++openSeq;
  try {
    const opened = await window.brique.projects.open(project.id);
    if (seq !== openSeq) return;
    window.brique.projects.shown(opened.id);
    // Agents already running on the PC for this game (the tablet page reopened, or the window reloaded): shown again.
    await adoptRunning(opened.id);
    if (seq !== openSeq) return;
    update({ project: opened, view: 'workspace', tab });
    if (firstPrompt) askAgent(firstPrompt);
    else if (ready) window.brique.term.prepare(opened.id, { cols: 100, rows: 30 }).catch(() => {});
  } catch (err) {
    toast(err.message, 'error');
  }
}

// One conversation, of any project. look: how to show it (store.js vue).
export async function openTalk(projectId, id, look = null) {
  if (state.project?.id !== projectId) {
    const p = (await window.brique.projects.list()).find((x) => x.id === projectId);
    if (p) await openProject(p, { ready: false, tab: 'swarm' });
  }
  if (look) setVue(look);
  if (state.project?.id === projectId) update({ view: 'workspace', tab: 'swarm', maximizedId: null, ...(state.sessions.has(id) ? { focusedId: id } : {}) });
}

async function openMission(projectId) {
  await openTalk(projectId, null);
  if (state.project?.id === projectId) update({ tab: 'game' });
}

// « Partager »: shows what goes in the .zip before making it.
const megas = (n) => `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0).replace('.', ',')} Mo`;
async function shareGame() {
  if (window.brique.web) { toast('Le partage se fait sur le PC (il crée un fichier à envoyer).', 'error'); return; }
  const id = state.project.id;
  const body = h('div', { style: { display: 'grid', gap: '12px' } });
  let m = null;
  async function fill() {
    let info;
    try { info = await window.brique.projects.shareInfo(id); } catch (err) { toast(err.message, 'error'); m?.close(); return; }
    body.replaceChildren(
      h('p', { style: { margin: 0 } }, 'Brique crée un fichier .zip à envoyer. Ton ami l’ouvre dans Brique (Accueil › Ouvrir un projet partagé) : il retrouve le projet avec sa mémoire, et ses IA savent tout ce qui a été fait. Tes clés et tes comptes ne sont jamais dedans.'),
      h('div', {}, h('b', {}, 'Mémoire incluse : '), info.memory.length ? info.memory.join(', ') : 'aucune pour l’instant'),
      h('div', { class: 'faint' }, `${info.files} fichiers, ${megas(info.size)}.`, info.left ? ` ${info.left} fichiers trop gros laissés de côté (${megas(info.leftSize)}).` : ''));
  }
  const makeBtn = h('button', { class: 'btn primary', onclick: make }, icon('send'), 'Créer le fichier');
  m = modal({
    title: `Partager « ${state.project.name} »`,
    body,
    footer: [h('div', { class: 'spacer' }), makeBtn],
  });
  fill();
  // A big game takes a little while: one file at a time, and the button says it is working.
  async function make() {
    if (makeBtn.disabled) return;
    makeBtn.disabled = true;
    makeBtn.replaceChildren(h('span', { class: 'spinner' }), 'Création du fichier…');
    try {
      const file = await window.brique.projects.exportGame(id);
      if (file) { m.close(); toast('Fichier prêt : envoie-le à ton ami (Discord, WeTransfer, clé USB…).', 'ok'); }
    } catch (err) { toast(err.message, 'error'); } finally {
      makeBtn.disabled = false;
      makeBtn.replaceChildren(icon('send'), 'Créer le fichier');
    }
  }
}

function wireEvents() {
  const api = window.brique;
  // Output can still arrive for a terminal that was just closed: drop it.
  api.term.onData(({ id, data }) => { if (state.sessions.has(id) || helpers.has(id)) writeData(id, data); });
  // Requests waiting for an agent are typed by the PC (main delivery.js): a status here is only shown.
  api.term.onStatus(({ id, status: next, asking }) => {
    const session = state.sessions.get(id);
    if (!session) return;
    session.status = next;
    // Its CLI asks the person a question: « Attend ta réponse » (the status stays busy meanwhile).
    if (asking !== undefined) session.asking = Boolean(asking);
    update({ sessions: state.sessions });
  });
  api.term.onTrust(({ id, on }) => { if (state.sessions.has(id)) setTrust(id, on); });
  api.term.onSize(({ id, cols, rows }) => { if (state.sessions.has(id)) setAgentSize(id, cols, rows); });
  // Back on this page (window clicked, tablet tab shown again): the agents it shows take its size.
  window.addEventListener('focus', claimShown);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) claimShown(); });
  // A tablet back online (web/pont.js): what changed meanwhile is read again from the PC, which also hears again which
  // game this page shows (it forgot when the page went offline).
  window.addEventListener('brique:reconnecte', () => {
    if (state.project) window.brique.projects.shown(state.project.id);
    const games = new Set([...state.sessions.values()].filter((s) => s.meta?.kind === 'agent').map((s) => s.meta.projectId));
    if (state.project) games.add(state.project.id);
    for (const id of games) adoptRunning(id);
  });
  api.term.onExit(({ id, exitCode }) => {
    helpers.get(id)?.(exitCode);
    const session = state.sessions.get(id);
    if (session) { session.status = 'exited'; update({ sessions: state.sessions }); }
  });
  api.taches.onOpen?.(({ projectId }) => openMission(projectId));
  api.term.onOpen(({ projectId, id }) => openTalk(projectId, id));
  api.term.onFinished((meta) => {
    if (meta.projectId === state.project?.id) toast(`${meta.name} #${meta.number} a terminé.`, 'ok');
  });
  // Ctrl+K: go to a game, a tab or a page by typing a few letters.
  initPalette(PAGES);
}

async function init() {
  wireEvents();
  initSidebar(document.getElementById('sidebar'), { openProject, openTalk });
  initHud(document.getElementById('hud'), { openTalk, openMission });
  initUpdates();
  initAsks();
  // « Versions »: the history of the code stopped saving (Git refused): said once, the person can look in Historique.
  window.brique.versions?.onError?.(({ name, message }) => toast(`Historique de « ${name} » : la dernière version n’a pas pu être gardée (${message}). Tes fichiers sont intacts ; Brique réessaiera à la prochaine tâche.`, 'error', 12000));
  initTeam();
  initVoice();
  initDeleteGame();
  initFreshConversation();
  initIdeas();
  subscribe((_s, changes) => {
    if ('view' in changes || 'project' in changes || 'branche' in changes) route();
  });
  await refreshCatalog();
  // First launch: show the checklist before anything else.
  const facts = await window.brique.setup.facts().catch(() => ({ done: true }));
  if (!facts.done) state.view = 'setup';
  update({ view: state.view });
  route();
}

window.__brique = { state, update, openProject, openTalk, termSize: sizeOf };
init();
