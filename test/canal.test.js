// Codex by its official channel (canal.js, canal-codex.js), with a small stand-in for its program.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Terminals } = require('../src/main/terminals');
const { Direct } = require('../src/main/direct');
const { inner } = require('../src/main/canal-codex');
const { accord } = require('../src/main/accord');

const FAKE = path.join(__dirname, 'fake-codex.js');
const FAKE_ACP = path.join(__dirname, 'fake-acp.js');
const until = async (fn, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (fn()) return; await new Promise((r) => { setTimeout(r, 10); }); } throw new Error(`trop long : ${fn}`); };

function world(t, { rules, mode = '', kind = 'codex', ...canal } = {}) {
  const spawned = [];
  // The old way: a terminal that repeats what is typed.
  const terminals = new Terminals((file, args) => {
    const pty = { pid: 0, typed: '', kill() {}, resize() {}, write(d) { this.typed += d; }, onExit() {}, onData(cb) { cb('ancien terminal'); }, args };
    spawned.push(pty);
    return pty;
  });
  const direct = new Direct({ hold: (id, on) => terminals.hold(id, on) });
  const events = { status: [], conversation: [], pas: 0, files: [] };
  terminals.on('status', (e) => events.status.push(e.status));
  terminals.on('conversation', (e) => events.conversation.push(e.conversation));
  terminals.on('texte', ({ id, ...piece }) => direct.wrote(id, piece));
  terminals.on('answered', ({ id }) => direct.drop(id));
  terminals.on('pas', ({ files }) => { events.pas += 1; events.files.push(...files); });
  terminals.question = (id, q, done) => direct.ask(id, q, done);
  if (rules) terminals.rules = (_id, action) => rules(action);
  const { id } = terminals.start({ command: { file: process.execPath, args: ['vieux chemin'], canal: { kind, args: [kind === 'acp' ? FAKE_ACP : FAKE, mode], ...canal } }, cwd: os.tmpdir(), meta: { name: 'Codex', kind: 'agent' } });
  t.after(() => terminals.killAll());
  const now = () => terminals.snapshot(id);
  return { terminals, direct, id, events, spawned, now, screen: () => terminals.screen(id), ready: () => until(() => now().status === 'ready') };
}

test('a request, its answer and its state come from the channel, not from a screen', async (t) => {
  const w = world(t);
  await w.ready();
  assert.deepStrictEqual(w.events.conversation, ['neuf-1']);
  assert.strictEqual(w.now().canal, true);
  assert.strictEqual(w.spawned.length, 0);
  assert.strictEqual(await w.terminals.typeLine(w.id, 'bonjour\nà toi'), true);
  await until(() => /Reçu : bonjour\s+à toi/.test(w.screen()));
  await w.ready();
  assert.deepStrictEqual(w.events.status, ['ready', 'busy', 'ready']);
  assert.match(w.direct.writing(w.id), /Reçu : bonjour\nà toi/);
  // Typed in its terminal, with a mistake put right.
  for (const c of 'salux\x7ft\r') w.terminals.write(w.id, c, 'pc:1');
  await until(() => /Reçu : salut/.test(w.screen()));
  await w.ready();
  await w.terminals.typeLine(w.id, '/new');
  await until(() => w.events.conversation.length === 2);
});

test('another model from the next request on, then back to the account’s, on the same program', async (t) => {
  for (const kind of ['codex', 'acp']) {
    const w = world(t, { kind });
    const says = [];
    w.terminals.on('modele', ({ meta }) => says.push(meta.modele.modele));
    const lists = [];
    w.terminals.on('modeles', ({ liste }) => lists.push(liste.modeles.map((m) => m.id)));
    await w.ready();
    const { pid } = w.terminals.sessions.get(w.id).pty;
    const ask = async (text, back) => { await w.terminals.typeLine(w.id, text); await until(() => back.test(w.screen())); await w.ready(); };
    assert.strictEqual(w.terminals.regler(w.id, { modele: 'fort', effort: 'high' }), true);
    await until(() => says.at(-1) === 'fort');
    await ask('MODELE un', /fort\/high/);
    w.terminals.regler(w.id, { modele: null, effort: null });
    await until(() => says.at(-1) === 'usuel');
    await ask('MODELE deux', /usuel\/low/);
    assert.ok(lists.some((l) => l.join() === 'usuel,fort'), kind);
    assert.strictEqual(w.terminals.sessions.get(w.id).pty.pid, pid);
  }
});

test('a conversation taken up again is told its choice', async (t) => {
  for (const kind of ['codex', 'acp']) {
    const w = world(t, { kind, resume: true, id: 'ancienne', reglage: { modele: 'fort', effort: null } });
    await w.ready();
    await w.terminals.typeLine(w.id, 'MODELE');
    // This ACP program says nothing of its models when a conversation is loaded.
    await until(() => (kind === 'codex' ? /fort\// : /usuel\//).test(w.screen()));
  }
});

test('the project’s rules answer alone, else the person does, here or in the terminal', async (t) => {
  const asked = [];
  const rules = (a) => { asked.push(a); return a.command === 'npm test' ? { ok: true } : a.command === 'git push' ? { refuse: 'pas comme ça' } : { ask: 'attention' }; };
  const w = world(t, { rules });
  await w.ready();
  const run = (what) => { w.terminals.typeLine(w.id, what); return until(() => w.now().status === 'busy'); };
  await run('COMMANDE npm test');
  await w.ready();
  assert.match(w.screen(), /\$ npm test\s+accept/);
  assert.strictEqual(asked[0].command, 'npm test');
  assert.ok(w.events.pas > 0);
  await run('COMMANDE git push');
  await w.ready();
  assert.match(w.screen(), /decline/);
  assert.match(w.screen(), /En plus : pas comme ça/);

  await run('COMMANDE rm -rf x');
  await until(() => w.direct.question(w.id));
  const q = w.direct.question(w.id);
  assert.deepStrictEqual([q.title, q.detail, q.why, q.options.map(([k]) => k)], ['veut lancer cette commande', 'rm -rf x', 'attention', ['oui', 'toujours', 'non']]);
  assert.strictEqual(w.now().asking, true);
  w.direct.answer(w.id, q.key, { option: 'toujours' });
  await w.ready();
  assert.strictEqual(w.now().asking, false);
  // Said once for all.
  await run('COMMANDE rm -rf x');
  await w.ready();
  assert.strictEqual(w.direct.question(w.id), null);

  await run('FICHIER /ailleurs/a.txt');
  await until(() => w.direct.question(w.id));
  w.terminals.write(w.id, 'n', 'pc:1');
  await w.ready();
  assert.strictEqual(w.direct.question(w.id), null);
  assert.match(w.screen(), /decline\s+Reçu/);
  assert.deepStrictEqual(w.events.files, []);
  await run('FICHIER /ailleurs/a.txt');
  await until(() => w.direct.question(w.id));
  w.terminals.write(w.id, 'o', 'pc:1');
  await w.ready();
  assert.deepStrictEqual(w.events.files, ['/ailleurs/a.txt']); // told to the other AIs
});

test('told something while it works, then stopped', async (t) => {
  const w = world(t);
  await w.ready();
  assert.strictEqual(await w.terminals.glisse(w.id, 'personne'), false, 'nothing to interrupt');
  w.terminals.typeLine(w.id, 'LONG travail');
  await until(() => w.now().status === 'busy');
  assert.strictEqual(await w.terminals.glisse(w.id, 'un message'), true);
  await until(() => /En plus : un message/.test(w.screen()));
  w.terminals.typeLine(w.id, 'FINIS');
  await w.ready();
  assert.match(w.screen(), /En plus : un message\s+› FINIS\s+En plus : FINIS/);
  w.terminals.typeLine(w.id, 'LONG travail');
  await until(() => w.now().status === 'busy');
  w.terminals.write(w.id, '\x1b');
  await w.ready();
  assert.match(w.screen(), /■ Arrêté/);
  w.terminals.typeLine(w.id, 'LIMITE');
  await until(() => /hit your usage limit/.test(w.screen()));
  assert.ok(require('../src/main/limites').limitIn('codex', w.screen()));
});

test('a conversation goes on; one that is lost makes a new one', async (t) => {
  const w = world(t, { resume: true, id: 'connu' });
  await w.ready();
  assert.deepStrictEqual(w.events.conversation, ['connu']);
  const lost = world(t, { resume: true, id: 'perdu' });
  await lost.ready();
  assert.match(lost.screen(), /ne s’ouvre plus/);
  assert.strictEqual(lost.events.conversation.length, 1);
});

test('a program that stops comes back in its conversation and goes on, once', async (t) => {
  for (const kind of ['codex', 'acp']) {
    const w = world(t, { kind });
    const seen = (re) => until(() => re.test(w.screen().replace(/\s+/g, '')));
    await w.ready();
    await w.terminals.typeLine(w.id, 'TOMBE');
    await seen(/arrêté\.Briquelerelance/);
    await seen(/Reçu:Brique:tut’esarrêté/);
    await w.ready();
    assert.strictEqual(w.spawned.length, 0, kind);
    assert.strictEqual(new Set(w.events.conversation).size, 1, `${kind}: the same conversation`);
    await w.terminals.typeLine(w.id, 'TOMBE');
    await until(() => w.now().status === 'exited');
  }
});

test('an older Codex: the real terminal takes its place', async (t) => {
  const w = world(t, { mode: 'vieux' });
  await until(() => w.spawned.length === 1);
  assert.deepStrictEqual(w.spawned[0].args, ['vieux chemin']);
  assert.strictEqual(w.now().canal, false);
  assert.match(w.now().buffer, /ancien terminal/);
  await w.terminals.typeLine(w.id, 'bonjour');
  assert.strictEqual(w.spawned[0].typed, 'bonjour\r');
});

// ---- Antigravity, OpenCode (canal-acp.js) ----
const items = (w) => w.terminals.fil(w.id).items.map(({ k, kind, text, what, ok }) => [k, kind || text, ...(kind ? [what, ok] : [])]);

test('ACP: its conversation is kept, the rules answer, the person does for the rest', async (t) => {
  const rules = (a) => (a.command === 'npm test' ? { ok: true } : a.command === 'git push' ? { refuse: 'Brique : pas comme ça' } : { ask: 'attention' });
  const w = world(t, { kind: 'acp', rules });
  await w.ready();
  assert.deepStrictEqual(w.events.conversation, ['ses_essai1']);
  await until(() => /mode default/.test(w.screen()));
  const run = async (what) => { const n = w.events.status.length; w.terminals.typeLine(w.id, what); await until(() => w.events.status.length > n); };
  await run('COMMANDE npm test');
  await w.ready();
  assert.match(w.screen(), /\$ npm test\s+sortie a\s+Reçu/);
  assert.deepStrictEqual(items(w).slice(1), [['toi', 'COMMANDE npm test'], ['action', 'lancer', 'npm test', true], ['texte', 'Reçu : COMMANDE npm test']]);

  await run('COMMANDE git push');
  await until(() => /Reçu : Brique : pas comme ça/.test(w.screen()));
  await w.ready();
  assert.ok(w.terminals.fil(w.id).items.some((x) => x.refused && x.out === 'Brique : pas comme ça'));

  // Asked twice by its program, once to the person.
  await run('FICHIER /ailleurs/a.txt');
  await until(() => w.direct.question(w.id));
  const q = w.direct.question(w.id);
  assert.deepStrictEqual([q.title, q.detail], ['veut modifier ces fichiers', '/ailleurs/a.txt']);
  w.direct.answer(w.id, q.key, { option: 'oui' });
  await w.ready();
  const edit = w.terminals.fil(w.id).items.find((x) => x.kind === 'modifier');
  assert.deepStrictEqual([edit.plus, edit.minus, edit.lines], [2, 1, ['-a', '+b', '+c']]);
  assert.deepStrictEqual(w.events.files, ['/ailleurs/a.txt']);

  await run('CHOIX');
  await until(() => w.direct.question(w.id));
  assert.deepStrictEqual(w.direct.question(w.id).options, [['r', 'Rouge'], ['v', 'Vert']]);
  w.direct.answer(w.id, w.direct.question(w.id).key, { option: 'v' });
  await until(() => /choisi v/.test(w.screen()));
  await w.ready();
  await run('FORMULAIRE');
  await until(() => w.direct.question(w.id));
  assert.strictEqual(w.direct.question(w.id).questions[0].question, 'Combien ?');
  w.direct.answer(w.id, w.direct.question(w.id).key, { answers: { 'Combien ?': '3' } });
  await until(() => /"content":\{"n":3\}/.test(w.screen()));
});

test('ACP: a request while it works waits, « Arrêter » stops it, an error is said', async (t) => {
  const w = world(t, { kind: 'acp' });
  await w.ready();
  w.terminals.typeLine(w.id, 'LONG');
  await until(() => w.now().status === 'busy');
  w.terminals.write(w.id, '\x1b');
  await w.ready();
  assert.match(w.screen(), /■ Arrêté/);
  w.terminals.typeLine(w.id, 'un');
  w.terminals.typeLine(w.id, 'deux');
  await until(() => /Reçu : deux/.test(w.screen()));
  assert.match(w.screen(), /Reçu : un[\s\S]+Reçu : deux/);
  await w.ready();
  w.terminals.typeLine(w.id, 'ERREUR');
  await until(() => /quota exceeded/.test(w.screen()));
  await w.ready();
  assert.strictEqual(w.terminals.fil(w.id).items.at(-1).k, 'erreur');
  w.terminals.typeLine(w.id, '/new');
  await until(() => w.events.conversation.length === 2);
});

test('ACP: a conversation goes on, its latest one without its name; not signed in: the real terminal', async (t) => {
  const w = world(t, { kind: 'acp', resume: true, id: 'ses_connu123' });
  await w.ready();
  assert.deepStrictEqual(items(w), [['toi', 'avant'], ['texte', 'la réponse d’avant']]);
  assert.doesNotMatch(w.screen(), /avant/);
  const last = world(t, { kind: 'acp', resume: true });
  await last.ready();
  assert.deepStrictEqual(last.events.conversation, ['ses_dernier']);
  const lost = world(t, { kind: 'acp', resume: true, id: 'perdu' });
  await lost.ready();
  assert.match(lost.events.conversation.at(-1), /^ses_essai/);
  const out = world(t, { kind: 'acp', mode: 'deconnecte' });
  await until(() => out.spawned.length === 1);
  assert.strictEqual(out.terminals.fil(out.id), null);
  assert.strictEqual(out.now().meta.canal, undefined);
});

test('the command a shell was given', () => {
  assert.strictEqual(inner('/bin/bash -lc \'npm test\''), 'npm test');
  assert.strictEqual(inner('/bin/bash -lc \'echo \'"\'"\'a\'"\'"\'\''), 'echo \'a\'');
  assert.strictEqual(inner('"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command \'Remove-Item a\''), 'Remove-Item a');
  assert.strictEqual(inner('cmd.exe /c "dir \\"x\\""'), 'dir "x"');
  assert.strictEqual(inner('npm test'), 'npm test');
});

test('alone in the project, asks outside', () => {
  const dir = fs.mkdtempSync(path.join(os.homedir(), '.brique-accord-'));
  const say = (action, more = {}) => Object.keys(accord({ dir, ...more }, action))[0];
  try {
    assert.strictEqual(say({ command: 'npm test' }), 'ok');
    assert.strictEqual(say({ command: 'npm test', seul: true }), 'ask');
    assert.strictEqual(say({ command: 'npm install', seul: true }), 'ok');
    assert.strictEqual(say({ command: 'git reset --hard' }), 'ask');
    assert.strictEqual(say({ command: 'git push' }), 'refuse');
    assert.strictEqual(say({ files: [path.join(dir, 'src', 'a.js'), 'b.js'] }), 'ok');
    assert.strictEqual(say({ files: [path.join(os.homedir(), 'x.txt')] }), 'ask');
    assert.strictEqual(say({ files: [path.join(os.homedir(), 'x.txt')] }, { open: [os.homedir()] }), 'ok');
    for (const f of ['.brique/mcp.json', '.git/config', 'brique.json']) assert.strictEqual(say({ files: [f] }), 'refuse', f);
    assert.strictEqual(say({ files: [] }), 'ask');
    assert.strictEqual(say({ command: 'npm test' }, { askFirst: true }), 'ask');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
