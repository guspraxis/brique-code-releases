// Searching the project's memory: the lines of memoire-ia/, their archive and what was done (.brique/historique.json).
// Also copied next to the project's hook (.brique/hooks/souvenirs.js), so nothing here but Node itself.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const DIR = 'memoire-ia';
const RULES = 'regles';
const SKIP = new Set(['index', 'carte', 'plan']);
const TASKS = 1500;
const STOP = new Set(('les des une dans pour avec sur que qui quoi est sont pas plus par tout tous toute toutes mais donc comme aussi fait faire fais faut '
  + 'cette ces ses son sa mes mon mets met mettre veux peux peut dois doit etre avoir quand alors encore juste bien tres trop ajoute ajouter change changer '
  + 'modifie modifier corrige corriger the and for with this that from marche truc chose moi toi lui elle ils elles nous vous leur leurs aux ete avait fichier '
  + 'fichiers projet code brique').split(' '));
const SAME = [['connexion', 'connecter', 'connecte', 'login', 'auth', 'authentification'], ['erreur', 'bug', 'plante', 'crash'], ['paiement', 'payer', 'payment', 'stripe'],
  ['bdd', 'database', 'base'], ['panier', 'cart'], ['utilisateur', 'user'], ['couleur', 'color', 'theme'], ['ecran', 'page'], ['bouton', 'button'], ['recherche', 'chercher', 'search']];
const KEY = /\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|glpat|xox[abp]|AKIA|AIza|eyJ)[\w.-]{12,}|\b(?=\w*\d)(?=\w*[a-z])\w{40,}\b/gi;

const readText = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
const readJson = (file, or) => { try { return JSON.parse(readText(file)) ?? or; } catch { return or; } };
const clean = (v, n) => { const s = String(v ?? '').replace(KEY, '[clé]').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const idOf = (text) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 10);

const stem = (w) => w.replace(/[sx]$/, '').slice(0, 6);
const FAMILY = new Map(SAME.flatMap((g) => g.map((w) => [stem(w), stem(g[0])])));
function words(text) {
  const plain = String(text || '').replace(/([a-z])([A-Z])/g, '$1 $2').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return (plain.match(/[a-z0-9]{3,}/g) || []).filter((w) => !STOP.has(w)).map(stem).map((w) => FAMILY.get(w) || w);
}

const filesIn = (lines) => lines.filter((l) => /^\W*Fichiers?\s*:/i.test(l)).flatMap((l) => l.replace(/^[^:]*:/, '').split(/[,;]/)).map((f) => f.replace(/\([^)]*\)?|[`*]/g, '').trim()).filter(Boolean);
const useful = (l) => l && !/^(?:[#>(]|\W*Fichiers?\s*:|Décisions importantes, une par ligne|À suivre dans tout le projet)/i.test(l);

const linesOf = (file) => readText(file).split('\n').filter((l) => /^\s*- /.test(l)).map((l) => l.replace(/^\s*- /, '').trim()).filter(Boolean);

function tasks(dir) {
  const list = readJson(path.join(dir, '.brique', 'historique.json'), []);
  return (Array.isArray(list) ? list : []).slice(0, TASKS).filter((e) => e && e.status === 'done' && e.request);
}

const day = (at) => { const d = new Date(at); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; };
function taskText(e, asked = 110, done = 220) {
  const files = Array.isArray(e.fichiers) ? e.fichiers : [];
  return `${day(e.at)}, ${e.agent} : « ${clean(e.request, asked)} »${e.fait ? ` → ${clean(e.fait, done)}` : ''}${files.length ? ` [${files.slice(0, 5).join(', ')}]` : ''}`;
}

// What the person wants everywhere (« Skills »), then in this project.
const PERSONAL = 'brique-regles.md';
const AGENTS = () => process.env.BRIQUE_AGENTS || path.join(os.homedir(), '.agents');
const personal = () => linesOf(path.join(AGENTS(), PERSONAL));
const rules = (dir) => linesOf(path.join(dir, DIR, `${RULES}.md`));
const allRules = (dir) => [...new Set([...personal(), ...rules(dir)])];

// Everything that can be found: { id, from, text, files, at, words }.
function all(dir) {
  const out = [];
  const add = (from, text, { files = [], at = 0, title = '' } = {}) => out.push({ id: idOf(text), from, text, files, at, words: words(`${title} ${text} ${files.join(' ')}`) });
  let names = [];
  try { names = fs.readdirSync(path.join(dir, DIR)).filter((f) => /\.md$/i.test(f) && !SKIP.has(f.slice(0, -3).toLowerCase())).slice(0, 200); } catch { /* no memory yet */ }
  for (const f of names) {
    const file = path.join(dir, DIR, f);
    const lines = readText(file).split('\n').map((l) => l.trim());
    let at = 0;
    try { at = fs.statSync(file).mtimeMs; } catch { /* gone */ }
    const title = `${f.slice(0, -3)} ${(lines.find((l) => /^# /.test(l)) || '').slice(2)}`;
    for (const l of lines.filter(useful)) add(f, l.replace(/^[-*] /, ''), { files: filesIn(lines), at, title });
  }
  for (const l of readText(path.join(dir, '.brique', 'memoire-archive.md')).split('\n').map((x) => x.trim()).filter(useful)) add('archive', l.replace(/^[-*] /, ''));
  for (const e of tasks(dir)) add('fait', taskText(e), { files: Array.isArray(e.fichiers) ? e.fichiers : [], at: e.at });
  return out;
}

// The best lines for these words, best first. sure: only what clearly speaks of the same thing.
function search(dir, asked, { max = 8, sure = false, not = new Set(), now = Date.now() } = {}) {
  const items = all(dir);
  const want = [...new Set(words(asked))];
  if (!want.length || !items.length) return [];
  const seenIn = new Map();
  for (const it of items) for (const w of new Set(it.words)) seenIn.set(w, (seenIn.get(w) || 0) + 1);
  const rare = (w) => Math.log(1 + items.length / (seenIn.get(w) || 1));
  const low = String(asked).toLowerCase();
  const hits = [];
  const texts = new Set();
  for (const it of items) {
    const has = new Set(it.words);
    const found = want.filter((w) => has.has(w));
    const named = it.files.some((f) => { const base = f.split('/').pop().toLowerCase(); return base.length > 3 && low.includes(base); });
    if (!found.length && !named) continue;
    if (sure && !named && found.length < Math.min(2, want.length)) continue;
    if (not.has(it.id) || texts.has(it.text)) continue;
    texts.add(it.text);
    const age = it.at ? Math.max(0, now - it.at) / 86400000 : 90;
    const score = (found.reduce((n, w) => n + rare(w), 0) + (named ? 3 : 0)) / (1 + 0.15 * Math.log(1 + it.words.length))
      * (1 + 0.2 / (1 + age / 14)) * (it.from === 'fait' ? 0.8 : it.from === 'archive' ? 0.7 : 1);
    hits.push({ ...it, score });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.filter((x) => !sure || x.score >= hits[0].score * 0.5).slice(0, max);
}

const told = (it, n) => `${it.from === 'fait' ? 'déjà fait' : it.from === 'archive' ? 'ancienne note' : it.from} : ${clean(it.text, n)}`;

// What an AI should remember for this request, given once: { rules, notes, ids }. known: the ids it already had.
function recall(dir, asked, { known = [], max = 3, size = 260 } = {}) {
  // Someone else's project: only the person's own rules.
  const theirs = Boolean(readJson(path.join(dir, 'brique.json'), {}).importedAt);
  const not = new Set(known);
  const fresh = (theirs ? personal() : allRules(dir)).filter((r) => !not.has(idOf(r)));
  const notes = theirs ? [] : search(dir, asked, { max: max + fresh.length, sure: true, not }).filter((it) => it.from !== `${RULES}.md`).slice(0, max);
  return { rules: fresh.map((r) => clean(r, 300)), notes: notes.map((it) => told(it, size)), ids: [...fresh.map(idOf), ...notes.map((it) => it.id)] };
}

const ruleIds = (dir) => allRules(dir).map(idOf);

// The end of an answer in one or two sentences, for « ce qui a été fait ».
function short(answer, n = 260) {
  const text = String(answer || '').replace(/```[\s\S]*?(```|$)/g, ' ').replace(/^\s*(?:#+|[-*]|\d+\.)\s+/gm, '').replace(/[*`|]/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  return clean(text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => (/[.:;,!?…]$/.test(l) ? l : `${l}.`)).join(' '), n);
}

module.exports = { AGENTS, PERSONAL, personal, allRules, DIR, RULES, rules, ruleIds, tasks, taskText, search, recall, told, clean, short, words, idOf };
