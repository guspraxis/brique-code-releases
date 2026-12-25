// The main process owns what is typed into the agents (delivery.js), the chief's team (ipc/terminals.js) and each
// agent's size (terminals.js), whatever pages are open: the PC window and tablets only show it.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { EventEmitter } = require('events');

// Games go to a test folder, never the person's; agents are the fake one.
const ROOT = require('./tmp').tmpDir('brique-delivery-'); // removed when the test process ends (test/tmp.js)
process.env.BRIQUE_PROJECTS_ROOT = ROOT;
process.env.BRIQUE_FAKE_AGENT = path.join(__dirname, 'fake-agent.js');

const { Delivery, joinNotes } = require('../src/main/delivery');
const { Terminals } = require('../src/main/terminals');
const { planRequest, goneMessage, normalize, MAX_HELPERS } = require('../src/main/team');
const { RemoteServer } = require('../src/main/remote');
const projects = require('../src/main/projects');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const flushed = () => new Promise((r) => setImmediate(() => setImmediate(r)));

// Stands in for Terminals: statuses set by the test.
function fakeTerminals(statuses) {
  const t = new EventEmitter();
  t.statuses = { ...statuses };
  t.snapshot = (id) => (id in t.statuses ? { status: t.statuses[id], meta: { kind: id.startsWith('i') ? 'install' : 'agent' } } : null);
  t.set = (id, status) => { t.statuses[id] = status; t.emit('status', { id, status }); };
  return t;
}

function fakePtyFactory() {
  const ptys = [];
  const spawn = (file, args, opts) => {
    const pty = new EventEmitter();
    Object.assign(pty, { file, args, opts, written: [], resizes: [], pid: 0 });
    pty.onData = (fn) => pty.on('data', fn);
    pty.onExit = (fn) => pty.on('exit', fn);
    pty.write = (d) => pty.written.push(d);
    pty.resize = (c, r) => pty.resizes.push([c, r]);
    pty.kill = () => { pty.killed = true; };
    ptys.push(pty);
    return pty;
  };
  return { spawn, ptys };
}

test('delivery: a request waits for its agent to be ready, then goes alone, one at a time', async () => {
  const term = fakeTerminals({ t1: 'starting' });
  const sent = [];
  const d = new Delivery({ terminals: term, send: async (id, text) => { sent.push(`${id}:${text}`); return true; }, watchdogMs: 5000, gatherMs: 0 });
  const counts = [];
  d.on('queue', ({ id, count }) => counts.push(`${id}=${count}`));
  assert.strictEqual(d.push('t1', 'Fais la boutique'), 1);
  assert.strictEqual(d.push('t1', 'Puis le HUD'), 2);
  await flushed();
  assert.deepStrictEqual(sent, [], 'not while it starts');
  term.set('t1', 'ready');
  await flushed();
  assert.deepStrictEqual(sent, ['t1:Fais la boutique']);
  assert.strictEqual(d.pending('t1'), 1);
  // Still "ready" (the agent did not show its work yet): the next one waits.
  term.set('t1', 'ready');
  await flushed();
  assert.strictEqual(sent.length, 1);
  term.set('t1', 'busy');
  term.set('t1', 'ready');
  await flushed();
  assert.deepStrictEqual(sent, ['t1:Fais la boutique', 't1:Puis le HUD']);
  assert.strictEqual(d.pending('t1'), 0);
  assert.ok(counts.includes('t1=2') && counts.at(-1) === 't1=0', counts.join(' '));
  d.stop();
});

test('delivery: Brique’s notes waiting together go as one message, never with the person’s request', async () => {
  const term = fakeTerminals({ t1: 'busy' });
  const sent = [];
  const d = new Delivery({ terminals: term, send: async (_id, text) => { sent.push(text); return true; }, watchdogMs: 5000, gatherMs: 0 });
  d.push('t1', 'Modèle Arbre posé.', { quiet: true });
  d.push('t1', 'Modèle Maison posé.', { quiet: true });
  d.push('t1', 'Ajoute un pont', { quiet: false });
  d.push('t1', 'Modèle Pont posé.', { quiet: true });
  term.set('t1', 'ready');
  await flushed();
  assert.deepStrictEqual(sent, ['Messages de Brique (2) : 1) Modèle Arbre posé. 2) Modèle Maison posé.']);
  term.set('t1', 'busy');
  term.set('t1', 'ready');
  await flushed();
  assert.strictEqual(sent[1], 'Ajoute un pont');
  term.set('t1', 'busy');
  term.set('t1', 'ready');
  await flushed();
  assert.strictEqual(sent[2], 'Modèle Pont posé.');
  assert.strictEqual(joinNotes(['a']), 'a');
  d.stop();
});

test('delivery: a note for an agent with nothing to do waits a moment for the next ones, a request never waits', async () => {
  const term = fakeTerminals({ t1: 'ready' });
  const sent = [];
  const d = new Delivery({ terminals: term, send: async (_id, text) => { sent.push(text); return true; }, watchdogMs: 5000, gatherMs: 60, gatherMaxMs: 400 });
  d.push('t1', 'Image A prête.', { quiet: true });
  await wait(20);
  d.push('t1', 'Image B prête.', { quiet: true });
  await wait(20);
  assert.deepStrictEqual(sent, [], 'gathering');
  await wait(120);
  assert.deepStrictEqual(sent, ['Messages de Brique (2) : 1) Image A prête. 2) Image B prête.']);
  // A request of the person behind a note: no gathering, both go at once in order.
  term.set('t1', 'busy');
  d.push('t1', 'Note C.', { quiet: true });
  d.push('t1', 'Ma demande');
  term.set('t1', 'ready');
  await flushed();
  assert.strictEqual(sent[1], 'Note C.');
  d.stop();
});

test('delivery: no sign of work, the next request goes after the watchdog; a failed typing puts it back', async () => {
  const term = fakeTerminals({ t1: 'ready' });
  const sent = [];
  let fail = true;
  const d = new Delivery({ terminals: term, send: async (_id, text) => { if (fail) { fail = false; throw new Error('cassé'); } sent.push(text); return true; }, watchdogMs: 40, gatherMs: 0 });
  const errors = [];
  d.on('error', (e) => errors.push(e.error));
  d.push('t1', 'Un');
  d.push('t1', 'Deux');
  await flushed();
  assert.deepStrictEqual(errors, ['cassé']);
  assert.strictEqual(d.pending('t1'), 2, 'back in front of the queue');
  await wait(60);
  assert.deepStrictEqual(sent, ['Un'], 'retried');
  await wait(70);
  assert.deepStrictEqual(sent, ['Un', 'Deux'], 'watchdog: the agent never showed it worked');
  d.stop();
});

test('delivery: nothing is typed while Brique tests the game; Brique’s notes say they are notes; what is on its way shows as active', async () => {
  const term = fakeTerminals({ t1: 'ready' });
  const sent = [];
  let held = true;
  let release = null;
  const d = new Delivery({
    terminals: term, gatherMs: 0, watchdogMs: 5000, held: (id) => held && id === 't1',
    // Typing waits for the copy of the scripts: the test says when it is over.
    send: (id, text, opts) => new Promise((resolve) => { release = () => { sent.push([text, { quiet: opts.quiet }]); resolve(true); }; }),
  });
  assert.strictEqual(d.active('t1'), false);
  assert.strictEqual(d.push('t1', 'Ajoute un pont'), 1, 'waits, counted for the pane');
  term.set('t1', 'ready');
  await flushed();
  assert.deepStrictEqual(sent, [], 'held during the test');
  assert.strictEqual(d.pending('t1'), 1);
  assert.strictEqual(d.active('t1'), true, 'a request waits: no automatic test now');
  // The test is over: what waited goes.
  held = false;
  d.deliver('t1');
  await flushed();
  assert.strictEqual(d.pending('t1'), 1, 'being prepared still shows');
  assert.strictEqual(d.active('t1'), true);
  release();
  await flushed();
  assert.deepStrictEqual(sent, [['Ajoute un pont', { quiet: false }]]);
  assert.strictEqual(d.pending('t1'), 0);
  assert.strictEqual(d.active('t1'), true, 'typed, the agent has not shown it works yet');
  term.set('t1', 'busy');
  await flushed();
  assert.strictEqual(d.active('t1'), false);
  // A note of Brique's: typed with quiet, so its copy of the scripts is kept apart from the person's.
  d.push('t1', 'Image A prête.', { quiet: true });
  term.set('t1', 'ready');
  await flushed();
  release();
  await flushed();
  assert.deepStrictEqual(sent[1], ['Image A prête.', { quiet: true }]);
  d.stop();
});

test('delivery: requests of a stopped agent wait for « Relancer », go with « Fermer »; unknown agents refused', async () => {
  const term = fakeTerminals({ t1: 'busy', t2: 'starting', i1: 'ready' });
  const sent = [];
  // The agent is gone when its text was about to be typed.
  const d = new Delivery({ terminals: term, send: async (id, text) => { if (term.statuses[id] === 'exited') return false; sent.push(`${id}:${text}`); return true; }, watchdogMs: 5000, gatherMs: 0 });
  d.push('t1', 'A');
  d.push('t1', 'B');
  term.set('t1', 'exited');
  await flushed();
  assert.strictEqual(d.pending('t1'), 2);
  assert.strictEqual(d.push('t1', 'C'), false, 'not for a stopped agent');
  d.move('t1', 't2');
  assert.strictEqual(d.pending('t1'), 0);
  assert.strictEqual(d.pending('t2'), 2);
  term.set('t2', 'ready');
  await flushed();
  assert.deepStrictEqual(sent, ['t2:A']);
  d.drop('t2');
  assert.strictEqual(d.pending('t2'), 0);
  assert.strictEqual(d.push('nope', 'x'), false);
  assert.strictEqual(d.push('i1', 'x'), false, 'not an agent');
  assert.strictEqual(d.push('t2', '   '), false, 'nothing to say');
  d.stop();
});

test('terminals: Claude Code says itself that it starts and ends', async () => {
  const { spawn, ptys } = fakePtyFactory();
  const t = new Terminals(spawn);
  const { id } = t.start({ command: { file: 'x', args: [] }, cwd: os.tmpdir(), meta: { kind: 'agent' } });
  const s = t.sessions.get(id);
  ptys[0].emit('data', '❯\r\n⏵⏵ accept edits on (shift+tab to cycle)');
  await wait(20);
  s.lastOutput = Date.now() - 600;
  t.tick();
  assert.strictEqual(s.status, 'ready', 'its box is there');
  t.says(id, true);
  assert.strictEqual(s.status, 'busy', 'at once');
  ptys[0].emit('data', '\x1b[2J\x1b[H✻ Réfléchit… (esc to interrupt)');
  await wait(20);
  t.tick();
  t.says(id, false);
  t.tick();
  assert.strictEqual(s.status, 'busy', 'still at it on its screen: its own checks run');
  ptys[0].emit('data', '\x1b[2J\x1b[H❯\r\n⏵⏵ accept edits on (shift+tab to cycle)');
  await wait(450);
  assert.strictEqual(s.status, 'ready');
  t.killAll();
});

test('terminals: a new display of Claude Code: its own word is enough', async () => {
  const { spawn, ptys } = fakePtyFactory();
  const t = new Terminals(spawn);
  const { id } = t.start({ command: { file: 'x', args: [] }, cwd: os.tmpdir(), meta: { kind: 'agent', agentId: 'claude' } });
  const s = t.sessions.get(id);
  s.status = 'ready';
  t.says(id, true);
  s.lastWorking = 0;
  ptys[0].emit('data', '\x1b[2J\x1b[Hun affichage jamais vu, 12 secondes');
  await wait(20);
  t.tick();
  assert.strictEqual(s.status, 'busy');
  t.says(id, false);
  await wait(450);
  t.tick();
  assert.strictEqual(s.status, 'ready');
  // Stopped with Esc: nothing says it ended, it stops drawing.
  t.says(id, true);
  t.write(id, '\x1b', 'pc:1');
  s.lastWorking = 0;
  s.lastOutput = Date.now() - 5000;
  t.tick();
  assert.strictEqual(s.status, 'ready');
  t.write(id, 'a', 'pc:1');
  s.lastOutput = Date.now();
  t.tick();
  assert.strictEqual(s.status, 'ready', 'typing is not work');
  t.killAll();
});

test('a request Claude Code did not take: Enter once more, then the person is told', async () => {
  const { spawn, ptys } = fakePtyFactory();
  const t = new Terminals(spawn);
  const { id } = t.start({ command: { file: 'x', args: [] }, cwd: os.tmpdir(), meta: { kind: 'agent', agentId: 'claude' } });
  const s = t.sessions.get(id);
  const typed = [];
  ptys[0].write = (d) => typed.push(d);
  s.status = 'ready';
  s.lastOutput = 1;
  const d = new Delivery({ terminals: t, send: (x, text) => t.typeLine(x, text), watchdogMs: 300 });
  const lost = [];
  d.on('perdue', (e) => lost.push(e.text));
  ptys[0].emit('data', '> Ajoute un panier au site');
  s.lastOutput = 1;
  d.push(id, 'Ajoute un panier au site');
  await wait(1100);
  assert.strictEqual(typed.filter((x) => x === '\r').length, 2);
  assert.deepStrictEqual(lost, ['Ajoute un panier au site']);
  d.push(id, 'Ajoute un menu');
  await wait(300);
  t.says(id, true);
  t.says(id, false);
  await wait(900);
  assert.strictEqual(lost.length, 1, 'taken: nothing to say');
  d.stop();
  t.killAll();
});

test('terminals: the folder question keeps the agent "starting"; once answered it is ready after a quiet moment', async () => {
  const { spawn, ptys } = fakePtyFactory();
  const t = new Terminals(spawn);
  const statuses = [];
  const trust = [];
  t.on('status', (s) => statuses.push(s.status));
  t.on('trust', (s) => trust.push(s.on));
  const { id } = t.start({ command: { file: 'x', args: [] }, cwd: os.tmpdir(), meta: { kind: 'agent' } });
  const s = t.sessions.get(id);
  ptys[0].emit('data', 'Quick safety check: Is this a project you created or one you\r\ntrust? 1. Yes, I trust this folder  2. No, exit');
  await wait(60);
  s.startedAt = 0;
  s.lastOutput = 0;
  t.tick();
  assert.strictEqual(s.status, 'starting', 'cannot take a request yet');
  assert.deepStrictEqual(trust, [true]);
  assert.strictEqual(t.snapshot(id).trust, true);
  // Claude Code's words for a project and for a copy: not work, in spite of « esc to cancel ».
  for (const words of ['Trust this folder?', 'Trust every worktree listed in this folder, now or later?']) {
    ptys[0].emit('data', `\x1b[2J\x1b[H${words}\r\n❯ No, exit\r\nYes\r\nenter to confirm · esc to cancel`);
    await wait(60);
    t.tick();
    assert.strictEqual(s.status, 'starting', words);
  }
  // Answered: the CLI redraws its own screen.
  ptys[0].emit('data', '\x1b[2J\x1b[HClaude Code\r\n> ');
  await wait(60);
  t.tick();
  assert.deepStrictEqual(trust, [true, false]);
  assert.strictEqual(s.status, 'starting', 'it loads after the answer');
  s.lastOutput = Date.now() - 3000;
  t.tick();
  assert.strictEqual(s.status, 'ready');
  // Later, an answer quoting the words is not the question.
  ptys[0].emit('data', '\r\nDo you trust this folder? is what Codex asks.');
  await wait(60);
  t.tick();
  assert.strictEqual(s.status, 'ready');
  assert.deepStrictEqual(statuses, ['ready']);
  t.killAll();
});

test('delivery: a request being prepared when « Relancer » or « Fermer » comes follows the agent, or goes with it', async () => {
  const term = fakeTerminals({ t1: 'ready', t2: 'starting', t3: 'ready' });
  let release = null;
  const sent = [];
  // Typing waits for the copy of the scripts: the test says when it is over.
  const send = (id, text) => new Promise((resolve) => {
    release = () => { const alive = ['ready', 'busy'].includes(term.statuses[id]); if (alive) sent.push(`${id}:${text}`); resolve(alive); };
  });
  const d = new Delivery({ terminals: term, send, gatherMs: 0, watchdogMs: 5000 });
  assert.strictEqual(d.push('t1', 'Fais A'), 0, 'nothing before it');
  await flushed();
  assert.strictEqual(d.pending('t1'), 1, 'being prepared still shows as waiting');
  term.statuses.t1 = 'exited';
  d.move('t1', 't2');
  release();
  await flushed();
  assert.strictEqual(d.pending('t2'), 1, 'it follows the new terminal');
  term.set('t2', 'ready');
  await flushed();
  release();
  await flushed();
  assert.deepStrictEqual(sent, ['t2:Fais A']);
  d.push('t3', 'Fais B');
  await flushed();
  d.drop('t3');
  term.statuses.t3 = 'exited';
  release();
  await flushed();
  assert.strictEqual(d.pending('t3'), 0, 'closed: gone with it');
  assert.deepStrictEqual(sent, ['t2:Fais A']);
  d.stop();
});

test('delivery: never types into the folder question, nor into a line the person is typing in the terminal', async () => {
  const term = fakeTerminals({ t1: 'ready' });
  let asking = true;
  let draft = { draft: false, lastInput: 0 };
  const base = term.snapshot;
  term.snapshot = (id) => ({ ...base(id), ...draft });
  term.folderQuestion = () => asking;
  const sent = [];
  let now = 100000;
  const d = new Delivery({ terminals: term, send: async (_id, text) => { sent.push(text); return true; }, gatherMs: 0, retryMs: 20, draftMs: 15000, now: () => now });
  d.push('t1', 'Fais le HUD');
  await wait(50);
  assert.deepStrictEqual(sent, [], 'the question is on screen');
  asking = false;
  draft = { draft: true, lastInput: now - 1000 };
  await wait(50);
  assert.deepStrictEqual(sent, [], 'the person is typing there');
  // A line left there long ago does not hold Brique forever.
  now += 20000;
  await wait(50);
  assert.deepStrictEqual(sent, ['Fais le HUD']);
  d.stop();
});

test('terminals: a folder question answered with Enter but left on screen does not hold the agent; terminal answers are not typing', async () => {
  const { typedText } = require('../src/main/terminals');
  assert.strictEqual(typedText('\x1b]11;rgb:0f0f/0d0d/0c0c\x07'), false, 'colour answer');
  assert.strictEqual(typedText('\x1b[<0;12;5M\x1b[12;5R\x1b[I'), false, 'mouse, cursor, focus');
  assert.strictEqual(typedText('ajoute un pnj'), true);
  const { spawn, ptys } = fakePtyFactory();
  const t = new Terminals(spawn);
  const { id } = t.start({ command: { file: 'x', args: [] }, cwd: os.tmpdir(), meta: { kind: 'agent' } });
  const s = t.sessions.get(id);
  t.write(id, '\x1b]11;rgb:0f0f/0d0d/0c0c\x07', 'pc:1');
  assert.strictEqual(t.snapshot(id).draft, false);
  ptys[0].emit('data', 'Do you trust the files in this folder?\r\n> 1. Yes, proceed');
  await wait(60);
  t.tick();
  assert.strictEqual(t.folderQuestion(id), true);
  assert.strictEqual(s.status, 'starting');
  t.write(id, '\r', 'pc:1');
  s.trustEnter = Date.now() - 5000;
  t.tick();
  assert.strictEqual(t.folderQuestion(id), false, 'answered, even if the words stay');
  assert.strictEqual(s.trust, false);
  s.lastOutput = Date.now() - 3000;
  t.tick();
  assert.strictEqual(s.status, 'ready');
  t.killAll();
});

test('terminals: one page owns an agent’s size; the person typing or touching another page gives it that page’s size', () => {
  const { spawn, ptys } = fakePtyFactory();
  const t = new Terminals(spawn);
  const sizes = [];
  t.on('size', (e) => sizes.push(`${e.cols}x${e.rows}`));
  const { id } = t.start({ command: { file: 'x', args: [] }, cwd: os.tmpdir(), cols: 100, rows: 30, meta: { kind: 'agent' } });
  const pty = ptys[0];
  assert.strictEqual(t.resize(id, 140, 40, 'pc:1'), true, 'the first page to size it owns it');
  assert.strictEqual(t.resize(id, 70, 50, 'web:tab:p1'), false, 'the tablet’s re-render does not resize it');
  assert.strictEqual(t.resize(id, 140, 40, 'pc:1'), false, 'the same size is not sent to the CLI again');
  assert.deepStrictEqual(pty.resizes, [[140, 40]]);
  // The person touches the terminal on the tablet: its size, at once.
  t.claim(id, 'web:tab:p1');
  assert.deepStrictEqual(pty.resizes.at(-1), [70, 50]);
  assert.strictEqual(t.resize(id, 150, 40, 'pc:1'), false, 'now the PC waits');
  // Each page's terminal reports its focus by itself (ConPTY asks for it): the owner's only, and it takes nothing.
  t.write(id, '\x1b[I', 'pc:1');
  t.write(id, '\x1b[O', 'web:tab:p1');
  assert.deepStrictEqual(pty.written, ['\x1b[O']);
  assert.deepStrictEqual(pty.resizes.at(-1), [70, 50]);
  // Typing on the PC: the PC's last size comes back.
  t.write(id, 'a', 'pc:1');
  assert.deepStrictEqual(pty.resizes.at(-1), [150, 40]);
  assert.strictEqual(t.snapshot(id).cols, 150);
  // The PC page goes: the tablet, still showing it, sizes it.
  t.release('pc:1');
  assert.deepStrictEqual(pty.resizes.at(-1), [70, 50]);
  assert.deepStrictEqual(sizes, ['140x40', '70x50', '150x40', '70x50']);
  // Brique itself (no page) still resizes as before.
  assert.strictEqual(t.resize(id, 90, 30), true);
  t.killAll();
});

test('terminals: a page’s own answers never take the size; the CLI reads one answer per question, even with the owner asleep', async () => {
  const { queryKinds, answerKind } = require('../src/main/terminals');
  // Each question xterm.js answers, and its answer, have the same name.
  assert.deepStrictEqual(queryKinds('\x1b[6n\x1b[?6n\x1b[5n\x1b[c\x1b[0c\x1b[>c\x1b[?2026$p\x1b[4$p\x1bP$qm\x1b\\\x1b]10;?;?\x07\x1b]4;1;?;2;?\x1b\\\x1b]11;#000\x07'),
    ['R', '?R', 'n', 'c', 'c', '>c', '?y2026', 'y4', '$r', 'osc10', 'osc11', 'osc4;1', 'osc4;2']);
  assert.deepStrictEqual(['\x1b[3;1R', '\x1b[?3;1R', '\x1b[0n', '\x1b[?1;2c', '\x1b[>0;276;0c', '\x1b[?2026;2$y', '\x1b[4;2$y', '\x1bP1$r0m\x1b\\', '\x1b]10;rgb:efef/e7e7/e0e0\x1b\\', '\x1b]4;1;rgb:f0f0/7171/6767\x1b\\'].map(answerKind),
    ['R', '?R', 'n', 'c', '>c', '?y2026', 'y4', '$r', 'osc10', 'osc4;1']);
  assert.deepStrictEqual(['\x1b[A', '\x1b[3~', '\x1b[<0;12;5M', 'a'].map(answerKind), [null, null, null, null], 'keys and mouse are not answers');

  const { spawn, ptys } = fakePtyFactory();
  const t = new Terminals(spawn);
  const { id } = t.start({ command: { file: 'x', args: [] }, cwd: os.tmpdir(), cols: 100, rows: 30, meta: { kind: 'agent' } });
  const pty = ptys[0];
  const s = t.sessions.get(id);
  t.resize(id, 140, 40, 'pc:1');
  t.resize(id, 70, 50, 'web:tab:p1');
  // The CLI asks its terminal about synchronized output, and its status (ConPTY passed the questions on).
  pty.emit('data', '\x1b[?2026$p\x1b[5n');
  // The tablet answers first: never a claim, and its answers wait for the size owner's (the PC).
  t.write(id, '\x1b[?2026;2$y', 'web:tab:p1');
  t.write(id, '\x1b[0n', 'web:tab:p1');
  assert.strictEqual(s.sizeOwner, 'pc:1');
  assert.deepStrictEqual(pty.written, []);
  t.write(id, '\x1b[?2026;2$y\x1b[0n', 'pc:1');
  await wait(400);
  assert.deepStrictEqual(pty.written, ['\x1b[?2026;2$y\x1b[0n'], 'each answer once');
  assert.deepStrictEqual(pty.resizes, [[140, 40]], 'the size did not move');
  // The PC window asleep: the tablet's answer goes alone a moment later, the PC's late one is dropped.
  pty.emit('data', '\x1b[6n');
  t.write(id, '\x1b[3;1R', 'web:tab:p1');
  assert.strictEqual(pty.written.length, 1, 'waits for the owner first');
  await wait(400);
  assert.deepStrictEqual(pty.written.slice(1), ['\x1b[3;1R']);
  assert.strictEqual(t.write(id, '\x1b[5;1R', 'pc:1'), false, 'answered already');
  // A page drawing the screen again answers old questions: nobody asks them now.
  assert.strictEqual(t.write(id, '\x1b[?1;2c\x1b[0n\x1b]11;rgb:0f0f/0d0d/0c0c\x1b\\', 'pc:1'), false);
  // A question cut in two in the output: one answer, at once from the owner.
  pty.emit('data', 'texte\x1b]11');
  pty.emit('data', ';?\x07');
  t.write(id, '\x1b]11;rgb:0f0f/0d0d/0c0c\x1b\\', 'web:tab:p1');
  t.write(id, '\x1b]11;rgb:0f0f/0d0d/0c0c\x1b\\', 'pc:1');
  await wait(400);
  assert.deepStrictEqual(pty.written.slice(2), ['\x1b]11;rgb:0f0f/0d0d/0c0c\x1b\\']);
  // Other things a terminal says by itself, and mouse reports, take nothing either; a key does.
  t.write(id, '\x1b[8;24;80t\x1b[?1u\x1b[<0;12;5M', 'web:tab:p1');
  assert.strictEqual(s.sizeOwner, 'pc:1');
  assert.deepStrictEqual(pty.written.at(-1), '\x1b[<0;12;5M', 'the mouse goes, the rest is the owner’s only');
  assert.strictEqual(t.snapshot(id).draft, false);
  // Keys and an answer sent together (a tablet's batch): the keys give the tablet the size, then its answer is the owner's.
  pty.emit('data', '\x1b[5n');
  t.write(id, 'ok\x1b[0n', 'web:tab:p1');
  assert.strictEqual(s.sizeOwner, 'web:tab:p1');
  assert.deepStrictEqual(pty.resizes.at(-1), [70, 50]);
  assert.strictEqual(pty.written.at(-1), 'ok\x1b[0n');
  assert.strictEqual(t.snapshot(id).draft, true);
  t.killAll();
});

test('team: what to do with a request — reuse, close, team full, fallback agent', () => {
  const chief = { id: 't1', meta: { role: 'main', agentId: 'codex', name: 'Codex', number: 1 } };
  const helper = (n, teamName) => ({ id: `t${n}`, meta: { role: 'helper', agentId: 'claude', name: 'Claude Code', number: n, teamName } });
  const installed = (id) => ['claude', 'codex'].includes(id);
  const base = { chief, installed, preferred: ['claude', 'codex'] };
  const live = [chief, helper(2, 'interface')];
  assert.strictEqual(planRequest(normalize({ nom: 'interface', tache: 'x' }), { ...base, live }).reuse.id, 't2');
  assert.strictEqual(planRequest(normalize({ nom: 'interface', fermer: true }), { ...base, live }).close.id, 't2');
  assert.ok(planRequest(normalize({ nom: 'map', fermer: true }), { ...base, live }).none);
  assert.deepStrictEqual(planRequest(normalize({ nom: 'map', tache: 'x' }), { ...base, live }), { start: 'codex', missing: null }, '"auto" = the chief’s kind');
  assert.deepStrictEqual(planRequest(normalize({ nom: 'map', agent: 'gemini', tache: 'x' }), { ...base, live }), { start: 'codex', missing: 'gemini' });
  const full = [chief, ...[2, 3, 4, 5].map((n) => helper(n, `aide-${n}`))];
  assert.strictEqual(full.length - 1, MAX_HELPERS);
  assert.match(planRequest(normalize({ nom: 'map', tache: 'x' }), { ...base, live: full }).full, /L’équipe est pleine \(4 aides : aide-2, aide-3, aide-4, aide-5\)/);
  assert.match(planRequest(normalize({ nom: 'map', tache: 'x' }), { ...base, installed: () => false, live }).error, /Aucun agent/);
  const gone = goneMessage({ name: 'interface', tag: 'claude-2', closed: false, screen: 'Claude Code\n\n  Je pose le HUD…\n> \n' });
  assert.strictEqual(gone, 'L’aide « interface » (claude-2) s’est arrêtée toute seule avant d’écrire equipe/rapports/interface.md : sa tâche n’est peut-être pas finie. La fin de son écran : Claude Code / Je pose le HUD… / > Vérifie dans les fichiers ce qui est fait, puis redonne la tâche (même "nom" : Brique relance une aide) ou fais-la toi-même.');
  assert.match(goneMessage({ name: 'map', tag: 'codex-3', closed: true }), /a été fermée par la personne avant/);
});

// The main process side of the team (ipc/terminals.js) with a real Terminals on fake terminals.
function teamWorld() {
  const project = projects.create({ name: `Equipe ${Date.now()} ${Math.random()}` });
  const { spawn, ptys } = fakePtyFactory();
  const terminals = new Terminals(spawn);
  const told = [];
  const delivery = new Delivery({ terminals, send: async (id, text) => { told.push([id, text]); return true; }, gatherMs: 0, watchdogMs: 5000 });
  const events = [];
  const handlers = new Map();
  const agentSessions = (pid) => terminals.list((m) => m.kind === 'agent' && m.projectId === pid).filter((s) => s.status !== 'exited');
  const sessionFor = (pid, tag) => {
    const live = agentSessions(pid);
    return live.find((s) => `${s.meta.agentId}-${s.meta.number}` === tag) || live.find((s) => s.meta.role === 'main') || live[0] || null;
  };
  const ctx = {
    handle: (channel, fn) => handlers.set(channel, fn),
    listen: () => {},
    send: (channel, payload) => events.push([channel, payload]),
    prefs: { get: () => undefined },
    secrets: { get: () => null, has: () => false },
    mapper: { refresh: async () => null },
    taskLog: { finish: () => {}, noteRequest: () => {}, noteTyped: () => {} },
    awaitingReport: new Map(),
    terminals,
    delivery,
    agentSessions,
    sessionFor,
    tellAgent: (pid, tag, text) => { const s = sessionFor(pid, tag); if (s) delivery.push(s.id, text, { quiet: true }); },
  };
  require('../src/main/ipc/terminals').register(ctx);
  const pending = (id) => delivery.queues.get(id)?.items.map((i) => i.text) || [];
  return { project, ctx, handlers, terminals, delivery, events, told, ptys, pending, agentSessions };
}

test('team: requests dropped together never pass 4 helpers nor start two with one name; « Reprendre » brings a helper back only as itself', async () => {
  const w = teamWorld();
  try {
    const chief = w.handlers.get('term:startAgent')({ projectId: w.project.id, agentId: 'claude' });
    assert.strictEqual(chief.meta.role, 'main');
    const names = ['a', 'b', 'a', 'c', 'd', 'e', 'f'];
    await Promise.all(names.map((nom) => w.ctx.teamRequest({ projectId: w.project.id, request: normalize({ nom, tache: `Tâche ${nom}` }), chief: 'claude-1' })));
    const helpers = w.agentSessions(w.project.id).filter((s) => s.meta.role === 'helper');
    assert.deepStrictEqual(helpers.map((s) => s.meta.teamName), ['a', 'b', 'c', 'd']);
    assert.ok(helpers.every((s) => s.meta.role === 'helper'));
    // « a » asked twice: one helper, its first brief then the next task.
    const a = helpers[0];
    assert.match(w.pending(a.id)[0], /^Tu es une aide de l’équipe Brique\. Ton nom d’équipe : « a »/);
    assert.match(w.pending(a.id)[1], /^Nouvelle tâche du chef pour l’aide « a »/);
    // The chief is told the team is full, for « e » and « f ».
    const toChief = w.pending(chief.id);
    assert.strictEqual(toChief.filter((t) => t.startsWith('L’équipe est pleine')).length, 2, toChief.join(' | '));
    // Every page hears of each helper and of its team name.
    assert.strictEqual(w.events.filter(([c]) => c === 'term:started').length, 5);
    assert.ok(w.events.some(([c, p]) => c === 'term:meta' && p.meta.teamName === 'a'));
    // « Reprendre » (agent-records.js): the chief, and a helper only with its team name and its unfinished task, never
    // as a plain agent.
    const saved = projects.get(w.project.id).agents;
    assert.strictEqual(saved.find((r) => r.slot === chief.meta.slot)?.role, 'main');
    for (const s of helpers) {
      const r = saved.find((x) => x.slot === s.meta.slot);
      assert.deepStrictEqual([r?.role, r?.teamName, r?.pending], ['helper', s.meta.teamName, true], s.meta.teamName);
    }
    const { plan } = require('../src/main/agent-records').resumePlan(projects.get(w.project.id));
    assert.strictEqual(plan[0].role, 'main');
    assert.ok(plan.slice(1).every((r) => r.teamName), 'a helper never comes back as a plain agent');
  } finally { w.terminals.killAll(); w.delivery.stop(); }
});

test('team: a helper closed or crashed before its report is reported to its chief; « fermer » and « Relancer » are not', async () => {
  const w = teamWorld();
  try {
    const chief = w.handlers.get('term:startAgent')({ projectId: w.project.id, agentId: 'claude' });
    const ask = (nom, extra = {}) => w.ctx.teamRequest({ projectId: w.project.id, request: normalize({ nom, tache: `Tâche ${nom}`, ...extra }), chief: 'claude-1' });
    await ask('ui');
    await ask('map');
    await ask('sons');
    const byName = (n) => w.agentSessions(w.project.id).find((s) => s.meta.teamName === n);
    // Closed by the person: its chief gets the end of its screen.
    const ui = byName('ui');
    w.ptys.find((p) => p.opts.env.BRIQUE_TERM_ID === ui.id).emit('data', 'Je construis le HUD');
    await wait(60);
    await w.handlers.get('term:kill')(ui.id);
    assert.ok(w.events.some(([c, p]) => c === 'term:closed' && p.id === ui.id));
    assert.match(w.pending(chief.id).at(-1), /^L’aide « ui » \(claude-2\) a été fermée par la personne avant d’écrire equipe\/rapports\/ui\.md : sa tâche n’est peut-être pas finie\. La fin de son écran : Je construis le HUD/);
    // Crashed.
    const map = byName('map');
    w.ptys.find((p) => p.opts.env.BRIQUE_TERM_ID === map.id).emit('exit', { exitCode: 1 });
    w.ctx.helperGone(map.id);
    assert.match(w.pending(chief.id).at(-1), /^L’aide « map » .* s’est arrêtée toute seule/);
    // « Relancer » on a helper: same team name, its waiting brief and the report its chief waits for follow it.
    const sons = byName('sons');
    const before = w.pending(sons.id);
    const fresh = await w.handlers.get('term:restart')({ id: sons.id });
    assert.notStrictEqual(fresh.id, sons.id);
    assert.strictEqual(fresh.meta.teamName, 'sons');
    assert.deepStrictEqual(w.pending(fresh.id), before);
    assert.strictEqual(w.ctx.awaitingReport.get(fresh.id)?.name, 'sons');
    assert.ok(w.events.some(([c, p]) => c === 'term:closed' && p.id === sons.id && p.replacedBy === fresh.id));
    // The chief's own {"fermer": true}: closed without a message.
    const count = w.pending(chief.id).length;
    await ask('sons', { fermer: true });
    assert.ok(!w.agentSessions(w.project.id).some((s) => s.meta.teamName === 'sons'));
    assert.strictEqual(w.pending(chief.id).length, count);
    assert.ok(w.events.some(([c, p]) => c === 'team:news' && p.text === 'Aide « sons » fermée.'));
    // The chief leaves: the oldest agent left takes its role, every page is told.
    const extra = w.handlers.get('term:startAgent')({ projectId: w.project.id, agentId: 'codex' });
    await w.handlers.get('term:kill')(chief.id);
    assert.strictEqual(w.terminals.snapshot(extra.id).meta.role, 'main');
    assert.ok(w.events.some(([c, p]) => c === 'term:meta' && p.id === extra.id && p.meta.role === 'main'));
  } finally { w.terminals.killAll(); w.delivery.stop(); }
});

test('remote: a tablet page is told apart from the others; its going away is said', async () => {
  const token = crypto.randomBytes(16).toString('hex');
  let data = { devices: [{ id: 'dev1', name: 'Tablette', hash: crypto.createHash('sha256').update(token).digest('hex'), created: Date.now(), lastSeen: Date.now() }] };
  const fired = [];
  const port = 47851;
  const server = new RemoteServer({
    appDir: path.join(__dirname, '..'), preloadFile: path.join(__dirname, '..', 'src', 'main', 'preload.js'), port, allowLocal: true, addresses: () => [],
    invoke: async () => ({ ok: true }), fire: (...args) => fired.push(args), store: { get: () => data, set: (d) => { data = d; } },
  });
  await server.start();
  const gone = [];
  server.on('gone', (page) => gone.push(page));
  const headers = { Host: `127.0.0.1:${port}`, Cookie: `brique_appareil=${token}` };
  try {
    await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/api/send', headers: { ...headers, 'Content-Type': 'application/json', 'X-Brique': '1', 'X-Brique-Page': 'p1' } }, (res) => { res.resume(); res.on('end', resolve); });
      req.on('error', reject);
      req.end(JSON.stringify({ items: [['term:resize', ['t1', 80, 24]]] }));
    });
    assert.deepStrictEqual(fired, [['term:resize', ['t1', 80, 24], 'web:dev1:p1']]);
    const stream = http.get({ host: '127.0.0.1', port, path: '/api/events?page=p1', headers });
    await new Promise((resolve) => stream.on('response', resolve));
    stream.destroy();
    for (let i = 0; i < 40 && !gone.length; i++) await wait(25);
    assert.deepStrictEqual(gone, ['web:dev1:p1']);
  } finally { server.stop(); }
});

test('terminals: output goes in batches, questions at once, nothing lost while nobody looks', async () => {
  const { Terminals } = require('../src/main/terminals');
  const ptys = [];
  const t = new Terminals(() => { const p = { onData: (fn) => { p.say = fn; }, onExit() {}, write() {}, kill() {}, resize() {} }; ptys.push(p); return p; });
  const got = [];
  t.on('data', ({ id, data }) => got.push([id, data]));
  const a = t.start({ command: { file: 'x', args: [] } }).id;
  const b = t.start({ command: { file: 'x', args: [] } }).id;
  ptys[0].say('1');
  await wait(25);
  assert.deepStrictEqual(got.splice(0), [[a, '1']], 'soon after a quiet moment');
  for (let i = 0; i < 5; i++) { ptys[0].say('x'); ptys[1].say('y'); }
  assert.deepStrictEqual(got, []);
  await wait(80);
  assert.deepStrictEqual(got.splice(0), [[a, 'xxxxx'], [b, 'yyyyy']], 'together');
  t.away = () => true;
  ptys[0].say('cache');
  await wait(100);
  assert.deepStrictEqual(got, []);
  ptys[0].say('\x1b[6n');
  await wait(10);
  assert.deepStrictEqual(got.splice(0), [[a, 'cache\x1b[6n']], 'a question of the CLI is never held back');
  ptys[1].say('fin');
  assert.strictEqual(t.snapshot(b).buffer, 'yyyyyfin');
  assert.deepStrictEqual(got.splice(0), [[b, 'fin']], 'sent before the snapshot, not again after');
  await t.killAll();
});
