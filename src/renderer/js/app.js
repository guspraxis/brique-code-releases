// Brique window: routing between Home, a project's workspace and the AI accounts page.
import { initUpdates } from './update-ui.js';
import { h, icon, toast, modal } from './ui.js';
import { state, update, subscribe, setGameOpener } from './store.js';
import { writeData, setTrust, claimShown, sizeOf, setAgentSize } from './xterms.js';
import { askAgent, initTeam, adoptRunning } from './agents.js';
import { renderHome } from './home.js';
import { renderWorkspace, PAGES } from './workspace.js';
import { initPalette, showHelp } from './help.js';
import { renderAccounts, refreshCatalog, helpers } from './accounts.js';
import { initVoice } from './voice-ui.js';
import { renderSetup } from './setup.js';
import { initAsks } from './asks-ui.js';
import { initDeleteGame } from './delete-game.js';
import { initFreshConversation } from './fresh-conversation.js';
import { initIdeas } from './memory.js';

const app = document.getElementById('app');
const crumbs = document.getElementById('crumbs');
const status = document.getElementById('titlebar-status');
let cleanup = null;
let shownView = null;

function route() {
  if (shownView === viewKey()) return;
  shownView = viewKey();
  try { cleanup?.(); } catch (err) { console.error(err); }
  cleanup = null;
  try { cleanup = page(); } catch (err) {
    console.error(err);
    app.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Cet écran a planté'), h('p', { class: 'muted' }, 'Tes IA continuent de travailler. L’erreur est notée dans le journal.'),
      h('div', { class: 'row', style: { justifyContent: 'center' } }, h('button', { class: 'btn primary', onclick: () => location.reload() }, 'Recharger'),
        state.view === 'home' ? null : h('button', { class: 'btn', onclick: () => update({ view: 'home' }) }, 'Accueil'))));
  }
  renderCrumbs();
}

function page() {
  if (state.view === 'workspace' && state.project) return renderWorkspace(app, { openProject, share: shareGame });
  if (state.view === 'accounts') return renderAccounts(app, { back: () => update({ view: state.project ? 'workspace' : 'home' }) });
  if (state.view === 'setup') return renderSetup(app, { done: () => update({ view: state.project ? 'workspace' : 'home' }) });
  return renderHome(app, { openProject });
}

function viewKey() {
  return `${state.view}:${state.project?.id || ''}`;
}

// Two games clicked one after the other: only the last one asked for opens (the first answer can come back last).
let openSeq = 0;
export async function openProject(project, { firstPrompt = null } = {}) {
  const seq = ++openSeq;
  try {
    const opened = await window.brique.projects.open(project.id);
    if (seq !== openSeq) return;
    window.brique.projects.shown(opened.id);
    // Agents already running on the PC for this game (the tablet page reopened, or the window reloaded): shown again.
    await adoptRunning(opened.id);
    if (seq !== openSeq) return;
    update({ project: opened, view: 'workspace', tab: 'swarm' });
    if (firstPrompt) askAgent(firstPrompt);
  } catch (err) {
    toast(err.message, 'error');
  }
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
      h('p', { style: { margin: 0 } }, 'Brique crée un fichier .zip à envoyer. Ton ami l’ouvre dans Brique (Accueil › Ouvrir un projet partagé) : il retrouve le projet avec sa mémoire, et ses agents savent tout ce qui a été fait. Tes clés et tes comptes ne sont jamais dedans.'),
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

function renderCrumbs() {
  const parts = [h('button', { class: `crumb${state.view === 'home' ? ' current' : ''}`, onclick: () => update({ view: 'home' }) }, icon('home'), 'Accueil')];
  if (state.project && state.view !== 'home') {
    parts.push(h('span', { class: 'sep' }, '›'),
      h('button', { class: `crumb${state.view === 'workspace' ? ' current' : ''}`, onclick: () => update({ view: 'workspace' }) }, icon('folder'), state.project.name));
  }
  if (state.view === 'accounts') parts.push(h('span', { class: 'sep' }, '›'), h('span', { class: 'crumb current' }, 'Comptes IA'));
  if (state.view === 'setup') parts.push(h('span', { class: 'sep' }, '›'), h('span', { class: 'crumb current' }, 'Bien démarrer'));
  crumbs.replaceChildren(...parts);
}

function renderStatus() {
  const all = [...state.sessions.values()].filter((x) => x.meta.kind === 'agent' && x.status !== 'exited');
  // An agent asking the person (a permission in its pane) waits for them: said first, from any tab.
  const asking = all.filter((x) => x.asking).length;
  const busy = all.filter((x) => x.status === 'busy' && !x.asking).length;
  const agentsChip = all.length
    ? h('span', { class: 'chip' }, h('span', { class: `dot ${asking ? 'yellow pulse' : busy ? 'orange pulse' : 'green'}` }),
      asking ? h('b', {}, `${asking} attend${asking > 1 ? 'ent' : ''} ta réponse`) : busy ? h('b', {}, `${busy} au travail`) : 'Agents prêts',
      ` · ${all.length} agent${all.length > 1 ? 's' : ''}`)
    : null;
  status.replaceChildren(agentsChip || '');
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
  api.term.onFinished((meta) => {
    if (meta.projectId === state.project?.id) toast(`${meta.name} #${meta.number} a terminé.`, 'ok');
  });
  document.getElementById('go-home').addEventListener('click', () => update({ view: 'home' }));
  document.getElementById('open-accounts').addEventListener('click', () => update({ view: 'accounts' }));
  document.getElementById('open-help').addEventListener('click', showHelp);
  // Ctrl+K: go to a game, a tab or a page by typing a few letters.
  initPalette(PAGES);
  initBigScreen();
}

// « Grand écran »: only the work shows (no top bar, no right panels), and the browser goes full screen when it can.
// A floating button brings everything back. Remembered on this device.
function initBigScreen() {
  const html = document.documentElement;
  const exit = h('button', { class: 'btn primary small big-exit', onclick: () => set(false) }, icon('shrink'), 'Quitter le grand écran');
  document.body.append(exit);
  const refitAll = () => setTimeout(() => window.dispatchEvent(new Event('resize')), 80);
  function set(on) {
    html.classList.toggle('grand-ecran', on);
    try { localStorage.setItem('brique-grand-ecran', on ? '1' : ''); } catch { /* private mode */ }
    const el = document.documentElement;
    if (on && !document.fullscreenElement) (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el)?.catch?.(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    refitAll();
  }
  document.getElementById('big-screen').addEventListener('click', () => set(!html.classList.contains('grand-ecran')));
  // Leaving the browser's full screen (Échap, swipe) leaves Brique's too.
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && html.classList.contains('grand-ecran')) set(false); });
  let saved = '';
  try { saved = localStorage.getItem('brique-grand-ecran') || ''; } catch { /* private mode */ }
  if (saved) { html.classList.add('grand-ecran'); refitAll(); }
}

async function init() {
  wireEvents();
  initUpdates();
  initAsks();
  // « Versions »: the history of the code stopped saving (Git refused): said once, the person can look in Historique.
  window.brique.versions?.onError?.(({ name, message }) => toast(`Historique de « ${name} » : la dernière version n’a pas pu être gardée (${message}). Tes fichiers sont intacts ; Brique réessaiera à la prochaine tâche.`, 'error', 12000));
  const openById = async (id) => { const p = (await window.brique.projects.list()).find((x) => x.id === id); if (p) await openProject(p); };
  setGameOpener(openById);
  initTeam();
  initVoice();
  initDeleteGame();
  initFreshConversation();
  initIdeas();
  subscribe((_s, changes) => {
    if ('view' in changes || 'project' in changes) route();
    if ('sessions' in changes || 'view' in changes || 'project' in changes) renderStatus();
  });
  await refreshCatalog();
  // First launch: show the checklist before anything else.
  const facts = await window.brique.setup.facts().catch(() => ({ done: true }));
  if (!facts.done) state.view = 'setup';
  route();
  renderStatus();
}

window.__brique = { state, update, openProject, termSize: sizeOf };
init();
