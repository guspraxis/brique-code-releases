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
  t.mock.method(projects, 'get', (id) => (id === 'p' ? { id, dir, name: 'Vélos' } : null));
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
  const file = path.join(dir, 'memoire-ia', 'plan.md');
  return { dir, live, asked, make, plan: () => fs.readFileSync(file, 'utf8') };
}
const settle = () => new Promise((r) => setTimeout(r, 20));

test('the AI with the most left on its subscription', (t) => {
  const s = setup(t, { used: { claude: { five: { used: 90 } }, codex: { five: { used: 10 } } } });
  const board = s.make();
  assert.strictEqual(board.pick('p', {}), 'codex');
  assert.strictEqual(board.pick('p', { agentId: 'claude' }), 'claude');
  assert.strictEqual(board.pick('p', { agentId: 'gemini' }), null);
});

// Writes the plan: « [1,2] C | fini quand : x » waits for the first two; without numbers, for nothing.
function write(b, plan) {
  const { dir } = projects.get('p');
  const names = plan.split('\n').map((l) => l.replace(/^\[[\d,]*\] /, '').split(' | fini quand : '));
  const lines = plan.split('\n').flatMap((l, i) => {
    const after = /^\[([\d,]+)\]/.exec(l)?.[1].split(',').map((n) => names[n - 1][0]).join(' ; ') || 'rien';
    return [`- [ ] ${names[i][0]}`, ...(names[i][1] ? [`  - Fini quand : ${names[i][1]}`] : []), `  - Attend : ${after}`];
  });
  fs.mkdirSync(path.join(dir, 'memoire-ia'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'memoire-ia', 'plan.md'), `# Plan\n\n## Étapes\n\n${lines.join('\n')}\n`);
}
const launch = (b, { plan = 'A\nB\n[1,2] C', ...opts } = {}) => { write(b, plan); return b.control('p', 'launch', opts); };

test('Autopilot does the free steps of the plan, in order, and ticks them', async (t) => {
  const s = setup(t);
  const b = s.make();
  assert.throws(() => launch(b, { plan: 'A', parallel: 4 }), /entre 1 et 3/);
  assert.throws(() => launch(b, { plan: 'A', budget: 0.1 }), /entier/);
  assert.equal(b.board('p').mission, undefined);
  write(b, 'Base');
  b.step('p', { quoi: 'cocher', was: 'Base', faite: true });
  assert.throws(() => b.control('p', 'launch', {}), /pas d’étape libre/);
  // Without « Attend », a step waits for all the ones above.
  b.step('p', { quoi: 'ajouter', text: 'Panier\nMenu', fini: '' });
  b.step('p', { quoi: 'ajouter', text: 'Avis', attend: 'rien', ia: 'Codex', fichiers: 'src/avis' });
  const m = b.control('p', 'launch', {});
  await settle();
  assert.equal(s.asked.length, 2);
  assert.match(s.asked[0], /^Panier\n.*déjà prise pour toi[\s\S]*plan du projet « Vélos »/);
  assert.match(s.asked[1], /^Avis\n[\s\S]*Fichiers prévus : src\/avis/);
  assert.equal(b.board('p').list[2].by, 'codex');
  assert.match(s.plan(), /- \[ \] Panier \(en cours : claude #1\)\n- \[ \] Menu\n- \[ \] Avis \(en cours : codex #2\)/);
  assert.ok(b.holds('p', 'panier') && !b.holds('p', 'Menu'));
  assert.throws(() => b.step('p', { quoi: 'enlever', was: 'Panier' }), /travaille dessus/);
  b.done('t1', { state: 'a-valider' });
  await settle();
  assert.match(s.plan(), /Panier \(prête : claude #1\)/);
  assert.equal(s.asked.length, 2);
  b.decided('p', 1, { state: 'ajoute' });
  await settle();
  assert.match(s.plan(), /- \[x\] Panier \(claude #1\)/);
  assert.match(s.asked[2], /Menu/);
  b.done('t2', { state: 'ajoute' });
  b.done('t3', { state: 'ajoute' });
  assert.equal(m.status, 'done');
  assert.doesNotMatch(s.plan(), /\[ \]/);
});

test('the plan changed during a mission is the one that is followed', async (t) => {
  const s = setup(t);
  const b = s.make();
  const m = launch(b, { plan: 'A\n[1] B\n[2] C\n[3] D' });
  await settle();
  b.step('p', { quoi: 'enlever', was: 'B' });
  b.step('p', { quoi: 'ajouter', text: 'E' });
  // Taken by another AI from its own conversation.
  projects.editPlan({ dir: s.dir }, (text) => text.replace('- [ ] C', '- [ ] C (en cours : Codex #9)'));
  b.done('t1', { state: 'ajoute' });
  await settle();
  assert.equal(m.status, 'paused');
  assert.match(m.reason, /Codex #9 s’occupe de « C »/);
  projects.editPlan({ dir: s.dir }, (text) => text.replace('- [ ] C (en cours : Codex #9)', '- [x] C (Codex #9)'));
  b.control('p', 'start', m);
  await settle();
  assert.match(s.asked.at(-1), /^D\n/);
  // Gone from the text of the plan.
  projects.editPlan({ dir: s.dir }, (text) => text.replace('- [ ] E\n', ''));
  b.done('t2', { state: 'ajoute' });
  await settle();
  assert.match(m.reason, /« E » n’est plus dans le plan/);
  b.control('p', 'start', m);
  assert.equal(m.status, 'done');
});

test('a step is never read as a command of the CLI', async (t) => {
  const s = setup(t);
  launch(s.make(), { plan: '/contact doit exister' });
  await settle();
  assert.match(s.asked[0], /^Étape : \/contact doit exister\n/);
});

test('stopping frees the steps, and a plan with nothing left is over', async (t) => {
  const s = setup(t);
  const b = s.make();
  const m = launch(b, { plan: 'A\nB' });
  await settle();
  b.control('p', 'stop', m);
  for (const id of ['t1', 't2']) b.gone(id);
  assert.doesNotMatch(s.plan(), /en cours/);
  assert.equal(b.holds('p', 'A'), false);
  b.control('p', 'launch', {});
  await settle();
  assert.equal(s.asked.length, 4);
});

test('the lists of before go in the plan, once', (t) => {
  const s = setup(t);
  fs.mkdirSync(path.join(s.dir, '.brique'));
  const file = path.join(s.dir, '.brique', 'taches.json');
  const old = (id, x) => ({ id, text: id, state: 'a-faire', at: 1, ...x });
  fs.writeFileSync(file, JSON.stringify({
    mission: { id: 'm', goal: 'Livrer', status: 'paused', used: 5, elapsed: 0, minutes: 60, retries: 3, budget: 0, parallel: 1, limit: 20 },
    list: [old('seule', { agentId: 'codex' }), old('finie', { state: 'fini' }), old('copie', { state: 'a-relire', pending: true, copy: 4 }),
      old('un', { mission: 'm', state: 'fini', after: [] }), old('deux', { mission: 'm', critere: 'ça marche', after: ['un'] }), old('trois', { mission: 'm', after: ['deux'] })],
  }));
  for (let i = 0; i < 2; i++) {
    const b = s.make();
    const board = b.board('p');
    assert.deepEqual(board.list.map((x) => x.id), ['copie', 'un', 'deux', 'trois']);
    assert.match(s.plan(), /- \[ \] seule\n {2}- Attend : rien\n {2}- IA : Codex\n- \[ \] deux\n {2}- Fini quand : ça marche\n {2}- Attend : rien\n- \[ \] trois\n {2}- Attend : deux\n$/);
    assert.equal(s.plan().match(/seule/g).length, 1);
    b.save('p');
  }
});

test('pause and restart do not arm an interrupted mission automatically', async (t) => {
  const s = setup(t);
  const b = s.make();
  const m = launch(b, { parallel: 1 });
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
  const m = launch(b, { parallel: 1, budget: 30 });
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
  const m = launch(b);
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
  const m = launch(b);
  await settle();
  assert.equal(m.status, 'paused');
  assert.match(m.reason, /copie/);
  assert.equal(s.asked.length, 0);
});

test('late usage is counted even after the terminal leaves the board', async (t) => {
  const b = setup(t).make();
  const m = launch(b, { plan: 'A' });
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
  const m = launch(b, { plan: 'A\n[1] B' });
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
  const m = launch(b, { parallel: 1 });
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
  assert.match(s.asked.at(-1), /Cette étape a été interrompue/);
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
  launch(b, { plan: 'Créer le panier | fini quand : le total est bon\n[1] Tester la page' });
  const [first, second] = b.board('p').list;
  await settle();
  assert.deepEqual([first.text, first.critere, second.text, second.critere], ['Créer le panier', 'le total est bon', 'Tester la page', undefined]);
  b.step('p', { quoi: 'modifier', was: 'Tester la page', text: 'Tester', fini: 'la page s’ouvre', attend: 'Créer le panier' });
  assert.equal(s.make().board('p').list[1].etape, 'Tester');
  await settle();
  assert.equal(second.critere, 'la page s’ouvre');
  assert.match(s.asked[0], /Critère de réussite de cette étape : « le total est bon »/);
  b.done('t1', { state: 'a-valider', unmet: true });
  assert.match(first.note, /pas confirmé le critère/);
  assert.equal(first.pending, true);
  assert.equal(s.asked.length, 1);
});

test('near-limit providers yield to another subscription, manual choice still wins', async (t) => {
  const b = setup(t, { used: { claude: { five: { used: 90 } }, codex: { five: { used: 80 } } } }).make();
  const m = launch(b, { parallel: 2 });
  await settle();
  assert.deepEqual(b.running('p').map((x) => x.by), ['codex', 'codex']);
  assert.equal(b.pick('p', { agentId: 'claude', mission: m.id }), 'claude');
});

test('missing agent pauses the mission instead of showing progress indefinitely', async (t) => {
  const b = setup(t, { ready: [] }).make();
  const m = launch(b);
  await settle();
  assert.equal(m.status, 'paused');
  assert.match(m.reason, /agents/);
});

test('a check that changes nothing ends its step only when the AI says so', async (t) => {
  const s = setup(t);
  const b = s.make();
  const answers = { t1: 'Tout marche.\n\n**ÉTAPE VALIDÉE**', t2: 'Il manque un test. Je ne peux pas dire ÉTAPE VALIDÉE ici.' };
  b.ctx.conversation = async (id) => ({ items: [{ k: 'texte', text: 'ÉTAPE VALIDÉE' }, { k: 'toi', text: 'x' }, { k: 'texte', text: answers[id] }] });
  const m = launch(b, { plan: 'Vérifier\n[1] Relire\n[2] Finir' });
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
  const m = launch(b, { plan: 'A\nB', parallel: 2 });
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

test('the time the PC slept is not the time of the mission', async (t) => {
  const b = setup(t).make();
  const m = launch(b, { minutes: 60 });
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
  const m = launch(b, { plan: 'A' });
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
  const m = launch(b, { plan: 'A\n[1] B' });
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
  const m = launch(b, { plan: 'A' });
  await settle();
  b.stayAwake();
  assert.equal(awake, true);
  b.done('t1', { state: 'a-valider' });
  b.stayAwake();
  assert.equal(awake, false);
});

test('a step knows what the ones before it did, and only them', async (t) => {
  const s = setup(t);
  const b = s.make();
  b.ctx.taskLog = { list: () => [{ id: 'e1', fait: 'Le panier garde ses articles.\nÉTAPE VALIDÉE' }] };
  const m = launch(b, { plan: 'Panier\nMenu\n[1] Paiement | fini quand : `npm run paie`', parallel: 2 });
  await settle();
  assert.doesNotMatch(s.asked[0], /Déjà fait/);
  b.done('t1', { state: 'ajoute', entry: 'e1', files: ['src/panier.js'] });
  await settle();
  const asked = s.asked.at(-1);
  assert.match(asked, /Déjà fait avant toi.*\n- Panier → Le panier garde ses articles\. \(fichiers : src\/panier\.js\)\n/);
  assert.doesNotMatch(asked, /- Menu/);
  assert.match(asked, /la commande `npm run paie` réussit dans ton dossier/);
  const step = b.board('p').list[2];
  b.done('t3', { state: 'tests', vide: true, command: 'npm run paie' });
  assert.deepEqual([step.state, step.pending], ['a-relire', false]);
  assert.match(step.note, /npm run paie.*échoue/);
});

test('only a criterion that is a whole command is run', () => {
  const { command } = require('../src/main/pilot');
  assert.equal(command({ critere: ' `npm test` ' }), 'npm test');
  for (const critere of ['npm test', 'lancer `npm test`', '`a` et `b`', '``', undefined]) assert.equal(command({ critere }), null);
});
