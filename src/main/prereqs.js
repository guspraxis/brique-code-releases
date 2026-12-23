// What the first-launch guide (« Bien démarrer ») installs besides the AI agents: Node.js (npm installs Codex, Gemini
// and OpenCode) and Git (versions, and Claude Code's commands on Windows), with winget.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findOnPath, resolveCommand } = require('./paths');

const PREREQS = {
  node: { name: 'Node.js', bin: 'node', winget: 'OpenJS.NodeJS.LTS', url: 'https://nodejs.org/fr/download' },
  git: { name: 'Git', bin: 'git', winget: 'Git.Git', url: 'https://git-scm.com/download/win' },
  gh: { name: 'l’outil de GitHub', bin: 'gh', winget: 'GitHub.cli', url: 'https://cli.github.com' },
};

// UI tests (BRIQUE_FAKE_SETUP = a JSON file { prereqs: [], logins: [] }, written by test/fake-helper.js): what is
// installed and signed in, without touching the PC.
function fakeState() {
  try { return { prereqs: [], logins: [], ...JSON.parse(fs.readFileSync(process.env.BRIQUE_FAKE_SETUP, 'utf8')) }; } catch { return { prereqs: [], logins: [] }; }
}

// The helper terminal of a UI test: says what it does and records it (test/fake-helper.js).
function fakeHelper(kind, id) {
  return process.env.BRIQUE_FAKE_SETUP ? resolveCommand('node', [require('path').join(__dirname, '..', '..', 'test', 'fake-helper.js'), kind, id]) : null;
}

// winget is an « app execution alias » in WindowsApps: a link that stat() cannot follow, so findOnPath misses it.
function winget() {
  const found = findOnPath('winget');
  if (found) return found;
  const alias = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', 'winget.exe');
  try { if (alias && fs.lstatSync(alias)) return alias; } catch { /* Windows without winget */ }
  return null;
}

function has(id) {
  const p = PREREQS[id];
  if (!p) return false;
  if (process.env.BRIQUE_FAKE_SETUP) return fakeState().prereqs.includes(id);
  return Boolean(findOnPath(p.bin));
}

function status() {
  const out = {};
  for (const id of Object.keys(PREREQS)) out[id] = { name: PREREQS[id].name, url: PREREQS[id].url, installed: has(id) };
  out.winget = process.env.BRIQUE_FAKE_SETUP ? true : Boolean(winget());
  return out;
}

// The command a helper terminal runs; null when winget is missing (the guide then offers the download page).
function installCommand(id) {
  const p = PREREQS[id];
  if (!p) return null;
  if (process.env.BRIQUE_FAKE_SETUP) return fakeHelper('prereq', id);
  const file = winget();
  return file && { file, args: ['install', '-e', '--id', p.winget, '--source', 'winget',
    '--accept-source-agreements', '--accept-package-agreements'] };
}

// « Ton PC » (first step of the guide): Windows 64 bits, memory, room on the disk. Each line: { id, label, state:
// 'ok' | 'warn' | 'bad', detail }, then one verdict. Brique has no virtual machine: a modest PC is enough, so only what
// truly blocks is 'bad' (32-bit Windows, a full disk).
const GB = 1024 ** 3;
async function pcFacts(root, { statfs = fs.promises.statfs } = {}) {
  const fake = process.env.BRIQUE_FAKE_SETUP ? fakeState().pc : null;
  const ram = fake?.ramGb ?? os.totalmem() / GB;
  let free = fake?.freeGb ?? null;
  if (free == null) { try { const s = await statfs(path.parse(path.resolve(root)).root); free = (s.bavail * s.bsize) / GB; } catch { /* unknown */ } }
  const arch = fake?.arch ?? process.arch;
  const build = Number(String(fake?.release ?? os.release()).split('.')[2]) || 0;
  const round = (n) => String(Math.round(n * 10) / 10).replace('.', ',');
  const lines = [];
  const win = build >= 22000 ? 'Windows 11' : build >= 10240 ? 'Windows 10' : 'Windows';
  lines.push(arch === 'ia32'
    ? { id: 'windows', label: 'Système', state: 'bad', detail: `${win} 32 bits : il faut Windows 64 bits.` }
    : build && build < 10240
      ? { id: 'windows', label: 'Système', state: 'bad', detail: 'Windows trop ancien : il faut Windows 10 ou 11.' }
      : { id: 'windows', label: 'Système', state: 'ok', detail: `${win} 64 bits.` });
  lines.push(ram < 3.5
    ? { id: 'ram', label: 'Mémoire', state: 'warn', detail: `${round(ram)} Go : les IA vont être lentes. Ferme les autres programmes (navigateur, projets).` }
    : { id: 'ram', label: 'Mémoire', state: 'ok', detail: `${round(ram)} Go${ram < 7.5 ? ' : suffisant (ferme les gros programmes si ça rame)' : ''}.` });
  lines.push(free == null
    ? { id: 'disk', label: 'Disque', state: 'warn', detail: 'Place libre inconnue.' }
    : free < 2
      ? { id: 'disk', label: 'Disque', state: 'bad', detail: `Il reste ${round(free)} Go : libère au moins 5 Go (les IA et tes projets en ont besoin).` }
      : free < 8
        ? { id: 'disk', label: 'Disque', state: 'warn', detail: `Il reste ${round(free)} Go : ça suffit pour commencer, libère de la place bientôt.` }
        : { id: 'disk', label: 'Disque', state: 'ok', detail: `${round(free)} Go libres.` });
  const verdict = lines.some((l) => l.state === 'bad') ? 'bad' : lines.some((l) => l.state === 'warn') ? 'warn' : 'ok';
  return { lines, verdict, ramGb: ram, freeGb: free, arch, build };
}

module.exports = { PREREQS, has, status, installCommand, fakeState, fakeHelper, pcFacts };
