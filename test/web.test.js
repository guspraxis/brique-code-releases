// The tool « web »: what is on the Internet, and short answers.
const { test } = require('node:test');
const assert = require('assert');
const { Web, onInternet, passages, lines } = require('../src/main/web');
const { McpBridge } = require('../src/main/mcp-bridge');
const { tmpDir } = require('./tmp');

test('this PC and its network are not the Internet', async () => {
  const at = (address) => async () => [{ address }];
  for (const url of ['http://localhost:3000', 'http://127.0.0.1', 'http://0x7f.1/', 'http://192.168.1.1', 'http://10.2.3.4', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://[fd00::1]/', 'http://[::ffff:192.168.1.1]/', 'http://[64:ff9b::7f00:1]/', 'http://[2002:7f00:1::]/', 'http://box/', 'http://nas.local/', 'file:///c:/x', 'javascript:alert(1)', 'pas une adresse']) {
    assert.strictEqual(await onInternet(url, at('93.184.216.34')), false, url);
  }
  assert.strictEqual(await onInternet('https://piege.example/', at('192.168.0.1')), false);
  assert.strictEqual(await onInternet('https://example.com/a?b=1', at('93.184.216.34')), true);
  assert.strictEqual(await onInternet('http://93.184.216.34/'), true);
});

test('passages: the best lines, short, without accents or case', () => {
  const all = lines(`Accueil\n\n#\nAccueil\n${'Une guitare. '.repeat(100)}\nÉCOLE de guitare à Lyon\nOuverte le lundi\nPrix ${'x '.repeat(400)} école lyon ${'y '.repeat(400)}`);
  assert.strictEqual(all.filter((l) => l === 'Accueil').length, 1);
  const found = passages(all, 'ecole Lyon');
  assert.strictEqual(found[0], 'ÉCOLE de guitare à Lyon');
  assert.ok(found.at(-1).startsWith('…') && found.at(-1).includes('école lyon') && found.every((l) => l.length < 410));
  assert.deepStrictEqual(passages(all, 'piano'), []);
});

// A page: its text by address.
function fake(texts) {
  const went = [];
  const page = {
    notes: [], alive: () => true, close: () => { page.closed = true; }, calm: async () => {}, photo: async () => Buffer.from('x'),
    go: async (u) => { went.push(u); page.at = u; if (!texts[u]) throw new Error('la page ne s’ouvre pas'); },
    aim: async () => ({ type: 'text' }), step: async (s) => { texts[page.at] += '\nNouveau prix : 12'; return s.action; },
    run: async () => ({ url: page.at, title: 'Titre', text: texts[page.at], menu: [], links: [], fields: [] }),
  };
  return { page, went };
}

test('a long page is cut, a step says only what is new, the same page is not loaded twice', async () => {
  const { page, went } = fake({ 'https://93.184.216.34/': Array.from({ length: 2000 }, (_, i) => `Ligne ${i}`).join('\n') });
  const sent = [];
  const web = new Web({ open: async () => page, keep: () => 'ia-photo', send: (...a) => sent.push(a) });
  const place = { id: 'p/claude-1', projectId: 'p' };
  const first = await web.use(place, { page: 'https://93.184.216.34' }, 't');
  assert.ok(first.text.length < 4400 && /Coupé à 4000/.test(first.text) && first.jpeg === null);
  assert.match((await web.use(place, { suite: 4000 }, 't')).text, /Coupé à 8000/);
  assert.ok((await web.use(place, { page: 'https://93.184.216.34', trouver: 'ligne 1234' }, 't')).text.length < 400);
  assert.strictEqual(went.length, 1);
  const after = await web.use(place, { etapes: [{ action: 'cliquer', quoi: 'Prix' }] }, 't');
  assert.ok(after.text.includes('Nouveau prix : 12') && !after.text.includes('Ligne'));
  assert.ok((await web.use(place, { photo: true }, 't')).jpeg);
  assert.strictEqual(sent[0][1].photo, 'ia-photo');
  assert.strictEqual((await web.use(place, { etapes: [{ action: 'effacer' }] }, 't')).failed, true);
  await assert.rejects(web.use(place, { page: 'http://192.168.1.1' }, 't'), /pas sur Internet/);
  web.leave(place.id);
  assert.ok(page.closed);
  await assert.rejects(web.use(place, {}, 't'), /Aucune page/);
});

test('not for a project of somebody else', async () => {
  const project = { id: 'site', name: 'Site', dir: '/p/site', shared: true };
  const asked = [];
  const bridge = new McpBridge({ projects: { get: () => project, untrustedImport: (p) => p.shared }, file: `${tmpDir('brique-web-')}/pont.json`, web: { use: async (p) => { asked.push(p.id); return { text: 'ok', jpeg: null }; } } });
  await assert.rejects(bridge.call('web', { jeu: 'site', args: {} }), /autre personne/);
  project.shared = false;
  assert.deepStrictEqual((await bridge.call('web', { jeu: 'site', agent: 'codex-1', args: {} })).content, [{ type: 'text', text: 'ok' }]);
  assert.deepStrictEqual(asked, ['site/codex-1']);
});
