const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmpDir: tmp } = require('./tmp');
const { Versions } = require('../src/main/versions');
const { Espaces, dirOf, askAgent, runCommand } = require('../src/main/espaces');

const node = JSON.stringify(process.execPath);
function setup(files = {}) {
  const base = tmp('brique-espaces-');
  process.env.BRIQUE_ESPACES = path.join(base, 'espaces');
  const project = { id: 'site', name: 'Site', dir: path.join(base, 'projet') };
  const put = (dir, rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  put(project.dir, 'a.txt', 'un\ndeux\ntrois\n');
  put(project.dir, '.brique/guides/x.md', 'guide');
  put(project.dir, 'node_modules/lib/index.js', 'module.exports = 1;');
  put(project.dir, '.env', 'CLE=1');
  put(project.dir, '.gitignore', '.env\nnode_modules/\n');
  for (const [rel, text] of Object.entries(files)) put(project.dir, rel, text);
  const versions = new Versions();
  const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
  return { project, versions, espaces: new Espaces({ versions }), put, read };
}

test('two agents change the same file at once: both works land in the project', async () => {
  const { project, versions, espaces, put, read } = setup();
  const one = await espaces.open(project, 1);
  const two = await espaces.open(project, 2);
  assert.strictEqual(one, dirOf('site', 1));
  assert.strictEqual(read(one, '.brique/guides/x.md'), 'guide');
  assert.strictEqual(read(one, 'node_modules/lib/index.js'), 'module.exports = 1;');
  assert.strictEqual(read(one, '.env'), 'CLE=1');
  put(one, 'a.txt', 'UN\ndeux\ntrois\n');
  put(two, 'a.txt', 'un\ndeux\ntrois\nquatre\n');
  put(two, 'b.txt', 'neuf');
  assert.strictEqual(read(project.dir, 'a.txt'), 'un\ndeux\ntrois\n');
  assert.strictEqual((await espaces.finish(project, 1, 'Titre')).state, 'ajoute');
  const second = await espaces.finish(project, 2, 'Suite');
  assert.strictEqual(second.state, 'ajoute');
  assert.deepStrictEqual(second.files.sort(), ['a.txt', 'b.txt']);
  assert.strictEqual(read(project.dir, 'a.txt'), 'UN\ndeux\ntrois\nquatre\n');
  assert.strictEqual((await espaces.finish(project, 2, 'Rien')).state, 'rien');
  const { versions: list } = await versions.list(project);
  assert.deepStrictEqual(list.slice(0, 2).map((v) => v.message), ['Suite', 'Titre']);
  assert.ok(!fs.existsSync(path.join(project.dir, '.git')));
});

test('same lines changed: the agent is asked to settle it, then its work lands', async () => {
  const { project, espaces, put, read } = setup();
  const dir = await espaces.open(project, 1);
  put(dir, 'a.txt', 'un\nDEUX IA\ntrois\n');
  put(project.dir, 'a.txt', 'un\nDEUX CHEF\ntrois\n');
  const done = await espaces.finish(project, 1, 'Deux');
  assert.strictEqual(done.state, 'conflit');
  assert.match(askAgent(done), /a\.txt/);
  assert.strictEqual(read(project.dir, 'a.txt'), 'un\nDEUX CHEF\ntrois\n');
  assert.strictEqual((await espaces.finish(project, 1, 'Deux')).state, 'conflit'); // marks still there
  put(dir, 'a.txt', 'un\nDEUX CHEF IA\ntrois\n');
  assert.strictEqual((await espaces.finish(project, 1, 'Deux')).state, 'ajoute');
  assert.strictEqual(read(project.dir, 'a.txt'), 'un\nDEUX CHEF IA\ntrois\n');
});

const TEST = "const t=require('fs').readFileSync('a.txt','utf8');if(t.includes('casse')){console.log('attendu autre chose');process.exit(1)}";
test('failing tests keep the work out, even on the first failure, unless the person explicitly overrides', async () => {
  const files = { 'test.js': TEST, 'package.json': JSON.stringify({ scripts: { test: 'node test.js' } }) };
  const { project, espaces, put, read } = setup(files);
  const dir = await espaces.open(project, 1);
  put(dir, 'a.txt', 'bien\n');
  assert.strictEqual((await espaces.finish(project, 1, 'Bien')).tests, 'ok');
  put(dir, 'a.txt', 'casse\n');
  const done = await espaces.finish(project, 1, 'Casse');
  assert.strictEqual(done.state, 'tests');
  assert.match(askAgent(done), /attendu autre chose/);
  assert.strictEqual(read(project.dir, 'a.txt'), 'bien\n');
  assert.strictEqual((await espaces.finish(project, 1, 'Casse', { force: true })).state, 'ajoute');

  const other = setup({ ...files, 'a.txt': 'casse\n' });
  const copy = await other.espaces.open(other.project, 1);
  other.put(copy, 'b.txt', 'neuf');
  const said = await other.espaces.finish(other.project, 1, 'Neuf');
  assert.strictEqual(said.state, 'tests');
  assert.ok(!fs.existsSync(path.join(other.project.dir, 'b.txt')));
});

test('first change breaks or removes the tests of a working project', async () => {
  const { project, espaces, put, read } = setup({ 'test.js': TEST, 'package.json': JSON.stringify({ scripts: { test: 'node test.js' } }) });
  const dir = await espaces.open(project, 1);
  put(dir, 'a.txt', 'casse');
  assert.strictEqual((await espaces.finish(project, 1, 'Régression')).state, 'tests');
  put(dir, 'package.json', '{}');
  assert.strictEqual((await espaces.finish(project, 1, 'Sans tests')).state, 'attente');
  assert.strictEqual(read(project.dir, 'a.txt'), 'un\ndeux\ntrois\n');
});

test('the project changes while the tests run: looked at again before landing', async () => {
  const { project, espaces, put, read } = setup({ 'package.json': JSON.stringify({ scripts: { test: 'x' } }) });
  let runs = 0;
  espaces.runCommand = async () => { runs += 1; if (runs === 1) put(project.dir, 'c.txt', 'personne'); return { ok: true, output: '' }; };
  const dir = await espaces.open(project, 1);
  put(dir, 'b.txt', 'neuf');
  assert.strictEqual((await espaces.finish(project, 1, 'Neuf')).state, 'ajoute');
  assert.strictEqual(runs, 2);
  assert.strictEqual(read(dir, 'c.txt'), 'personne');
  assert.strictEqual(read(project.dir, 'b.txt'), 'neuf');
});

test('the person looks first: changes, accept, refuse', async () => {
  const { project, espaces, put, read } = setup();
  const dir = await espaces.open(project, 1);
  put(dir, 'b.txt', 'neuf\n');
  assert.strictEqual((await espaces.finish(project, 1, 'Neuf', { manual: true })).state, 'a-valider');
  assert.ok(!fs.existsSync(path.join(project.dir, 'b.txt')));
  const seen = await espaces.changes(project, 1);
  assert.deepStrictEqual(seen.files, [{ file: 'b.txt', plus: 1, minus: 0 }]);
  assert.match(seen.patch, /\+neuf/);
  assert.strictEqual((await espaces.refuse(project, 1)).state, 'refuse');
  assert.ok(!fs.existsSync(path.join(dir, 'b.txt')));
  put(dir, 'b.txt', 'mieux\n');
  await espaces.finish(project, 1, 'Mieux', { manual: true });
  assert.strictEqual((await espaces.finish(project, 1, 'Mieux')).state, 'ajoute');
  assert.strictEqual(read(project.dir, 'b.txt'), 'mieux\n');
});

test('a copy with work is kept, an empty one goes without touching what its links point to', async () => {
  const { project, espaces, put, read } = setup();
  const dir = await espaces.open(project, 1);
  put(dir, 'b.txt', 'neuf');
  assert.strictEqual(await espaces.close(project, 1), false);
  assert.strictEqual(await espaces.open(project, 1), dir);
  assert.strictEqual(read(dir, 'b.txt'), 'neuf');
  await espaces.refuse(project, 1);
  put(project.dir, 'c.txt', 'suite');
  await espaces.versions.save(project, 'Suite');
  await espaces.follow(project, 1);
  assert.strictEqual(read(dir, 'c.txt'), 'suite');
  assert.deepStrictEqual(espaces.numbers(project), [1]);
  assert.strictEqual(await espaces.close(project, 1), true);
  assert.ok(!fs.existsSync(dir));
  assert.strictEqual(read(project.dir, 'node_modules/lib/index.js'), 'module.exports = 1;');
  assert.strictEqual(read(project.dir, '.brique/guides/x.md'), 'guide');
  await espaces.open(project, 1);
  await espaces.removeAll('site');
  assert.strictEqual(read(project.dir, 'node_modules/lib/index.js'), 'module.exports = 1;');
});

test('a command that never ends is stopped', async () => {
  const done = await runCommand(`${node} -e "setInterval(()=>{},1000)"`, tmp('brique-cmd-'), { timeout: 500 });
  assert.deepStrictEqual([done.ok, done.late], [false, true]);
});

// Assemblage with fake terminals: a worker in copy 1.
function world(files) {
  const w = setup(files);
  const { Assemblage } = require('../src/main/assemblage');
  const meta = { kind: 'agent', projectId: 'site', agentId: 'codex', name: 'Codex', number: 2, espace: 1, teamName: 'ui' };
  const typed = [];
  const prefs = {};
  const ctx = {
    prefs: { get: (k) => prefs[k] }, send() {}, mcpBridge: null, taskLog: { running: new Map([['t2', {}]]) },
    terminals: { snapshot: (id) => (id === 't2' ? { meta } : null) },
    delivery: { push: (_id, text) => typed.push(text), deliver() {} },
    agentSessions: () => [{ id: 't2', status: 'ready', meta }],
  };
  const a = new Assemblage(ctx, w.espaces);
  const end = (request, status = 'done') => a.finish('t2', { project: w.project, entry: { agent: 'Codex #2', request, status } });
  return { ...w, a, typed, end, prefs, ctx };
}

test('a conflict goes back to the agent, and its report waits until the work is in', async () => {
  const w = world();
  const dir = await w.espaces.open(w.project, 1);
  const told = [];
  w.put(dir, 'a.txt', 'un\nIA\ntrois\n');
  w.put(w.project.dir, 'a.txt', 'un\nCHEF\ntrois\n');
  w.a.report('t2', (more) => told.push(more));
  await w.end('Tu es une aide. Ta tâche : Change la ligne 2 D’autres IA travaillent');
  assert.match(w.typed[0], /garde les deux intentions/);
  assert.deepStrictEqual(told, []);
  w.put(dir, 'a.txt', 'un\nCHEF IA\ntrois\n');
  await w.end('Brique : une autre IA…');
  assert.match(told[0], /^Brique a ajouté son travail au projet \(1 fichier\)/);
  assert.strictEqual((await w.versions.list(w.project)).versions[0].message, 'Codex #2 (ui) : Change la ligne 2');
  assert.strictEqual(w.typed.length, 1);
});

test('tests that stay broken: the agent tries twice, then the person decides', async () => {
  const w = world({ 'test.js': TEST, 'package.json': JSON.stringify({ scripts: { test: 'node test.js' } }) });
  const dir = await w.espaces.open(w.project, 1);
  w.put(dir, 'a.txt', 'bien\n');
  await w.end('Bien');
  w.put(dir, 'a.txt', 'casse\n');
  const told = [];
  w.a.report('t2', (more) => told.push(more));
  for (let i = 0; i < 3; i += 1) await w.end('Casse');
  assert.strictEqual(w.typed.length, 2);
  assert.match(told[0], /la personne décide/);
  const [c] = await w.a.list(w.project);
  assert.deepStrictEqual([c.state, c.asked, c.touched, c.message], ['tests', false, true, 'Codex #2 (ui) : Casse']);
  assert.strictEqual((await w.a.add(w.project, 1, c.message, { force: true })).state, 'ajoute');
});

test('an agent that stops leaves its work in its copy; a new agent gets a free number', async () => {
  const w = world();
  const dir = await w.espaces.open(w.project, 1);
  w.put(dir, 'b.txt', 'à moitié');
  await w.end('Moitié', 'stopped');
  assert.ok(!fs.existsSync(path.join(w.project.dir, 'b.txt')));
  assert.strictEqual(await w.a.place(w.project, { used: [2] }), 3);
  w.prefs.espaces = false;
  assert.strictEqual(await w.a.place(w.project), null);
});

test('the shared plan is told what became of a work: added, nothing, refused with its copy', async () => {
  const w = world();
  const told = [];
  w.a.ctx.equipe = { travail: (id, who, state) => told.push([id, who.espace, who.tag, state]) };
  const dir = await w.espaces.open(w.project, 1);
  w.put(dir, 'src/b.txt', 'b');
  w.put(w.project.dir, 'c.txt', 'c');
  assert.deepStrictEqual(await w.espaces.changedFiles(w.project, 1), ['src/b.txt']);
  assert.deepStrictEqual(await w.espaces.changedFiles(w.project), ['c.txt']);
  await w.end('B');
  await w.end('Rien');
  await w.a.leave(w.project, 1);
  assert.deepStrictEqual(told, [['site', 1, 'codex-2', 'ajoute'], ['site', 1, 'codex-2', 'rien'], ['site', 1, null, 'refuse']]);
});

test('parts: a folder holds its files, « scripts » is a folder like another', () => {
  const { keyOf, covers } = require('../src/main/equipe');
  assert.ok(covers(keyOf('src/ui/'), keyOf('src/ui/menu.js')));
  assert.ok(!covers(keyOf('src/ui'), keyOf('src/ui.js')));
  assert.notStrictEqual(keyOf('scripts/build.js'), keyOf('build.js'));
});

test('a late helper report includes the result of the completed merge', async () => {
  const w = world();
  const dir = await w.espaces.open(w.project, 1);
  w.put(dir, 'b.txt', 'livré');
  await w.end('Ajout');
  w.ctx.taskLog.running.clear();
  const told = [];
  w.a.report('t2', (more) => told.push(more));
  assert.match(told[0], /Brique a ajouté son travail au projet/);
});

// A program that works in a folder: Windows then refuses to remove it.
async function hold(t, dir) {
  const child = require('child_process').spawn(process.execPath, ['-e', 'console.log(1); setInterval(() => {}, 1000)'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] });
  t.after(() => child.kill());
  await new Promise((resolve) => { child.stdout.once('data', resolve); });
  return () => new Promise((resolve) => { child.once('exit', resolve); child.kill(); });
}
function refuse(t, dir, keeps) {
  const { rm } = fs.promises;
  t.mock.method(fs.promises, 'rm', async (target, opts) => {
    if (![dir, keeps && path.join(dir, keeps)].includes(target)) return rm(target, opts);
    throw Object.assign(new Error(`EPERM, Permission denied: ${dir}`), { code: 'EPERM' });
  });
}

test('a copy still used by another program never stops an AI from starting', async (t) => {
  const w = world({ 'src/b.txt': 'b' });
  const dir = await w.espaces.open(w.project, 1);
  const win = process.platform === 'win32';
  // Its folder is in use: emptied, then filled again.
  let free = null;
  if (win) free = await hold(t, dir); else refuse(t, dir);
  assert.strictEqual(await w.espaces.close(w.project, 1), true);
  assert.ok(fs.existsSync(dir));
  assert.strictEqual(await w.a.place(w.project), 1);
  assert.strictEqual(w.read(dir, 'src/b.txt'), 'b');
  assert.strictEqual(w.read(w.project.dir, 'node_modules/lib/index.js'), 'module.exports = 1;');
  await free?.();
  t.mock.restoreAll();

  // Something in it cannot go: another copy, also for an AI that comes back.
  if (win) free = await hold(t, path.join(dir, 'src')); else refuse(t, dir, 'src');
  fs.rmSync(path.join(dir, '.git'));
  assert.strictEqual(await w.a.place(w.project), 2);
  assert.strictEqual(await w.a.place(w.project, { wanted: 1, used: [1, 2] }), 3);
  await free?.();
  t.mock.restoreAll();
  assert.strictEqual(await w.a.place(w.project, { wanted: 1 }), 1);
});

test('an install in a copy never touches the node_modules of the project', async () => {
  const { project, espaces, put, read } = setup({ 'web/package.json': '{"scripts":{"prepare-tout":"npm ci && vite build","dev":"vite"}}', 'web/node_modules/x/index.js': 'x' });
  const { freeOutput } = require('../src/main/agent-hook');
  const links = (dir) => ['node_modules', 'web/node_modules'].map((d) => fs.existsSync(path.join(dir, d)));
  const run = (command, own, cwd = own) => freeOutput({ tool_name: 'Bash', tool_input: { command }, cwd }, { env: {}, dir: project.dir, own });
  const dir = await espaces.open(project, 1);
  for (const command of ['npm test', 'npm run dev', 'npx vite', 'ls node_modules', 'yarn build']) run(command, dir, path.join(dir, 'web'));
  assert.deepStrictEqual(links(dir), [true, true]);
  for (const command of ['npm ci', 'cd web && npm install left-pad', 'pnpm --silent add x', 'yarn', 'rm -rf node_modules', 'npm run prepare-tout']) {
    await espaces.link(project, dir);
    assert.deepStrictEqual(links(dir), [true, true]);
    run(command, dir, path.join(dir, 'web'));
    assert.deepStrictEqual(links(dir), [false, false], command);
  }
  run('npm ci', project.dir);
  assert.strictEqual(read(project.dir, 'node_modules/lib/index.js'), 'module.exports = 1;');
  assert.strictEqual(read(project.dir, 'web/node_modules/x/index.js'), 'x');

  // An AI whose commands are not seen has none, except while Brique runs the tests.
  await espaces.link(project, dir);
  await espaces.open(project, 1, { guarded: false });
  assert.deepStrictEqual(links(dir), [false, false]);
  put(project.dir, 'essai.js', 'require("lib")');
  put(project.dir, 'package.json', '{"scripts":{"test":"node essai.js"}}');
  const other = await espaces.open(project, 2, { guarded: false });
  put(other, 'n.txt', 'n');
  assert.strictEqual((await espaces.finish(project, 2, 'Neuf')).state, 'ajoute');
  assert.deepStrictEqual(links(other), [false, false]);
});

test('Autopilot respects the correction cap and stops retries while paused', async () => {
  const w = world({ 'test.js': TEST, 'package.json': JSON.stringify({ scripts: { test: 'node test.js' } }) });
  const dir = await w.espaces.open(w.project, 1);
  w.put(dir, 'a.txt', 'bien\n');
  await w.end('Bien');
  w.put(dir, 'a.txt', 'casse\n');
  const found = { m: { retries: 1 }, task: {} };
  const results = [];
  w.ctx.taches = { missionFor: () => found, check: () => true, done: (_, x) => results.push(x.state) };
  await w.end('Casse');
  await w.end('Casse');
  assert.equal(found.task.repairs, 1);
  assert.deepEqual(results, ['tests']);
  w.ctx.taches.check = () => false;
  await w.end('Casse');
  assert.equal(w.typed.length, 1);
  assert.deepEqual(results, ['tests', 'tests']);
});

test('Autopilot runs the command of a step itself: the work goes in only once it succeeds', async () => {
  const read = (file) => fs.readFileSync(path.join(w.project.dir, file), 'utf8');
  const w = world({ 'check.js': "process.exit(require('fs').readFileSync('a.txt','utf8').startsWith('bien')?0:1)" });
  const dir = await w.espaces.open(w.project, 1);
  const task = { critere: '`node check.js`' };
  const results = [];
  w.ctx.taches = { missionFor: () => ({ task, m: { retries: 1 } }), check: () => true, confirmed: () => { throw new Error('never asked'); }, done: (_, r) => results.push(r) };
  await w.end('Rien'); // no change, and it does not succeed
  assert.match(w.typed[0], /node check\.js/);
  await w.end('Rien');
  assert.deepStrictEqual([results[0].state, results[0].vide], ['tests', true]);
  w.put(dir, 'a.txt', 'mal\n');
  await w.end('Mal');
  assert.strictEqual(results.length, 1);
  assert.notStrictEqual(read('a.txt'), 'mal\n');
  w.put(dir, 'a.txt', 'bien\n');
  await w.end('Bien');
  assert.deepStrictEqual([results[1].state, read('a.txt')], ['ajoute', 'bien\n']);
  await w.end('Rien');
  assert.deepStrictEqual([results[2].state, results[2].checked], ['rien', true]);
});
