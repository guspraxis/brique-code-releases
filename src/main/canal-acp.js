// Antigravity (« agy acp ») and OpenCode (« opencode acp ») by the Agent Client Protocol, the channel they give to code
// editors. They leave no file of the conversation that Brique can read: it is kept here for the « Conversation » screen (fil).
const path = require('path');
const { Canal, dim, cut } = require('./canal');
const { Fil, command, tool, lines } = require('./fil');
const { fromAcp } = require('./modeles');

const text = (t) => [{ type: 'text', text: t }];
const HELP = 'Ici : /new (nouvelle conversation). Le reste se règle dans Brique.';
const KINDS = { read: 'lire', search: 'chercher', fetch: 'web', edit: 'modifier', delete: 'modifier', move: 'modifier' };

// The same screen as a conversation read from a file.
class FilDirect extends Fil {
  constructor(name, dir) { super(`direct-${name}`, { dir }); }

  async read() { /* told as it goes */ }
}

const diffsOf = (call) => (call.content || []).filter((c) => c.type === 'diff');
// Without the folder of a file that is there too.
const pathsOf = (call) => [...new Set([...(call.locations || []), ...diffsOf(call)].map((x) => x.path).filter(Boolean))]
  .filter((p, _, all) => !all.some((other) => other !== p && path.dirname(other) === p));
const commandOf = ({ rawInput: x = {}, title }) => {
  const c = x?.command ?? x?.CommandLine ?? x?.commandLine ?? x?.cmd ?? '';
  return Array.isArray(c) ? c.join(' ') : String(c || '').trim() || String(title || '').replace(/^`|`$/g, '');
};
const outOf = (call) => (call.content || []).map((c) => c.content?.text || '').filter(Boolean).join('\n') || (typeof call.rawOutput === 'string' ? call.rawOutput : '');

class CanalAcp extends Canal {
  constructor(options) {
    super(options);
    this.header = { jsonrpc: '2.0' };
    this.running = 0; // requests not answered yet
    this.later = []; // said while it works, when it cannot hear it at once
  }

  async hello() {
    const got = await this.call('initialize', {
      protocolVersion: 1,
      clientInfo: { name: 'brique-code', title: 'Brique Code', version: require('../../package.json').version },
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, elicitation: { form: {} } },
    });
    if (got?.protocolVersion !== 1) throw new Error(`protocole ${got?.protocolVersion}`);
    const { resume, id } = this.options;
    const can = got.agentCapabilities || {};
    let session = resume ? id : null;
    if (resume && !id && can.sessionCapabilities?.list) session = (await this.call('session/list', { cwd: this.cwd }).catch(() => null))?.sessions?.[0]?.sessionId;
    if (session && can.loadSession) {
      try {
        this.begin(session);
        this.replaying = true; // it says the whole conversation again first
        const opened = await this.call('session/load', { sessionId: session, cwd: this.cwd, mcpServers: [] });
        this.endText();
        this.replaying = false;
        await this.set(opened);
        this.print(dim('Suite de la conversation.\n'));
        return;
      } catch (err) {
        this.replaying = false;
        this.fail(`Cette conversation ne s’ouvre plus (${err.message}). En voici une nouvelle.`);
      }
    }
    await this.renew();
    if (got.agentInfo?.title || got.agentInfo?.name) this.print(dim(`${got.agentInfo.title || got.agentInfo.name} ${got.agentInfo.version || ''}\n`));
  }

  begin(id) {
    this.session = id;
    this.fil = new FilDirect(id, this.cwd);
    this.tools = new Map(); // its call id -> { call, item }
    this.wrote = null;
  }

  async renew() {
    const opened = await this.call('session/new', { cwd: this.cwd, mcpServers: [] });
    this.begin(opened.sessionId);
    await this.set(opened);
  }

  // Each change is asked to Brique, which says yes alone inside the project (accord.js).
  async set(opened = {}) {
    const { modes } = opened || {};
    this.say('conversation', this.session);
    if (modes?.currentModeId !== 'default' && modes?.availableModes?.some((m) => m.id === 'default')) await this.call('session/set_mode', { sessionId: this.session, modeId: 'default' }).catch(() => {});
    this.has = opened || {};
    const now = fromAcp(this.has);
    this.compte = { modele: now?.modele || null, effort: now?.effort || null };
    this.tellModel();
    const { modele, effort } = this.options.reglage || {};
    if (modele || effort) await this.regle();
  }

  tellModel() {
    const now = fromAcp(this.has);
    if (!now) return;
    this.say('modeles', now);
    this.say('modele', { modele: now.modele, effort: now.effort });
  }

  // The model first: the efforts it takes come with it.
  async regle() {
    const { modele, effort } = this.options.reglage || {};
    const put = async (category, value) => {
      const o = (this.has.configOptions || []).find((x) => x.category === category);
      const known = (o?.options || []).flatMap((x) => x.options || [x]).some((x) => x.value === value);
      if (!value || !known || o.currentValue === value) return;
      const got = await this.call('session/set_config_option', { sessionId: this.session, configId: o.id, value });
      if (got?.configOptions) this.has = { ...this.has, configOptions: got.configOptions }; else o.currentValue = value;
    };
    const model = modele || this.compte.modele;
    try {
      if (this.has.configOptions?.some((x) => x.category === 'model')) await put('model', model);
      else if (model && this.has.models && this.has.models.currentModelId !== model) {
        await this.call('session/set_model', { sessionId: this.session, modelId: model });
        this.has.models = { ...this.has.models, currentModelId: model };
      }
      await put('thought_level', effort || this.compte.effort);
    } catch (err) { this.print(dim(`Ce modèle n’a pas été pris : ${err.message}\n`)); }
    this.tellModel();
  }

  async request(said) {
    if (/^\/(new|clear)$/.test(said)) {
      await this.interrupt();
      await this.renew();
      this.print(dim('Nouvelle conversation.\n'));
      this.prompt();
      return;
    }
    const own = /^\/([\w-]+)/.exec(said)?.[1];
    if (own && !said.includes(' ') && !this.commands?.has(own)) { this.print(dim(`${HELP}\n`)); this.prompt(); return; }
    if (this.busy && !this.options.steer) { this.later.push(said); return; }
    this.endText();
    this.fil.said(said, Date.now());
    this.running += 1;
    this.working(true);
    const session = this.session;
    try {
      const { stopReason } = await this.call('session/prompt', { sessionId: session, prompt: text(said) });
      this.over(session, { cancelled: 'Arrêté.', refusal: 'Elle a refusé cette demande.', max_tokens: 'Sa réponse était trop longue : dis-lui de continuer.', max_turn_requests: 'Elle a fait trop d’actions d’un coup : dis-lui de continuer.' }[stopReason]);
    } catch (err) { this.over(session, err.message, 'erreur'); }
  }

  // Its program is gone: what it had not heard yet goes to the next one.
  lost() {
    this.endText();
    this.waiting.unshift(...this.later.splice(0));
    this.running = 0;
  }

  over(session, why, k = 'note') {
    if (!this.ready) return;
    this.running -= 1;
    this.endText();
    if (why && session === this.session) { this.fil.add({ k, text: why, at: Date.now() }); this.fail(why); }
    if (this.running || this.ended) return;
    this.release();
    this.working(false);
    if (this.later.length) this.demande(this.later.splice(0).join('\n\n'));
  }

  async interrupt() {
    this.later = [];
    if (!this.running) return;
    this.release();
    this.send({ method: 'session/cancel', params: { sessionId: this.session } });
  }

  told(method, { sessionId, update: u }) {
    if (method !== 'session/update' || sessionId !== this.session) return;
    const kind = u.sessionUpdate;
    if (kind === 'agent_message_chunk') this.writes(u, 'texte');
    else if (kind === 'user_message_chunk') { if (this.replaying) this.writes(u, 'toi'); } else if (kind === 'tool_call' || kind === 'tool_call_update') this.does(u);
    else if (kind === 'config_option_update') { this.has = { ...this.has, configOptions: u.configOptions }; this.tellModel(); }
    else if (kind === 'plan') this.plans(u.entries || []);
    else if (kind === 'available_commands_update') this.commands = new Set((u.availableCommands || []).map((c) => c.name));
  }

  writes({ content, messageId = null }, k) {
    const piece = content?.text;
    if (!piece) return;
    if (this.wrote && (this.wrote.k !== k || (messageId && this.wrote.from !== messageId))) this.endText();
    this.wrote ||= { k, from: messageId, id: `m${this.next++}`, text: '' };
    this.wrote.text += piece;
    if (this.replaying) return;
    if (this.wrote.text === piece) this.newLine();
    this.print(piece);
    this.say('texte', { message_id: this.wrote.id, delta: piece });
  }

  endText() {
    const { wrote } = this;
    this.wrote = null;
    if (!wrote?.text.trim()) return;
    const at = this.replaying ? undefined : Date.now();
    if (wrote.k === 'toi') this.fil.said(wrote.text, at); else this.fil.add({ k: 'texte', text: wrote.text.trim(), at });
    if (!this.replaying) this.newLine();
  }

  plans(entries) {
    this.endText();
    const steps = entries.map((e) => ({ text: e.content, state: e.status }));
    if (this.steps && !this.replaying && this.fil.items.at(-1) === this.steps) this.fil.change(this.steps, { steps });
    else this.steps = this.fil.add({ k: 'action', kind: 'plan', steps, ok: true, at: this.replaying ? undefined : Date.now() });
  }

  does(u) {
    this.endText();
    const at = this.replaying ? undefined : Date.now();
    const known = this.tools.get(u.toolCallId) || { call: {}, item: null };
    // Its details come little by little; an empty list says nothing new.
    for (const [k, v] of Object.entries(u)) if (v != null && !(Array.isArray(v) && !v.length)) known.call[k] = k === 'rawInput' && typeof v === 'object' ? { ...known.call.rawInput, ...v } : v;
    this.tools.set(u.toolCallId, known);
    const { call } = known;
    const act = this.shown(call);
    const ended = call.status === 'completed' || call.status === 'failed';
    if (!known.item) known.item = this.fil.action(null, act, at); else if (!known.ended) this.fil.change(known.item, act);
    if (!known.said && !this.replaying && (ended || (call.rawInput && Object.keys(call.rawInput).length && call.status !== 'pending'))) {
      known.said = true;
      this.newLine();
      this.print(dim(`${call.kind === 'execute' ? `$ ${cut(commandOf(call), 400)}` : cut(`${act.what || call.title || ''}`, 400)}\n`));
    }
    if (!ended || known.ended) return;
    known.ended = true;
    const more = { ok: call.status === 'completed' && !(call.rawOutput?.metadata?.exit > 0), ms: at ? at - known.item.at : undefined };
    if (known.no) Object.assign(more, { ok: false, refused: true, out: known.no }); else if (act.kind !== 'modifier' && act.kind !== 'lire' || !more.ok) this.fil.output(known.item, outOf(call), more);
    this.fil.change(known.item, more);
    if (more.ok && act.kind === 'modifier' && !this.replaying) this.say('pas', known.agreed || pathsOf(call));
    if (this.replaying || call.kind !== 'execute') return;
    const out = String(more.out || '').trimEnd().split('\n').slice(-8).join('\n');
    if (out) this.print(dim(`${cut(out, 1200)}\n`));
  }

  shown(call) {
    const files = pathsOf(call).map((f) => this.fil.rel(f));
    const kind = KINDS[call.kind];
    if (call.kind === 'execute') return command(commandOf(call), call.rawInput?.description);
    if (kind === 'modifier') {
      const all = (call.diffs || diffsOf(call)).map((c) => lines(c.oldText, c.newText));
      const last = all.length ? { plus: all.reduce((n, d) => n + d.plus, 0), minus: all.reduce((n, d) => n + d.minus, 0), lines: all.flatMap((d) => d.lines).slice(0, 300) } : {};
      return { kind, what: files.join(', ') || call.title || 'des fichiers', ...last };
    }
    if (kind) return { kind, what: (kind === 'lire' && files[0]) || call.rawInput?.url || call.rawInput?.query || call.rawInput?.pattern || call.title || '' };
    // « Brique_memoire », « mcp__Brique__memoire »
    return tool(String(call.name || call.title || 'outil').replace(/^(?:mcp__)?Brique[_/ :]+/i, 'mcp__Brique__'), call.rawInput || {});
  }

  async asked(method, p, id) {
    if (method === 'session/request_permission') return { outcome: await this.permission(p, id) };
    if (method === 'elicitation/create' && p.mode === 'form') return this.form(p, id);
    throw Object.assign(new Error('non pris en charge'), { code: -32601 });
  }

  async permission({ toolCall, options }, id) {
    const known = this.tools.get(toolCall.toolCallId);
    const call = { ...known?.call, ...Object.fromEntries(Object.entries(toolCall).filter(([, v]) => v != null)), rawInput: { ...known?.call.rawInput, ...toolCall.rawInput } };
    if (call.kind === 'other' && known?.call.kind) call.kind = known.call.kind;
    if (known && call.kind === 'execute') { known.call.rawInput = { ...known.call.rawInput, command: commandOf(call) }; this.fil.change(known.item, this.shown(known.call)); }
    if (known && diffsOf(toolCall).length) { known.call.diffs = diffsOf(toolCall); this.fil.change(known.item, this.shown(known.call)); }
    const pick = (...kinds) => { const o = kinds.map((k) => options.find((x) => x.kind === k)).find(Boolean); return o ? { outcome: 'selected', optionId: o.optionId } : { outcome: 'cancelled' }; };
    // Not a yes or no: its own choices.
    if (options.filter((o) => o.kind === 'allow_once').length > 1) {
      const chosen = await this.ask({ title: 'te demande', detail: call.title, options: options.map((o) => [o.optionId, o.name]), reply: ({ option }) => (options.some((o) => o.optionId === option) ? option : null) }, id);
      return chosen ? { outcome: 'selected', optionId: chosen } : { outcome: 'cancelled' };
    }
    const files = pathsOf(call);
    // Asked again for the same files (out of the project, then to change them): said once.
    if (known?.agreed && files.length && files.every((f) => known.agreed.includes(f))) return pick('allow_once', 'allow_always');
    const said = await this.allowed(...this.about(call), id);
    if (said.oui && known) known.agreed = files;
    if (said.oui) return pick('allow_once', 'allow_always');
    if (known && said.message) known.no = said.message;
    if (said.personne) return { outcome: 'cancelled' };
    // It only takes yes or no: the reason follows as a message.
    if (said.message && !said.sec) this.later.push(said.message);
    return pick('reject_once', 'reject_always');
  }

  // What it wants to do, for the rules (accord.js) and in words.
  about(call) {
    const files = pathsOf(call);
    const list = files.join('\n');
    if (call.kind === 'execute') {
      const c = commandOf(call);
      return [{ command: c, cwd: call.rawInput?.cwd || call.rawInput?.Cwd || this.cwd }, { title: 'veut lancer cette commande', detail: c, always: c }];
    }
    if (KINDS[call.kind] === 'modifier') return [{ files, cwd: this.cwd }, { title: 'veut modifier ces fichiers', detail: list || call.title }];
    if (files.length) return [{ files, cwd: this.cwd, lire: true }, { title: 'veut lire hors du projet', detail: list, always: list }];
    const name = String(call.name || call.title || '');
    return [{ autre: true, libre: ['search', 'fetch', 'think', 'read'].includes(call.kind) || /^(?:mcp__)?Brique\b|^(?:mcp__)?Brique_/i.test(name) }, { title: `veut utiliser « ${cut(name, 120)} »`, detail: Object.keys(call.rawInput || {}).length ? cut(JSON.stringify(call.rawInput, null, 1), 4000) : '', always: name }];
  }

  async allowed(action, question, key) { return super.allowed(action, { ...question, key }); }

  // Its question to the person, as a small form.
  async form({ message, requestedSchema: schema }, id) {
    const fields = Object.entries(schema?.properties || {});
    const choices = (f) => (f.oneOf || f.items?.anyOf || f.items?.oneOf || (f.enum || f.items?.enum || (f.type === 'boolean' ? ['Oui', 'Non'] : [])).map((v) => ({ const: v, title: String(v) })));
    const wording = (name, f) => (fields.length === 1 ? message || f.title || name : f.description || f.title || name);
    const content = await this.ask({
      title: 'te demande',
      questions: fields.map(([name, f]) => ({ question: wording(name, f), multi: f.type === 'array', options: choices(f).map((c) => ({ label: c.title || String(c.const), detail: c.description || '' })) })),
      reply: ({ answers = {}, text: free }) => Object.fromEntries(fields.map(([name, f]) => {
        const said = answers[wording(name, f)] ?? free ?? '';
        const value = (label) => choices(f).find((c) => (c.title || String(c.const)) === label)?.const ?? label;
        if (f.type === 'array') return [name, String(said).split(/,\s*/).filter(Boolean).map(value)];
        if (f.type === 'boolean') return [name, said === 'Oui'];
        return [name, /number|integer/.test(f.type) ? Number(said) : value(said)];
      })),
    }, id);
    return content ? { action: 'accept', content } : { action: 'cancel' };
  }
}

module.exports = { CanalAcp };
