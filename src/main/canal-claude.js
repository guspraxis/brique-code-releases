// Claude Code by its JSON channel (« claude -p --input-format stream-json »), the one its own SDK uses. The same program,
// options, hooks and conversation file as in its terminal: the hooks still tell Brique what it asks (direct.js), and the
// « Conversation » screen still reads its file (fil.js).
const { Canal, dim, cut } = require('./canal');
const { claudeOwn } = require('./modeles');

const ARGS = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--permission-prompt-tool', 'stdio'];
const ENV = { CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1' };
const HOOK_MS = 1500; // Brique's hook asks the person first; without an answer from it, the channel asks
const USAGE_MS = 60000;

const textOf = (content) => (typeof content === 'string' ? content : (content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n'));

class CanalClaude extends Canal {
  // Started again: in the conversation it had.
  args() {
    const { args, session = [], resume, id } = this.options;
    return this.revivedAt && resume && id ? [...args.slice(0, args.length - session.length), '--resume', id] : args;
  }

  async hello() {
    await this.call('initialize');
    this.doubts = new Map(); // its question's id -> the timer before the channel asks
    this.shown = new Set(); // the messages already written as they came
    if (this.options.resume) this.print(dim('Suite de la conversation.\n'));
  }

  call(subtype, more = {}) {
    const id = `b${this.next++}`;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        if (this.calls.delete(id)) reject(new Error('Claude ne répond pas à ' + subtype));
      }, subtype === 'initialize' ? 30000 : 15000);
      this.calls.set(id, {
        resolve(value) { clearTimeout(timeout); resolve(value); },
        reject(err) { clearTimeout(timeout); reject(err); },
      });
      this.send({ type: 'control_request', request_id: id, request: { subtype, ...more } });
    });
  }

  received(m) {
    if (m.type === 'control_response') {
      const { request_id: id, subtype, response, error } = m.response || {};
      const call = this.calls.get(id);
      this.calls.delete(id);
      if (subtype === 'error') call?.reject(new Error(error || 'erreur')); else call?.resolve(response || {});
    } else if (m.type === 'control_request') this.permission(m.request_id, m.request);
    else if (m.type === 'control_cancel_request') this.forget(m.request_id);
    else if (m.type === 'rate_limit_event') this.limit = m.rate_limit_info;
    else if (m.type === 'result') this.over(m);
    else if (m.type === 'system') this.system(m);
    else if (!m.parent_tool_use_id) this.shows(m);
  }

  system(m) {
    if (m.subtype === 'session_state_changed') { this.tells = true; this.working(m.state !== 'idle'); }
    if (m.subtype !== 'init') return;
    this.talk = m.session_id;
    if (!this.tells) this.working(true);
    if (m.model !== this.model) { this.model = m.model; this.say('modele', { modele: m.model, effort: this.effort() }); }
  }

  // What it writes and does, in plain text.
  shows(m) {
    if (m.type === 'stream_event') {
      const e = m.event || {};
      if (e.type === 'message_start') { this.message = e.message?.id; this.newLine(); }
      if (e.type === 'content_block_start' && e.content_block?.type === 'text') this.newLine();
      if (e.type !== 'content_block_delta' || e.delta?.type !== 'text_delta') return;
      this.shown.add(this.message);
      this.print(e.delta.text);
      this.say('texte', { message_id: this.message, delta: e.delta.text });
      return;
    }
    const content = Array.isArray(m.message?.content) ? m.message.content : [];
    if (m.type === 'assistant') {
      const said = textOf(content);
      if (said && !this.shown.has(m.message.id)) { this.newLine(); this.print(`${said}\n`); this.said = said; }
      for (const c of content.filter((x) => x.type === 'tool_use')) {
        const what = c.input?.command || c.input?.file_path || c.input?.pattern || c.input?.url || c.input?.description || '';
        this.newLine();
        this.print(dim(`${/^(Bash|PowerShell)$/.test(c.name) ? '$' : c.name} ${cut(String(what), 400)}\n`));
      }
    } else if (m.type === 'user') {
      for (const c of content.filter((x) => x.type === 'tool_result')) {
        const out = textOf(c.content).trimEnd().split('\n').slice(-8).join('\n');
        if (out) this.print(dim(`${cut(out, 1200)}\n`));
      }
    }
  }

  over(m) {
    this.newLine();
    const why = m.is_error || m.local_command ? String(m.result || '') : '';
    if (why && why !== this.said) this.print(`${why}\n`);
    // limites.js reads the end of the screen: the exact hour comes from here.
    const { status, resetsAt, isUsingOverage } = this.limit || {};
    if (m.is_error && status === 'rejected' && !isUsingOverage && resetsAt) this.print(`You've hit your limit · resets in ${Math.max(1, Math.ceil((resetsAt * 1000 - Date.now()) / 60000))}m\n`);
    if (m.local_command === 'clear') this.print(dim('Nouvelle conversation.\n'));
    this.said = '';
    this.limit = null;
    this.shown.clear();
    if (!this.tells) this.working(false);
    this.usage();
  }

  // How much of the subscription is used: its status line said it, there is none here.
  usage() {
    if (Date.now() - this.usageAt < USAGE_MS) return;
    this.usageAt = Date.now();
    this.call('get_usage', { skip_behaviors: true }).then((u) => { if (u.rate_limits) this.say('forfait', u.rate_limits); }, () => {});
  }

  // Its hook has the same question: Claude Code takes the first answer and takes the other question back.
  permission(id, request) {
    if (request?.subtype !== 'can_use_tool') { this.send({ type: 'control_response', response: { subtype: 'error', request_id: id, error: 'non pris en charge' } }); return; }
    const ask = () => {
      if (!this.doubts.has(id)) return;
      if (this.held()) { this.doubts.set(id, setTimeout(ask, HOOK_MS)); return; }
      const body = { hook_event_name: 'PermissionRequest', tool_name: request.tool_name, tool_input: request.input, permission_suggestions: request.permission_suggestions };
      const reply = (output) => {
        if (!this.doubts.has(id)) return;
        this.forget(id);
        const d = output?.hookSpecificOutput?.decision || { behavior: 'deny', message: 'Personne n’a répondu.' };
        this.send({ type: 'control_response', response: { subtype: 'success', request_id: id, response: d.behavior === 'allow' ? { updatedInput: request.input, ...d } : d } });
      };
      const [drop] = this.say('permission', body, reply);
      if (!drop) reply(null); else if (this.doubts.has(id)) this.doubts.set(id, { drop });
    };
    this.doubts.set(id, setTimeout(ask, HOOK_MS));
  }

  forget(id) {
    const now = this.doubts.get(id);
    this.doubts.delete(id);
    if (now?.drop) now.drop(); else clearTimeout(now);
  }

  release() {
    super.release();
    for (const id of [...(this.doubts?.keys() || [])]) this.forget(id);
  }

  effort() { return this.options.reglage?.effort || claudeOwn().effort || null; }

  async regle() {
    const own = claudeOwn();
    const { modele } = this.options.reglage || {};
    const got = await this.call('set_model', { model: modele || own.modele || 'default' });
    const effort = this.effort();
    await this.call('apply_flag_settings', { settings: { effortLevel: effort } });
    this.model = got.model || modele;
    this.say('modele', { modele: this.model || null, effort });
  }

  async request(said) {
    this.working(true);
    this.send({ type: 'user', message: { role: 'user', content: said === '/new' ? '/clear' : said } });
  }

  async interrupt() {
    if (!this.busy) return;
    await this.call('interrupt').catch(() => {});
  }
}

module.exports = { CanalClaude, ARGS, ENV };
