const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { Connexion, linkIn, codeIn } = require('../src/main/connexion');
const agents = require('../src/main/agents');

class Terms extends EventEmitter {
  constructor() { super(); this.text = {}; this.killed = []; this.typed = ''; this.n = 0; }
  start() { this.n += 1; this.text[`t${this.n}`] = ''; return { id: `t${this.n}` }; }
  say(id, data) { this.text[id] += data; this.emit('data', { id }); }
  snapshot(id) { return { buffer: this.text[id] }; }
  screen(id) { return this.text[id]; }
  write(id, d) { this.typed += d; }
  kill(id) { this.killed.push(id); return Promise.resolve(); }
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('le lien d’autorisation : seulement les pages officielles, entier même coupé', () => {
  const l = 'https://claude.ai/oauth/authorize?code=true&state=abc';
  assert.strictEqual(linkIn('claude', `visit:\r\n\x1b]8;;${l}\x07\x1b[94mhttps://claude.ai/oauth\r\n/authorize\x1b[39m\x1b]8;;\x07`), l);
  assert.strictEqual(linkIn('codex', 'https://auth.openai.com/oauth/authorize?a=1\r\n'), 'https://auth.openai.com/oauth/authorize?a=1');
  for (const bad of ['https://claude.ai.exemple.com/a', 'https://exemple.com/?u=claude.ai', 'http://claude.ai/a']) assert.strictEqual(linkIn('claude', bad), null);
  assert.strictEqual(codeIn('Enter this one-time code\r\n   \x1b[94mABCD-12345\x1b[0m\r\n'), 'ABCD-12345');
});

test('une connexion : page, code collé, fini, refusé, annulé', async () => {
  const terminals = new Terms();
  let ok = true;
  const c = new Connexion({ terminals, check: async () => ({ ok: false }), done: async () => ({ ok, compte: 'Claude Pro' }), command: () => ({ file: 'x', args: [] }), every: 20 });
  assert.strictEqual((await c.start('claude'))[0].etat, 'ouverture');
  await c.start('claude');
  assert.strictEqual(terminals.n, 1);
  terminals.say('t1', 'https://claude.ai/oauth/authorize?a=1\r\n');
  assert.strictEqual(c.list()[0].etat, 'page');
  assert.throws(() => c.paste('claude', 'a b\r'), /code/);
  c.paste('claude', 'abcd#efgh');
  await wait(200);
  assert.strictEqual(terminals.typed, 'abcd#efgh\r');
  terminals.emit('exit', { id: 't1', exitCode: 0 });
  await wait(5);
  assert.deepStrictEqual([c.list()[0].etat, c.list()[0].compte], ['fait', 'Claude Pro']);
  ok = false;
  await c.start('claude');
  terminals.emit('exit', { id: 't2', exitCode: 0 });
  await wait(40);
  assert.strictEqual(c.list()[0].etat, 'erreur');
  await c.start('codex');
  terminals.say('t3', 'Error: address already in use');
  terminals.emit('exit', { id: 't3', exitCode: 1 });
  await wait(5);
  assert.match(c.list().find((x) => x.agentId === 'codex').message, /déjà ouverte/);
  c.cancel('claude');
  c.cancel('codex');
  assert.deepStrictEqual(c.list(), []);
  assert.deepStrictEqual(terminals.killed, ['t1', 't2', 't3']);
});

test('un programme qui continue après la connexion est vu connecté', async () => {
  const terminals = new Terms();
  const says = [false, true];
  const c = new Connexion({ terminals, check: async () => ({ ok: says.shift() ?? true }), done: async () => ({ ok: true }), command: () => ({}), every: 10 });
  await c.start('agy');
  await wait(80);
  assert.strictEqual(c.list()[0].etat, 'fait');
  c.cancel('agy');
});

test('réessayer : la page se rouvre, l’IA qui attend n’est pas annulée', async () => {
  const terminals = new Terms();
  const c = new Connexion({ terminals, check: async () => ({ ok: false }), done: async () => ({ ok: true }), command: () => ({}), every: 10, again: 30 });
  await c.start('claude');
  terminals.emit('exit', { id: 't1', exitCode: 1 });
  await wait(5);
  assert.strictEqual(c.list()[0].etat, 'erreur');
  const seen = [];
  c.on('change', (list) => seen.push(list.length));
  await Promise.all([c.start('claude'), c.start('claude')]);
  assert.strictEqual(terminals.n, 2);
  await wait(50);
  await c.start('claude');
  assert.strictEqual(terminals.n, 3);
  assert.ok(seen.every((n) => n === 1), String(seen));
  c.cancel('claude');
});

test('Antigravity déjà connecté : vu tout de suite', async () => {
  const c = new Connexion({ terminals: new Terms(), check: async () => ({ ok: true }), done: async () => ({ ok: true }), command: () => ({}), every: 10 });
  await c.start('agy');
  await wait(40);
  assert.strictEqual(c.list()[0].etat, 'fait');
  c.cancel('agy');
});

test('sans internet, Antigravity n’est pas dit déconnecté', () => {
  assert.strictEqual(agents.agyStatus('dial tcp: lookup googleapis.com: no such host').ok, null);
  assert.strictEqual(agents.agyStatus('Error: not signed in').ok, false);
  assert.strictEqual(agents.agyStatus('gemini-3-pro\tGemini 3 Pro').ok, true);
});

test('une vérification partie avant la fin de la connexion ne compte plus', async () => {
  const cp = require('child_process');
  const real = cp.execFile;
  const file = require.resolve('../src/main/agents');
  let n = 0;
  cp.execFile = (f, a, o, cb) => { n += 1; const first = n === 1; setTimeout(() => cb(null, JSON.stringify({ loggedIn: !first, authMethod: 'claude.ai' }), ''), first ? 60 : 10); };
  delete require.cache[file];
  const paths = require('../src/main/paths');
  paths.setCustomPaths({ claude: process.execPath });
  try {
    const own = require(file);
    const old = own.loginInfo('claude', { fresh: true });
    await own.signInDone('claude');
    assert.strictEqual((await old).ok, true);
    assert.strictEqual(own.knownLoginStatus('claude'), true);
  } finally { cp.execFile = real; delete require.cache[file]; paths.setCustomPaths({}); }
});

test('connexion perdue : seulement si l’IA s’arrête dessus', async () => {
  const terminals = new Terms();
  const session = { status: 'busy', meta: { kind: 'agent', agentId: 'claude', name: 'Claude' } };
  terminals.sessions = new Map([['t1', session]]);
  terminals.text.t1 = '';
  const lost = [];
  agents.watchSignIns(terminals, (info) => lost.push(info.agentId), { pause: 10 });
  const says = (text) => { terminals.text.t1 += text; terminals.emit('data', { id: 't1', data: text }); };
  says('Je lis le code : Please run /login\n');
  await wait(30);
  says(Array.from({ length: 20 }, (_, i) => `ligne ${i}`).join('\n'));
  session.status = 'ready';
  await wait(30);
  assert.deepStrictEqual(lost, []);
  says('\nPlease run /login · API Error: 401\n');
  await wait(30);
  assert.deepStrictEqual(lost, ['claude']);
  assert.strictEqual(agents.knownLoginStatus('claude'), false);
  agents.forgetLost('claude');
});
