// Claude Code files a conversation under the folder it was had in, so the Claude app shows each copy of a project
// (espaces.js) as one more project. Once a copy is gone, its conversations join the project's own.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { claudeFolder } = require('./task-log');

const MAX = 300 * 1024 * 1024; // larger: left where it is
const root = (home) => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects');
const names = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const inJson = (p) => JSON.stringify(p).slice(1, -1);

// The same text, with the project's folder in place of the copy's, and without the project's name as a title.
function moved(text, from, to, title) {
  const named = [`{"type":"custom-title","customTitle":${JSON.stringify(title)}`, `{"type":"agent-name","agentName":${JSON.stringify(title)}`];
  const place = new RegExp(`${inJson(from).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\d)`, 'g');
  return text.split('\n').filter((l) => !named.some((n) => l.startsWith(n))).join('\n').replace(place, () => inJson(to));
}

function moveFile(file, target, change) {
  if (fs.existsSync(target)) return false;
  const st = fs.statSync(file);
  if (st.size > MAX) return false;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.brique`;
  if (file.endsWith('.jsonl')) fs.writeFileSync(tmp, change(fs.readFileSync(file, 'utf8'))); else fs.copyFileSync(file, tmp);
  fs.utimesSync(tmp, st.atime, st.mtime);
  fs.renameSync(tmp, target);
  fs.rmSync(file, { force: true });
  return true;
}

function moveAll(from, to, change) {
  for (const e of names(from)) {
    const file = path.join(from, e.name);
    try {
      if (e.isDirectory()) moveAll(file, path.join(to, e.name), change);
      else if (e.isFile()) moveFile(file, path.join(to, e.name), change);
    } catch { /* still held: at the next opening */ }
  }
  try { fs.rmdirSync(from); } catch { /* not empty */ }
}

// copies: the folder that holds the project's copies. keep: the numbers of the copies still in use.
function rejoin(project, copies, { keep = [], home = os.homedir() } = {}) {
  const start = claudeFolder(path.resolve(copies) + path.sep);
  for (const e of names(root(home))) {
    const n = e.isDirectory() && e.name.startsWith(start) ? e.name.slice(start.length) : '';
    if (!/^\d+$/.test(n) || keep.includes(Number(n))) continue;
    const dir = path.join(path.resolve(copies), n);
    moveAll(path.join(root(home), e.name), path.join(root(home), claudeFolder(path.resolve(project.dir))), (text) => moved(text, dir, path.resolve(project.dir), project.name));
  }
}

module.exports = { rejoin };
