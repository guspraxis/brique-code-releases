// 0.44: « Ton PC », « Créations », the game's own tests (scenarios), daily copies, secret files refused, « Qui publie
// quoi », Codex sign-in by code.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmpDir } = require('./tmp');

test('« Ton PC »: 32-bit and a full disk block, little memory only warns', async (t) => {
  t.mock.method(require('os'), 'release', () => '10.0.19045');
  const { pcFacts } = require('../src/main/prereqs');
  const statfs = (free) => async () => ({ bavail: free * 1024 ** 3, bsize: 1 });
  const saved = process.env.BRIQUE_FAKE_SETUP;
  delete process.env.BRIQUE_FAKE_SETUP;
  try {
    const ok = await pcFacts('C:\\', { statfs: statfs(120) });
    assert.ok(['ok', 'warn'].includes(ok.verdict));
    assert.deepStrictEqual(ok.lines.map((l) => l.id), ['windows', 'ram', 'disk']);
    const full = await pcFacts('C:\\', { statfs: statfs(1) });
    assert.strictEqual(full.verdict, 'bad');
    assert.match(full.lines.find((l) => l.id === 'disk').detail, /libère au moins 5 Go/);
  } finally { if (saved) process.env.BRIQUE_FAKE_SETUP = saved; }
  const dir = tmpDir();
  const file = path.join(dir, 'fake.json');
  fs.writeFileSync(file, JSON.stringify({ pc: { ramGb: 3, freeGb: 50, arch: 'x64', release: '10.0.19045' } }));
  process.env.BRIQUE_FAKE_SETUP = file;
  try {
    const low = await pcFacts(dir);
    assert.strictEqual(low.verdict, 'warn');
    assert.match(low.lines[0].detail, /Windows 10 64 bits/);
    fs.writeFileSync(file, JSON.stringify({ pc: { ramGb: 8, freeGb: 50, arch: 'ia32', release: '10.0.19045' } }));
    assert.strictEqual((await pcFacts(dir)).verdict, 'bad');
  } finally { if (saved) process.env.BRIQUE_FAKE_SETUP = saved; else delete process.env.BRIQUE_FAKE_SETUP; }
});

test('Codex can sign in by code; the other agents keep their usual sign-in', () => {
  const agents = require('../src/main/agents');
  const saved = process.env.BRIQUE_FAKE_SETUP;
  delete process.env.BRIQUE_FAKE_SETUP;
  try {
    assert.deepStrictEqual(agents.byId('codex').loginCode, ['codex', ['login', '--device-auth']]);
    const byCode = agents.loginCommand('codex', { byCode: true });
    if (byCode) assert.ok(byCode.args.includes('--device-auth'));
    const claude = agents.loginCommand('claude', { byCode: true });
    if (claude) assert.ok(!claude.args.includes('--device-auth'));
  } finally { if (saved) process.env.BRIQUE_FAKE_SETUP = saved; }
});

test('daily copies: one a day, only when the project changed, 7 kept and 2 weekly, restore makes a copy first and deletes nothing', async () => {
  const { DailyCopies } = require('../src/main/daily-copies');
  const root = tmpDir();
  const gameDir = path.join(tmpDir(), 'jeu');
  fs.mkdirSync(gameDir);
  fs.writeFileSync(path.join(gameDir, 'brique.json'), JSON.stringify({ id: 'jeu', name: 'Jeu' }));
  fs.writeFileSync(path.join(gameDir, 'PLAN.md'), 'version 1');
  const project = { id: 'jeu', name: 'Jeu', dir: gameDir };
  let now = new Date(2026, 10, 1, 10).getTime();
  const copies = new DailyCopies({ root, projects: { get: () => project, list: () => [project] }, statfs: async () => ({ bavail: 100 * 1024 ** 3, bsize: 1 }), now: () => now });
  const first = await copies.make('jeu');
  assert.strictEqual(first.day, '2026-11-01');
  assert.strictEqual(await copies.make('jeu'), null, 'one a day');
  now += 24 * 3600 * 1000;
  // Not changed since: no copy.
  const later = Date.now() + 10 * 24 * 3600 * 1000;
  fs.utimesSync(path.join(gameDir, 'PLAN.md'), new Date(first.at - 5000), new Date(first.at - 5000));
  fs.utimesSync(path.join(gameDir, 'brique.json'), new Date(first.at - 5000), new Date(first.at - 5000));
  assert.strictEqual(await copies.make('jeu'), null, 'nothing changed');
  for (let d = 0; d < 9; d++) {
    now += 24 * 3600 * 1000;
    fs.writeFileSync(path.join(gameDir, 'PLAN.md'), `version ${d + 2}`);
    fs.utimesSync(path.join(gameDir, 'PLAN.md'), new Date(later + d * 1000), new Date(later + d * 1000));
    assert.ok(await copies.make('jeu'), `day ${d}`);
    // The zip's own time: one per day, in order.
    const zip = copies.list('jeu')[0];
    fs.utimesSync(path.join(copies.dir('jeu'), `${zip.id}.zip`), new Date(later + d * 1000 + 500), new Date(later + d * 1000 + 500));
  }
  assert.strictEqual(copies.list('jeu').length, 9, '7 days, then one a week for the 2 weeks before');
  const oldest = copies.list('jeu')[6];
  fs.writeFileSync(path.join(gameDir, 'NOUVEAU.md'), 'fait après');
  const done = await copies.restore('jeu', oldest.id);
  assert.ok(done.files >= 1);
  assert.match(fs.readFileSync(path.join(gameDir, 'PLAN.md'), 'utf8'), /version 4/);
  assert.ok(fs.existsSync(path.join(gameDir, 'NOUVEAU.md')), 'nothing deleted');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(gameDir, 'brique.json'), 'utf8')).id, 'jeu', 'the game card stays');
  assert.ok(done.before && copies.list('jeu').some((c) => c.id === done.before && c.before), 'a copy of before');
  await assert.rejects(copies.restore('jeu', '../x'), /Copie inconnue/);
});

test('attachments: key and password files never reach an agent', () => {
  const { isSecret, save } = require('../src/main/attachments');
  for (const n of ['.env', '.env.local', 'id_ed25519', 'cle.pem', 'C:\\x\\.env', 'secrets.json', 'credentials.json', 'compte.kdbx']) assert.ok(isSecret(n), n);
  for (const n of ['photo.png', 'plan.txt', 'environnement.md', 'clé.png', 'monkey.json']) assert.ok(!isSecret(n), n);
  assert.throws(() => save(tmpDir(), '.env', Buffer.from('KEY=1')), /fichier de clés/);
});
