// « Tester mes IA »: each AI really started the way Brique starts it, asked for one small file, then closed, and GitHub
// asked who the person is. Every step says how long it took, or what went wrong with the last lines on the AI's screen.
const fs = require('fs');
const os = require('os');
const path = require('path');
const agents = require('./agents');
const projects = require('./projects');
const prereqs = require('./prereqs');
const log = require('./log');
const { placeOf } = require('./espaces');
const { claudeConversations } = require('./delete-game');
const { READS } = require('./ipc/fil');
const { startAgent, closeAgent } = require('./ipc/terminals');

const FILE = 'essai.txt';
const ASK = `Crée le fichier ${FILE} avec juste le mot BRIQUE dedans, puis réponds FINI. Rien d’autre.`;
const START_MS = 90000;
const WORK_MS = 180000;
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const seconds = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

// How Antigravity writes its conversations is not published: the names of its fields, never what they hold, so that the
// copied result tells how to read them. { file, fields: ['type=… : key, key'] } or null.
function shape(root, since) {
  const found = [];
  const walk = (dir, depth) => {
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 6) walk(full, depth + 1); } else if (/^transcript.*\.jsonl$/.test(e.name)) {
        const at = fs.statSync(full).mtimeMs;
        if (at >= since) found.push({ full, at });
      }
    }
  };
  walk(root, 0);
  if (!found.length) return null;
  const { full } = found.sort((a, b) => b.at - a.at)[0];
  const keys = (o, deep) => Object.entries(o).slice(0, 30).map(([k, v]) => {
    const name = /^[\w-]{1,40}$/.test(k) ? k : '…';
    if (/^(type|kind|role|status|source)$/i.test(k) && /^[A-Za-z_]{2,40}$/.test(v)) return `${name}=${v}`;
    if (Array.isArray(v)) return `${name}[${v[0] && typeof v[0] === 'object' && deep ? keys(v[0], deep - 1) : ''}]`;
    return v && typeof v === 'object' && deep ? `${name}{${keys(v, deep - 1)}}` : name;
  }).join(', ');
  const fields = new Set();
  for (const row of fs.readFileSync(full, 'utf8').split('\n').slice(0, 400)) {
    try { fields.add(keys(JSON.parse(row), 2)); } catch { /* half a line */ }
  }
  return { file: path.relative(root, full).split(path.sep).map((p) => (/[0-9a-f]{8}-|^\d+$/i.test(p) ? '<id>' : p)).join('/'), fields: [...fields].slice(0, 25) };
}

class Essai {
  constructor(ctx, { startMs = START_MS, workMs = WORK_MS } = {}) {
    Object.assign(this, { ctx, startMs, workMs, lines: [], on: false, at: null });
  }

  state() { return { on: this.on, at: this.at, lines: this.lines }; }
  changed() { this.ctx.send('essai:changed', this.state()); }

  // A line of the result: { id, name, state: 'attente' | 'cours' | 'ok' | 'warn' | 'bad', steps: [{ state, text }], screen }.
  line(id, name) {
    const line = { id, name, state: 'attente', steps: [] };
    this.lines.push(line);
    return line;
  }

  say(line, state, text, more = {}) {
    const last = line.steps[line.steps.length - 1];
    if (last?.state === 'cours') line.steps.pop();
    line.steps.push({ state, text });
    line.state = state === 'cours' ? 'cours' : line.steps.some((s) => s.state === 'bad') ? 'bad' : line.steps.some((s) => s.state === 'warn') ? 'warn' : 'ok';
    Object.assign(line, more);
    this.changed();
  }

  async run() {
    if (this.on) return this.state();
    Object.assign(this, { on: true, stopped: false, at: Date.now(), lines: [] });
    const pc = this.line('pc', 'Ton PC');
    const list = agents.catalog().filter((a) => a.installed);
    const lines = list.map((a) => [a, this.line(a.id, a.name)]);
    const github = this.line('github', 'GitHub');
    this.changed();
    try {
      this.pc(pc, list);
      await Promise.all([this.github(github), (async () => {
        for (const [a, line] of lines) {
          if (this.stopped) break;
          try { await this.agent(a, line); } catch (err) { this.say(line, 'bad', err.message); }
        }
      })()]);
    } finally {
      this.on = false;
      for (const line of this.lines) if (['attente', 'cours'].includes(line.state)) this.say(line, 'warn', 'Pas testé.');
      this.changed();
    }
    log.info('essai', { resultat: this.lines.map((l) => `${l.id} ${l.state} : ${l.steps.map((s) => s.text).join(' ; ')}`).join(' | ').slice(0, 1500) });
    return this.state();
  }

  stop() {
    this.stopped = true;
    if (this.term) closeAgent(this.ctx, this.term);
    return true;
  }

  pc(line, list) {
    if (!list.length) this.say(line, 'bad', 'Aucune IA installée : commence par en installer une.');
    this.say(line, ...(prereqs.has('git') ? ['ok', 'Git est là.'] : ['warn', 'Git manque : pas de retour en arrière ni de copie par IA.']));
    this.say(line, ...(prereqs.has('node') ? ['ok', 'Node.js est là.'] : ['warn', 'Node.js manque : chaque action de Claude prend presque 1 seconde de plus.']), prereqs.has('node') && prereqs.has('git') ? {} : { missing: true });
  }

  async github(line) {
    this.say(line, 'cours', 'Connexion…');
    try {
      const { login, write, missing } = await this.ctx.github.github.check();
      if (missing) return this.say(line, 'warn', 'Son outil manque : bouton « Installer l’outil de GitHub » plus bas.');
      if (!login) return this.say(line, 'warn', 'Pas connecté : bouton « Se connecter à GitHub » plus bas.');
      this.say(line, 'ok', `Connecté : ${login}.`);
      return this.say(line, ...(write ? ['ok', 'Le droit d’envoyer est là (rien n’a été envoyé pour ce test).'] : ['bad', 'GitHub ne donne pas le droit d’envoyer : déconnecte-toi puis reconnecte-toi.']));
    } catch (err) { return this.say(line, 'bad', err.message); }
  }

  // Brique's own small project, never shown with the others.
  project() {
    const known = projects.get('essai-de-brique');
    return known?.essai ? known : projects.create({ name: 'Essai de Brique', description: 'Un essai de Brique : fais seulement ce qui est demandé.', essai: true });
  }

  async agent(a, line) {
    this.say(line, 'cours', 'Vérifie la connexion…');
    const login = await agents.loginInfo(a.id, { fresh: true }).catch(() => null);
    if (login?.ok === false && !process.env.BRIQUE_FAKE_AGENT) { this.say(line, 'warn', 'Pas connecté : bouton « Se connecter », si tu veux t’en servir.'); return; }
    this.say(line, login?.ok ? 'ok' : 'warn', login?.ok ? `Connecté${login.compte ? ` : ${login.compte}` : ''}.` : 'Connexion pas vérifiable d’avance.');
    if (this.stopped) return;

    const project = this.project();
    this.say(line, 'cours', 'Démarre…');
    let at = Date.now();
    const { id } = await startAgent(this.ctx, { projectId: project.id, agentId: a.id, mode: 'eco', droits: 'auto' });
    this.term = id;
    const file = path.join(placeOf(project, this.ctx.terminals.snapshot(id, { buffer: false }).meta), FILE);
    fs.rmSync(file, { force: true });
    const now = () => this.ctx.terminals.list().find((s) => s.id === id);
    const screen = () => ({ screen: log.mask(this.ctx.terminals.screen(id)).split('\n').map((l) => l.trimEnd()).filter((l) => l.trim()).slice(-14).join('\n') });
    const until = async (ms, fn) => {
      for (const end = Date.now() + ms; Date.now() < end && !this.stopped;) {
        const s = now();
        if (!s || s.status === 'exited') return 'arret';
        const done = fn(s);
        if (done) return done;
        await sleep(250);
      }
      return this.stopped ? 'stop' : 'long';
    };
    const failed = (how, text) => { if (how !== 'stop') this.say(line, 'bad', how === 'arret' ? 'Son programme s’est arrêté tout seul.' : text, screen()); };
    try {
      let trusted = false;
      let how = await until(this.startMs, (s) => {
        // The folder is Brique's own: its question is answered as « Oui, je fais confiance » does.
        if (s.trust && !trusted) {
          trusted = true;
          const key = { claude: '\x1b[B', agy: '' }[a.id] ?? '1';
          if (key) this.ctx.terminals.write(id, key);
          setTimeout(() => this.ctx.terminals.write(id, '\r'), 250);
        }
        return s.status === 'ready' && 'ok';
      });
      if (how !== 'ok') { failed(how, `Pas prêt après ${seconds(this.startMs)}.`); return; }
      this.say(line, 'ok', `Démarre en ${seconds(Date.now() - at)}${now()?.canal ? ', par son canal officiel' : ''}.`);

      this.say(line, 'cours', 'Écrit un fichier…');
      at = Date.now();
      this.ctx.delivery.push(id, ASK);
      const written = () => { try { return /BRIQUE/i.test(fs.readFileSync(file, 'utf8')); } catch { return false; } };
      let worked = false;
      let asking = 0;
      how = await until(this.workMs, (s) => {
        worked ||= s.status === 'busy';
        asking = s.asking ? asking + 1 : 0;
        if (asking > 12) return 'demande';
        return worked && s.status === 'ready' && (written() ? 'ok' : 'rien');
      });
      if (how === 'demande') this.say(line, 'warn', 'Demande une autorisation pour écrire dans le projet.', screen());
      else if (how !== 'ok') { failed(how, how === 'rien' ? 'A répondu, mais n’a pas écrit le fichier.' : `Pas fini après ${seconds(this.workMs)}.`); return; }
      else this.say(line, 'ok', `Répond et écrit un fichier en ${seconds(Date.now() - at)}.`);

      if (READS.includes(a.id)) {
        let seen = false;
        for (let i = 0; i < 10 && !seen && !this.stopped; i++) {
          if (i) await sleep(500);
          seen = (await this.ctx.conversation(id).catch(() => null))?.items.some((x) => x.k === 'texte' || x.k === 'action');
        }
        this.say(line, ...(seen ? ['ok', 'Brique affiche sa conversation.'] : ['bad', 'Brique n’arrive pas à lire sa conversation : utilise « Terminaux », en haut.']));
      }
      if (a.id === 'agy') {
        const s = shape(path.join(os.homedir(), '.gemini', 'antigravity-cli'), at - 1000);
        this.say(line, 'ok', s ? 'Ses conversations sont lisibles : « Copier le résultat » dit comment elles sont rangées, sans leur contenu.' : 'Ses conversations ne sont pas dans un fichier lisible : elle garde son terminal.', s ? { shape: [s.file, ...s.fields].join('\n') } : {});
      }
    } finally {
      if (now()) await closeAgent(this.ctx, id);
      // Not one more conversation in the Claude app.
      const said = a.id === 'claude' && !process.env.BRIQUE_FAKE_AGENT && claudeConversations(project.dir);
      if (said) try { fs.rmSync(said, { recursive: true, force: true }); } catch { /* next time */ }
      this.term = null;
    }
  }
}

module.exports = { Essai, shape };
