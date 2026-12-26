// The official channel of an AI: its own program run without a screen, exchanging JSON lines with Brique. It says when it
// works, what it writes and what it wants to do, where a terminal only shows a picture of it. For terminals.js it looks like a
// terminal: what goes on is written there in plain text, and a line typed there is a request.
// When the channel does not open (an older program), the real terminal takes its place.
const { spawn } = require('child_process');
const log = require('./log');

const OPEN_MS = 20000; // to answer « ready », else the terminal
const HOLD_MS = 20000; // a line being typed there holds the output back, this long at most
const KEYS = /\x1b\[[0-9;?<>=]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[NO]./g;
const dim = (t) => `\x1b[2m${t}\x1b[22m`;
const bold = (t) => `\x1b[1m${t}\x1b[22m`;
const AGAIN_MS = 10 * 60 * 1000; // a program without that channel is tried again after this (it may have been updated)
const REVIVE_MS = 60000; // stopped twice within this, or REVIVE_MAX times: it stays stopped
const REVIVE_MAX = 3;
const CARRY_ON = 'Brique : tu t’es arrêté en plein travail et tu viens de redémarrer. Regarde ce qui est déjà fait, puis termine la dernière demande.';
const failed = new Map(); // program -> when its channel did not open
const cut = (t, n) => (t.length > n ? `${t.slice(0, n)}…` : t);

class Canal {
  // command: { file, args, env, canal: { args, … } }. rules(action): { ok }, { refuse: why } or { ask: why } (accord.js).
  constructor({ command, cwd, env, name = 'IA', terminal, rules = () => ({ ask: '' }), held = () => false, start = spawn }) {
    Object.assign(this, { command, cwd, env, name, terminal, rules, held, start, options: command.canal });
    this.on = { data: [], exit: [], etat: [], texte: [], conversation: [], demande: [], pas: [], terminal: [], modele: [], modeles: [], permission: [], forfait: [] };
    this.calls = new Map(); // what Brique asked the program: id -> { resolve, reject }
    this.questions = [];
    this.waiting = []; // requests typed before it is ready
    this.always = new Set();
    this.next = 1;
    this.line = '';
    this.kept = '';
    this.fresh = true; // the cursor is at the start of a line
    this.ready = false;
    this.busy = false;
    this.inner = null; // the real terminal, when it took over
    this.tries = 0;
    this.revived = 0;
    // After the caller has put its listeners.
    setImmediate(() => this.open());
  }

  onData(cb) { this.on.data.push(cb); }
  onExit(cb) { this.on.exit.push(cb); }
  // 'etat': it started or stopped working. 'texte' ({ message_id, delta }): what it writes. 'conversation' (id).
  // 'pas' (files it changed): an action is over, the moment to tell it something (glisse). 'terminal': the real one took over.
  // 'modele' ({ modele, effort }): what it works with now. 'modeles': those it can take (modeles.js).
  // 'permission' (body, done): the same as Claude Code's hook (direct.js). 'forfait': how much of the subscription is used.
  // 'demande' (question, done): a question for the person; gives back what to call if it no longer waits.
  ecoute(what, cb) { this.on[what].push(cb); }
  say(what, ...args) {
    if (what === 'conversation') [this.talk] = args;
    return this.on[what].map((cb) => cb(...args));
  }

  get pid() { return this.inner ? this.inner.pid : this.child?.pid; }
  etat() { return this.inner ? null : { pret: this.ready, occupe: this.busy, vu: this.readAt || 0 }; }

  args() { return this.options.args; }

  async open() {
    if (this.killed) return;
    const known = `${this.command.file} ${this.options.args[0]}`;
    if (Date.now() - failed.get(known) < AGAIN_MS) { this.giveUp('déjà essayé'); return; }
    let child = null;
    // A slow start (an update, the antivirus) is not a refusal: tried twice.
    const lost = (why) => {
      if (child !== this.child || this.ready || this.killed || this.inner) return;
      clearTimeout(late);
      this.end();
      this.child = null;
      this.drop(why);
      if (++this.tries < 2) { log.warn('canal', { ia: this.name, message: `nouvel essai : ${cut(String(why), 300)}` }); this.open(); return; }
      failed.set(known, Date.now());
      this.giveUp(why);
    };
    const late = setTimeout(() => lost('pas de réponse'), OPEN_MS);
    try {
      child = this.child = this.start(this.command.file, this.args(), { cwd: this.cwd, env: { ...this.env, ...this.options.env }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      let rest = '';
      this.child.stdout.setEncoding('utf8');
      this.child.stdout.on('data', (d) => {
        const lines = (rest + d).split('\n');
        rest = lines.pop();
        if (child === this.child) for (const l of lines) this.read(l);
      });
      this.child.stderr.setEncoding('utf8');
      this.child.stderr.on('data', (d) => { this.errors = `${this.errors || ''}${d}`.slice(-2000); });
      this.child.stdin.on('error', () => {});
      this.child.on('error', (err) => lost(err.message));
      this.child.on('close', (code) => { if (child !== this.child) return; if (this.ready) this.closed(code); else lost(`arrêté (${code}) ${this.errors || ''}`); });
      await this.hello();
      if (this.killed || this.inner || child !== this.child) return;
      this.ready = true;
      this.tries = 0;
      this.changed();
      this.prompt();
      for (const text of this.waiting.splice(0)) this.demande(text);
    } catch (err) { lost(err.message); } finally { clearTimeout(late); }
  }

  // What was asked to a program that is gone.
  drop(why) {
    const calls = [...this.calls.values()];
    this.calls.clear();
    for (const c of calls) c.reject(new Error(String(why)));
  }

  // It stopped by itself: started again in its conversation, and it finishes what it was doing.
  closed(code) {
    if (this.killed || this.inner || this.leaving) return;
    if (!this.talk || this.revived >= REVIVE_MAX || Date.now() - this.revivedAt < REVIVE_MS) { this.stop(code ?? 1); return; }
    log.warn('canal', { ia: this.name, message: `arrêté (${code}), relancé. ${cut(this.errors || '', 300)}` });
    const working = this.busy;
    this.revivedAt = Date.now();
    this.revived += 1;
    this.ready = false;
    this.busy = false;
    this.options = { ...this.options, resume: true, id: this.talk };
    this.release();
    this.fail(`${this.name} s’est arrêté. Brique le relance.`);
    this.lost?.();
    this.drop('programme arrêté');
    this.changed();
    if (working) this.waiting.unshift(CARRY_ON);
    this.open();
  }

  stop(exitCode) {
    if (this.ended) return;
    this.ended = true;
    this.release();
    this.say('exit', { exitCode });
  }

  // The usual terminal, in the same place.
  giveUp(why) {
    if (this.killed || this.inner || this.ready || this.leaving) return;
    log.warn('canal', { ia: this.name, message: cut(String(why), 300) });
    this.leaving = true;
    this.end();
    // The usual terminal would open another conversation: « Relancer » opens this one.
    if (this.revivedAt) { this.stop(1); return; }
    try { this.inner = this.terminal(); } catch (err) { this.print(`${err.message}\n`); this.stop(1); return; }
    this.inner.onData((d) => this.say('data', d));
    this.inner.onExit((e) => this.say('exit', e));
    if (this.size) this.inner.resize(...this.size);
    this.say('terminal');
    this.changed();
    if (this.waiting.length) this.inner.write(this.waiting.splice(0).join(' ').replace(/\s*\n\s*/g, ' '));
  }

  end() {
    const child = this.child;
    if (!child) return;
    try { child.stdin.end(); } catch { /* already gone */ }
    // On Windows the program runs under the one started: all of them, or it stays and holds these pipes.
    if (process.platform === 'win32' && child.pid && child.exitCode === null) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill());
    else child.kill();
    for (const pipe of [child.stdout, child.stderr]) pipe?.destroy();
  }

  kill() {
    if (this.killed) return;
    this.killed = true;
    this.release();
    if (this.inner) this.inner.kill(); else this.end();
  }

  resize(cols, rows) {
    this.size = [cols, rows];
    this.inner?.resize(cols, rows);
  }

  // ---- The messages ----
  send(message) {
    if (this.child?.stdin.writable) this.child.stdin.write(`${JSON.stringify({ ...this.header, ...message })}\n`);
  }

  call(method, params = {}) {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.calls.set(id, { resolve, reject });
      this.send({ id, method, params });
    });
  }

  read(line) {
    if (!line.trim() || this.killed || this.inner) return;
    let m;
    try { m = JSON.parse(line); } catch { return; }
    this.readAt = Date.now();
    this.received(m);
  }

  received(m) {
    if (m.method && m.id !== undefined) {
      Promise.resolve().then(() => this.asked(m.method, m.params || {}, m.id)).then((result) => {
        if (result !== undefined) this.send({ id: m.id, result });
      }, (err) => this.send({ id: m.id, error: { code: err.code || -32603, message: err.message } }));
    } else if (m.method) {
      try { this.told(m.method, m.params || {}); } catch (err) { log.warn('canal', { ia: this.name, message: `${m.method} ${err.message}` }); }
    } else {
      const call = this.calls.get(m.id);
      this.calls.delete(m.id);
      if (m.error) call?.reject(Object.assign(new Error(m.error.message || 'erreur'), { code: m.error.code, data: m.error.data })); else call?.resolve(m.result);
    }
  }

  // Another model or effort, from the next request on. False: the real terminal has its place, it must start again.
  regler(reglage) {
    this.options = { ...this.options, reglage };
    if (this.inner) return false;
    if (this.ready) this.regle().catch((err) => log.warn('canal', { ia: this.name, message: `modèle : ${cut(err.message, 200)}` }));
    return true;
  }

  changed() { this.say('etat'); }
  working(on) {
    if (this.busy === on) return;
    this.busy = on;
    this.changed();
    if (!on) this.prompt();
  }

  // ---- Questions for the person ----
  // question: like direct.js ({ title, detail, why, options | questions, reply(choice) }). Resolves what reply gives, null when
  // nobody answers any more.
  ask(question, key = null) {
    return new Promise((resolve) => {
      const q = { ...question, id: key };
      const done = (output) => {
        if (!this.questions.includes(q)) return;
        this.questions = this.questions.filter((x) => x !== q);
        resolve(output ?? null);
        q.drop?.();
      };
      q.done = done;
      this.questions.push(q);
      this.newLine();
      this.print(`${bold(`${this.name} ${q.title}`)}${q.detail ? `\n${cut(q.detail, 2000)}` : ''}${q.why ? `\n${q.why}` : ''}\n${q.options ? 'o : oui   n : non' : 'Réponds dans la conversation.'}\n`);
      [q.drop] = this.say('demande', question, done);
    });
  }

  resolved(key) { this.questions.find((q) => q.id === key)?.done(null); }
  release() { for (const q of [...this.questions]) q.done(null); }

  // May it do this? The project's rules first, then the person. → { oui, toujours, message }
  async allowed(action, { title, detail, always = null, key = null }) {
    const said = this.rules(action);
    if (said.refuse) return { oui: false, message: said.refuse };
    // « Demander »: the changes of the project's files, all at once.
    always ||= said.ask === '' && action.files?.length && !action.lire ? 'fichiers' : null;
    if (said.ok || (always && this.always.has(always))) return { oui: true };
    const answer = await this.ask({
      title, detail, why: said.ask, options: [['oui', 'Oui'], always && ['toujours', 'Oui, et ne plus demander'], ['non', 'Non']].filter(Boolean),
      reply: ({ option, text }) => ({ option, text }),
    }, key);
    if (!answer) return { oui: false, personne: true };
    if (answer.option === 'toujours') this.always.add(always);
    if (answer.option === 'oui' || answer.option === 'toujours') return { oui: true };
    return { oui: false, sec: !answer.text, message: answer.text ? `La personne a répondu : ${answer.text}` : 'La personne a dit non. Ne contourne pas : propose autre chose, ou demande-lui ce qu’elle veut.' };
  }

  // ---- The terminal ----
  print(text) {
    if (!text) return;
    if (this.line && Date.now() - this.typedAt < HOLD_MS) { this.kept += text; return; }
    const all = this.kept + text;
    this.kept = '';
    this.fresh = all.endsWith('\n');
    this.prompted = false;
    this.say('data', all.replace(/\r?\n/g, '\r\n'));
  }
  newLine() { if (!this.fresh) this.print('\n'); }
  prompt() {
    if (this.inner || this.ended || this.busy || !this.ready) return;
    this.newLine();
    this.print(bold('› '));
    this.prompted = true;
  }

  write(data) {
    if (this.inner) { this.inner.write(data); return; }
    const pasted = String(data).replace(/\x1b\[200~([\s\S]*?)\x1b\[201~/g, (_, t) => t.replace(/\r\n?|\n/g, '\x00'));
    if (pasted === '\x1b' || pasted === '\x03') {
      if (this.line) this.erase(); else this.interrupt();
      return;
    }
    for (const c of pasted.replace(KEYS, '')) {
      if (c === '\r') {
        const text = this.line.replace(/\x00/g, '\n').trim();
        this.line = '';
        this.print('\n');
        if (text) this.demande(text, { typed: true }); else if (!this.busy) this.prompt();
      } else if (c === '\x7f' || c === '\b') {
        if (this.line) { this.line = this.line.slice(0, -1); this.say('data', '\b \b'); }
      } else if (c === '\x15') this.erase();
      else if (this.questions[0]?.options && !this.line && /[oynON1]/.test(c)) this.pick(c);
      else if (c >= ' ' || c === '\x00') {
        if (!this.line && this.busy) this.say('data', `${this.fresh ? '' : '\r\n'}${bold('› ')}`);
        this.line += c;
        this.typedAt = Date.now();
        this.fresh = false;
        this.say('data', c === '\x00' ? ' ' : c);
      }
    }
  }

  erase() {
    this.say('data', '\b \b'.repeat(this.line.length));
    this.line = '';
    this.print(' \b');
  }

  pick(c) {
    const q = this.questions[0];
    q.done(q.reply({ option: /[oy1]/i.test(c) ? 'oui' : 'non' }));
  }

  // One request. While it works, it reads it at once.
  demande(text, { typed = false } = {}) {
    if (this.ended || this.killed) return false;
    if (this.inner) return null;
    if (!this.ready) { this.waiting.push(text); return true; }
    if (!typed) this.print(`${this.prompted ? '' : `${this.fresh ? '' : '\n'}${bold('› ')}`}${bold(text)}\n`);
    const { child } = this;
    this.request(text).catch((err) => { if (child !== this.child || !this.ready) return; this.fail(err.message); this.working(false); });
    return true;
  }

  fail(message) { this.newLine(); this.print(`\x1b[31m■\x1b[39m ${message}\n`); }
}

module.exports = { Canal, dim, bold, cut };
