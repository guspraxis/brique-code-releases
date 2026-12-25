// Code folders the person already has (« Ouvrir un dossier »), kept where they are. Brique only adds files there, never
// changes one: its own go in .brique/, the instructions are given to each CLI at launch (agents.js), and what must sit
// next to the code (plan, memory…) is made only when the name is free, and hidden from the person's Git.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { writeJsonAtomic } = require('./json-file');

const LIST = '.brique-dossiers.json'; // in the projects root: { id: folder }
const RULES = '.brique/consignes.md';
const AGENTS_RULE = '.agents/rules/brique.md'; // Antigravity has no launch option for instructions: it reads this one
const POINTER = `---\ntrigger: always_on\n---\n\nLis \`${RULES}\` (les règles de Brique Code) avant de commencer.\n`;
// Never in the person's Git, for a project of Brique's own folder.
const HIDDEN = ['.brique/', 'brique.json', 'brique.json.*', 'equipe/demandes/', 'equipe/rapports/', 'pieces-jointes/', 'memoire-ia/index.md', 'memoire-ia/carte.md', '.claude/', '.agents/skills/brique-*', '.codex/', '.gemini/', '.agents/mcp_config.json', '.agents/rules/brique.md', 'opencode.json', 'node_modules', '.env', '.env.*', '!.env.example'];
const isWin = process.platform === 'win32';
const same = (a, b) => (isWin ? a.toLowerCase() === b.toLowerCase() : a === b);
const inside = (child, parent) => {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

function folders(root) {
  try {
    const got = JSON.parse(fs.readFileSync(path.join(root, LIST), 'utf8'));
    return got && typeof got === 'object' && !Array.isArray(got) ? got : {};
  } catch { return {}; }
}

function save(root, all) {
  fs.mkdirSync(root, { recursive: true });
  writeJsonAtomic(path.join(root, LIST), all);
}

const folderOf = (root, id) => { const all = folders(root); return Object.hasOwn(all, id) ? String(all[id]) : null; };
const idOf = (root, dir) => Object.keys(folders(root)).find((id) => same(String(folders(root)[id]), dir)) || null;
const add = (root, id, dir) => save(root, { ...folders(root), [id]: dir });
function forget(root, id) {
  const all = folders(root);
  delete all[id];
  save(root, all);
}

// The real path of a folder Brique may work in. Too wide (a disk, the user's folder, Documents…): refused, the agents
// would have the person's whole life under their hands.
function checked(dir, root, home = os.homedir()) {
  let real;
  try {
    real = fs.realpathSync.native(path.resolve(String(dir)));
    if (!fs.statSync(real).isDirectory()) throw new Error();
  } catch { throw new Error('Ce dossier est introuvable.'); }
  const realOr = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  const base = realOr(root);
  const user = realOr(home);
  const wide = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'OneDrive', 'OneDrive/Desktop', 'OneDrive/Documents', 'OneDrive/Bureau', 'AppData']
    .map((n) => realOr(path.join(home, n)));
  if (inside(user, real) || inside(base, real) || wide.some((w) => same(w, real)) || path.dirname(real) === real) {
    throw new Error('Ce dossier est trop large : choisis celui d’un seul projet.');
  }
  const system = [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
  if (system.some((s) => inside(real, realOr(s)))) throw new Error('Ce dossier appartient à Windows : choisis celui d’un projet.');
  if (inside(real, base)) throw new Error('Ce dossier est déjà dans les projets de Brique : ouvre-le depuis l’accueil.');
  return real;
}

// Makes a file only when its name is free, and notes it in `made`. Never written again: the person may have changed it.
function writeFree(dir, rel, text, made) {
  const file = path.join(dir, ...rel.split('/'));
  if (fs.existsSync(file)) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, { flag: 'wx' });
    if (!made.includes(rel)) made.push(rel);
  } catch (err) { if (err.code !== 'EEXIST') throw err; }
}

// What Brique may have made next to the code, now or in an older version.
const isMade = (n) => ['PLAN.md', 'MEMOIRE.md', 'GEMINI.md', '.agents/mcp_config.json', AGENTS_RULE].includes(n)
  || /^\.(claude|codex)\/agents\/(explorateur|relecteur|testeur)\.(md|toml)$|^\.(claude|agents)\/skills\/brique-[a-z]+\/SKILL\.md$/.test(n);

// The same, kept up to date once it is Brique's.
function writeOwn(dir, rel, text, made) {
  if (!made.includes(rel)) { writeFree(dir, rel, text, made); return; }
  const file = path.join(dir, ...rel.split('/'));
  try { if (fs.readFileSync(file, 'utf8') === text) return; } catch { /* gone: made again */ }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

// Older versions of Brique left more files next to the code. They go; what the person wrote stays. own: a project of
// Brique's own folder, whose instruction files Brique wrote again at every open.
const TAILS = ['`.brique/guides/equipe.md`.\n', '- Message de fin : 6 lignes au plus.\n'];
const OLD_POINTER = `Lis \`${RULES}\` (les règles de Brique Code) avant de commencer.\n`;
function tidyOld(dir, made, { own }) {
  const at = (rel) => path.join(dir, ...rel.split('/'));
  const read = (rel) => { try { return fs.readFileSync(at(rel), 'utf8'); } catch { return null; } };
  const drop = (rel) => {
    fs.rmSync(at(rel), { force: true });
    if (made.includes(rel)) made.splice(made.indexOf(rel), 1);
    for (let d = path.dirname(at(rel)); d !== dir; d = path.dirname(d)) try { fs.rmdirSync(d); } catch { break; } // not empty
  };
  if (read('GEMINI.md') === OLD_POINTER) drop('GEMINI.md');
  const agents = ['explorateur', 'relecteur', 'testeur'].flatMap((n) => [`.claude/agents/${n}.md`, `.codex/agents/${n}.toml`]);
  const skills = ['brique-deboguer', 'brique-interface'].map((n) => `.claude/skills/${n}/SKILL.md`);
  for (const rel of [...agents, ...skills]) if (own || made.includes(rel)) drop(rel);
  if (!own) return;
  // Already Brique's there.
  for (const rel of ['.agents/mcp_config.json', '.agents/skills/brique-deboguer/SKILL.md', '.agents/skills/brique-interface/SKILL.md']) if (fs.existsSync(at(rel)) && !made.includes(rel)) made.push(rel);
  for (const rel of ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md']) {
    const text = read(rel);
    if (!text?.includes('.brique/guides/equipe.md')) continue;
    const kept = path.join(dir, '.brique', 'anciennes-consignes', rel);
    fs.mkdirSync(path.dirname(kept), { recursive: true });
    fs.writeFileSync(kept, text);
    const end = Math.max(...TAILS.map((t) => { const i = text.lastIndexOf(t); return i < 0 ? -1 : i + t.length; }));
    const mine = end < 0 ? '' : text.slice(end).trim();
    if (mine) fs.writeFileSync(at(rel), `${mine}\n`); else drop(rel);
  }
  if (read('.claude/settings.json')?.includes('brique-hook.js')) drop('.claude/settings.json');
  if (/"Brique"[\s\S]*brique-mcp\.js/.test(read('.gemini/settings.json') || '')) drop('.gemini/settings.json');
  if (read('opencode.json')?.includes('brique-mcp.js')) drop('opencode.json');
  if (read('.ignore')?.startsWith('# Écrit par Brique')) drop('.ignore');
}

// Brique's files stay out of the person's commits: .git/info/exclude, a list that is only on this PC.
const START = '# Brique Code';
const END = '# fin Brique Code';
function hideFromGit(dir, names) {
  let file;
  let prefix;
  try {
    const git = (...args) => execFileSync('git', ['-C', dir, 'rev-parse', ...args], { encoding: 'utf8', windowsHide: true, timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] }).replace(/\r?\n$/, '');
    file = path.resolve(dir, git('--git-path', 'info/exclude'));
    prefix = git('--show-prefix');
  } catch { return false; } // no Git, or not a repository
  let old = '';
  try { old = fs.readFileSync(file, 'utf8'); } catch { /* none yet */ }
  // One block per folder: a repository may hold several opened folders.
  const start = `${START} /${prefix}`;
  const block = `${start}\n${names.map((n) => `/${prefix}${n}`).join('\n')}\n${END}\n`;
  const at = old.indexOf(`${start}\n`);
  const end = at < 0 ? -1 : old.indexOf(`${END}\n`, at);
  const text = end < 0 ? `${old}${old && !old.endsWith('\n') ? '\n' : ''}${block}` : old.slice(0, at) + block + old.slice(end + END.length + 1);
  if (text !== old) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return true;
}

module.exports = { LIST, RULES, POINTER, AGENTS_RULE, HIDDEN, isMade, writeOwn, tidyOld, folders, folderOf, idOf, add, forget, checked, writeFree, hideFromGit };
