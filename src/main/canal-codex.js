// Codex by « codex app-server », the channel OpenAI gives to the programs that use Codex (its VS Code extension is one).
const { Canal, dim, cut } = require('./canal');
const { fromCodex } = require('./modeles');

const NEW = { sandbox: 'workspace-write' };
const text = (t) => [{ type: 'text', text: t, text_elements: [] }];
const HELP = 'Ici : /new (nouvelle conversation), /compact (résumer). Le reste se règle dans Brique.';

// « /bin/bash -lc 'npm test' » → « npm test ».
function inner(command) {
  const m = /^(?:"[^"]+"|'[^']+'|\S+)\s+(?:-(?!l?c\b|Command\b)\w+(?:\s+(?:Bypass|Hidden))?\s+)*(?:-l?c|-Command|\/c)\s+([\s\S]+)$/i.exec(String(command || ''));
  if (!m) return String(command || '');
  const said = m[1].trim();
  const quote = said[0];
  if ((quote !== '\'' && quote !== '"') || !said.endsWith(quote)) return said;
  return quote === '\'' ? said.slice(1, -1).replace(/'(\\'|"'")'/g, '\'') : said.slice(1, -1).replace(/\\(["\\$`])/g, '$1');
}

class CanalCodex extends Canal {
  async hello() {
    await this.call('initialize', { clientInfo: { name: 'brique-code', title: 'Brique Code', version: require('../../package.json').version }, capabilities: null });
    this.send({ method: 'initialized' });
    const { account, requiresOpenaiAuth } = await this.call('account/read', {});
    if (!account && requiresOpenaiAuth) this.fail('Codex n’est pas connecté (not signed in). Va dans « Connexions ».');
    const { resume, id } = this.options;
    let thread = resume ? id : null;
    if (resume && !id) thread = (await this.call('thread/list', { cwd: this.cwd, limit: 1 }).catch(() => null))?.data?.[0]?.id;
    if (thread) {
      try {
        const got = await this.openThread('thread/resume', { threadId: thread, excludeTurns: true });
        this.begin(got);
        this.print(dim('Suite de la conversation.\n'));
        return;
      } catch (err) { this.fail(`Cette conversation ne s’ouvre plus (${err.message}). En voici une nouvelle.`); }
    }
    await this.renew();
  }

  // Every command comes to Brique, which says yes alone inside the project (accord.js); the sandbox stays on.
  settings() { return { ...NEW, cwd: this.cwd, approvalPolicy: 'untrusted' }; }
  // The account's own choice is asked once: needed to come back to it.
  account() {
    this.compte ||= Promise.all([this.call('model/list', {}), this.call('config/read', { includeLayers: false }).catch(() => null)]).then(([models, read]) => {
      const got = fromCodex(models.data, read?.config);
      this.say('modeles', got);
      const usual = got.modeles.find((m) => m.defaut) || got.modeles[0];
      return { list: got.modeles, modele: got.compte.modele || usual?.id, effort: got.compte.effort };
    }).catch(() => { this.compte = null; return null; });
    return this.compte;
  }

  regle() { this.setting = this.setAsks(); return this.setting; }
  async setAsks() {
    const { modele, effort } = this.options.reglage || {};
    const mine = await this.account();
    if (!mine) { this.asks = { ...(modele && { model: modele }), ...(effort && { effort }) }; return; }
    const model = modele || mine.modele;
    this.asks = { model, effort: effort || mine.effort || mine.list.find((m) => m.id === model)?.effort || undefined };
    this.say('modele', { modele: model, effort: this.asks.effort || null });
  }

  begin({ thread, model, reasoningEffort = null }) {
    this.thread = thread.id;
    this.turn = null;
    this.changes = new Map();
    this.say('conversation', thread.id);
    if (!this.model && model) this.print(dim(`Codex, ${model}\n`));
    this.model = model;
    this.asks = {};
    this.say('modele', { modele: model || null, effort: reasoningEffort });
    // A conversation goes on with the last choice made in it, unless told.
    const { modele, effort } = this.options.reglage || {};
    this.setting = modele || effort || this.options.resume ? this.regle() : this.account();
  }

  // Codex only shows the names of the skills: Brique gives what they are for too, when its version can.
  async openThread(method, more = {}) {
    const asked = { ...this.settings(), ...more };
    try { return await this.call(method, { ...asked, config: { 'features.omit_skill_descriptions': false } }); } catch { return this.call(method, asked); }
  }

  async renew() { this.begin(await this.openThread('thread/start')); }

  async request(said) {
    if (/^\/(new|clear)$/.test(said)) {
      if (this.busy) await this.interrupt();
      await this.renew();
      this.print(dim('Nouvelle conversation.\n'));
      this.prompt();
      return;
    }
    if (said === '/compact') { this.working(true); await this.call('thread/compact/start', { threadId: this.thread }); return; }
    if (/^\/\w+$/.test(said)) { this.print(dim(`${HELP}\n`)); this.prompt(); return; }
    if (await this.glisse(said)) return;
    this.working(true);
    await this.setting;
    await this.call('turn/start', { threadId: this.thread, input: text(said), ...this.asks });
  }

  // Told while it works, never as a new request. False: it has just ended.
  async glisse(said) {
    if (!this.busy || !this.turn) return false;
    return this.call('turn/steer', { threadId: this.thread, expectedTurnId: this.turn, input: text(said) }).then(() => true, () => false);
  }

  async interrupt() {
    if (!this.turn) return;
    this.release();
    await this.call('turn/interrupt', { threadId: this.thread, turnId: this.turn }).catch(() => {});
  }

  lost() { this.turn = null; }

  told(method, p) {
    if (p.threadId && this.thread && p.threadId !== this.thread) return; // one of its own helpers
    if (method === 'turn/started') { this.turn = p.turn.id; this.failed = null; this.working(true); } else if (method === 'turn/completed') {
      if (this.turn && p.turn.id !== this.turn) return;
      this.turn = null;
      this.release();
      if (p.turn.status === 'failed' && p.turn.error?.message !== this.failed) this.fail(p.turn.error?.message || 'Codex s’est arrêté.');
      if (p.turn.status === 'interrupted') this.fail('Arrêté.');
      this.working(false);
    } else if (method === 'error') {
      if (!p.willRetry) { this.failed = p.error.message; this.fail(p.error.message); }
    } else if (method === 'item/agentMessage/delta') {
      this.wrote = p.itemId;
      this.print(p.delta);
      this.say('texte', { message_id: p.itemId, delta: p.delta });
    } else if (method === 'item/started') this.began(p.item);
    else if (method === 'item/completed') this.finished(p.item);
    else if (method === 'serverRequest/resolved') this.resolved(p.requestId);
  }

  began(item) {
    if (item.type === 'agentMessage') this.newLine();
    else if (item.type === 'fileChange') this.changes.set(item.id, item.changes || []);
    else if (item.type === 'commandExecution') { this.newLine(); this.print(dim(`$ ${cut(inner(item.command), 400)}\n`)); } else if (item.type === 'mcpToolCall') { this.newLine(); this.print(dim(`${item.server} › ${item.tool}\n`)); }
  }

  finished(item) {
    if (['commandExecution', 'fileChange', 'mcpToolCall'].includes(item.type)) {
      this.say('pas', item.type === 'fileChange' && item.status === 'completed' ? (item.changes || []).flatMap((c) => [c.path, c.kind?.move_path]).filter(Boolean) : []);
    }
    if (item.type === 'agentMessage') {
      if (this.wrote !== item.id && item.text) { this.newLine(); this.print(item.text); }
      this.newLine();
    } else if (item.type === 'commandExecution') {
      const out = String(item.aggregatedOutput || '').trimEnd().split('\n').slice(-8).join('\n');
      if (out) this.print(dim(`${cut(out, 1200)}\n`));
      else if (item.status === 'failed') this.print(dim('Pas lancée : Codex l’a refusée.\n'));
    } else if (item.type === 'fileChange') this.print(dim(`${(item.changes || []).map((c) => c.path).join(', ')}\n`));
    else if (item.type === 'contextCompaction') this.print(dim('Conversation résumée.\n'));
  }

  async asked(method, p, id) {
    if (method === 'item/commandExecution/requestApproval') {
      const command = inner(p.command);
      const said = await this.allowed({ command, cwd: p.cwd || this.cwd, seul: Boolean(p.reason || p.networkApprovalContext) }, {
        title: 'veut lancer cette commande', detail: p.networkApprovalContext ? `${command}\n(connexion à ${p.networkApprovalContext.host})` : command, always: (p.proposedExecpolicyAmendment || [command]).join(' '), key: id,
      });
      return this.decide(said);
    }
    if (method === 'item/fileChange/requestApproval') {
      const files = (this.changes.get(p.itemId) || []).flatMap((c) => [c.path, c.kind?.move_path]).filter(Boolean);
      if (p.grantRoot) files.push(p.grantRoot);
      return this.decide(await this.allowed({ files, cwd: this.cwd }, { title: 'veut modifier ces fichiers', detail: files.join('\n'), key: id }));
    }
    if (method === 'item/permissions/requestApproval') {
      const said = await this.allowed({ autre: true }, { title: 'demande plus de droits', detail: [p.reason, JSON.stringify(p.permissions, null, 1)].filter(Boolean).join('\n'), key: id });
      return { permissions: said.oui ? p.permissions : {}, scope: 'turn' };
    }
    if (method === 'item/tool/requestUserInput') {
      const answers = await this.ask({
        title: 'te demande', questions: p.questions.map((q) => ({ question: q.question, multi: false, options: (q.options || []).map((o) => ({ label: o.label, detail: o.description || '' })) })),
        reply: ({ answers: got = {}, text: free }) => Object.fromEntries(p.questions.map((q) => [q.id, { answers: [got[q.question] ?? free ?? ''] }])),
      }, id);
      return { answers: answers || {} };
    }
    if (method === 'mcpServer/elicitation/request') {
      if (p.mode === 'url') return { action: 'decline', content: null, _meta: null };
      const yes = await this.allowed({ autre: true }, { title: `demande ton accord (${p.serverName})`, detail: p.message, key: id });
      return { action: yes.oui ? 'accept' : 'decline', content: yes.oui ? {} : null, _meta: null };
    }
    throw Object.assign(new Error('non pris en charge'), { code: -32601 });
  }

  // Codex only takes yes or no: the reason follows as a message.
  decide({ oui, message }) {
    if (!oui && message) this.glisse(message);
    return { decision: oui ? 'accept' : 'decline' };
  }
}

module.exports = { CanalCodex, inner };
