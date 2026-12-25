const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const projects = require('../src/main/projects');
const memoire = require('../src/main/memoire');
const souvenirs = require('../src/main/souvenirs');
const { Equipe } = require('../src/main/equipe');
const { McpBridge } = require('../src/main/mcp-bridge');
const { TaskLog } = require('../src/main/task-log');
const { tmpDir } = require('./tmp');

const put = (dir, name, text) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');
const DAY = 86400000;

function shop() {
  const p = projects.create({ name: 'Boutique' }, tmpDir());
  put(p.dir, 'memoire-ia/connexion.md', '# Connexion\n\nLa personne entre avec son email.\nFichiers : src/auth/\n\n- Les jetons durent 7 jours, sinon Safari déconnecte.\n- Le mot de passe est vérifié côté serveur.\n');
  put(p.dir, 'memoire-ia/panier.md', '# Panier\n\nCe que la personne achète.\nFichiers : src/cart/total.js\n\n- Les prix sont gardés en centimes pour éviter les erreurs d’arrondi.\n');
  put(p.dir, 'memoire-ia/decisions.md', '# Décisions\n\nDécisions importantes, une par ligne courte.\n\n- La base est SQLite, pas Postgres : une seule machine.\n- Les images passent par sharp avant d’être servies.\n');
  put(p.dir, '.brique/historique.json', JSON.stringify([
    { id: '4', at: Date.now(), agent: 'Codex #2', request: 'Refais la page de connexion', status: 'running' },
    { id: '3', at: Date.now() - DAY, agent: 'Codex #2', request: 'Ajoute un code promo', status: 'done', fait: 'Le code promo est appliqué après la livraison.', fichiers: ['src/cart/promo.js'] },
    { id: '2', at: Date.now() - 2 * DAY, agent: 'Claude Code #1', request: 'Passe le site en mode sombre', status: 'done', fait: 'Couleurs dans theme.css.', fichiers: ['src/theme.css'] },
    { id: '1', at: Date.now() - 3 * DAY, agent: 'Claude Code #1', request: 'Une demande arrêtée sur le mode sombre', status: 'stopped' },
  ]));
  return p;
}

test('chercher : la bonne note d’abord, même avec d’autres mots', () => {
  const { dir } = shop();
  const first = (q) => souvenirs.search(dir, q)[0]?.text || '';
  assert.match(first('pourquoi les utilisateurs sont déconnectés sur safari'), /7 jours/);
  assert.match(first('arrondi des prix'), /centimes/);
  assert.match(first('on utilise quelle database'), /SQLite/);
  assert.match(first('codes promos'), /après la livraison/);
  assert.match(first('mode sombre'), /theme\.css/);
  assert.deepStrictEqual(souvenirs.search(dir, 'zzz'), []);
  assert.ok(!souvenirs.search(dir, 'mode sombre connexion').some((x) => /arrêtée|Refais/.test(x.text)));
});

test('rappel : seulement ce qui parle du sujet, une seule fois, et les règles toujours', () => {
  const p = shop();
  const { dir } = p;
  assert.deepStrictEqual(souvenirs.recall(dir, 'merci').notes, []);
  assert.deepStrictEqual(souvenirs.recall(dir, 'Écris un poème sur la mer et le vent').notes, []);
  const one = souvenirs.recall(dir, 'Le total du panier a une erreur d’arrondi sur les prix');
  assert.match(one.notes[0], /^panier\.md : .*centimes/);
  assert.ok(one.notes.length <= 3);
  assert.deepStrictEqual(souvenirs.recall(dir, 'Le total du panier a une erreur d’arrondi sur les prix', { known: one.ids }).notes.filter((n) => /centimes/.test(n)), []);
  assert.match(souvenirs.recall(dir, 'regarde total.js').notes.join(), /panier\.md/);
  memoire.retenir(p, { quoi: 'Toujours des boutons verts', genre: 'regle' });
  const rule = souvenirs.recall(dir, 'merci');
  assert.deepStrictEqual(rule.rules, ['Toujours des boutons verts']);
  assert.deepStrictEqual(souvenirs.recall(dir, 'merci', { known: rule.ids }).rules, []);
  put(dir, 'brique.json', JSON.stringify({ ...JSON.parse(read(dir, 'brique.json')), importedAt: 1 }));
  assert.deepStrictEqual(souvenirs.recall(dir, 'arrondi des prix du panier').ids, []);
});

test('retenir : la bonne fiche, sans doublon, sans clé, jamais hors de la mémoire', () => {
  const p = shop();
  assert.strictEqual(memoire.retenir(p, { quoi: 'Le jeton est dans un cookie httpOnly', fichiers: ['src/auth/login.js'] }).fiche, 'connexion');
  assert.strictEqual(memoire.retenir(p, { quoi: 'Le jeton est dans un cookie httpOnly', fichiers: ['src/auth/login.js'] }).deja, true);
  assert.strictEqual(memoire.retenir(p, { quoi: 'sharp plante sans libvips', genre: 'piege' }).fiche, 'pieges');
  assert.strictEqual(memoire.retenir(p, { quoi: 'Le port est 3000' }).fiche, 'a-savoir');
  assert.strictEqual(memoire.retenir(p, { quoi: 'Colis suivis par La Poste', fiche: 'Livraison à domicile', fichiers: ['src/colis.js'] }).fiche, 'livraison-a-domicile');
  assert.match(read(p.dir, 'memoire-ia/livraison-a-domicile.md'), /^# Livraison à domicile\n\nFichiers : src\/colis\.js\n\n## À savoir\n\n- Colis suivis par La Poste\n$/);
  memoire.retenir(p, { quoi: 'Le code postal manque parfois', genre: 'piege', fiche: 'livraison-a-domicile' });
  memoire.retenir(p, { quoi: 'Pas de livraison le dimanche', genre: 'decision', fiche: 'livraison-a-domicile' });
  memoire.retenir(p, { quoi: 'Le relais ferme à 19 h', fiche: 'livraison-a-domicile' });
  assert.match(read(p.dir, 'memoire-ia/livraison-a-domicile.md'), /## Choix\n\n- Pas de livraison le dimanche\n\n## Pièges\n\n- Le code postal manque parfois\n\n## À savoir\n\n- Colis suivis par La Poste\n- Le relais ferme à 19 h\n$/);
  assert.strictEqual(memoire.retenir(p, { quoi: 'Test du chemin', fiche: '../../secret' }).fiche, 'secret');
  assert.notStrictEqual(memoire.retenir(p, { quoi: 'Ceci irait dans le sommaire', fiche: 'index' }).fiche, 'index');
  memoire.retenir(p, { quoi: 'La clé est sk-abcdefghijklmnop1234567890', fiche: 'paiement' });
  assert.ok(!read(p.dir, 'memoire-ia/paiement.md').includes('sk-abc'));
  assert.throws(() => memoire.retenir(p, { quoi: 'x '.repeat(300) }), /Trop long/);
  memoire.retenir(p, { quoi: 'Jamais de tableau', genre: 'regle' });
  memoire.retenir(p, { quoi: 'Toujours tester sur mobile', genre: 'regle' });
  assert.ok(memoire.oublierRegle(p, 'Jamais de tableau'));
  assert.deepStrictEqual(memoire.page(p).regles, ['Toujours tester sur mobile']);
  memoire.refresh(p);
  const index = read(p.dir, 'memoire-ia/index.md');
  assert.match(index, /## Règles de la personne\n\n- Toujours tester sur mobile/);
  assert.match(index, /## Dernières demandes\n\n- .*Codex #2 : « Ajoute un code promo » → Le code promo/);
});

test('l’outil memoire, le même pour toutes les IA', async () => {
  const p = shop();
  const bridge = new McpBridge({ projects: { get: () => p }, file: path.join(tmpDir(), 'pont.json') });
  const call = async (args) => (await bridge.call('memoire', { jeu: p.id, agent: 'codex-2', args })).content[0].text;
  assert.match(await call({ action: 'retenir', quoi: 'Le facteur passe à midi', fiche: 'livraison' }), /livraison\.md/);
  assert.match(await call({ action: 'chercher', quoi: 'facteur' }), /livraison\.md : Le facteur passe à midi/);
  assert.match(await call({ action: 'chercher', quoi: 'dinosaure' }), /Rien là-dessus/);
});

test('Codex et les autres : le rappel arrive avec la demande, sur une ligne', () => {
  const p = shop();
  const equipe = new Equipe({ projects: { get: () => p }, team: () => [] });
  const first = equipe.suite(p.id, 'codex-2', 'Corrige l’arrondi des prix du panier');
  assert.match(first, /lis d’abord memoire-ia\/index\.md\..*notes du projet, à vérifier : panier\.md : .*centimes/);
  assert.ok(!first.includes('\n'));
  assert.ok(!equipe.suite(p.id, 'codex-2', 'Corrige l’arrondi des prix du panier').includes('centimes'));
  memoire.retenir(p, { quoi: 'Jamais de tableau', genre: 'regle' });
  assert.match(equipe.suite(p.id, 'codex-2', 'ok'), /règles de la personne : Jamais de tableau/);
  assert.strictEqual(equipe.suite(p.id, 'codex-2', 'ok'), '');
});

test('Claude : le hook du projet rappelle, et garde la fin de sa réponse pour l’historique', () => {
  const p = shop();
  projects.rewriteOwnFiles(p.dir);
  const home = tmpDir();
  const hook = (mode, input) => {
    const r = spawnSync(process.execPath, [path.join(p.dir, '.brique', 'hooks', 'brique-hook.js'), mode], { cwd: p.dir, input: JSON.stringify(input), encoding: 'utf8', timeout: 20000, env: { ...process.env, HOME: home, USERPROFILE: home, APPDATA: home, BRIQUE_SLOT: 'chef', BRIQUE_TAG: 'claude-1' } });
    assert.strictEqual(r.stderr, '');
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput?.additionalContext || '' : '';
  };
  const ask = { prompt: 'Corrige l’arrondi des prix du panier' };
  memoire.retenir(p, { quoi: 'Jamais de tableau', genre: 'regle' });
  memoire.refresh(p);
  assert.match(hook('session', { source: 'startup' }), /Jamais de tableau/);
  const got = hook('prompt', ask);
  assert.match(got, /souvenirs du projet[\s\S]*panier\.md : .*centimes/);
  assert.ok(!got.includes('Jamais de tableau'), 'already in the index');
  assert.ok(!hook('prompt', ask).includes('centimes'), 'once');
  hook('session', { source: 'compact' });
  assert.match(hook('prompt', ask), /centimes/, 'again after a summary');
  assert.ok(!fs.existsSync(path.join(p.dir, '.brique', 'hooks', 'erreurs.log')));

  const log = new TaskLog(() => p, { home });
  const meta = { kind: 'agent', projectId: p.id, agentId: 'claude', name: 'Claude Code', number: 1, slot: 'chef' };
  log.noteRequest('t1', 'Range le panier');
  log.onStatus('t1', 'busy', meta);
  hook('stop', { last_assistant_message: '## Fini\n\n- Le **panier** est rangé.\n```js\nx\n```' });
  log.onStatus('t1', 'ready', meta);
  const entry = log.list(p.id)[0];
  assert.strictEqual(entry.fait, 'Fini. Le panier est rangé.');
  log.files(p.id, entry.id, ['src/cart/total.js']);
  assert.match(souvenirs.search(p.dir, 'panier rangé')[0].text, /Range le panier » → Fini\. Le panier est rangé\. \[src\/cart\/total\.js\]/);
  log.noteRequest('t1', 'Autre chose');
  log.onStatus('t1', 'busy', meta);
  log.onStatus('t1', 'ready', meta);
  assert.strictEqual(log.list(p.id)[0].fait, undefined, 'never the answer of the request before');
});

test('beaucoup de souvenirs : la recherche reste rapide', () => {
  const p = shop();
  put(p.dir, '.brique/historique.json', JSON.stringify(Array.from({ length: 5000 }, (_, i) => ({ id: String(i), at: i, agent: 'Codex #1', request: `Demande ${i} sur la partie ${i % 50} du menu`, status: 'done', fait: 'Fait et testé avec tout le reste du menu.' }))));
  const t = Date.now();
  souvenirs.recall(p.dir, 'Corrige l’arrondi des prix du panier');
  assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`);
});

test('what sounds like a rule is offered, never kept alone', () => {
  const memoire = require('../src/main/memoire');
  const dir = require('./tmp').tmpDir();
  const p = { dir };
  const said = (...list) => memoire.ideas(p, list.map((request) => ({ request })));
  for (const [text, idea] of [
    ['Fais le menu. Arrête de mettre des dégradés violets !', 'Arrête de mettre des dégradés violets'],
    ['non, toujours des boutons verts', 'Toujours des boutons verts'],
    ['Je t’ai déjà dit que je veux des phrases courtes', 'Je t’ai déjà dit que je veux des phrases courtes'],
    ['ne touche jamais au fichier de config', 'Ne touche jamais au fichier de config'],
    ['évite les gros tableaux', 'Évite les gros tableaux'],
  ]) assert.deepStrictEqual(said(text), [idea], text);
  for (const text of ['Le bouton ne marche plus', 'ça ne marche toujours pas', 'toujours la même erreur dans le panier', 'le menu ne s’ouvre jamais sur téléphone', 'Est-ce que tu mets toujours des tests ?',
    'ajoute une page contact', 'Tu es une aide. Ne touche jamais au dossier src', 'Brique : ne change plus ce fichier']) assert.deepStrictEqual(said(text), [], text);
  assert.deepStrictEqual(memoire.ideas({ dir, importedAt: 1 }, [{ request: 'Toujours des boutons verts' }]), []);
  assert.deepStrictEqual(memoire.page(p).regles, []);
  memoire.ignorer(p, 'Évite les gros tableaux');
  memoire.retenir(p, { quoi: 'Toujours des boutons verts', genre: 'regle' });
  assert.deepStrictEqual(said('évite les gros tableaux', 'Je veux toujours des boutons verts'), []);
});
