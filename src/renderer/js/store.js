// Shared app state with a tiny subscribe/notify, plus helpers used by several views.

const listeners = new Set();

export const state = {
  view: 'home', // home | workspace | accounts | settings | skills | setup
  branche: 'ia', // the open tab of « Connexions »
  project: null,
  tab: 'swarm',
  catalog: [],
  sessions: new Map(), // terminal id -> { id, status, meta }
  copies: [], // the agents' own copies of the open project (changes.js)
  focusedId: null,
  nouvelle: false, // the page of a new conversation is shown, before its AI starts (newTalk)
  maximizedId: null, // agent pane shown alone, big (button on its head, or swipe between agents)
};

// How a project's AIs are shown: 'conversation', or 'terminal' (their real terminals, side by side). Kept on this device.
export function vue() {
  try { return localStorage.getItem('brique-vue') === 'terminal' ? 'terminal' : 'conversation'; } catch { return 'conversation'; }
}
export function setVue(value) {
  try { localStorage.setItem('brique-vue', value); } catch { /* private mode */ }
  update({ vue: value });
}

export function update(changes) {
  if (state.nouvelle && !('nouvelle' in changes) && (changes.focusedId || 'project' in changes)) changes = { ...changes, nouvelle: false };
  Object.assign(state, changes);
  for (const fn of listeners) { try { fn(state, changes); } catch (err) { console.error(err); } }
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Opens another game (app.js sets it: it owns openProject). True when that game is the open one after.
let gameOpener = null;
export function setGameOpener(fn) { gameOpener = fn; }
export async function openGame(projectId) {
  if (!projectId) return false;
  if (state.project?.id !== projectId && gameOpener) await gameOpener(projectId);
  return state.project?.id === projectId;
}

// Calls fn once when the open game is no longer projectId: a window about one game closes when the person opens
// another one, so its buttons never act on the wrong game. Returns the function that stops watching.
export function onGameLeft(projectId, fn) {
  const off = subscribe((s, changes) => {
    if ('project' in changes && s.project?.id !== projectId) { off(); fn(); }
  });
  return off;
}

export function projectSessions() {
  if (!state.project) return [];
  return [...state.sessions.values()]
    .filter((s) => s.meta.kind === 'agent' && s.meta.projectId === state.project.id)
    .sort((a, b) => a.meta.number - b.meta.number);
}

export function liveSessions() {
  return projectSessions().filter((s) => s.status !== 'exited');
}

// The AI started ahead, alone and not used yet: another one can still be picked.
export function spare() { const live = liveSessions(); return live.length === 1 && live[0].meta.prete ? live[0] : null; }

export function newTalk() {
  if (!state.project) { update({ view: 'home' }); return; }
  update({ view: 'workspace', tab: 'swarm', maximizedId: null, nouvelle: !spare() });
  document.querySelector('.send-bar textarea')?.focus();
}

export function agentInfo(agentId) {
  return state.catalog.find((a) => a.id === agentId) || { id: agentId, name: agentId, color: '#999', installed: false };
}
