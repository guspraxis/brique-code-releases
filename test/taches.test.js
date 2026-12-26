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
