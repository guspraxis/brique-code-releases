const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { tmpDir } = require('./tmp');
const memory = require('../src/main/memoire');
const { recall, search, indexOf } = require('../src/main/souvenirs');
const { McpBridge } = require('../src/main/mcp-bridge');

function fixture() {
  const dir = tmpDir();
  const notes = path.join(dir, 'memoire-ia');
  fs.mkdirSync(notes);
  fs.mkdirSync(path.join(dir, '.brique'));
  return { dir, notes, id: 'test' };
}

test('Markdown existant : toutes les fiches, index FTS5 réutilisé puis invalidé sans réécriture', () => {
  const p = fixture();
  for (let i = 0; i < 215; i++) fs.writeFileSync(path.join(p.notes, 'partie-' + i + '.md'), '- Étape ' + i);
  const old = path.join(p.notes, 'zzz.md');
  const raw = '# Accueil\r\nFichiers : src/home.js\r\n## Choix\r\n- Utiliser une typographie lisible.\r\n';
  fs.writeFileSync(old, raw);
  const [card] = search(p.dir, 'typographie');
  assert.equal(card.kind, 'decision');
  assert.equal(memory.browse(p).total, 216);
  assert.equal(memory.browse(p, { offset: 200 }).cards.length, 16);
  assert.equal(memory.notes(p.dir).length, 216);
  assert.equal(fs.readFileSync(old, 'utf8'), raw);
  const index = indexOf(p.dir);
  if (Number(process.versions.node.split('.')[0]) >= 22) assert.ok(index.db, 'SQLite FTS5 disponible');
  assert.equal(search(p.dir, 'home.js')[0].id, card.id);
  assert.equal(indexOf(p.dir), index);
  fs.appendFileSync(old, '- Couleur turquoise.\r\n');
  assert.equal(search(p.dir, 'turquoise').length, 1);
  memory.changeCard(p, { ...card, action: 'modifier', quoi: 'Typographie adaptée au mobile.' });
  assert.match(fs.readFileSync(old, 'utf8'), /-->\r\n- Couleur turquoise\.\r\n$/);
  assert.equal(search(p.dir, 'typographie')[0].id, card.id);
  fs.unlinkSync(old);
  assert.equal(search(p.dir, 'typographie').length, 0);
});

test('les négations restent distinctes, les vrais doublons ne sont écrits qu’une fois', () => {
  const p = fixture();
  const save = (quoi) => memory.retenir(p, { quoi, genre: 'decision' });
  const a = save('Activer la synchronisation automatique des fichiers du projet au démarrage.');
  const b = save('Ne pas activer la synchronisation automatique des fichiers du projet au démarrage.');
  assert.notEqual(a.id, b.id);
  assert.ok(save('Ne pas activer la synchronisation automatique des fichiers du projet au démarrage.').deja);
  assert.equal(memory.browse(p).total, 2);
});

test('catalogue : classement, rappel sans répétition, édition concurrente, archives réversibles', () => {
  const p = fixture();
  const { id } = memory.retenir(p, { quoi: 'Vérifier la signature du colis.', genre: 'piege', module: 'Boutique/Livraison',
    etiquettes: ['#Colis', 'colis', 'Étranger'], fichiers: ['src/poste.js'] });
  const card = () => indexOf(p.dir).items.find((it) => it.id === id);
  const first = card();
  assert.deepEqual(first.tags, ['colis', 'étranger']);
  assert.equal(search(p.dir, '', { filter: { module: 'boutique', file: 'poste.js', tag: 'etranger', kind: 'piege' } })[0].id, id);
  const known = recall(p.dir, 'colis signature').ids;
  assert.equal(known.length, 1);
  assert.deepEqual(recall(p.dir, 'colis signature', { known }).notes, []);
  memory.changeCard(p, { action: 'modifier', id, revision: first.revision, quoi: 'Colis sans signature.', module: 'Boutique/Retours' });
  assert.throws(() => memory.changeCard(p, { action: 'archiver', id, revision: first.revision }), /changé/);
  assert.match(recall(p.dir, 'colis signature', { known }).notes[0], /sans signature/);
  assert.equal(memory.browse(p, { module: 'Boutique/Retours' }).total, 1);
  const act = (action) => memory.changeCard(p, { action, id, revision: card().revision });
  assert.throws(() => act('supprimer'));
  act('archiver');
  memory.refresh(p);
  assert.deepEqual(recall(p.dir, 'colis signature').notes, []);
  assert.equal(memory.browse(p).total, 0);
  assert.equal(memory.browse(p, { archived: true }).total, 1);
  assert.doesNotMatch(fs.readFileSync(path.join(p.notes, 'index.md'), 'utf8'), /<!--|sans signature/);
  act('restaurer');
  assert.equal(card().text, 'Colis sans signature.');
  act('archiver');
  act('corbeille');
  act('supprimer');
  assert.equal(card(), undefined);
});

test('le budget limite les notes, jamais les règles, et les projets importés restent isolés', () => {
  const p = fixture();
  const file = path.join(p.dir, '.brique', 'rappel.json');
  for (let i = 0; i < 6; i++) memory.retenir(p, { module: 'Cuisine', quoi: 'Cuisson au four ' + i + ' ' + 'lentement '.repeat(22) });
  memory.retenir(p, { genre: 'regle', quoi: 'Toujours tester les changements.' });
  fs.writeFileSync(file, '{"budget":240}');
  const result = recall(p.dir, 'cuisson four');
  assert.ok(result.notes.length && result.notes.join('\n- ').length <= 240);
  assert.ok(recall(p.dir, 'cuisson four', { known: result.ids }).notes.length);
  fs.writeFileSync(file, '{"budget":0}');
  assert.deepEqual(recall(p.dir, 'cuisson four').notes, []);
  assert.ok(recall(p.dir, 'cuisson four').rules.includes('Toujours tester les changements.'));
  fs.writeFileSync(file, '{"budget":900}');
  fs.writeFileSync(path.join(p.dir, 'brique.json'), '{"importedAt":1}');
  assert.deepEqual(recall(p.dir, 'cuisson four').notes, []);
  assert.ok(!recall(p.dir, 'cuisson four').rules.includes('Toujours tester les changements.'));
});

test('MCP : catalogue court, lecture exacte et protection des écritures en mode Plan', async () => {
  const p = fixture();
  let mode = 'auto';
  const bridge = new McpBridge({ projects: { get: () => p }, file: path.join(p.dir, 'pont.json'), droits: () => mode });
  const run = async (action, opts = {}) => (await bridge.call('memoire', { jeu: p.id, args: { action, ...opts } })).content[0].text;
  const text = 'Le terminal utilise un historique distinct de celui du projet. Les mots de passe restent masqués.';
  await run('retenir', { quoi: text, module: 'Agents/Terminal', etiquettes: ['shell'] });
  const list = await run('catalogue', { etiquette: 'shell' });
  assert.doesNotMatch(list, /masqués/);
  const id = list.match(/#([a-f0-9]+)/)[1];
  const body = await run('lire', { id });
  assert.ok(body.includes(text));
  const revision = body.match(/révision ([a-f0-9]+)/)[1];
  mode = 'plan';
  assert.match(await run('archiver', { id, revision }), /mode Plan/);
  mode = 'auto';
  await run('modifier', { id, revision, quoi: 'Historique du terminal mis à jour.' });
  assert.match(await run('lire', { id }), /mis à jour/);
  assert.match(await run('chercher', { etiquette: 'shell' }), /mis à jour/);
});

test('les titres restent courts, le catalogue MCP donne accès aux pages suivantes', () => {
  const p = fixture();
  for (let i = 0; i < 10; i++) memory.retenir(p, { module: 'Déploiement', titre: 'Étape ' + i, quoi: 'Contenu détaillé ' + i });
  const bridge = new McpBridge({ projects: { get: () => p }, file: path.join(p.dir, 'pont.json') });
  const first = bridge.memoireTool(p, { action: 'catalogue' });
  assert.match(first, /Étape 0/);
  assert.match(first, /debut=8/);
  assert.doesNotMatch(first, /détaillé|Étape 9/);
  assert.match(bridge.memoireTool(p, { action: 'catalogue', debut: 8 }), /Étape 9/);
  memory.refresh(p);
  assert.doesNotMatch(fs.readFileSync(path.join(p.notes, 'index.md'), 'utf8'), /détaillé|brique:/);
  assert.equal(search(p.dir, '#' + memory.browse(p).cards[0].id).length, 1);
});

test('0.28 : fiches périmées, vérification, favoris, épingles et corbeille', () => {
  const p = fixture();
  const file = path.join(p.dir, 'prix.js');
  fs.writeFileSync(file, 'const port = 5;');
  const { id } = memory.retenir(p, { module: 'Livraison', quoi: 'Port gratuit dès cinq colis.', fichiers: ['prix.js'] });
  const act = (action) => memory.changeCard(p, { action, id, revision: indexOf(p.dir).items.find((it) => it.id === id).revision });
  act('favori');
  act('epingler');
  assert.equal(memory.browse(p, { view: 'favorites' }).total, 1);
  assert.equal(memory.browse(p, { view: 'pins' }).total, 1);
  assert.equal(recall(p.dir, 'port gratuit').notes.length, 1);
  fs.writeFileSync(file, 'const port = 12;');
  assert.deepEqual(memory.browse(p, { view: 'review' }).cards[0].stale, ['prix.js']);
  assert.equal(recall(p.dir, 'port gratuit').notes.length, 0);
  assert.match(memory.resume(p), /fichier modifié/);
  act('verifier');
  assert.equal(recall(p.dir, 'port gratuit').notes.length, 1);
  act('archiver');
  act('corbeille');
  assert.equal(memory.browse(p, { archived: true }).total, 0);
  assert.equal(memory.browse(p, { view: 'trash' }).total, 1);
  assert.deepEqual(search(p.dir, 'port gratuit'), []);
  act('restaurer');
  assert.equal(memory.browse(p, { view: 'favorites' }).total, 1);
  fs.unlinkSync(file);
  assert.equal(memory.browse(p, { view: 'review' }).total, 1);
});

test('0.28 : une sélection périmée ne déplace aucune fiche, renommage des enfants et fusion de tags', () => {
  const p = fixture();
  for (const module of ['Boutique/Menu', 'Boutique/Menu/Liens', 'Livraison']) {
    memory.retenir(p, { module, quoi: 'Informations ' + module, etiquettes: ['panier', 'vente'] });
  }
  const act = (action, opts) => memory.changeCard(p, { action, ...opts });
  const old = memory.browse(p).cards;
  act('favori', old[1]);
  assert.throws(() => act('deplacer', { selection: old, value: 'Perdu' }), /changé/);
  assert.equal(memory.browse(p, { module: 'Perdu' }).total, 0);
  act('renommer', { old: 'Boutique/Menu', value: 'UI' });
  assert.equal(memory.browse(p, { module: 'UI' }).total, 2);
  assert.equal(memory.browse(p, { module: 'UI/Liens' }).total, 1);
  act('fusionner', { old: 'panier', value: 'vente' });
  assert.deepEqual(memory.browse(p).tags, ['vente']);
  act('etiqueter', { selection: memory.browse(p).cards, value: 'nouveau' });
  assert.equal(memory.browse(p, { tag: 'nouveau' }).total, 3);
});

test('0.28 : synthèse, contexte économique, références des aides et règles hors sommaire', () => {
  const p = fixture();
  const team = require('../src/main/team');
  const s = require('../src/main/souvenirs');
  p.name = 'Mon logiciel';
  fs.writeFileSync(path.join(p.notes, 'plan.md'), '- [x] Tester\n- [ ] Préparer le colis');
  fs.writeFileSync(path.join(p.dir, '.brique', 'historique.json'), JSON.stringify([{ agent: 'Codex', status: 'done', request: 'Livraison rapide', at: 1, usage: { input: 20, output: 100 } }]));
  fs.writeFileSync(path.join(p.dir, '.brique', 'rappel.json'), '{"budget":240}');
  for (let i = 0; i < 13; i++) memory.retenir(p, { genre: 'regle', quoi: 'Règle ' + i });
  const { id } = memory.retenir(p, { genre: 'decision', module: 'Panier', quoi: 'Colis en livraison rapide.' });
  memory.refresh(p);
  assert.doesNotMatch(fs.readFileSync(path.join(p.notes, 'index.md'), 'utf8'), /Dernières demandes/);
  assert.ok(recall(p.dir, 'mer', { known: s.ruleIds(p.dir) }).rules.includes('Règle 12'));
  assert.match(memory.resume(p), /1\/2 terminées[\s\S]*Livraison rapide[\s\S]*Préparer le colis/);
  const req = team.normalize({ nom: 'essais', tache: 'Tester la livraison rapide', fiches: ['#' + id, id, 'incorrect'] });
  assert.deepEqual(req.fiches, [id]);
  for (const msg of [team.helperBrief(req, { tag: 'a', chief: 'b' }), team.nextTaskBrief(req)]) {
    assert.ok(msg.includes('#' + id));
    assert.deepEqual(recall(p.dir, msg).notes, []);
  }
  memory.measure(p.id, { content: [{ text: 'abcd' }] }, ['bonjour']);
  const usage = memory.context(p);
  assert.equal(usage.tokens, 120);
  assert.equal(usage.tools, 4);
  assert.equal(usage.team, 7);
});
