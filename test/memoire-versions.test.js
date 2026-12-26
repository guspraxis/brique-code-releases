const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { tmpDir } = require('./tmp');
const { Versions } = require('../src/main/versions');
const memory = require('../src/main/memoire-versions');

function game() {
  const dir = tmpDir();
  const project = { dir, id: 'm' };
  const write = (name, value) => fs.writeFileSync(path.join(dir, name), value);
  const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
  fs.mkdirSync(path.join(dir, 'memoire-ia'));
  write('memoire-ia/plan.md', 'premier plan');
  write('memoire-ia/accueil.md', 'ancien');
  write('app.js', 'début');
  return { dir, project, write, read, v: new Versions() };
}

test('versions : modifier la mémoire seule, restaurer chaque partie et revenir en arrière', async () => {
  const { dir, project: p, v, write, read } = game();
  const first = await v.save(p, 'initiale');
  write('memoire-ia/index.md', 'généré');
  assert.equal(await v.save(p, 'rien'), null);
  write('memoire-ia/accueil.md', 'nouveau');
  const second = await v.save(p, 'mémoire seule');
  assert.ok(second.hash !== first.hash);
  assert.deepEqual(await v.files(p, second.hash), []);
  write('app.js', 'suite');
  write('memoire-ia/regles.md', 'une règle');
  write('memoire-ia/plan.md', 'deuxième plan');
  write('.brique/memoire-archive.md', 'ligne');
  write('.brique/historique.json', '[]');
  write('.brique/rappel.json', '{"budget":900}');
  await v.restore(p, first.hash, '', 'memory');
  const list = (await v.list(p)).versions;
  assert.equal(list.length, 4);
  assert.ok(list.every((x) => x.memory));
  assert.equal(read('app.js'), 'suite');
  assert.equal(read('memoire-ia/accueil.md'), 'ancien');
  assert.ok(!fs.existsSync(path.join(dir, 'memoire-ia/regles.md')));
  assert.equal(read('.brique/historique.json'), '[]');
  await v.restore(p, second.hash);
  assert.equal(read('app.js'), 'début');
  assert.equal(read('memoire-ia/accueil.md'), 'ancien');
  await v.restore(p, list[1].hash, '', 'both');
  assert.equal(read('app.js'), 'suite');
  assert.equal(read('memoire-ia/plan.md'), 'deuxième plan');
  assert.equal(read('memoire-ia/regles.md'), 'une règle');
  assert.equal(read('.brique/memoire-archive.md'), 'ligne');
  assert.equal(read('.brique/rappel.json'), '{"budget":900}');
});

test('versions : anciennes versions, données illisibles et modifications concurrentes', async () => {
  const { dir, project: p, v, write, read } = game();
  const { hash } = await v.save(p, 'un');
  const file = memory.manifest(dir, hash);
  const content = fs.readFileSync(file, 'utf8');
  write('app.js', 'deux');
  await v.save(p, 'deux');
  fs.writeFileSync(file, '{');
  await assert.rejects(v.restore(p, hash, '', 'both'), /endommagée/);
  assert.equal(read('app.js'), 'deux');
  fs.unlinkSync(file);
  assert.ok(!(await v.list(p)).versions[1].memory);
  await v.restore(p, hash);
  assert.equal(read('app.js'), 'début');
  fs.writeFileSync(file, content);
  const before = memory.collect(dir);
  write('memoire-ia/plan.md', 'à garder');
  assert.throws(() => memory.apply(dir, before, memory.read(dir, hash)), /changé/);
  assert.equal(read('memoire-ia/plan.md'), 'à garder');
});

test('une restauration écarte les tâches futures des rappels sans effacer l’historique', async () => {
  const { project: p, dir, v, write, read } = game();
  const { tasks } = require('../src/main/souvenirs');
  const a = await v.save(p, 'état ancien');
  await new Promise((resolve) => setTimeout(resolve, 10));
  const history = JSON.stringify([{ at: Date.now(), request: 'Fonctionnalité du futur', status: 'done' }]);
  write('.brique/historique.json', history);
  write('app.js', 'après');
  const b = await v.save(p, 'état récent');
  await v.restore(p, a.hash, 'ancien', 'both');
  assert.deepEqual(tasks(dir), []);
  assert.equal(read('.brique/historique.json'), history);
  await v.restore(p, b.hash, 'récent', 'both');
  assert.equal(tasks(dir).length, 1);
});
