// Claude Code by its JSON channel (canal-claude.js), with a small stand-in for its program.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Terminals } = require('../src/main/terminals');
const { Direct } = require('../src/main/direct');
const { limitIn, noteClaude, usage } = require('../src/main/limites');
const { claudeTrusts } = require('../src/main/agents');
const { ENV } = require('../src/main/canal-claude');
const { tmpDir } = require('./tmp');

const FAKE = path.join(__dirname, 'fake-claude.js');
const until = async (fn, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (fn()) return; await new Promise((r) => { setTimeout(r, 10); }); } throw new Error(`trop long : ${fn}`); };

function world(t, { mode = [], env = ENV, droits = 'auto', ...canal } = {}) {
  const spawned = [];
  const terminals = new Terminals(() => { const pty = { pid: 0, kill() {}, resize() {}, write() {}, onExit() {}, onData(cb) { cb('ancien terminal'); } }; spawned.push(pty); return pty; });
  const direct = new Direct({ hold: (id, on) => terminals.hold(id, on), droits: () => droits });
  const events = { status: [], forfait: [], modele: [] };
  terminals.on('status', (e) => events.status.push(e.status));
  terminals.on('forfait', (e) => events.forfait.push(e.limits));
  terminals.on('modele', (e) => events.modele.push(e.meta.modele));
  terminals.on('texte', ({ id, ...piece }) => direct.wrote(id, piece));
  terminals.permission = (id, body, done) => direct.hook(id, body, done);
  const session = ['--session-id', 'debut-1'];
  const { id } = terminals.start({ command: { file: process.execPath, args: ['terminal'], canal: { kind: 'claude', args: [FAKE, ...mode, ...session], session, id: 'debut-1', env, ...canal } }, cwd: os.tmpdir(), meta: { name: 'Claude', kind: 'agent', agentId: 'claude' } });
  t.after(() => terminals.killAll());
  return { terminals, direct, id, events, spawned, now: () => terminals.snapshot(id), screen: () => terminals.screen(id), flat: () => terminals.screen(id).replace(/\s+/g, ''), ready: () => until(() => terminals.snapshot(id).status === 'ready') };
}

test('a request, its answer and its state come from Claude itself', async (t) => {
  for (const env of [ENV, {}]) { // an older version does not say its state
    const w = world(t, { env });
    await w.ready();
    assert.strictEqual(await w.terminals.typeLine(w.id, 'bonjour\nà toi'), true);
    await until(() => /Reçu : bonjour\s+à toi/.test(w.screen()));
    await w.ready();
    assert.deepStrictEqual(w.events.status, ['ready', 'busy', 'ready']);
    assert.match(w.direct.writing(w.id), /Reçu : bonjour\nà toi/);
    assert.strictEqual(w.screen().match(/Reçu/g).length, 1);
    assert.strictEqual(w.spawned.length, 0);
    await until(() => w.events.forfait.length === 1);
  }
});

test('its question reaches the person, and goes when a hook has answered', async (t) => {
  const w = world(t);
  await w.ready();
  await w.terminals.typeLine(w.id, 'COMMANDE rm -rf photos');
  await until(() => w.direct.question(w.id));
  const q = w.direct.question(w.id);
  assert.strictEqual(q.detail, 'rm -rf photos');
  assert.strictEqual(w.now().asking, true);
  w.direct.answer(w.id, q.key, { option: 'non', text: 'garde-les' });
  await until(() => /garde-les/.test(w.screen()));
  await w.ready();
  await w.terminals.typeLine(w.id, 'COMMANDE ls ANNULE');
  await until(() => /lehook/.test(w.flat()));
  await new Promise((r) => { setTimeout(r, 1700); });
  assert.strictEqual(w.direct.question(w.id), null);
});

test('« Bypass » answers for the person', async (t) => {
  const w = world(t, { droits: 'bypass' });
  await w.ready();
  await w.terminals.typeLine(w.id, 'COMMANDE ls');
  await until(() => /"behavior":"allow"/.test(w.flat()));
});

test('another model on the same program, a new conversation, a stop', async (t) => {
  const w = world(t);
  await w.ready();
  assert.strictEqual(w.terminals.regler(w.id, { modele: 'opus', effort: 'high' }), true);
  await until(() => w.events.modele.at(-1)?.modele === 'opus' && w.events.modele.at(-1).effort === 'high');
  await w.terminals.typeLine(w.id, '/clear');
  await until(() => /Nouvelle conversation/.test(w.screen()));
  await w.ready();
  await w.terminals.typeLine(w.id, 'un');
  await until(() => /\(neuf-1,opus,high\)/.test(w.flat()));
  await w.ready();
  await w.terminals.typeLine(w.id, 'LONG');
  await until(() => w.now().status === 'busy');
  w.terminals.write(w.id, '\x1b', 'pc:1');
  await w.ready();
});

test('stopped by itself, it comes back in its conversation', async (t) => {
  const w = world(t);
  await w.ready();
  await w.terminals.typeLine(w.id, '/clear');
  await until(() => /Nouvelle conversation/.test(w.screen()));
  await w.ready();
  await w.terminals.typeLine(w.id, 'TOMBE');
  await until(() => /termineladernièredemande\.\(neuf-1,/.test(w.flat()));
  assert.strictEqual(w.now().canal, true);
});

test('a limit is read with its hour, and the share used is kept', async (t) => {
  const w = world(t);
  await w.ready();
  await w.terminals.typeLine(w.id, 'LIMITE');
  await until(() => /hit your limit/.test(w.screen()));
  await w.ready();
  const { until: at } = limitIn('claude', w.screen());
  assert.ok(Math.abs(at - Date.now() - 7200000) < 120000);
  const root = tmpDir();
  noteClaude({ five_hour: { utilization: 42, resets_at: '2030-01-01T00:00:00Z' }, seven_day: null }, root);
  assert.strictEqual(usage({ root, home: root }).claude.five.used, 42);
});

test('a folder with its own Claude settings is asked about in the terminal first', (t) => {
  const home = tmpDir();
  const dir = path.join(home, 'jeu');
  fs.mkdirSync(dir);
  assert.strictEqual(claudeTrusts({ dir }, home), true);
  fs.mkdirSync(path.join(dir, '.claude'));
  assert.strictEqual(claudeTrusts({ dir }, home), false);
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ projects: { [dir.split(path.sep).join('/')]: { hasTrustDialogAccepted: true } } }));
  assert.strictEqual(claudeTrusts({ dir }, home), true);
});

// Last: a program without that channel is not asked again for 10 minutes.
test('without that channel, the terminal takes its place', async (t) => {
  const w = world(t, { mode: ['muet'] });
  await until(() => w.spawned.length === 1);
  assert.strictEqual(w.now().canal, false);
});
