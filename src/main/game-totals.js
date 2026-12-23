// Totals of a game since its start, for « Historique »: tokens and API-price cost per model, read from the agents'
// own transcripts in this game folder.
// - Claude Code: ~/.claude/projects/<folder>/**/*.jsonl (sub-agents included), one count per API answer, priced
//   with agent-hook's table (the same prices as the cost line under Claude);
// - Codex: ~/.codex/sessions/**/*.jsonl whose session started in this folder (tokens only: no API price list).
// Transcripts reach gigabytes, so each file is read once, in chunks without blocking the window, then only what was
// appended since; the per-file results are kept in a cache file.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { usageCost } = require('./agent-hook');
const { claudeFolder } = require('./task-log');
const { dirOf } = require('./espaces');

const CHUNK = 4 * 1024 * 1024;
const VERSION = 2;

function jsonlFiles(dir) {
  const out = [];
  (function walk(d) {
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith('.jsonl')) out.push(full);
    }
  })(dir);
  return out;
}

// Calls onLine for every complete line from byte `from`; returns the offset after the last complete line.
async function readLines(file, from, onLine) {
  const handle = await fs.promises.open(file, 'r');
  try {
    const size = (await handle.stat()).size;
    let pos = from;
    let rest = '';
    let done = from;
    const buf = Buffer.alloc(CHUNK);
    while (pos < size) {
      const { bytesRead } = await handle.read(buf, 0, Math.min(CHUNK, size - pos), pos);
      if (!bytesRead) break;
      pos += bytesRead;
      const text = rest + buf.toString('utf8', 0, bytesRead);
      const lines = text.split('\n');
      rest = lines.pop();
      for (const line of lines) onLine(line);
      done = pos - Buffer.byteLength(rest, 'utf8');
      await new Promise((r) => setImmediate(r)); // let the window breathe between chunks
    }
    return done;
  } finally {
    await handle.close();
  }
}

const emptyRow = () => ({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0, cost: 0, answers: 0 });
function add(rows, model, row) {
  const r = rows[model] || (rows[model] = emptyRow());
  for (const k of Object.keys(row)) r[k] += row[k];
}

// A request written by the person (or sent by Brique), not a tool result or a command's output.
function claudePrompt(line) {
  if (!line.includes('"type":"user"')) return null;
  let j;
  try { j = JSON.parse(line); } catch { return null; }
  const c = j.message?.content;
  const text = typeof c === 'string' ? c : Array.isArray(c) && c.length && c.every((p) => p.type === 'text') ? c.map((p) => p.text).join('') : null;
  if (j.type !== 'user' || j.isMeta || j.isSidechain || !text || /^\s*(<|Caveat:)/.test(text)) return null;
  return { id: j.uuid || j.promptId, at: Date.parse(j.timestamp) || 0 };
}

// One Claude transcript line → { id, model, row } when it carries an API answer's usage.
function claudeLine(line) {
  if (!line.includes('"usage"')) return null;
  let j;
  try { j = JSON.parse(line); } catch { return null; }
  const m = j.message;
  const u = m?.usage;
  if (!u || !m.model || m.model === '<synthetic>') return null;
  return {
    id: m.id || j.requestId || j.uuid,
    model: m.model,
    row: {
      input: u.input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0, cacheRead: u.cache_read_input_tokens || 0,
      output: u.output_tokens || 0, cost: usageCost(m.model, u, u.speed), answers: 1,
    },
  };
}

class GameTotals {
  constructor({ cacheDir, home = os.homedir() }) {
    this.cacheDir = cacheDir;
    this.home = home;
    this.busy = new Map(); // game dir -> running promise
  }

  cacheFile(dir) { return path.join(this.cacheDir, `${claudeFolder(path.resolve(dir))}.json`); }

  readCache(dir) {
    try {
      const c = JSON.parse(fs.readFileSync(this.cacheFile(dir), 'utf8'));
      if (c.version === VERSION) return c;
    } catch { /* first time */ }
    return { version: VERSION, claude: {}, codex: {} };
  }

  // Totals for a game folder. Concurrent calls for one game share the same reading.
  // projectId: also what its agents did in their own copies (espaces.js), even the ones gone since.
  totals(dir, projectId = null) {
    if (!this.busy.has(dir)) this.busy.set(dir, this.compute(dir, projectId).finally(() => this.busy.delete(dir)));
    return this.busy.get(dir);
  }

  async compute(dir, projectId) {
    const cache = this.readCache(dir);
    // Claude: per file, its answers by message id (the same answer is written once per content block, and a resumed
    // conversation may copy earlier ones), so the totals count every answer once.
    const claudeRoot = path.join(this.home, '.claude', 'projects');
    const copies = projectId && process.env.BRIQUE_ESPACES ? path.resolve(dirOf(projectId, '')) + path.sep : null;
    let folders = [];
    try { folders = copies ? fs.readdirSync(claudeRoot).filter((f) => f.startsWith(claudeFolder(copies)) && /^\d+$/.test(f.slice(copies.length))) : []; } catch { /* no Claude here */ }
    const claudeFiles = [claudeFolder(path.resolve(dir)), ...folders].flatMap((f) => jsonlFiles(path.join(claudeRoot, f)));
    for (const file of claudeFiles) {
      let st;
      try { st = fs.statSync(file); } catch { continue; }
      const old = cache.claude[file];
      const entry = old && old.offset <= st.size ? old : { offset: 0, answers: {}, prompts: {} };
      if (entry.offset === st.size) { cache.claude[file] = entry; continue; }
      // Sub-agents' first message comes from the main agent, not from the person: not a task.
      const main = !file.split(path.sep).includes('subagents');
      entry.offset = await readLines(file, entry.offset, (line) => {
        const a = claudeLine(line);
        if (a) { entry.answers[a.id] = [a.model, a.row.input, a.row.cacheWrite, a.row.cacheRead, a.row.output, a.row.cost]; return; }
        const p = main && claudePrompt(line);
        if (p && p.id) entry.prompts[p.id] = p.at;
      });
      cache.claude[file] = entry;
    }
    const prompts = new Map();
    for (const entry of Object.values(cache.claude)) for (const [id, at] of Object.entries(entry.prompts || {})) prompts.set(id, at);
    const seen = new Set();
    const models = {};
    for (const entry of Object.values(cache.claude)) {
      for (const [id, [model, input, cacheWrite, cacheRead, output, cost]] of Object.entries(entry.answers)) {
        if (seen.has(id)) continue;
        seen.add(id);
        add(models, model, { input, cacheWrite, cacheRead, output, cost, answers: 1 });
      }
    }

    // Codex: sessions started in this folder (first line), summed per model from their token_count events.
    const codexDir = path.join(this.home, '.codex', 'sessions');
    const sameDir = (a) => {
      const cwd = path.resolve(String(a || '')).toLowerCase();
      return cwd === path.resolve(dir).toLowerCase() || Boolean(copies && cwd.startsWith(copies.toLowerCase()));
    };
    for (const file of jsonlFiles(codexDir)) {
      let st;
      try { st = fs.statSync(file); } catch { continue; }
      let entry = cache.codex[file];
      if (entry && entry.other && entry.size === st.size) continue;
      if (!entry || entry.offset > st.size) {
        let first = '';
        try {
          const fd = fs.openSync(file, 'r');
          const buf = Buffer.alloc(16384);
          const n = fs.readSync(fd, buf, 0, buf.length, 0);
          fs.closeSync(fd);
          first = buf.toString('utf8', 0, n).split('\n')[0];
        } catch { continue; }
        let meta = null;
        try { meta = JSON.parse(first); } catch { /* cut first line */ }
        if (meta?.type !== 'session_meta' || !sameDir(meta.payload?.cwd)) { cache.codex[file] = { other: true, size: st.size }; continue; }
        entry = { offset: 0, model: '', row: emptyRow() };
      }
      if (entry.offset === st.size) { cache.codex[file] = entry; continue; }
      entry.offset = await readLines(file, entry.offset, (line) => {
        if (line.includes('"user_message"')) {
          try { const j = JSON.parse(line); if (j.payload?.type === 'user_message') { entry.prompts = (entry.prompts || 0) + 1; entry.first = entry.first || Date.parse(j.timestamp) || 0; } } catch { /* cut */ }
          return;
        }
        if (!line.includes('"token_count"')) {
          const m = /"model":"([^"]+)"/.exec(line);
          if (m) entry.model = m[1];
          return;
        }
        let j;
        try { j = JSON.parse(line); } catch { return; }
        const u = j.payload?.info?.last_token_usage;
        if (j.payload?.type !== 'token_count' || !u) return;
        const cached = u.cached_input_tokens || 0;
        const r = entry.row;
        r.input += Math.max(0, (u.input_tokens || 0) - cached);
        r.cacheRead += cached;
        r.output += u.output_tokens || 0;
        r.answers += 1;
      });
      cache.codex[file] = entry;
    }
    const codex = {};
    let codexPrompts = 0;
    const firsts = [...prompts.values()].filter(Boolean);
    for (const entry of Object.values(cache.codex)) {
      if (entry.other) continue;
      add(codex, entry.model || 'codex', entry.row);
      codexPrompts += entry.prompts || 0;
      if (entry.first) firsts.push(entry.first);
    }

    fs.mkdirSync(this.cacheDir, { recursive: true });
    fs.writeFileSync(this.cacheFile(dir), JSON.stringify(cache));
    return { ...summarize(models, codex), requests: prompts.size + codexPrompts, since: firsts.length ? Math.min(...firsts) : null };
  }
}

// Readable model names: claude-opus-5-5 → Opus 5.5, claude-sonnet-4-5-20250929 → Sonnet 4.5.
function modelName(id) {
  const m = /(fable|mythos|opus|sonnet|haiku)-(\d+)(?:-(\d))?(?!\d)/i.exec(id);
  if (m) return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}`;
  return id;
}

function summarize(models, codex) {
  const rows = [
    ...Object.entries(models).map(([id, r]) => ({ agent: 'claude', model: modelName(id), id, ...r, tokens: r.input + r.cacheWrite + r.cacheRead + r.output })),
    ...Object.entries(codex).map(([id, r]) => ({ agent: 'codex', model: id, id, ...r, cost: null, tokens: r.input + r.cacheRead + r.output })),
  ].sort((a, b) => b.tokens - a.tokens);
  return {
    tokens: rows.reduce((n, r) => n + r.tokens, 0),
    cost: rows.reduce((n, r) => n + (r.cost || 0), 0),
    rows,
  };
}

module.exports = { GameTotals, modelName, claudeLine, summarize, readLines };
