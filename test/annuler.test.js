const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmpDir } = require('./tmp');
const { Versions } = require('../src/main/versions');
const { Espaces } = require('../src/main/espaces');

function setup() {
  const base = tmpDir('brique-annuler-');
  process.env.BRIQUE_ESPACES = path.join(base, 'espaces');
  const project = { id: 'site', name: 'Site', dir: path.join(base, 'projet') };
  const put = (rel, text, dir = project.dir) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  const read = (rel) => fs.readFileSync(path.join(project.dir, rel), 'utf8');
  const has = (rel) => fs.existsSync(path.join(project.dir, rel));
  put('a.txt', 'un\ndeux\ntrois\nquatre\ncinq\nsix\n');
  const versions = new Versions();
  const undo = async (slot) => { const plan = await versions.undoPlan(project, slot); return { plan, done: await versions.undo(project, slot, plan.hash) }; };
  return { project, versions, put, read, has, undo };
}

test('annuler: the last work of an agent goes, then comes back', async () => {
  const { project, versions, put, read, has, undo } = setup();
  await versions.open(project);
  assert.strictEqual(await versions.undoPlan(project, 'chef'), null);
  put('avant.txt', 'garde');
  await versions.save(project, 'Claude #1 : avant', 'chef t1');
  put('a.txt', 'UN\ndeux\ntrois\nquatre\ncinq\nsix\n');
  put('src/menu.js', 'menu');
  await versions.save(project, 'Claude #1 : menu', 'chef t2');
  const { plan, done } = await undo('chef');
  assert.strictEqual(plan.does, 'annule');
  assert.strictEqual(plan.message, 'Claude #1 : menu');
  assert.deepStrictEqual(plan.files, [{ file: 'a.txt', change: 'M' }, { file: 'src/menu.js', change: 'D' }]);
  assert.deepStrictEqual(done.files, ['a.txt', 'src/menu.js']);
  assert.ok(read('a.txt').startsWith('un\n'));
  assert.ok(!has('src/menu.js') && has('avant.txt'), 'only the last request');
  const { versions: list } = await versions.list(project);
  assert.strictEqual(list[0].message, 'Annulé : Claude #1 : menu');
  // Undone again: the work is back; and so on.
  const again = await undo('chef');
  assert.strictEqual(again.plan.does, 'remet');
  assert.strictEqual(read('src/menu.js'), 'menu');
  assert.ok(read('a.txt').startsWith('UN\n'));
  assert.strictEqual((await versions.list(project)).versions[0].message, 'Remis : Claude #1 : menu');
  assert.strictEqual((await undo('chef')).plan.does, 'annule');
  assert.ok(!has('src/menu.js'));
});

test('annuler: what another agent and the person did since stays', async () => {
  const { project, versions, put, read, undo } = setup();
  await versions.open(project);
  const espaces = new Espaces({ versions });
  const dir = await espaces.open(project, 1);
  put('a.txt', 'UN\ndeux\ntrois\nquatre\ncinq\nsix\n', dir);
  assert.strictEqual((await espaces.finish(project, 1, 'Codex #2 : titre', { by: 'aide t1' })).state, 'ajoute');
  put('a.txt', 'UN\ndeux\ntrois\nquatre\ncinq\nSIX\n');
  await versions.save(project, 'Claude #1 : fin', 'chef t2');
  put('notes.txt', 'à la main, pas encore dans une version');
  const { done } = await undo('aide');
  assert.deepStrictEqual(done.files, ['a.txt']);
  assert.strictEqual(read('a.txt'), 'un\ndeux\ntrois\nquatre\ncinq\nSIX\n');
  assert.ok(read('notes.txt').startsWith('à la main'));
  // The agent's copy follows before its next request.
  await espaces.follow(project, 1);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), read('a.txt'));
});

test('annuler: same lines changed since, nothing moves', async () => {
  const { project, versions, put, read, undo } = setup();
  await versions.open(project);
  put('a.txt', 'UN\ndeux\ntrois\nquatre\ncinq\nsix\n');
  put('b.txt', 'b');
  await versions.save(project, 'Claude #1 : titre', 'chef t1');
  put('a.txt', 'UN BIS\ndeux\ntrois\nquatre\ncinq\nsix\n');
  await versions.save(project, 'Codex #2 : titre', 'aide t2');
  const before = (await versions.list(project)).versions.length;
  const { plan, done } = await undo('chef');
  assert.deepStrictEqual(plan.conflict, ['a.txt']);
  assert.deepStrictEqual(done, { conflict: ['a.txt'] });
  assert.ok(read('a.txt').startsWith('UN BIS\n') && read('b.txt') === 'b');
  assert.strictEqual((await versions.list(project)).versions.length, before);
});

test('annuler: a request cut in several versions goes whole, a stale yes is refused', async () => {
  const { project, versions, put, has } = setup();
  await versions.open(project);
  const espaces = new Espaces({ versions });
  const dir = await espaces.open(project, 1);
  // The chief is at work in the project when another agent's work arrives.
  versions.working = () => ({ by: 'chef t1', name: 'Claude #1 : deux fichiers' });
  put('chef-1.txt', '1');
  put('aide.txt', 'aide', dir);
  await espaces.finish(project, 1, 'Codex #2 : aide', { by: 'aide t2' });
  assert.strictEqual((await versions.list(project)).versions[1].message, 'Claude #1 : deux fichiers (en cours)');
  versions.working = () => null;
  put('chef-2.txt', '2');
  await versions.save(project, 'Claude #1 : deux fichiers', 'chef t1');
  const plan = await versions.undoPlan(project, 'chef');
  assert.deepStrictEqual(plan.files.map((f) => f.file), ['chef-1.txt', 'chef-2.txt']);
  assert.strictEqual(plan.message, 'Claude #1 : deux fichiers');
  put('chef-3.txt', '3');
  await versions.save(project, 'Claude #1 : encore', 'chef t3');
  await assert.rejects(versions.undo(project, 'chef', plan.hash), /recommence/);
  await versions.undo(project, 'chef', (await versions.undoPlan(project, 'chef')).hash);
  assert.ok(!has('chef-3.txt') && has('chef-1.txt') && has('aide.txt'));
});

test('annuler: the first version of a project and a return to an old one are nobody’s work', async () => {
  const { project, versions, put } = setup();
  await versions.save(project, 'Claude #1 : tout', 'chef t1');
  assert.strictEqual(await versions.undoPlan(project, 'chef'), null);
  const first = (await versions.list(project)).versions[0].hash;
  put('b.txt', 'b');
  await versions.save(project, 'à la main');
  versions.working = () => ({ by: 'chef t2', name: 'x' });
  await versions.restore(project, first);
  assert.strictEqual(await versions.undoPlan(project, 'chef'), null);
});

test('before a message: the version of just before, whoever changed things since', async () => {
  const { project, versions, put, read, has } = setup();
  await versions.open(project);
  const asked = Date.now() + 60000;
  assert.strictEqual(await versions.before(project, asked), null, 'nothing since');
  const by = (slot, ms) => `${slot} ${(asked + ms).toString(36)}-1`;
  put('avant.txt', 'garde');
  await versions.save(project, 'avant', by('chef', -30000));
  put('a.txt', 'changé');
  await versions.save(project, 'demande', by('chef', 100));
  put('autre.txt', 'x');
  await versions.save(project, 'une autre IA', by('aide', 9000));
  const back = await versions.before(project, asked);
  assert.deepStrictEqual(back.files, [{ change: 'M', file: 'a.txt' }, { change: 'D', file: 'autre.txt' }]);
  await versions.restore(project, back.hash);
  assert.ok(read('a.txt').startsWith('un\n') && has('avant.txt') && !has('autre.txt'));
});
