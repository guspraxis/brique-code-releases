// Main-process robustness: the log, atomic JSON files, the task history's token reading, terminals (output, typing,
// stopped agents), the team when a helper stops, request failures told to the agents, jobs left « en cours ».
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const projects = require('../src/main/projects');

// Removed when the test process ends (test/tmp.js), even after a failed test.
const tmpDir = () => require('./tmp').tmpDir('brique-core-');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('log: one JSON line per event, keys masked, repeats counted, a full day rotated, readable tail', () => {
  const log = require('../src/main/log');
  const dir = tmpDir();
  // An old day goes at start.
  const old = path.join(dir, 'brique-2020-01-01.log');
  fs.writeFileSync(old, '{}\n');
  fs.utimesSync(old, new Date(2020, 0, 1), new Date(2020, 0, 1));
  log.init(dir);
  assert.ok(!fs.existsSync(old), 'days older than a week removed');
  log.error('studio-proxy', { code: 1, stderr: 'boom avec la clé sk-ant-api03-abcdefghijklmnopqrstuvwxyz et AIzaSyA1234567890abcdefghijk' });
  log.warn('demande', { canal: 'x', message: 'pareil' });
  log.warn('demande', { canal: 'x', message: 'pareil' });
  log.warn('demande', { canal: 'x', message: 'pareil' });
  log.info('tablette', { error: new Error('pas de Tailscale') });
  log.warn('aide-arretee', { aide: 'casse', code: 3 });
  log.warn('aide-arretee', { aide: 'longue', fermee: true });
  const file = fs.readdirSync(dir).find((f) => /^brique-\d{4}-\d\d-\d\d\.log$/.test(f));
  const lines = fs.readFileSync(path.join(dir, file), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.strictEqual(lines.length, 5, 'the same warning within a minute is written once, two different ones twice');
  assert.strictEqual(lines[0].evenement, 'studio-proxy');
  assert.doesNotMatch(JSON.stringify(lines), /abcdefghijklmnopqrstuvwxyz|SyA1234567890/, 'keys never written');
  assert.match(lines[2].error, /pas de Tailscale/, 'an Error becomes its stack');
  assert.match(log.tail(), /\[erreur\] studio-proxy : code=1/);
  assert.strictEqual(log.mask('token=abcdefghijkl123 bearer abcdefghijklmnop'), 'token=… bearer …');
  // A full day: its older part goes aside, the newest line is written.
  fs.writeFileSync(path.join(dir, file), 'x'.repeat(log.MAX_BYTES));
  log.init(dir);
  log.error('agent-arrete', { code: 3 });
  assert.ok(fs.existsSync(path.join(dir, file.replace('.log', '.1.log'))));
  assert.match(fs.readFileSync(path.join(dir, file), 'utf8'), /agent-arrete/);
});

test('log: « Copier le journal » brings the agents\' MCP logs of the open game, masked', () => {
  const log = require('../src/main/log');
  const dir = tmpDir();
  log.init(path.join(dir, 'logs'));
  log.warn('agent', { message: 'Codex ne répond pas' });
  const game = { name: 'Mon Jeu', dir: path.join(dir, 'Brique', 'mon-jeu') };
  const cache = path.join(dir, 'cache');
  const servers = path.join(cache, path.resolve(game.dir).replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(path.join(servers, 'mcp-logs-Brique'), { recursive: true });
  fs.writeFileSync(path.join(servers, 'mcp-logs-Brique', '2026-11-01.jsonl'), '{"error":"vieux"}\n');
  fs.writeFileSync(path.join(servers, 'mcp-logs-Brique', '2026-11-03.jsonl'), '{"error":"Connection closed","apiKey":"sk-ant-api03-secretsecretsecret"}\n');
  const text = log.report({ version: '9.9', game, cacheRoot: cache });
  assert.match(text, /^Journal de Brique 9\.9/);
  assert.match(text, /Projet ouvert : Mon Jeu/);
  assert.match(text, /Codex ne répond pas/);
  assert.match(text, /== Serveur MCP « Brique » des agents Claude \(2026-11-03\.jsonl\) ==\n.*Connection closed/);
  assert.doesNotMatch(text, /vieux|secretsecret/);
});

test('json files: written whole through a temporary file, a broken one comes back from its backup, a locked one is never written over', () => {
  const { writeJsonAtomic, readWithBackup } = require('../src/main/json-file');
  const { createPrefs } = require('../src/main/prefs');
  const dir = tmpDir();
  const file = path.join(dir, 'preferences.json');
  const prefs = createPrefs(() => file);
  prefs.set('limiteJour', 5);
  prefs.set('imageEngine', 'codex');
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { limiteJour: 5, imageEngine: 'codex' });
  assert.ok(!fs.existsSync(`${file}.tmp`), 'no temporary file left');
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(`${file}.bak`, 'utf8')), { limiteJour: 5 }, 'previous version kept');
  // Half written (a crash of an older Brique): set aside, the backup comes back, the daily limit is kept.
  fs.writeFileSync(file, '{"limiteJour": 5, "imageEng');
  assert.strictEqual(prefs.get('limiteJour'), 5);
  assert.ok(fs.readdirSync(dir).some((f) => /^preferences\.json\.corrompu-\d{14}$/.test(f)), 'the broken file is kept aside');
  prefs.set('remote', { on: true });
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { limiteJour: 5, remote: { on: true } });
  // Held by another program (here: a folder in its place): nothing written, the change kept for this run.
  fs.rmSync(file);
  fs.mkdirSync(file);
  prefs.set('claudeModel', 'sonnet');
  assert.strictEqual(prefs.get('claudeModel'), 'sonnet');
  assert.strictEqual(prefs.get('limiteJour'), 5, 'what was read before stays');
  assert.ok(fs.statSync(file).isDirectory(), 'never written over');
  fs.rmSync(file, { recursive: true });
  prefs.set('voiceAutoSend', true);
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).claudeModel, 'sonnet', 'written once it can be');
  // The helpers alone.
  const other = path.join(dir, 'x.json');
  writeJsonAtomic(other, [1], { backup: true });
  writeJsonAtomic(other, [2], { backup: true });
  fs.writeFileSync(other, '[');
  assert.deepStrictEqual(readWithBackup(other, []).data, [1]);
});

test('brique.json: written atomically with a backup, a broken card comes back so the game stays in Accueil', () => {
  const root = tmpDir();
  const p = projects.create({ name: 'Carte Abimee' }, root);
  projects.update(p.id, { description: 'version 2' }, root);
  fs.writeFileSync(path.join(p.dir, 'brique.json'), '{"name": "Carte Ab');
  const back = projects.get(p.id, root);
  assert.strictEqual(back.name, 'Carte Abimee');
  assert.ok(projects.list(root).some((g) => g.id === p.id));
  assert.ok(fs.readdirSync(p.dir).some((f) => f.startsWith('brique.json.corrompu-')));
});

// A Claude transcript line with one API answer.
const answer = (id, at, out, extra = {}) => JSON.stringify({ requestId: id, timestamp: new Date(at).toISOString(), message: { id, usage: { input_tokens: 1, output_tokens: out } }, ...extra });

test('task history: only what the task appended, only this terminal\'s conversation (and its sub-agents), never blocking', async () => {
  const { TaskLog, claudeFolder } = require('../src/main/task-log');
  const hook = require('../src/main/agent-hook');
  const root = tmpDir();
  const home = tmpDir();
  const p = projects.create({ name: 'Equipe Tokens' }, root);
  const folder = path.join(home, '.claude', 'projects', claudeFolder(p.dir));
  fs.mkdirSync(path.join(folder, 'chef', 'subagents'), { recursive: true });
  const mine = path.join(folder, 'chef.jsonl');
  const other = path.join(folder, 'aide.jsonl');
  const now = Date.now();
  // Before the task: a big old part, with a line whose time falls in the task (would count if the whole file were read).
  fs.writeFileSync(mine, `${answer('ancien', now + 500, 1000)}\n${'x'.repeat(400 * 1024)}\n`);
  fs.writeFileSync(other, '');
  const log = new TaskLog((id) => projects.get(id, root), { home, usageDelay: 10 });
  const meta = { kind: 'agent', projectId: p.id, agentId: 'claude', name: 'Claude Code', number: 1, slot: 'case1' };
  const counted = [];
  log.on('tokens', (t) => counted.push(t));
  const usage = () => { const { cost, ...rest } = log.list(p.id)[0].usage; assert.ok(cost > 0); return rest; };
  log.noteRequest('t1', 'fais la carte');
  // The game hook notes this terminal's transcript and its size at the request.
  const lines = hook.noteTerminal({ transcript_path: mine, session_id: 's-chef' }, { env: { BRIQUE_TERM_ID: 't1', BRIQUE_TAG: 'claude-1' }, dir: p.dir });
  assert.match(lines[0], /ton identifiant est claude-1.*"agent": "claude-1"/);
  log.onStatus('t1', 'busy', meta);
  await wait(30);
  fs.appendFileSync(mine, `${answer('a', Date.now(), 7)}\n${answer('a', Date.now(), 7)}\n`);
  fs.writeFileSync(path.join(folder, 'chef', 'subagents', 'agent-1.jsonl'), `${answer('sous', Date.now(), 20, { isSidechain: true })}\n`);
  fs.appendFileSync(other, `${answer('autre', Date.now(), 500)}\n`); // another agent of the game, at the same time
  log.onStatus('t1', 'ready', meta);
  // Saved at once, tokens added a moment later.
  assert.strictEqual(log.list(p.id)[0].status, 'done');
  await wait(40);
  await log.idle();
  assert.deepStrictEqual(usage(), { input: 2, output: 27, cached: 0 });

  // Without the hook's note: every transcript of the folder, still only from the size it had when the task began.
  log.noteRequest('t2', 'encore');
  log.onStatus('t2', 'busy', { ...meta, number: 2 });
  await wait(50);
  fs.appendFileSync(other, `${answer('b', Date.now(), 3)}\n`);
  log.onStatus('t2', 'ready', { ...meta, number: 2 });
  await wait(40);
  await log.idle();
  assert.deepStrictEqual(usage(), { input: 1, output: 3, cached: 0 });
  // The agent's total since it started, kept by « Relancer » (same slot, another terminal).
  assert.deepStrictEqual(counted.map(({ id, slot, tokens }) => [id, slot, tokens.input, tokens.output, tokens.tasks]), [['t1', 'case1', 2, 27, 1], ['t2', 'case1', 3, 30, 2]]);
  log.count('t3', 'codex1', { input: 5, output: 1, cached: 9 });
  assert.strictEqual(log.tokens.get('codex1').cost, null, 'no price known: none said');
  // Same session again: the tag is not repeated; a new conversation (after /clear) gets it again.
  assert.deepStrictEqual(hook.noteTerminal({ transcript_path: mine, session_id: 's-chef' }, { env: { BRIQUE_TERM_ID: 't1', BRIQUE_TAG: 'claude-1' }, dir: p.dir }), []);
  assert.strictEqual(hook.noteTerminal({ transcript_path: mine, session_id: 's-neuf' }, { env: { BRIQUE_TERM_ID: 't1', BRIQUE_TAG: 'claude-1' }, dir: p.dir }).length, 1);
  assert.deepStrictEqual(hook.noteTerminal({ transcript_path: mine }, { env: {}, dir: p.dir }), [], 'outside a Brique terminal: nothing');
});

test('task history: a late size snapshot cannot hide a new sub-agent’s entire answer', async () => {
  const { claudeUsage } = require('../src/main/task-log');
  const dir = tmpDir();
  const transcript = path.join(dir, 'chef.jsonl');
  const sub = path.join(dir, 'chef', 'subagents', 'agent.jsonl');
  fs.mkdirSync(path.dirname(sub), { recursive: true });
  fs.writeFileSync(transcript, '');
  fs.writeFileSync(sub, answer('child', Date.now(), 20) + '\n');
  const stat = fs.statSync(sub);
  if (!stat.birthtimeMs) return;
  const from = stat.birthtimeMs - 1000;
  const usage = await claudeUsage(dir, from, Date.now(), { note: { transcript, at: from, size: 0 }, marks: new Map([[sub, stat.size]]) });
  assert.equal(usage?.output, 20);
});

test('task history: a history that cannot be written never throws, a broken one is set aside, tasks of a closed Brique end as stopped', () => {
  const { TaskLog } = require('../src/main/task-log');
  const root = tmpDir();
  const p = projects.create({ name: 'Histo Robuste' }, root);
  const file = path.join(p.dir, '.brique', 'historique.json');
  const meta = { kind: 'agent', projectId: p.id, agentId: 'agy', name: 'Antigravity', number: 1 };
  // Left « en cours » by a Brique that was closed (or crashed) while an agent worked.
  fs.writeFileSync(file, JSON.stringify([{ id: 'vieux-t1', at: 1, agent: 'Claude Code #1', request: 'x', status: 'running' }]));
  const log = new TaskLog((id) => projects.get(id, root), { home: tmpDir() });
  assert.strictEqual(log.list(p.id)[0].status, 'stopped');
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8'))[0].status, 'stopped', 'written back once');
  // Broken file: set aside, the history goes on.
  fs.writeFileSync(file, '[{"id": "x", "sta');
  log.noteRequest('t1', 'une tour');
  log.onStatus('t1', 'busy', meta);
  assert.strictEqual(log.list(p.id).length, 1);
  assert.ok(fs.readdirSync(path.dirname(file)).some((f) => f.startsWith('historique.json.corrompu-')));
  // Cannot be read (held): nothing written over it, and the status change still goes through.
  fs.rmSync(file);
  fs.mkdirSync(file);
  assert.doesNotThrow(() => log.onStatus('t1', 'ready', meta));
  assert.ok(fs.statSync(file).isDirectory());
  fs.rmSync(file, { recursive: true });
  // Brique closing: a running task is saved as stopped at once.
  log.noteRequest('t2', 'longue');
  log.onStatus('t2', 'busy', meta);
  log.stopAll();
  assert.strictEqual(log.list(p.id)[0].status, 'stopped');
  assert.ok(log.list(p.id)[0].end > 0);
});

function fakePty() {
  const ptys = [];
  const spawn = () => {
    const pty = new EventEmitter();
    pty.written = [];
    pty.onData = (fn) => pty.on('data', fn);
    pty.onExit = (fn) => pty.on('exit', fn);
    pty.write = (d) => pty.written.push(d);
    pty.resize = () => {};
    pty.kill = () => { pty.killed = true; };
    ptys.push(pty);
    return pty;
  };
  return { spawn, ptys };
}

test('terminals: output kept to the scrollback without a copy per chunk, a status without the output, the person typing holds Brique', async () => {
  const { Terminals } = require('../src/main/terminals');
  const { spawn, ptys } = fakePty();
  const t = new Terminals(spawn);
  const typing = [];
  t.on('typing', (e) => typing.push(e.typing));
  const { id } = t.start({ command: { file: 'x', args: [] }, meta: { kind: 'agent' } });
  const chunk = 'y'.repeat(50 * 1024);
  for (let i = 0; i < 30; i++) ptys[0].emit('data', chunk);
  const s = t.sessions.get(id);
  assert.ok(s.chunks.length < 30, 'trimmed once past twice the scrollback');
  assert.strictEqual(t.snapshot(id).buffer.length, 400 * 1024);
  assert.strictEqual(t.snapshot(id, { buffer: false }).buffer, undefined);

  // What the pane answers by itself (background colour asked by the CLI, focus, cursor position) is no typing.
  t.write(id, '\x1b]11;rgb:0f0f/0d0d/0c0c\x1b\\');
  t.write(id, '\x1b[I');
  t.write(id, '\x1b[12;40R');
  assert.strictEqual(t.typing(id), false);
  assert.deepStrictEqual(typing, []);
  // The person types: a draft, held by Brique; Backspace takes it back; Brique's own requests are no draft.
  t.write(id, 'ajoute');
  assert.strictEqual(t.typing(id), true);
  assert.strictEqual(t.snapshot(id, { buffer: false }).draft, true);
  t.write(id, '\x7f'.repeat(6));
  assert.strictEqual(t.typing(id), false);
  assert.deepStrictEqual(typing, [true, false]);
  t.send(id, 'une note de Brique');
  await wait(300);
  assert.strictEqual(t.typing(id), false);
  assert.ok(ptys[0].written.includes('une note de Brique'));
  // Sent by the person: still held a moment, until the agent shows it works.
  t.write(id, 'go');
  t.write(id, '\r');
  assert.strictEqual(t.snapshot(id, { buffer: false }).draft, false);
  assert.strictEqual(t.typing(id), true);
  s.submittedAt = Date.now() - 3000;
  t.tick();
  assert.strictEqual(t.typing(id), false);
  assert.strictEqual(typing.at(-1), false);
  // A draft left alone for a minute no longer holds the notes.
  t.write(id, 'abc');
  s.typedAt = Date.now() - 61000;
  t.tick();
  assert.strictEqual(t.typing(id), false);

  // An agent that stops by itself right after its last words: told once the screen has them, which stay readable;
  // the screen is freed, the terminal forgotten later.
  const exited = new Promise((r) => t.once('exit', r));
  ptys[0].emit('data', '\r\nUsage limit reached');
  ptys[0].emit('exit', { exitCode: 3 });
  assert.strictEqual(t.snapshot(id, { buffer: false }).status, 'exited');
  assert.deepStrictEqual(await exited, { id, exitCode: 3 });
  assert.strictEqual(t.snapshot(id, { buffer: false }).exitCode, 3);
  assert.match(t.screen(id), /Usage limit reached/);
  assert.ok(s.released);
  s.exitedAt = Date.now() - 11 * 60 * 1000;
  t.tick();
  assert.strictEqual(t.snapshot(id), null);
  t.killAll();
});

test('team: a helper gone before its report, and who the chief is', () => {
  const { goneMessage, chiefTag } = require('../src/main/team');
  const crashed = goneMessage({ name: 'boutique', tag: 'claude-2', exitCode: 1, screen: 'Claude Code\n\nUsage limit reached\n>' });
  assert.match(crashed, /^L’aide « boutique » \(claude-2\) s’est arrêtée \(code 1\) avant d’écrire equipe\/rapports\/boutique\.md/);
  assert.match(crashed, /La fin de son écran : Claude Code \/ Usage limit reached \/ >/);
  assert.match(crashed, /même "nom"/);
  assert.match(goneMessage({ name: 'map', tag: 'codex-3', closed: true, lastWords: 'Map à moitié faite.' }), /a été fermée par la personne avant .* Sa dernière réponse : Map à moitié faite\./);
  assert.strictEqual(chiefTag({ agent: 'claude-1' }), 'claude-1');
  assert.strictEqual(chiefTag({ chef: 'Codex-2', agent: 'auto' }), 'codex-2');
  assert.strictEqual(chiefTag({ agent: 'codex' }), null, '"agent" is the helper\'s AI, not the chief');
});

