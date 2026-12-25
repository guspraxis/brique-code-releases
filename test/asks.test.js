// « presenter »: what an AI shows and the person's answer (../src/main/asks.js, ../src/main/maquettes.js).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { tmpDir } = require('./tmp');
const { Asks, answerText } = require('../src/main/asks');
const { Maquettes } = require('../src/main/maquettes');

const get = (url, headers = {}) => new Promise((resolve, reject) => {
  http.get(url, { headers }, (res) => { let text = ''; res.on('data', (c) => { text += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text })); }).on('error', reject);
});

test('a mock-up is shown, done again, then accepted', async () => {
  const project = { id: 'p', dir: tmpDir('brique-asks-') };
  const asks = new Asks({ projects: { get: () => project } });
  const ask = asks.create(project, { question: 'Cette page te va ?', elements: [{ titre: 'Accueil', html: '<button>Réserver</button>' }], agentTag: 'codex-1' });
  const [seen] = asks.list('p');
  assert.match(seen.items[0].page, /^\.brique\/demandes\/.*-1\.html$/);
  assert.match(fs.readFileSync(path.join(project.dir, seen.items[0].page), 'utf8'), /^<!doctype html>.*Réserver/);
  const redo = asks.answer('p', ask.id, { accepte: false, remarque: 'Plus grand (Fichier joint, lis-le : pieces-jointes/a.png)' });
  assert.match(answerText(redo), /REFASSES[\s\S]*a\.png[\s\S]*-1\.html/);

  fs.writeFileSync(path.join(project.dir, 'maquette.html'), '<!doctype html><p>deux');
  const next = asks.create(project, { question: 'Et là ?', elements: [{ titre: 'Accueil', fichier: 'maquette.html' }] });
  assert.match(answerText(asks.answer('p', next.id, { accepte: true })), /VALIDÉ[\s\S]*Applique-le/);
  for (const fichier of ['../dehors.html', 'absent.html', 'package.json']) assert.throws(() => asks.create(project, { question: 'x', elements: [{ fichier }] }), /introuvable/);
  assert.throws(() => asks.create(project, { question: 'x', elements: [{ html: 'x'.repeat(4e6) }] }), /trop lourde/);
  // A request written by hand never leads out of the project.
  fs.writeFileSync(path.join(project.dir, '.brique', 'demandes', 'mauvaise.json'), JSON.stringify({ id: 'mauvaise', question: 'x', items: [{ titre: 'x', page: '../../secret.html' }], createdAt: 1, state: 'attente' }));
  assert.strictEqual(asks.read(project, 'mauvaise').items[0].page, null);
});

test('a mock-up reaches nothing, and only its own address shows it', async (t) => {
  const file = path.join(tmpDir('brique-maquette-'), 'a.html');
  fs.writeFileSync(file, '<p>Bonjour');
  const m = new Maquettes();
  t.after(() => m.close());
  const url = await m.url(file);
  assert.strictEqual(await m.url(file), url);
  const page = await get(url);
  assert.strictEqual(page.text, '<p>Bonjour');
  assert.match(page.headers['content-security-policy'], /default-src 'none'.*sandbox allow-scripts/);
  assert.strictEqual((await get(new URL('/autre', url).href)).status, 404);
  assert.strictEqual((await get(url, { Host: 'ailleurs.com' })).status, 404);
});
