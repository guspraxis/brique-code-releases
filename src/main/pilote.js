// An AI started and asked something with nobody in front of it: « Tester mes IA » (essai.js), « Avec ou sans Brique » (banc.js).
const fs = require('fs');
const log = require('./log');
const { list } = require('./fil');
const { claudeConversations } = require('./delete-game');
const { startAgent, closeAgent } = require('./ipc/terminals');

const QUIET_MS = 3000; // ready that long: it is really over, not between two steps
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

class Pilote {
  constructor(ctx, project) { Object.assign(this, { ctx, project, id: null, stopped: false }); }

  now() { return this.ctx.terminals.list().find((s) => s.id === this.id); }
  team() { return this.ctx.agentSessions(this.project.id).filter((s) => s.status !== 'exited'); }
  screen() { return log.mask(this.ctx.terminals.screen(this.id)).split('\n').map((l) => l.trimEnd()).filter((l) => l.trim()).slice(-14).join('\n'); }

  // What fn gives, else 'arret' (its program stopped), 'stop' (the person did) or 'long'.
  async until(ms, fn) {
    for (const end = Date.now() + ms; Date.now() < end && !this.stopped;) {
      const s = this.now();
      if (!s || s.status === 'exited') return 'arret';
      const done = fn(s);
      if (done) return done;
      await sleep(250);
    }
    return this.stopped ? 'stop' : 'long';
  }

  // { how: 'ok' | …, ms }
  async start(agentId, { reglage = null, ms }) {
    const at = Date.now();
    this.agentId = agentId;
    const { id } = await startAgent(this.ctx, { projectId: this.project.id, agentId, reglage, droits: 'auto' });
    this.id = id;
    let trusted = false;
    const how = await this.until(ms, (s) => {
      // The folder is Brique's own: its question is answered as « Oui, je fais confiance » does.
      if (s.trust && !trusted) {
        trusted = true;
        const key = { claude: '\x1b[B', agy: '' }[agentId] ?? '1';
        if (key) this.ctx.terminals.write(id, key);
        setTimeout(() => this.ctx.terminals.write(id, '\r'), 250);
      }
      return s.status === 'ready' && 'ok';
    });
    return { how, ms: Date.now() - at };
  }

  // Until it and its helpers are done, or it waits for a yes ('demande'). quick: over as soon as it is ready.
  async ask(text, { ms, quick = false }) {
    const at = Date.now();
    this.ctx.delivery.push(this.id, text);
    let worked = false;
    let asking = 0;
    let calm = 0;
    const how = await this.until(ms, (s) => {
      worked ||= s.status === 'busy';
      asking = s.asking ? asking + 1 : 0;
      if (asking > 12) return 'demande';
      if (!worked || this.team().some((x) => x.status !== 'ready')) { calm = 0; return false; }
      calm ||= Date.now();
      return (quick || Date.now() - calm >= QUIET_MS) && 'ok';
    });
    return { how, ms: (how === 'ok' ? calm : Date.now()) - at };
  }

  async close() {
    for (const s of this.team()) await closeAgent(this.ctx, s.id);
  }

  // Not one more conversation in the Claude or Codex app. Only for a project of Brique's own.
  async forget() {
    if (!this.project.essai || process.env.BRIQUE_FAKE_AGENT) return;
    const files = (await list(this.project.dir, { max: 50, files: true }).catch(() => [])).map((c) => c.file);
    for (const f of [claudeConversations(this.project.dir), ...files].filter(Boolean)) try { fs.rmSync(f, { recursive: true, force: true }); } catch { /* next time */ }
  }
}

module.exports = { Pilote };
