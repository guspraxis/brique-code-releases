const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmpDir } = require('./tmp');
const projects = require('../src/main/projects');
const terminals = require('../src/main/ipc/terminals');
const { Taches } = require('../src/main/taches');

process.env.BRIQUE_FAKE_AGENT = 'x';

function setup(t, { ready = ['claude', 'codex'], used = {} } = {}) {
  const dir = tmpDir('brique-taches-');
  t.mock.method(projects, 'get', (id) => (id === 'p' ? { id, dir } : null));
  t.mock.method(terminals, 'relays', () => ready);
  const live = new Set();
  const asked = [];
  let n = 0;
  const make = () => new Taches({
    send() {}, terminals: { snapshot: (id) => (live.has(id) ? { status: 'ready' } : null) },
    delivery: { push: (id, text) => { asked.push(text); return 0; } },
  }, {
    readUsage: () => used,
    start: async ({ agentId }) => { n += 1; live.add(`t${n}`); return { id: `t${n}`, meta: { agentId, name: agentId, number: n, espace: n } }; },
    close: (id) => live.delete(id),
  });
  return { dir, live, asked, make };
}
const settle = () => new Promise((r) => setTimeout(r, 20));

test('three tasks at a time, the next one starts when one is done', async (t) => {
  const s = setup(t);
  const board = s.make();
  board.add('p', '- un\n2. deux\n\ntrois\nquatre');
  assert.deepStrictEqual(board.board('p').list.map((x) => x.text), ['un', 'deux', 'trois', 'quatre']);
  await settle();
  assert.strictEqual(s.asked.length, 0); // nothing before « Tout lancer »
  board.auto('p', true);
  await settle();
  assert.strictEqual(s.asked.length, 3);
  assert.deepStrictEqual(board.running('p').map((x) => x.by), ['claude', 'codex', 'claude']); // shared between the AIs
  board.done('t1', { state: 'ajoute' });
  board.done('t2', { state: 'a-valider' });
  await settle();
  assert.deepStrictEqual(board.board('p').list.map((x) => x.state), ['fini', 'a-relire', 'en-cours', 'en-cours']);
  board.decided('p', 2, { state: 'refuse' });
  await settle();
  assert.match(board.board('p').list[1].note, /refusé/);
  assert.strictEqual(board.running('p').length, 2); // never started again by itself
});

test('the AI with the most left on its subscription', (t) => {
  const s = setup(t, { used: { claude: { five: { used: 90 } }, codex: { five: { used: 10 } } } });
  const board = s.make();
  assert.strictEqual(board.pick('p', {}), 'codex');
  assert.strictEqual(board.pick('p', { agentId: 'claude' }), 'claude');
  assert.strictEqual(board.pick('p', { agentId: 'gemini' }), null);
});

test('an agent that stops gives its task back, and Brique closed keeps the board', async (t) => {
  const s = setup(t);
  const board = s.make();
  board.add('p', 'un\ndeux');
  const [one, two] = board.board('p').list;
  await board.launch('p', one.id);
  assert.throws(() => board.remove('p', one.id), /arrête-la/);
  board.gone('t1');
  assert.strictEqual(one.state, 'a-faire');
  await board.launch('p', two.id);
  assert.ok(fs.existsSync(path.join(s.dir, '.brique', 'taches.json')));
  const again = s.make().board('p');
  assert.deepStrictEqual(again.list.map((x) => x.state), ['a-faire', 'a-faire']);
  assert.match(again.list[1].note, /Interrompue/);
});

test('manual launches share the three slots with automatic launches', async (t) => {
  const s = setup(t);
  const board = s.make();
  const { list } = board.add('p', 'un\ndeux\ntrois\nquatre');
  await Promise.all(list.slice(0, 3).map((x) => board.launch('p', x.id)));
  await assert.rejects(board.launch('p', list[3].id), /Trois tâches/);
  assert.strictEqual(s.asked.length, 3);
  assert.strictEqual(list[3].state, 'a-faire');
});

test('a pending decision survives restart and only the copy decides the task', async (t) => {
  const s = setup(t);
  const b = s.make();
  const [task] = b.add('p', 'un').list;
  await b.launch('p', task.id);
  b.done('t1', { state: 'a-valider' });
  const again = s.make();
  assert.throws(() => again.change('p', task.id, { state: 'fini' }), /Accepte/);
  assert.throws(() => again.remove('p', task.id), /Accepte/);
  await again.launch('p', task.id);
  assert.strictEqual(s.asked.length, 1);
  const history = s.make();
  history.decided('p', 1, { state: 'refuse' });
  assert.strictEqual(history.find('p', task.id).state, 'a-faire');
  await history.launch('p', task.id);
  history.done('t2', { state: 'rien' });
  history.change('p', task.id, { state: 'fini' });
  assert.strictEqual(history.find('p', task.id).state, 'fini');
});

test('reject oversized batches and edits without partial saves', (t) => {
  const b = setup(t).make();
  assert.throws(() => b.add('p', 'une\n'.repeat(51)), /50/);
  assert.throws(() => b.add('p', 'une\n' + 'x'.repeat(4001)), /4 000/);
  const { list } = b.add('p', 'une\n'.repeat(50));
  assert.strictEqual(list.length, 50);
  assert.throws(() => b.change('p', list[0].id, { text: 'x'.repeat(4001) }), /4 000/);
  assert.strictEqual(list[0].text, 'une');
});

test('dependencies persist, reject cycles and block manual and automatic starts', async (t) => {
  const s = setup(t);
  const b = s.make();
  const [a, x, y] = b.add('p', 'first\nsecond\nthird').list;
  b.change('p', x.id, { after: [a.id] });
  b.change('p', y.id, { after: [x.id], priority: 2 });
  assert.throws(() => b.change('p', a.id, { after: [y.id] }), /circulaire/);
  assert.throws(() => b.remove('p', x.id), /dépendance/);
  const next = s.make();
  await assert.rejects(next.launch('p', x.id), /prérequis/);
  next.auto('p', true);
  await settle();
  assert.equal(s.asked.length, 1);
  assert.match(s.asked[0], /^first/);
});

test('automatic starts prefer high priority and keep explicit agent', async (t) => {
  const s = setup(t);
  const b = s.make();
  const [, urgent] = b.add('p', 'low\nhigh').list;
  b.change('p', urgent.id, { priority: 2, agentId: 'codex' });
  b.auto('p', true);
  await settle();
  assert.match(s.asked[0], /^high/);
  assert.equal(urgent.by, 'codex');
});

const mission = (b, opts = {}) => b.control('p', 'prepare', { goal: 'Livrer', plan: 'A\nB\n[1,2] C', ...opts });

test('mission preview is atomic, rejects forward references, cycles and bad limits', (t) => {
  const b = setup(t).make();
  for (const opts of [{ parallel: 4 }, { minutes: 0 }, { limit: 2 }, { plan: '[1] test' },
    { plan: 'X\n[3] Y' }, { retries: -1 }, { budget: 0.1 }, { goal: '' }]) assert.throws(() => mission(b, opts));
  assert.equal(b.board('p').list.length, 0);
  const m = mission(b);
  assert.equal(m.status, 'draft');
  assert.throws(() => b.auto('p', true));
  assert.throws(() => b.control('p', 'start', { id: 'old' }));
});

test('mission isolates old tasks and waits for both dependencies, including a manual review', async (t) => {
  const s = setup(t);
  const b = s.make();
  b.add('p', 'unrelated');
  const m = mission(b, { parallel: 2 });
  await settle();
  assert.equal(s.asked.length, 0);
  b.control('p', 'start', m);
  await settle();
  assert.equal(s.asked.length, 2);
  assert.ok(!s.asked.some((x) => x.includes('unrelated')));
  b.done('t1', { state: 'a-valider' });
  b.done('t2', { state: 'ajoute' });
  await settle();
  assert.equal(s.asked.length, 2);
  b.decided('p', 1, { state: 'ajoute' });
  await settle();
  assert.equal(s.asked.length, 3);
  b.done('t3', { state: 'ajoute' });
  assert.equal(m.status, 'done');
  assert.equal(b.board('p').list[0].state, 'a-faire');
});

test('pause and restart do not arm an interrupted mission automatically', async (t) => {
  const s = setup(t);
  const b = s.make();
  const m = mission(b, { parallel: 1 });
  b.control('p', 'start', m);
  await settle();
  b.control('p', 'pause', m);
  b.done('t1', { state: 'ajoute' });
  await settle();
  assert.equal(s.asked.length, 1);
  b.control('p', 'start', m);
  await settle();
  const other = s.make();
  const recovered = other.board('p');
  assert.equal(recovered.mission.status, 'paused');
  await other.next('p');
  assert.equal(s.asked.length, 2);
  assert.equal(recovered.list[0].state, 'fini');
  assert.equal(recovered.list[1].state, 'a-faire');
});

test('token counters are cumulative and prevent the next delivery', async (t) => {
  const s = setup(t);
  const b = s.make();
  const m = mission(b, { parallel: 1, budget: 30 });
  b.control('p', 'start', m);
  await settle();
  b.tokens('t1', { input: 20, output: 2 });
  b.tokens('t1', { input: 24, output: 6 });
  assert.equal(m.used, 30);
  assert.equal(m.status, 'paused');
  b.done('t1', { state: 'ajoute' });
  await settle();
  assert.equal(s.asked.length, 1);
  assert.throws(() => b.control('p', 'start', m), /Budget/);
  b.control('p', 'limits', { id: m.id, minutes: 90, budget: 100 });
  assert.equal(m.status, 'paused');
  assert.equal(m.used, 30);
  b.control('p', 'start', m);
  await settle();
  assert.equal(s.asked.length, 2);
});

test('deadline and stop while the terminal is starting cannot deliver a request', async (t) => {
  const s = setup(t);
  const b = s.make();
  let resolve;
  b.startAgent = () => new Promise((r) => { resolve = r; });
  const m = mission(b);
  b.control('p', 'start', m);
  m.since -= 3600001;
  assert.equal(b.check('p'), false);
  assert.equal(m.status, 'paused');
  b.control('p', 'stop', m);
  resolve({ id: 'late', meta: { espace: 1 } });
  await settle();
  assert.equal(s.asked.length, 0);
  assert.equal(m.status, 'stopped');
});

test('a mission never runs directly in the working directory', async (t) => {
  const s = setup(t);
  const b = s.make();
  b.startAgent = async (opts) => {
    assert.equal(opts.droits, 'auto');
    assert.equal(opts.seul, true);
    return { id: 'direct', meta: {} };
  };
  const m = mission(b);
  b.control('p', 'start', m);
  await settle();
  assert.equal(m.status, 'paused');
  assert.match(m.reason, /copie/);
  assert.equal(s.asked.length, 0);
});

test('planning uses project memory, a separate copy and plan permissions', async (t) => {
  const s = setup(t);
  const b = s.make();
  t.mock.method(require('../src/main/memoire'), 'resume', () => 'Repère local');
  b.startAgent = async (opts) => {
    assert.equal(opts.copie, true);
    return { id: 'planner', meta: { droits: opts.droits, espace: 4 } };
  };
  assert.equal(await b.propose('p', { goal: 'mission' }), 'planner');
  assert.match(s.asked[0], /Repère local/);
  assert.equal(b.board('p').list.length, 0);
});

test('late usage is counted even after the terminal leaves the board', async (t) => {
  const b = setup(t).make();
  const m = mission(b, { plan: 'A' });
  b.control('p', 'start', m);
  await settle();
  b.done('t1', { state: 'ajoute' });
  b.tokens('t1', { input: 50, output: 10 });
  b.tokens('t1', { input: 50, output: 10 });
  assert.equal(m.used, 60);
  assert.equal(m.status, 'done');
});

test('a refused copy cannot release a dependent step', async (t) => {
  const s = setup(t);
  const b = s.make();
  const m = mission(b, { plan: 'A\n[1] B' });
  b.control('p', 'start', m);
  await settle();
  b.done('t1', { state: 'tests' });
  assert.equal(m.status, 'paused');
  assert.throws(() => b.control('p', 'start', m), /copies/);
  b.decided('p', 1, { state: 'refuse' });
  assert.equal(s.asked.length, 1);
});

test('an interrupted step goes on in its copy, with its conversation', async (t) => {
  const s = setup(t);
  const b = s.make();
  const m = mission(b, { parallel: 1 });
  b.control('p', 'start', m);
  await settle();
  b.board('p').list[0].slot = 'aaaa';
  b.save('p');
  const restored = s.make();
  restored.ctx.assemblage = { espaces: { exists: () => true } };
  const opened = [];
  const start = restored.startAgent;
  restored.startAgent = (opts) => { opened.push(opts); return start(opts); };
  const step = restored.board('p').list[0];
  assert.equal(step.pending, true);
  assert.equal(restored.board('p').mission.status, 'paused');
  assert.equal(opened.length, 0); // nothing before « Reprendre »
  restored.control('p', 'start', m);
  await settle();
  assert.deepEqual([opened[0].copy, opened[0].slot, opened[0].resume], [1, 'aaaa', true]);
  assert.match(s.asked.at(-1), /^Cette étape a été interrompue/);
  // Its program stops, and its copy is gone meanwhile: it starts again from the project.
  restored.gone(step.term);
  assert.equal(step.state, 'a-relire');
  restored.ctx.assemblage.espaces.exists = () => false;
  restored.control('p', 'start', m);
  await settle();
  assert.equal(opened[1].copy, undefined);
  assert.doesNotMatch(s.asked.at(-1), /interrompue/);
});

test('a criterion is read from the plan, kept, and asked of the AI', async (t) => {
  const s = setup(t);
  const b = s.make();
  const m = mission(b, { plan: 'Créer le panier | fini quand : le total est bon\n[1] Tester | la page' });
  const [first, second] = b.board('p').list;
  assert.deepEqual([first.text, first.critere, second.text, second.critere], ['Créer le panier', 'le total est bon', 'Tester | la page', undefined]);
  b.change('p', second.id, { critere: 'la page s’ouvre' });
  assert.equal(s.make().board('p').list[1].critere, 'la page s’ouvre');
  b.control('p', 'start', m);
  await settle();
  assert.match(s.asked[0], /Critère de réussite de cette étape : « le total est bon »/);
  b.done('t1', { state: 'a-valider', unmet: true });
  assert.match(first.note, /pas confirmé le critère/);
  assert.equal(first.pending, true);
  assert.equal(s.asked.length, 1);
});

test('near-limit providers yield to another subscription, manual choice still wins', async (t) => {
  const b = setup(t, { used: { claude: { five: { used: 90 } }, codex: { five: { used: 80 } } } }).make();
  const m = mission(b, { parallel: 2 });
  b.control('p', 'start', m);
  await settle();
  assert.deepEqual(b.running('p').map((x) => x.by), ['codex', 'codex']);
  assert.equal(b.pick('p', { agentId: 'claude', mission: m.id }), 'claude');
});

test('missing agent pauses the mission instead of showing progress indefinitely', async (t) => {
  const b = setup(t, { ready: [] }).make();
  const m = mission(b);
  b.control('p', 'start', m);
  await settle();
  assert.equal(m.status, 'paused');
  assert.match(m.reason, /agents/);
});

test('a check that changes nothing ends its step only when the AI says so', async (t) => {
  const s = setup(t);
  const b = s.make();
  const answers = { t1: 'Tout marche.\n\n**ÉTAPE VALIDÉE**', t2: 'Il manque un test. Je ne peux pas dire ÉTAPE VALIDÉE ici.' };
  b.ctx.conversation = async (id) => ({ items: [{ k: 'texte', text: 'ÉTAPE VALIDÉE' }, { k: 'toi', text: 'x' }, { k: 'texte', text: answers[id] }] });
  const m = mission(b, { plan: 'Vérifier\n[1] Relire\n[2] Finir' });
  b.control('p', 'start', m);
  await settle();
  assert.match(s.asked[0], /ÉTAPE VALIDÉE$/);
  b.done('t1', { state: 'rien' });
  await settle();
  assert.equal(b.board('p').list[0].state, 'fini');
  assert.equal(s.asked.length, 2);
  b.done('t2', { state: 'rien' });
  await new Promise((r) => setTimeout(r, 1700));
  assert.equal(b.board('p').list[1].state, 'a-relire');
  assert.match(m.waiting, /Relire.*C’est bon/);
  assert.equal(m.since, null);
  b.change('p', b.board('p').list[1].id, { state: 'fini' });
  await settle();
  assert.equal(s.asked.length, 3);
  assert.equal(m.waiting, null);
  assert.ok(m.since);
});

test('the time of a mission stops while its AIs wait for the person', async (t) => {
  const s = setup(t);
  const b = s.make();
  const asking = new Set();
  b.ctx.terminals.snapshot = (id) => (s.live.has(id) ? { status: 'busy', asking: asking.has(id) } : null);
  const m = mission(b, { plan: 'A\nB', parallel: 2 });
  b.control('p', 'start', m);
  await settle();
  asking.add('t1');
  b.save('p');
  assert.match(m.waiting, /attend ta réponse/);
  assert.ok(m.since); // the other one works
  asking.add('t2');
  m.since -= 60000;
  b.save('p');
  assert.equal(m.since, null);
  assert.ok(m.elapsed >= 60000 && m.elapsed < 61000);
  assert.equal(b.check('p'), true);
  asking.clear();
  b.save('p');
  assert.ok(m.since);
  assert.equal(m.waiting, null);
  assert.ok(m.elapsed < 61000);
});

test('a numbered or bulleted plan keeps its prerequisites', (t) => {
  const b = setup(t).make();
  mission(b, { plan: '1. [] Créer A\n2) Créer B\n- [1, 2] Relier' });
  const { list } = b.board('p');
  assert.deepEqual(list.map((x) => x.text), ['Créer A', 'Créer B', 'Relier']);
  assert.deepEqual(list[2].after, [list[0].id, list[1].id]);
});

test('the time the PC slept is not the time of the mission', async (t) => {
  const b = setup(t).make();
  const m = mission(b, { minutes: 60 });
  b.control('p', 'start', m);
  await settle();
  m.since -= 8 * 3600000;
  m.seen = m.since + 600000; // worked 10 minutes, then the lid was closed
  assert.equal(b.check('p'), true);
  b.save('p');
  assert.ok(m.elapsed >= 600000 && m.elapsed < 601000, String(m.elapsed));
});

test('a step that goes on in its conversation does not count its tokens twice', async (t) => {
  const s = setup(t);
  const b = s.make();
  const totals = new Map();
  b.ctx.taskLog = { tokens: totals };
  b.ctx.assemblage = { espaces: { exists: () => true } };
  const start = b.startAgent;
  b.startAgent = async (opts) => { const r = await start(opts); r.meta.slot = 'aaaa'; return r; };
  const m = mission(b, { plan: 'A' });
  b.control('p', 'start', m);
  await settle();
  totals.set('aaaa', { input: 90, output: 10 });
  b.tokens('t1', { input: 90, output: 10 });
  b.gone('t1');
  b.control('p', 'start', m);
  await settle();
  b.tokens('t2', { input: 130, output: 20 });
  assert.equal(m.used, 150);
});

test('Autopilot tells when it needs the person or is over, never what they just did', async (t) => {
  const s = setup(t);
  const b = s.make();
  const told = [];
  b.ctx.notifyDesktop = (text, channel) => told.push([text, channel]);
  const m = mission(b, { plan: 'A\n[1] B' });
  b.control('p', 'start', m);
  await settle();
  b.control('p', 'pause', m);
  b.control('p', 'start', m);
  assert.equal(told.length, 0);
  b.done('t1', { state: 'a-valider' });
  assert.match(told[0][0], /t’attend.*valider/);
  b.save('p');
  b.decided('p', 1, { state: 'ajoute' });
  await settle();
  b.done('t2', { state: 'ajoute' });
  assert.equal(told.length, 2);
  assert.match(told[1][0], /a terminé/);
  assert.equal(told[1][1], 'taches:open');
});

test('the PC stays awake only while an AI of the mission works', async (t) => {
  const b = setup(t).make();
  let awake = null;
  b.ctx.awake = (on) => { awake = on; };
  const m = mission(b, { plan: 'A' });
  b.stayAwake();
  assert.equal(awake, false);
  b.control('p', 'start', m);
  await settle();
  b.stayAwake();
  assert.equal(awake, true);
  b.done('t1', { state: 'a-valider' });
  b.stayAwake();
  assert.equal(awake, false);
});
