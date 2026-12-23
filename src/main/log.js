// Brique's own log (<user data>/logs/brique-AAAA-MM-JJ.log): what went wrong in the main process (agents that
// stopped, requests that failed), so « Copier le journal » (Comptes IA) gives the
// person, or Claude, the reason. One JSON line per event; 7 days kept, 5 Mo per day at most (the older half of a full
// day is kept in brique-AAAA-MM-JJ.1.log). Keys and tokens are masked before anything is written.
const fs = require('fs');
const path = require('path');

const KEEP_DAYS = 7;
const MAX_BYTES = 5 * 1024 * 1024;
const REPEAT_MS = 60000; // the same event with the same message: once a minute at most, with a count
const MAX_FIELD = 4000;

let dir = null;
let size = { file: null, bytes: 0 };
const recent = new Map(); // event + message -> { at, skipped }

// API keys (Anthropic, OpenAI, Google, ElevenLabs sk_…, Figma figd_…), bearer tokens, cookies, named tokens and long
// hex secrets (hashes).
const SECRETS = [
  [/sk-ant-[\w-]{8,}/g, 'sk-ant-…'], [/\bsk-[\w-]{16,}/g, 'sk-…'], [/\bAIza[\w-]{20,}/g, 'AIza…'], [/\bAQ\.[\w-]{20,}/g, 'AQ.…'],
  [/\bsk_[\w-]{16,}/g, 'sk_…'], [/\b(fig(?:d|ur?)_)[\w-]{16,}/g, '$1…'],
  [/(bearer\s+)[\w.~+/=-]{12,}/gi, '$1…'], [/(brique_appareil=)[^;\s"]+/gi, '$1…'],
  // A Discord bot token (three base64 parts with dots) and a Discord webhook.
  [/\b[MNO][\w-]{23,27}\.[\w-]{6}\.[\w-]{27,40}\b/g, 'jeton-discord…'], [/(discord(?:app)?\.com\/api\/webhooks\/\d+\/)[\w-]+/gi, '$1…'],
  [/((?:api[_-]?key|token|secret|password|mot de passe)["'\s:=\\]+)[^"'\s,}\\]{8,}/gi, '$1…'], [/\b[a-f0-9]{40,}\b/gi, '…'],
  // An email (an agent's screen, Claude's account line « …@gmail.com's Organization »): the name goes, the domain stays.
  [/\b[A-Za-z0-9._%+-]+@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})\b/g, '…@$1'],
];
function mask(text) {
  let out = String(text);
  for (const [re, by] of SECRETS) out = out.replace(re, by);
  return out;
}

const day = (t = new Date()) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
const fileFor = (t) => path.join(dir, `brique-${day(t)}.log`);

// Where the log goes; old days are removed. Tests call it with a temporary folder.
function init(logDir) {
  dir = logDir;
  size = { file: null, bytes: 0 };
  recent.clear();
  try {
    fs.mkdirSync(dir, { recursive: true });
    const old = Date.now() - KEEP_DAYS * 86400000;
    for (const f of fs.readdirSync(dir)) {
      if (!/^brique-\d{4}-\d\d-\d\d(\.1)?\.log$/.test(f)) continue;
      try { if (fs.statSync(path.join(dir, f)).mtimeMs < old) fs.rmSync(path.join(dir, f), { force: true }); } catch { /* in use */ }
    }
  } catch { /* no log: Brique works the same */ }
}

function clip(value) {
  if (value instanceof Error) return clip(value.stack || value.message);
  if (typeof value === 'string') return value.length > MAX_FIELD ? `${value.slice(0, MAX_FIELD)}…` : value;
  return value;
}

// level: 'erreur' | 'attention' | 'info'. details: small plain values (an Error becomes its stack).
function write(level, event, details = {}) {
  if (!dir) return;
  try {
    const fields = {};
    for (const [k, v] of Object.entries(details || {})) if (v !== undefined) fields[k] = clip(v);
    // Only the very same event (same details) is a repeat.
    const key = `${event}|${JSON.stringify(fields)}`.slice(0, 2000);
    const now = Date.now();
    const seen = recent.get(key);
    if (seen && now - seen.at < REPEAT_MS) { seen.skipped++; return; }
    if (seen?.skipped) fields.repete = seen.skipped;
    recent.set(key, { at: now, skipped: 0 });
    if (recent.size > 500) recent.delete(recent.keys().next().value);
    const line = `${mask(JSON.stringify({ t: new Date(now).toISOString(), niveau: level, evenement: event, ...fields }))}\n`;
    const file = fileFor(new Date(now));
    if (size.file !== file) {
      let bytes = 0;
      try { bytes = fs.statSync(file).size; } catch { /* new day */ }
      size = { file, bytes };
    }
    if (size.bytes + line.length > MAX_BYTES) {
      // A full day: its first half goes aside, the newest lines always have room.
      try { fs.renameSync(file, file.replace(/\.log$/, '.1.log')); } catch { /* kept as it is */ }
      size.bytes = 0;
    }
    fs.appendFileSync(file, line);
    size.bytes += Buffer.byteLength(line);
  } catch { /* the log never breaks the app */ }
}

const error = (event, details) => write('erreur', event, details);
const warn = (event, details) => write('attention', event, details);
const info = (event, details) => write('info', event, details);
// For promises Brique does not wait for: .catch(log.catcher('carte')) instead of .catch(() => {}).
const catcher = (event, details = {}) => (err) => warn(event, { ...details, error: err });

// The last lines of the log, readable (oldest first), at most `max` characters.
function tail(max = 200000) {
  if (!dir) return '';
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /^brique-\d{4}-\d\d-\d\d(\.1)?\.log$/.test(f)); } catch { return ''; }
  // Day order, and a day's older half (.1) before the day itself.
  files.sort((a, b) => a.replace('.1.log', '.0.log').localeCompare(b.replace('.1.log', '.0.log')));
  const parts = [];
  let left = max;
  for (const f of files.reverse()) {
    if (left <= 0) break;
    let text = '';
    try {
      const full = path.join(dir, f);
      const st = fs.statSync(full);
      const start = Math.max(0, st.size - left);
      const fd = fs.openSync(full, 'r');
      const buf = Buffer.alloc(st.size - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      fs.closeSync(fd);
      text = buf.toString('utf8');
      if (start > 0) text = text.slice(text.indexOf('\n') + 1);
    } catch { continue; }
    parts.unshift(text);
    left -= text.length;
  }
  // Masked again when read: lines written before a mask was added (an email of an older day) never leave either.
  return parts.join('').split('\n').filter(Boolean).map((l) => mask(readable(l))).join('\n');
}

// One JSON line as "2026-11-03 14:02:11 [erreur] agent-arrete : code=1 …" (the PC's time).
function readable(line) {
  let j;
  try { j = JSON.parse(line); } catch { return line; }
  const { t, niveau, evenement, ...rest } = j;
  const d = new Date(t);
  const two = (n) => String(n).padStart(2, '0');
  const when = Number.isNaN(d.getTime()) ? String(t || '')
    : `${day(d)} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
  const more = Object.entries(rest).map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`).join(' · ');
  return `${when} [${niveau}] ${evenement}${more ? ` : ${more}` : ''}`;
}

// Claude Code keeps the logs of the MCP servers its agents start (Brique) per folder:
// %LOCALAPPDATA%\claude-cli-nodejs\Cache\<folder as C--Users-…>\mcp-logs-<server>\<date>.jsonl. Brique's own log
// cannot see those servers: the newest file of each, last lines, for « Copier le journal ».
function agentMcpLogs(gameDir, { cacheRoot = path.join(process.env.LOCALAPPDATA || path.join(require('os').homedir(), 'AppData', 'Local'), 'claude-cli-nodejs', 'Cache'), lines = 30 } = {}) {
  const base = path.join(cacheRoot, String(path.resolve(gameDir)).replace(/[^a-zA-Z0-9]/g, '-'));
  const out = [];
  let servers = [];
  try { servers = fs.readdirSync(base).filter((d) => d.startsWith('mcp-logs-')); } catch { return out; }
  for (const server of servers.sort()) {
    try {
      const folder = path.join(base, server);
      // Newest first; the names are dates, so they settle files written in the same instant.
      const newest = fs.readdirSync(folder).map((f) => ({ f, t: fs.statSync(path.join(folder, f)).mtimeMs }))
        .sort((a, b) => b.t - a.t || b.f.localeCompare(a.f))[0];
      if (!newest) continue;
      const text = fs.readFileSync(path.join(folder, newest.f), 'utf8');
      const last = text.split('\n').filter((l) => l.trim()).slice(-lines).map((l) => mask(l.length > 400 ? `${l.slice(0, 400)}…` : l));
      out.push({ server: server.slice('mcp-logs-'.length), file: newest.f, at: newest.t, lines: last });
    } catch { /* unreadable: skipped */ }
  }
  return out;
}

// The text « Copier le journal » puts on the clipboard: who, when, the open game, Brique's log, the agents' MCP logs.
function report({ version = '', game = null, max = 150000, cacheRoot } = {}) {
  const head = [`Journal de Brique ${version} — ${new Date().toLocaleString('fr-FR')} — ${process.platform} ${require('os').release()}`];
  if (game) head.push(`Projet ouvert : ${game.name} (${game.dir})`);
  const parts = [head.join('\n'), `== Brique ==\n${tail(max) || '(rien de noté)'}`];
  if (game) {
    for (const s of agentMcpLogs(game.dir, cacheRoot ? { cacheRoot } : {})) {
      parts.push(`== Serveur MCP « ${s.server} » des agents Claude (${s.file}) ==\n${s.lines.join('\n')}`);
    }
  }
  return parts.join('\n\n');
}

module.exports = { init, write, error, warn, info, catcher, tail, mask, readable, agentMcpLogs, report, folder: () => dir, MAX_BYTES };
