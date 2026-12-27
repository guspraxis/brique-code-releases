// « Un espace par IA »: each isolated agent works in its own copy of the project (a Git worktree of the hidden
// history, versions.js), so two agents never write the same file at once. When a request ends, its work is put
// together with the project's newest code, tested there, and only then added to the project, as one version.
//  * open     the copy, made or taken again (<userData>/espaces/<project>/<n>);
//  * finish   after a request: { state } is 'rien', 'ajoute', 'conflit', 'tests', 'a-valider' or 'attente';
//  * accept / refuse   the person's answer; close   the agent is gone.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { projectCommands } = require('./commands');
const { BRANCH } = require('./versions');
const { SKILLS } = require('./guide');
const { AGENTS_RULE } = require('./linked');
const { unlinkPackages } = require('./agent-hook');

const TEST_MS = 5 * 60 * 1000;
const TAIL = 3000;
const ROUNDS = 3; // the project may change while the tests run: looked at again this many times
const MAX_PATCH = 200000;
// Shared with the project: Brique's own files, and what an install fills (dependencies).
const SHARED = ['.brique', '.claude', '.codex', '.gemini', 'pieces-jointes', 'memoire-ia', 'equipe/demandes', 'equipe/rapports'];
const DEPENDENCIES = ['node_modules', '.venv', 'venv'];

const root = () => process.env.BRIQUE_ESPACES || '';
const dirOf = (projectId, n) => path.join(root(), String(projectId), String(n));
// The folder an agent works in: its copy, or the project itself.
const placeOf = (project, { espace } = {}) => (espace ? dirOf(project.id, espace) : project.dir);
const branchOf = (n) => `espace-${n}`;

function linkTo(from, to) {
  try {
    if (!fs.statSync(from).isDirectory()) return;
    fs.lstatSync(to);
  } catch (err) {
    if (err.path !== to) return; // not in the project
    fs.mkdirSync(path.dirname(to), { recursive: true });
    try { fs.symlinkSync(from, to, 'junction'); } catch { /* the agent does without */ }
  }
}

// Removes a copy. Its links go first, alone: what they point to is the project's. False: a program still uses it
// (Windows then keeps the folder, often empty).
async function removeDir(dir) {
  const walk = (d, depth) => {
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const full = path.join(d, e.name);
      if (fs.lstatSync(full).isSymbolicLink()) fs.unlinkSync(full);
      else if (e.isDirectory() && depth < 6) walk(full, depth + 1);
    }
  };
  const rm = async (target) => {
    try {
      await fs.promises.rm(target, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
      return true;
    } catch (err) {
      if (!['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY'].includes(err.code)) throw err;
      return false;
    }
  };
  // .git first: without it, what is left is never taken for an agent's work.
  if (!(await rm(path.join(dir, '.git')))) return false;
  // A link still there: nothing more is removed, what it points to is the project's.
  try { walk(dir, 0); } catch { return false; }
  // One by one: Windows refuses a folder in use before it empties it.
  let list = [];
  try { list = fs.readdirSync(dir); } catch { /* gone */ }
  await Promise.all(list.map((f) => rm(path.join(dir, f))));
  return rm(dir);
}

const isEmpty = (dir) => { try { return !fs.readdirSync(dir).length; } catch (err) { return err.code === 'ENOENT'; } };

// Without what is Brique's own.
function cleanEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(BRIQUE_|ELECTRON_|NODE_TEST_CONTEXT)/.test(k)) delete env[k];
  return env;
}

function stopTree(child) {
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    else process.kill(-child.pid, 'SIGKILL');
  } catch { /* over */ }
}

// Runs a command in a folder: { ok, output (its end), late }.
function runCommand(command, dir, { timeout = TEST_MS } = {}) {
  return new Promise((resolve) => {
    const env = { ...cleanEnv(), CI: '1', FORCE_COLOR: '0', NO_COLOR: '1' };
    let output = '';
    let late = false;
    const child = spawn(command, { cwd: dir, shell: true, windowsHide: true, env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
    const keep = (d) => { output = (output + d).slice(-TAIL * 2); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => {
      late = true;
      stopTree(child);
    }, timeout);
    const end = (ok) => { clearTimeout(timer); resolve({ ok: ok && !late, late, output: output.replace(/\x1b\[[0-9;]*m/g, '').trim().slice(-TAIL) }); };
    child.on('error', (err) => { output += err.message; end(false); });
    child.on('close', (code) => end(code === 0));
  });
}

class Espaces {
  constructor({ versions, run = runCommand } = {}) {
    this.versions = versions;
    this.runCommand = run;
    this.states = new Map(); // `${project id}/${n}` -> what the last finish said
    this.unguarded = new Set(); // copies without the project's node_modules
  }

  git(dir, args, what = null) {
    const done = this.versions.run({ dir }, args, { dir });
    return what ? done.then((r) => { if (r.code !== 0) throw new Error(`Espace : ${what} impossible (${(r.err || r.out).trim().split('\n').pop()}).`); return r.out; }) : done;
  }

  exists(project, n) { return fs.existsSync(path.join(dirOf(project.id, n), '.git')); }

  // guarded: this AI's installs are watched (agent-hook.js), it may use the project's node_modules. The others make their own.
  async open(project, n, { guarded = true } = {}) {
    if (!root()) throw new Error('Espaces indisponibles.');
    const v = this.versions;
    return v.serial(project, async () => {
      await v.ensure(project);
      if (v.state(project).mode === 'correctif') throw new Error('Un correctif est en cours.');
      const dir = dirOf(project.id, n);
      if (this.exists(project, n) && (await this.git(dir, ['rev-parse', '--git-dir'])).code === 0) {
        // Work left there is kept; an untouched copy gets the newest code.
        if (!(await this.touched(dir))) {
          await v.saveNow(project, 'Avant l’arrivée d’une IA');
          await this.git(dir, ['reset', '-q', '--hard', BRANCH], 'mettre à jour la copie');
        }
      } else {
        await v.saveNow(project, 'Avant l’arrivée d’une IA');
        // Git can fill a folder still in use once it is empty.
        if (fs.existsSync(dir) && !(await removeDir(dir)) && !isEmpty(dir)) throw Object.assign(new Error('Un autre programme utilise encore cette copie.'), { code: 'OCCUPE' });
        fs.mkdirSync(path.dirname(dir), { recursive: true });
        await v.run(project, ['worktree', 'prune']);
        await v.must(project, ['worktree', 'add', '-q', '--force', '-B', branchOf(n), dir, BRANCH], 'copier le projet');
      }
      if (guarded) this.unguarded.delete(dir); else { this.unguarded.add(dir); unlinkPackages(dir); }
      await this.link(project, dir, { packages: guarded });
      return dir;
    });
  }

  // Folders of the code that hold a package (a repository with several), the project itself first.
  async packages(project) {
    const out = (await this.versions.run(project, ['ls-files', '--', '*package.json'])).out;
    return ['', ...new Set(out.split('\n').filter(Boolean).map((f) => path.posix.dirname(f)).filter((d) => d !== '.'))].slice(0, 60);
  }

  async link(project, dir, { packages = true } = {}) {
    for (const rel of SHARED) linkTo(path.join(project.dir, rel), path.join(dir, rel));
    // What Brique put in .agents/ is in no version (projects.js).
    for (const rel of ['.agents/mcp_config.json', AGENTS_RULE]) {
      if (!fs.existsSync(path.join(project.dir, rel))) continue;
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      try { fs.copyFileSync(path.join(project.dir, rel), path.join(dir, rel), fs.constants.COPYFILE_EXCL); } catch { /* there already */ }
    }
    for (const name of Object.keys(SKILLS)) linkTo(path.join(project.dir, '.agents', 'skills', name), path.join(dir, '.agents', 'skills', name));
    for (const at of await this.packages(project)) {
      for (const name of DEPENDENCIES) if (packages || name !== 'node_modules') linkTo(path.join(project.dir, at, name), path.join(dir, at, name));
      let names = [];
      try { names = fs.readdirSync(path.join(project.dir, at)); } catch { continue; }
      for (const name of names.filter((f) => /^\.env(\.|$)/.test(f) || f === 'opencode.json')) {
        try { fs.copyFileSync(path.join(project.dir, at, name), path.join(dir, at, name), fs.constants.COPYFILE_EXCL); } catch { /* there already */ }
      }
    }
  }

  async touched(dir) {
    if ((await this.git(dir, ['status', '--porcelain'])).out.trim()) return true;
    return (await this.git(dir, ['rev-list', '--count', `${BRANCH}..HEAD`])).out.trim() !== '0';
  }

  // { touched, message }: work not in the project yet, and its name.
  pending(project, n) {
    return this.versions.serial(project, async () => {
      const dir = dirOf(project.id, n);
      const touched = await this.touched(dir);
      const ahead = touched ? (await this.git(dir, ['log', '-1', '--no-merges', '--format=%s', `${BRANCH}..HEAD`])).out.trim() : '';
      return { touched, message: ahead || null };
    });
  }

  // What the copy would add to the project: { files: [{ file, plus, minus }], patch }.
  async changes(project, n) {
    return this.versions.serial(project, async () => {
      const dir = dirOf(project.id, n);
      await this.git(dir, ['add', '-A']);
      const base = (await this.git(dir, ['merge-base', BRANCH, 'HEAD'], 'comparer')).trim();
      const stat = (await this.git(dir, ['diff', '--cached', '--numstat', '--no-renames', base], 'comparer'));
      const patch = (await this.git(dir, ['diff', '--cached', '--no-renames', base], 'comparer'));
      return {
        files: stat.split('\n').filter(Boolean).map((l) => { const [plus, minus, file] = l.split('\t'); return { file, plus: Number(plus) || 0, minus: Number(minus) || 0 }; }),
        patch: patch.slice(0, MAX_PATCH), cut: patch.length > MAX_PATCH,
      };
    });
  }

  // Files changed and not in the project yet. n: an agent's copy, null for the project itself. Never waits for the
  // other Git commands, nor makes them wait.
  async changedFiles(project, n = null) {
    const dir = n ? dirOf(project.id, n) : null;
    if (n && !this.exists(project, n)) return [];
    const git = async (args) => { const r = await this.versions.run(project, ['--no-optional-locks', ...args], { dir }); return r.code === 0 ? r.out.split('\n').filter(Boolean) : []; };
    const now = (await git(['status', '--porcelain', '--no-renames', '-uall'])).map((l) => l.slice(3).replace(/^"|"$/g, ''));
    return n ? [...new Set([...now, ...await git(['diff', '--name-only', '--no-renames', `${BRANCH}...HEAD`])])] : now;
  }

  set(project, n, state) {
    const kept = { ...state, at: Date.now() };
    this.states.set(`${project.id}/${n}`, kept);
    return kept;
  }

  state(project, n) { return this.states.get(`${project.id}/${n}`) || null; }

  // The copy brought to the project's newest code, its own work on top. { base, tree } or { conflict: files }, { none }.
  async combine(project, n, message) {
    const v = this.versions;
    const dir = dirOf(project.id, n);
    await v.saveNow(project, 'Modifications en cours');
    const open = (await this.git(dir, ['diff', '--name-only', '--diff-filter=U'])).out.split('\n').filter(Boolean);
    const marked = open.filter((f) => { try { return /^(<{7}|>{7}) /m.test(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return false; } });
    if (marked.length) return { conflict: marked };
    await this.git(dir, ['add', '-A'], 'préparer le travail');
    if ((await this.git(dir, ['diff', '--cached', '--quiet'])).code !== 0 || open.length) await this.git(dir, ['commit', '-q', '--allow-empty', '-m', message], 'enregistrer le travail');
    const base = (await v.must(project, ['rev-parse', BRANCH], 'lire le projet')).trim();
    const merge = await this.git(dir, ['merge', '-q', '--no-edit', base]);
    if (merge.code !== 0) {
      const files = (await this.git(dir, ['diff', '--name-only', '--diff-filter=U'])).out.split('\n').filter(Boolean);
      if (files.length) return { conflict: files };
      await this.git(dir, ['merge', '--abort']);
      throw new Error(`Espace : assembler impossible (${(merge.err || merge.out).trim().split('\n').pop()}).`);
    }
    const tree = (await this.git(dir, ['rev-parse', 'HEAD^{tree}'], 'lire le travail')).trim();
    if (tree === (await v.must(project, ['rev-parse', `${base}^{tree}`], 'lire le projet')).trim()) return { none: true };
    return { base, tree };
  }

  // The combined work becomes the project's next version. False when the project changed meanwhile.
  async land(project, n, { base, tree }, message, by = null) {
    const v = this.versions;
    const dir = dirOf(project.id, n);
    if (await v.saveNow(project, 'Modifications en cours')) return null;
    if ((await v.must(project, ['rev-parse', BRANCH], 'lire le projet')).trim() !== base) return null;
    const commit = (await v.must(project, ['commit-tree', tree, '-p', base, '-m', message, ...(by ? ['-m', `Brique-IA: ${by}`] : [])], 'enregistrer')).trim();
    await v.must(project, ['merge', '-q', '--ff-only', commit], 'ajouter le travail au projet');
    await v.snapshot(project, commit);
    await this.git(dir, ['reset', '-q', '--soft', commit]);
    const files = (await v.must(project, ['diff', '--name-only', base, commit], 'lire les changements')).split('\n').filter(Boolean);
    return { hash: commit, files };
  }

  // The project's packages are lent to a copy for the tests only.
  async lent(project, n, job) {
    const dir = dirOf(project.id, n);
    if (this.unguarded.has(dir)) await this.link(project, dir);
    try { return await job(dir); } finally { if (this.unguarded.has(dir)) unlinkPackages(dir); }
  }

  // The project's tests, in a folder. ran: false when it has none.
  async test(project, dir) {
    const command = projectCommands(dir).find((c) => c.label === 'Tests')?.command;
    if (!command) return { ran: false, ok: true };
    const done = await this.runCommand(command, dir);
    return { ran: true, command, ...done };
  }

  // check: a command that must succeed too (a step of Autopilot).
  // by: the agent, for « Annuler » (versions.js). manual: the person looks before anything is added. force: added even when the tests fail.
  async finish(project, n, message, { manual = false, force = false, test = true, review = null, by = null, check = null } = {}) {
    const v = this.versions;
    const text = String(message || 'Travail d’une IA').replace(/\s+/g, ' ').trim().slice(0, 200);
    const say = (state) => this.set(project, n, { ...state, message: text });
    let read = null; // what another AI said of this work
    for (let round = 1; round <= ROUNDS; round++) {
      if (v.state(project).mode === 'correctif') return say({ state: 'attente', why: 'Un correctif est en cours : ce travail sera ajouté après.' });
      const work = await v.serial(project, () => this.combine(project, n, text));
      if (work.none) {
        await v.serial(project, () => this.git(dirOf(project.id, n), ['reset', '-q', '--hard', BRANCH]));
        const checked = check && await this.lent(project, n, (dir) => this.runCommand(check, dir));
        if (checked && !checked.ok) return say({ state: 'tests', vide: true, command: check, output: checked.output, late: checked.late });
        return say({ state: 'rien', ...(checked ? { checked: true } : {}) });
      }
      if (work.conflict) return say({ state: 'conflit', files: work.conflict });
      let tests = null;
      if (test && !force) {
        const checked = await this.lent(project, n, async (dir) => {
          tests = await this.test(project, dir);
          return check && tests.ok && check !== tests.command ? this.runCommand(check, dir) : null;
        });
        // A first failure is just as blocking as a regression. Only an explicit override can accept it.
        if (!tests.ran && projectCommands(project.dir).some((c) => c.label === 'Tests')) {
          return say({ state: 'attente', why: 'La commande de tests du projet a disparu de la copie. Vérifie les changements avant de les ajouter.' });
        }
        if (!tests.ok) return say({ state: 'tests', command: tests.command, output: tests.output, late: tests.late });
        if (checked && !checked.ok) return say({ state: 'tests', command: check, output: checked.output, late: checked.late });
      }
      const said = tests?.ran ? { tests: 'ok', command: tests.command } : {};
      if (review && !force && !read) {
        read = await review(await this.changes(project, n), text) || {};
        if (read.remarks) return say({ state: 'relecture', by: read.by, remarks: read.remarks, ...said });
      }
      if (read?.by) said.relu = read.by;
      if (manual) return say({ state: 'a-valider', ...said });
      const landed = await v.serial(project, () => this.land(project, n, work, text, by));
      if (landed) return say({ state: 'ajoute', ...landed, ...said, install: landed.files.some((f) => /(^|\/)(package\.json|requirements\.txt|pyproject\.toml)$/.test(f)) });
    }
    return say({ state: 'attente', why: 'Le projet changeait pendant les tests : réessaie dans un moment.' });
  }

  refuse(project, n) {
    return this.versions.serial(project, async () => {
      const dir = dirOf(project.id, n);
      await this.git(dir, ['merge', '--abort']);
      await this.git(dir, ['reset', '-q', '--hard', BRANCH], 'refuser le travail');
      await this.git(dir, ['clean', '-q', '-fd']);
      return this.set(project, n, { state: 'refuse' });
    });
  }

  // An untouched copy follows the project (another agent's work was added).
  follow(project, n) {
    return this.versions.serial(project, async () => {
      const dir = dirOf(project.id, n);
      if (this.exists(project, n) && !(await this.touched(dir))) await this.git(dir, ['reset', '-q', '--hard', BRANCH]);
    });
  }

  // The agent is gone: its copy goes, unless it holds work nobody looked at.
  close(project, n, { force = false } = {}) {
    return this.versions.serial(project, async () => {
      const dir = dirOf(project.id, n);
      if (!this.exists(project, n)) return true;
      if (!force && await this.touched(dir)) return false;
      await removeDir(dir);
      if (this.exists(project, n)) return false;
      await this.versions.run(project, ['worktree', 'prune']);
      await this.versions.run(project, ['branch', '-q', '-D', branchOf(n)]);
      this.states.delete(`${project.id}/${n}`);
      return true;
    });
  }

  // The conversations of the copies that are gone go to the project's own.
  gather(project) {
    if (!root() || process.env.BRIQUE_FAKE_AGENT) return null;
    return this.versions.serial(project, async () => require('./conversations').rejoin(project, path.join(root(), String(project.id)), { keep: this.numbers(project) }));
  }

  numbers(project) {
    try { return fs.readdirSync(path.join(root(), project.id)).filter((f) => /^\d+$/.test(f) && this.exists(project, f)).map(Number).sort((a, b) => a - b); } catch { return []; }
  }

  // The project is deleted or taken off the list.
  async removeAll(projectId) {
    const dir = path.join(root(), String(projectId));
    if (!root() || !/^[a-z0-9-]+$/.test(String(projectId)) || !fs.existsSync(dir)) return;
    for (const n of fs.readdirSync(dir)) await removeDir(path.join(dir, n));
    await removeDir(dir);
  }
}

// What the agent is told when its work could not be added. null: nothing for it to do.
function askAgent(done) {
  if (done.state === 'conflit') {
    return `Brique : une autre IA (ou la personne) a changé les mêmes lignes que toi dans ${done.files.slice(0, 8).join(', ')}. Ouvre ces fichiers dans ton dossier, garde les deux intentions, enlève les marques <<<<<<< ======= >>>>>>>, puis arrête-toi : Brique assemble. Pas de commit.`;
  }
  if (done.state === 'relecture') {
    return `Brique : ${done.by} a relu ton travail avant qu’il entre dans le projet. Vérifie chaque remarque, corrige celles qui sont justes, ignore les autres, puis arrête-toi : Brique assemble. ${done.remarks.replace(/\s*\n\s*/g, ' / ')}`;
  }
  if (done.state === 'tests') {
    return `Brique : avec ton travail, \`${done.command}\` ${done.late ? 'ne se termine pas en 5 minutes' : 'échoue'}, alors il n’est pas encore dans le projet. Corrige la cause (pas le test, sauf s’il est faux), puis arrête-toi : Brique relance les tests. Fin de la sortie : ${done.output.slice(-1500).replace(/\s*\n\s*/g, ' / ')}`;
  }
  return null;
}

module.exports = { Espaces, dirOf, placeOf, askAgent, runCommand, cleanEnv, stopTree, removeDir, branchOf };
