// « Supprimer ce projet » (Accueil) and « Vider l’historique »: what goes is moved to the Windows Recycle Bin, so the
// person can get it back, never deleted for good:
// - the game folder (plan, memory, images, history…), only a real folder directly inside the projects root;
// - Claude Code's conversations of that folder (~/.claude/projects/<folder>). Codex files the sessions of every game
//   together by date (~/.codex/sessions): those stay.
// Windows refuses to move a folder that a program still holds, and for an open file it even shows a misleading
// « droits d’administrateur » window (seen on Windows 11). So the game's agents are stopped and Brique's own watchers
// closed first, then Brique waits, without any window, until the folder can move, and only then asks Windows.
const fs = require('fs');
const os = require('os');
const path = require('path');
const projects = require('./projects');
const linked = require('./linked');
const { claudeFolder } = require('./task-log');

// Names of deleted games, in the projects root: never given to a new game (projects.js), or its AIs would resume the
// old conversations that stay on the PC (Codex « resume --last » looks for the same folder).
const REMOVED = '.brique-supprimes.json';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// A step that may hang (a program that never stops): waited for, ms at most.
function within(promise, ms) {
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(resolve, ms); });
  return Promise.race([Promise.resolve(promise).catch(() => {}), late]).finally(() => clearTimeout(timer));
}
const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

const MESSAGES = {
  game: {
    busy: 'Un programme utilise encore le dossier du projet (un fichier ouvert, une fenêtre de l’Explorateur…). Ferme-le, puis réessaie : rien n’a été supprimé.',
    failed: 'Windows n’a pas pu mettre le projet à la Corbeille (il est peut-être trop gros pour elle). Rien n’a été supprimé.',
  },
  claude: {
    busy: 'Les conversations de Claude de ce projet sont encore ouvertes dans un programme : elles restent sur l’ordinateur.',
    failed: 'Windows n’a pas pu mettre les conversations de Claude de ce projet à la Corbeille : elles restent sur l’ordinateur.',
  },
  conversation: {
    busy: 'Un programme utilise encore cette conversation : réessaie dans un instant.',
    failed: 'Windows n’a pas pu mettre cette conversation à la Corbeille. Rien n’a été supprimé.',
  },
  history: {
    busy: 'L’historique est en train d’être écrit : réessaie dans un instant.',
    failed: 'Windows n’a pas pu mettre l’historique à la Corbeille.',
  },
};

function linkedProject(id, root) {
  const project = typeof id === 'string' ? projects.get(id, root) : null;
  return project?.linked ? project : null;
}

// The game, only when its folder is a real folder (not a link to somewhere else) directly inside the projects root.
function gameFolder(id, root) {
  const project = typeof id === 'string' ? projects.get(id, root) : null;
  if (!project) throw new Error('Ce projet est introuvable.');
  let inside = false;
  try {
    const st = fs.lstatSync(project.dir);
    const real = fs.realpathSync.native(project.dir);
    inside = st.isDirectory() && !st.isSymbolicLink() && samePath(path.dirname(real), fs.realpathSync.native(root));
  } catch { /* gone meanwhile */ }
  if (!inside) throw new Error('Brique ne supprime que les projets rangés dans son propre dossier.');
  return project;
}

// Where Claude Code keeps the conversations of a folder: its path with every other sign as "-"
// (C:\Users\Zoé\Documents\Brique\mon-obby → C--Users-Zo--Documents-Brique-mon-obby). Null when Claude never worked there.
function claudeConversations(dir, home = os.homedir()) {
  const name = claudeFolder(path.resolve(dir));
  if (!/[a-z0-9]/i.test(name)) return null;
  const folder = path.join(home, '.claude', 'projects', name);
  try {
    const st = fs.lstatSync(folder);
    return st.isDirectory() && !st.isSymbolicLink() ? folder : null;
  } catch {
    return null;
  }
}

// Closes what watches one game's folders: maps of projectId → fs watcher | Inbox | [Inbox] (main.js watchProject).
function stopWatching(projectId, maps) {
  for (const map of maps) {
    const held = map?.get(projectId);
    if (!held) continue;
    map.delete(projectId);
    for (const w of [].concat(held)) {
      try { if (typeof w.stop === 'function') w.stop(); else w.close(); } catch { /* already closed */ }
    }
  }
}

// True when nothing holds the folder (or file): it is renamed there and back. Only Brique knows the second name, so no
// program can open anything under it in between.
async function movable(target) {
  const probe = `${target}.verif-${process.pid}-${Date.now().toString(36)}`;
  try { fs.renameSync(target, probe); } catch { return false; }
  for (let i = 0; ; i++) {
    try { fs.renameSync(probe, target); return true; } catch {
      if (i >= 40) throw new Error(`Le dossier s’appelle maintenant « ${path.basename(probe)} » : renomme-le « ${path.basename(target)} ».`);
      await wait(250);
    }
  }
}

// Programs that were just stopped let go of the folder a moment later: wait a few seconds at most.
async function waitFree(target, { tries = 20, delay = 300 } = {}) {
  for (let i = 0; i < tries; i++) {
    if (await movable(target)) return true;
    if (i < tries - 1) await wait(delay);
  }
  return false;
}

// One call to the Recycle Bin, once nothing holds the target (a second call would show Windows' window again).
async function toRecycleBin(target, trash, what, waitOptions) {
  const text = MESSAGES[what];
  if (!(await waitFree(target, waitOptions))) throw new Error(text.busy);
  try {
    await trash(target);
  } catch {
    throw new Error(text.failed);
  }
  if (fs.existsSync(target)) throw new Error(text.failed);
}

function removedIds(root) {
  try {
    const ids = JSON.parse(fs.readFileSync(path.join(root, REMOVED), 'utf8'));
    return Array.isArray(ids) ? ids.map(String) : [];
  } catch {
    return [];
  }
}

function rememberRemoved(root, id) {
  const ids = removedIds(root).filter((x) => x !== id);
  ids.push(id);
  try { fs.writeFileSync(path.join(root, REMOVED), JSON.stringify(ids.slice(-1000))); } catch { /* the name may come back: not worse than before */ }
}

// Everything « Supprimer ce projet » does, in this order:
// 1. closes Brique's own watchers of the game (and stops its drawings): no request of its agents starts anything more;
// 2. stops the game's agents and what they started (MCP servers…): a program working in the folder holds it.
//    One that started meanwhile is stopped too;
// 3. cancels what would still write there (settle: the map, a test being played), so nothing brings the folder back;
// 4. the folder to the Recycle Bin, then Claude's conversations (if that fails, the game is still gone: said in done).
// dossier: an opened folder goes to the Recycle Bin too, when the person ticked it; else it is only taken off the list.
// options: root, home, terminals (list / kill), beforeStop(sessionId), unwatch(projectId), settle() → promise,
// trash(target) → promise (Electron's shell.trashItem), waitOptions (tests).
async function removeGame(id, { root, home = os.homedir(), terminals = null, beforeStop = () => {}, unwatch = () => {}, settle = () => null, trash, waitOptions, dossier = false } = {}) {
  if (typeof trash !== 'function') throw new Error('Corbeille indisponible.');
  const folder = linkedProject(id, root);
  // Never a folder too wide or that is not where the list says any more.
  if (folder && dossier) linked.checked(folder.dir, root, home);
  const project = folder || gameFolder(id, root);
  const claude = claudeConversations(project.dir, home);

  unwatch(project.id);
  const stopped = [];
  for (let round = 0; terminals && round < 3; round++) {
    const fresh = terminals.list((meta) => meta?.projectId === project.id).filter((s) => !stopped.some((x) => x.id === s.id));
    if (!fresh.length) break;
    stopped.push(...fresh);
    for (const s of fresh) { try { beforeStop(s.id); } catch { /* bookkeeping only */ } }
    await within(Promise.all(fresh.map((s) => terminals.kill(s.id))), 8000);
  }

  await within(Promise.resolve().then(settle), 15000);

  // The person's own folder: only taken off Brique's list, every file stays.
  if (folder) {
    if (dossier) await toRecycleBin(project.dir, trash, 'game', waitOptions);
    linked.forget(root, project.id);
    if (dossier && claude) await toRecycleBin(claude, trash, 'claude', waitOptions).catch(() => {});
    return { id: project.id, name: project.name, dir: project.dir, linked: true, corbeille: dossier, stopped: stopped.length, claude: null };
  }
  await toRecycleBin(project.dir, trash, 'game', waitOptions);
  rememberRemoved(root, project.id);
  const done = { id: project.id, name: project.name, dir: project.dir, folder: path.basename(project.dir), stopped: stopped.length, claude: null };
  if (claude) {
    try {
      await toRecycleBin(claude, trash, 'claude', waitOptions);
      done.claude = { moved: true };
    } catch (err) {
      done.claude = { moved: false, error: err.message };
    }
  }
  return done;
}

// « Vider l’historique »: the game's task list (.brique/historique.json, task-log.js) to the Recycle Bin.
// False when there was nothing to clear.
async function clearHistory(projectId, { root, trash, waitOptions } = {}) {
  if (typeof trash !== 'function') throw new Error('Corbeille indisponible.');
  const project = linkedProject(projectId, root) || gameFolder(projectId, root);
  const file = path.join(project.dir, '.brique', 'historique.json');
  let st;
  try { st = fs.lstatSync(file); } catch { return false; }
  if (!st.isFile()) throw new Error('L’historique de ce projet n’est pas un fichier normal : Brique n’y touche pas.');
  await toRecycleBin(file, trash, 'history', waitOptions);
  return true;
}

module.exports = { removeGame, clearHistory, gameFolder, claudeConversations, stopWatching, waitFree, toRecycleBin, removedIds, REMOVED };
