// Also copied to .brique/hooks. Markdown stays authoritative. Old lines get a deterministic
// address on read. Only editing a line adds a stable address and metadata to the Markdown.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);
const marker = /<!--brique:({.*})-->\s*$/;
const visible = (s) => s.replace(marker, '').trim();
const kinds = ['info', 'decision', 'piege', 'bug'];
const list = (v) => Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
const tagsOf = (v) => [...new Set(list(v).map((t) => t.trim().toLowerCase().replace(/^#/, '')).filter(Boolean))];
const moduleOf = (s) => String(s || '').slice(0, 100).split('/').map((x) => x.trim()).filter(Boolean).join('/');
const fold = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function encode({ id, module, tags, kind, files, text, archived, label, pinned, favorite, trashed, stamps }) {
  const json = JSON.stringify({ id, module, tags, kind, files, label: label || undefined,
    pinned: pinned || undefined, favorite: favorite || undefined, trashed: trashed || undefined, stamps, archived: archived ? text : undefined })
    .replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  return (archived ? '' : '- ' + text + ' ') + '<!--brique:' + json + '-->';
}

function parse(from, raw, at) {
  const lines = raw.split('\n').map((s) => s.trim());
  const name = from.replace(/\.md$/i, '');
  const title = visible(lines.find((s) => s.startsWith('# ')) || '').slice(2) || name;
  const files = lines.filter((s) => /^\W*Fichiers?\s*:/i.test(s)).flatMap((s) => visible(s).replace(/^[^:]*:/, '').split(/[,;]/))
    .map((f) => f.replace(/\([^)]*\)?|[`*]/g, '').trim()).filter(Boolean);
  let kind = name === 'decisions' ? 'decision' : name === 'pieges' ? 'piege' : 'info';
  const seen = new Set();
  const out = [];
  lines.forEach((s, line) => {
    if (s.startsWith('## ')) kind = ({ '## Choix': 'decision', '## Pièges': 'piege', '## Bugs': 'bug' })[s] || 'info';
    const match = s.match(marker);
    let meta = {};
    if (match) {
      try { meta = JSON.parse(match[1]); } catch { /* a manually edited comment */ }
    }
    const archived = typeof meta.archived === 'string';
    const body = visible(s);
    if (!match && (!body || /^(?:[#>(]|<!--|\W*Fichiers?\s*:|Décisions importantes, une par ligne|À suivre dans tout le projet|Ce qui a fait perdre du temps, et la solution\.)/i.test(body))) return;
    const text = archived ? meta.archived : body.replace(/^[-*] /, '');
    const id = typeof meta.id === 'string' && /^[a-f0-9]{12}$/.test(meta.id) ? meta.id : hash(from + '\n' + text);
    if (seen.has(id)) return;
    seen.add(id);
    const label = typeof meta.label === 'string' ? meta.label.slice(0, 70) : '';
    const card = { from, at, line, text, id, archived, label, title, module: moduleOf(meta.module) || title,
      files: Array.isArray(meta.files) ? list(meta.files) : files, tags: tagsOf(meta.tags), kind: name.toLowerCase() === 'regles' ? 'regle' : kinds.includes(meta.kind) ? meta.kind : kind };
    card.pinned = meta.pinned === true;
    card.favorite = meta.favorite === true;
    card.trashed = archived && meta.trashed === true;
    if (Array.isArray(meta.stamps)) card.stamps = meta.stamps;
    card.revision = hash(JSON.stringify([from, s, card.module, card.files, card.kind]));
    out.push(card);
  });
  return out;
}

// Track only ordinary project files. A symlink, secret, directory or oversized file
// never becomes a source of content for a card. Stamps are not sent to agents.
const prints = new Map();
function stamp(dir, name) {
  const parts = name.split('/');
  if (parts.some((s) => !s || s.startsWith('.') || /[:\\\0]/.test(s) || /^(node_modules|credentials\.json|secrets\.json|.*\.(key|pem|pfx))$/i.test(s))) return null;
  let file = dir;
  try {
    let st;
    for (const part of parts) {
      file = path.join(file, part);
      st = fs.lstatSync(file);
      if (st.isSymbolicLink()) return null;
    }
    if (!st.isFile() || st.size > 2 * 1024 * 1024) return null;
    const key = [st.ino, st.size, st.mtimeMs, st.ctimeMs].join(':');
    if (prints.get(file)?.key !== key) {
      if (prints.size >= 2048) prints.clear();
      prints.set(file, { key, hash: hash(fs.readFileSync(file)) });
    }
    return prints.get(file).hash;
  } catch { return null; }
}

function verified(dir, card) {
  const stamps = card.files.map((file) => stamp(dir, file));
  return { ...card, stamps: stamps.some(Boolean) ? stamps : undefined };
}

function stale(dir, card) {
  return card.stamps ? card.files.filter((file, i) => card.stamps[i] && stamp(dir, file) !== card.stamps[i]) : [];
}

// A bounded, disposable FTS index. Never open a database supplied by a project. A short-lived
// CLI hook uses the same tokenizer and scorer directly (including on Node without SQLite).
let cache;
function snapshot(dir, load, words) {
  const folder = path.join(dir, 'memoire-ia');
  let names = [];
  try {
    names = fs.readdirSync(folder, { withFileTypes: true }).filter((f) => f.isFile() && /\.md$/i.test(f.name)
      && !/^(?:index|carte|plan)\.md$/i.test(f.name)).map((f) => f.name);
  } catch { /* new project */ }
  const sources = [...names.map((f) => path.join(folder, f)), ...['memoire-archive.md', 'historique.json', 'memoire-ecarts.json'].map((f) => path.join(dir, '.brique', f))];
  const stamp = JSON.stringify(sources.map((file) => {
    try { const s = fs.statSync(file); return [file, s.size, s.mtimeMs, s.ctimeMs, s.ino]; } catch { return [file]; }
  }));
  if (cache?.stamp === stamp) return cache;
  cache?.db?.close();
  cache = null;
  const items = load(names);
  const seenIn = new Map();
  for (const it of items) {
    it.words = words([it.from, it.title, it.label, it.module, ...it.tags, it.text, ...it.files].join(' '));
    for (const w of new Set(it.words)) seenIn.set(w, (seenIn.get(w) || 0) + 1);
  }
  cache = { stamp, items, seenIn };
  return cache;
}

function candidates(index, want) {
  if (path.basename(__dirname) === 'hooks' || !want.length || want.length > 64 || index.db === null) return index.items;
  try {
    if (!index.db) {
      const { DatabaseSync } = require('node:sqlite');
      const db = index.db = new DatabaseSync(':memory:');
      db.exec('CREATE VIRTUAL TABLE notes USING fts5(terms); BEGIN');
      const put = db.prepare('INSERT INTO notes(rowid, terms) VALUES (?, ?)');
      index.items.forEach((it, i) => put.run(i + 1, it.words.join(' ')));
      db.exec('COMMIT');
    }
    // Only normalized ASCII tokens, including stems and aliases, reach MATCH.
    return index.db.prepare('SELECT rowid FROM notes WHERE notes MATCH ? ORDER BY rowid')
      .all(want.map((w) => '"' + w + '"').join(' OR ')).map((r) => index.items[r.rowid - 1]);
  } catch {
    index.db?.close();
    index.db = null;
    return index.items;
  }
}

module.exports = { verified, stale, hash, marker, visible, kinds, tagsOf, moduleOf, fold, encode, parse, snapshot, candidates };
