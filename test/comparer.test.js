const test = require('node:test');
const assert = require('node:assert');
const projects = require('../src/main/projects');
const terminals = require('../src/main/ipc/terminals');
const { Comparer } = require('../src/main/comparer');

process.env.BRIQUE_FAKE_AGENT = 'x';

function setup(t, { fails = null, done = async () => ({ state: 'pret', tests: 'ok' }), add = async () => ({ state: 'ajoute' }) } = {}) {
  t.mock.method(projects, 'get', (id) => (id === 'p' ? { id, dir: '/x' } : null));
  t.mock.method(terminals, 'relays', () => ['claude', 'codex', 'gemini']);
  const log = { added: [], refused: [], closed: [], asked: [], finished: [] };
  let n = 0;
  const comparer = new Comparer({
    send() {},
    delivery: { push: (id, text) => { log.asked.push([id, text]); return 0; }, deliver() {} },
    conversation: async (id) => ({ items: [{ k: 'texte', text: `réponse de ${id}` }] }),
    assemblage: {
      busy: new Set(), changed() {}, meta: (id) => ({ id, teamName: 'comparaison' }), leave: async () => {},
      add: async (_p, copy) => { log.added.push(copy); return add(); },
      espaces: {
        finish: async (_p, copy, _n, opts) => { log.finished.push([copy, opts.manual]); return done(copy); },
        changes: async () => ({ files: [{ file: 'a.js', plus: 1, minus: 0 }] }),
        exists: () => true, refuse: async (_p, copy) => { log.refused.push(copy); },
      },
    },
  }, {
    start: async ({ agentId, seul }) => {
      if (agentId === fails) throw new Error('pas de place');
      n += 1;
      return { id: `t${n}`, meta: { name: agentId, number: n, espace: n, seul } };
    },
    close: async (id) => { log.closed.push(id); },
  });
  const compare = async (ids = ['claude', 'codex']) => { await comparer.prepare('p', 'fais-le', ids); await comparer.run('p'); };
  return { comparer, log, compare };
}
const states = (c) => c.state('p').sides.map((s) => s.state);
const over = { project: { id: 'p', dir: '/x' }, entry: { status: 'done' } };

test('both get the same request, nothing is added until one is kept, then the other goes', async (t) => {
  const { comparer, log, compare } = setup(t);
  await compare();
  assert.deepStrictEqual(log.asked.map(([id, text]) => [id, text.split('\n')[0]]), [['t1', 'fais-le'], ['t2', 'fais-le']]);
  await assert.rejects(comparer.keep('p', 1), /pas fini/);
  assert.strictEqual(await comparer.finish('t1', over), 'compare');
  await comparer.finish('t2', over);
  assert.deepStrictEqual(states(comparer), ['fini', 'fini']);
  assert.deepStrictEqual(log.finished, [[1, true], [2, true]]);
  assert.strictEqual(comparer.state('p').sides[1].answer, 'réponse de t2');
  assert.deepStrictEqual(log.added, []);
  await comparer.keep('p', 2);
  assert.deepStrictEqual([log.added, log.refused, log.closed], [[2], [1], ['t1']]);
  assert.strictEqual(comparer.state('p'), null);
});

test('one that cannot start or stops early leaves the other to choose', async (t) => {
  const { comparer, compare, log } = setup(t, { fails: 'claude' });
  await compare();
  assert.deepStrictEqual(states(comparer), ['arrete', 'en-cours']);
  await comparer.finish('t1', over);
  comparer.gone('t1');
  assert.deepStrictEqual(states(comparer), ['arrete', 'fini']); // its work stays when it is closed
  await comparer.drop('p');
  assert.deepStrictEqual([log.added, log.refused], [[], [1]]);
});

test('a conflict is said and nothing is lost', async (t) => {
  const { comparer, compare, log } = setup(t, { add: async () => ({ state: 'conflit' }) });
  await compare();
  await comparer.finish('t1', over);
  await comparer.keep('p', 1);
  assert.deepStrictEqual(states(comparer), ['conflit', 'en-cours']);
  assert.deepStrictEqual(log.refused, []);
});

test('what cannot be compared, and what a compared AI may not do', async (t) => {
  const { comparer, compare } = setup(t);
  await assert.rejects(comparer.prepare('p', ' ', ['claude', 'codex']), /ta demande/);
  await assert.rejects(comparer.prepare('p', 'x', ['claude', 'claude']), /deux ou trois/);
  await assert.rejects(comparer.prepare('p', 'x', ['claude', 'agy']), /pas prête/);
  await compare();
  await assert.rejects(comparer.prepare('p', 'x', ['claude', 'codex']), /déjà ouverte/);
  assert.ok(comparer.refuses('t1', 'equipe', {}));
  assert.ok(comparer.refuses('t1', 'github', { action: 'envoyer' }));
  assert.ok(comparer.refuses('t1', 'memoire', { action: 'retenir' }));
  assert.ok(!comparer.refuses('t1', 'memoire', { action: 'chercher' }));
  assert.ok(!comparer.refuses('t1', 'apercu', {}));
  assert.ok(!comparer.refuses('autre', 'equipe', {}));
});
