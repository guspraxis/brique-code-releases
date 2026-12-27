// A conversation with Claude Code or Codex, read from the file their own program writes on this PC: what the person
// said, what the AI answered, each thing it did. Nothing is asked to the AI and no account is read.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { isPrompt } = require('./agent-hook');
const { claudeFolder } = require('./task-log');

const FIRST_READ = 12 * 1024 * 1024; // a longer conversation starts further on
const MAX_ITEMS = 1500;
const MAX_OUT = 4000;
const MAX_LINES = 300;

const cut = (text, max) => (text.length > max ? `${text.slice(0, max)}…` : text);
const plain = (text) => String(text ?? '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r/g, '');
// The end of a command's output says how it went.
const tail = (text) => { const t = plain(text).trim(); return t.length > MAX_OUT ? `…${t.slice(-MAX_OUT)}` : t; };
const textOf = (content) => (typeof content === 'string' ? content : Array.isArray(content) ? content.map((b) => b?.text || '').filter(Boolean).join('\n') : '');

// « 12 tests réussis, 1 raté », in the words of the usual test programs.
function tests(out) {
  const last = (...res) => { for (const re of res) { const all = [...out.matchAll(re)]; if (all.length) return Number(all[all.length - 1][1]); } return null; };
  const ok = last(/^\s*(?:Tests:?\s.*?)(\d+) passed/gm, /^[#ℹ]\s*pass (\d+)/gm, /(\d+) passing/g, /(\d+) passed/g);
  const ko = last(/^\s*(?:Tests:?\s.*?)(\d+) failed/gm, /^[#ℹ]\s*fail (\d+)/gm, /(\d+) failing/g, /(\d+) failed/g);
  return ok == null && ko == null ? null : { ok: ok || 0, ko: ko || 0 };
}

const TEST_COMMAND = /\b(?:npm|yarn|pnpm|bun|cargo|go|mvn|dotnet|deno|gradlew(?:\.bat)?)(?: run)? test|--test\b|\b(?:jest|vitest|pytest|mocha|phpunit|playwright test)\b/;

class Fil {
  constructor(file, { dir = '', agentId = 'claude', max = FIRST_READ } = {}) {
    Object.assign(this, { file, dir, agentId, max });
    this.pos = null;
    this.rest = Buffer.alloc(0);
    this.items = [];
    this.calls = new Map(); // the AI's call id -> its item
    this.v = 0;
    this.n = 0;
    this.cut = false;
  }

  // Reads what was added since the last time.
  async read() {
    if (this.reading) return this.reading;
    this.reading = this.readNow().finally(() => { this.reading = null; });
    return this.reading;
  }

  async readNow() {
    const handle = await fs.promises.open(this.file, 'r');
    try {
      const { size } = await handle.stat();
      if (this.pos === null) {
        this.pos = Math.max(0, size - this.max);
        this.cut = this.skip = this.pos > 0;
      }
      while (this.pos < size) {
        const buf = Buffer.alloc(Math.min(1024 * 1024, size - this.pos));
        const { bytesRead } = await handle.read(buf, 0, buf.length, this.pos);
        if (!bytesRead) break;
        this.pos += bytesRead;
        this.take(buf.subarray(0, bytesRead));
      }
    } finally { await handle.close(); }
    if (this.items.length > MAX_ITEMS) { this.items = this.items.slice(-MAX_ITEMS); this.cut = true; }
  }

  take(chunk) {
    let data = Buffer.concat([this.rest, chunk]);
    for (let end = data.indexOf(10); end >= 0; end = data.indexOf(10)) {
      const line = data.subarray(0, end);
      data = data.subarray(end + 1);
      if (this.skip) { this.skip = false; continue; }
      let entry;
      try { entry = JSON.parse(line.toString('utf8')); } catch { continue; }
      try { if (this.agentId === 'codex') this.codex(entry); else this.claude(entry); } catch { /* a line of a newer version */ }
    }
    this.rest = Buffer.from(data);
  }

  add(item) {
    const full = { i: this.n++, v: ++this.v, ...item };
    this.items.push(full);
    return full;
  }

  change(item, more) { Object.assign(item, more, { v: ++this.v }); }

  // Items new or changed since v.
  since(v = 0) { return this.items.filter((x) => x.v > v); }

  rel(file) {
    const f = String(file || '');
    const r = this.dir && path.isAbsolute(f) ? path.relative(this.dir, f) : f;
    return (r && !r.startsWith('..') ? r : f).split('\\').join('/');
  }

  said(text, at) {
    // Without what Brique adds for an AI that has no start card (equipe.js).
    const t = plain(text).trim().replace(/(\S)\s*\(Brique : [^\n]*\)$/, '$1');
    if (!t) return;
    if (/^\[Request interrupted by user/.test(t)) { this.add({ k: 'note', text: 'Arrêté.', at }); return; }
    this.add({ k: 'toi', text: cut(t, 20000), at, brique: /^Brique\b/.test(t) || /^Tu es une aide\b/.test(t) || undefined });
  }

  action(id, act, at) {
    const item = this.add({ k: 'action', at, ok: null, ...act });
    if (id) this.calls.set(id, item);
    return item;
  }

  // ---- Claude Code ----
  claude(e) {
    if (e.isSidechain) return;
    const at = Date.parse(e.timestamp) || 0;
    if (e.type === 'attachment') {
      const a = e.attachment || {};
      if (a.type === 'queued_command' && (!a.commandMode || a.commandMode === 'prompt') && a.origin?.kind !== 'task-notification') {
        const text = textOf(a.prompt);
        if (!/^\s*<task-notification>/.test(text)) this.said(text, at);
      }
      return;
    }
    if (e.type === 'system') { if (e.subtype === 'compact_boundary') this.add({ k: 'note', text: 'Le début de la conversation a été résumé pour l’IA. Tout reste visible ici.', at }); return; }
    const content = e.message?.content;
    if (e.type === 'user') {
      if (Array.isArray(content)) for (const b of content) if (b?.type === 'tool_result') this.claudeResult(b, e.toolUseResult, at);
      if (isPrompt(e)) this.said(textOf(content), at);
      return;
    }
    if (e.type !== 'assistant' || !Array.isArray(content)) return;
    for (const b of content) {
      if (b.type === 'text' && b.text?.trim()) this.add(e.isApiErrorMessage ? { k: 'erreur', text: b.text.trim(), at } : { k: 'texte', text: b.text.trim(), at });
      else if (b.type === 'tool_use') this.action(b.id, this.claudeTool(b.name, b.input || {}), at);
    }
  }

  claudeTool(name, x) {
    const file = this.rel(x.file_path || x.notebook_path || x.path);
    switch (name) {
      case 'Read': return { kind: 'lire', what: file };
      case 'Grep': case 'Glob': return { kind: 'chercher', what: x.pattern || '' };
      case 'LS': return { kind: 'chercher', what: file || '.' };
      case 'Edit': case 'NotebookEdit': return { kind: 'modifier', what: file, ...lines(x.old_string, x.new_string ?? x.new_source) };
      case 'MultiEdit': {
        const all = (x.edits || []).map((d) => lines(d.old_string, d.new_string));
        return { kind: 'modifier', what: file, plus: sum(all, 'plus'), minus: sum(all, 'minus'), lines: all.flatMap((d) => d.lines).slice(0, MAX_LINES) };
      }
      case 'Write': return { kind: 'modifier', what: file, ...lines('', x.content) };
      case 'Bash': case 'PowerShell': return command(x.command, x.description);
      case 'WebFetch': return { kind: 'web', what: x.url || '' };
      case 'WebSearch': return { kind: 'web', what: x.query || '' };
      case 'Task': case 'Agent': return { kind: 'aide', what: x.description || '', detail: cut(String(x.prompt || ''), MAX_OUT) };
      case 'TodoWrite': return { kind: 'plan', steps: (x.todos || []).map((t) => ({ text: t.content, state: t.status })) };
      case 'TaskCreate': return { kind: 'plan', what: x.subject || '' };
      case 'Skill': return { kind: 'outil', what: x.skill || x.command || 'méthode' };
      case 'AskUserQuestion': return { kind: 'question', what: x.questions?.[0]?.question || '', wait: true };
      case 'ExitPlanMode': return { kind: 'question', what: 'Son plan est prêt', detail: cut(String(x.plan || ''), 20000), wait: true };
      default: return tool(name, x);
    }
  }

  claudeResult(b, result, at) {
    const item = this.calls.get(b.tool_use_id);
    if (!item) return;
    this.calls.delete(b.tool_use_id);
    const out = textOf(b.content);
    const more = { ok: !b.is_error, wait: undefined, ms: took(item, at) };
    if (item.kind === 'modifier' && Array.isArray(result?.structuredPatch) && result.structuredPatch.length) {
      const all = result.structuredPatch.flatMap((p) => p.lines || []);
      Object.assign(more, { plus: all.filter((l) => l[0] === '+').length, minus: all.filter((l) => l[0] === '-').length, lines: all.slice(0, MAX_LINES).map((l) => cut(l, 500)) });
    }
    if (['lancer', 'outil', 'apercu', 'web', 'github', 'aide', 'question', 'memoire'].includes(item.kind) || b.is_error) this.output(item, out, more);
    this.change(item, more);
  }

  output(item, out, more) {
    more.out = tail(out);
    if (REFUSED.test(out)) Object.assign(more, { ok: false, refused: true, out: tail(out.replace(/^[\s\S]*PreToolUse hook: /, '')) });
    if (item.kind === 'lancer' && TEST_COMMAND.test(item.detail || '')) more.tests = tests(plain(out)) || undefined;
  }

  // ---- Codex ----
  codex(e) {
    const at = Date.parse(e.timestamp) || 0;
    const p = e.payload || {};
    if (e.type === 'compacted') { this.add({ k: 'note', text: 'Le début de la conversation a été résumé pour l’IA. Tout reste visible ici.', at }); return; }
    if (e.type === 'event_msg') {
      if (p.type === 'turn_aborted') this.add({ k: 'note', text: 'Arrêté.', at });
      if (p.type === 'error') this.add({ k: 'erreur', text: String(p.message || 'Erreur'), at });
      return;
    }
    if (e.type !== 'response_item') return;
    if (p.type === 'message') {
      const text = textOf(p.content).trim();
      if (p.role === 'assistant' && text) this.add({ k: 'texte', text, at });
      // Codex puts its own notes in the person's place: <environment_context>, the project's AGENTS.md…
      else if (p.role === 'user' && !/^(<[a-z_]+[ >]|# AGENTS\.md)/i.test(text)) this.said(text, at);
      return;
    }
    if (p.type === 'function_call') {
      let x = {};
      try { x = JSON.parse(p.arguments || '{}'); } catch { /* shown without its details */ }
      this.action(p.call_id, this.codexTool(p.name, x, p.namespace), at);
    } else if (p.type === 'custom_tool_call') {
      this.action(p.call_id, p.name === 'apply_patch' ? this.patch(p.input) : { kind: 'lancer', what: 'du code', detail: cut(String(p.input || ''), MAX_OUT) }, at);
    } else if (p.type === 'local_shell_call') {
      this.action(p.call_id, this.codexTool('shell', { command: p.action?.command }), at);
    } else if (p.type === 'web_search_call') {
      this.change(this.action(null, { kind: 'web', what: p.action?.query || p.action?.url || '' }, at), { ok: true });
    } else if (p.type === 'function_call_output' || p.type === 'custom_tool_call_output') {
      const item = this.calls.get(p.call_id);
      if (!item) return;
      this.calls.delete(p.call_id);
      let out = typeof p.output === 'string' ? p.output : textOf(p.output?.content ?? p.output);
      let code = null;
      try { const j = JSON.parse(out); if (typeof j.output === 'string') { out = j.output; code = j.metadata?.exit_code ?? null; } } catch { /* plain text */ }
      const said = /^(?:Process exited with code|Exit code:) (-?\d+)/m.exec(out);
      if (code === null && said) code = Number(said[1]);
      const more = { ok: code === null ? p.output?.success !== false : code === 0, ms: took(item, at) };
      if (item.kind !== 'modifier' && item.kind !== 'plan' || !more.ok) this.output(item, out.replace(/^[\s\S]{0,400}?\nOutput:\n/, ''), more);
      this.change(item, more);
    }
  }

  codexTool(name, x, namespace) {
    if (name === 'apply_patch') return this.patch(x.input || x.patch);
    if (/^(shell|shell_command|exec_command|local_shell|container\.exec|unified_exec)$/.test(name)) {
      let c = x.command ?? x.cmd ?? '';
      // ["bash", "-lc", "the command"]
      if (Array.isArray(c)) c = c.length > 2 && /^-|^\//.test(c[c.length - 2]) ? c[c.length - 1] : c.join(' ');
      if (/^\s*(applypatch|apply_patch)\b/.test(c)) return this.patch(c);
      return command(c, x.justification);
    }
    if (name === 'update_plan') return { kind: 'plan', steps: (x.plan || []).map((s) => ({ text: s.step, state: s.status })) };
    if (name === 'view_image') return { kind: 'lire', what: this.rel(x.path) };
    if (name === 'write_stdin') return { kind: 'lancer', what: 'La suite de la commande', detail: '' };
    return tool(namespace ? `${namespace}__${name}` : name, x);
  }

  patch(text) {
    const all = String(text || '').split('\n');
    const files = all.map((l) => /^\*\*\* (?:Update|Add|Delete) File: (.+)$/.exec(l)?.[1]).filter(Boolean).map((f) => this.rel(f.trim()));
    const body = all.filter((l) => /^[-+ ]/.test(l) || (files.length > 1 && /^\*\*\* \w+ File/.test(l)));
    return {
      kind: 'modifier', what: files.join(', ') || 'des fichiers', files: Math.max(1, files.length),
      plus: body.filter((l) => l[0] === '+').length, minus: body.filter((l) => l[0] === '-').length, lines: body.slice(0, MAX_LINES).map((l) => cut(l, 500)),
    };
  }
}

// Said no by the person or by Brique's guard, not a failure.
const REFUSED = /Command blocked by PreToolUse hook|^(?:<tool_use_error>)?(?:La personne a (?:dit non|répondu)|Brique : )|^The user doesn't want to/;
const took = (item, at) => (at && item.at ? Math.max(0, at - item.at) : undefined);
const sum = (list, key) => list.reduce((n, x) => n + x[key], 0);

function lines(before, after) {
  const list = (text, sign) => (text ? String(text).replace(/\n$/, '').split('\n').map((l) => sign + cut(l, 500)) : []);
  const minus = list(before, '-');
  const plus = list(after, '+');
  return { plus: plus.length, minus: minus.length, lines: [...minus, ...plus].slice(0, MAX_LINES) };
}

function command(text, why) {
  const c = Array.isArray(text) ? text.join(' ') : String(text || '');
  return { kind: 'lancer', what: cut(String(why || c).split('\n')[0], 160), detail: cut(c, MAX_OUT), test: TEST_COMMAND.test(c) || undefined };
}

const STEPS = { cliquer: 'clic sur', ecrire: 'écrit dans', touche: 'touche', aller: 'page', defiler: 'défile', attendre: 'attend', taille: 'taille', recharger: 'recharge', relancer: 'relance', arreter: 'ferme', retour: 'page d’avant' };

function tool(name, x) {
  const [, server, own] = /^(?:mcp__)?([\w-]+?)__(.+)$/.exec(name || '') || [null, '', name || 'outil'];
  const detail = cut(JSON.stringify(x, null, 1), MAX_OUT);
  if (/^brique$/i.test(server) && own === 'github') return { kind: 'github', what: x.action || x.quoi || '', detail };
  if (/^brique$/i.test(server) && own === 'apercu') {
    const steps = (Array.isArray(x.etapes) ? x.etapes : []).map((s) => [STEPS[s?.action] || s?.action, s?.quoi && `« ${s.quoi} »`].filter(Boolean).join(' '));
    return { kind: 'apercu', what: cut(steps.join(', '), 160), detail: '' };
  }
  if (/^brique$/i.test(server) && own === 'web') return { kind: 'web', what: cut([x.page, x.trouver && `« ${x.trouver} »`, ...(Array.isArray(x.etapes) ? x.etapes : []).map((s) => [STEPS[s?.action] || s?.action, s?.quoi && `« ${s.quoi} »`].filter(Boolean).join(' '))].filter(Boolean).join(', '), 160) };
  if (/^brique$/i.test(server) && own === 'outils') return { kind: 'outil', what: [x.service || 'un service', x.outil && String(x.outil).replace(/[_-]/g, ' ')].filter(Boolean).join(' · '), detail };
  if (/^brique$/i.test(server) && own === 'cles') return { kind: 'outil', what: ['Clés', { voir: 'celles du projet', demander: `demande ${x.nom || x.service || ''}`, appeler: `essaie ${x.nom || ''}` }[x.action]].filter(Boolean).join(' · '), detail };
  if (/^brique$/i.test(server) && own === 'memoire') return { kind: 'memoire', what: x.action || '', detail };
  return { kind: 'outil', what: server ? `${own.replace(/_/g, ' ')} (${server})` : own.replace(/_/g, ' '), detail };
}

// ---- The question a CLI asks on its screen ----
// « ❯ 1. Yes », « 2. No… »: { text, options: [{ n, label }] }. null when the screen shows no numbered choice.
function question(screen) {
  const raw = String(screen || '').split('\n');
  const rows = raw.map((l) => l.replace(/[│┃║╭╮╰╯─━═╌]+/g, ' ').trimEnd());
  const option = (l) => /^\s*(?:[❯›>▶●○◉]\s*)?([1-9])[.)]\s+(\S.*)$/.exec(l);
  let last = rows.length - 1;
  while (last >= 0 && !option(rows[last])) last--;
  if (last < 0) return null;
  const options = [];
  let first = last;
  for (let i = last; i >= 0; i--) {
    const m = option(rows[i]);
    if (!m) { if (rows[i].trim() && !/^\s{3,}/.test(rows[i])) break; continue; }
    if (options.length && Number(m[1]) !== options[0].n - 1) break;
    options.unshift({ n: Number(m[1]), label: m[2].trim() });
    first = i;
    if (m[1] === '1') break;
  }
  // Boxes to tick need its terminal.
  if (options[0].n !== 1 || options.length < 2 || options.some((o) => /^\[.?\]/.test(o.label))) return null;
  const said = [];
  for (let i = first - 1; i >= 0 && said.length < 14; i--) {
    // Its frame ends there, or what came before begins.
    if (/^\s*[●⏺•✻✽]|^>\s/.test(rows[i]) || (said.length && /─{20}/.test(raw[i]))) break;
    if (rows[i].trim()) said.unshift(rows[i].trim());
  }
  return { text: said.join('\n'), options };
}

// ---- Where they are ----
const codexRoot = (home) => path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'sessions');
const names = (dir) => { try { return fs.readdirSync(dir).sort().reverse(); } catch { return []; } };

// Codex's conversations, newest first.
function* codexFiles(home = os.homedir()) {
  const root = codexRoot(home);
  for (const y of names(root)) for (const m of names(path.join(root, y))) for (const d of names(path.join(root, y, m))) {
    for (const f of names(path.join(root, y, m, d))) {
      const id = /^rollout-.*-([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl$/i.exec(f)?.[1];
      if (id) yield { id, file: path.join(root, y, m, d, f) };
    }
  }
}

function codexFile(id, home = os.homedir()) {
  for (const c of codexFiles(home)) if (c.id === id) return c.file;
  return null;
}

// The beginning of a conversation: { cwd, title, robot }.
async function head(file, agentId) {
  const fil = new Fil(file, { agentId });
  const handle = await fs.promises.open(file, 'r');
  let cwd = null;
  let robot = false;
  try {
    const buf = Buffer.alloc(512 * 1024);
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    const text = buf.toString('utf8', 0, bytesRead);
    for (const line of text.split('\n')) {
      let e;
      try { e = JSON.parse(line); } catch { continue; }
      if (agentId === 'codex') {
        if (e.type === 'session_meta') { cwd = e.payload?.cwd || null; robot = e.payload?.source === 'exec' || Boolean(e.payload?.source?.subagent); if (robot) break; }
        fil.codex(e);
      } else {
        cwd ||= e.cwd || null;
        if (/^sdk-/.test(e.entrypoint || '')) { robot = true; break; }
        fil.claude(e);
      }
      if (fil.items.some((x) => x.k === 'toi')) break;
    }
  } finally { await handle.close(); }
  const first = fil.items.find((x) => x.k === 'toi');
  return { cwd, robot, title: first ? cut(first.text.replace(/\s+/g, ' ').replace(/^Fais cette tâche du plan : « (.+?) »\. .*/, '$1'), 90) : '' };
}

const heads = new Map(); // file -> its head, which never changes once it has a title
async function headOf(file, agentId) {
  let h = heads.get(file);
  if (!h) {
    h = await head(file, agentId).catch(() => null);
    if (h?.title || h?.robot) heads.set(file, h);
  }
  return h;
}

const titleOf = async (file, agentId) => (await headOf(file, agentId))?.title || '';

const same = (a, b) => path.resolve(String(a || '')).toLowerCase() === path.resolve(b).toLowerCase();

// The conversations had in that folder, newest first: [{ id, agentId, title, at }].
async function list(dir, { home = os.homedir(), max = 30, files = false } = {}) {
  const found = [];
  const folder = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects', claudeFolder(path.resolve(dir)));
  for (const f of names(folder)) if (/^[0-9a-f-]{8,64}\.jsonl$/i.test(f)) found.push({ id: f.slice(0, -6), agentId: 'claude', file: path.join(folder, f) });
  let seen = 0;
  for (const c of codexFiles(home)) { if (++seen > 300) break; found.push({ ...c, agentId: 'codex' }); }
  const dated = found.map((c) => { try { return { ...c, at: fs.statSync(c.file).mtimeMs }; } catch { return null; } }).filter(Boolean).sort((a, b) => b.at - a.at);
  const out = [];
  for (const c of dated) {
    const h = await headOf(c.file, c.agentId);
    // A helper's belongs to the work of its chief.
    if (!h?.title || h.robot || /^Tu es une aide de l’équipe Brique/.test(h.title) || (c.agentId === 'codex' && !same(h.cwd, dir))) continue;
    out.push({ id: c.id, agentId: c.agentId, title: h.title, at: c.at, ...(files ? { file: c.file } : {}) });
    if (out.length >= max) break;
  }
  return out;
}

// ---- A phrase, in every conversation ----
const fold = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// The conversations of that folder where the words were said, by the person or by the AI: [{ id, agentId, title, at, text }].
async function search(dir, words, { home = os.homedir(), max = 10, until = Date.now() + 4000 } = {}) {
  const wanted = fold(words).trim();
  const found = [];
  if (wanted.length < 3) return found;
  for (const c of await list(dir, { home, max: 100, files: true })) {
    if (Date.now() > until || found.length >= max) break;
    const { file, ...shown } = c;
    let raw;
    try { raw = await fs.promises.readFile(file, 'utf8'); } catch { continue; }
    if (!fold(raw).includes(wanted)) continue;
    const fil = new Fil(file, { dir, agentId: c.agentId });
    fil.take(Buffer.from(`${raw}\n`));
    const said = [...fil.items].reverse().find((x) => (x.k === 'toi' || x.k === 'texte') && !x.brique && fold(x.text).includes(wanted));
    if (!said) continue;
    const text = said.text.replace(/\s+/g, ' ');
    const from = Math.max(0, fold(text).indexOf(wanted) - 40);
    found.push({ ...shown, me: said.k === 'toi', text: `${from ? '…' : ''}${text.slice(from, from + 160)}` });
  }
  return found;
}

module.exports = { command, tool, lines, Fil, search, question, tests, list, titleOf, codexFile };
