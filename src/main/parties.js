// The parts of a project, for « Carte » and carte.md: a note with its files, else a folder; and which part uses which.
const path = require('path');

const MANY = 18;
const GENERAL = new Set(['decisions', 'regles', 'pieges', 'a-savoir']);
const covers = (zone, file) => file === zone || file.startsWith(`${zone}/`);

// [{ id, nom, said, fiche, zones, fichiers, rang, utilise: [id], par: [id] }], notes: memoire.js notes().
function parties(notes, { files, uses }) {
  const zones = notes.filter((n) => !GENERAL.has(n.name)).flatMap((n) => n.files.map((zone) => ({ zone, note: n }))).sort((a, b) => b.zone.length - a.zone.length);
  const parts = new Map();
  const of = new Map();
  const put = (id, file, make) => { if (!parts.has(id)) parts.set(id, { id, nom: id, said: '', fiche: null, zones: [], fichiers: [], ...make }); parts.get(id).fichiers.push(file); of.set(file, id); };
  const rest = [];
  for (const file of files) {
    const hit = zones.find((z) => covers(z.zone, file));
    if (hit) put(`fiche:${hit.note.name}`, file, { nom: hit.note.title, said: hit.note.said, fiche: hit.note.name, zones: hit.note.files }); else rest.push(file);
  }
  const folders = (depth) => {
    const out = new Map();
    for (const f of rest) { const at = path.posix.dirname(f).split('/').slice(0, depth).join('/'); out.set(at, [...(out.get(at) || []), f]); }
    return out;
  };
  let groups = folders(2);
  if (parts.size + groups.size > MANY) groups = folders(1);
  const kept = [...groups].sort((a, b) => b[1].length - a[1].length);
  const room = Math.max(3, MANY - parts.size);
  kept.forEach(([at, list], i) => {
    const more = kept.length > room && i >= room - 1;
    const id = more ? 'dossier:*' : `dossier:${at}`;
    for (const f of list) put(id, f, { nom: more ? 'Autres dossiers' : at === '.' ? 'À la racine' : at, zones: more || at === '.' ? [] : [at] });
  });
  const list = [...parts.values()].map((p) => ({ ...p, utilise: new Set(), par: new Set() }));
  const byId = new Map(list.map((p) => [p.id, p]));
  for (const [from, to] of uses) {
    for (const f of to) {
      const [a, b] = [of.get(from), of.get(f)];
      if (a && b && a !== b) { byId.get(a).utilise.add(b); byId.get(b).par.add(a); }
    }
  }
  const deep = levels(files, uses);
  return list.map((p) => ({ ...p, rang: Math.round(p.fichiers.reduce((n, f) => n + deep.get(f), 0) / p.fichiers.length), utilise: [...p.utilise], par: [...p.par] }));
}

// How far each file is from what starts the project: 0 for what nothing uses. A loop is cut where it closes.
function levels(files, uses) {
  const state = new Map();
  const order = [];
  const cut = new Set();
  for (const root of files) {
    if (state.has(root)) continue;
    const stack = [[root, 0]];
    state.set(root, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const to = (uses.get(top[0]) || [])[top[1]++];
      if (to === undefined) { state.set(top[0], 2); order.push(top[0]); stack.pop(); } else if (state.get(to) === 1) cut.add(`${top[0]}\0${to}`);
      else if (!state.has(to)) { state.set(to, 1); stack.push([to, 0]); }
    }
  }
  const deep = new Map(files.map((f) => [f, 0]));
  for (const f of order.reverse()) for (const to of uses.get(f) || []) if (!cut.has(`${f}\0${to}`)) deep.set(to, Math.max(deep.get(to), deep.get(f) + 1));
  return deep;
}

// The same for the AIs, one line each.
function lignes(list) {
  const name = new Map(list.map((p) => [p.id, p.nom]));
  return list.map((p) => `- ${p.nom}${p.fiche ? ` (${p.fiche}.md : ${p.zones.slice(0, 5).join(', ')})` : ''}, ${p.fichiers.length} fichier${p.fichiers.length > 1 ? 's' : ''}${p.utilise.length ? `. Utilise : ${p.utilise.map((id) => name.get(id)).join(', ')}` : ''}`);
}

module.exports = { parties, lignes };
