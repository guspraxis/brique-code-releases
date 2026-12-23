// Signing in to an AI: its own program runs out of sight and opens the browser on its maker's page. Brique shows where
// it stands and never sees the password nor the sign-in it gets.
const { EventEmitter } = require('events');
const agents = require('./agents');
const log = require('./log');

const TOO_LONG = 15 * 60 * 1000;
const ESCAPES = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?<>=]*[ -/]*[@-~]|\x1b[@-_]/g;
// The makers' sign-in pages, the only ones Brique opens.
const PAGES = {
  claude: ['claude.ai', 'claude.com', 'platform.claude.com', 'console.anthropic.com'],
  codex: ['auth.openai.com', 'chatgpt.com'],
  agy: ['accounts.google.com', 'antigravity.google'],
};
// Programs that ask questions first: their window is needed.
const ASKS = new Set(['opencode']);

function linkIn(agentId, output) {
  const raw = String(output || '');
  // A terminal link (OSC 8) keeps the address whole when the text is cut in lines.
  const found = [...raw.matchAll(/\x1b\]8;[^;]*;(https:\/\/[^\x07\x1b\s]+)/g), ...raw.replace(ESCAPES, '').matchAll(/(https:\/\/[^\s"'<>]+)/g)].map((m) => m[1]);
  return found.find((l) => { try { return (PAGES[agentId] || []).includes(new URL(l).hostname); } catch { return false; } }) || null;
}
const codeIn = (output) => (/^\s*([A-Z0-9]{4,5}-[A-Z0-9]{4,6})\s*$/m.exec(String(output || '').replace(ESCAPES, '')) || [])[1] || null;

class Connexion extends EventEmitter {
  constructor({ terminals, check, done, command = agents.loginCommand, every = 3000, again = 3000 }) {
    super();
    Object.assign(this, { terminals, check, done, command, every, again });
    this.running = new Map();
    this.starting = new Set();
    terminals.on('data', ({ id }) => this.read(id));
    terminals.on('exit', ({ id, exitCode }) => this.ended(id, exitCode));
  }

  of(termId) { return [...this.running.values()].find((c) => c.termId === termId); }

  // etat: 'ouverture', 'page' (the browser), 'code' (to type on the page), 'question' (its window is needed), 'fait', 'erreur'.
  list() {
    return [...this.running.values()].map(({ agentId, etat, lien, code, message, termId, compte }) => ({ agentId, etat, lien, code, message, termId, compte }));
  }

  set(c, changes) {
    Object.assign(c, changes);
    this.emit('change', this.list());
  }

  // Asked again: the page may have been closed, so it is opened again. A double click opens it once.
  async start(agentId, { parCode = false } = {}) {
    const old = this.running.get(agentId);
    if (this.starting.has(agentId) || (old && !['fait', 'erreur'].includes(old.etat) && old.parCode === parCode && Date.now() - old.since < this.again)) return this.list();
    const command = this.command(agentId, { byCode: parCode });
    if (!command) throw new Error('Installe d’abord cette IA.');
    if (old) {
      // Not announced as cancelled: an agent may be waiting for this sign-in.
      this.starting.add(agentId);
      clearTimeout(old.timer);
      old.etat = 'erreur';
      try { await this.terminals.kill(old.termId); } catch { /* already gone */ } finally { this.starting.delete(agentId); }
      if (this.running.get(agentId) !== old) return this.list();
    }
    const { id } = this.terminals.start({ command, cols: 500, rows: 40, meta: { kind: 'login', agentId, name: agents.byId(agentId)?.name || agentId } });
    const c = { agentId, parCode, termId: id, etat: ASKS.has(agentId) ? 'question' : 'ouverture', lien: null, code: null, message: null, since: Date.now(), wasOut: false };
    this.running.set(agentId, c);
    this.watch(c);
    this.set(c, {});
    return this.list();
  }

  read(termId) {
    const c = this.of(termId);
    if (!c || ['fait', 'erreur'].includes(c.etat)) return;
    const { buffer } = this.terminals.snapshot(termId) || {};
    const lien = linkIn(c.agentId, buffer);
    const code = c.parCode ? codeIn(buffer) : null;
    if (c.lien === lien && c.code === code) return;
    if (lien || code) this.set(c, { lien, code, etat: code ? 'code' : c.parCode ? c.etat : 'page' });
  }

  // The page ends outside Brique: « signed in » after « not signed in » means it is done, for a program that goes on.
  watch(c) {
    c.timer = setTimeout(async () => {
      if (this.running.get(c.agentId) !== c || ['fait', 'erreur'].includes(c.etat)) return;
      if (Date.now() - c.since > TOO_LONG) { this.fail(c, 'La page est restée trop longtemps sans réponse. Réessaie quand tu veux.'); return; }
      const now = await this.check(c.agentId).catch(() => null);
      if (this.running.get(c.agentId) !== c || ['fait', 'erreur'].includes(c.etat)) return;
      if (now?.ok === false) c.wasOut = true;
      if (now?.ok === true && (c.wasOut || agents.byId(c.agentId)?.statusOnline)) { this.ok(c); return; }
      if (c.etat === 'ouverture' && Date.now() - c.since > 10000) this.set(c, { etat: 'question' });
      this.watch(c);
    }, this.every);
    c.timer.unref?.();
  }

  async ended(termId, exitCode) {
    const c = this.of(termId);
    if (!c || ['fait', 'erreur'].includes(c.etat)) return;
    if (exitCode === 0) { this.ok(c); return; }
    clearTimeout(c.timer);
    const said = `${this.terminals.screen(termId) || ''}\n${String(this.terminals.snapshot(termId)?.buffer || '').slice(-6000)}`;
    if (c.wasOut && (await this.check(c.agentId).catch(() => null))?.ok === true) { this.ok(c); return; }
    if (this.running.get(c.agentId) !== c || c.etat === 'erreur') return;
    this.fail(c, agents.loginAdvice(c.agentId, said) || 'La connexion s’est arrêtée avant la fin. Réessaie.');
  }

  async ok(c) {
    clearTimeout(c.timer);
    c.etat = 'fait';
    let info = await this.done(c.agentId).catch(() => null);
    if (info?.ok === false) {
      // The sign-in may still be being written.
      await new Promise((resolve) => { setTimeout(resolve, this.every / 2); });
      if (this.running.get(c.agentId) !== c) return;
      info = await this.done(c.agentId).catch(() => null);
    }
    if (this.running.get(c.agentId) !== c) return;
    if (info?.ok === false) { this.fail(c, 'Le navigateur a fini, mais ce compte n’est pas connecté. Réessaie.'); return; }
    this.set(c, { etat: 'fait', compte: info?.compte || null });
    // A program that ends by itself is left the time to keep the sign-in.
    setTimeout(() => { if (this.running.get(c.agentId) === c) this.cancel(c.agentId); }, 5000).unref?.();
  }

  fail(c, message) {
    clearTimeout(c.timer);
    log.warn('connexion', { agent: c.agentId, etape: c.etat, secondes: Math.round((Date.now() - c.since) / 1000), message });
    this.set(c, { etat: 'erreur', message });
  }

  // The code some pages give at the end: typed in the maker's program, kept nowhere.
  paste(agentId, code) {
    const c = this.running.get(agentId);
    const clean = String(code || '').trim();
    if (!c || !/^[\w.#~+/=-]{4,2000}$/.test(clean)) throw new Error('Ce code ne semble pas complet. Recopie-le en entier.');
    this.terminals.write(c.termId, clean);
    setTimeout(() => this.terminals.write(c.termId, '\r'), 150);
    return true;
  }

  cancel(agentId) {
    const c = this.running.get(agentId);
    if (!c) return this.list();
    clearTimeout(c.timer);
    this.running.delete(agentId);
    this.terminals.kill(c.termId).catch(() => {});
    this.emit('change', this.list());
    return this.list();
  }
}

module.exports = { Connexion, linkIn, codeIn };
