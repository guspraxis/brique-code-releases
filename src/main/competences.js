// « Skills »: ways of doing something, written once for every AI and every project. They are in ~/.agents/skills, which
// Codex, Gemini and OpenCode read by themselves; Claude Code gets a copy with the project, Antigravity one in its own folder.
// Also the person's rules for all their projects (souvenirs.js gives them to the AIs).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { entries } = require('./unzip');
const { AGENTS, PERSONAL, personal, clean } = require('./souvenirs');

const NAME = 'SKILL.md';
const MAX_FILES = 300;
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_ZIP = 120 * 1024 * 1024;
const OURS = /^brique-/;

const root = () => path.join(AGENTS(), 'skills');
const readText = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
const slug = (name) => String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const isId = (id) => typeof id === 'string' && /^[\w.-]{1,80}$/.test(id) && !/^\.+$/.test(id);

// « --- name: … description: … --- the instructions ». other: the lines of its head Brique does not know.
function parse(text) {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(String(text || ''));
  if (!m) return { name: '', description: '', other: [], text: String(text || '').trim() };
  const got = { name: '', description: '' };
  const other = [];
  let key = null;
  for (const line of m[1].split(/\r?\n/)) {
    const [, k, v] = /^([\w-]+):\s*(.*)$/.exec(line) || [];
    if (k) key = k in got ? k : null;
    if (!key) other.push(line);
    else got[key] += ` ${k ? v.replace(/^[>|][+-]?$/, '') : line.trim()}`;
  }
  const value = (v) => {
    const t = v.replace(/\s+/g, ' ').trim();
    if (/^".*"$/.test(t)) { try { return JSON.parse(t); } catch { return t.slice(1, -1); } }
    return /^'.*'$/.test(t) ? t.slice(1, -1).replace(/''/g, '\'') : t;
  };
  return { name: value(got.name), description: value(got.description), other, text: m[2].trim() };
}

const write = ({ name, description, other = [], text }) => `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n${other.map((l) => `${l}\n`).join('')}---\n\n${text}\n`;

// Its files, never through a link.
function filesOf(dir) {
  const out = [];
  let size = 0;
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const at = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!/^(\.git|node_modules)$/.test(e.name)) walk(at); continue; }
      if (!e.isFile()) continue;
      const stat = fs.statSync(path.join(dir, at));
      size += stat.size;
      out.push({ rel: at, size: stat.size, at: stat.mtimeMs });
      if (out.length > MAX_FILES || size > MAX_BYTES) throw new Error('Ce dossier est trop gros pour un skill.');
    }
  };
  walk('');
  return out;
}

function inFolder(dir) {
  let names = [];
  try { names = fs.readdirSync(dir).sort(); } catch { return []; }
  return names.filter((n) => isId(n) && !OURS.test(n)).flatMap((id) => {
    const text = readText(path.join(dir, id, NAME));
    if (!text) return [];
    const { name, description } = parse(text);
    return [{ id, name: name || id, description }];
  });
}

const list = () => inFolder(root());

// Those only one AI has: { from, dir, id, name, description }.
function elsewhere(home = os.homedir()) {
  const mine = new Set(list().map((s) => s.id));
  return [['Claude Code', path.join(process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'skills')], ['Codex', path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'skills')]]
    .flatMap(([from, dir]) => inFolder(dir).filter((s) => !mine.has(s.id)).map((s) => ({ ...s, from, dir: path.join(dir, s.id) })));
}

function read(id) {
  if (!isId(id)) throw new Error('Skill inconnu.');
  const raw = readText(path.join(root(), id, NAME));
  if (!raw) throw new Error('Ce skill n’existe plus.');
  const { name, description, text } = parse(raw);
  return { id, name: name || id, description, text, files: filesOf(path.join(root(), id)).map((f) => f.rel).filter((f) => f !== NAME) };
}

// Written by the person. id: the one they change.
function save({ id = null, name, description, text }) {
  const at = id || slug(name);
  if (!isId(at)) throw new Error('Donne-lui un nom.');
  if (OURS.test(at)) throw new Error('Ce nom est réservé aux skills de Brique.');
  const about = String(description || '').replace(/\s+/g, ' ').trim().slice(0, 1000);
  if (!about) throw new Error('Dis quand tes IA doivent s’en servir.');
  if (!String(text || '').trim()) throw new Error('Écris ce que tes IA doivent faire.');
  const file = path.join(root(), at, NAME);
  if (!id && fs.existsSync(path.join(root(), at))) throw new Error('Un skill a déjà ce nom.');
  const old = parse(readText(file));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, write({ name: id ? old.name || at : at, description: about, other: old.other, text: String(text).trim() }));
  return at;
}

// Put in place whole, or not at all. put(folder): writes its files there.
function install(id, put) {
  if (!isId(id) || OURS.test(id)) throw new Error('Ce skill a un nom que Brique ne peut pas utiliser.');
  const to = path.join(root(), id);
  if (fs.existsSync(to)) throw new Error(`Tu as déjà un skill « ${id} ».`);
  const part = path.join(root(), `.${id}.part`);
  fs.rmSync(part, { recursive: true, force: true });
  fs.mkdirSync(part, { recursive: true });
  try {
    put(part);
    if (!readText(path.join(part, NAME))) throw new Error(`Il n’y a pas de ${NAME} dans ce dossier.`);
    // An antivirus may hold a folder just written.
    try { fs.renameSync(part, to); } catch { fs.cpSync(part, to, { recursive: true }); fs.rmSync(part, { recursive: true, force: true, maxRetries: 5 }); }
  } catch (err) { fs.rmSync(part, { recursive: true, force: true, maxRetries: 5 }); throw err; }
  return id;
}

function copy(from, to) {
  for (const { rel } of filesOf(from)) {
    fs.mkdirSync(path.dirname(path.join(to, rel)), { recursive: true });
    fs.copyFileSync(path.join(from, rel), path.join(to, rel));
  }
}

const idFor = (name, folder) => slug(name) || slug(folder);

// A folder of the PC: a skill, or several in it.
function fromFolder(dir) {
  const found = readText(path.join(dir, NAME)) ? [dir] : inFolder(dir).map((s) => path.join(dir, s.id));
  if (!found.length) throw new Error(`Il n’y a pas de ${NAME} dans ce dossier.`);
  return found.map((d) => install(idFor(parse(readText(path.join(d, NAME))).name, path.basename(d)), (to) => copy(d, to)));
}

function share(id, home) {
  const one = elsewhere(home).find((s) => s.id === id);
  if (!one) throw new Error('Ce skill n’est plus là.');
  return install(id, (to) => copy(one.dir, to));
}

// ---- A public GitHub repository ----
const zips = new Map(); // address -> { files, found }

function place(address) {
  const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/?#]+)(?:\/([^?#]*))?)?\/?(?:[?#].*)?$/i.exec(String(address || '').trim());
  if (!m) throw new Error('Colle l’adresse d’un dépôt GitHub, comme https://github.com/anthropics/skills');
  return { repo: `${m[1]}/${m[2]}`, ref: m[3] || 'HEAD', inside: decodeURIComponent(m[4] || '').replace(/\/?SKILL\.md$/i, '').replace(/\/$/, '') };
}

// What it holds, to choose from: [{ at, id, name, description, text, files, deja }].
async function look(address, { get = fetch } = {}) {
  const { repo, ref, inside } = place(address);
  const res = await get(`https://codeload.github.com/${repo}/zip/${encodeURIComponent(ref)}`, { signal: AbortSignal.timeout(90000) }).catch(() => null);
  if (!res) throw new Error('GitHub ne répond pas : vérifie ta connexion.');
  if (!res.ok) throw new Error(res.status === 404 ? 'Dépôt introuvable, ou privé.' : `GitHub refuse (${res.status}).`);
  if (Number(res.headers.get('content-length')) > MAX_ZIP) throw new Error('Ce dépôt est trop gros.');
  const zip = Buffer.from(await res.arrayBuffer());
  if (zip.length > MAX_ZIP) throw new Error('Ce dépôt est trop gros.');
  // « skills-main/skills/pdf/SKILL.md » → « skills/pdf/SKILL.md »
  const files = entries(zip).map((e) => ({ ...e, name: e.name.split('/').slice(1).join('/') }));
  const mine = new Set(list().map((s) => s.id));
  const found = files.filter((f) => path.posix.basename(f.name) === NAME && (!inside || f.name.startsWith(`${inside}/`))).slice(0, 200).map((f) => {
    const at = path.posix.dirname(f.name).replace(/^\.$/, '');
    const { name, description, text } = parse(f.read(MAX_BYTES).toString('utf8'));
    const id = idFor(name, path.posix.basename(at) || repo.split('/')[1]);
    return { at, id, name: name || id, description, text: text.slice(0, 20000), files: files.filter((x) => within(x.name, at)).length - 1, deja: mine.has(id) };
  }).filter((s) => s.id && !OURS.test(s.id));
  if (!found.length) throw new Error('Aucun skill dans ce dépôt (il faut un fichier SKILL.md).');
  zips.clear();
  zips.set(address, { files, found });
  return found;
}

const within = (name, at) => (at ? name.startsWith(`${at}/`) : true);
const SAFE = (rel) => rel && rel.split('/').every((p) => p && !/^\.+$|[\x00-\x1f:*?"<>|\\]|[. ]$/.test(p));

function take(address, chosen) {
  const got = zips.get(address);
  if (!got) throw new Error('Cherche de nouveau dans ce dépôt.');
  return got.found.filter((s) => chosen.includes(s.at) && !s.deja).map((s) => install(s.id, (to) => {
    const own = got.files.filter((f) => within(f.name, s.at)).map((f) => ({ f, rel: s.at ? f.name.slice(s.at.length + 1) : f.name })).filter((x) => SAFE(x.rel));
    if (own.length > MAX_FILES || own.reduce((n, x) => n + x.f.size, 0) > MAX_BYTES) throw new Error(`« ${s.name} » est trop gros pour un skill.`);
    for (const { f, rel } of own) {
      fs.mkdirSync(path.dirname(path.join(to, rel)), { recursive: true });
      fs.writeFileSync(path.join(to, rel), f.read(MAX_BYTES));
    }
  }));
}

// trash: the Recycle Bin (ipc/competences.js).
async function remove(id, trash) {
  if (!isId(id) || !fs.existsSync(path.join(root(), id))) return;
  await trash(path.join(root(), id));
}

// The copies of the AIs that do not look in ~/.agents/skills. Only what changed is written, and what is not a copy of
// Brique's stays as it is.
const MARK = '.brique-copie';
function copies(to) {
  const wanted = list().map((s) => s.id);
  let there = [];
  try { there = fs.readdirSync(to).filter((n) => fs.existsSync(path.join(to, n, MARK))); } catch { /* none yet */ }
  for (const id of there) if (!wanted.includes(id)) fs.rmSync(path.join(to, id), { recursive: true, force: true });
  for (const id of wanted) {
    try {
      const from = path.join(root(), id);
      const mark = JSON.stringify(filesOf(from));
      const seen = path.join(to, id, MARK);
      if (readText(seen) === mark || (fs.existsSync(path.join(to, id)) && !there.includes(id))) continue;
      fs.rmSync(path.join(to, id), { recursive: true, force: true });
      copy(from, path.join(to, id));
      fs.writeFileSync(seen, mark);
    } catch { /* too big, or being changed: next time */ }
  }
}

// In the plugin Brique gives it with the project (projects.js).
const forClaude = (dir) => copies(path.join(dir, '.brique', 'claude', 'skills'));
// Its folder for every project: https://antigravity.google/docs/customization-discovery/
const agySkills = () => (process.env.BRIQUE_AGENTS ? path.join(AGENTS(), 'antigravity') : path.join(os.homedir(), '.gemini', 'config', 'skills'));
function forAgy({ installed = require('./agents').catalog().some((a) => a.id === 'agy' && a.installed) } = {}) { if (installed) copies(agySkills()); }

// ---- Rules for every project ----
function setRules(rules) {
  const kept = [...new Set(rules.map((r) => clean(r, 300)).filter(Boolean))].slice(0, 50);
  fs.mkdirSync(AGENTS(), { recursive: true });
  fs.writeFileSync(path.join(AGENTS(), PERSONAL), `# Mes règles, pour tous mes projets\n\n${kept.map((r) => `- ${r}\n`).join('')}`);
  return kept;
}
const addRule = (text) => setRules([...personal(), text]);
const dropRule = (text) => setRules(personal().filter((r) => r !== text));

// Those Brique gives (skills/).
const ours = () => Object.entries(require('./guide').SKILLS).map(([id, raw]) => { const { description, text } = parse(raw); return { id, name: /^# (.*)/m.exec(text)[1], description, text }; });

const page = () => ({ skills: list(), brique: ours(), ailleurs: elsewhere().map(({ dir, ...s }) => s), regles: personal() });

module.exports = { page, list, elsewhere, read, save, fromFolder, share, look, take, remove, forClaude, forAgy, agySkills, addRule, dropRule, parse, place, root };
