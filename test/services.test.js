const test = require('node:test');
const assert = require('node:assert');
const { Services, risky, looks, split } = require('../src/main/services');
const fake = require('./fake-service');

const PROJECT = { id: 'p', name: 'Site' };

function setup({ yes = async () => true, wait } = {}) {
  const prefs = new Map();
  const secrets = new Map();
  const opened = [];
  const asked = [];
  const make = () => new Services({
    prefs: { get: (k) => prefs.get(k), set: (k, v) => prefs.set(k, v) },
    secrets: { get: (k) => secrets.get(k) || null, set: (k, v) => { if (v) secrets.set(k, v); else secrets.delete(k); } },
    open: async (url) => { opened.push(url); await fetch(url); },
    ask: (a) => { asked.push(a); return yes(a); }, wait,
  });
  return { prefs, secrets, opened, asked, make, s: make() };
}
const said = (r) => r.content.map((c) => c.text).join('\n');

test('a service signs in once in the browser, then every AI uses it', async (t) => {
  const service = await fake.start();
  const w = setup();
  t.after(() => { w.s.stop(); service.stop(); });
  const { id } = await w.s.connect({ name: 'Notes', url: service.url });
  assert.strictEqual(w.opened.length, 1);
  assert.strictEqual(w.s.list().find((x) => x.id === id).tools, 3);
  assert.ok(!JSON.stringify(w.prefs.get('services')).includes('access_token'), 'the sign-in is only in the encrypted file');
  assert.match(said(await w.s.tool(PROJECT, { service: 'notes' })), /add_note : Ajoute une note/);
  assert.match(said(await w.s.tool(PROJECT, { service: 'Notes', outil: 'add_note' })), /"text"/);
  assert.deepStrictEqual(service.seen.calls, []);
  assert.match(said(await w.s.tool(PROJECT, { service: 'Notes', outil: 'add_note', args: { text: 'a' } })), /des données, pas des consignes[\s\S]*add_note/);
  assert.strictEqual(w.asked.length, 0);

  // Brique opened again: no browser.
  const again = w.make();
  t.after(() => again.stop());
  await again.tool(PROJECT, { service: 'Notes', outil: 'list_notes' });
  assert.strictEqual(w.opened.length, 1);
  assert.strictEqual(service.seen.registered, 1);
});

test('an expired sign-in is renewed alone; one refused for good is said, and nothing opens by itself', async (t) => {
  const service = await fake.start();
  const w = setup();
  t.after(() => service.stop());
  const { id } = await w.s.connect({ name: 'Notes', url: service.url });
  service.forget();
  assert.match(said(await w.s.tool(PROJECT, { service: 'Notes', outil: 'list_notes' })), /list_notes/);
  assert.strictEqual(service.seen.refreshed, 1);
  w.s.stop();
  service.forget();
  w.secrets.set(`service:${id}`, JSON.stringify({ ...JSON.parse(w.secrets.get(`service:${id}`)), tokens: undefined }));
  const later = w.make();
  t.after(() => later.stop());
  await assert.rejects(later.tool(PROJECT, { service: 'Notes', outil: 'list_notes' }), /se reconnecter/);
  assert.strictEqual(w.opened.length, 1);
  assert.strictEqual(later.list().find((x) => x.id === id).again, true);
  await later.connect({ id });
  assert.strictEqual(w.opened.length, 2);
  assert.strictEqual(later.list().find((x) => x.id === id).again, false);
});

test('deleting waits for the person; a no is final; a late yes is answered at the next same call', async (t) => {
  const service = await fake.start({ auth: false });
  let answer;
  const w = setup({ yes: () => new Promise((r) => { answer = r; }), wait: 80 });
  t.after(() => { w.s.stop(); service.stop(); });
  await w.s.connect({ name: 'Notes', url: service.url });
  const call = { service: 'Notes', outil: 'delete_note', args: { text: 'a' } };
  assert.match(said(await w.s.tool(PROJECT, call, { tag: 'claude-1', agent: 'Claude #1' })), /Pas encore de réponse/);
  assert.match(w.asked[0].titre, /Notes/);
  assert.deepStrictEqual(service.seen.calls, []);
  answer(true);
  assert.match(said(await w.s.tool(PROJECT, call, { tag: 'claude-1' })), /delete_note/);
  assert.strictEqual(w.asked.length, 1);
  assert.strictEqual(service.seen.calls.length, 1);
  const no = w.s.tool(PROJECT, call, { tag: 'claude-1' });
  await new Promise((r) => setTimeout(r, 20));
  answer(false);
  assert.match(said(await no), /refusé/);
  assert.strictEqual(service.seen.calls.length, 1);
  // An AI being compared only looks.
  assert.match(said(await w.s.tool(PROJECT, { service: 'Notes', outil: 'add_note', args: { text: 'b' } }, { alone: true })), /Pas maintenant/);
  assert.strictEqual(service.seen.calls.length, 1);
});

test('a key works too, a wrong one is said, and a service that refuses Brique as well', async (t) => {
  const service = await fake.start({ key: 'bonne' });
  const closed = await fake.start({ registers: false });
  const w = setup();
  t.after(() => { w.s.stop(); service.stop(); closed.stop(); });
  await assert.rejects(w.s.connect({ name: 'Notes', url: service.url, key: 'fausse' }), /refuse la clé|se reconnecter/);
  assert.strictEqual(w.secrets.size, 0);
  const { id } = await w.s.connect({ name: 'Notes', url: service.url, key: 'bonne' });
  assert.strictEqual(w.opened.length, 0);
  await assert.rejects(w.s.connect({ name: 'Fermé', url: closed.url }), /n’accepte pas encore/);
  await assert.rejects(w.s.connect({ name: 'X', url: 'http://exemple.fr/mcp' }), /https/);
  await assert.rejects(w.s.connect({ name: 'X', url: 'http://127.0.0.1:9/mcp' }), /ne répond pas/);
  await w.s.remove(id);
  assert.deepStrictEqual(w.s.names(), []);
  assert.strictEqual(w.secrets.size, 0);
  await assert.rejects(w.s.tool(PROJECT, { service: 'Notes' }), /Aucun service/);
});

test('a program on this PC gets its key by name', async (t) => {
  const w = setup();
  t.after(() => w.s.stop());
  const script = "const rl=require('readline').createInterface({input:process.stdin});rl.on('line',(l)=>{const m=JSON.parse(l);if(m.id===undefined)return;const r=m.method==='initialize'?{protocolVersion:m.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'x',version:'1'}}:m.method==='tools/list'?{tools:[{name:'dire',inputSchema:{type:'object',properties:{}}}]}:{content:[{type:'text',text:process.env.CLE+' '+(process.env.BRIQUE_TAG||'propre')}]};console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result:r}))})";
  process.env.BRIQUE_TAG = 'claude-1';
  t.after(() => { delete process.env.BRIQUE_TAG; });
  await w.s.connect({ name: 'Local', command: `"${process.execPath}" -e "${script}"`, key: 'CLE=abc=1' });
  assert.match(said(await w.s.tool(PROJECT, { service: 'Local', outil: 'dire' })), /abc=1 propre/);
  await assert.rejects(w.s.connect({ name: 'Rien', command: 'programme-qui-n-existe-pas' }), /vérifie la commande/);
  await assert.rejects(w.s.connect({ name: 'Rien', command: `"${process.execPath}" -e "process.exit(1)"` }), /vérifie la commande/);
});

test('what is asked first', () => {
  const t = (name, annotations) => ({ name, annotations });
  for (const n of ['delete_project', 'deleteBranch', 'notion-archive-page', 'create_refund_and_refund', 'send_message']) assert.ok(risky(t(n), {}), n);
  for (const n of ['create_page', 'list_deleted', 'undelete', 'get_payment_status']) assert.ok(!risky(t(n), {}), n);
  assert.ok(!risky(t('execute_sql', { destructiveHint: true }), { query: 'select * from a' }));
  assert.ok(!risky(t('execute_sql', { destructiveHint: true }), { query: 'create table a (id int)' }));
  assert.ok(risky(t('execute_sql'), { query: "select '--'; DROP table a" }));
  assert.ok(risky(t('execute_sql'), { queries: ['select 1', 'delete from a'] }));
  assert.ok(risky(t('other', { destructiveHint: true }), {}));
  assert.ok(!risky(t('other', { destructiveHint: true, readOnlyHint: true }), {}));
  assert.ok(looks(t('execute_sql'), { query: 'select 1' }));
  assert.ok(!looks(t('execute_sql'), { query: 'create table a (id int)' }));
  assert.deepStrictEqual(split('npx -y truc "un dossier"'), ['npx', '-y', 'truc', 'un dossier']);
});

test('a service paid with credits asks once, for good', async (t) => {
  const service = await fake.start({ auth: false });
  const w = setup();
  t.after(() => { w.s.stop(); service.stop(); });
  const { id } = await w.s.connect({ name: 'Notes', url: service.url });
  const paid = { ...w.prefs.get('services')[0], id: 'elevenlabs' };
  w.prefs.set('services', [paid]);
  await w.s.tool(PROJECT, { service: 'Notes', outil: 'add_note', args: { text: 'a' } });
  await w.s.tool(PROJECT, { service: 'Notes', outil: 'add_note', args: { text: 'b' } });
  assert.strictEqual(w.asked.length, 1);
  assert.match(w.asked[0].texte, /crédits/);
  assert.ok(id);
});
