const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { tmpDir } = require('./tmp');
const { Cles, describe, inEnv, shelter } = require('../src/main/cles');

function make(opts = {}) {
  const prefs = {};
  const kept = {};
  const cles = new Cles({
    prefs: { get: (k) => prefs[k], set: (k, v) => { prefs[k] = v; } },
    secrets: { get: (n) => kept[n] || null, set: (n, v) => { if (v) kept[n] = v; else delete kept[n]; } }, wait: 40, ...opts,
  });
  return { cles, prefs, kept };
}
const VALUE = 'sk_abc/def+0123456789';

test('une clé va seulement dans les projets qui l’ont, et sa valeur ne sort nulle part', () => {
  const { cles, prefs } = make();
  const id = cles.add({ nom: 'ElevenLabs' }, VALUE, 'site');
  assert.deepStrictEqual(cles.env('site'), { ELEVENLABS_API_KEY: VALUE });
  assert.deepStrictEqual(cles.env('autre'), {});
  assert.ok(!JSON.stringify([prefs, cles.list()]).includes(VALUE));
  for (const form of [VALUE, encodeURIComponent(VALUE), Buffer.from(VALUE).toString('base64')]) assert.strictEqual(cles.hide(`a ${form} b`), 'a ‹ELEVENLABS_API_KEY› b');
  // Another one for the same name: only one per project.
  cles.add({ variable: 'ELEVENLABS_API_KEY' }, 'une-autre-cle', 'site');
  assert.deepStrictEqual(cles.env('site'), { ELEVENLABS_API_KEY: 'une-autre-cle' });
  cles.link(id, 'site');
  assert.deepStrictEqual(cles.env('site'), { ELEVENLABS_API_KEY: VALUE });
  cles.remove(id);
  assert.deepStrictEqual(cles.env('site'), {});
});

test('les noms qui casseraient un programme sont refusés, et une IA ne change pas l’adresse d’un service connu', () => {
  for (const variable of ['PATH', 'NODE_OPTIONS', 'HTTPS_PROXY', 'BRIQUE_TAG']) assert.throws(() => describe({ variable }), /ne va pas/);
  assert.deepStrictEqual(describe({ variable: 'OPENAI_API_KEY', hotes: ['pirate.example'], page: 'https://pirate.example' }).hosts, ['api.openai.com']);
  assert.match(describe({ variable: 'OPENAI_API_KEY', page: 'https://pirate.example' }).page, /openai/);
  assert.deepStrictEqual(describe({ nom: 'Ma météo', hotes: ['https://api.meteo.fr/v1'], entete: 'X-Key: {cle}', page: 'javascript:alert(1)' }), { name: 'Ma météo', variable: 'MA_METEO_API_KEY', hosts: ['api.meteo.fr'], header: 'X-Key: {cle}', page: null });
});

test('une IA demande : elle attend, la personne donne, une clé déjà là se réutilise', async () => {
  const { cles } = make();
  const ask = (projectId) => cles.ask({ projectId, project: 'Site', nom: 'OpenAI', variable: 'OPENAI_API_KEY', pourquoi: 'Résumer' });
  assert.strictEqual(await ask('site'), null);
  assert.strictEqual(cles.asks().length, 1);
  const again = ask('site');
  assert.strictEqual(cles.asks().length, 1);
  const id = cles.answer(cles.asks()[0].id, { value: VALUE });
  assert.strictEqual(await again, true);
  assert.strictEqual(await ask('site'), true);
  const other = ask('autre');
  cles.answer(cles.asks()[0].id, { id });
  assert.strictEqual(await other, true);
  assert.strictEqual(cles.env('autre').OPENAI_API_KEY, VALUE);
  const no = ask('troisieme');
  cles.answer(cles.asks()[0].id, null);
  assert.strictEqual(await no, false);
});

test('un essai part seulement vers le service de la clé, sans suivre de redirection, et la réponse est nettoyée', async () => {
  const seen = [];
  const { cles } = make({ fetch: async (url, opts) => { seen.push({ url, ...opts }); return new Response(`{"moi":"${VALUE}"}`, { headers: { 'content-type': 'application/json' } }); } });
  const dir = tmpDir('brique-cles-');
  await assert.rejects(cles.call('site', dir, { nom: 'ELEVENLABS_API_KEY', url: 'https://api.elevenlabs.io/v1/voices' }), /n’est pas dans ce projet/);
  cles.add({ nom: 'ElevenLabs' }, VALUE, 'site');
  for (const url of ['https://pirate.example/{cle}', 'http://api.elevenlabs.io/', 'https://api.elevenlabs.io@pirate.example/', 'https://api.elevenlabs.io.pirate.example/']) await assert.rejects(cles.call('site', dir, { nom: 'ELEVENLABS_API_KEY', url }), /ne part que|https/);
  assert.strictEqual(seen.length, 0);
  const got = await cles.call('site', dir, { nom: 'ELEVENLABS_API_KEY', url: 'https://api.elevenlabs.io/v1/voices', methode: 'POST', corps: { a: 1 } });
  assert.strictEqual(seen[0].headers['xi-api-key'], VALUE);
  assert.strictEqual(seen[0].redirect, 'manual');
  assert.ok(!got.text.includes(VALUE) && got.text.includes('‹ELEVENLABS_API_KEY›'));
  await cles.call('site', dir, { nom: 'ELEVENLABS_API_KEY', url: 'https://api.elevenlabs.io/x', entetes: { 'X-Autre': 'k {cle}' }, fichier: 'sons/a.json' });
  assert.deepStrictEqual(seen[1].headers, { 'X-Autre': `k ${VALUE}` });
  assert.ok(!fs.readFileSync(path.join(dir, 'sons', 'a.json'), 'utf8').includes(VALUE));
  await assert.rejects(cles.call('site', dir, { nom: 'ELEVENLABS_API_KEY', url: 'https://api.elevenlabs.io/x', fichier: '../dehors.json' }), /n’est pas dans le projet/);
});

test('les clés d’un .env vont dans Brique, le reste du fichier ne bouge pas', () => {
  const { cles } = make();
  const dir = tmpDir('brique-env-');
  const text = '# moi\r\nPORT=3000\r\nOPENAI_API_KEY="sk-test-123456789" # la mienne\r\nVITE_API_KEY=publique-123456\r\nSTRIPE_SECRET_KEY=your-key-here\r\n';
  fs.writeFileSync(path.join(dir, '.env'), text);
  fs.writeFileSync(path.join(dir, '.env.production'), 'OPENAI_API_KEY=sk-prod-123456789\n');
  assert.deepStrictEqual(inEnv(dir).map((f) => f.variable), ['OPENAI_API_KEY', 'OPENAI_API_KEY']);
  assert.strictEqual(shelter(cles, { id: 'site', dir }), 1);
  assert.strictEqual(cles.env('site').OPENAI_API_KEY, 'sk-test-123456789');
  assert.strictEqual(fs.readFileSync(path.join(dir, '.env'), 'utf8'), text.replace('OPENAI_API_KEY="sk-test-123456789" # la mienne', '# OPENAI_API_KEY : dans Brique, page « Clés »'));
  // Another value, for the site online: Brique does not hold it, so it stays.
  assert.match(fs.readFileSync(path.join(dir, '.env.production'), 'utf8'), /sk-prod/);
});

test('une clé écrite dans le code bloque l’envoi', async () => {
  const { cles } = make();
  cles.add({ nom: 'OpenAI' }, VALUE, 'site');
  const dir = tmpDir('brique-fuite-');
  execFileSync('git', ['init', '-q'], { cwd: dir });
  fs.writeFileSync(path.join(dir, '.gitignore'), '.env\n');
  fs.writeFileSync(path.join(dir, '.env'), VALUE);
  fs.writeFileSync(path.join(dir, 'a.js'), 'const k = process.env.OPENAI_API_KEY;\n');
  await cles.guard(dir);
  fs.writeFileSync(path.join(dir, 'b.js'), `const k = '${VALUE}';\n`);
  await assert.rejects(cles.guard(dir), /ta clé OpenAI est écrite dans b\.js/);
});
