const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { tmpDir } = require('./tmp');
const depot = require('../src/main/depot');
const fichiers = require('../src/main/fichiers');
const { Apercu, plan, ADDRESS } = require('../src/main/apercu');

const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const me = { name: 'Moi', email: 'moi@exemple.fr' };
const until = async (fn) => { for (let i = 0; i < 100 && !fn(); i += 1) await new Promise((r) => setTimeout(r, 100)); return fn(); };

test('commit, push and pull, keys kept here', async () => {
  const online = tmpDir('brique-ligne-');
  git(online, 'init', '-q', '--bare', '-b', 'main');
  const dir = tmpDir('brique-depot-');
  assert.deepStrictEqual(await depot.info(dir), { git: false });
  await depot.start(dir);
  fs.writeFileSync(path.join(dir, 'a é.js'), '1');
  fs.mkdirSync(path.join(dir, 'conf'));
  fs.writeFileSync(path.join(dir, 'conf', 'prod.pem'), 'clé');
  assert.deepStrictEqual((await depot.info(dir)).files.map((f) => f.file).sort(), ['a é.js', 'conf/prod.pem']);
  const first = await depot.commit(dir, 'début', me);
  assert.deepStrictEqual(first, { done: true, secrets: ['conf/prod.pem'] });
  assert.strictEqual(git(dir, '-c', 'core.quotepath=off', 'ls-files'), 'a é.js');
  git(dir, 'remote', 'add', 'origin', online);
  assert.strictEqual((await depot.info(dir)).ahead, 1);
  await depot.push(dir);
  assert.strictEqual((await depot.info(dir)).ahead, 0);

  // Someone else sends something: refused until it is brought here.
  const other = tmpDir('brique-autre-');
  git(other, 'clone', '-q', online, '.');
  fs.writeFileSync(path.join(other, 'b.js'), '2');
  git(other, 'add', '-A');
  git(other, '-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-qm', 'autre');
  git(other, 'push', '-q');
  fs.writeFileSync(path.join(dir, 'c.js'), '3');
  await depot.commit(dir, 'suite');
  await assert.rejects(depot.push(dir), /Récupérer/);
  await depot.pull(dir);
  await depot.push(dir);
  assert.ok(fs.existsSync(path.join(dir, 'b.js')));

  // The same line changed on both sides: nothing moves here.
  git(other, 'pull', '-q');
  fs.writeFileSync(path.join(other, 'c.js'), 'en ligne');
  git(other, '-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-qam', 'conflit');
  git(other, 'push', '-q');
  fs.writeFileSync(path.join(dir, 'c.js'), 'ici');
  await depot.commit(dir, 'ici');
  await assert.rejects(depot.pull(dir), /mêmes lignes/);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'c.js'), 'utf8'), 'ici');
  assert.strictEqual((await depot.info(dir)).branch, 'main');
});

test('addresses of a repository', async () => {
  for (const a of ['https://github.com/moi/projet.git', 'git@github.com:moi/projet.git', 'ssh://git@github.com/moi/projet']) assert.strictEqual(depot.webPage(a), 'https://github.com/moi/projet');
  const dir = tmpDir('brique-adresse-');
  await depot.start(dir);
  for (const bad of ['--upload-pack=x', 'ext::sh -c x', 'file:///etc', '']) await assert.rejects(depot.connect(dir, bad), /adresse/);
  await depot.connect(dir, 'https://github.com/moi/projet');
  assert.strictEqual((await depot.info(dir)).page, 'https://github.com/moi/projet');
  for (const f of ['.env', 'a/.env.local', 'x/id_rsa', 'credentials.json']) assert.ok(depot.SECRET.test(f), f);
  for (const f of ['.env.example', 'env.js', 'src/key.js']) assert.ok(!depot.SECRET.test(f), f);
});

test('files of the project only', () => {
  const dir = tmpDir('brique-fichiers-');
  const out = tmpDir('brique-dehors-');
  fs.writeFileSync(path.join(out, 'x.txt'), 'dehors');
  fs.mkdirSync(path.join(dir, 'src'));
  fs.mkdirSync(path.join(dir, 'node_modules'));
  fs.writeFileSync(path.join(dir, 'src', 'a.js'), 'const panier = 1;\nPanier();\n');
  fs.symlinkSync(out, path.join(dir, 'lien'), 'junction');
  assert.deepStrictEqual(fichiers.list(dir).map((f) => f.name), ['src']);
  for (const bad of ['../x', 'lien/x.txt', '.git/config', '.brique/x', path.join(out, 'x.txt')]) assert.throws(() => fichiers.read(dir, bad), Error, bad);
  const { text, at } = fichiers.read(dir, 'src/a.js');
  assert.match(text, /panier/);
  assert.deepStrictEqual(fichiers.search(dir, 'panier').map((f) => f.line), [1, 2]);
  const next = fichiers.write(dir, 'src/a.js', 'neuf', at);
  assert.strictEqual(fichiers.read(dir, 'src/a.js').text, 'neuf');
  fs.utimesSync(path.join(dir, 'src', 'a.js'), new Date(), new Date(Date.now() + 5000));
  assert.throws(() => fichiers.write(dir, 'src/a.js', 'écrase', next.at), /changé entre-temps/);
});

test('the preview: a plain site, or its own command', async () => {
  const dir = tmpDir('brique-apercu-');
  const apercu = new Apercu();
  assert.strictEqual(plan(dir), null);
  await assert.rejects(apercu.start({ id: 'p', dir }), /index\.html/);
  fs.writeFileSync(path.join(dir, 'index.html'), '<h1>Bonjour</h1>');
  fs.writeFileSync(path.join(dir, '.env'), 'CLE=1');
  const { url } = await apercu.start({ id: 'p', dir });
  assert.match(await (await fetch(url)).text(), /Bonjour/);
  assert.strictEqual((await fetch(`${url}.env`)).status, 404);
  assert.strictEqual((await fetch(`${url}..%2f..%2fetc%2fpasswd`)).status, 404);
  apercu.stop('p');
  await assert.rejects(fetch(url));

  fs.writeFileSync(path.join(dir, 'serveur.js'), "const s = require('http').createServer((q, r) => r.end('vivant')).listen(0, '127.0.0.1', () => console.log(`  Local:   http://localhost:${s.address().port}/`));");
  fs.writeFileSync(path.join(dir, 'package.json'), '{"scripts":{"dev":"node serveur.js"}}');
  await apercu.start({ id: 'p', dir });
  assert.ok(await until(() => apercu.state('p').url), apercu.state('p').output);
  const live = apercu.state('p').url.replace('localhost', '127.0.0.1');
  assert.strictEqual(await (await fetch(live)).text(), 'vivant');
  apercu.stop('p');
  await new Promise((r) => setTimeout(r, 300));
  await assert.rejects(fetch(live));

  fs.writeFileSync(path.join(dir, 'package.json'), '{"scripts":{"dev":"node absent.js"}}');
  await apercu.start({ id: 'p', dir });
  assert.ok(await until(() => !apercu.state('p').on));
  assert.match(apercu.state('p').output, /absent\.js/);
  assert.strictEqual(ADDRESS.exec('➜ http://[::]:5173/')[0], 'http://[::]:5173/');
});
