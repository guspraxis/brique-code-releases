// « Fichiers »: the project's files, read, searched and changed by the person. Nothing outside its folder.
const fs = require('fs');
const path = require('path');

const MAX_READ = 1024 * 1024;
const HIDDEN = new Set(['.git', '.brique', 'node_modules', '.venv', 'venv', '__pycache__', '.next', '.cache']);

// The real place of a file, links followed: refused outside the project.
function place(dir, rel) {
  const root = fs.realpathSync(dir);
  const wanted = path.resolve(root, String(rel || '.'));
  // Not there yet: from the nearest folder that is.
  let there = wanted;
  while (!fs.existsSync(there) && path.dirname(there) !== there) there = path.dirname(there);
  const real = path.join(fs.realpathSync(there), path.relative(there, wanted));
  const inside = path.relative(root, real);
  if (inside.startsWith('..') || path.isAbsolute(inside)) throw new Error('Ce fichier n’est pas dans le projet.');
  if (/^(\.git|\.brique)(\/|\\|$)/i.test(inside)) throw new Error('Ce dossier est réservé à Git et à Brique.');
  return real;
}

function list(dir, rel = '') {
  return fs.readdirSync(place(dir, rel), { withFileTypes: true })
    .filter((e) => !HIDDEN.has(e.name) && !/^brique\.json/.test(e.name) && !e.isSymbolicLink())
    .map((e) => ({ name: e.name, path: rel ? `${rel}/${e.name}` : e.name, folder: e.isDirectory() }))
    .sort((a, b) => b.folder - a.folder || a.name.localeCompare(b.name, 'fr', { numeric: true })).slice(0, 2000);
}

function read(dir, rel) {
  const file = place(dir, rel);
  const st = fs.statSync(file);
  if (!st.isFile()) throw new Error('Ce n’est pas un fichier.');
  if (st.size > MAX_READ) return { text: null, why: 'Trop gros pour être ouvert ici.' };
  const data = fs.readFileSync(file);
  if (data.includes(0)) return { text: null, why: 'Ce n’est pas du texte.' };
  return { text: data.toString('utf8'), at: st.mtimeMs };
}

// at: when it was read. Changed since (an AI wrote in it): refused, nothing is lost.
function write(dir, rel, text, at) {
  const file = place(dir, rel);
  if (at == null) fs.writeFileSync(file, String(text), { flag: 'wx' });
  else {
    if (fs.statSync(file).mtimeMs !== at) throw new Error('Ce fichier a changé entre-temps (une IA a écrit dedans). Rouvre-le avant de le modifier.');
    fs.writeFileSync(file, String(text));
  }
  return { at: fs.statSync(file).mtimeMs };
}

// Names, then lines, that hold these words.
function search(dir, words) {
  const wanted = String(words || '').trim().toLowerCase();
  if (wanted.length < 2) return [];
  const names = [];
  const lines = [];
  const end = Date.now() + 3000;
  const walk = (rel) => {
    for (const e of list(dir, rel)) {
      if (Date.now() > end || lines.length >= 200) return;
      if (e.folder) { walk(e.path); continue; }
      if (e.path.toLowerCase().includes(wanted) && names.length < 50) names.push({ path: e.path });
      if (/\.(lock|map|min\.\w+)$|package-lock\.json$/.test(e.name)) continue;
      let text = null;
      try { ({ text } = read(dir, e.path)); } catch { continue; }
      if (!text || !text.toLowerCase().includes(wanted)) continue;
      text.split('\n').some((l, i) => {
        if (l.toLowerCase().includes(wanted)) lines.push({ path: e.path, line: i + 1, text: l.trim().slice(0, 200) });
        return lines.length >= 200;
      });
    }
  };
  walk('');
  return [...names, ...lines];
}

// The paths of the project's files, for « @ » in a request. The files near the top first in a big project.
function names(dir, max = 20000) {
  const end = Date.now() + 1500;
  const out = [];
  const todo = [''];
  while (todo.length && out.length < max && Date.now() < end) {
    let found = [];
    try { found = list(dir, todo.shift()); } catch { continue; }
    for (const e of found) (e.folder ? todo : out).push(e.path);
  }
  return out;
}

module.exports = { names, list, read, write, search, place };
