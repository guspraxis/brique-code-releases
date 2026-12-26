// The subscriptions' limits: an AI that says it reached one waits, goes on by itself when the limit is over, or hands its
// task to another AI (ipc/terminals.js relay). And how much of each one is used, from what the CLIs write on this PC.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { projectsRoot } = require('./paths');
const { readJson, writeJsonAtomic } = require('./json-file');

const HOUR = 3600 * 1000;
const UNKNOWN_MS = HOUR; // no time given: tried again after this long
const MARGIN_MS = 60 * 1000;

// Each CLI's own words, at the end of its screen.
const REACHED = {
  claude: /You.ve hit your (?:[\w-]+ ){0,2}limit|usage limit reached/i,
  codex: /You.ve hit your usage limit|Usage limit reached/i,
  gemini: /Usage limit reached for|exhausted your daily quota|exhausted your capacity/i,
  agy: /(?:quota|usage limit|rate limit) (?:reached|exceeded|exhausted)|exhausted your|You.ve (?:reached|hit) your/i,
  opencode: /You.ve hit your (?:[\w-]+ ){0,2}limit|usage limit (?:reached|has been reached)|quota exceeded/i,
};
const GO_ON = 'Ta limite d’abonnement est passée. Continue ta demande là où tu t’es arrêté.';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// When the limit is over, from « resets 3pm », « resets Dec 25 at 3:30pm », « try again at 15:05 », « try again in 2 days
// 3 hours ». null when it is not said.
function resetTime(text, now = Date.now()) {
  const said = /(?:resets?|try again)(?: (?:at|in|on|after))?\s+(.{1,60})/ig;
  let m;
  let found = null;
  while ((m = said.exec(text))) {
    const wait = /^(?:in\s+)?((?:\d+\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|s)\b[\s,]*(?:and\s+)?)+)/i.exec(m[1]);
    if (wait) {
      const unit = { d: 24 * HOUR, h: HOUR, m: 60000, s: 1000 };
      found = now + [...wait[1].matchAll(/(\d+)\s*([dhms])/ig)].reduce((sum, [, n, u]) => sum + n * unit[u.toLowerCase()], 0);
      continue;
    }
    const at = /^(?:(?:on\s+)?([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?(?:,|\s+at)?\s+)?(\d{1,2})(?::(\d\d))?\s*([ap]m)?/i.exec(m[1]);
    if (!at || (!at[5] && !at[6])) continue;
    const hour = (Number(at[4]) % (at[6] ? 12 : 24)) + (/pm/i.test(at[6] || '') ? 12 : 0);
    const d = new Date(now);
    const month = at[1] ? MONTHS.indexOf(at[1].toLowerCase()) : -1;
    if (month >= 0) d.setFullYear(Number(at[3]) || d.getFullYear(), month, Number(at[2]));
    d.setHours(hour, Number(at[5]) || 0, 0, 0);
    if (d.getTime() < now - 5 * 60000) { if (month >= 0) d.setFullYear(d.getFullYear() + 1); else d.setDate(d.getDate() + 1); }
    found = d.getTime();
  }
  return found;
}

// { until } when the last lines of that agent's screen say its limit is reached, else null.
function limitIn(agentId, screen, now = Date.now()) {
  const lines = String(screen || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(-16);
  const at = lines.findLastIndex((l) => REACHED[agentId]?.test(l));
  if (at < 0 || lines.slice(at).some((l) => l.includes(GO_ON.slice(0, 30)))) return null;
  return { until: resetTime(lines.slice(at, at + 6).join(' '), now), said: lines[at], after: lines.length - at };
}

const share = (used, resets) => (Number.isFinite(Number(used)) && used != null
  ? { used: Math.round(Number(used)), until: Number(resets) ? Number(resets) * (Number(resets) < 1e12 ? 1000 : 1) : null } : null);
// A window that is over counts as unused.
const current = (w, now) => (w && w.until && w.until < now ? { used: 0, until: null } : w);

// The newest Codex conversation of the last days that says how much is used.
function codexUsage(home = os.homedir(), now = Date.now()) {
  const root = path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'sessions');
  const files = [];
  for (let d = 0; d < 8; d += 1) {
    const day = new Date(now - d * 24 * HOUR);
    const dir = path.join(root, String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0'));
    try { for (const f of fs.readdirSync(dir)) if (f.endsWith('.jsonl')) files.push({ file: path.join(dir, f), at: fs.statSync(path.join(dir, f)).mtimeMs }); } catch { /* no work that day */ }
  }
  for (const { file, at } of files.sort((a, b) => b.at - a.at).slice(0, 5)) {
    let fd;
    try {
      fd = fs.openSync(file, 'r');
      const { size } = fs.fstatSync(fd);
      const buf = Buffer.alloc(Math.min(size, 256 * 1024));
      fs.readSync(fd, buf, 0, buf.length, size - buf.length);
      const line = buf.toString('utf8').split('\n').reverse().find((l) => l.includes('"rate_limits":{') && l.includes('"used_percent"'));
      const r = line && JSON.parse(line).payload?.rate_limits;
      if (r?.primary) return { five: share(r.primary.used_percent, r.primary.resets_at), week: share(r.secondary?.used_percent, r.secondary?.resets_at), at };
    } catch { /* being written: the one before */ } finally { if (fd !== undefined) fs.closeSync(fd); }
  }
  return null;
}

// What Claude Code gives its status line (agent-hook.js noteLimits).
function claudeUsage(root = projectsRoot()) {
  const got = readJson(path.join(root, '.brique-limites.json'), null);
  const r = got.ok && got.data;
  return r ? { five: share(r.five?.used, r.five?.until), week: share(r.week?.used, r.week?.until), at: r.at } : null;
}

// The same, said by its channel (canal-claude.js).
function noteClaude(limits, root = projectsRoot(), now = Date.now()) {
  const one = (w) => (Number.isFinite(w?.utilization) ? { used: w.utilization, until: Date.parse(w.resets_at) || null } : null);
  const [five, week] = [one(limits.five_hour), one(limits.seven_day)];
  if (five || week) try { writeJsonAtomic(path.join(root, '.brique-limites.json'), { five, week, at: now }); } catch { /* next time */ }
}

function usage({ home, root, now = Date.now() } = {}) {
  const out = {};
  for (const [id, u] of [['claude', claudeUsage(root)], ['codex', codexUsage(home, now)]]) {
    if (u?.five || u?.week) out[id] = { five: current(u.five, now), week: current(u.week, now), at: u.at };
  }
  return out;
}

class Limites {
  constructor(ctx, { now = Date.now, onLimit = () => {} } = {}) {
    this.onLimit = onLimit;
    this.ctx = ctx;
    this.now = now;
    this.waiting = new Map(); // terminal id -> { agentId, until }
    this.seen = new Map(); // terminal id -> the last limit message read there
  }

  start() { this.timer = setInterval(() => this.tick(), 20000); this.timer.unref?.(); }
  stop() { clearInterval(this.timer); }

  show(id, limite) {
    const meta = this.ctx.terminals.snapshot(id, { buffer: false })?.meta;
    if (!meta) return;
    if (limite) meta.limite = limite; else delete meta.limite;
    this.ctx.send('term:meta', { id, meta });
  }

  // An agent just stopped working: true when it is because of its limit. An old message still on the screen, further up
  // than when it came, is not one.
  check(id) {
    const meta = this.ctx.terminals.snapshot(id, { buffer: false })?.meta;
    const hit = meta?.kind === 'agent' ? limitIn(meta.agentId, this.ctx.terminals.screen(id), this.now()) : null;
    const before = this.seen.get(id);
    if (!hit || (before && before.said === hit.said && hit.after > before.after)) { this.clear(id); return false; }
    this.seen.set(id, hit);
    if (this.waiting.has(id)) return true;
    const limite = { until: hit.until || this.now() + UNKNOWN_MS, said: Boolean(hit.until) };
    this.waiting.set(id, { agentId: meta.agentId, ...limite });
    this.show(id, limite);
    setImmediate(() => { if (this.waiting.has(id)) this.onLimit(id, meta, limite); });
    return true;
  }

  clear(id) { if (this.waiting.delete(id)) this.show(id, null); }
  onStatus(id, status) {
    if (status === 'ready') this.check(id);
    if (status === 'busy' || status === 'exited') this.clear(id);
    if (status === 'exited') this.seen.delete(id);
  }
  held(id) { return this.waiting.has(id); }
  // An AI whose subscription is used up now: no helper is started with it.
  limited(agentId) { return [...this.waiting.values()].some((w) => w.agentId === agentId && w.until > this.now()); }

  tick() {
    for (const [id, w] of this.waiting) if (this.now() > w.until + (w.said ? MARGIN_MS : 0)) this.resume(id);
  }

  // The limit is over (or the person says so): the agent goes on with what it was doing.
  resume(id) {
    this.clear(id);
    const { terminals, delivery } = this.ctx;
    const snap = terminals.snapshot(id, { buffer: false });
    if (snap?.status !== 'ready') return; // it went on by itself, or it is gone
    if (/Stop and wait/i.test(terminals.screen(id))) terminals.write(id, '\x1b'); // Claude Code's menu
    delivery.push(id, GO_ON, { quiet: true, first: true });
  }
}

// Is this text a request going on, not a new one?
const carriesOn = (text) => text === GO_ON || /^Tu prends la suite de /.test(text);

// What the AI that takes over reads: the request, the files already changed, the last words. Short on purpose.
function relayBrief({ from, request, files = [], screen = '', team = null, own = false }) {
  const end = String(screen).split('\n').map((l) => l.trim()).filter((l) => l && !Object.values(REACHED).some((re) => re.test(l))).slice(-12).join(' / ').slice(-700);
  return [
    `Tu prends la suite de ${from}, arrêté par la limite de son abonnement.`,
    request ? `Sa demande : ${request}` : 'Sa demande n’est pas connue : regarde memoire-ia/plan.md et demande à la personne.',
    files.length ? `Fichiers qu’il a déjà changés : ${files.slice(0, 15).join(', ')}.` : '',
    end ? `La fin de son écran : ${end}` : '',
    `Regarde ce qui est déjà fait${own ? ' (git diff)' : ''}, ne refais pas, termine et teste.`,
    team && !/equipe\/rapports\//.test(request || '') ? `À la fin, écris equipe/rapports/${team}.md (3 à 8 lignes).` : '',
  ].filter(Boolean).join(' ');
}

module.exports = { Limites, relayBrief, carriesOn, limitIn, resetTime, usage, codexUsage, noteClaude };
