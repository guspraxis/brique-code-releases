// Starting, stopping and restarting agents, and sending them requests (send bar, kits, toolbox, shop, plan...).
// The requests wait in the main process (delivery.js), which types each one once when its agent is ready, whatever
// pages are open (this window, tablets); the chief's team requests are handled there too, and so is each agent's
// record for « Reprendre » and « Relancer » (agent-records.js). This page shows the agents and how many requests wait
// for each.
import { state, update, liveSessions, projectSessions, agentInfo, vue } from './store.js';
import { toast, modal, h, icon } from './ui.js';
import { disposeTerm, setTrust as showTrust, setAgentSize, writeData } from './xterms.js';
import { readyToStart } from './helper-window.js';
import { noteSent, readable } from './chat.js';
import { nameIt } from './live.js';

const waiting = new Map(); // terminal id -> requests waiting for that agent (the main process's count)
const queues = new Map(); // terminal id -> [{ n, text }], the person's own

function setWaiting(id, count, items) {
  if (count > 0) waiting.set(id, count);
  else waiting.delete(id);
  if (items) queues.set(id, items);
}
export const queueOf = (id) => queues.get(id) || [];

// An agent this page shows: { id, meta, status, trust, asking, pending } from the main process. Known already: kept.
// asking: its CLI asks the person something (« Attend ta réponse »).
export function addSession(s, { quiet = false } = {}) {
  setWaiting(s.id, s.pending || 0, s.queue);
  if (s.trust) showTrust(s.id, true);
  setAgentSize(s.id, s.cols, s.rows);
  if (state.sessions.has(s.id)) return false;
  state.sessions.set(s.id, { id: s.id, meta: s.meta, status: s.status || 'starting', asking: Boolean(s.asking) });
  if (!quiet) update({ sessions: state.sessions });
  return true;
}

// This page stops showing an agent (closed here or on another page, replaced by « Relancer »).
export function forgetSession(id, { replacedBy = null } = {}) {
  if (!state.sessions.has(id)) return;
  state.sessions.delete(id);
  waiting.delete(id);
  queues.delete(id);
  const next = replacedBy && state.sessions.has(replacedBy) ? replacedBy : liveSessions()[0]?.id || null;
  if (state.focusedId === id) state.focusedId = next;
  if (state.maximizedId === id) state.maximizedId = replacedBy && state.sessions.has(replacedBy) ? replacedBy : null;
  update({ sessions: state.sessions, focusedId: state.focusedId, maximizedId: state.maximizedId });
  disposeTerm(id);
}

// The agents running on the PC for this game, as the PC has them: shown again with what their terminal printed so
// far (the tablet page reopened, the window reloaded, the tablet back online after missing events, the other screen
// resumed them), their status and how many requests wait; the ones closed meanwhile go.
export async function adoptRunning(projectId) {
  let running = [];
  try { running = await window.brique.term.list(projectId); } catch { return; }
  const ids = new Set(running.map((s) => s.id));
  for (const s of [...state.sessions.values()]) {
    if (s.meta.kind === 'agent' && s.meta.projectId === projectId && !ids.has(s.id)) forgetSession(s.id);
  }
  for (const s of running) {
    if (s.meta?.kind !== 'agent') continue;
    const known = state.sessions.get(s.id);
    if (known) { known.status = s.status; known.meta = s.meta; known.asking = Boolean(s.asking); addSession(s, { quiet: true }); continue; }
    if (s.status === 'exited') continue;
    await adopt(s);
  }
  update({ sessions: state.sessions });
}

// An agent already running that this page did not show: with what its terminal printed so far. Once: the game opened
// and the tablet back online at the same moment would write its terminal's text twice.
const adopting = new Set();
async function adopt(s) {
  if (adopting.has(s.id) || state.sessions.has(s.id)) return s.id;
  adopting.add(s.id);
  try { return await adoptNow(s); } finally { adopting.delete(s.id); }
}
async function adoptNow(s) {
  try {
    const snap = await window.brique.term.snapshot(s.id);
    if (snap?.buffer) writeData(s.id, snap.buffer);
  } catch { /* the live stream fills it */ }
  return addSession(s, { quiet: true });
}

// focus: show its pane right away. slot + resume + role + team: an agent of the game's records brought back in its
// own conversation with its saved role and team name (« Reprendre »). Without a role, the main process decides: the
// first agent of a game is its chief. beside: one started ahead and not used yet stays, instead of making room.
export async function startAgent(agentId, { resume = false, slot = null, role = null, team = null, reglage = null, conversation = null, focus = true, copie = false, beside = false } = {}) {
  const project = state.project;
  if (!project) return null;
  const info = agentInfo(agentId);
  if (!info.installed) {
    toast(`${info.name} n’est pas installé. Ouvre « Connexions » pour l’installer.`, 'error');
    return null;
  }
  // Not signed in: « Connecte ton IA » first (once per agent while Brique runs), or « Lancer quand même ».
  if (!(await readyToStart(agentId))) return null;
  try {
    const session = await window.brique.term.startAgent({ projectId: project.id, agentId, resume, slot, role, team, reglage, conversation, copie, beside, cols: 100, rows: 30 });
    // reused: that record's agent already runs (« Reprendre » on the other screen): shown as it is, never reset to
    // « starting ».
    if (session.reused && !state.sessions.has(session.id)) { await adopt(session); update({ sessions: state.sessions }); }
    else addSession(session);
    if (focus) update({ focusedId: session.id });
    return session.id;
  } catch (err) {
    toast(err.message, 'error');
    return null;
  }
}

// The main process passes the chief's role on and tells every page (term:meta).
export async function stopAgent(id) {
  if (!state.sessions.has(id)) return;
  forgetSession(id);
  await window.brique.term.kill(id).catch(() => {});
}

// « Relancer »: the same agent in its own conversation, keeping its role, team name and number. The requests that
// waited for it and the report its chief waits for follow it (main process).
export async function restartAgent(id) {
  const session = state.sessions.get(id);
  if (!session) return;
  const { projectId, agentId, slot, role, teamName } = session.meta;
  try {
    const fresh = await window.brique.term.restart({ id, projectId, agentId, slot, role, teamName, cols: 100, rows: 30 });
    addSession(fresh, { quiet: true });
    forgetSession(id, { replacedBy: fresh.id });
    update({ focusedId: fresh.id });
  } catch (err) {
    forgetSession(id);
    toast(err.message, 'error');
  }
}

// « Revenir ici »: the same AI, its conversation cut before that message. Returns the message.
export async function goBack(id, i, files) {
  const { session, text } = await window.brique.fil.goBack(id, i, { files, cols: 100, rows: 30 });
  addSession(session, { quiet: true });
  forgetSession(id, { replacedBy: session.id });
  update({ focusedId: session.id });
  return text;
}

// Its model and its effort (modele-ui.js): for that conversation, and for the next ones of that AI.
export async function chooseModel(agentId, reglage, id = null) {
  try {
    const next = await window.brique.agents.choose(agentId, reglage, { id, cols: 100, rows: 30 });
    if (next?.plusTard) { toast('Ce sera pour ta prochaine conversation avec cette IA.', 'ok'); return; }
    if (!next) return;
    addSession(next, { quiet: true });
    forgetSession(id, { replacedBy: next.id });
    update({ focusedId: next.id });
  } catch (err) { toast(err.message, 'error'); }
}

// « Pause »: every agent of the game keeps its conversation and stops; « Reprendre » brings them all back, even after
// the PC was turned off. Agents still working: wait for the end of their turn, or stop now.
export function pauseAgents() {
  const project = state.project;
  const live = liveSessions();
  if (!project || !live.length) return;
  const working = live.filter((s) => s.status === 'busy' || s.status === 'starting').length;
  const go = async (wait) => {
    m.close();
    toast(wait ? 'Pause dès que les IA ont fini leur tâche…' : 'Mise en pause des IA…', 'ok');
    try {
      const res = await window.brique.term.pause(project.id, { wait });
      if (res.project && state.project?.id === project.id) update({ project: { ...state.project, agents: res.project.agents } });
      toast(`${res.paused} agent${res.paused > 1 ? 's' : ''} en pause. « Reprendre » les ramène avec leur conversation.`, 'ok');
    } catch (err) { toast(err.message, 'error'); }
  };
  const m = modal({
    title: 'Mettre les IA en pause ?',
    body: [
      h('p', { style: { margin: 0 } }, 'Chaque conversation est gardée, puis les IA s’arrêtent. Tu reprends quand tu veux, même après un redémarrage du PC.'),
      working ? h('p', { class: 'faint', style: { margin: '8px 0 0' } }, `${working} agent${working > 1 ? 's travaillent' : ' travaille'} encore : sa tâche en cours serait coupée. Tu peux attendre qu’ils finissent.`) : null,
      h('p', { class: 'faint', style: { margin: '8px 0 0' } }, 'Reprendre une conversation relit tout son contexte : le lendemain c’est sans souci, après plusieurs jours ça peut entamer ton quota.'),
    ],
    footer: [
      h('div', { class: 'spacer' }),
      working ? h('button', { class: 'btn', onclick: () => go(true) }, 'Attendre qu’ils finissent') : null,
      h('button', { class: 'btn primary', onclick: () => go(false) }, icon('pause'), working ? 'Mettre en pause maintenant' : 'Mettre en pause'),
    ].filter(Boolean),
  });
}

// The paused session of the game shown, for the banner: { count, at } or null.
export function pausedSession(project = state.project) {
  const list = (project?.agents || []).filter((r) => r && typeof r === 'object' && r.pausedAt);
  return list.length ? { count: list.length, at: Math.max(...list.map((r) => r.pausedAt)) } : null;
}

export async function dropPausedSession() {
  const project = state.project;
  if (!project) return;
  try {
    const fresh = await window.brique.term.dropPause(project.id);
    if (fresh && state.project?.id === project.id) update({ project: { ...state.project, agents: fresh.agents } });
  } catch (err) { toast(err.message, 'error'); }
}

// « Reprendre » under way: a second click, or the other « Reprendre » button, gets the same one (never each agent twice).
let resuming = null;

// « Reprendre »: the chief of last time and the helpers that had a task unfinished, each in its own conversation.
// Nothing saved to bring back: an agent continues the game folder's latest conversation, as before.
export function resumeAgents() {
  if (!resuming) resuming = bringBack().finally(() => { resuming = null; });
  return resuming;
}

async function bringBack() {
  const project = state.project;
  if (!project) return;
  let plan = [];
  // This screen's mark: its « c'est fait » ends its own hold of « Reprendre », never the other screen's.
  const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  try { plan = await window.brique.term.resumePlan(project.id, token); } catch (err) { toast(err.message, 'error'); return; }
  // Already running (resumed from the other screen): shown here too.
  if (plan === null) { await adoptRunning(project.id); return; }
  try {
    if (!plan.length) {
      const agentId = preferredAgent();
      if (agentId) await startAgent(agentId, { resume: true });
      return;
    }
    let chief = false;
    for (const r of plan) {
      // Another game opened meanwhile: this game's agents must not start in it.
      if (state.project?.id !== project.id) break;
      // A chief that could not start (CLI uninstalled): the next agent takes the role.
      const role = r.role === 'main' || !chief ? 'main' : 'helper';
      const id = await startAgent(r.agentId, { resume: true, slot: r.slot, role, team: r.teamName, focus: role === 'main' });
      if (id && role === 'main') chief = true;
    }
  } finally {
    // The main process held this game's « Reprendre » until now (the other screen waited).
    window.brique.term.resumeDone(project.id, token).catch(() => {});
  }
}

function targetSession() {
  const live = liveSessions();
  return live.find((s) => s.id === state.focusedId)
    || live.find((s) => s.meta.role === 'main')
    || live[0]
    || null;
}

export function preferredAgent() {
  const last = [...(state.project?.agents || [])].reverse().find((r) => r?.role === 'main')?.agentId;
  return [last, 'claude', 'codex', 'agy', 'gemini', 'opencode'].find((id) => id && agentInfo(id).installed) || null;
}

// The agent askAgent starts when none runs, one per game: a second request meanwhile (a second click while the sign-in
// check takes a few seconds, another button) goes to that same agent, never starts a second one.
const firstStart = new Map(); // projectId -> Promise of the new agent's terminal id (null: it did not start)
export function startFirstAgent(agentId, opts) {
  const key = state.project?.id;
  if (!firstStart.has(key)) firstStart.set(key, startAgent(agentId, opts).finally(() => firstStart.delete(key)));
  return firstStart.get(key);
}

// Sends a request to an agent: the one given (sessionId), else the focused one (or the chief). Starts an agent if
// none runs. quiet: a note from Brique itself (no tab switch, no toast; it may go together with other notes).
// stay: the page shown stays. fresh: a new conversation, even when others are open.
export async function askAgent(text, { sessionId = null, agentId = null, fresh = false, quiet = false, stay = false, copie = false } = {}) {
  const chosen = sessionId ? state.sessions.get(sessionId) : null;
  // A note for one agent never goes to another one instead.
  if (quiet && sessionId && (!chosen || chosen.status === 'exited')) return false;
  let target = chosen && chosen.status !== 'exited' ? chosen : targetSession();
  // A note from Brique with no agent running: nobody to tell, do not start one just for it.
  if (!target && quiet) return false;
  if (!target || fresh || (agentId && target.meta.prete && target.meta.agentId !== agentId)) {
    const who = agentId || preferredAgent();
    if (!who) {
      toast('Aucune IA installée. Ouvre « Connexions » pour en ajouter une.', 'error');
      return false;
    }
    const id = await startFirstAgent(who, { copie });
    if (!id) return false;
    target = state.sessions.get(id);
    if (!target) return false;
  }
  let res;
  try {
    res = await window.brique.term.ask(target.id, text, { quiet });
  } catch (err) {
    // On a tablet, a request that could not reach the PC is said, never lost silently (the send bar keeps it).
    const cut = err?.name === 'TypeError';
    if (!quiet) toast(cut ? `La demande n’est pas partie : le PC ne répond pas. Renvoie-la quand la connexion revient.` : err.message, 'error', 9000);
    return false;
  }
  setWaiting(target.id, res.pending);
  if (!quiet) noteSent(target.id, text);
  if (quiet) { update({ sessions: state.sessions }); return true; }
  update({ ...(stay ? {} : { tab: 'swarm' }), focusedId: target.id, sessions: state.sessions });
  if (stay) return true;
  // The conversation shows it by itself.
  if (vue() !== 'terminal' && readable(target)) return true;
  if (res.status !== 'ready' || res.ahead > 0) toast(`Demande envoyée à ${target.meta.name} dès qu’elle est prête.`);
  else toast(`Demande envoyée à ${target.meta.name} #${target.meta.number}.`, 'ok');
  return true;
}

// An earlier conversation, opened again.
let reopening = false;
export async function reopenTalk(c) {
  if (reopening) return;
  reopening = true;
  update({ view: 'workspace', tab: 'swarm' });
  try { await startAgent(c.agentId, { conversation: c.id }); } finally { reopening = false; }
}

// « Lancer »: a new agent for each request, one start after the other however fast they are asked. The page shown stays.
let starting = Promise.resolve();
export function launchAgent(text, { agentId = null, copie = false, step = null } = {}) {
  const pid = state.project?.id;
  const go = async () => {
    const who = agentId || preferredAgent();
    if (!who) { toast('Aucune IA installée. Ouvre « Connexions » pour en ajouter une.', 'error'); return null; }
    if (state.project?.id !== pid) return null;
    const id = await startAgent(who, { copie });
    // Its name on the task before it reads anything.
    if (id) nameIt(id, step || text);
    if (id && step) await window.brique.projects.give(pid, id, step).catch((err) => toast(err.message, 'error'));
    return id && await askAgent(text, { sessionId: id, stay: true }) ? id : null;
  };
  const mine = starting.then(go);
  starting = mine.catch(() => {});
  return mine;
}

const shared = (text, others) => (others.length
  ? `${text}\n\n(Brique : ce message part aussi à ${others.join(', ')}. Si c’est un travail à faire, partagez-le au lieu de le faire tous : regarde l’équipe avec l’outil equipe du serveur Brique, prends une part que personne n’a (action "prendre"), et laisse les autres parts.)`
  : text);

// « Envoyer à tous »: the same request typed to every running agent of the game, one message for the person. With
// several agents, each is told who else got it, so a piece of work is shared out instead of done by all of them
// (measured on a real game: 52 times the same request to several agents, then the same scripts changed by two).
export async function askAll(text) {
  const live = liveSessions();
  let sent = 0;
  const names = live.map((s) => `${s.meta.name} #${s.meta.number}`);
  for (const s of live) {
    const me = `${s.meta.name} #${s.meta.number}`;
    const others = names.filter((n) => n !== me);
    try { const res = await window.brique.term.ask(s.id, shared(text, others), { quiet: false }); setWaiting(s.id, res.pending); sent++; } catch { /* said below */ }
  }
  update({ sessions: state.sessions });
  if (sent) toast(`Demande envoyée à ${sent} IA.`, 'ok');
  else toast('La demande n’est partie chez aucune IA.', 'error');
  return sent > 0;
}

// The main process tells every page what happens to the agents, whoever caused it (this page, a tablet, the chief).
export function initTeam() {
  const { term, team } = window.brique;
  term.onStarted((s) => { if (s.meta?.kind === 'agent' && s.meta.projectId === state.project?.id) addSession(s); });
  term.onClosed(({ id, replacedBy }) => forgetSession(id, { replacedBy }));
  term.onMeta(({ id, meta }) => {
    const s = state.sessions.get(id);
    if (!s) return;
    s.meta = meta;
    update({ sessions: state.sessions });
  });
  term.onQueue(({ id, count, items }) => {
    setWaiting(id, count, items);
    if (state.sessions.has(id)) update({ sessions: state.sessions });
  });
  team.onNews(({ projectId, text }) => { if (projectId === state.project?.id) toast(text, 'ok', 6000); });
  team.onReport(({ projectId, name }) => {
    // The line above the request bar says it for the helpers of « Orchestrateur ».
    if (projectId === state.project?.id && !projectSessions().some((s) => s.meta.teamName === name && s.meta.taille)) toast(`L’aide « ${name} » a fini : son rapport est transmis au chef.`, 'ok', 5000);
  });
  team.onError(({ projectId, error }) => { if (projectId === state.project?.id) toast(error, 'error', 8000); });
}

export function pendingCount(id) {
  return waiting.get(id) || 0;
}

export { projectSessions };
