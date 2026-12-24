const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const hook = require('../src/main/agent-hook');
const fresh = require('../src/main/fresh-conversation');
const projects = require('../src/main/projects');
const { tmpDir } = require('./tmp');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(10); } return false; };

// A Claude Code transcript: one request, one Studio call, then the final answer (thinking + text, same message id).
// tokens: what the final answer read (input + cache), i.e. the size of the conversation.
function transcript(dir, { tokens = 130000, text = 'La boutique est prête : trois produits.', tool = 'get_studio_state', extra = [] } = {}) {
  const file = path.join(dir, `${Math.random().toString(36).slice(2)}.jsonl`);
  const at = (s) => new Date(Date.now() - 60000 + s * 1000).toISOString();
  const answer = (id, n, content) => ({
    type: 'assistant', timestamp: at(5),
    message: { id, model: 'claude-opus-5-5', usage: { input_tokens: 5, cache_creation_input_tokens: 1000, cache_read_input_tokens: n - 1005, output_tokens: 300 }, content },
  });
  const lines = [
    { type: 'user', uuid: 'p1', timestamp: at(0), message: { content: [{ type: 'text', text: 'fais une boutique' }] } },
    answer('m1', tokens - 2000, [{ type: 'tool_use', name: `mcp__Roblox_Studio__${tool}`, input: {} }]),
    { type: 'user', timestamp: at(2), message: { content: [{ type: 'tool_result', content: 'ok' }] } },
    answer('m2', tokens, [{ type: 'thinking', thinking: 'je résume' }]),
    answer('m2', tokens, [{ type: 'text', text }]),
    ...extra,
  ];
  fs.writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
  return file;
}

const readFlag = (dir, id) => JSON.parse(fs.readFileSync(fresh.flagFile(dir, id), 'utf8'));

test('hook: a long conversation gets one note to write in MEMOIRE.md and a flag, answered on the second stop', () => {
  const dir = tmpDir();
  const game = tmpDir();
  // BRIQUE_COUTS: no budget file from this PC's real games.
  const env = { BRIQUE_TERM_ID: 't7', BRIQUE_COUTS: dir };
  const long = transcript(dir, { tokens: 130000 });

  const note = hook.freshStop({ transcript_path: long }, { env, dir: game });
  assert.match(note, /130 K tokens/);
  assert.match(note, /memoire-ia\/[^:]*2 à 6 lignes/);
  assert.match(note, /réponds seulement « Mémoire à jour\. »$/);
  let flag = readFlag(game, 't7');
  assert.strictEqual(flag.etape, 'memoire');
  assert.strictEqual(flag.tokens, 130000);
  assert.strictEqual(flag.reponse, 'La boutique est prête : trois produits.', 'the last words, not the thinking');

  // Second stop (the note is written): no new note, the flag says Brique may start the new conversation.
  assert.strictEqual(hook.freshStop({ transcript_path: long, stop_hook_active: true }, { env, dir: game }), null);
  flag = readFlag(game, 't7');
  assert.strictEqual(flag.etape, 'pret');
  assert.strictEqual(flag.reponse, 'La boutique est prête : trois produits.');

  // Short conversation: nothing asked, and an old unanswered flag goes away.
  const short = transcript(dir, { tokens: 50000 });
  fs.writeFileSync(fresh.flagFile(game, 't7'), JSON.stringify({ etape: 'memoire' }));
  assert.strictEqual(hook.freshStop({ transcript_path: short }, { env, dir: game }), null);
  assert.ok(!fs.existsSync(fresh.flagFile(game, 't7')));

  // The threshold comes from BRIQUE_FRESH_AT: 0 = turned off in Comptes IA, nothing written.
  assert.match(hook.freshStop({ transcript_path: short }, { env: { ...env, BRIQUE_FRESH_AT: '40000' }, dir: game }), /50 K tokens/);
  fs.rmSync(fresh.flagFile(game, 't7'));
  assert.strictEqual(hook.freshStop({ transcript_path: long }, { env: { ...env, BRIQUE_FRESH_AT: '0' }, dir: game }), null);
  assert.ok(!fs.existsSync(fresh.flagFile(game, 't7')));
  assert.strictEqual(hook.freshAt({}), 90000);
  assert.strictEqual(hook.freshAt({ BRIQUE_FRESH_AT: 'beaucoup' }), 90000);

  // Outside a Brique terminal (or a strange id), nobody would clear it: nothing asked.
  assert.strictEqual(hook.freshStop({ transcript_path: long }, { env: {}, dir: game }), null);
  assert.strictEqual(hook.freshStop({ transcript_path: long }, { env: { BRIQUE_TERM_ID: '../../x' }, dir: game }), null);
  assert.strictEqual(hook.freshStop({ transcript_path: path.join(dir, 'absent.jsonl') }, { env, dir: game }), null);

  // A synthetic line at the end (interrupted answer) counts neither as size nor as words.
  const synthetic = { type: 'assistant', message: { model: '<synthetic>', usage: { input_tokens: 0, output_tokens: 0 }, content: [{ type: 'text', text: 'No response requested.' }] } };
  const lines = fs.readFileSync(transcript(dir, { tokens: 125000, extra: [synthetic] }), 'utf8').split('\n');
  assert.strictEqual(hook.contextTokens(lines), 125000);
  assert.strictEqual(hook.lastAnswer(lines), 'La boutique est prête : trois produits.');
});

test('hook: turned off in Comptes IA while the agent runs, it stops asking at once (budget file), not at its next start', () => {
  const dir = tmpDir();
  const game = tmpDir();
  const costs = tmpDir();
  const env = { BRIQUE_TERM_ID: 't6', BRIQUE_COUTS: costs };
  const long = transcript(dir, { tokens: 130000 });
  const budget = (data) => fs.writeFileSync(path.join(costs, '.brique-budget.json'), JSON.stringify(data));
  const flagged = () => fs.existsSync(fresh.flagFile(game, 't6'));

  // A budget file written before this setting existed (the limit only): on.
  budget({ limiteJour: 5 });
  assert.match(hook.freshStop({ transcript_path: long }, { env, dir: game }), /130 K tokens/);
  assert.ok(flagged());
  // Turned off while it writes the note: its second stop leaves nothing for Brique to clear later.
  budget({ limiteJour: 5, fresh: false });
  assert.strictEqual(hook.freshStop({ transcript_path: long, stop_hook_active: true }, { env, dir: game }), null);
  assert.ok(!flagged());
  // No note at the next stops, however long the conversation: no extra turn, no new lines in MEMOIRE.md.
  assert.strictEqual(hook.freshStop({ transcript_path: long }, { env, dir: game }), null);
  assert.strictEqual(hook.freshStop({ transcript_path: long }, { env, dir: game }), null);
  assert.ok(!flagged());
  // On again: this agent (started with it on) is asked again.
  budget({ limiteJour: 5, fresh: true });
  assert.match(hook.freshStop({ transcript_path: long }, { env, dir: game }), /130 K tokens/);
  // An agent started while it was off keeps it off until it starts again (BRIQUE_FRESH_AT=0 in its env).
  fs.rmSync(fresh.flagFile(game, 't6'));
  assert.strictEqual(hook.freshStop({ transcript_path: long }, { env: { ...env, BRIQUE_FRESH_AT: '0' }, dir: game }), null);
  assert.ok(!flagged());
});

test('hook: the note comes at the first stop, the cost shows on the second', () => {
  const dir = tmpDir();
  const game = tmpDir();
  const saved = { ...process.env };
  Object.assign(process.env, { BRIQUE_TERM_ID: 't8', CLAUDE_PROJECT_DIR: game, BRIQUE_COUTS: dir, BRIQUE_FRESH_AT: '' });
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const file = transcript(dir, { tokens: 140000, tool: 'multi_edit' });
    const first = JSON.parse(hook.run('stop', JSON.stringify({ transcript_path: file })));
    assert.strictEqual(first.decision, 'block');
    assert.match(first.reason, /la conversation est longue \(140 K tokens\)/);
    assert.strictEqual(readFlag(game, 't8').etape, 'memoire');
    const second = JSON.parse(hook.run('stop', JSON.stringify({ transcript_path: file, stop_hook_active: true })));
    assert.strictEqual(second.decision, undefined);
    assert.match(second.systemMessage, /cette demande ≈/);
    assert.strictEqual(readFlag(game, 't8').etape, 'pret');
  } finally {
    for (const key of ['BRIQUE_TERM_ID', 'CLAUDE_PROJECT_DIR', 'BRIQUE_COUTS', 'BRIQUE_FRESH_AT', 'ANTHROPIC_API_KEY']) {
      if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
    }
  }
});

test('hook: the copy in a game folder writes its flag in that game, whatever folder it runs from', () => {
  const { spawnSync } = require('child_process');
  const p = projects.create({ name: 'Jeu Long' }, tmpDir());
  const hookFile = path.join(p.dir, '.brique', 'hooks', 'brique-hook.js');
  const elsewhere = tmpDir();
  const file = transcript(elsewhere, { tokens: 150000 });
  const run = (input, env = {}) => {
    const r = spawnSync(process.execPath, [hookFile, 'stop'], {
      input: JSON.stringify(input), encoding: 'utf8', cwd: elsewhere,
      env: { ...process.env, BRIQUE_TERM_ID: 't9', BRIQUE_COUTS: elsewhere, CLAUDE_PROJECT_DIR: elsewhere, BRIQUE_FRESH_AT: '', ...env },
    });
    assert.strictEqual(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : {};
  };
  const flagFile = fresh.flagFile(p.dir, 't9');
  // Turned off (BRIQUE_FRESH_AT=0 from Comptes IA): the cost line only.
  assert.strictEqual(run({ transcript_path: file }, { BRIQUE_FRESH_AT: '0' }).decision, undefined);
  assert.ok(!fs.existsSync(flagFile));
  // Turned off after this agent started: the budget file Brique keeps next to the games says so.
  const budgetFile = path.join(elsewhere, '.brique-budget.json');
  fs.writeFileSync(budgetFile, JSON.stringify({ limiteJour: 0, fresh: false }));
  const off = run({ transcript_path: file });
  assert.strictEqual(off.decision, undefined);
  assert.match(off.systemMessage, /cette demande/);
  assert.ok(!fs.existsSync(flagFile));
  fs.writeFileSync(budgetFile, JSON.stringify({ limiteJour: 0, fresh: true }));
  assert.strictEqual(run({ transcript_path: file }).decision, 'block');
  assert.strictEqual(JSON.parse(fs.readFileSync(flagFile, 'utf8')).etape, 'memoire');
  assert.ok(!fs.existsSync(path.join(elsewhere, '.brique')), 'never in the folder it runs from');
  assert.match(run({ transcript_path: file, stop_hook_active: true }).systemMessage, /cette demande/);
  assert.strictEqual(JSON.parse(fs.readFileSync(flagFile, 'utf8')).etape, 'pret');
});

test('Brique types /clear once the note is written, keeps the last answer, and never for an unanswered, stale or turned-off flag', async () => {
  const game = tmpDir();
  const metas = {
    t1: { kind: 'agent', agentId: 'claude', projectId: 'jeu', name: 'Claude Code', number: 1 },
    t2: { kind: 'agent', agentId: 'codex', projectId: 'jeu', name: 'Codex', number: 2 },
  };
  const status = { t1: 'ready', t2: 'ready' };
  const drafts = {};
  const typed = [];
  const terminals = Object.assign(new EventEmitter(), {
    snapshot: (id) => (metas[id] ? { status: status[id], meta: metas[id], draft: Boolean(drafts[id]) } : null),
    send: (id, text, options) => { typed.push({ id, text, options }); return true; },
  });
  const events = [];
  let on = true;
  fresh.watch({ terminals, getProject: (id) => (id === 'jeu' ? { id, dir: game } : null), enabled: () => on, send: (channel, payload) => events.push([channel, payload]), retryMs: 40 });
  const flag = (id, data) => {
    fs.mkdirSync(path.dirname(fresh.flagFile(game, id)), { recursive: true });
    fs.writeFileSync(fresh.flagFile(game, id), JSON.stringify(data));
  };
  const become = (id, s) => { status[id] = s; terminals.emit('status', { id, status: s }); };

  become('t1', 'ready');
  assert.strictEqual(typed.length, 0, 'nothing asked');
  // Note asked, not answered yet: wait. Brique looks once more a moment later (the hook may be a little late).
  flag('t1', { etape: 'memoire' });
  become('t1', 'ready');
  assert.strictEqual(typed.length, 0);
  flag('t1', { etape: 'pret', reponse: 'La boutique est prête.' });
  await wait(120);
  assert.deepStrictEqual(typed.map((t) => [t.id, t.text]), [['t1', '/clear']]);
  assert.ok(typed[0].options.settle >= 1000, 'a request queued for this agent waits for the redraw');
  assert.ok(!fs.existsSync(fresh.flagFile(game, 't1')));
  assert.deepStrictEqual(events, [['conversation:reset', { projectId: 'jeu', sessionId: 't1', name: 'Claude Code', number: 1, answer: 'La boutique est prête.' }]]);
  assert.strictEqual(metas.t1.newConversation, true, 'a team helper will get its whole brief again');
  become('t1', 'ready');
  assert.strictEqual(typed.length, 1, 'once');

  // Still writing the note when the second look comes (busy again): wait for the real end.
  flag('t1', { etape: 'memoire' });
  become('t1', 'ready');
  become('t1', 'busy');
  flag('t1', { etape: 'pret' });
  await wait(120);
  assert.strictEqual(typed.length, 1, 'not while it works');
  become('t1', 'ready');
  assert.strictEqual(typed.length, 2);
  assert.strictEqual(events[1][1].answer, '');

  // The person is typing the next request right in the terminal: /clear would land inside it. Kept for later.
  flag('t1', { etape: 'pret' });
  drafts.t1 = true;
  become('t1', 'ready');
  await wait(120);
  assert.strictEqual(typed.length, 2);
  assert.ok(fs.existsSync(fresh.flagFile(game, 't1')));
  // Sent, and answered so fast that the agent never showed it was at work.
  drafts.t1 = false;
  assert.ok(await until(() => typed.length === 3), 'cleared without another « ready »');

  // Only Claude Code has the hook; a game Brique does not know has nobody to clear.
  flag('t2', { etape: 'pret' });
  become('t2', 'ready');
  metas.t1.projectId = 'inconnu';
  flag('t1', { etape: 'pret' });
  become('t1', 'ready');
  assert.strictEqual(typed.length, 3);
  metas.t1.projectId = 'jeu';

  // A team helper that may owe its chief a report: /clear blanks its screen, so its answer is kept for the chief
  // (main.js checkReport). The chief owes nobody a report.
  assert.ok(!('lastWords' in metas.t1));
  metas.t4 = { kind: 'agent', agentId: 'claude', projectId: 'jeu', name: 'Claude Code', number: 4, teamName: 'boutique' };
  flag('t4', { etape: 'pret', reponse: 'Boutique faite : trois produits.' });
  become('t4', 'ready');
  assert.deepStrictEqual(typed[3] && [typed[3].id, typed[3].text], ['t4', '/clear']);
  assert.strictEqual(metas.t4.lastWords, 'Boutique faite : trois produits.');

  // Turned off in Comptes IA while it ran: the flag is dropped, nothing typed (even with a draft).
  on = false;
  drafts.t1 = true;
  become('t1', 'ready');
  assert.strictEqual(typed.length, 4);
  assert.ok(!fs.existsSync(fresh.flagFile(game, 't1')));

  // Terminal ids start again with each Brique: a new terminal removes a flag left with its id.
  flag('t3', { etape: 'pret' });
  fresh.forget(game, 't3');
  assert.ok(!fs.existsSync(fresh.flagFile(game, 't3')));
  fresh.forget(game, 't3');
});

test('terminals: each one tells its agent its id (BRIQUE_TERM_ID), and a request can wait for the CLI to redraw', async () => {
  const { Terminals } = require('../src/main/terminals');
  const opened = [];
  const writes = [];
  const t = new Terminals((_file, _args, options) => {
    opened.push(options);
    return { pid: 0, onData() {}, onExit() {}, write: (d) => writes.push([Date.now(), d]), resize() {}, kill() {} };
  });
  try {
    const a = t.start({ command: { file: 'x', args: [], env: { BRIQUE_TERM_ID: 'pas-moi' } }, meta: { kind: 'agent' } });
    const b = t.start({ command: { file: 'x', args: [] }, meta: {} });
    assert.strictEqual(opened[0].env.BRIQUE_TERM_ID, a.id);
    assert.strictEqual(opened[1].env.BRIQUE_TERM_ID, b.id);
    assert.notStrictEqual(a.id, b.id);
    const t0 = Date.now();
    t.send(a.id, '/clear', { settle: 400 });
    t.send(a.id, 'bonjour');
    // Both requests and their Enter, however slow the PC is (timers 150 + 400 + 150 ms).
    assert.ok(await until(() => writes.length === 4), `typed: ${JSON.stringify(writes.map((w) => w[1]))}`);
    const when = (d) => writes.find((w) => w[1] === d)[0] - t0;
    assert.ok(when('bonjour') >= 150 + 400 - 30, `next request typed after the redraw: ${when('bonjour')} ms`);
    assert.deepStrictEqual(writes.map((w) => w[1]), ['/clear', '\r', 'bonjour', '\r']);
    assert.strictEqual(t.snapshot(a.id).draft, false, 'sent requests leave no draft');
    // Letters typed by the person without Enter = a draft; arrows do not change it, Enter sends it.
    t.write(b.id, '\x1b[A');
    assert.strictEqual(t.snapshot(b.id).draft, false);
    t.write(b.id, 'ajoute un pnj');
    assert.strictEqual(t.snapshot(b.id).draft, true);
    t.write(b.id, '\x7f');
    assert.strictEqual(t.snapshot(b.id).draft, true);
    t.write(b.id, '\r');
    assert.strictEqual(t.snapshot(b.id).draft, false);
  } finally {
    t.killAll();
  }
});

test('Comptes IA › Claude: the automatic fresh conversation is off by default, can be turned on, and reaches the agent env and the running agents', () => {
  const data = {};
  const handlers = new Map();
  const ctx = {
    terminals: new (require('events').EventEmitter)(),
    handle: (channel, fn) => handlers.set(channel, fn),
    prefs: { get: (k) => data[k], set: (k, v) => { data[k] = v; } },
    secrets: { has: () => false, get: () => null },
  };
  require('../src/main/ipc/agents').register(ctx);
  const settings = handlers.get('claude:settings');
  // The budget file goes next to the games: a test folder, never this PC's real one.
  const root = tmpDir();
  const savedRoot = process.env.BRIQUE_PROJECTS_ROOT;
  process.env.BRIQUE_PROJECTS_ROOT = root;
  const budget = () => JSON.parse(fs.readFileSync(path.join(root, '.brique-budget.json'), 'utf8'));
  try {
    assert.strictEqual(settings().fresh, false);
    assert.strictEqual(settings({ fresh: true }).fresh, true);
    assert.strictEqual(settings({ fresh: false }).fresh, false);
    assert.strictEqual(data.claudeFresh, false);
    // The hooks of the agents already running read it there at their next stop (agent-hook.js freshStop).
    assert.deepStrictEqual(budget(), { limiteJour: 0, fresh: false });
    assert.strictEqual(settings({ limiteJour: 5 }).fresh, false, 'other changes keep it');
    settings({ limiteJour: 3 });
    assert.deepStrictEqual(budget(), { limiteJour: 3, fresh: false }, 'a new limit keeps it in the file');
    assert.throws(() => settings({ fresh: 'non' }), /Réglage inconnu/);
    assert.strictEqual(settings({ fresh: true }).fresh, true);
    assert.deepStrictEqual(budget(), { limiteJour: 3, fresh: true });
  } finally {
    if (savedRoot === undefined) delete process.env.BRIQUE_PROJECTS_ROOT; else process.env.BRIQUE_PROJECTS_ROOT = savedRoot;
  }

  const agents = require('../src/main/agents');
  const paths = require('../src/main/paths');
  const saved = process.env.BRIQUE_FAKE_AGENT;
  delete process.env.BRIQUE_FAKE_AGENT;
  // A stand-in claude.exe: checked even on a PC without Claude Code.
  const exe = path.join(tmpDir(), 'claude.exe');
  fs.writeFileSync(exe, '');
  paths.setCustomPaths({ claude: exe });
  try {
    const off = agents.launchCommand('claude', { name: 'Jeu', dir: os.tmpdir() }, { fresh: false });
    assert.strictEqual(off.env.BRIQUE_FRESH_AT, '0');
    assert.ok(!('BRIQUE_FRESH_AT' in agents.launchCommand('claude', { name: 'Jeu', dir: os.tmpdir() }).env), 'on: the hook default');
  } finally {
    paths.setCustomPaths({});
    if (saved) process.env.BRIQUE_FAKE_AGENT = saved;
  }
});

test('team: a helper whose conversation Brique started again gets its whole brief back, then short ones', async () => {
  const handlers = new Map();
  const told = [];
  const meta = { kind: 'agent', agentId: 'claude', number: 2, name: 'Claude Code', role: 'helper', teamName: 'boutique', newConversation: true, lastWords: 'Ancienne tâche finie.' };
  const ctx = {
    handle: (channel, fn) => handlers.set(channel, fn),
    listen: () => {},
    prefs: { get: () => undefined },
    send: () => {},
    tellAgent: () => {},
    terminals: { snapshot: (id) => (id === 'h' ? { meta } : null) },
    // The chief's team request is handled by the main process (ipc/terminals.js), the brief waits in the helper's queue.
    agentSessions: () => [{ id: 'h', status: 'ready', meta }],
    sessionFor: () => null,
    delivery: { push: (_id, text) => told.push(text) },
    awaitingReport: new Map(),
  };
  require('../src/main/ipc/terminals').register(ctx);
  await ctx.teamRequest({ projectId: 'jeu', request: { nom: 'boutique', agent: 'auto', tache: 'Ajoute un bouton.' }, chief: null });
  assert.match(told[0], /^Tu es une aide de l’équipe Brique/);
  assert.ok(!('newConversation' in meta));
  // The answer kept from the reset belongs to the task before: never passed to the chief for this one.
  assert.ok(!('lastWords' in meta));
  await ctx.teamRequest({ projectId: 'jeu', request: { nom: 'boutique', agent: 'auto', tache: 'Change la couleur.' }, chief: null });
  assert.match(told[1], /^Nouvelle tâche du chef/);
});

test('team: a helper that wrote no report — its chief gets its answer from before the reset, not its blank screen', () => {
  const { noReportMessage } = require('../src/main/team');
  const start = 'L’aide « boutique » (claude-2) a fini son tour sans écrire equipe/rapports/boutique.md. ';
  // No reset: the end of its screen, as before.
  const screen = 'Claude Code\n\n  La boutique est faite.\n\n> \n';
  assert.strictEqual(noReportMessage({ name: 'boutique', tag: 'claude-2', screen }), `${start}La fin de son écran : Claude Code / La boutique est faite. / >`);
  // Reset: /clear blanked the screen (and its last line there was « Mémoire à jour. »): its kept answer instead.
  const blank = '╭─ Claude Code ─╮\n> \n';
  assert.strictEqual(noReportMessage({ name: 'boutique', tag: 'claude-2', lastWords: 'Boutique faite.\n\nTrois produits.', screen: blank }),
    `${start}Sa dernière réponse : Boutique faite. / Trois produits.`);
  assert.strictEqual(noReportMessage({ name: 'boutique', tag: 'claude-2', lastWords: '', screen: blank }), `${start}Sa dernière réponse : (sans texte)`);
  // A long answer keeps its end, like the screen.
  const long = noReportMessage({ name: 'boutique', tag: 'claude-2', lastWords: `Début ${'x'.repeat(2000)} fin.` });
  assert.ok(long.endsWith(' fin.') && !long.includes('Début') && long.includes('Sa dernière réponse : …'));
  assert.ok(long.length < start.length + 950);
});
