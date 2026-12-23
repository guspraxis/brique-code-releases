const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { tmpDir } = require('./tmp');
const { fakeGitHub } = require('./fake-gh');
const { GitHub, Accords, repoName, slugOf, codeIn } = require('../src/main/github');
const depot = require('../src/main/depot');
const { McpBridge } = require('../src/main/mcp-bridge');

const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
function online(state) {
  const dir = path.join(tmpDir('brique-gh-'), 'un dossier'); // a space, as in « Program Files »
  Object.assign(process.env, fakeGitHub(dir, state), { GITHUB_TOKEN: 'jamais', GH_TOKEN: 'jamais' });
  return { dir, state: () => JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')) };
}
function project(files = { 'a.js': '1' }) {
  const dir = tmpDir('brique-projet-');
  for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), data);
  return dir;
}
const until = async (fn) => { for (let i = 0; i < 100 && !fn(); i += 1) await new Promise((r) => setTimeout(r, 50)); return fn(); };

test('names, addresses and codes', () => {
  assert.strictEqual(repoName('Mon Café n°1 !'), 'mon-cafe-n-1');
  assert.strictEqual(repoName('../x.git'), 'x');
  assert.strictEqual(repoName('日本'), 'projet');
  assert.strictEqual(slugOf('https://github.com/moi/x'), 'moi/x');
  assert.strictEqual(slugOf('https://gitlab.com/moi/x'), null);
  assert.strictEqual(codeIn('! First copy your one-time code: 1A2B-3C4D\n'), '1A2B-3C4D');
});

test('sign in with a code, sign out', async () => {
  online();
  const gh = new GitHub();
  assert.deepStrictEqual(await gh.state(), { installed: true, login: null, connexion: null });
  const codes = [];
  gh.on('code', (...a) => codes.push(a));
  gh.signIn();
  gh.signIn(); // a second click changes nothing
  assert.ok(await until(() => gh.user?.login === 'moi' && !gh.connexion));
  assert.deepStrictEqual(codes, [['AB12-CD34', 'https://github.com/login/device']]);
  await gh.signOut();
  assert.strictEqual((await gh.state()).login, null);
});

test('refused, cancelled, not installed', async () => {
  online({ refuse: true });
  const gh = new GitHub();
  gh.signIn();
  assert.ok(await until(() => gh.connexion?.etat === 'erreur'));
  assert.match(gh.connexion.message, /refusé/);
  gh.signIn();
  gh.cancel();
  await new Promise((r) => setTimeout(r, 500));
  assert.strictEqual(gh.connexion, null);
  const none = new GitHub({ command: () => null });
  assert.strictEqual((await none.state()).installed, false);
  assert.throws(() => none.signIn(), /Installe/);
});

test('one button: private repository, name taken, then only what is new', async () => {
  const web = online({ login: 'moi', repos: { 'moi/mon-site': { private: true } } });
  const gh = new GitHub();
  const dir = project({ 'a.js': '1', '.env.prod': 'CLE=1', 'cle.pem': 'x' });
  await assert.rejects(gh.send(project({}), 'Vide', 'rien'), /vide/);
  assert.deepStrictEqual(await gh.send(dir, 'Mon site', 'Première version'), { secrets: ['cle.pem'], created: 'moi/mon-site-2' });
  const bare = path.join(web.dir, 'moi', 'mon-site-2.git');
  assert.strictEqual(git(bare, 'ls-tree', '--name-only', 'main'), 'a.js');
  assert.strictEqual(git(bare, 'log', '-1', '--format=%an <%ae>'), 'Moi Même <42+moi@users.noreply.github.com>');
  assert.strictEqual(web.state().repos['moi/mon-site-2'].private, true);
  assert.strictEqual(fs.readFileSync(path.join(web.dir, 'gitconfig'), 'utf8'), '', 'the person’s Git settings are left alone');

  fs.writeFileSync(path.join(dir, 'b.js'), '2');
  assert.strictEqual(await depot.suggest(dir), 'Mise à jour de b.js');
  const later = Date.now() + 5000;
  assert.strictEqual(await depot.suggest(dir, [{ at: later, message: 'Ajoute un panier' }, { at: later, message: 'Retour à la version : x' }, { at: 1, message: 'Vieux' }]), 'Ajoute un panier');
  assert.deepStrictEqual(await gh.send(dir, 'Mon site', 'suite'), { secrets: ['cle.pem'], created: null });
  assert.strictEqual(git(bare, 'log', '-1', '--format=%s', 'main'), 'suite');
  assert.strictEqual(web.state().calls.filter((c) => c.includes('POST')).length, 2);
});

test('gh signs Git in for GitHub only, whatever is in its path', async () => {
  online({ login: 'moi' });
  const gh = new GitHub();
  const dir = project();
  await depot.start(dir);
  await depot.connect(dir, 'https://gitlab.com/moi/x');
  assert.strictEqual(await gh.auth(dir), null);
  await depot.connect(dir, 'https://github.com/moi/x');
  const spaced = path.join(tmpDir('brique-gh-'), 'l’outil d\'ici', 'gh.js');
  fs.mkdirSync(path.dirname(spaced));
  fs.copyFileSync(path.join(__dirname, 'fake-gh.js'), spaced);
  gh.command = () => ({ file: process.execPath, args: [spaced] });
  const { args, env } = await gh.auth(dir);
  const said = execFileSync('git', [...args, 'credential', 'fill'], { cwd: dir, env, input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8' });
  assert.match(said, /username=moi\npassword=faux/);
});

test('public only without a key in the history', async () => {
  const web = online({ login: 'moi' });
  const gh = new GitHub();
  const clean = project();
  await gh.send(clean, 'propre', 'un');
  assert.deepStrictEqual(await gh.online(clean), { name: 'moi/propre', private: true, admin: true });
  assert.deepStrictEqual(await gh.setPublic(clean, true), { private: false });
  assert.deepStrictEqual(await gh.setPublic(clean, false), { private: true });

  const dir = project();
  await gh.send(dir, 'sale', 'un');
  fs.writeFileSync(path.join(dir, 'id_rsa'), 'x');
  git(dir, 'add', '-f', 'id_rsa');
  git(dir, 'commit', '-qm', 'clé');
  git(dir, 'rm', '-q', 'id_rsa');
  git(dir, 'commit', '-qm', 'enlevée');
  await assert.rejects(gh.setPublic(dir, true), /id_rsa/);
  assert.strictEqual(web.state().repos['moi/sale'].private, true);

  // A key someone else sent, not here yet.
  const other = tmpDir('brique-autre-');
  git(other, 'clone', '-q', 'https://github.com/moi/propre', '.');
  git(other, 'checkout', '-qb', 'essai');
  fs.writeFileSync(path.join(other, 'cle.pem'), 'x');
  git(other, 'add', '-f', '-A');
  git(other, '-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-qm', 'x');
  git(other, 'push', '-q', 'origin', 'essai');
  await assert.rejects(gh.setPublic(clean, true), /cle\.pem/);
});

test('a repository that already exists, a project inside another one, no internet', async () => {
  const web = online({ login: 'moi' });
  const gh = new GitHub();
  await gh.send(project({ 'x.js': '1' }), 'deja', 'un');
  const dir = project({ 'y.js': '2' });
  await depot.start(dir);
  assert.deepStrictEqual((await gh.repos()).map((r) => r.name), ['moi/deja']);
  await depot.connect(dir, (await gh.repos())[0].url);
  await assert.rejects(gh.send(dir, 'deja', 'deux'), /Récupérer/);
  await gh.pull(dir);
  await gh.send(dir, 'deja', 'deux');
  assert.strictEqual(git(path.join(web.dir, 'moi', 'deja.git'), 'ls-tree', '--name-only', 'main'), 'x.js\ny.js');

  const inner = path.join(dir, 'dedans');
  fs.mkdirSync(inner);
  git(dir, 'remote', 'remove', 'origin');
  fs.writeFileSync(path.join(inner, 'z.js'), '3');
  await assert.rejects(gh.send(inner, 'dedans', 'x'), /autre dépôt/);
  fs.writeFileSync(path.join(web.dir, 'state.json'), JSON.stringify({ ...web.state(), offline: true }));
  await assert.rejects(gh.send(project(), 'loin', 'x'), /internet/);
});

test('an AI sends only after the person’s yes, never public', async () => {
  const web = online({ login: 'moi' });
  const github = new GitHub();
  const accords = new Accords();
  const p = { id: 'p', name: 'Jeu', dir: project() };
  const bridge = new McpBridge({ projects: { get: (id) => (id === 'p' ? p : null) }, file: path.join(tmpDir('brique-pont-'), 'x.json'),
    github: { github, accords, queue: async (_id, job) => job(p), suggest: async () => 'Première version', send: (q, m) => github.send(q.dir, q.name, m) } });
  const call = async (args) => (await bridge.call('github', { jeu: 'p', args })).content[0].text;
  const answer = async (yes) => { assert.ok(await until(() => accords.list().length)); const [a] = accords.list(); accords.answer(a.id, yes); return a.texte; };

  assert.match(await call({}), /Compte : moi[\s\S]*Pas encore de dépôt/);
  let said = call({ action: 'envoyer' });
  assert.match(await answer(false), /dépôt privé/);
  assert.match(await said, /refusé/);
  assert.deepStrictEqual(web.state().repos, {});

  said = call({ action: 'creer' });
  await until(() => accords.list().length);
  assert.match(await call({ action: 'envoyer' }), /attend déjà/);
  await answer(true);
  assert.match(await said, /moi\/jeu/);
  assert.deepStrictEqual(web.state().repos, { 'moi/jeu': { private: true } });

  bridge.githubWait = 50;
  assert.match(await call({ action: 'envoyer', message: 'Le jeu' }), /etat/);
  assert.match(await answer(true), /privé.*« Le jeu »/);
  assert.ok(await until(() => bridge.githubDone.get('p')));
  assert.match(await call({ action: 'etat' }), /Envoyé/);
  assert.strictEqual(git(path.join(web.dir, 'moi', 'jeu.git'), 'log', '-1', '--format=%s', 'main'), 'Le jeu');
  assert.match(await call({ action: 'envoyer' }), /déjà en ligne/);
  assert.match(await call({ action: 'public' }), /Compte/);
});
