// The AIs open in every project: for the sidebar, the projects page, « En direct » and the line at the bottom.
import { state } from './store.js';
import { hasTrustPrompt } from './xterms.js';

let all = []; // { id, projectId, project, agentId, number, teamName, status, asking }
const done = new Set(); // finished since the person last read them
const titles = new Map(); // terminal id -> what its conversation is about
const readAt = new Map(); // project id -> when its titles were read
const old = new Set(); // their conversation may be another one now (/clear)
const listeners = new Set();
const { term, fil } = window.brique;

export const liveAll = () => all;
export const liveOf = (projectId) => all.filter((s) => s.projectId === projectId);
export const titleOf = (s) => titles.get(s.id) || '';
// Its title until its conversation has one.
export function nameIt(id, title) { if (!titles.get(id)) { titles.set(id, title.split('\n')[0].slice(0, 80)); old.add(id); } }
export const isDone = (s) => done.has(s.id) && !s.asking && s.status === 'ready';
export function onLive(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// [dot, words]
export function says(s) {
  if (s.status === 'exited') return ['red', 'arrêté'];
  if (hasTrustPrompt(s.id)) return ['yellow pulse', 'attend ton accord'];
  if (s.asking) return ['yellow pulse', 'attend ta réponse'];
  if (s.meta?.limite && s.status === 'ready') return ['yellow', 'limite atteinte'];
  return { busy: ['orange pulse', 'travaille'], starting: ['yellow pulse', 'démarre'] }[s.status] || ['green', isDone(s) ? 'a fini' : 'prêt'];
}

// The conversation in front of the person.
export const reading = () => (state.view === 'workspace' && state.tab === 'swarm' && state.sessions.get(state.focusedId)?.meta.projectId === state.project?.id ? state.focusedId : null);
export const markRead = () => done.delete(reading());
const tell = () => { for (const fn of listeners) { try { fn(); } catch (err) { console.error(err); } } };

let soon = null;
export function loadLive() {
  soon ||= setTimeout(async () => {
    soon = null;
    all = await term.everywhere().catch(() => []);
    for (const id of done) if (!all.some((s) => s.id === id)) done.delete(id);
    tell();
    readTitles();
  }, 100);
}

async function readTitles() {
  const wanted = [...new Set(all.filter((s) => (!titles.get(s.id) || old.has(s.id)) && s.status !== 'starting').map((s) => s.projectId))].filter((pid) => Date.now() - (readAt.get(pid) || 0) > 4000);
  for (const pid of wanted) {
    readAt.set(pid, Date.now());
    for (const c of await fil.list(pid).catch(() => [])) if (c.terminal && c.title) { titles.set(c.terminal, c.title); old.delete(c.terminal); }
  }
  if (wanted.length) tell();
}

for (const on of ['onStatus', 'onStarted', 'onClosed', 'onMeta', 'onExit']) term[on](loadLive);
term.onFinished(({ id }) => { old.add(id); if (reading() !== id) done.add(id); loadLive(); });
loadLive();
