// Memory belongs to the project, never to the user's Git index or an agent's worktree.
// A manifest per internal commit points to immutable contents, shared across versions.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { withLock } = require('./agent-hook');

const archive = '.brique/memoire-archive.md';
const periods = '.brique/memoire-ecarts.json';
const settings = '.brique/rappel.json';
const digest = (data) => crypto.createHash('sha256').update(data).digest('hex');
const store = (dir) => path.join(dir, '.brique', 'versions', 'memoires');
const note = (s) => /^[^/\\:\0]+\.md$/i.test(s) && !/^(?:index|carte)\.md$/i.test(s);
const allowed = (name) => name === archive || name === settings || name === periods || (name.startsWith('memoire-ia/') && note(name.slice(11)));
const invalid = () => new Error('Sauvegarde de mémoire absente ou endommagée. Tu peux restaurer le code seul.');

function safe(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) throw new Error('Lien non pris en charge dans la mémoire : ' + path.basename(file));
  return stat;
}
function write(file, data) {
  const tmp = file + '.' + crypto.randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, data, { flag: 'wx' });
    fs.renameSync(tmp, file);
  } finally { fs.rmSync(tmp, { force: true }); }
}

function manifest(dir, hash) {
  if (!/^[0-9a-f]{40}$/.test(hash)) throw invalid();
  return path.join(store(dir), hash + '.json');
}

function check(dir) {
  for (const folder of ['.brique', '.brique/versions', '.brique/versions/memoires', 'memoire-ia']) safe(path.join(dir, folder));
}

function collect(dir) {
  check(dir);
  const root = path.join(dir, 'memoire-ia');
  const names = fs.existsSync(root) ? fs.readdirSync(root).filter(note).sort().map((n) => 'memoire-ia/' + n) : [];
  const files = new Map();
  for (const name of [...names, archive, settings, periods]) {
    const file = path.join(dir, name);
    if (safe(file)?.isFile()) files.set(name, fs.readFileSync(file));
  }
  return files;
}
const entries = (files) => [...files].map(([name, data]) => [name, digest(data)]);
const fingerprint = (files) => digest(JSON.stringify(entries(files)));

function capture(dir, hash, files = collect(dir)) {
  const file = manifest(dir, hash);
  if (safe(file)) return;
  fs.mkdirSync(store(dir), { recursive: true });
  const list = entries(files);
  for (const [name, id] of list) {
    const blob = path.join(store(dir), id);
    if (!safe(blob) || digest(fs.readFileSync(blob)) !== id) write(blob, files.get(name));
  }
  const at = Date.now();
  write(file, JSON.stringify({ hash, list, at, checksum: digest(JSON.stringify([hash, at, list])) }));
}

function read(dir, hash) {
  check(dir);
  const file = manifest(dir, hash);
  if (!safe(file)) throw invalid();
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw invalid(); }
  if (data?.hash !== hash || !Array.isArray(data.list) || !Number.isSafeInteger(data.at) || data.checksum !== digest(JSON.stringify([hash, data.at, data.list]))) throw invalid();
  const files = new Map();
  for (const pair of data.list) {
    if (!Array.isArray(pair)) throw invalid();
    const [name, id] = pair;
    if (typeof name !== 'string' || !allowed(name) || files.has(name) || typeof id !== 'string' || !/^[0-9a-f]{64}$/.test(id)) throw invalid();
    const blob = path.join(store(dir), id);
    if (!safe(blob)?.isFile()) throw invalid();
    const bytes = fs.readFileSync(blob);
    if (digest(bytes) !== id) throw invalid();
    files.set(name, bytes);
  }
  files.savedAt = data.at;
  return files;
}

// Keep the full activity log. Only the memory view skips tasks from the abandoned
// interval, including after a second restore on the same timeline.
function timeline(dir, target) {
  const history = path.join(dir, '.brique', 'historique.json');
  if (!safe(history)?.isFile()) return;
  const now = Date.now();
  const tasks = JSON.parse(fs.readFileSync(history, 'utf8'));
  if (!Array.isArray(tasks) || !tasks.some((t) => t?.status === 'done' && (t.end || t.at) > target.savedAt)) return;
  const gaps = target.has(periods) ? JSON.parse(target.get(periods).toString()) : [];
  gaps.push([target.savedAt, now]);
  target.set(periods, Buffer.from(JSON.stringify(gaps)));
}

function apply(dir, before, target) {
  const done = withLock(path.join(dir, '.brique', 'memoire.lock'), () => {
    if (fingerprint(collect(dir)) !== fingerprint(before)) throw new Error('La mémoire a changé pendant le retour. Recommence.');
    fs.mkdirSync(path.join(dir, 'memoire-ia'), { recursive: true });
    timeline(dir, target);
    const changed = [];
    const put = (name, bytes) => {
      const file = path.join(dir, name);
      if (bytes) write(file, bytes);
      else fs.unlinkSync(file);
    };
    try {
      for (const name of new Set([...target.keys(), ...before.keys()])) {
        if (before.has(name) && target.get(name)?.equals(before.get(name))) continue;
        put(name, target.get(name));
        changed.push(name);
      }
    } catch (error) {
      for (const name of changed.reverse()) put(name, before.get(name));
      throw error;
    }
    return true;
  });
  if (!done) throw new Error('Mémoire occupée. Réessaie dans un instant.');
}

module.exports = { collect, capture, read, apply, fingerprint, manifest };
