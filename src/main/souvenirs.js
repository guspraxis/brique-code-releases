// Searching the project's memory: the lines of memoire-ia/, their archive and what was done (.brique/historique.json).
// Also copied next to the project's hook (.brique/hooks/souvenirs.js), so nothing here but Node itself.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const DIR = 'memoire-ia';
const RULES = 'regles';
const catalogue = require('./catalogue');
const TASKS = 1500;
const BUDGETS = [0, 240, 480, 900];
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

const linesOf = (file) => readText(file).split('\n').filter((l) => /^\s*- /.test(l)).map((l) => l.replace(/^\s*- /, '').trim()).filter(Boolean);

function tasks(dir) {
  const list = readJson(path.join(dir, '.brique', 'historique.json'), []);
  const gaps = readJson(path.join(dir, '.brique', 'memoire-ecarts.json'), []);
  return (Array.isArray(list) ? list : []).slice(0, TASKS).filter((e) => e && e.status === 'done' && e.request
    && !(Array.isArray(gaps) && gaps.some((gap) => Array.isArray(gap) && (e.end || e.at) > gap[0] && (e.end || e.at) <= gap[1])));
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

function indexOf(dir) {
  return catalogue.snapshot(dir, (names) => {
    const out = [];
    for (const f of names) {
      const file = path.join(dir, DIR, f);
      try { out.push(...catalogue.parse(f, fs.readFileSync(file, 'utf8'), fs.statSync(file).mtimeMs)); } catch { /* gone */ }
    }
    const old = readText(path.join(dir, '.brique', 'memoire-archive.md'));
    for (const card of catalogue.parse('archive', old, 0)) out.push({ ...card, archived: true });
    for (const e of tasks(dir)) {
      const text = taskText(e);
      out.push({ id: catalogue.hash('fait:' + (e.id || text)), revision: idOf(text), from: 'fait', module: 'Déjà fait',
        tags: [], kind: 'fait', text, files: Array.isArray(e.fichiers) ? e.fichiers.map(String) : [], at: e.at });
    }
    return out;
  }, words);
}

const { fold } = catalogue;
function matches(it, { module, tag, kind, file, archived, trashed = false }) {
  return Boolean(it.trashed) === trashed && (!module || fold(it.module) === fold(module) || fold(it.module).startsWith(fold(module) + '/'))
    && (!tag || it.tags.some((t) => fold(t) === fold(tag)))
    && (!kind || it.kind === kind)
    && (!file || it.files.some((f) => fold(f).includes(fold(file))))
    && (archived == null || Boolean(it.archived) === archived);
}

// The best lines for these words, best first. sure: only what clearly speaks of the same thing.
function search(dir, asked, { max = 8, sure = false, not = new Set(), now = Date.now(), filter = {} } = {}) {
  const index = indexOf(dir);
  const { items, seenIn } = index;
  const want = [...new Set(words(asked))];
  const low = fold(asked || '').trim();
  if (!items.length || (!want.length && (sure || (!low && !Object.values(filter).some(Boolean))))) return [];
  if (!sure && /^#?[a-f0-9]{12}$/.test(low)) return items.filter((it) => it.id === low.replace(/^#/, '') && matches(it, filter)).slice(0, max);
  const rare = (w) => Math.log(1 + items.length / (seenIn.get(w) || 1));
  const pool = catalogue.candidates(index, want);
  const hits = [];
  const texts = new Set();
  for (const it of pool) {
    if (!matches(it, filter) || (sure && (it.archived || it.kind === 'regle'))) continue;
    const has = new Set(it.words);
    const found = want.filter((w) => has.has(w));
    const named = it.files.some((f) => { const base = f.split('/').pop().toLowerCase(); return base.length > 3 && low.includes(base); });
    if (!want.length && low && !fold([it.text, it.from, it.module, ...it.files, ...it.tags].join(' ')).includes(low)) continue;
    if (want.length && !found.length && !named) continue;
    if (sure && !named && found.length < Math.min(2, want.length)) continue;
    if (not.has(it.revision) || (sure && texts.has(it.text))) continue;
    if (sure && catalogue.stale(dir, it).length) continue;
    texts.add(it.text);
    const age = it.at ? Math.max(0, now - it.at) / 86400000 : 90;
    const score = (found.reduce((n, w) => n + rare(w), 0) + (named ? 3 : 0)) / (1 + 0.15 * Math.log(1 + it.words.length))
      * (1 + 0.2 / (1 + age / 14)) * (it.pinned ? 1.4 : 1) * (it.from === 'fait' ? 0.8 : it.from === 'archive' ? 0.7 : 1);
    hits.push({ ...it, score });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.filter((x) => !sure || x.score >= hits[0].score * 0.5).slice(0, max);
}

const told = (it, n) => `${it.from === 'fait' ? 'déjà fait' : it.from === 'archive' ? 'ancienne note' : clean(it.from, 64)} : ${clean(it.text, n)}`;

// What an AI should remember for this request, given once: { rules, notes, ids }. known: the ids it already had.
function recall(dir, asked, { known = [], max = 3, size = 260 } = {}) {
  // Someone else's project: only the person's own rules.
  const theirs = Boolean(readJson(path.join(dir, 'brique.json'), {}).importedAt);
  const not = new Set(known);
  const fresh = (theirs ? personal() : allRules(dir)).filter((r) => !not.has(idOf(r)));
  // The receiving agent can follow explicit references with memoire/lire.
  if (/#([0-9a-f]{12})\b/i.test(asked)) return { rules: fresh.map((r) => clean(r, 300)), notes: [], ids: fresh.map(idOf) };
  const budget = recallBudget(dir);
  const hits = theirs || !budget ? [] : search(dir, asked, { max, sure: true, not });
  const notes = [];
  const ids = fresh.map(idOf);
  let left = budget;
  for (const it of hits) {
    const line = told(it, size);
    if (left < 60 && line.length > left) break;
    if (notes.length && line.length > left) continue;
    const note = clean(line, left);
    notes.push(note);
    ids.push(it.revision);
    left -= note.length + 3;
  }
  return { rules: fresh.map((r) => clean(r, 300)), notes, ids };
}

// A hard character bound for optional notes only. Rules are never evicted by a budget.
function recallBudget(dir) {
  const n = readJson(path.join(dir, '.brique', 'rappel.json'), {}).budget;
  return BUDGETS.includes(n) ? n : 480;
}

const ruleIds = (dir) => {
  if (readJson(path.join(dir, 'brique.json'), {}).importedAt) return [];
  const lines = new Set(readText(path.join(dir, DIR, 'index.md')).slice(0, 5000).split('\n'));
  return allRules(dir).filter((r) => lines.has('- ' + r)).map(idOf);
};

// The end of an answer in one or two sentences, for « ce qui a été fait ».
function short(answer, n = 260) {
  const text = String(answer || '').replace(/```[\s\S]*?(```|$)/g, ' ').replace(/^\s*(?:#+|[-*]|\d+\.)\s+/gm, '').replace(/[*`|]/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  return clean(text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => (/[.:;,!?…]$/.test(l) ? l : `${l}.`)).join(' '), n);
}

module.exports = { BUDGETS, indexOf, matches, recallBudget, AGENTS, PERSONAL, personal, allRules, DIR, RULES, rules, ruleIds, tasks, taskText, search, recall, told, clean, short, words, idOf };
