// The agents of a game, kept in brique.json ("agents") by the main process so « Reprendre » and « Relancer » bring each
// one back with its own conversation, its role and its team name. Before, the game kept only agent names and every agent
// continued the folder's latest conversation (7 Claude agents of one game re-sent the same one, 7 times the cost).
// A record: { slot, agentId, role: 'main' | 'helper', teamName, number, espace, sessionId, pending, startedAt, endedAt, clearedAt }
//   slot: the record's id (BRIQUE_SLOT in the agent's environment: the game hook notes there which conversation the agent
//         is in, .brique/sessions/<slot>.json, as /clear changes it);
//   mode: 'eco' | 'normal' | 'fond' (modes.js);
//   espace: the number of the agent's own copy of the project (espaces.js), where its CLI runs;
//   pending: a helper given a team task and no report yet; endedAt: the agent stopped by itself (crash, /exit);
//   clearedAt: Brique typed a new-conversation command (/clear, /new).
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { claudeFolder } = require('./task-log');
const { placeOf } = require('./espaces');

const MAX_HELPERS = 4;
const MAX_PAUSED = 8; // agents a paused session brings back
const SESSION_ID = /^[0-9a-f-]{8,64}$/i;
// A slot names a file of the game's .brique/sessions (as in the game hook, agent-hook.js sessionFile): no "..", no "\".
const SLOT = /^[\w-]{1,40}$/;
const isSlot = (slot) => typeof slot === 'string' && SLOT.test(slot);

function newSlot() { return crypto.randomBytes(5).toString('hex'); }

// Records of a game. A game saved by an older Brique has agent names only: its first agent was the chief.
// A record whose slot could lead out of the sessions folder is dropped: brique.json is a plain file of the game folder.
function read(project) {
  const list = Array.isArray(project && project.agents) ? project.agents : [];
  return list.map((r, i) => {
    if (typeof r === 'string') return { slot: `ancien-${i}`, agentId: r, role: i === 0 ? 'main' : 'helper', legacy: true };
    return r && typeof r === 'object' && typeof r.agentId === 'string' && isSlot(r.slot) ? { ...r } : null;
  }).filter(Boolean);
}

function sessionsDir(dir) { return path.join(dir, '.brique', 'sessions'); }

// The hook's note of that agent, always right inside the sessions folder; null for a slot that is not one.
function noteFile(dir, slot) {
  const file = path.join(sessionsDir(dir), `${slot}.json`);
  return isSlot(slot) && path.dirname(file) === sessionsDir(dir) ? file : null;
}

// The conversation the agent was last in: the one the game hook saw (after a /clear, a new one), else the one Brique
// gave it at start. null when Brique typed a new-conversation command the hook never saw (better a fresh conversation
// than the long one the person cleared).
function currentSessionId(dir, record) {
  let seen = null;
  const file = noteFile(dir, record.slot);
  try { if (file) seen = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* not seen */ }
  const id = seen && SESSION_ID.test(String(seen.sessionId || '')) ? seen.sessionId : null;
  if (record.clearedAt && !(seen && seen.at >= record.clearedAt)) return null;
  return id || (SESSION_ID.test(String(record.sessionId || '')) ? record.sessionId : null);
}

// Claude Code writes a conversation only once it got a message: an id it never used cannot be resumed.
function claudeTranscript(dir, id, home = os.homedir()) {
  const base = process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  return path.join(base, 'projects', claudeFolder(path.resolve(dir)), `${id}.jsonl`);
}

function firstLine(file, max = 1024 * 1024) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(Math.min(max, fs.fstatSync(fd).size));
    fs.readSync(fd, buf, 0, buf.length, 0);
    const text = buf.toString('utf8');
    return JSON.parse(text.slice(0, text.indexOf('\n') >= 0 ? text.indexOf('\n') : text.length));
  } catch { return null; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* closed */ } }
}

// Codex names each conversation file after the moment it began (local time) and writes the folder it ran in on its first
// line. The conversation of a Codex agent Brique started at `since` in `dir`: the first one begun from then on that no
// other agent of the game claims.
function codexSessionId(dir, since, { until = Date.now(), claimed = [], home = os.homedir() } = {}) {
  const root = path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'sessions');
  const pad = (n) => String(n).padStart(2, '0');
  const folders = new Set();
  for (let t = since - 86400000; t <= until + 86400000; t += 86400000) {
    const d = new Date(t);
    folders.add(path.join(root, String(d.getFullYear()), pad(d.getMonth() + 1), pad(d.getDate())));
    if (folders.size > 8) break;
  }
  const same = (a) => path.resolve(String(a || '')).toLowerCase() === path.resolve(dir).toLowerCase();
  const found = [];
  for (const folder of folders) {
    let names = [];
    try { names = fs.readdirSync(folder); } catch { continue; }
    for (const name of names) {
      const m = /^rollout-(\d{4})-(\d\d)-(\d\d)T(\d\d)-(\d\d)-(\d\d)-([0-9a-f-]{36})\.jsonl$/i.exec(name);
      if (!m) continue;
      const at = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
      if (at < since - 5000 || at > until + 5000) continue;
      const meta = firstLine(path.join(folder, name));
      const p = meta && meta.type === 'session_meta' ? meta.payload || {} : null;
      const id = p && String(p.id || p.session_id || m[7]);
      if (!p || !same(p.cwd) || claimed.includes(id)) continue;
      found.push({ at, id });
    }
  }
  found.sort((a, b) => a.at - b.at);
  return found.length ? found[0].id : null;
}

// What « Reprendre » relaunches: the chief, and the helpers that still had a team task when Brique closed (each in its
// own conversation, else they are better started again by the chief). Every other record is dropped, so the list never
// grows. Returns [{ slot, agentId, role, teamName }] and the records to keep.
function resumePlan(project, { home = os.homedir(), now = Date.now() } = {}) {
  const all = read(project);
  if (!all.length) return { plan: [], keep: [] };
  // A paused session (« Pause »): every agent paused comes back, each in its own conversation, chief first.
  const pausedList = all.filter((r) => r.pausedAt && !r.legacy);
  if (pausedList.length) {
    const ordered = [...pausedList].sort((a, b) => (b.role === 'main') - (a.role === 'main') || (a.number || 0) - (b.number || 0));
    const back = [];
    for (const r of ordered.slice(0, MAX_PAUSED)) {
      // Still paused until it really starts (startAgentFor clears it per agent): a « Reprendre » stopped half-way
      // leaves the others paused, for the next one.
      const { endedAt, closedAt, ...rec } = r;
      back.push(rec);
    }
    if (!back.some((r) => r.role === 'main')) back[0].role = 'main';
    return { plan: back.map((r) => ({ slot: r.slot, agentId: r.agentId, role: r.role, teamName: r.teamName || null })), keep: back };
  }
  const chief = all.filter((r) => r.role === 'main').sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))[0] || all[0];
  const keep = [{ ...chief, role: 'main' }];
  const claimed = () => keep.map((r) => r.sessionId).filter(Boolean);
  // The chief's Codex conversation first (when not found yet: it may have got its first message after the last look),
  // so a helper started a moment after it never takes it.
  if (keep[0].agentId === 'codex' && !keep[0].sessionId && !keep[0].legacy && keep[0].startedAt) {
    keep[0].sessionId = codexSessionId(placeOf(project, keep[0]), keep[0].startedAt, { until: keep[0].endedAt || now, claimed: claimed(), home }) || undefined;
  }
  for (const r of all) {
    if (r === chief || r.role === 'main' || r.legacy || !r.pending || r.endedAt || keep.length > MAX_HELPERS) continue;
    if (r.agentId === 'claude') {
      const id = currentSessionId(project.dir, r);
      if (id && fs.existsSync(claudeTranscript(placeOf(project, r), id, home))) keep.push(r);
    } else if (r.agentId === 'codex') {
      const id = r.sessionId || codexSessionId(placeOf(project, r), r.startedAt || 0, { until: r.endedAt || now, claimed: claimed(), home });
      if (id) keep.push({ ...r, sessionId: id });
    }
  }
  // An old game's chief gets a record of its own from now on.
  if (keep[0].legacy) keep[0].slot = newSlot();
  return { plan: keep.map((r) => ({ slot: r.slot, agentId: r.agentId, role: r.role, teamName: r.teamName || null })), keep };
}

// How to start this record's agent. { sessionId, resume } for agents.launchCommand.
// resume: « Reprendre » / « Relancer ». A Claude agent without a usable conversation starts a new one with a new id;
// Antigravity can only continue the folder's latest conversation: the chief's, or the one of the agent's own copy.
function startSession(project, record, { resume = false, home = os.homedir(), all = [] } = {}) {
  const { agentId } = record;
  if (agentId === 'claude') {
    if (resume && record.legacy) return { resume: true, sessionId: null };
    const id = resume ? currentSessionId(project.dir, record) : null;
    if (id && fs.existsSync(claudeTranscript(placeOf(project, record), id, home))) return { resume: true, sessionId: id };
    return { resume: false, sessionId: crypto.randomUUID() };
  }
  if (agentId === 'codex' && resume) {
    const claimed = all.filter((r) => r.slot !== record.slot).map((r) => r.sessionId).filter(Boolean);
    const id = record.sessionId || (record.startedAt && !record.legacy
      ? codexSessionId(placeOf(project, record), record.startedAt, { until: record.endedAt || Date.now(), claimed, home }) : null);
    if (id) return { resume: true, sessionId: id };
    return record.role === 'main' ? { resume: true, sessionId: null } : { resume: false, sessionId: null };
  }
  if (agentId === 'agy' && resume && (record.role === 'main' || record.espace)) return { resume: true, sessionId: null };
  return { resume: false, sessionId: null };
}

// An agent's note is named after its slot (newSlot, or ancien-<n> for an old game's list). The hook keeps its notes of
// each conversation there too (luau-<id>.json, essai-<id>.json): never removed while the conversation may use them.
const SLOT_NOTE = /^(?:[0-9a-f]{10}|ancien-\d+)\.json$/;
const HOOK_NOTE = /^(?:luau|essai)-[\w-]+\.json$/;
const OLD_HOOK_NOTE_MS = 3 * 24 * 3600 * 1000;

// Removes the hook's notes of agents no longer listed, and its notes of conversations untouched for days (only files
// right inside the sessions folder).
function cleanSessions(dir, records, now = Date.now()) {
  const slots = new Set(records.map((r) => `${r.slot}.json`));
  let names = [];
  try { names = fs.readdirSync(sessionsDir(dir)); } catch { return; }
  for (const f of names) {
    const file = path.join(sessionsDir(dir), f);
    if (slots.has(f) || path.dirname(file) !== sessionsDir(dir)) continue;
    try {
      if (SLOT_NOTE.test(f) || (HOOK_NOTE.test(f) && now - fs.statSync(file).mtimeMs > OLD_HOOK_NOTE_MS)) fs.rmSync(file, { force: true });
    } catch { /* a folder, or in use: left */ }
  }
}

// The conversation Brique gives a Claude agent at start: noted like the hook would, so an older note never wins.
function noteStart(dir, record, sessionId, now = Date.now()) {
  const file = noteFile(dir, record.slot);
  if (!file) return;
  try {
    if (!sessionId) { fs.rmSync(file, { force: true }); return; }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ sessionId, at: now, source: 'brique' }));
  } catch { /* the hook notes it at the first request */ }
}

// ---- Saving (projects: projects.js, given by the caller) ----
function save(projects, projectId, list) {
  const project = projects.get(projectId);
  if (!project) return [];
  try { projects.update(projectId, { agents: list }); } catch { return list; }
  cleanSessions(project.dir, list);
  return list;
}

// fn(records, project) -> the new records.
function change(projects, projectId, fn) {
  const project = projects && projectId ? projects.get(projectId) : null;
  if (!project) return [];
  return save(projects, projectId, fn(read(project), project) || []);
}

function patch(projects, projectId, slot, changes) {
  if (!slot) return [];
  return change(projects, projectId, (list) => list.map((r) => (r.slot === slot ? { ...r, ...changes } : r)));
}

// The agent stopped by itself (crash, /exit): kept, with the conversation it was in.
function ended(projects, meta, now = Date.now()) {
  if (!meta || meta.kind !== 'agent' || !meta.slot) return [];
  return change(projects, meta.projectId, (list, project) => list.map((r) => (r.slot === meta.slot
    ? { ...r, endedAt: now, sessionId: currentSessionId(project.dir, r) || r.sessionId } : r)));
}

// The person closed an agent: it does not come back with « Reprendre », except a chief left alone (its conversation is
// the one to resume). heir: the agent that becomes chief (its record takes the role).
function closed(projects, meta, heir = null, now = Date.now()) {
  if (!meta || meta.kind !== 'agent' || !meta.slot) return [];
  return change(projects, meta.projectId, (list, project) => list.flatMap((r) => {
    if (heir && r.slot === heir.slot) return [{ ...r, role: 'main', teamName: undefined, pending: false }];
    if (r.slot !== meta.slot) return [r];
    return meta.role === 'main' && !heir ? [{ ...r, closedAt: now, sessionId: currentSessionId(project.dir, r) || r.sessionId }] : [];
  }));
}

// « Pause »: these agents stop now and come back with « Reprendre » (resumePlan), each in the conversation it was in,
// even after the PC was turned off. A Codex conversation is found now, while its start time is fresh.
function paused(projects, projectId, slots, now = Date.now(), home = os.homedir()) {
  const set = new Set(slots);
  return change(projects, projectId, (list, project) => {
    const claimed = list.map((r) => r.sessionId).filter(Boolean);
    return list.map((r) => {
      if (!set.has(r.slot)) return r;
      let sessionId = currentSessionId(project.dir, r) || r.sessionId;
      if (r.agentId === 'codex' && !sessionId && r.startedAt) sessionId = codexSessionId(placeOf(project, r), r.startedAt, { until: now, claimed, home }) || undefined;
      // Two Codex agents started together never get the same conversation.
      if (sessionId) claimed.push(sessionId);
      return { ...r, pausedAt: now, sessionId };
    });
  });
}

// The paused session of a game, for the banner: { count, at, agents } or null.
function pauseInfo(project) {
  const list = read(project).filter((r) => r.pausedAt);
  return list.length ? { count: list.length, at: Math.max(...list.map((r) => r.pausedAt)), agents: list.map((r) => r.agentId) } : null;
}

// « Supprimer » the paused session: the agents will start fresh (their records stay, without the pause).
function dropPause(projects, projectId) {
  return change(projects, projectId, (list) => list.map(({ pausedAt, ...r }) => r));
}

// Each CLI's command for a new conversation, typed by Brique (« Nouvelle conversation », fresh-conversation.js).
const NEW_CHAT = { claude: '/clear', codex: '/new' };

// That agent is in a new conversation from now on: « Reprendre » must not reopen the long one it left. Claude: the hook
// notes the new id (clearedAt guards against a missed note); Codex: its next conversation file is the one, from now.
function cleared(projects, meta, now = Date.now()) {
  if (!meta || meta.kind !== 'agent' || !meta.slot) return [];
  if (meta.agentId === 'claude') return patch(projects, meta.projectId, meta.slot, { clearedAt: now });
  if (meta.agentId === 'codex') return patch(projects, meta.projectId, meta.slot, { sessionId: undefined, startedAt: now });
  return [];
}

module.exports = {
  read, newSlot, currentSessionId, claudeTranscript, codexSessionId, resumePlan, startSession, cleanSessions, noteStart, save, change,
  patch, ended, closed, cleared, paused, pauseInfo, dropPause, NEW_CHAT, MAX_HELPERS, MAX_PAUSED,
};
