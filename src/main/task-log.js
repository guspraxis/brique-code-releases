// Task history per game (.brique/historique.json): each time an agent works (busy -> ready), what it was
// asked, how long it took, and what it cost on the person's plan when the CLI tells us:
// - Claude Code: tokens, from its transcripts (~/.claude/projects/<folder>/*.jsonl and their sub-agents, usage per API
//   call). The game hook notes which transcript is this terminal's (.brique/terminaux/<terminal>.json, agent-hook.js),
//   so with several agents in the game a task counts only its own agent;
// - Codex: tokens and the share of the 5-hour / weekly limit used, from ~/.codex/sessions (token_count events).
// Transcripts reach hundreds of Mo: only what a task appended is read (sizes noted when it began), in chunks, without
// stopping the window.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { readJson, writeJsonAtomic, setAside } = require('./json-file');
const log = require('./log');
const { usageCost } = require('./agent-hook');
const { placeOf } = require('./espaces');
const { short } = require('./souvenirs');

const KEEP = 5000; // the task count in « Historique » comes from here
// Written without indentation: up to 5000 tasks, rewritten when a task starts, ends, gets its tokens or its copy.
const WRITE = { space: 0 };
const MARGIN_MS = 3000;
// Codex: how far before the task to look for the plan share it had when the task began.
const BACK = 256 * 1024;

function claudeFolder(dir) {
  return dir.replace(/[^a-zA-Z0-9]/g, '-');
}

// A task's id: when it began and its terminal. The copy of the scripts made before it has the same name (snapshots.js).
// byBrique: the task starts with a note of Brique's (a helper's brief, a report, an image placed...), not a request of
// the person: "-b" at the end, so its copy is kept apart and never pushes the person's own copies out.
function taskId(terminalId, { byBrique = false } = {}) {
  return `${Date.now().toString(36)}-${terminalId}${byBrique ? '-b' : ''}`;
}

// Every line from byte `from`, the last one too when the file does not end with a newline (it is only counted when it
// is whole JSON). game-totals.js reads in 4 Mo chunks and lets the window breathe between them; required when used, as
// it needs claudeFolder from this file.
async function readLines(file, from, onLine) {
  const done = await require('./game-totals').readLines(file, from, onLine);
  const handle = await fs.promises.open(file, 'r');
  try {
    const size = (await handle.stat()).size;
    if (size <= done || size - done > 4 * 1024 * 1024) return;
    const buf = Buffer.alloc(size - done);
    const { bytesRead } = await handle.read(buf, 0, buf.length, done);
    onLine(buf.toString('utf8', 0, bytesRead));
  } finally {
    await handle.close();
  }
}

function inWindow(timestamp, from, to) {
  const t = Date.parse(timestamp);
  return t >= from - MARGIN_MS && t <= to + MARGIN_MS;
}

async function jsonlIn(dir) {
  try { return (await fs.promises.readdir(dir)).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(dir, f)); } catch { return []; }
}

// Claude Code's transcripts for a game folder: the conversations, and their sub-agents (<session>/subagents/*.jsonl).
// null when Claude never worked there.
async function claudeFiles(dir, home) {
  const folder = path.join(home, '.claude', 'projects', claudeFolder(dir));
  let list;
  try { list = await fs.promises.readdir(folder, { withFileTypes: true }); } catch { return null; }
  const files = [];
  for (const e of list) {
    if (e.isFile() && e.name.endsWith('.jsonl')) files.push(path.join(folder, e.name));
    else if (e.isDirectory()) files.push(...await jsonlIn(path.join(folder, e.name, 'subagents')));
  }
  return files;
}

// Codex keeps its sessions by day: the days of the task.
async function codexFiles(home, from, to) {
  const day = (t) => { const d = new Date(t); return [String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')]; };
  const files = [];
  for (const t of new Set([day(from).join('/'), day(to).join('/')])) files.push(...await jsonlIn(path.join(home, '.codex', 'sessions', ...t.split('/'))));
  return files;
}

// file -> size now: noted when a task begins, so its end reads only what was appended.
async function sizes(files) {
  const out = new Map();
  for (const file of files || []) {
    try { out.set(file, (await fs.promises.stat(file)).size); } catch { /* gone */ }
  }
  return out;
}

// Where to start reading a file: its size when the task began (a file new since then: from its start).
function startOf(file, size, marks, exact) {
  const known = exact != null ? exact : marks.get(file);
  return known == null ? 0 : Math.min(known, size);
}

// The whole lines of the bytes [from, to) of a file (at most a few hundred Ko).
async function linesBetween(file, from, to) {
  if (to <= from) return [];
  const handle = await fs.promises.open(file, 'r');
  try {
    const buf = Buffer.alloc(to - from);
    const { bytesRead } = await handle.read(buf, 0, buf.length, from);
    const lines = buf.toString('utf8', 0, bytesRead).split('\n');
    if (from > 0) lines.shift(); // cut line
    return lines;
  } finally {
    await handle.close();
  }
}

// What the game hook noted about this terminal's conversation at its last request: { transcript, session, size, at }
// (agent-hook.js noteTerminal; .brique/sessions holds the agents' own conversation notes for « Reprendre »).
function sessionFile(dir, termId) {
  return path.join(dir, '.brique', 'terminaux', `${termId}.json`);
}
function sessionNote(dir, termId) {
  try { return JSON.parse(fs.readFileSync(sessionFile(dir, termId), 'utf8')); } catch { return null; }
}
// Terminal ids start again at t1 with each Brique: a note left by an earlier run must not count for a new agent.
function forgetSession(dir, termId) {
  try { fs.rmSync(sessionFile(dir, termId), { force: true }); } catch { /* nothing to remove */ }
}

// Tokens Claude Code used in this game folder between two times (one count per API call).
// note: this terminal's conversation (sessionNote) when it was noted for this task: only it and its sub-agents count.
// marks: file sizes when the task began.
async function claudeUsage(dir, from, to, { home = os.homedir(), marks = new Map(), note = null } = {}) {
  const own = note && note.transcript && note.at >= from - 60000 && note.at <= to + MARGIN_MS ? note : null;
  const files = own
    ? [own.transcript, ...await jsonlIn(path.join(own.transcript.replace(/\.jsonl$/i, ''), 'subagents'))]
    : await claudeFiles(dir, home);
  if (!files) return null;
  const seen = new Set();
  const total = { input: 0, output: 0, cached: 0, cost: 0 };
  const wrote = {}; // model -> tokens written
  let found = false;
  for (const file of files) {
    let st;
    try { st = await fs.promises.stat(file); } catch { continue; }
    if (st.mtimeMs < from - MARGIN_MS) continue;
    // The async directory scan can finish after a fast sub-agent has already
    // written its whole answer. A transcript born during this task starts at zero.
    const newChild = own && file !== own.transcript && st.birthtimeMs > from && st.birthtimeMs <= to + MARGIN_MS;
    const exact = newChild ? 0 : own && file === own.transcript && Number.isFinite(own.size) ? own.size : null;
    await readLines(file, startOf(file, st.size, marks, exact), (line) => {
      if (!line.includes('"usage"')) return;
      let j;
      try { j = JSON.parse(line); } catch { return; }
      const usage = j.message?.usage;
      if (!usage || !inWindow(j.timestamp, from, to)) return;
      const key = j.requestId || j.message?.id || j.uuid;
      if (seen.has(key)) return; // one line per content block, same usage repeated
      seen.add(key);
      found = true;
      total.input += (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0);
      total.cached += usage.cache_read_input_tokens || 0;
      total.output += usage.output_tokens || 0;
      total.cost += usageCost(j.message.model, usage);
      if (j.message.model) wrote[j.message.model] = (wrote[j.message.model] || 0) + (usage.output_tokens || 0);
    }).catch(() => {});
  }
  const [modele] = Object.keys(wrote).sort((a, b) => wrote[b] - wrote[a]);
  if (modele) total.modele = modele;
  return found ? total : null;
}

// The first line of a file (Codex: the session's metadata, with its folder; ~22 KB seen, its instructions are in it),
// read 64 KB at a time up to `max` (as agent-records.js firstLine).
async function firstLine(file, max = 1024 * 1024) {
  const handle = await fs.promises.open(file, 'r');
  try {
    const parts = [];
    for (let pos = 0; pos < max;) {
      const buf = Buffer.alloc(Math.min(64 * 1024, max - pos));
      const { bytesRead } = await handle.read(buf, 0, buf.length, pos);
      if (!bytesRead) break;
      const end = buf.subarray(0, bytesRead).indexOf(10);
      parts.push(buf.subarray(0, end >= 0 ? end : bytesRead));
      if (end >= 0) break;
      pos += bytesRead;
    }
    return Buffer.concat(parts).toString('utf8');
  } finally {
    await handle.close();
  }
}

// Tokens and plan share Codex used in this game folder between two times.
async function codexUsage(dir, from, to, { home = os.homedir(), marks = new Map() } = {}) {
  const files = await codexFiles(home, from, to);
  const total = { input: 0, output: 0, cached: 0 };
  let firstLimit = null;
  let lastLimit = null;
  let found = false;
  const sameDir = (a) => path.resolve(String(a || '')).toLowerCase() === path.resolve(dir).toLowerCase();
  for (const file of files) {
    let st;
    try { st = await fs.promises.stat(file); } catch { continue; }
    if (st.mtimeMs < from - MARGIN_MS) continue;
    let meta = null;
    try { meta = JSON.parse(await firstLine(file)); } catch { continue; }
    if (meta?.type !== 'session_meta' || !sameDir(meta.payload?.cwd)) continue;
    const start = startOf(file, st.size, marks, null);
    const limitOf = (p) => (p.rate_limits?.primary ? { five: p.rate_limits.primary.used_percent, week: p.rate_limits.secondary?.used_percent ?? null } : null);
    // The share of the plan just before the task: the last count written before it began.
    for (const line of await linesBetween(file, Math.max(0, start - BACK), start).catch(() => [])) {
      if (!line.includes('"token_count"')) continue;
      try { const p = JSON.parse(line).payload; if (p?.type === 'token_count' && limitOf(p)) firstLimit = limitOf(p); } catch { /* cut line */ }
    }
    await readLines(file, start, (line) => {
      if (line.includes('"last_agent_message"')) {
        try { const end = JSON.parse(line); if (inWindow(end.timestamp, from, to) && end.payload?.last_agent_message) total.fait = short(end.payload.last_agent_message); } catch { /* cut line */ }
        return;
      }
      if (line.includes('"turn_context"')) {
        try { const turn = JSON.parse(line); if (inWindow(turn.timestamp, from, to) && turn.payload?.model) total.modele = turn.payload.model; } catch { /* cut line */ }
        return;
      }
      if (!line.includes('"token_count"')) return;
      let j;
      try { j = JSON.parse(line); } catch { return; }
      const p = j.payload;
      if (p?.type !== 'token_count') return;
      const limit = limitOf(p);
      if (Date.parse(j.timestamp) < from - MARGIN_MS) { if (limit) firstLimit = limit; return; }
      if (!inWindow(j.timestamp, from, to)) return;
      const u = p.info?.last_token_usage;
      if (u) {
        found = true;
        total.input += Math.max(0, (u.input_tokens || 0) - (u.cached_input_tokens || 0));
        total.cached += u.cached_input_tokens || 0;
        total.output += u.output_tokens || 0;
      }
      if (limit) { if (!firstLimit) firstLimit = limit; lastLimit = limit; }
    }).catch(() => {});
  }
  if (!found) return null;
  if (lastLimit) {
    total.limit5h = lastLimit.five;
    total.limitWeek = lastLimit.week;
    if (firstLimit) total.limit5hUsed = Math.max(0, lastLimit.five - firstLimit.five);
  }
  return total;
}

// The end of Claude's answer, kept by the project's hook (agent-hook.js noteAnswer). undefined: none since that moment.
function lastWords(dir, slot, since) {
  if (!dir || !/^[\w-]{1,40}$/.test(String(slot || ''))) return undefined;
  try {
    const end = JSON.parse(fs.readFileSync(path.join(dir, '.brique', 'sessions', `${slot}.fin.json`), 'utf8'));
    return end.at >= since ? short(end.texte) || undefined : undefined;
  } catch { return undefined; }
}

class TaskLog extends EventEmitter {
  // usageDelay: transcripts are written a moment after the screen updates, so their tokens are read this much later.
  constructor(getProject, { home = os.homedir(), usageDelay = 1500 } = {}) {
    super();
    this.getProject = getProject;
    this.home = home;
    this.usageDelay = usageDelay;
    this.pending = new Map(); // terminal id -> text of the last request sent by Brique
    this.prepared = new Map(); // terminal id -> { id, snapshot } chosen before that request left (snapshots.js)
    this.running = new Map(); // terminal id -> { entry, projectId, marks } being written
    this.recovered = new Set(); // games whose tasks left « en cours » by an earlier run were closed
    this.reading = new Set(); // usage being read (tests wait for it)
    this.tokens = new Map(); // agent slot -> what it used since this Brique started it (count)
  }

  file(project) { return path.join(project.dir, '.brique', 'historique.json'); }

  // { ok, list }. A file that is not a list any more is set aside and the history starts again; a file another
  // program holds is { ok: false }: never written over.
  read(project) {
    const got = readJson(this.file(project), []);
    if (got.ok && Array.isArray(got.data)) return { ok: true, list: got.data };
    if (got.ok || got.corrupt) {
      setAside(this.file(project));
      log.warn('historique', { message: 'historique abîmé : mis de côté', file: this.file(project) });
      return { ok: true, list: [] };
    }
    return { ok: false, list: [], error: got.error };
  }

  list(projectId) {
    const project = this.getProject(projectId);
    if (!project) return [];
    const got = this.read(project);
    if (got.ok && !this.recovered.has(projectId)) {
      this.recovered.add(projectId);
      this.recover(project, got.list);
    }
    return got.list;
  }

  // Tasks still « en cours » in the file but not running in this Brique (it was closed or crashed while they ran):
  // stopped. Once per game and per run.
  recover(project, list) {
    const live = new Set([...this.running.values()].map((r) => r.entry.id));
    let changed = false;
    for (const e of list) {
      if (e.status === 'running' && !live.has(e.id)) { e.status = 'stopped'; changed = true; }
    }
    if (!changed) return;
    try { writeJsonAtomic(this.file(project), list.slice(0, KEEP), WRITE); } catch (err) { log.warn('historique', { error: err }); }
  }

  save(projectId, entry) {
    const project = this.getProject(projectId);
    if (!project) return;
    const got = this.read(project);
    if (!got.ok) throw new Error(`L’historique de ce projet ne peut pas être lu (${got.error?.code || 'illisible'}) : rien n’est écrit dessus.`);
    const saved = got.list;
    // The link to a copy of the scripts may have been saved meanwhile (setSnapshot): never lose it.
    const old = saved.find((e) => e.id === entry.id);
    if (old?.snapshot && !entry.snapshot) entry.snapshot = old.snapshot;
    if (old?.fichiers && !entry.fichiers) entry.fichiers = old.fichiers;
    const all = [entry, ...saved.filter((e) => e.id !== entry.id)];
    writeJsonAtomic(this.file(project), all.slice(0, KEEP), WRITE);
    this.emit('update', { projectId, entry });
  }

  // A history that cannot be written never stops what comes next (finished-task notice, team report check).
  trySave(projectId, entry) {
    try { this.save(projectId, entry); return true; } catch (err) { log.warn('historique', { error: err }); return false; }
  }

  // task: { id, snapshot } when Brique copied the scripts just before (snapshots.js): the task keeps that id.
  noteRequest(id, text, task = null) {
    this.pending.set(id, String(text).replace(/\s+/g, ' ').trim().slice(0, 400));
    if (task?.id) this.prepared.set(id, task);
    else this.prepared.delete(id);
  }

  // Enter pressed in the terminal itself: the next busy period is a task typed there.
  noteTyped(id) {
    if (!this.pending.has(id)) this.pending.set(id, null);
  }

  // Called on every terminal status change of an agent.
  onStatus(id, status, meta) {
    if (!meta || meta.kind !== 'agent') return;
    const running = this.running.get(id);
    // Busy without any request (an agent loading at start-up) is not a task.
    if (status === 'busy' && !running && this.pending.has(id)) {
      const task = this.prepared.get(id);
      const entry = {
        id: task?.id || taskId(id),
        at: Date.now(),
        agentId: meta.agentId,
        agent: `${meta.name} #${meta.number}`,
        request: this.pending.get(id) || 'Demande tapée dans le terminal',
        status: 'running',
      };
      const modele = meta.modeleNom || meta.reglage?.modele;
      if (modele) entry.modele = String(modele);
      if (task?.snapshot) entry.snapshot = task.snapshot;
      this.pending.delete(id);
      this.prepared.delete(id);
      this.running.set(id, { entry, projectId: meta.projectId, espace: meta.espace, slot: meta.slot, marks: this.mark(meta) });
      this.trySave(meta.projectId, entry);
      // typed: the request was typed in the terminal itself (no copy of the scripts was made before it).
      this.emit('start', { projectId: meta.projectId, entry, typed: !task, id });
    } else if (running && (status === 'ready' || status === 'exited')) {
      this.finish(id, status === 'exited' ? 'stopped' : 'done');
    }
  }

  // The sizes of the agent's transcripts as the task begins (read without waiting).
  mark(meta) {
    const project = this.getProject(meta.projectId);
    if (!project) return Promise.resolve(new Map());
    const files = meta.agentId === 'claude' ? claudeFiles(placeOf(project, meta), this.home)
      : meta.agentId === 'codex' ? codexFiles(this.home, Date.now(), Date.now()) : Promise.resolve([]);
    return files.then(sizes).catch(() => new Map());
  }

  // The task is saved at once (Brique may be closing), its tokens added a moment later.
  finish(id, status) {
    const running = this.running.get(id);
    if (!running) return;
    this.running.delete(id);
    const { entry, projectId, espace, slot, marks } = running;
    entry.end = Date.now();
    entry.seconds = Math.round((entry.end - entry.at) / 1000);
    entry.status = status;
    if (!entry.fait && entry.agentId === 'claude') entry.fait = lastWords(this.getProject(projectId)?.dir, slot, entry.at);
    this.trySave(projectId, entry);
    // Versions (versions.js): a version of the game's scripts is saved after each task.
    this.emit('finish', { projectId, entry, id });
    const project = this.getProject(projectId);
    if (!project || (entry.agentId !== 'claude' && entry.agentId !== 'codex')) return;
    const timer = setTimeout(() => {
      const job = (async () => {
        const opts = { home: this.home, marks: await marks };
        entry.usage = entry.agentId === 'claude'
          ? await claudeUsage(placeOf(project, { espace }), entry.at, entry.end, { ...opts, note: sessionNote(project.dir, id) })
          : await codexUsage(placeOf(project, { espace }), entry.at, entry.end, opts);
        if (entry.usage?.fait) { if (!entry.fait) entry.fait = entry.usage.fait; delete entry.usage.fait; }
        if (entry.usage?.modele) { entry.modele = entry.usage.modele; delete entry.usage.modele; }
        if (!entry.usage) return;
        this.trySave(projectId, entry);
        this.count(id, slot, entry.usage);
      })().catch((err) => log.warn('historique-tokens', { error: err })).finally(() => this.reading.delete(job));
      this.reading.add(job);
    }, this.usageDelay);
    timer.unref?.();
  }

  // The agent's own total, all its requests together (cost: Claude only, null when nobody knows the price).
  count(id, slot, { input, output, cached, cost }) {
    if (!slot) return;
    const t = this.tokens.get(slot) || { input: 0, output: 0, cached: 0, cost: 0, tasks: 0 };
    const total = { input: t.input + input, output: t.output + output, cached: t.cached + cached, cost: cost == null ? null : t.cost + cost, tasks: t.tasks + 1 };
    this.tokens.set(slot, total);
    this.emit('tokens', { id, slot, tokens: total });
  }

  // Brique closes: every task still running is saved as stopped right away.
  stopAll() {
    for (const id of [...this.running.keys()]) this.finish(id, 'stopped');
  }

  // Resolves once the tokens being read are saved (tests).
  async idle() {
    while (this.reading.size) await Promise.all([...this.reading]);
  }

  // The files a finished task changed, for the memory (souvenirs.js).
  files(projectId, id, fichiers) {
    const entry = fichiers.length && this.list(projectId).find((e) => e.id === id);
    if (entry) this.trySave(projectId, { ...entry, fichiers: fichiers.slice(0, 12) });
  }

  // What became of its work in a copy (espaces.js finish). suite: it corrected an earlier try.
  bilan(projectId, entry, state, { suite = false, copie } = {}) {
    Object.assign(entry, { bilan: state, copie, ...(suite ? { suite: true } : {}) });
    this.trySave(projectId, entry);
  }

  // The person accepted or refused the work of a copy.
  decide(projectId, copie, state) {
    const entry = this.list(projectId).find((e) => e.copie === copie && e.bilan);
    if (entry?.bilan === 'a-valider') this.bilan(projectId, entry, state, entry);
  }

  // What an AI says it finished, in its own words (equipe « finir »).
  said(id, text) {
    const running = this.running.get(id);
    if (running && text) running.entry.fait = short(text);
  }

  // A copy of the scripts saved after its request left (typed in the terminal, or slow): link it to the task.
  setSnapshot(projectId, id, snapshot = id) {
    // The agent has not started yet: the task takes the link when it starts.
    const waiting = [...this.prepared.values()].find((t) => t.id === id);
    if (waiting) { waiting.snapshot = snapshot; return true; }
    const live = [...this.running.values()].find((r) => r.entry.id === id);
    const entry = live ? live.entry : this.list(projectId).find((e) => e.id === id);
    if (!entry) return false;
    entry.snapshot = snapshot;
    return this.trySave(projectId, entry);
  }
}

module.exports = { TaskLog, claudeUsage, codexUsage, firstLine, claudeFolder, taskId, sessionNote, forgetSession };
