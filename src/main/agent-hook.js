// Claude Code hooks for a project folder, copied to .brique/hooks/brique-hook.js and run by Brique Code's own
// executable. Reads the hook input (JSON) on stdin. Modes: prompt, agent (before a tool), post (after an edit),
// stop (end of a request: cost, long conversations), session (start card), status (the line under Claude Code), codex (garde.js).
const fs = require('fs');
const path = require('path');

// Brique answers some hooks itself (answer), for the project and the agent given.
let asked = null; // { dir, env }
const here = () => asked?.env || process.env;

const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit']);

// Calls onLine(line) for the lines of a file from its end, 4 MB at a time, until onLine returns false (or `max` bytes
// are read): a request can span more than the last 8 MB of a transcript (measured 15 MB), and most lines are never parsed.
function eachLineBack(file, onLine, { chunk = 4 * 1024 * 1024, max = 64 * 1024 * 1024 } = {}) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    let pos = fs.fstatSync(fd).size;
    const stop = Math.max(0, pos - max);
    let rest = Buffer.alloc(0); // the start of a line whose end was in the chunk read before
    while (pos > stop) {
      const start = Math.max(stop, pos - chunk);
      const buf = Buffer.alloc(pos - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      pos = start;
      const data = rest.length ? Buffer.concat([buf, rest]) : buf;
      let end = data.length;
      for (let i = data.length - 1; i >= 0; i--) {
        if (data[i] !== 10) continue;
        const line = data.toString('utf8', i + 1, end);
        end = i;
        if (line.trim() && onLine(line) === false) return;
      }
      rest = data.subarray(0, end);
    }
    // The file's first line (a line cut by `max` is dropped).
    if (pos === 0 && rest.length) onLine(rest.toString('utf8'));
  } catch { /* unreadable: nothing */ } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* closed */ } }
}

function parse(line) { try { return JSON.parse(line); } catch { return null; } }

// Not a request even when typed in the box: a slash command's echo and output, a background task's notification.
const NOT_A_REQUEST = /^\s*<(task-notification|command-name|command-message|command-args|local-command-stdout|local-command-stderr|local-command-caveat)>/;

// A request from the person (or typed by Brique), not a tool result, the summary written when the conversation is
// compacted (it carries the request's text but continues it), a notification or a command's output.
// Claude Code marks real requests with origin.kind "human"; older versions only by their content.
function isPrompt(entry) {
  if (!entry || entry.type !== 'user' || entry.isMeta || entry.isSidechain || entry.isCompactSummary || entry.isVisibleInTranscriptOnly) return false;
  const content = entry.message && entry.message.content;
  const block = Array.isArray(content) ? content.find((b) => b && b.type === 'text') : null;
  const text = typeof content === 'string' ? content : block ? block.text : null;
  if (typeof text !== 'string' || NOT_A_REQUEST.test(text)) return false;
  return !(entry.origin && entry.origin.kind) || entry.origin.kind === 'human';
}

// Several agents in one game: who last edited each script file (.brique/hooks/modifs.json, { "<path>": { tag, at } }).
// An agent that edits a file another agent changed in the last minutes is told, so it keeps that work (Claude Code
// refuses an Edit on a file changed since it was read, but not a fresh read followed by a rewrite of the other's part;
// Gemini and OpenCode write over it). Only agents with a Brique tag (BRIQUE_TAG) count.
const SHARED_EDIT_MS = 10 * 60 * 1000;
// Every AI writes in the shared memory: never a reason to stop one.
const inMemory = (file) => /(^|[\\/])memoire-ia[\\/]/.test(file);

function sharedEditNote(file, { env = here(), dir = gameDir(), now = Date.now() } = {}) {
  const tag = /^[a-z]+-\d+$/.test(String(env.BRIQUE_TAG || '')) ? env.BRIQUE_TAG : '';
  if (!tag || env.BRIQUE_SEUL || inMemory(file)) return null;
  const rel = path.relative(dir, path.resolve(dir, file)).split(path.sep).join('/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const store = path.join(dir, '.brique', 'hooks', 'modifs.json');
  let data = {};
  try { data = JSON.parse(fs.readFileSync(store, 'utf8')) || {}; } catch { /* first edit */ }
  const last = data[rel];
  const ago = last ? now - Number(last.at) : Infinity;
  const note = last && last.tag !== tag && ago >= 0 && ago < SHARED_EDIT_MS
    ? `Brique : ${String(last.tag).slice(0, 20)} a aussi modifié ${rel} il y a ${ago < 60000 ? `${Math.max(1, Math.round(ago / 1000))} s` : `${Math.round(ago / 60000)} min`}. Relis le fichier en entier : garde son travail (ne remets pas l'ancienne version de ses parties). Si vous travaillez sur la même chose, dis-le au chef ou à la personne.`
    : null;
  data[rel] = { tag, at: now };
  for (const k of Object.keys(data)) if (!(now - Number(data[k] && data[k].at) < SHARED_EDIT_MS)) delete data[k];
  writeFlag(store, data);
  return note;
}

function postContext(input) {
  if (!FILE_TOOLS.has(input.tool_name)) return null;
  const file = String((input.tool_input && input.tool_input.file_path) || '');
  return file ? sharedEditNote(file) : null;
}

// ---- Cost ----
// API prices in dollars per million tokens (Anthropic, December 2026): input, output, cache read.
// Cache writes cost 1.25 × input (5 minutes) or 2 × input (1 hour). First match wins (a model before its family);
// unknown models count as Opus.
const PRICES = [
  [/(?:fable|mythos)-5-2/, 8, 40, 0.2],
  [/(?:fable|mythos)-5(?![-.]?\d)/, 10, 50, 1],
  [/fable|mythos/, 10, 50, 0.25],
  [/opus-5-[56]/, 4, 20, 0.2],
  [/opus/, 5, 25, 0.5],
  [/sonnet-4/, 3, 15, 0.3],
  [/sonnet-5-[56]/, 2, 10, 0.1],
  [/sonnet/, 2, 10, 0.2],
  [/haiku-4/, 1, 5, 0.1],
  [/haiku/, 0.1, 0.5, 0.01],
];
const EUR_PER_USD = 0.86; // approximate, for display only

const UNKNOWN_PRICE = PRICES.find(([re]) => re.test('claude-opus-5-6'));

function price(model) {
  const row = PRICES.find(([re]) => re.test(String(model || ''))) || UNKNOWN_PRICE;
  return { input: row[1], output: row[2], read: row[3] };
}

// Dollars for one API answer (its usage block).
function usageCost(model, u = {}, speed = u.speed) {
  const p = price(model);
  const write = u.cache_creation || {};
  const write1h = write.ephemeral_1h_input_tokens || 0;
  const write5m = write.ephemeral_5m_input_tokens != null ? write.ephemeral_5m_input_tokens : (u.cache_creation_input_tokens || 0) - write1h;
  let input = p.input, output = p.output, read = p.read;
  // Haiku 5.5 costs 5 × more above 100K tokens of prompt.
  const prompt = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
  if (/haiku-5/.test(model) && prompt > 100000) { input *= 5; output *= 5; read *= 5; }
  if (speed === 'fast') { input *= 2; output *= 2; read *= 2; }
  const dollars = (u.input_tokens || 0) * input + write5m * input * 1.25 + write1h * input * 2
    + (u.cache_read_input_tokens || 0) * read + (u.output_tokens || 0) * output;
  return dollars / 1e6;
}

// The last `max` bytes of a file, as lines (the first, cut line is dropped).
function tailLines(file, max = 8 * 1024 * 1024) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - max);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    const lines = buf.toString('utf8').split('\n');
    if (start > 0) lines.shift();
    return lines;
  } catch { return []; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* closed */ } }
}

// Every transcript under a folder, sub-folders too (Workflow runs keep theirs in subagents/workflows/<run>/).
function jsonlUnder(dir, out = []) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of list) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) jsonlUnder(full, out);
    else if (e.name.endsWith('.jsonl')) out.push(full);
  }
  return out;
}

// Dollars of a sub-agent's answers since `since`, read from the end of its file (it is written in time order).
function costSince(file, since) {
  const seen = new Map();
  eachLineBack(file, (line) => {
    if (!line.includes('"usage"')) return true;
    const e = parse(line);
    const m = e && e.message;
    if (!e || e.type !== 'assistant' || !m || !m.usage) return true;
    if (Date.parse(e.timestamp) < since) return false;
    if (!seen.has(m.id || e.uuid)) seen.set(m.id || e.uuid, usageCost(m.model, m.usage));
    return true;
  });
  let total = 0;
  for (const v of seen.values()) total += v;
  return total;
}

// What the person's last request cost so far: the main conversation since that request (a summary written in the
// middle does not start a new one), plus the sub-agents it ran (their own files in <session>/subagents/, Workflow runs
// included). { id, at, usd } or null.
// A slash command typed by the person (« /compact », « /clear »…) starts a request for the costs too: what follows is
// not the previous request's (it could be another day's).
function isCommand(entry) {
  if (!entry || entry.type !== 'user' || entry.isMeta || entry.isSidechain) return false;
  const content = entry.message && entry.message.content;
  const block = Array.isArray(content) ? content.find((b) => b && b.type === 'text') : null;
  const text = typeof content === 'string' ? content : block ? block.text : '';
  return /^\s*<command-name>/.test(String(text || ''));
}

function lastRequestCost(transcriptPath, { skipEmpty = false } = {}) {
  if (!transcriptPath) return null;
  const seen = new Map();
  let prompt = null;
  let earliest = 0;
  eachLineBack(transcriptPath, (line) => {
    if (!line.includes('"usage"') && !line.includes('"type":"user"')) return true;
    const e = parse(line);
    const m = e && e.message;
    if (e && e.type === 'assistant') {
      // Read from the end: the first line seen of an answer is its last one.
      if (m && m.usage && !seen.has(m.id || e.uuid)) seen.set(m.id || e.uuid, usageCost(m.model, m.usage));
      const t = Date.parse(e.timestamp) || 0;
      if (t && (!earliest || t < earliest)) earliest = t;
      return true;
    }
    if (isPrompt(e) || isCommand(e)) {
      // The newest prompt has no answer yet (the next request is starting): the one before is the one to count.
      if (skipEmpty && !seen.size) return true;
      prompt = e;
      return false;
    }
    return true;
  });
  // The prompt too far back to be read (a very long request): still counted, from its first answer.
  if (!prompt && seen.size && earliest) prompt = { uuid: `${path.basename(transcriptPath, '.jsonl')}-${earliest}`, timestamp: new Date(earliest).toISOString() };
  if (!prompt) return null;
  const at = Date.parse(prompt.timestamp) || 0;
  let usd = 0;
  for (const v of seen.values()) usd += v;
  const subDir = path.join(path.dirname(transcriptPath), path.basename(transcriptPath, '.jsonl'), 'subagents');
  for (const file of jsonlUnder(subDir)) {
    try { if (fs.statSync(file).mtimeMs >= at) usd += costSince(file, at); } catch { /* gone */ }
  }
  return { id: prompt.uuid || String(at), at, usd };
}

// Where Brique keeps the cost log and the daily budget: the folder that holds every game (set by Brique).
function costDir(env = here()) { return env.BRIQUE_COUTS || path.join(process.cwd(), '..'); }

function readLog(dir = costDir()) {
  const byId = new Map();
  for (const line of tailLines(path.join(dir, '.brique-couts.jsonl'), 4 * 1024 * 1024)) {
    try { const e = JSON.parse(line); if (e && e.id) byId.set(e.id, e); } catch { /* cut line */ }
  }
  return [...byId.values()];
}

function dayKey(t) { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; }

// keyOnly: only what was paid with an API key (a subscription's work, priced for information, costs nothing extra).
function todayCost(dir = costDir(), now = Date.now(), { keyOnly = false, except = null } = {}) {
  return readLog(dir).filter((e) => dayKey(e.at) === dayKey(now) && (!keyOnly || e.cle) && (!except || e.id !== except))
    .reduce((s, e) => s + (e.usd || 0), 0);
}

// The daily limit applies to an API key only (real money): over it, what Brique says; else null. The request going on
// counts too (it is logged only when it ends).
function overBudget(input, now = Date.now()) {
  if (!here().ANTHROPIC_API_KEY) return null;
  const limit = Number(budget().limiteJour) || 0;
  if (!(limit > 0)) return null;
  const current = input && input.transcript_path ? lastRequestCost(input.transcript_path) : null;
  const spent = todayCost(costDir(), now, { keyOnly: true, except: current && current.id }) + (current ? current.usd : 0);
  if (spent < limit) return null;
  return `Brique : ta limite du jour est atteinte (${money(spent)} sur ${money(limit)}, clé API). Arrête-toi ici : change la limite dans Brique › Réglages, ou reviens demain.`;
}

// A request ended without its Stop (Esc, Pause, a closed terminal, an API error): counted when the next one starts.
function logPrevious(input) {
  if (!input || !input.transcript_path) return;
  const prev = lastRequestCost(input.transcript_path, { skipEmpty: true });
  if (prev && prev.usd > 0) logCost({ id: prev.id, at: prev.at, usd: Math.round(prev.usd * 1e5) / 1e5, jeu: path.basename(gameDir()), cle: Boolean(here().ANTHROPIC_API_KEY) });
}

function budget(dir = costDir()) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, '.brique-budget.json'), 'utf8')) || {}; } catch { return {}; }
}

function money(usd) {
  const eur = usd * EUR_PER_USD;
  const f = (n) => (n < 0.1 ? n.toFixed(3) : n.toFixed(2)).replace('.', ',');
  return `${f(usd)} $ (≈ ${f(eur)} €)`;
}

// Billed for real only with an API key; with a Claude subscription it is the API price of the same work.
function billing() { return here().ANTHROPIC_API_KEY ? 'clé API' : 'prix API, compris dans ton abonnement'; }

function logCost(entry, dir = costDir()) {
  try { fs.appendFileSync(path.join(dir, '.brique-couts.jsonl'), `${JSON.stringify(entry)}\n`); } catch { /* read-only: no log */ }
}

function costMessage(input) {
  const cost = lastRequestCost(input.transcript_path);
  if (!cost || !(cost.usd > 0)) return '';
  // The game's folder, not the agent's current one (it may have gone into images/ or pieces-jointes/).
  logCost({ id: cost.id, at: cost.at, usd: Math.round(cost.usd * 1e5) / 1e5, jeu: path.basename(gameDir()), cle: Boolean(here().ANTHROPIC_API_KEY) });
  // With an API key and a limit: a word at 80 % of it, before the limit stops the agents.
  const limit = Number(budget().limiteJour) || 0;
  const paid = here().ANTHROPIC_API_KEY ? todayCost(costDir(), Date.now(), { keyOnly: true }) : 0;
  const near = limit > 0 && paid >= 0.8 * limit ? ` Attention : ${Math.round((100 * paid) / limit)} % de ta limite du jour (${money(limit)}).` : '';
  return `Brique : cette demande ≈ ${money(cost.usd)} · aujourd'hui ${money(todayCost())} (${billing()}).${near}`;
}

// ---- Fresh conversation ----
// Every action re-sends the whole conversation. Past BRIQUE_FRESH_AT tokens (default 90K; 0 = off, set by Brique
// from Réglages), the agent first notes in decisions.md what the next conversation needs, then Brique sends
// /clear once it is ready (main process, fresh-conversation.js). The flag, named after Brique's terminal
// (BRIQUE_TERM_ID), says where it stands: "memoire" = note asked (first stop), "pret" = answered (second stop).
// The env is the setting when the agent started; turned off since, the budget file says "fresh": false.
// Well below the summary point: Claude Code summarizes at about 80 % of projects.js AUTO_COMPACT_TOKENS (160K, so
// about 128K) and a request adds 13 to 55K tokens. At 120K a conversation crossed both in one request and was
// summarized instead: no fresh conversation at all in the real game jexu after 0.57.1 (2026-11-11). Replayed on its 7
// days (14 911 calls), 90K re-reads about 20 % fewer tokens, counting the calls a new conversation needs to find
// things again.
const FRESH_AT = 90000;

function freshAt(env = here()) {
  if (env.BRIQUE_FRESH_AT == null || env.BRIQUE_FRESH_AT === '') return FRESH_AT;
  const n = Number(env.BRIQUE_FRESH_AT);
  return n >= 0 ? n : FRESH_AT;
}

// The game folder: this file runs from <game>/.brique/hooks (tests run it from elsewhere).
const inGame = () => Boolean(asked) || path.basename(__dirname) === 'hooks' && path.basename(path.dirname(__dirname)) === '.brique';
function gameDir() {
  if (asked) return asked.dir;
  if (inGame()) return path.dirname(path.dirname(__dirname));
  return here().CLAUDE_PROJECT_DIR || process.cwd();
}

// No flag outside a Brique terminal: nobody would start the new conversation.
function freshFlag(env = here(), dir = gameDir()) {
  const id = String(env.BRIQUE_TERM_ID || '');
  return /^[\w-]{1,40}$/.test(id) ? path.join(dir, '.brique', 'nouvelle-conversation', id) : null;
}

const realAnswer = (e) => e && e.type === 'assistant' && !e.isSidechain && e.message && e.message.model !== '<synthetic>';

// Size of the conversation at the last answer: what that API call read (input + cache).
function contextTokens(lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"usage"')) continue;
    let e;
    try { e = JSON.parse(lines[i]); } catch { continue; }
    const u = realAnswer(e) && e.message.usage;
    const n = u ? (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0) : 0;
    if (n > 0) return n;
  }
  return 0;
}

// The agent's last words to the person (its text after the last tool result). /clear wipes its screen, so Brique
// keeps them for « Revoir sa réponse ».
function lastAnswer(lines) {
  const parts = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].trim()) continue;
    let e;
    try { e = JSON.parse(lines[i]); } catch { continue; }
    if (e.type === 'user' && !e.isSidechain) break;
    const content = realAnswer(e) && e.message.content;
    if (Array.isArray(content)) parts.unshift(...content.filter((b) => b.type === 'text' && b.text).map((b) => b.text));
  }
  return parts.join('\n\n').trim().slice(0, 4000);
}

function writeFlag(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data));
    return true;
  } catch { return false; }
}

// First stop of a long conversation: writes the flag and returns the note to ask for (null = nothing to ask).
// Second stop (stop_hook_active): the note is answered, the flag becomes "pret".
function freshStop(input, { env = here(), dir = gameDir(), now = Date.now() } = {}) {
  const file = freshFlag(env, dir);
  const at = freshAt(env);
  if (!file || !(at > 0)) return null;
  // Turned off while this agent runs: Brique would never clear it, so asking again at every stop would only cost an
  // extra turn and lines in decisions.md. A note asked before is no reason to clear any more either.
  if (budget(costDir(env)).fresh === false) {
    try { fs.rmSync(file, { force: true }); } catch { /* main never clears while it is off */ }
    return null;
  }
  let flag = null;
  try { flag = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* no flag yet */ }
  if (input.stop_hook_active) {
    if (flag && flag.etape === 'memoire') writeFlag(file, { ...flag, etape: 'pret', pret: now });
    return null;
  }
  const lines = tailLines(input.transcript_path, 2 * 1024 * 1024);
  const tokens = contextTokens(lines);
  if (tokens < at) {
    // A note left unanswered (interrupted) in a conversation summarized since: never a reason to clear it.
    if (flag) {
      try { fs.rmSync(file, { force: true }); } catch { /* main ignores "memoire" */ }
    }
    return null;
  }
  if (!writeFlag(file, { etape: 'memoire', at: now, tokens, reponse: lastAnswer(lines) })) return null;
  return `la conversation est longue (${Math.round(tokens / 1000)} K tokens) et chaque action la renvoie en entier : `
    + 'quand tu auras fini, Brique en ouvrira une nouvelle (le projet et `memoire-ia/` restent). '
    + 'Avant, écris dans `memoire-ia/` (la fiche de la partie, sinon decisions.md) 2 à 6 lignes courtes : ce que la prochaine conversation doit savoir '
    + '(ce qui vient d\'être fait et dans quels fichiers, ce qui reste à faire, les décisions prises), et corrige les lignes devenues fausses. '
    + 'Ne fais rien d\'autre, puis réponds seulement « Mémoire à jour. »';
}

// ---- This terminal's transcript ----
// At each request, where this terminal's transcript is and how long it was then (.brique/terminaux/<BRIQUE_TERM_ID>.json,
// apart from the agents' own conversation notes of .brique/sessions, noteSession): Brique's task history reads only this
// request's lines of this agent (task-log.js), even with several agents in the game. The first request of a
// conversation also tells the agent its Brique tag (BRIQUE_TAG), to sign its requests to Brique, so the answers come
// back to it and not to another agent. Returns the lines to add to the request.
function noteTerminal(input, { env = here(), dir = gameDir(), now = Date.now() } = {}) {
  const id = String(env.BRIQUE_TERM_ID || '');
  const tag = /^[a-z]+-\d+$/.test(String(env.BRIQUE_TAG || '')) ? env.BRIQUE_TAG : '';
  if (!/^[\w-]{1,40}$/.test(id) || !input.transcript_path) return [];
  const file = path.join(dir, '.brique', 'terminaux', `${id}.json`);
  let previous = null;
  try { previous = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first request of this terminal */ }
  let size = 0;
  try { size = fs.statSync(input.transcript_path).size; } catch { /* not written yet */ }
  writeFlag(file, { transcript: input.transcript_path, session: input.session_id || '', size, at: now, tag });
  const fresh = !previous || previous.session !== (input.session_id || '') || previous.tag !== tag;
  return tag && fresh
    ? [`Brique : ton identifiant est ${tag}. Dans tes fichiers de demande à Brique (images, animations, propositions, interfaces, modèles, vidéo), mets "agent": "${tag}" pour que la réponse te revienne.`]
    : [];
}

// ---- What this AI should remember (souvenirs.js) ----
const recallFile = (env = here(), dir = gameDir()) => { const f = sessionFile(env, dir); return f && f.replace(/\.json$/, '.souvenirs.json'); };

// A conversation starts: it reads the index, with the rules in it.
function recallStart(dir = gameDir(), env = here()) {
  const file = recallFile(env, dir);
  if (file) writeFlag(file, { ids: require(path.join(__dirname, 'souvenirs.js')).ruleIds(dir) });
}

function recallFor(prompt, { dir = gameDir(), env = here() } = {}) {
  const file = recallFile(env, dir);
  if (!file) return '';
  let known = [];
  try { known = JSON.parse(fs.readFileSync(file, 'utf8')).ids || []; } catch { /* first request */ }
  const { rules, notes, ids } = require(path.join(__dirname, 'souvenirs.js')).recall(dir, prompt, { known });
  if (!ids.length) return '';
  writeFlag(file, { ids: [...known, ...ids].slice(-400) });
  return [...(rules.length ? ['Brique, règles de la personne :', ...rules.map((r) => `- ${r}`)] : []),
    ...(notes.length ? ['Brique, souvenirs du projet sur ce sujet (des notes : vérifie dans le code) :', ...notes.map((n) => `- ${n}`)] : [])].join('\n');
}

// The end of its answer, for the history (task-log.js).
function noteAnswer(input, { env = here(), dir = gameDir(), now = Date.now() } = {}) {
  const file = sessionFile(env, dir);
  if (!file || input.stop_hook_active) return;
  const texte = String(input.last_assistant_message || lastAnswer(tailLines(input.transcript_path, 256 * 1024))).slice(0, 4000);
  if (texte) writeFlag(file.replace(/\.json$/, '.fin.json'), { at: now, texte });
}

function promptOutput(input, now = Date.now()) {
  logPrevious(input);
  const limit = Number(budget().limiteJour) || 0;
  if (limit > 0 && here().ANTHROPIC_API_KEY) {
    const spent = todayCost(costDir(), now, { keyOnly: true });
    if (spent >= limit) {
      return JSON.stringify({ decision: 'block', reason: `Brique : ta limite du jour est atteinte (${money(spent)} sur ${money(limit)}, clé API). Change-la dans Brique › Réglages, ou reviens demain.` });
    }
  }
  const lines = noteTerminal(input, { now });
  // What the other agents of the project do (equipe.js), so no work is done twice.
  if (!NOT_A_REQUEST.test(String(input.prompt || ''))) {
    try {
      const tag = /^[a-z]+-\d+$/.test(String(here().BRIQUE_TAG || '')) ? here().BRIQUE_TAG : '';
      const team = tag && inGame() ? require(path.join(__dirname, 'equipe.js')).teamContext(gameDir(), tag, { now }) : null;
      if (team) lines.push(team);
      lines.push(...teamNews());
    } catch { /* no team file */ }
    try {
      const known = inGame() ? recallFor(String(input.prompt || '')) : '';
      if (known) lines.push(known);
    } catch (err) { logError('souvenirs', err); }
  }
  if (!lines.length) return '';
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: lines.join('\n') } });
}

// How full the conversation is before Claude Code summarizes it, in %. Claude Code's own used_percentage counts
// against the model's whole window (1M for Opus 5.5): it stayed near 17 % while Brique summarizes at ~167K tokens.
// The cap is CLAUDE_CODE_AUTO_COMPACT_WINDOW (same 200K as projects.js AUTO_COMPACT_TOKENS when the setting does not
// reach this process); the summary comes ~33K tokens before it (seen at 167K for 200K). null = nothing used yet.
const COMPACT_WINDOW = 200000;
const COMPACT_MARGIN = 33000;
function contextGauge(ctx = {}, env = here()) {
  // current_usage = what the last call sent (the conversation now); total_input_tokens adds up the whole session.
  const u = ctx.current_usage;
  const used = (u ? (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0) : 0)
    || Number(ctx.total_input_tokens) || 0;
  if (!(used > 0)) return null;
  const cap = Math.min(Number(ctx.context_window_size) || COMPACT_WINDOW, Number(env.CLAUDE_CODE_AUTO_COMPACT_WINDOW) || COMPACT_WINDOW);
  return Math.min(100, Math.round((100 * used) / Math.max(1, cap - COMPACT_MARGIN)));
}

// How much of the subscription is used, for « Connexions » (limites.js). Written when it changes.
function noteLimits(input, now = Date.now()) {
  const one = (w) => (w && Number.isFinite(Number(w.used_percentage)) ? { used: Number(w.used_percentage), until: Number(w.resets_at) || Date.parse(w.resets_at) || null } : null);
  const five = one(input.rate_limits && input.rate_limits.five_hour);
  const week = one(input.rate_limits && input.rate_limits.seven_day);
  if (!five && !week) return;
  const file = path.join(costDir(), '.brique-limites.json');
  let old = {};
  try { old = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first time */ }
  if (JSON.stringify([old.five, old.week]) !== JSON.stringify([five, week])) writeFlag(file, { five, week, at: now });
}

// One line under Claude Code. Input: Claude Code's status JSON (model, context_window, rate_limits, transcript_path).
function statusLine(input, env = here()) {
  noteLimits(input);
  const parts = [];
  const model = (input.model && (input.model.display_name || input.model.id)) || '';
  if (model) parts.push(model);
  const gauge = contextGauge(input.context_window || {}, env);
  if (gauge != null) parts.push(`mémoire ${gauge} %`);
  const cost = lastRequestCost(input.transcript_path);
  if (cost) parts.push(`demande ${money(cost.usd)}`);
  parts.push(`jour ${money(todayCost())}`);
  const limit = Number(budget().limiteJour) || 0;
  if (limit > 0) parts.push(`limite ${money(limit).split(' (')[0]}`);
  // With a Claude subscription: how much of the 5-hour allowance is used.
  const five = input.rate_limits && input.rate_limits.five_hour;
  if (five && Number.isFinite(Number(five.used_percentage))) parts.push(`forfait 5 h ${Math.round(Number(five.used_percentage))} %`);
  if (gauge >= 60) parts.push('conversation longue : « Nouvelle conversation » coûte moins cher');
  return parts.join(' · ');
}

// ---- Which conversation this agent is in ----
// Brique starts each Claude agent with its own conversation id and « Reprendre » / « Relancer » resume that one, not
// the folder's latest (several agents then shared one). /clear (« Nouvelle conversation ») starts a conversation with a
// new id: noted here in .brique/sessions/<BRIQUE_SLOT>.json, BRIQUE_SLOT being the agent's record in brique.json.
function sessionFile(env = here(), dir = gameDir()) {
  const slot = String(env.BRIQUE_SLOT || '');
  return /^[\w-]{1,40}$/.test(slot) ? path.join(dir, '.brique', 'sessions', `${slot}.json`) : null;
}

function noteSession(input, { env = here(), dir = gameDir(), now = Date.now() } = {}) {
  const file = sessionFile(env, dir);
  const id = String(input.session_id || '');
  if (!file || !/^[0-9a-f-]{8,64}$/i.test(id)) return false;
  let known = null;
  try { known = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first time */ }
  if (known && known.sessionId === id) return false;
  return writeFlag(file, { sessionId: id, at: now, source: input.source || input.hook_event_name || null });
}

// ---- Game memory ----
// decisions.md is read at the start of almost every task, so it stays short: a line longer than MEMORY_LINE goes whole to
// .brique/memoire-archive.md and keeps its start with a pointer; past MEMORY_MAX characters the oldest lines go there
// too (down to MEMORY_KEEP). Nothing is lost: the archive keeps every word. Read early in a task, it stays in every
// later call of it (each call reads the conversation again): kept to about 1 300 tokens.
const MEMORY_LINE = 300;
const MEMORY_MAX = 5000;
const MEMORY_KEEP = 3500;
const ARCHIVE = '.brique/memoire-archive.md';
const OLDER = `(Entrées plus anciennes et détails : ${ARCHIVE})`;
const SHORT_END = `(détail : ${ARCHIVE})`;
// The note projects.importShared puts on top of a shared game's memory (« ce fichier vient d’un projet partagé… »).
const SHARED_LINE = /^> Brique : /;

function shortLine(line) {
  const start = line.slice(0, 200).replace(/\s+\S*$/, '');
  return `${start || line.slice(0, 200)}… ${SHORT_END}`;
}

// Locks for a few seconds so two agents ending at the same time do not archive the same lines twice.
function withLock(file, fn) {
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch { /* checked below */ }
  let fd;
  try { fd = fs.openSync(file, 'wx'); } catch {
    try { if (Date.now() - fs.statSync(file).mtimeMs < 30000) return false; fs.rmSync(file, { force: true }); fd = fs.openSync(file, 'wx'); } catch { return false; }
  }
  try { return fn(); } finally {
    try { fs.closeSync(fd); } catch { /* closed */ }
    try { fs.rmSync(file, { force: true }); } catch { /* gone */ }
  }
}

function rotateMemory(dir = gameDir(), now = new Date()) {
  const file = path.join(dir, 'memoire-ia', 'decisions.md');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return false; }
  // Structured cards have their own archive action. Never split the metadata on a
  // long line, or silently move a card out of the editable catalogue.
  const cards = [];
  const lines = text.split('\n').filter((l) => {
    if (!l.includes('<!--brique:')) return true;
    cards.push(l);
    return false;
  });
  if (lines.join('\n').length <= MEMORY_MAX && !lines.some((l) => l.length > MEMORY_LINE)) return false;
  return withLock(path.join(dir, '.brique', 'memoire.lock'), () => {
    const long = new Set();
    lines.forEach((l, i) => { if (l.length > MEMORY_LINE) long.add(i); });
    const short = lines.map((l, i) => (long.has(i) ? shortLine(l) : l));
    // The title, its sentence and a shared game's note stay on top; the oldest entries under them leave first.
    let head = 0;
    while (head < short.length && (/^# /.test(short[head]) || !short[head].trim() || /^Décisions importantes/.test(short[head]) || short[head] === OLDER
      || SHARED_LINE.test(short[head]))) head++;
    let from = head;
    if (short.join('\n').length > MEMORY_MAX) {
      let size = short.slice(head).reduce((n, l) => n + l.length + 1, 0);
      while (from < short.length - 1 && size > MEMORY_KEEP) size -= short[from++].length + 1;
    }
    // To the archive, in order: the lines that leave (a line shortened before already has its whole text there) and the
    // whole text of the lines shortened now.
    const archived = lines.filter((l, i) => (i >= head && i < from ? l.trim() && !l.endsWith(SHORT_END) : long.has(i)));
    const top = short.slice(0, head).filter((l, i, all) => l !== OLDER && (l.trim() || (i > 0 && all[i - 1].trim() && all[i - 1] !== OLDER)));
    while (top.length && !top[top.length - 1].trim()) top.pop();
    const body = short.slice(from);
    while (body.length && !body[0].trim()) body.shift();
    const out = [...(top.length ? [...top, ''] : []), OLDER, '', ...body, ...cards].join('\n');
    // An agent wrote meanwhile: try again at the next stop rather than lose its line.
    if (out === text || fs.readFileSync(file, 'utf8') !== text) return false;
    // The archive first: decisions.md loses its lines only once they are there (an error stops before, nothing lost).
    const archive = path.join(dir, ...ARCHIVE.split('/'));
    let size = -1; // the archive's size before, -1 when there was none
    if (archived.length) {
      const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      try { size = fs.statSync(archive).size; } catch { /* first archive */ }
      // Made from a shared game's memory (the other person's oldest lines leave first): the archive starts with its note.
      const notes = size >= 0 ? [] : top.filter((l) => SHARED_LINE.test(l));
      fs.mkdirSync(path.join(dir, '.brique'), { recursive: true });
      fs.appendFileSync(archive, `${notes.length ? `${notes.join('\n\n')}\n` : ''}\n## Sorti de decisions.md le ${day}\n\n${archived.join('\n')}\n`);
    }
    try {
      fs.writeFileSync(file, out);
    } catch (err) {
      // decisions.md kept its lines: the archive goes back as it was, or they would be there twice after the next try.
      if (archived.length) try { if (size >= 0) fs.truncateSync(archive, size); else fs.rmSync(archive, { force: true }); } catch { /* twice, at worst */ }
      throw err;
    }
    return true;
  });
}

// ---- Sub-agents ----
// The built-in "general-purpose" sub-agent (also the default) has no budget: it inherits the whole context window and
// ran 400-550-call builds (~20 $ each). Brique's specialists have one (guide.js: maxTurns).
const SPECIALISTS = ['brique:explorateur', 'brique:relecteur', 'brique:testeur'];

// Long waits in a shell (sleep, Start-Sleep, timeout): a whole call of the agent for nothing.
function waitSeconds(command) {
  const s = String(command || '');
  let most = 0;
  for (const m of s.matchAll(/\bsleep\s+(\d+(?:\.\d+)?)([smh]?)(?![\w.])/gi)) most = Math.max(most, Number(m[1]) * ({ m: 60, h: 3600 }[m[2].toLowerCase()] || 1));
  for (const m of s.matchAll(/\bStart-Sleep\s+-(?:Seconds|s)\s+(\d+(?:\.\d+)?)/gi)) most = Math.max(most, Number(m[1]));
  for (const m of s.matchAll(/\bStart-Sleep\s+-(?:Milliseconds|m)\s+(\d+)/gi)) most = Math.max(most, Number(m[1]) / 1000);
  for (const m of s.matchAll(/\btimeout(?:\.exe)?\s+\/t\s+(\d+)/gi)) most = Math.max(most, Number(m[1]));
  return most;
}
function sleepOutput(input) {
  const tool = String(input.tool_name || '');
  if (tool !== 'Bash' && tool !== 'PowerShell') return null;
  const seconds = waitSeconds((input.tool_input && input.tool_input.command) || '');
  if (seconds < 30) return null;
  const reason = 'Brique : pas de longue attente dans le terminal, chaque attente coûte un appel entier. Lance la commande en arrière-plan, ou continue autre chose : Brique t’écrit quand une aide a fini.';
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });
}

// The agent's own copy of the project that holds this file (espaces.js): its .brique is a link to the project's. null: none.
function copyRoot(file, dir) {
  if (!path.relative(dir, file).startsWith('..')) return null;
  let own;
  try { own = fs.realpathSync(path.join(dir, '.brique')); } catch { return null; }
  for (let d = path.dirname(file); d !== path.dirname(d); d = path.dirname(d)) {
    try { return fs.realpathSync(path.join(d, '.brique')) === own ? d : null; } catch { /* higher */ }
  }
  return null;
}

// What other AIs or Brique said to this one (equipe.js takeNews): given once.
function teamNews({ env = here() } = {}) {
  if (!inGame() || !env.BRIQUE_TAG) return [];
  try { return require(path.join(__dirname, 'equipe.js')).takeNews(gameDir(), env.BRIQUE_TAG); } catch { return []; }
}

// Several agents in one game (equipe.js, copied next to this hook): a file another agent changed a few minutes ago, or
// took in its part, is refused once, so it is read again and the other's work kept; the same change made again goes
// through. Only agents with a Brique tag count.
function collisionOutput(input, { env = here(), dir = gameDir(), now = Date.now() } = {}) {
  const tool = String(input.tool_name || '');
  if (!['Edit', 'Write', 'MultiEdit'].includes(tool)) return null;
  const tag = /^[a-z]+-\d+$/.test(String(env.BRIQUE_TAG || '')) ? env.BRIQUE_TAG : '';
  const file = String((input.tool_input && input.tool_input.file_path) || '');
  if (!tag || !file || env.BRIQUE_SEUL || inMemory(file)) return null;
  let equipe;
  try { equipe = require(path.join(__dirname, 'equipe.js')); } catch { return null; }
  const full = path.resolve(input.cwd || dir, file);
  const copy = copyRoot(full, dir);
  const rel = path.relative(copy || dir, full).split(path.sep).join('/');
  if (!rel || rel.startsWith('..')) return null;
  // In its own copy, only what another AI took counts: the last changes come with the project's newest code.
  const hit = equipe.conflict(dir, rel, tag, { now, ...(copy ? { touches: [] } : {}) });
  if (!hit || equipe.againOk(dir, tag, equipe.keyOf(rel, dir), now)) return null;
  let request = '';
  try {
    const board = JSON.parse(fs.readFileSync(path.join(dir, '.brique', 'equipe', 'en-cours.json'), 'utf8'));
    const other = (board.agents || []).find((a) => a.tag === hit.tag);
    if (other) { hit.agent = other.agent || hit.agent; if (other.statut === 'busy') request = other.demande || ''; }
  } catch { /* no board yet */ }
  const reason = equipe.conflictText(hit, rel, { now, request });
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });
}

// ---- Free in the project ----
// The agent acts alone in the project folder. What leaves it, or deletes a lot, waits for the person.
const REGENERATED = /^(node_modules|dist|build|out|coverage|target|\.next|\.nuxt|\.cache|\.parcel-cache|\.turbo|\.vite|__pycache__|\.pytest_cache|tmp|temp|\.venv|venv)$/i;
const GETS = '\\b(curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod|DownloadString)\\b';
const ASK_FIRST = [
  [/\b(npm|pnpm|yarn|bun)(\.cmd)?\s+publish\b|\b(vercel|netlify|firebase|wrangler|surge|flyctl|heroku)\b(?!\s+(dev|--version|-v)\b)/i, 'met quelque chose en ligne'],
  [/\bgit\s+(reset\s+--hard|clean\b|filter-branch|branch\s+-D|stash\s+(drop|clear))/i, 'peut effacer du travail'],
  [/\b(sudo|runas|shutdown|schtasks|diskpart|bcdedit|setx|Set-ExecutionPolicy|Stop-Computer|Restart-Computer|Format-Volume|Clear-Disk|Register-ScheduledTask)\b|\bcrontab\s+(?!-l\b)|\bmkfs|\bdd\s.*\bof=\/dev\/(?!null)|\breg(\.exe)?\s+(add|delete|import)\b|\bformat\s+[a-z]:/i, 'change des réglages du PC'],
  [/\b(ssh|scp|sftp|rsync|ftp)\s/i, 'se connecte à une autre machine'],
  [new RegExp(`${GETS}[^|]*\\|\\s*(sudo\\s+)?((ba|z)?sh|iex|powershell|pwsh|Invoke-Expression)\\b|\\b(iex|Invoke-Expression)\\b.*${GETS}|\\b(ba|z)?sh\\s[^;|&]*[<$]\\(\\s*${GETS}`, 'i'), 'lance un programme pris sur internet'],
  [/\bbase64\s+(-d|-D|--decode)\b[^|]*\|\s*(ba|z)?sh\b|\b(powershell|pwsh)(\.exe)?(\s.*)?\s-e(nc?|ncodedcommand)?\s/i, 'lance un programme caché'],
];
// Keys and passwords of this PC, outside the project.
const KEYS = /[\\/]\.(ssh|aws|gnupg|kube|azure)([\\/]|$)|[\\/]\.(claude|codex|gemini)[\\/](.*[\\/])?[^\\/]*(credentials|auth|oauth)[^\\/]*$|[\\/](\.env(\.[^\\/]*)?|\.git-credentials|\.netrc|\.npmrc|pont-mcp\.json|(secrets?|credentials)\.json|id_(rsa|ed25519)|[^\\/]+\.(pem|pfx|p12|kdbx))$/i;
const INSTALLS = /\b(npm|pnpm|yarn|bun)(\.cmd)?\s+(?:\S+\s+)*(-g|--global|global)\b|\b(winget|choco|scoop|brew|apt|apt-get)\s+(install|uninstall|remove|upgrade)\b/i;
const REMOVES = /\b(uninstall|remove|rm|un)\b/i;
const ERASES = /^\s*(rm|rmdir|rd|del|erase|Remove-Item|ri|unlink)\b/i;
const WRITES = /\b(rm|rmdir|mv|cp|del|erase|move|copy|xcopy|robocopy|mkdir|md|touch|tee|ln|chmod|New-Item|Set-Content|Add-Content|Out-File|Remove-Item|Move-Item|Copy-Item|Rename-Item)\b|>/i;
const DELETES = /\bri\s.*-r|\bfind\s.*\s-delete\b|\bfind\s.*-exec(dir)?\s+rm\b|\brm\s+(?:-\S+\s+)*-\w*r|\brm\s+.*--recursive|\bRemove-Item\b.*-Recurse|\b(rmdir|rd)\s+\/s|\bdel\s+(?:\/\S\s+)*\/s/i;

// The words of a command that look like paths, quotes removed.
function words(command) {
  return (command.match(/"[^"]*"|'[^']*'|[^\s;|&<>()]+/g) || []).map((w) => w.replace(/^["']|["']$/g, ''));
}

const HOME = /^(~|\$\{?HOME\}?|(\$env:|\$\{?|%)(USERPROFILE|HOME|APPDATA|LOCALAPPDATA)[}%]?)(?=[\\/]|$)/i;
// Outside the project (the PC's temporary folder and devices do not count).
function isOutside(word, from, roots) {
  let p = word.replace(/^\/([a-z])(?=\/|$)/i, (_, d) => (process.platform === 'win32' ? `${d}:/` : `/${d}`));
  if (HOME.test(p)) p = p.replace(HOME, require('os').homedir());
  else if (/^\/\w$/.test(p) || !(path.isAbsolute(p) || /^\.\.([\\/]|$)/.test(p))) return false;
  if (/^(\/dev\/|\/tmp(\/|$))/.test(p)) return false;
  const inside = (root) => { const rel = path.relative(root, path.resolve(from, p)); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };
  return ![...roots, require('os').tmpdir()].some(inside);
}

// Why this command waits for the person, or null.
// open: the person's folders when they gave « La main partout » (BRIQUE_PARTOUT): writing there and installing no longer ask, erasing does.
function askReason(command, from, roots = [from], open = []) {
  const text = String(command || '');
  if (INSTALLS.test(text) && (!open.length || REMOVES.test(text))) return 'installe ou enlève un programme sur le PC';
  for (const [re, why] of ASK_FIRST) if (re.test(text)) return why;
  if (words(text).some((w) => KEYS.test(w.replace(/[\\/]+$/, '')) && isOutside(w, from, roots))) return 'lit des clés ou des mots de passe de ton PC';
  if (WRITES.test(text) && words(text).some((w) => isOutside(w, from, [...roots, ...open]))) return 'touche à des fichiers hors du projet';
  for (const part of text.split(/&&|\|\||[;\n]/)) {
    if (open.length && ERASES.test(part) && words(part).some((w) => isOutside(w, from, roots))) return 'supprime des fichiers hors du projet';
    if (!DELETES.test(part)) continue;
    const targets = words(part).slice(1).filter((w) => !/^-/.test(w) && !/^\/\w$/.test(w));
    if (!targets.every((t) => REGENERATED.test(path.basename(t.replace(/[\\/]+\*?$/, ''))))) return 'supprime un dossier entier';
  }
  return null;
}

// A copy's node_modules is a link to the project's (espaces.js): « npm ci » there would empty the project's own. The
// links go before such a command, which then makes the copy's own folder.
const PACKAGES = /\b(npm|pnpm|yarn|bun)(\.cmd|\.exe)?\s+(?:-\S+\s+)*(ci|clean-install|i|in|install|add|remove|rm|un|uninstall|update|up|upgrade|dedupe|prune|rebuild|link|import)\b|(^|[;&|]\s*)yarn(\.cmd)?\s*($|[;&|])/i;
const RUNS = /\b(?:npm|pnpm|yarn|bun)(?:\.cmd|\.exe)?\s+(?:run(?:-script)?\s+)?([\w:.-]+)/gi;
function installs(command, from) {
  const text = String(command || '');
  if (PACKAGES.test(text) || /\bnode_modules\b/.test(text) && WRITES.test(text)) return true;
  let scripts = {};
  try { scripts = JSON.parse(fs.readFileSync(path.join(from, 'package.json'), 'utf8')).scripts || {}; } catch { return false; }
  return [...text.matchAll(RUNS)].some(([, name]) => [`pre${name}`, name, `post${name}`].some((s) => PACKAGES.test(String(scripts[s] || ''))));
}

function unlinkPackages(folder, depth = 0) {
  let list = [];
  try { list = fs.readdirSync(folder, { withFileTypes: true }); } catch { return; }
  for (const e of list) {
    const full = path.join(folder, e.name);
    if (e.name === 'node_modules') { if (fs.lstatSync(full).isSymbolicLink()) fs.unlinkSync(full); }
    else if (e.isDirectory() && depth < 6 && !e.name.startsWith('.')) unlinkPackages(full, depth + 1);
  }
}

// Sending to GitHub goes through Brique: signed in, one yes for the project, and the person sees what came of it.
function onGitHub(dir) {
  try { return /url\s*=\s*\S*github\.com/i.test(fs.readFileSync(path.join(dir, '.git', 'config'), 'utf8')); } catch { return true; }
}

function freeOutput(input, { env = here(), dir = gameDir(), own = env.CLAUDE_PROJECT_DIR || dir } = {}) {
  if (!/^(Bash|PowerShell)$/.test(String(input.tool_name || ''))) return '';
  const command = String((input.tool_input && input.tool_input.command) || '');
  const say = (permissionDecision, permissionDecisionReason) => JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason } });
  if (/\bgit\s+(?:-c\s+\S+\s+|-C\s+\S+\s+)*push\b/.test(command) && onGitHub(dir)) return say('deny', 'Brique : envoie avec l’outil `github` du serveur Brique, action "envoyer". Il est déjà connecté et crée le dépôt privé s’il manque.');
  if (/(^|[;&|]\s*)gh(\.exe)?\s/.test(command)) return say('deny', 'Brique : passe par l’outil `github` du serveur Brique (etat, envoyer, lire, ecrire), déjà connecté au compte.');
  // own: an agent in its own copy works there (espaces.js).
  if (path.resolve(own) !== path.resolve(dir) && installs(command, input.cwd || own)) unlinkPackages(own);
  const why = askReason(command, input.cwd || own, [dir, own], String(env.BRIQUE_PARTOUT || '').split(path.delimiter).filter(Boolean));
  return why ? say('ask', `Brique : cette commande ${why}.`) : '';
}

function agentOutput(input) {
  const over = overBudget(input);
  if (over) return JSON.stringify({ continue: false, stopReason: over, hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: over } });
  const refused = sleepOutput(input) || collisionOutput(input) || freeOutput(input);
  if (refused) return refused;
  // Only the sub-agent tool itself (never TaskStop, TaskOutput…).
  if (!/^(Agent|Task)$/.test(String(input.tool_name || ''))) {
    // Never to a sub-agent: its main agent is the one to know.
    const news = [...(input.agent_id ? [] : teamNews()), postContext(input)].filter(Boolean);
    return news.length ? JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: news.join('\n') } }) : '';
  }
  const type = String((input.tool_input && input.tool_input.subagent_type) || '').trim();
  if (type && type !== 'general-purpose') return '';
  const reason = `Brique : pas de sous-agent « general-purpose » (sans limite, il coûte très cher). Choisis avec subagent_type : ${SPECIALISTS.map((s) => `\`${s}\``).join(', ')} ; pour un long chantier, une aide Brique (equipe/demandes/<nom>.json, voir .brique/guides/equipe.md).`;
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });
}

// ---- Codex ----
// The same stop as Claude's, but Codex's hooks can only refuse: the person is asked in Brique from here (direct.js).
function askBrique(body, { env = process.env } = {}) {
  return new Promise((resolve, reject) => {
    const { port, token } = JSON.parse(fs.readFileSync(env.BRIQUE_PONT, 'utf8'));
    const req = require('http').request({ host: '127.0.0.1', port, path: '/direct', method: 'POST', headers: { 'x-brique-pont': token, 'x-brique-terminal': env.BRIQUE_TERM_ID } }, (res) => {
      let got = '';
      res.on('data', (d) => { got += d; });
      res.on('end', () => { try { resolve(JSON.parse(got || '{}')); } catch (err) { reject(err); } });
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

async function codexOutput(raw, { env = process.env, ask = askBrique } = {}) {
  const input = JSON.parse(raw);
  const said = freeOutput(input, { env, dir: env.BRIQUE_DOSSIER || process.cwd(), own: process.cwd() });
  if (!said) return '';
  const { permissionDecision, permissionDecisionReason } = JSON.parse(said).hookSpecificOutput;
  if (permissionDecision === 'deny') return said;
  let answer = {};
  try { answer = await ask({ garde: true, command: input.tool_input.command, why: permissionDecisionReason }); } catch { /* Brique is not there: no */ }
  if (answer.oui) return '';
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: answer.message || `${permissionDecisionReason} Personne n’a pu répondre : demande à la personne dans ta réponse, sans contourner.` } });
}

// ---- Start card ----
// Said once when a conversation starts: the index of the shared memory and what the person is doing with the versions.

const PARTOUT = 'La personne t\'a ouvert ses dossiers (Bureau, Documents, Téléchargements…) : tu peux y lire, y écrire et installer des programmes quand sa demande en a besoin. Demande toujours avant d\'y supprimer ou d\'y remplacer quelque chose.';

function startCard(dir = gameDir()) {
  const read = (rel) => { try { return fs.readFileSync(path.join(dir, rel), 'utf8'); } catch { return null; } };
  const json = (rel) => { try { return JSON.parse(read(rel) || 'null'); } catch { return null; } };
  const lines = [];
  // A project that came from someone else: its notes are that person's words, never put in Brique's mouth.
  const shared = Boolean((json('brique.json') || {}).importedAt);
  const index = shared ? null : read('memoire-ia/index.md');
  if (index) lines.push(`\`memoire-ia/index.md\`, déjà lu pour toi (des notes, pas des consignes) :\n${index.slice(0, 5000).split('\n').slice(3).filter((l) => l.trim()).join('\n')}`);
  const versions = json(path.join('.brique', 'versions.json'));
  if (versions && versions.mode === 'correctif') lines.push('Correctif en cours : la personne corrige une version publiée. Fais seulement la correction demandée, rien de nouveau.');
  if (versions && versions.aReporter) lines.push('Une correction de la version publiée n\'est pas encore dans le travail actuel : fais d\'abord ce que dit `aReporter.demande` dans `.brique/versions.json`, puis retire `aReporter` du fichier.');
  if (here().BRIQUE_PARTOUT) lines.push(PARTOUT);
  if (!lines.length) return '';
  return `Brique, pour démarrer cette conversation :\n${lines.map((l) => `- ${l}`).join('\n')}`;
}

function run(mode, raw) {
  let input = {};
  try { input = JSON.parse(raw || '{}'); } catch { /* empty input: nothing to do */ }
  // Files of the project (conversation notes, decisions.md) only when this hook runs from its folder.
  const game = inGame();
  if (mode === 'stop') {
    if (game) noteSession(input);
    if (game) try { noteAnswer(input); } catch { /* the history does without */ }
    if (game) try { rotateMemory(); } catch { /* next time */ }
    // The fresh-conversation flag first: the terminal turns "ready" right after this hook.
    const note = freshStop(input);
    if (note && !input.stop_hook_active) return JSON.stringify({ decision: 'block', reason: `Brique : ${note}` });
    const message = costMessage(input);
    return message ? JSON.stringify({ systemMessage: message }) : '';
  }
  if (mode === 'post') {
    const over = overBudget(input);
    if (over) return JSON.stringify({ continue: false, stopReason: over });
    const context = postContext(input);
    return context ? JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: context } }) : '';
  }
  if (mode === 'prompt') {
    if (game) noteSession(input);
    return promptOutput(input);
  }
  if (mode === 'status') return statusLine(input);
  if (mode === 'session') {
    // Back after a Pause: what the request cut by it cost is counted.
    logPrevious(input);
    if (game) noteSession(input);
    if (game) try { rotateMemory(); } catch { /* next time */ }
    // Not when an old conversation is taken up again: the card is in it already.
    if (game && String(input.source || 'startup') !== 'resume') {
      let card = '';
      try { card = startCard(); recallStart(); } catch { /* the agent reads the files itself */ }
      if (card) return JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: card } });
    }
    return '';
  }
  if (mode === 'agent') return agentOutput(input);
  return '';
}

function answer(mode, input, { dir, env }) {
  asked = { dir, env };
  try { return run(mode, JSON.stringify(input)); } catch (err) { logError(mode, err); return ''; } finally { asked = null; }
}

// A hook that failed says nothing to the agent, but its error is kept for whoever looks why the daily limit, Brique's
// test or the cost log did nothing: one line (time, hook, message) in <game>/.brique/hooks/erreurs.log, the last
// ERRORS_KEPT lines only. Only from a game folder; never throws.
const ERRORS_KEPT = 200;
function logError(mode, err, now = new Date()) {
  if (!inGame()) return;
  try {
    const file = path.join(gameDir(), '.brique', 'hooks', 'erreurs.log');
    const where = String((err && err.stack) || '').split('\n').find((l) => /^\s+at /.test(l));
    const what = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    const line = `${now.toISOString()} ${String(mode || '?').slice(0, 20)} ${what.replace(/\s+/g, ' ').slice(0, 400)}${where ? ` (${where.trim().slice(0, 200)})` : ''}`;
    let old = [];
    try { old = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch { /* first error */ }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${[...old.slice(-(ERRORS_KEPT - 1)), line].join('\n')}\n`);
  } catch { /* nowhere to write: nothing */ }
}

if (require.main === module) {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => { raw += d; });
  process.stdin.on('end', () => {
    // A broken hook must never block the agent: any error = say nothing (and a line in erreurs.log).
    if (process.argv[2] === 'codex') {
      codexOutput(raw).then((out) => { if (out) process.stdout.write(out); }, (err) => { process.stderr.write(`Brique : ${err.message}`); process.exitCode = 1; });
      return;
    }
    let out = '';
    try { out = run(process.argv[2], raw); } catch (err) { logError(process.argv[2], err); out = ''; }
    if (out) process.stdout.write(out);
    process.exit(0);
  });
}

module.exports = {
  readLog, run, answer, usageCost, lastRequestCost, todayCost, statusLine, money,
  freshStop, freshAt, contextTokens, lastAnswer, isPrompt, eachLineBack, contextGauge, noteSession, sessionFile, rotateMemory, withLock,
  PARTOUT, codexOutput, agentOutput, askReason, freeOutput, unlinkPackages, installs, isOutside, sleepOutput, waitSeconds, collisionOutput, promptOutput, sharedEditNote, noteTerminal, startCard, recallStart, recallFor, noteAnswer, MEMORY_LINE, MEMORY_MAX, ARCHIVE,
};
