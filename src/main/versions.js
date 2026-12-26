// « Versions »: the history of a project's code, with Git, without the person having to know Git.
// Kept: the project's files, minus what its .gitignore and EXCLUDE leave out (dependencies, keys, Brique's own files).
// The repository hides in <project>/.brique/versions: the person's own .git, if any, is never touched.
//  * save        a version after each agent task, at each publish, every 15 min of edits, or on demand;
//  * list        the versions, newest first, the published ones marked;
//  * restore     the files of an older version put back as a new version (nothing is ever lost);
//  * undo        what one agent's last request changed taken back, the others' later work kept (and put back again);
//  * publish     a published version gets its number (tag publie-N);
//  * correctif   « Corriger la version en ligne » : the files go back to a published version on their own line
//                (correctif-N), the fix is made and published, then « Terminer » brings the newest work back and adds
//                the fix to it (Git merge; when both changed the same lines, the main agent is asked to carry it).
// Every Git call for one game waits for the previous one (one index, one lock).
const fs = require('fs');
const path = require('path');
const memory = require('./memoire-versions');
const { execFile } = require('child_process');

const BRANCH = 'principal';
const EXCLUDE = [
  // No « / » at the end: in an agent's copy they are links (espaces.js).
  '.brique', '/.claude', '/.agents/skills/brique-*', '/.codex', '/.gemini', '/.agents/mcp_config.json', '/.agents/rules/brique.md', '/opencode.json', '/brique.json', '/brique.json.bak', '/equipe/demandes', '/equipe/rapports', '/pieces-jointes', '/memoire-ia',
  'node_modules', '.venv', 'venv', '__pycache__/', '.next/', '.cache/', 'coverage/', 'dist/', '*.log',
  '.env', '.env.*', '!.env.example', '*.pem', '*.key', '*.p12', '*.pfx', 'id_rsa*', 'id_ed25519*', 'secrets.json', 'credentials.json', '',
].join('\n');
const NOW = 'Modifications en cours'; // what was there before another work arrives
const GIT_MS = 60000;
const MAX_DIFF = 60000;

// Who made a version, at the end of its message: « Brique-IA: <agent slot> <task> » for an agent's work, « annule » when
// it was taken back, « remet » when it was put back.
const SIGNED = /^Brique-(IA|annule|remet): (\S+) (\S+)$/m;

const gitDirOf = (project) => path.join(project.dir, '.brique', 'versions');
const stateFile = (project) => path.join(gitDirOf(project), 'brique-etat.json');

function readState(project) {
  try { return JSON.parse(fs.readFileSync(stateFile(project), 'utf8')); } catch { return { mode: 'normal' }; }
}

// « publie-3 » -> 3. A version published twice without change carries both numbers: the highest shows.
const publishedNumbers = (tags) => (tags || []).map((t) => /^publie-(\d+)$/.exec(t)).filter(Boolean).map((m) => Number(m[1])).sort((a, b) => b - a);

class Versions {
  constructor({ git = 'git', log = null, now = Date.now } = {}) {
    this.git = git;
    this.log = log;
    this.now = now;
    this.chains = new Map(); // project id -> last Git job
    this.checked = null; // Promise<boolean>: is Git there
    this.working = () => null; // main.js: the agent working right in the project now, { by: '<slot> <task>', name }
  }

  available() {
    if (!this.checked) {
      this.checked = new Promise((resolve) => {
        execFile(this.git, ['--version'], { windowsHide: true, timeout: 10000 }, (err, out) => resolve(!err && /git version/.test(String(out))));
      });
    }
    return this.checked;
  }

  // One Git command in a game; never throws: { code, out, err }.
  run(project, args, { timeout = GIT_MS, dir = null } = {}) {
    const gitDir = gitDirOf(project);
    // A Git killed by the timeout can leave its lock behind, and every later save would fail. The commands of a game
    // run one at a time (serial) and last a minute at most: a lock older than 2 minutes is a leftover.
    try {
      const lock = path.join(gitDir, 'index.lock');
      if (Date.now() - fs.statSync(lock).mtimeMs > 2 * 60 * 1000) fs.rmSync(lock, { force: true });
    } catch { /* no lock */ }
    const base = [
      // dir: an agent's own copy (espaces.js), which knows its repository by itself.
      ...(dir ? [] : ['--git-dir', gitDir, '--work-tree', project.dir]),
      // The same everywhere, whatever the person's own Git settings say.
      '-c', 'core.autocrlf=false', '-c', 'core.quotepath=false', '-c', 'core.longpaths=true',
      '-c', 'user.name=Brique', '-c', 'user.email=brique@brique.local',
      '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', '-c', `core.hooksPath=${path.join(gitDir, 'aucun-crochet')}`,
      '-c', 'merge.conflictstyle=merge', '-c', 'advice.detachedHead=false',
    ];
    return new Promise((resolve) => {
      execFile(this.git, [...base, ...args], {
        cwd: dir || project.dir, windowsHide: true, timeout, maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' },
      }, (err, stdout, stderr) => {
        resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: String(stdout || ''), err: String(stderr || err?.message || '') });
      });
    });
  }

  // The jobs of one game, one after the other.
  serial(project, job) {
    const before = this.chains.get(project.id) || Promise.resolve();
    const next = before.catch(() => {}).then(job);
    this.chains.set(project.id, next.catch(() => {}));
    return next;
  }

  async must(project, args, what) {
    const r = await this.run(project, args);
    if (r.code !== 0) throw new Error(`Versions : ${what} impossible (${(r.err || r.out).trim().split('\n').pop()}).`);
    return r.out;
  }

  // The repository, made the first time with a first version of what is there (named `first`: the save that made it
  // keeps its own name). Brique makes it when a game opens, so later versions are what each task changed.
  async ensure(project, first = 'Début de l’historique des versions') {
    if (!(await this.available())) throw new Error('Git n’est pas installé sur ce PC : ouvre « Bien démarrer » (accueil) pour l’installer.');
    const gitDir = gitDirOf(project);
    if (fs.existsSync(path.join(gitDir, 'HEAD'))) {
      // A file older Briques kept in the history.
      if (this.exclude(gitDir)) await this.run(project, ['rm', '-q', '--cached', '--ignore-unmatch', 'brique.json.bak']);
      return false;
    }
    fs.mkdirSync(gitDir, { recursive: true });
    await this.must(project, ['init', '-q', '-b', BRANCH], 'créer l’historique');
    this.exclude(gitDir);
    await this.must(project, ['add', '-A'], 'préparer la première version');
    await this.must(project, ['commit', '-q', '--allow-empty', '-m', first], 'enregistrer la première version');
    await this.snapshot(project);
    return true;
  }

  async snapshot(project, hash, files) {
    const id = hash || (await this.must(project, ['rev-parse', 'HEAD'], 'lire la version')).trim();
    memory.capture(project.dir, id, files);
    return id;
  }

  exclude(gitDir) {
    const write = (name, text) => {
      const file = path.join(gitDir, 'info', name);
      try { if (fs.readFileSync(file, 'utf8') === text) return false; } catch { /* first time */ }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      return true;
    };
    fs.mkdirSync(path.join(gitDir, 'aucun-crochet'), { recursive: true });
    const changed = write('exclude', EXCLUDE);
    // The files byte for byte, whatever the project's .gitattributes says (line endings, Git LFS).
    write('attributes', '* -text -filter -ident -working-tree-encoding\n');
    return changed;
  }

  // Made when a game opens (main.js), quietly: the history starts before the first task.
  open(project) {
    return this.serial(project, () => this.ensure(project)).catch(() => false);
  }

  // A version of what changed since the last one. null when nothing changed. by: the agent that did it (SIGNED).
  save(project, message, by) {
    return this.serial(project, () => this.saveNow(project, message, by, true));
  }

  async saveNow(project, message, by = undefined, includeMemory = false) {
    const now = by === undefined ? this.working(project) : null;
    if (now) by = now.by;
    const text = String((now && message === NOW ? `${now.name} (en cours)` : message) || 'Version').replace(/\s+/g, ' ').trim().slice(0, 200) || 'Version';
    if (await this.ensure(project, text)) return { hash: (await this.must(project, ['rev-parse', 'HEAD'], 'lire la version')).trim(), message: text };
    await this.must(project, ['add', '-A'], 'préparer la version');
    const changed = await this.run(project, ['diff', '--cached', '--quiet']);
    if (changed.code > 1) throw new Error('Impossible de comparer les fichiers de la version.');
    const onlyMemory = changed.code === 0;
    if (onlyMemory && !includeMemory) return null;
    const files = memory.collect(project.dir);
    if (onlyMemory) {
      const head = (await this.must(project, ['rev-parse', 'HEAD'], 'lire la version')).trim();
      const last = memory.manifest(project.dir, head);
      if (!files.size && !fs.existsSync(last)) return null;
      if (fs.existsSync(last)) {
        let previous;
        try { previous = memory.read(project.dir, head); } catch { /* make a fresh, usable snapshot */ }
        if (previous && memory.fingerprint(previous) === memory.fingerprint(files)) return null;
      }
    }
    await this.must(project, ['commit', '-q', '--allow-empty', '-m', text, ...(by && !onlyMemory ? ['-m', `Brique-IA: ${by}`] : [])], 'enregistrer la version');
    return { hash: await this.snapshot(project, null, files), message: text };
  }

  // Newest first: { hash, at, message, tags, published, files, plus, minus, current }.
  list(project, limit = 40) {
    return this.serial(project, async () => {
      if (!fs.existsSync(path.join(gitDirOf(project), 'HEAD'))) return { versions: [], state: readState(project) };
      const out = await this.must(project, ['log', '--exclude=refs/heads/espace-*', '--single-worktree', '--all', '--date-order', `-n${Math.max(1, Math.min(200, limit))}`, '--format=%x1e%H%x1f%ct%x1f%s%x1f%D%x1f%(trailers:key=Brique-IA,valueonly,separator=%x20)', '--shortstat'], 'lire les versions');
      const head = (await this.run(project, ['rev-parse', 'HEAD'])).out.trim();
      const versions = out.split('\x1e').filter((c) => c.trim()).map((chunk) => {
        const [first, ...rest] = chunk.split('\n');
        const [hash, ct, message, refs, by] = first.split('\x1f');
        const tags = String(refs || '').split(',').map((r) => r.trim()).filter((r) => r.startsWith('tag: ')).map((r) => r.slice(5));
        const stat = rest.join(' ');
        const num = (re) => Number((re.exec(stat) || [])[1] || 0);
        return {
          hash, memory: fs.existsSync(memory.manifest(project.dir, hash)), at: Number(ct) * 1000, message, tags, published: publishedNumbers(tags)[0] ?? null, publishedAll: publishedNumbers(tags),
          files: num(/(\d+) files? changed/), plus: num(/(\d+) insertions?/), minus: num(/(\d+) deletions?/),
          by: by || null, // the agent and its task: « slot task »
          current: hash === head, line: /correctif-/.test(refs || '') ? 'correctif' : 'principal',
        };
      });
      return { versions, state: readState(project) };
    });
  }

  files(project, hash) {
    return this.serial(project, async () => (await this.run(project, ['show', '--format=', '--name-only', '-z', hash])).out.split('\0').map((f) => f.trim()).filter(Boolean));
  }

  // What a version changed: the list of files and the lines (cut when long).
  changes(project, hash) {
    return this.serial(project, async () => {
      if (!/^[0-9a-f]{7,40}$/.test(String(hash))) throw new Error('Version inconnue.');
      const stat = await this.must(project, ['show', '--format=', '--stat=120', hash], 'lire la version');
      const patch = (await this.must(project, ['show', '--format=', hash], 'lire la version')).slice(0, MAX_DIFF);
      return { stat: stat.trim(), patch };
    });
  }

  // The version of just before that moment, and the files that changed since: null when nothing did.
  before(project, at) {
    return this.serial(project, async () => {
      if (!fs.existsSync(path.join(gitDirOf(project), 'HEAD')) || readState(project).mode === 'correctif') return null;
      await this.saveNow(project, NOW);
      const out = await this.must(project, ['log', '--first-parent', '-n500', '--format=%x1e%P%x1f%ct%x1f%(trailers:key=Brique-IA,valueonly,separator=%x20)'], 'lire les versions');
      let hash = null;
      for (const chunk of out.split('\x1e').slice(1)) {
        const [parents, ct, by] = chunk.trim().split('\x1f');
        // An AI's work counts from when it was asked (task-log.js taskId).
        const asked = parseInt(/^\S+ ([0-9a-z]+)(-\S*)?$/.exec(by || '')?.[1], 36);
        if (parents && (asked > 1.5e12 ? asked : Number(ct) * 1000) >= at - 4000) hash = parents.split(' ')[0];
      }
      if (!hash) return null;
      const list = (await this.must(project, ['diff', '--name-status', '--no-renames', '-z', 'HEAD', hash], 'comparer les versions')).split('\0');
      const files = [];
      for (let i = 0; i + 1 < list.length; i += 2) files.push({ change: list[i].trim()[0], file: list[i + 1] });
      return files.length ? { hash, files } : null;
    });
  }

  // The files as they were in that version, as a new version (the newer ones stay in the history).
  restore(project, hash, label = '', scope = 'code') {
    return this.serial(project, async () => {
      if (!/^[0-9a-f]{7,40}$/.test(String(hash)) || !['code', 'memory', 'both'].includes(scope)) throw new Error('Version inconnue.');
      if (readState(project).mode === 'correctif') throw new Error('Termine d’abord le correctif en cours.');
      const id = (await this.must(project, ['rev-parse', '--verify', hash + '^{commit}'], 'lire la version')).trim();
      const target = scope === 'code' ? null : memory.read(project.dir, id);
      await this.saveNow(project, 'Avant le retour à une ancienne version', null, true);
      const old = (await this.must(project, ['rev-parse', 'HEAD'], 'lire la version')).trim();
      const before = target && memory.read(project.dir, old);
      if (scope !== 'memory') await this.must(project, ['read-tree', '-u', '--reset', id], 'remettre cette version');
      if (target) {
        try { memory.apply(project.dir, before, target); }
        catch (error) {
          if (scope === 'both') await this.must(project, ['read-tree', '-u', '--reset', old], 'rétablir le code');
          throw error;
        }
      }
      const what = { memory: 'Mémoire restaurée', code: 'Retour à la version', both: 'Code et mémoire restaurés' }[scope];
      const done = await this.saveNow(project, `${what} : ${label || hash.slice(0, 7)}`, null, true);
      return done || { hash: null, message: 'Rien n’a changé : c’était déjà cette version.' };
    });
  }

  // The last thing done with an agent's work: { does ('annule' or 'remet', what can be done now), hash, message, at,
  // commits (newest first), task }. null when none is known.
  async lastWork(project, slot) {
    if (!slot || !fs.existsSync(path.join(gitDirOf(project), 'HEAD'))) return null;
    const out = await this.must(project, ['log', '--no-merges', '-n500', '--format=%x1e%H%x1f%P%x1f%ct%x1f%s%x1f%b', BRANCH], 'lire les versions');
    const mine = out.split('\x1e').map((chunk) => {
      const [hash, parent, ct, message, body] = chunk.split('\x1f');
      const [, kind, who, task] = SIGNED.exec(body || '') || [];
      return who === slot && parent ? { hash, memory: fs.existsSync(memory.manifest(project.dir, hash)), at: Number(ct) * 1000, message, kind, task } : null;
    }).filter(Boolean);
    if (!mine.length) return null;
    const [last] = mine;
    // One request may have made several versions (another agent's work arrived meanwhile).
    const commits = last.kind === 'IA' ? mine.filter((c) => c.kind === 'IA' && c.task === last.task) : [last];
    return { ...last, does: last.kind === 'annule' ? 'remet' : 'annule', message: last.message.replace(/^(Annulé|Remis) : | \(en cours\)$/g, ''), commits: commits.map((c) => c.hash) };
  }

  // The project without these versions, made in Git's memory: { tree, files } or { conflict: files }.
  async without(project, commits) {
    let tree = 'HEAD^{tree}';
    const make = async (from, ...parent) => (await this.must(project, ['commit-tree', from, ...parent.flatMap((p) => ['-p', p]), '-m', 'annuler'], 'annuler')).trim();
    for (const c of commits) {
      const base = await make(`${c}^{tree}`);
      const done = await this.run(project, ['merge-tree', '--write-tree', '--name-only', '--no-messages', await make(tree, base), await make(`${c}^^{tree}`, base)]);
      const [made, ...files] = done.out.split('\n').filter(Boolean);
      if (done.code === 1) return { conflict: [...new Set(files)] };
      if (done.code !== 0) throw new Error('Annuler demande une version récente de Git (2.38 ou plus) : mets Git à jour.');
      tree = made;
    }
    const files = (await this.must(project, ['diff', '--name-status', '--no-renames', 'HEAD', tree], 'comparer')).split('\n').filter(Boolean)
      .map((l) => { const [change, file] = l.split('\t'); return { file, change }; });
    return { tree, files };
  }

  // What « Annuler son dernier travail » would do: { does, hash, message, at, files } or { …, conflict }. null: nothing.
  undoPlan(project, slot) {
    return this.serial(project, async () => {
      const work = readState(project).mode === 'correctif' ? null : await this.lastWork(project, slot);
      if (!work) return null;
      const { does, hash, message, at } = work;
      const { files = [], conflict = null } = await this.without(project, work.commits);
      return { does, hash, message, at, files, conflict };
    });
  }

  // hash: the version the person said yes to. Same lines changed since: { conflict }, and nothing moves.
  undo(project, slot, hash) {
    return this.serial(project, async () => {
      if (readState(project).mode === 'correctif') throw new Error('Termine d’abord le correctif en cours.');
      await this.saveNow(project, NOW);
      const work = await this.lastWork(project, slot);
      if (work?.hash !== hash) throw new Error('Cette IA a changé autre chose entre-temps : recommence.');
      const { tree, files, conflict } = await this.without(project, work.commits);
      if (conflict) return { conflict };
      if (files.length) {
        const title = `${work.does === 'annule' ? 'Annulé' : 'Remis'} : ${work.message}`;
        const commit = (await this.must(project, ['commit-tree', tree, '-p', 'HEAD', '-m', title, '-m', `Brique-${work.does}: ${slot} ${work.task}`], 'annuler')).trim();
        await this.must(project, ['merge', '-q', '--ff-only', commit], 'annuler');
        await this.snapshot(project, commit);
      }
      return { does: work.does, message: work.message, files: files.map((f) => f.file) };
    });
  }

  // A published version: saved, then numbered (publie-N). In a correctif, it says which version it fixes.
  publish(project) {
    return this.serial(project, async () => {
      await this.ensure(project);
      const state = readState(project);
      const tags = (await this.must(project, ['tag', '--list', 'publie-*'], 'lire les versions publiées')).split('\n').map((t) => t.trim()).filter(Boolean);
      const n = Math.max(0, ...tags.map((t) => Number(t.slice(7)) || 0)) + 1;
      const label = state.mode === 'correctif' ? `Version publiée ${n} (correctif de la version ${state.n})` : `Version publiée ${n}`;
      await this.saveNow(project, label, null, true);
      await this.must(project, ['tag', '-a', `publie-${n}`, '-m', `${label}, le ${new Date(this.now()).toLocaleString('fr-FR')}`], 'numéroter la version');
      return { n, label };
    });
  }

  state(project) { return readState(project); }

  // « Corriger la version en ligne » : the work goes aside (a version), the files become published version n.
  startFix(project, n) {
    return this.serial(project, async () => {
      const state = readState(project);
      if (state.mode === 'correctif') throw new Error(`Un correctif de la version ${state.n} est déjà en cours.`);
      const tag = `publie-${Number(n)}`;
      if ((await this.run(project, ['rev-parse', '-q', '--verify', `refs/tags/${tag}`])).code !== 0) throw new Error(`La version publiée ${n} n’existe pas.`);
      await this.saveNow(project, `Travail en cours, mis de côté pour corriger la version publiée ${n}`);
      const branch = `correctif-${n}`;
      const exists = (await this.run(project, ['rev-parse', '-q', '--verify', `refs/heads/${branch}`])).code === 0;
      await this.must(project, exists ? ['checkout', '-q', branch] : ['checkout', '-q', '-b', branch, tag], 'revenir à la version publiée');
      const next = { mode: 'correctif', n: Number(n), branch, tag, since: this.now() };
      fs.writeFileSync(stateFile(project), JSON.stringify(next));
      return next;
    });
  }

  // « Terminer le correctif » : the fix saved, the newest work back, and the fix added to it. merged: false when the
  // same lines changed on both sides: nothing is mixed, the work is back as it was, and `patch` is the fix for the agent.
  finishFix(project) {
    return this.serial(project, async () => {
      const state = readState(project);
      if (state.mode !== 'correctif') throw new Error('Aucun correctif en cours.');
      await this.saveNow(project, `Correctif de la version publiée ${state.n}`);
      const patch = (await this.run(project, ['diff', state.tag, state.branch])).out.slice(0, MAX_DIFF);
      await this.must(project, ['checkout', '-q', BRANCH], 'revenir au travail en cours');
      // The fix ends only once it is added, or handed to the agent (same lines): a refused merge stays a fix to finish.
      const ended = (done) => { fs.writeFileSync(stateFile(project), JSON.stringify({ mode: 'normal' })); return done; };
      if (!patch.trim()) return ended({ merged: true, empty: true, n: state.n, patch: '' });
      // Tried in Git's memory first (git 2.38+, exit 1 = the same lines changed): a conflict never writes its marks in
      // the person's files.
      const trial = await this.run(project, ['merge-tree', '--write-tree', '--no-messages', BRANCH, state.branch]);
      if (trial.code === 1) return ended({ merged: false, n: state.n, patch });
      const merge = await this.run(project, ['merge', '--no-ff', '--no-edit', '-m', `Correctif de la version ${state.n} ajouté au travail en cours`, state.branch]);
      if (merge.code === 0) { await this.snapshot(project); return ended({ merged: true, n: state.n, patch }); }
      await this.run(project, ['merge', '--abort']);
      // Not the same lines (a lock, a file in use): said as it is, the fix stays on its branch, still to finish.
      if (!/CONFLICT|conflict/.test(`${merge.out || ''}${merge.err || ''}`)) {
        throw new Error(`Le correctif n’a pas pu être ajouté au travail en cours (${String(merge.err || merge.out || 'Git a refusé').trim().split('\n')[0].slice(0, 160)}). Réessaie dans un moment.`);
      }
      return ended({ merged: false, n: state.n, patch });
    });
  }
}

// The request for the main agent when the fix could not be added by itself (same lines changed on both sides).
function portRequest(n, patch) {
  return [
    `Brique : la personne a corrigé la version publiée ${n} du projet. Le travail en cours a changé les mêmes lignes,`,
    'alors le correctif n’a pas pu être ajouté tout seul. Reporte-le à la main (même intention, adapté au code actuel),',
    'puis lance les tests. Voici ce que le correctif a changé :',
    '```diff',
    patch.trim(),
    '```',
  ].join('\n');
}

module.exports = { Versions, portRequest, EXCLUDE, BRANCH, gitDirOf };
