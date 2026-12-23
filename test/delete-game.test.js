const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');


const projects = require('../src/main/projects');
const { claudeFolder } = require('../src/main/task-log');
const { Terminals } = require('../src/main/terminals');
const { Inbox } = require('../src/main/inbox');
const { pcOnly, apiMap } = require('../src/main/remote');
const { removeGame, clearHistory, placesIn, gameFolder, claudeConversations, stopWatching, waitFree, removedIds } = require('../src/main/delete-game');

const FAST = { tries: 3, delay: 40 };
const isWin = process.platform === 'win32';

const tmpDir = (prefix = 'brique-suppr-') => require('./tmp').tmpDir(prefix);

// A game as Brique leaves it: brique.json, plan, memory, images, history.
function makeGame(root, id, name = id) {
  const dir = path.join(root, id);
  fs.mkdirSync(path.join(dir, '.brique'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'images', 'demandes'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'brique.json'), JSON.stringify({ name, createdAt: 1, agents: [] }));
  fs.writeFileSync(path.join(dir, 'PLAN.md'), '# Plan');
  fs.writeFileSync(path.join(dir, 'MEMOIRE.md'), '# Mémoire');
  fs.writeFileSync(path.join(dir, 'images', 'logo.png'), 'png');
  fs.writeFileSync(path.join(dir, '.brique', 'historique.json'), JSON.stringify([{ id: 'x', request: 'une tour', status: 'done' }]));
  return dir;
}

// The Recycle Bin for tests: moves into a folder and remembers what came, in order.
function fakeBin() {
  const dir = tmpDir('brique-corbeille-');
  const got = [];
  const trash = async (target) => {
    got.push(target);
    fs.renameSync(target, path.join(dir, `${got.length}-${path.basename(target)}`));
  };
  return { dir, got, trash, has: (name) => fs.readdirSync(dir).find((f) => f.replace(/^\d+-/, '') === name) };
}

// Terminals with the agents of two games; kill() answers later, like taskkill.
function fakeTerminals(sessions) {
  const killed = [];
  return {
    killed,
    list: (filter) => sessions.filter((s) => filter(s.meta)),
    kill: (id) => new Promise((resolve) => setTimeout(() => { killed.push(id); resolve(); }, 30)),
  };
}

test('delete game: the Claude conversations folder is the game path with every other sign as "-"', () => {
  assert.strictEqual(claudeFolder('C:\\Users\\Zoé\\Documents\\Brique\\mon-obby'), 'C--Users-Zo--Documents-Brique-mon-obby');
  const home = tmpDir();
  const root = tmpDir();
  const dir = makeGame(root, 'mon-obby');
  assert.strictEqual(claudeConversations(dir, home), null, 'Claude never worked in this game');
  const expected = path.join(home, '.claude', 'projects', claudeFolder(path.resolve(dir)));
  fs.mkdirSync(expected, { recursive: true });
  assert.strictEqual(claudeConversations(dir, home), expected);
  // Another game's folder is never taken for this one.
  makeGame(root, 'mon-obby-2');
  assert.strictEqual(claudeConversations(path.join(root, 'mon-obby-2'), home), null);
});

test('delete game: refuses ids and folders that are not a game directly inside the projects root', async () => {
  const root = tmpDir();
  const outside = tmpDir();
  makeGame(outside, 'ailleurs');
  fs.mkdirSync(path.join(root, 'pas-un-jeu'));
  const bin = fakeBin();
  for (const id of ['../ailleurs', '..', '.', '', null, undefined, 'a/b', 'a\\b', path.join(outside, 'ailleurs'), 'pas-un-jeu', 'introuvable', 'MAJ']) {
    assert.throws(() => gameFolder(id, root), /introuvable/, String(id));
    await assert.rejects(removeGame(id, { root, trash: bin.trash, waitOptions: FAST }), /introuvable/, String(id));
  }
  // A link inside the root that points to a game somewhere else (a junction needs no admin rights on Windows).
  fs.symlinkSync(path.join(outside, 'ailleurs'), path.join(root, 'lien'), isWin ? 'junction' : 'dir');
  assert.ok(projects.get('lien', root), 'the link looks like a game');
  await assert.rejects(removeGame('lien', { root, trash: bin.trash, waitOptions: FAST }), /propre dossier/);
  await assert.rejects(clearHistory('lien', { root, trash: bin.trash, waitOptions: FAST }), /propre dossier/);
  assert.deepStrictEqual(bin.got, [], 'nothing went to the Recycle Bin');
  assert.ok(fs.existsSync(path.join(outside, 'ailleurs', 'brique.json')), 'the game elsewhere is untouched');
  await assert.rejects(removeGame('mon-jeu', { root }), /Corbeille indisponible/);
});

test('delete game: agents stopped, watchers closed, folder then Claude conversations moved to the Recycle Bin', async () => {
  const root = tmpDir();
  const home = tmpDir();
  const dir = makeGame(root, 'tycoon-pizza', 'Tycoon Pizza');
  makeGame(root, 'autre-jeu');
  const claude = path.join(home, '.claude', 'projects', claudeFolder(path.resolve(dir)));
  fs.mkdirSync(claude, { recursive: true });
  fs.writeFileSync(path.join(claude, 'conversation.jsonl'), '{}\n');
  const terminals = fakeTerminals([
    { id: 't1', meta: { kind: 'agent', projectId: 'tycoon-pizza' } },
    { id: 't2', meta: { kind: 'agent', projectId: 'autre-jeu' } },
    { id: 't3', meta: { kind: 'agent', projectId: 'tycoon-pizza' } },
    { id: 't4', meta: { kind: 'install', agentId: 'codex' } },
  ]);
  const order = [];
  const bin = fakeBin();
  const done = await removeGame('tycoon-pizza', {
    root, home, terminals,
    beforeStop: (id) => order.push(`before ${id}`),
    // First: no request file of its agents starts anything more while they stop.
    unwatch: (id) => order.push(`unwatch ${id}`),
    settle: () => new Promise((r) => setTimeout(() => { order.push(`settled after ${terminals.killed.join(',')}`); r(); }, 20)),
    trash: async (target) => { order.push(`trash ${path.basename(target)}`); await bin.trash(target); },
    waitOptions: FAST,
  });
  assert.deepStrictEqual(terminals.killed.sort(), ['t1', 't3'], 'only this game\'s agents');
  assert.deepStrictEqual(order, ['unwatch tycoon-pizza', 'before t1', 'before t3', 'settled after t1,t3',
    'trash tycoon-pizza', `trash ${path.basename(claude)}`]);
  assert.deepStrictEqual(done, { id: 'tycoon-pizza', name: 'Tycoon Pizza', dir, folder: 'tycoon-pizza', stopped: 2, claude: { moved: true } });
  // Moved, never deleted: everything is in the Recycle Bin.
  assert.ok(!fs.existsSync(dir) && !fs.existsSync(claude));
  const moved = path.join(bin.dir, bin.has('tycoon-pizza'));
  for (const file of ['brique.json', 'PLAN.md', 'MEMOIRE.md', 'images/logo.png', '.brique/historique.json']) assert.ok(fs.existsSync(path.join(moved, file)), file);
  assert.ok(fs.existsSync(path.join(bin.dir, bin.has(path.basename(claude)), 'conversation.jsonl')));
  assert.ok(fs.existsSync(path.join(root, 'autre-jeu', 'brique.json')), 'the other game stays');
  assert.deepStrictEqual(projects.list(root).map((p) => p.id), ['autre-jeu']);
  // Its name is never given again: a new game would resume the conversations that stay (Codex).
  assert.deepStrictEqual(removedIds(root), ['tycoon-pizza']);
  assert.strictEqual(projects.create({ name: 'Tycoon Pizza' }, root).id, 'tycoon-pizza-2');
  await assert.rejects(removeGame('tycoon-pizza', { root, home, trash: bin.trash, waitOptions: FAST }), /introuvable/);
});

test('delete game: a refused Recycle Bin changes nothing; failed conversations do not bring the game back', async () => {
  const root = tmpDir();
  const home = tmpDir();
  const dir = makeGame(root, 'obby');
  await assert.rejects(removeGame('obby', { root, home, trash: async () => { throw new Error('Operation was aborted'); }, waitOptions: FAST }), /Rien n’a été supprimé/);
  await assert.rejects(removeGame('obby', { root, home, trash: async () => {}, waitOptions: FAST }), /Rien n’a été supprimé/, 'trash said yes but the folder is still there');
  assert.ok(fs.existsSync(path.join(dir, 'brique.json')));
  assert.deepStrictEqual(removedIds(root), []);

  const claude = path.join(home, '.claude', 'projects', claudeFolder(path.resolve(dir)));
  fs.mkdirSync(claude, { recursive: true });
  const bin = fakeBin();
  const done = await removeGame('obby', {
    root, home, waitOptions: FAST,
    trash: async (target) => { if (target === claude) throw new Error('nope'); await bin.trash(target); },
  });
  assert.ok(!fs.existsSync(dir), 'the game is gone');
  assert.strictEqual(done.claude.moved, false);
  assert.match(done.claude.error, /restent sur l’ordinateur/);
  assert.ok(fs.existsSync(claude));
});

test('delete game: Windows keeps a folder while a program works in it, until Terminals.kill has stopped it', async () => {
  const root = tmpDir();
  const dir = makeGame(root, 'zombies');
  // Started for real (it says so): Windows opens a program's working folder while it starts.
  const child = spawn(process.execPath, ['-e', 'process.stdout.write("pret"); setTimeout(() => {}, 60000)'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((r) => child.stdout.once('data', r));
  try {
    if (isWin) {
      assert.strictEqual(await waitFree(dir, FAST), false, 'held by the program');
      await assert.rejects(removeGame('zombies', { root, trash: fakeBin().trash, waitOptions: FAST }), /Un programme utilise encore/);
      assert.ok(fs.existsSync(path.join(dir, 'images', 'logo.png')), 'nothing moved');
    }
    // The real Terminals.kill (taskkill /T /F on Windows) on a terminal whose program is that child.
    const pty = new EventEmitter();
    Object.assign(pty, { pid: child.pid, onData: (fn) => pty.on('data', fn), onExit: (fn) => pty.on('exit', fn), write() {}, resize() {}, kill: () => child.kill() });
    const terminals = new Terminals(() => pty);
    const { id } = terminals.start({ command: { file: 'x', args: [] }, cwd: dir, meta: { kind: 'agent', projectId: 'zombies' } });
    const bin = fakeBin();
    const done = await removeGame('zombies', { root, terminals, trash: bin.trash, waitOptions: { tries: 20, delay: 150 } });
    assert.strictEqual(done.stopped, 1);
    assert.strictEqual(terminals.list().length, 0);
    assert.ok(!fs.existsSync(dir) && bin.has('zombies'));
    assert.ok(!terminals.sessions.has(id));
    terminals.killAll();
  } finally {
    child.kill();
  }
});

test('delete game: Brique\'s own watchers hold the folder until they are closed', async () => {
  const root = tmpDir();
  const dir = makeGame(root, 'simulator');
  fs.mkdirSync(path.join(dir, 'equipe', 'demandes'), { recursive: true });
  const watcher = fs.watch(path.join(dir, 'images', 'demandes'), () => {});
  watcher.on('error', () => {});
  const inbox = new Inbox(path.join(dir, 'equipe', 'demandes'), { onItem() {} }).start();
  const other = new Inbox(path.join(dir, 'modeles', 'demandes'), { onItem() {} }).start();
  const keep = { close: () => assert.fail('another game\'s watcher closed') };
  const maps = [new Map([['simulator', watcher], ['autre', keep]]), new Map([['simulator', [inbox, other]]]), undefined, new Map()];
  if (isWin) assert.strictEqual(await waitFree(dir, FAST), false, 'held by the watchers');
  stopWatching('simulator', maps);
  assert.ok(!maps[0].has('simulator') && maps[0].has('autre') && !maps[1].has('simulator'));
  assert.strictEqual(await waitFree(dir, FAST), true);
  stopWatching('simulator', maps); // twice is fine
});

test('clear history: the task list goes to the Recycle Bin, once', async () => {
  const root = tmpDir();
  const dir = makeGame(root, 'course');
  const bin = fakeBin();
  assert.strictEqual(await clearHistory('course', { root, trash: bin.trash, waitOptions: FAST }), true);
  assert.ok(!fs.existsSync(path.join(dir, '.brique', 'historique.json')));
  assert.match(fs.readFileSync(path.join(bin.dir, bin.has('historique.json')), 'utf8'), /une tour/);
  assert.ok(fs.existsSync(path.join(dir, 'brique.json')) && fs.existsSync(path.join(dir, 'PLAN.md')), 'only the history');
  assert.strictEqual(await clearHistory('course', { root, trash: bin.trash, waitOptions: FAST }), false, 'already empty');
  fs.mkdirSync(path.join(dir, '.brique', 'historique.json'));
  await assert.rejects(clearHistory('course', { root, trash: bin.trash, waitOptions: FAST }), /pas un fichier normal/);
  await assert.rejects(clearHistory('../course', { root, trash: bin.trash, waitOptions: FAST }), /introuvable/);
  assert.strictEqual(bin.got.length, 1);
});

test('delete game: PC only, reached through window.brique.deleteGame', () => {
  // Both fill the PC's Recycle Bin, the only way back: never from a tablet.
  assert.ok(pcOnly('projects:remove') && pcOnly('history:clear'));
  assert.ok(!pcOnly('projects:list') && !pcOnly('history:list'));
  const map = apiMap(fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'preload.js'), 'utf8'));
  assert.deepStrictEqual(map['deleteGame.remove'], ['call', 'projects:remove']);
  assert.deepStrictEqual(map['deleteGame.clearHistory'], ['call', 'history:clear']);
  assert.deepStrictEqual(map['deleteGame.onRemoved'], ['on', 'projects:removed']);
});

test('delete game: an agent that starts while the others stop is stopped too', async () => {
  const root = tmpDir();
  makeGame(root, 'equipe');
  const sessions = [{ id: 't1', meta: { kind: 'agent', projectId: 'equipe' } }];
  const killed = [];
  const terminals = {
    list: (filter) => sessions.filter((s) => filter(s.meta) && !killed.includes(s.id)),
    kill: (id) => new Promise((resolve) => setTimeout(() => {
      killed.push(id);
      // The chief's last team request started a helper meanwhile: it would hold the folder.
      if (id === 't1') sessions.push({ id: 't2', meta: { kind: 'agent', projectId: 'equipe' } });
      resolve();
    }, 20)),
  };
  const before = [];
  const done = await removeGame('equipe', { root, terminals, beforeStop: (id) => before.push(id), trash: fakeBin().trash, waitOptions: FAST });
  assert.deepStrictEqual(killed, ['t1', 't2']);
  assert.deepStrictEqual(before, ['t1', 't2'], 'each one shown as stopped');
  assert.strictEqual(done.stopped, 2);
});

test('delete game: no agent starts in it and it does not open while it is being deleted', () => {
  const { startAgentFor } = require('../src/main/ipc/terminals');
  const removing = new Set(['tour']);
  assert.throws(() => startAgentFor({ removing }, { projectId: 'tour', agentId: 'claude' }), /en train d’être supprimé/);
  const handlers = new Map();
  require('../src/main/ipc/projects').register({ handle: (channel, fn) => handlers.set(channel, fn), listen: () => {}, watchProject: () => {}, removing });
  assert.throws(() => handlers.get('projects:open')('tour'), /en train d’être supprimé/);
});

