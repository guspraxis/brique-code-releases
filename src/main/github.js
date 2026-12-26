// The person's GitHub account, through GitHub's own program (gh): it signs in, keeps the sign-in and gives it to Git.
// Brique never sees nor keeps the token.
const { EventEmitter } = require('events');
const { execFile, spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const depot = require('./depot');
const log = require('./log');
const outil = require('./outil-gh');
const { resolveCommand, withFreshPath } = require('./paths');

const PAGE = 'https://github.com/login/device';
const TOO_LONG = 15 * 60 * 1000;
const FRESH = 10 * 60 * 1000;

// Tests: a fake gh (BRIQUE_FAKE_GH = its script), never the person's account.
function find() {
  const fake = process.env.BRIQUE_FAKE_GH;
  if (fake) return fs.existsSync(fake) ? resolveCommand('node', [fake]) : null;
  if (process.env.BRIQUE_FAKE_AGENT || process.env.BRIQUE_FAKE_SETUP) return null;
  const file = outil.find();
  return file && { file, args: [] };
}

// Only the account signed in here: a token left in the environment is not used.
function cleanEnv() {
  const env = withFreshPath({ ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' });
  for (const k of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_HOST', 'GH_REPO', 'GH_DEBUG']) delete env[k];
  return env;
}

// « First copy your one-time code: AB12-CD34 », or « One-time code (AB12-CD34) copied to clipboard » since gh copies it.
const codeIn = (output) => (/one-time code\W{1,20}([A-Z0-9]{4}-[A-Z0-9]{4})\b/i.exec(output) || [])[1] || null;

// « Mon Café ! » -> « mon-cafe »
function repoName(name) {
  const clean = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-').slice(0, 80).replace(/^[-.]+|[-.]+$/g, '').replace(/(\.git)+$/, '');
  return clean || 'projet';
}

const slugOf = (page) => (/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)$/i.exec(page || '') || [])[1] || null;

function explain({ code, out, err }) {
  const said = `${err}\n${out}`;
  if (code === 4 || /HTTP 401|gh auth login/i.test(said)) return 'Connecte-toi d’abord à GitHub.';
  if (/error connecting|dial tcp|no such host|timeout|TLS/i.test(said)) return 'Pas de connexion à GitHub : vérifie internet.';
  if (/rate limit/i.test(said)) return 'GitHub demande d’attendre un peu : réessaie dans quelques minutes.';
  if (/HTTP 40[34]/.test(said)) return 'GitHub refuse : ce dépôt n’existe plus, ou ton compte n’a pas ce droit.';
  return err.trim().split('\n').pop().slice(0, 300) || 'GitHub n’a pas répondu.';
}

// Git signs in with gh for one command.
function credentials(c) {
  const quoted = [c.file, ...c.args].map((a) => `'${a.replace(/\\/g, '/').replace(/'/g, '\'\\\'\'')}'`).join(' ');
  return { args: ['-c', 'credential.helper=', '-c', `credential.helper=!${quoted} auth git-credential`], env: cleanEnv() };
}

class GitHub extends EventEmitter {
  constructor({ command = find, tool = outil } = {}) {
    super();
    this.command = command;
    this.tool = tool;
    this.user = null; // { login, id, name, at }
    this.connexion = null; // { etat: 'outil' | 'ouverture' | 'code' | 'erreur', code, message, part }
    this.child = null;
    this.codeWait = 45000;
    process.once('exit', () => this.child?.kill());
  }

  gh(args, { timeout = 30000, input = null } = {}) {
    const c = this.command();
    if (!c) return Promise.resolve({ code: -1, out: '', err: 'Installe d’abord l’outil de GitHub.' });
    return new Promise((resolve) => {
      const child = execFile(c.file, [...c.args, ...args], { windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024, env: cleanEnv() },
        (err, stdout, stderr) => resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: String(stdout || ''), err: String(stderr || (err?.killed ? 'timeout' : err?.message) || '') }));
      child.stdin?.on('error', () => {});
      child.stdin?.end(input ?? undefined);
    });
  }

  async api(...args) {
    const r = await this.gh(['api', '--hostname', 'github.com', ...args]);
    if (r.code !== 0) throw Object.assign(new Error(explain(r)), r);
    return r.out.trim() ? JSON.parse(r.out) : null;
  }

  // One request to GitHub, as text (github-ia.js).
  async call(method, full, body = null) {
    const r = await this.gh(['api', '--hostname', 'github.com', '-X', method, full, ...(body ? ['--input', '-'] : [])], { timeout: 60000, input: body && JSON.stringify(body) });
    if (r.code === 0) return r.out;
    const said = (() => { try { const j = JSON.parse(r.out); return [j.message, ...(j.errors || []).map((e) => e.message || e.code)].filter(Boolean).join(' : ').slice(0, 300); } catch { return ''; } })();
    throw Object.assign(new Error(`${explain(r)}${said ? ` (${said})` : ''}`), r);
  }

  // The account, or null when signed out. Without internet: the last one known.
  async account() {
    if (this.user && Date.now() - this.user.at < FRESH) return this.user;
    const r = await this.gh(['api', '--hostname', 'github.com', 'user']);
    if (r.code === 0) {
      const { login, id, name } = JSON.parse(r.out);
      this.user = { login, id, name: name || login, at: Date.now() };
    } else if (r.code === -1 || r.code === 4 || /HTTP 401/.test(r.err)) this.user = null;
    return this.user;
  }

  // Asked again now: who, and whether this sign-in may write (essai.js).
  async check() {
    this.user = null;
    if (!this.command()) return { missing: true };
    const user = await this.account();
    if (!user) return { login: null, write: false };
    const r = await this.gh(['api', '--hostname', 'github.com', '-i', 'user']);
    if (r.code !== 0) throw new Error(explain(r));
    const scopes = /^x-oauth-scopes:(.*)$/im.exec(r.out)?.[1];
    return { login: user.login, write: scopes === undefined || /\brepo\b/.test(scopes) };
  }

  async state() {
    const installed = Boolean(this.command());
    const user = installed ? await this.account() : null;
    return { installed: installed || this.tool.canGet(), login: user?.login || null, connexion: this.connexion };
  }

  set(connexion) {
    this.connexion = connexion;
    this.emit('change');
  }

  // GitHub's own sign-in: a code to paste on its page. Without a terminal, gh asks nothing and changes no Git setting.
  // scope workflow: else GitHub refuses a project that has .github/workflows.
  signIn() {
    if (this.child || this.fetching) return;
    if (this.command()) { this.askCode(); return; }
    if (!this.tool.canGet()) throw new Error('Installe d’abord l’outil de GitHub.');
    const mine = this.fetching = {};
    let last = 0;
    this.set({ etat: 'outil', part: 0 });
    this.tool.get((done, size) => {
      const part = size ? Math.floor((done / size) * 100) : 0;
      if (this.fetching === mine && part >= last + 5) { last = part; this.set({ etat: 'outil', part }); }
    }).then(() => { if (this.fetching === mine) { this.fetching = null; this.askCode(); } }).catch((err) => {
      log.warn('github', { etape: 'outil', message: err.message });
      if (this.fetching !== mine) return;
      this.fetching = null;
      this.set({ etat: 'erreur', message: `L’outil de GitHub n’a pas pu être téléchargé (${err.message}).` });
    });
  }

  askCode() {
    const c = this.command();
    if (!c) { this.set({ etat: 'erreur', message: 'L’outil de GitHub a disparu : ton antivirus l’a peut-être bloqué.' }); return; }
    const child = spawn(c.file, [...c.args, 'auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web', '--scopes', 'workflow'],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: cleanEnv() });
    this.child = child;
    this.set({ etat: 'ouverture', code: null });
    let output = '';
    let silent = false;
    const timer = setTimeout(() => child.kill(), TOO_LONG);
    const quiet = setTimeout(() => { silent = true; child.kill(); }, this.codeWait);
    const read = (data) => {
      output = (output + data).slice(-8000);
      const code = codeIn(output);
      if (this.child !== child || !code || this.connexion.code) return;
      clearTimeout(quiet);
      this.set({ etat: 'code', code });
      this.emit('code', code, PAGE);
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    const end = async (ok) => {
      clearTimeout(timer);
      clearTimeout(quiet);
      if (this.child !== child) return;
      this.child = null;
      this.user = null;
      if (ok) await this.account().catch(() => null);
      if (this.child) return;
      if (!ok) log.warn('github', { etape: 'connexion', message: output.trim().split('\n').slice(-2).join(' ').slice(0, 400) });
      const late = /expired|timeout/i.test(output);
      this.set(ok ? null : { etat: 'erreur', message: silent ? `GitHub n’a pas donné de code. Vérifie internet et ton antivirus, puis réessaie.${output.trim() ? ` GitHub dit : ${output.trim().split('\n').pop().slice(0, 200)}` : ''}` : late ? 'Le code a expiré : réessaie.' : /denied/i.test(output) ? 'Tu as refusé la connexion sur GitHub.' : /dial tcp|no such host|error connecting/i.test(output) ? 'Pas de connexion à GitHub : vérifie internet.' : `La connexion s’est arrêtée avant la fin : réessaie. GitHub dit : ${output.trim().split('\n').pop().slice(0, 200) || 'rien'}` });
    };
    child.once('error', (err) => { output += err.message; end(false); });
    child.once('close', (code) => end(code === 0));
  }

  cancel() {
    const { child } = this;
    this.child = null;
    this.fetching = null;
    child?.kill();
    this.set(null);
  }

  async signOut() {
    const user = await this.account();
    if (user) {
      const r = await this.gh(['auth', 'logout', '--hostname', 'github.com', '--user', user.login]);
      if (r.code !== 0) throw new Error(explain(r));
    }
    this.user = null;
    this.set(null);
  }

  // Git signs in with gh for this one command: the person's own Git settings stay as they are.
  async auth(dir) {
    const { page } = await depot.info(dir);
    if (!slugOf(page) || !(await this.account())) return null;
    return credentials(this.command());
  }

  async push(dir) {
    const u = this.user;
    await depot.push(dir, await this.auth(dir), { noreply: u && `${u.id}+${u.login}@users.noreply.github.com` });
  }
  async pull(dir) { await depot.pull(dir, await this.auth(dir)); }

  // A private repository named after the project (-2, -3… when taken), linked to it.
  async create(dir, name) {
    if (!(await this.account())) throw new Error('Connecte-toi d’abord à GitHub.');
    if ((await depot.info(dir)).remote) throw new Error('Ce projet a déjà son dépôt.');
    await depot.start(dir);
    await depot.ownRepository(dir);
    const made = await this.newRepo(name);
    await depot.connect(dir, made.clone_url);
    return made.full_name;
  }

  async newRepo(name, { isPrivate = true } = {}) {
    const base = repoName(name);
    for (let i = 1; i < 50; i += 1) {
      try {
        return await this.api('-X', 'POST', 'user/repos', '-f', `name=${i > 1 ? `${base}-${i}` : base}`, '-F', `private=${isPrivate}`);
      } catch (err) { if (!/already exists/i.test(`${err.out}${err.err}`)) throw err; }
    }
    throw new Error('Trop de dépôts portent déjà ce nom.');
  }

  // The main button: saves, makes the repository the first time, sends.
  async send(dir, name, message, who, files = null) {
    let g = await depot.info(dir);
    const user = await this.account();
    if (!g.remote && !user) throw new Error('Connecte-toi d’abord à GitHub.');
    if (!g.git) { await depot.start(dir); g = await depot.info(dir); }
    if (!g.remote) await depot.ownRepository(dir);
    if (user) await depot.identity(dir, user);
    // Nothing ticked: only the commits already made leave.
    const nothing = files && !files.length && g.ahead > 0;
    const { secrets } = g.total && !nothing ? await depot.commit(dir, message, who || {}, files) : { secrets: [] };
    g = await depot.info(dir);
    if (!g.commits) throw new Error('Rien à envoyer : le projet est encore vide.');
    const created = g.remote ? null : await this.create(dir, name);
    await this.push(dir);
    return { secrets, created };
  }

  async collaboration(dir, action, options = {}) {
    const { page, branch } = await depot.info(dir);
    const slug = slugOf(page);
    if (!slug) throw new Error('Relie ce projet à GitHub.');
    const repo = 'repos/' + slug;
    if (action === 'issues') {
      const items = await this.api(repo + '/issues?state=open&per_page=100');
      return items.filter((x) => !x.pull_request).map(({ number, title }) => ({ number, title }));
    }
    if (action === 'runs') {
      const data = await this.api(repo + '/actions/runs?per_page=15&branch=' + encodeURIComponent(branch));
      return data.workflow_runs.map(({ name, status, conclusion, html_url }) => ({ name, status, conclusion, url: html_url }));
    }
    if (action !== 'pr') throw new Error('Action GitHub inconnue.');
    const base = String(options.base || '').trim();
    const title = String(options.title || '').trim();
    if (!title || !base || base === branch || options.head !== branch) throw new Error('Vérifie le titre et les deux branches.');
    const local = (await depot.must(dir, ['rev-parse', 'HEAD'])).trim();
    const remote = await this.api(repo + '/git/ref/heads/' + encodeURIComponent(branch));
    if (local !== remote.object.sha) throw new Error('Envoie la branche avant de créer la pull request.');
    const pr = JSON.parse(await this.call('POST', repo + '/pulls', { head: branch, base, title }));
    return pr.html_url;
  }

  async repos() {
    const list = await this.api('user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator');
    return list.filter((r) => r.permissions?.push).map((r) => ({ name: r.full_name, url: r.clone_url, private: r.private }));
  }

  // One of the person's repositories, copied on this PC. Returns its folder.
  async clone(name, parent) {
    const slug = slugOf(`https://github.com/${String(name || '')}`);
    if (!slug) throw new Error('Dépôt inconnu.');
    if (!(await this.account())) throw new Error('Connecte-toi d’abord à GitHub.');
    const base = slug.split('/')[1];
    let dir = path.join(parent, base);
    for (let n = 2; fs.existsSync(dir); n += 1) dir = path.join(parent, `${base}-${n}`);
    fs.mkdirSync(parent, { recursive: true });
    const c = this.command();
    await depot.clone(`https://github.com/${slug}.git`, dir, credentials(c));
    return dir;
  }

  // The project's repository as GitHub sees it, or null.
  async online(dir) {
    const slug = slugOf((await depot.info(dir)).page);
    if (!slug || !(await this.account())) return null;
    const r = await this.api(`repos/${slug}`).catch(() => null);
    return r && { name: r.full_name, private: r.private, admin: Boolean(r.permissions?.admin) };
  }

  async setPublic(dir, isPublic) {
    const slug = slugOf((await depot.info(dir)).page);
    if (!slug) throw new Error('Ce projet n’a pas de dépôt GitHub.');
    if (isPublic) {
      const keys = await depot.keysOnline(dir, await this.auth(dir));
      if (keys.length) throw new Error(`Il reste privé : son historique contient ${keys.length > 1 ? 'des fichiers qui ressemblent' : 'un fichier qui ressemble'} à une clé (${keys.slice(0, 5).join(', ')}). Même supprimé, tout le monde pourrait le lire. Change d’abord cette clé, puis demande à une IA de nettoyer l’historique.`);
    }
    const r = await this.api('-X', 'PATCH', `repos/${slug}`, '-F', `private=${!isPublic}`);
    return { private: r.private };
  }
}

// What an AI wants to do on GitHub, waiting for the person's yes on this PC. Kept in memory only: no file of the
// project can answer for them.
class Accords extends EventEmitter {
  constructor() { super(); this.waiting = new Map(); }

  list() { return [...this.waiting.values()].map(({ id, projectId, project, agent, titre, texte, detail, unefois }) => ({ id, projectId, project, agent, titre, texte, detail, unefois })); }

  // Resolves true or false once answered.
  ask({ projectId, project, agent, titre = 'Ton accord pour GitHub', texte, detail = '', unefois = '' }) {
    const mine = [...this.waiting.values()].filter((a) => a.projectId === projectId);
    // Asked twice (two agents, or one that tries again): one question.
    const same = mine.find((a) => a.texte === texte && a.detail === detail);
    if (same) return same.promise;
    if (mine.length >= 5) throw new Error('Trop de demandes attendent déjà la réponse de la personne.');
    const a = { id: crypto.randomBytes(6).toString('hex'), projectId, project, agent, titre, texte, detail, unefois };
    a.promise = new Promise((resolve) => { a.resolve = resolve; });
    this.waiting.set(a.id, a);
    this.emit('change', this.list());
    return a.promise;
  }

  answer(id, yes) {
    const a = this.waiting.get(id);
    if (!a) return;
    this.waiting.delete(id);
    a.resolve(yes === true);
    this.emit('change', this.list());
  }
}

module.exports = { GitHub, Accords, PAGE, repoName, slugOf, codeIn };
