// « Mettre en ligne » (../src/main/site.js), with a fake GitHub (fake-gh.js): nothing goes online.
const { test } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { fakeGitHub } = require('./fake-gh');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'brique-site-test-'));
const web = tmp();
Object.assign(process.env, fakeGitHub(web, { login: 'moi' }));
const { GitHub } = require('../src/main/github');
const { publish, remove, finished } = require('../src/main/site');

const write = (dir, files) => { for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); } };
const online = (repo, ...args) => execFileSync('git', ['-C', path.join(web, `${repo}.git`), ...args], { encoding: 'utf8' });
const repos = () => JSON.parse(fs.readFileSync(path.join(web, 'state.json'), 'utf8')).repos;

test('a plain site: only the site, in a public repository of its own, then again, then off', async () => {
  const dir = tmp();
  write(dir, {
    'index.html': '<link href="/css/a.css"><a href="https://x.fr">x</a><script src="//cdn.x/a.js"></script>', 'css/a.css': 'a{}', 'pages/b.html': '<a href="/index.html">b</a>',
    '.env': 'CLE=1', 'CLAUDE.md': 'x', 'memoire-ia/a.md': 'x', '.brique/x': 'x', 'cles/id_rsa': 'x', 'brique.json': '{}',
  });
  const project = { name: 'Mon Café', dir };
  const github = new GitHub();
  const steps = [];
  const done = await publish(project, github, null, { say: (t) => steps.push(t), pause: 10 });
  assert.deepStrictEqual(done, { repo: 'moi/mon-cafe-site', url: 'https://moi.github.io/mon-cafe-site/', ready: true });
  assert.strictEqual(repos()['moi/mon-cafe-site'].private, false);
  assert.deepStrictEqual(online(done.repo, 'ls-tree', '-r', '--name-only', 'main').trim().split('\n'), ['.nojekyll', 'css/a.css', 'index.html', 'pages/b.html']);
  assert.match(online(done.repo, 'show', 'main:index.html'), /href="\.\/css\/a\.css".*href="https:\/\/x\.fr".*src="\/\/cdn/);
  assert.match(online(done.repo, 'show', 'main:pages/b.html'), /href="\.\.\/index\.html"/);
  assert.ok(steps.length >= 2);
  assert.ok(!fs.existsSync(path.join(dir, '.git')), 'the project itself does not become a repository');

  write(dir, { 'index.html': '<h1>deux</h1>' });
  assert.strictEqual((await publish(project, github, done, { pause: 10 })).repo, done.repo);
  assert.strictEqual(online(done.repo, 'rev-list', '--count', 'main').trim(), '2');
  await remove(github, done);
  assert.deepStrictEqual(repos()['moi/mon-cafe-site'], { private: true });
  assert.strictEqual((await publish(project, github, done, { pause: 10 })).ready, true, 'nothing changed: online again');
});

test('a key in the site, or no page: nothing is sent', async () => {
  const github = new GitHub();
  const dir = tmp();
  write(dir, { 'index.html': '<p>', 'app.js': `const k = "sk-ant-${'a'.repeat(40)}"` });
  const before = Object.keys(repos()).length;
  await assert.rejects(publish({ name: 'cle', dir }, github, null, { pause: 10 }), /clé secrète dans app\.js/);
  await assert.rejects(publish({ name: 'vide', dir: tmp() }, github, null, { pause: 10 }), /pas de page/);
  assert.strictEqual(Object.keys(repos()).length, before);
});

test('a project with a build: the built folder', async () => {
  const dir = tmp();
  write(dir, { 'package.json': JSON.stringify({ scripts: { build: 'node faire.js' } }), 'node_modules/x': '', 'index.html': 'source', 'faire.js': "require('fs').mkdirSync('dist');require('fs').writeFileSync('dist/index.html', 'fini')" });
  assert.deepStrictEqual(await finished(dir), { folder: path.join(dir, 'dist'), built: true });
  write(dir, { 'package.json': JSON.stringify({ scripts: { build: 'node rien.js' } }) });
  await assert.rejects(finished(dir), /construction du site a échoué/);
});
