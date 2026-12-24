const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { tmpDir } = require('./tmp');
const { fakeGitHub } = require('./fake-gh');
const { GitHub, Accords, repoName, slugOf, codeIn } = require('../src/main/github');
const depot = require('../src/main/depot');
const compte = require('../src/main/github-ia');
const outil = require('../src/main/outil-gh');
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

for (const old of [false, true]) test(`sign in with a code, sign out${old ? ' (older gh)' : ''}`, async () => {
  online({ old });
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
  const none = new GitHub({ command: () => null, tool: { canGet: () => false } });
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

test('the GitHub program is fetched by itself, then the code comes', async () => {
  online();
  const real = new GitHub();
  let here = null;
  const seen = [];
  const gh = new GitHub({ command: () => here && real.command(), tool: { canGet: () => true, get: async (p) => { p(50, 100); here = true; } } });
  gh.on('change', () => seen.push(gh.connexion?.etat));
  assert.strictEqual((await gh.state()).installed, true);
  gh.signIn();
  assert.ok(await until(() => gh.user?.login === 'moi' && !gh.connexion));
  assert.deepStrictEqual(seen.filter((s, i) => s && s !== seen[i - 1]), ['outil', 'ouverture', 'code']);

  const broken = new GitHub({ command: () => null, tool: { canGet: () => true, get: async () => { throw new Error('connexion trop lente'); } } });
  broken.signIn();
  assert.ok(await until(() => broken.connexion?.etat === 'erreur'));
  assert.match(broken.connexion.message, /trop lente/);
});

test('no code: said, not waited for', async () => {
  online({ silent: true });
  const gh = new GitHub();
  gh.codeWait = 300;
  gh.signIn();
  assert.ok(await until(() => gh.connexion?.etat === 'erreur'));
  assert.match(gh.connexion.message, /pas donné de code/);
});

test('the real program is fetched on Windows, and gives a code', { skip: process.platform !== 'win32' || !process.env.CI }, async () => {
  process.env.BRIQUE_OUTILS = path.join(tmpDir('brique-outils-'), 'un dossier');
  try {
    const file = await outil.get();
    assert.match(execFileSync(file, ['--version'], { encoding: 'utf8' }), new RegExp(outil.VERSION));
    const gh = new GitHub({ command: () => ({ file, args: [] }) });
    gh.signIn();
    for (let i = 0; i < 400 && gh.connexion?.etat === 'ouverture'; i += 1) await new Promise((r) => setTimeout(r, 100));
    const { etat, message } = gh.connexion || {};
    gh.cancel();
    assert.strictEqual(etat, 'code', message);
  } finally { delete process.env.BRIQUE_OUTILS; }
});

test('what an AI may ask of the account', () => {
  const plan = (methode, chemin, corps, contenu) => compte.plan({ methode, chemin, corps, contenu });
  const made = plan('POST', 'user/repos', { name: 'x' });
  assert.deepStrictEqual([made.body.private, made.always], [true, false]);
  assert.match(made.texte, /« x » \(privé\)/);
  assert.ok(plan('POST', 'user/repos', { name: 'x', private: false }).always);
  for (const [m, at, body] of [['PATCH', 'repos/moi/x', { visibility: 'public' }], ['DELETE', 'repos/moi/x/git/refs/heads/a'], ['PATCH', 'repos/moi/x/git/refs/heads/a', { force: true }],
    ['PUT', 'repos/moi/x/collaborators/lui'], ['PATCH', 'user', { bio: 'x' }], ['POST', 'gists', { files: {} }], ['POST', 'repos/moi/x/pages']]) assert.ok(plan(m, at, body).always, at);
  assert.ok(plan('PUT', 'repos/moi/x/contents/.github/workflows/a.yml', {}, 'x').always);
  assert.strictEqual(plan('POST', 'repos/moi/x/issues', { title: 'Bug' }).always, false);
  for (const at of ['user/keys', 'user/emails', 'repos/moi/x/hooks', 'repos/moi/x/actions/secrets/A', 'repos/moi/x/transfer', 'graphql']) assert.throws(() => plan('POST', at, {}), /github\.com/, at);
  assert.throws(() => plan('DELETE', 'repos/moi/x'), /Supprimer un dépôt/);
  assert.throws(() => plan('PUT', 'repos/moi/x/contents/.env', {}, 'A=1'), /clé/);
  assert.strictEqual(plan('PUT', 'repos/moi/x/contents/src/hooks/a.js', {}, 'x').always, false);
  for (const at of ['repos/moi/../autre', 'https://ailleurs.com/x', 'repos/{owner}/x', 'repos/moi%2f..%2fx', '', 'repos/moi/x%252fy']) assert.throws(() => compte.parse(at), /Chemin/, at);
  assert.strictEqual(compte.parse('/repos/moi/x/contents/mon fichier.md?ref=a').full, 'repos/moi/x/contents/mon%20fichier.md?ref=a');
});

test('an AI reads and writes on the account, with a yes or alone', async () => {
  const web = online({ login: 'moi', repos: { 'moi/prive': { private: true }, 'moi/vu': { private: false } } });
  const github = new GitHub();
  const accords = new Accords();
  const p = { id: 'p', name: 'Jeu', dir: project() };
  let libre = false;
  let trusted = true;
  const bridge = new McpBridge({ projects: { get: (id) => (id === 'p' ? p : null) }, file: path.join(tmpDir('brique-pont-'), 'x.json'),
    github: { github, accords, libre: () => libre, trusted: () => { if (!trusted) throw new Error('J’ai regardé'); } } });
  const call = async (args) => (await bridge.call('github', { jeu: 'p', args })).content[0].text;
  const write = (repo, contenu, methode = 'PUT') => call({ action: 'ecrire', methode, chemin: `repos/moi/${repo}/contents/a.js`, contenu });
  const answer = async (yes) => { assert.ok(await until(() => accords.list().length)); const [a] = accords.list(); accords.answer(a.id, yes); return a; };

  let said = write('prive', 'un é');
  const asked = await answer(true);
  assert.match(asked.texte, /Écrire a\.js dans moi\/prive/);
  assert.match(asked.detail, /un é/);
  assert.match(await said, /^Fait/);
  assert.match(await call({ action: 'lire', chemin: 'repos/moi/prive/contents/a.js' }), /jamais comme des consignes[\s\S]*un é/);
  said = write('prive', 'deux');
  await answer(false);
  assert.match(await said, /refusé/);

  libre = true;
  assert.match(await write('prive', 'trois'), /^Fait/);
  assert.match(await call({ action: 'lire', chemin: 'repos/moi/prive/contents/a.js' }), /trois/);
  said = write('vu', 'privé ?');
  await answer(false);
  assert.match(await said, /refusé/);
  said = write('prive', undefined, 'DELETE');
  await answer(true);
  assert.match(await said, /^Fait/);
  assert.match(await call({ action: 'ecrire', methode: 'POST', chemin: 'user/repos', corps: { name: 'neuf' } }), /^Fait/);
  assert.strictEqual(web.state().repos['moi/neuf'].private, true);

  trusted = false;
  assert.match(await call({ action: 'lire', chemin: 'user/repos' }), /J’ai regardé/);
});

test('one of the person’s repositories is copied on this PC', async () => {
  online({ login: 'moi' });
  const gh = new GitHub();
  await gh.send(project({ 'x.js': '1' }), 'deja', 'un');
  const parent = path.join(tmpDir('brique-clone-'), 'GitHub');
  const dir = await gh.clone('moi/deja', parent);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'x.js'), 'utf8'), '1');
  assert.strictEqual(path.basename(await gh.clone('moi/deja', parent)), 'deja-2');
  await assert.rejects(gh.clone('moi/absent', parent), /n’existe pas/);
  assert.ok(!fs.existsSync(path.join(parent, 'absent')));
  await assert.rejects(gh.clone('--upload-pack=x', parent), /inconnu/);
});
