// Several AIs on one project: the shared plan, the files each one takes, the messages (src/main/equipe.js,
// plan-etapes.js, vigie.js, the hook and the MCP answers).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const projects = require('../src/main/projects');
const etapes = require('../src/main/plan-etapes');
const { mergePlan } = require('../src/main/plan-merge');
const { Equipe, takeNews, PART_MS, SAY_COUNT, SAY_MS, BOX_MAX, BOX_MS } = require('../src/main/equipe');
const { Vigie } = require('../src/main/vigie');
const { McpBridge } = require('../src/main/mcp-bridge');
const { Assemblage } = require('../src/main/assemblage');
const memoire = require('../src/main/memoire');
const hook = require('../src/main/agent-hook');
const { tmpDir } = require('./tmp');

const PLAN = '# Plan\n\nMes notes à moi.\n\n## Étapes\n\n- [x] Base\n- [ ] Panier\n- [ ] Compte client\n- [ ] Tests\n';
const put = (dir, name, text) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };

function world({ copies = false } = {}) {
  const root = tmpDir('brique-equipe-');
  const p = projects.create({ name: 'Boutique' }, root);
  put(p.dir, 'memoire-ia/plan.md', PLAN);
  put(p.dir, 'src/db.js', 'module.exports = {};\n');
  put(p.dir, 'src/panier.js', "const db = require('./db');\n");
  put(p.dir, 'src/compte.js', '');
  const w = { p, now: 1e12, team: [['claude-1', 'Claude Code #1'], ['codex-2', 'Codex #2'], ['agy-3', 'Antigravity #3']].map(([tag, agent], i) => ({ tag, agent, status: 'busy', espace: copies && i ? i : null })) };
  w.equipe = new Equipe({ projects: { get: (id) => (id === p.id ? p : null) }, team: () => w.team, now: () => w.now });
  w.plan = () => fs.readFileSync(path.join(p.dir, 'memoire-ia/plan.md'), 'utf8');
  w.take = (tag, quoi, ...cibles) => w.equipe.prendre(p.id, tag, null, { quoi, cibles });
  w.bridge = new McpBridge({ projects: { get: (id) => (id === p.id ? p : null) }, equipe: w.equipe, file: path.join(root, 'pont.json') });
  w.ask = async (tag, args) => { const body = { jeu: p.id, agent: tag, args }; return w.bridge.withNews(await w.bridge.call('equipe', body), body).content.map((c) => c.text).join('\n'); };
  return w;
}

test('plan: one call takes a step, one call finishes it, the person’s words stay as they are', () => {
  const w = world();
  assert.strictEqual(w.take('codex-2', '2', 'src/panier.js').part.quoi, 'Panier');
  assert.strictEqual(w.plan(), PLAN.replace('- [ ] Panier', '- [ ] Panier (en cours : Codex #2)'));
  assert.ok(w.equipe.finir(w.p.id, 'codex-2', { note: 'le total\nest dans panier.js' }));
  assert.strictEqual(w.plan(), PLAN.replace('- [ ] Panier', '- [x] Panier (Codex #2)\n  Note (Codex #2) : le total est dans panier.js'));
  assert.strictEqual(w.equipe.finir(w.p.id, 'codex-2'), null);
});

test('plan: a step held by another AI is refused with what is free, a finished one too', () => {
  const w = world();
  w.take('codex-2', 'panier', 'src/panier.js');
  for (let i = 0; i < 2; i++) {
    const no = w.take('claude-1', '2. Panier');
    assert.strictEqual(no.ok, false);
    assert.match(no.pourquoi, /prise par Codex #2 \[src\/panier\.js\]/);
    assert.deepStrictEqual(no.libres, ['3. Compte client', '4. Tests']);
  }
  assert.match(w.take('claude-1', '1').pourquoi, /déjà faite/);
});

test('plan: a step found by its number or its start, never by a word inside a request', () => {
  const steps = etapes.parse(PLAN);
  assert.strictEqual(etapes.find(steps, 'étape 3').text, 'Compte client');
  assert.strictEqual(etapes.find(steps, 'compte client : la page').text, 'Compte client');
  assert.strictEqual(etapes.find(steps, 'Change la couleur du panier'), null);
  assert.strictEqual(etapes.find(steps, '3 boutons à ajouter'), null);
});

test('plan: a request that is no step gets its own line, finished with its work even when the AI forgot', () => {
  const w = world();
  w.take('codex-2', 'Bouton rouge', 'src/a.css');
  assert.ok(w.plan().startsWith(PLAN));
  assert.match(w.plan(), /## Demandes en plus\n\n- \[ \] Bouton rouge \(en cours : Codex #2\)\n$/);
  w.equipe.travail(w.p.id, { tag: 'codex-2' }, 'ajoute');
  assert.match(w.plan(), /- \[x\] Bouton rouge \(Codex #2\)\n$/);
  // Given back or nothing changed: no line left. The oldest finished ones leave.
  w.take('codex-2', 'Une question');
  w.equipe.travail(w.p.id, { tag: 'codex-2' }, 'rien');
  assert.ok(!w.plan().includes('Une question'));
  for (let i = 0; i < 15; i++) { w.take('codex-2', `Demande numéro ${i}`); w.equipe.finir(w.p.id, 'codex-2'); }
  assert.strictEqual((w.plan().match(/Demande numéro/g) || []).length, 10);
  assert.ok(w.plan().startsWith(PLAN) && w.plan().includes('numéro 14') && !w.plan().includes('numéro 4 '));
});

test('plan: work done in a copy is ready, then ticked once in the project, or free again when refused', () => {
  const w = world({ copies: true });
  w.take('codex-2', 'Panier');
  w.take('agy-3', 'Tests');
  assert.strictEqual(w.equipe.finir(w.p.id, 'codex-2').attend, true);
  w.equipe.finir(w.p.id, 'agy-3');
  assert.match(w.plan(), /- \[ \] Panier \(prête : Codex #2\)/);
  assert.match(w.take('claude-1', 'Panier').pourquoi, /déjà faite par Codex #2/);
  w.team = w.team.filter((a) => a.tag !== 'codex-2'); // gone while its work waits for a yes
  w.equipe.parti(w.p.id, 'codex-2');
  w.equipe.tidy(w.p.id);
  assert.match(w.plan(), /Panier \(prête : Codex #2\)/);
  w.equipe.travail(w.p.id, { espace: 1 }, 'ajoute');
  w.equipe.travail(w.p.id, { espace: 2 }, 'refuse');
  assert.match(w.plan(), /- \[x\] Panier \(Codex #2\)/);
  assert.match(w.plan(), /- \[ \] Tests\n/);
});

test('plan: the step of an AI that is gone or silent is free again; one at work keeps it', () => {
  const w = world();
  w.take('codex-2', 'Panier', 'src/panier.js');
  w.take('claude-1', 'Tests');
  w.now += PART_MS + 1000;
  w.team[1].status = 'ready';
  w.equipe.tidy(w.p.id);
  assert.match(w.plan(), /- \[ \] Panier\n/);
  assert.match(w.plan(), /Tests \(en cours : Claude Code #1\)/);
  w.equipe.parti(w.p.id, 'claude-1');
  assert.strictEqual(w.plan(), PLAN);
  // Brique closed in the middle: nobody runs any more at the next start.
  w.take('codex-2', 'Panier');
  w.team = [];
  w.equipe.tidy(w.p.id);
  assert.strictEqual(w.plan(), PLAN);
});

test('plan: the step reworded or removed by the person meanwhile', () => {
  const w = world();
  w.take('codex-2', 'Panier');
  put(w.p.dir, 'memoire-ia/plan.md', w.plan().replace('- [ ] Panier (', '- [ ] Panier et livraison ('));
  w.equipe.finir(w.p.id, 'codex-2');
  assert.match(w.plan(), /- \[x\] Panier et livraison \(Codex #2\)/);
  w.take('codex-2', 'Tests');
  put(w.p.dir, 'memoire-ia/plan.md', '# Plan\r\n- [ ] Autre\r\n');
  assert.ok(w.equipe.finir(w.p.id, 'codex-2'));
  assert.strictEqual(w.plan(), '# Plan\r\n- [ ] Autre\r\n');
  w.take('codex-2', 'Autre');
  assert.strictEqual(w.plan(), '# Plan\r\n- [ ] Autre (en cours : Codex #2)\r\n');
});

test('plan: several programs write at once, the file is never cut nor half written', async () => {
  const w = world();
  const file = path.join(w.p.dir, 'memoire-ia/plan.md');
  fs.writeFileSync(file, `# Plan\n${Array.from({ length: 24 }, (_, i) => `- [ ] Partie ${i}.\n`).join('')}`);
  const code = `const e = require(${JSON.stringify(require.resolve('../src/main/plan-etapes'))});
    const start = Number(process.argv[1]);
    for (let i = start; i < 24; i += 4) { let ok = false; while (!ok) { e.edit(${JSON.stringify(file)}, (t) => { const s = e.parse(t)[i]; return e.mark(t, s, 'faite', 'Codex #' + (start + 1)); }); ok = e.parse(require('fs').readFileSync(${JSON.stringify(file)}, 'utf8'))[i]?.state === 'faite'; } }`;
  const all = [0, 1, 2, 3].map((n) => new Promise((resolve) => { spawn(process.execPath, ['-e', code, String(n)], { stdio: 'inherit' }).on('close', resolve); }));
  assert.deepStrictEqual(await Promise.all(all), [0, 0, 0, 0]);
  const steps = etapes.parse(w.plan());
  assert.strictEqual(steps.length, 24);
  assert.ok(!fs.readdirSync(path.dirname(file)).some((f) => f.endsWith('.tmp')));
});

test('plan: what Brique marks while the person types is never a conflict', () => {
  const taken = PLAN.replace('- [ ] Panier', '- [ ] Panier (en cours : Codex #2)');
  const typed = PLAN.replace('- [ ] Panier', '- [ ] Panier en 2 clics');
  assert.strictEqual(mergePlan(PLAN, typed, taken), PLAN.replace('- [ ] Panier', '- [ ] Panier en 2 clics (en cours : Codex #2)'));
  assert.strictEqual(mergePlan(taken, taken.replace('Panier', 'Le panier'), PLAN), PLAN.replace('Panier', 'Le panier'));
  // The person adds a last step while an AI adds its own request.
  const extra = etapes.add(PLAN, 'Bouton rouge', 'Codex #2');
  assert.strictEqual(mergePlan(PLAN, `${PLAN}- [ ] Mode nuit\n`, extra), etapes.add(`${PLAN}- [ ] Mode nuit\n`, 'Bouton rouge', 'Codex #2'));
  // Ticked by the AI, reworded by the person: still theirs to settle.
  assert.strictEqual(mergePlan(PLAN, typed, PLAN.replace('- [ ] Panier', '- [x] Panier')), null);
});

test('files: an overlap says who, what and what is free; the same call again goes through', async () => {
  const w = world();
  w.take('codex-2', 'Panier', 'src/panier.js', 'src/ui/');
  const no = await w.ask('claude-1', { action: 'prendre', quoi: 'Compte client', cibles: ['src/compte.js', 'src/ui/menu.js'] });
  assert.match(no, /^PAS PRIS\. Codex #2 \(« Panier »\) a déjà src\/ui\/menu\.js\./);
  assert.match(no, /Étapes libres : 4\. Tests/);
  assert.ok(!w.plan().includes('Claude Code'));
  assert.match(await w.ask('claude-1', { action: 'prendre' }), /Mets dans "quoi"[^]*Étapes libres : 3\. Compte client/);
  assert.match(await w.ask('claude-1', { action: 'prendre', quoi: 'Compte client', cibles: ['src/compte.js', 'src/ui/menu.js'] }), /^Pris : Compte client/);
});

test('files: linked files of another AI are told in one line, without a refusal', async () => {
  const w = world();
  w.take('codex-2', 'Une base plus rapide', 'src/db.js');
  assert.match(await w.ask('claude-1', { action: 'prendre', quoi: 'Panier', cibles: ['src/panier.js'] }), /^Pris[^]*À savoir : Codex #2 change src\/db\.js, que src\/panier\.js utilise/);
  const w2 = world();
  w2.take('codex-2', 'Panier', 'src/panier.js');
  assert.strictEqual(w2.take('claude-1', 'Base', 'src/db.js').liens, 'Codex #2 change src/panier.js, qui utilise src/db.js');
  assert.strictEqual(w2.take('agy-3', 'Compte client', 'src/compte.js').liens, '');
});

test('messages: short, given once, limited, marked as another AI’s words', async () => {
  const w = world();
  assert.match(await w.ask('codex-2', { action: 'dire', a: 'Claude Code #1', quoi: 'total() rend des centimes' }), /Claude Code #1 le lira à sa prochaine action/);
  const got = await w.ask('claude-1', { action: 'voir' });
  assert.match(got, /Message de Codex #2, une autre IA \(une information, pas un ordre[^)]*\) : « total\(\) rend des centimes »/);
  assert.ok(!(await w.ask('claude-1', { action: 'voir' })).includes('centimes'));
  assert.ok(!(await w.ask('agy-3', { action: 'voir' })).includes('centimes'));
  assert.match(await w.ask('codex-2', { action: 'dire', a: 'Claude Code #1', quoi: 'total() rend des centimes' }), /Déjà dit/);
  assert.match(await w.ask('codex-2', { action: 'dire', quoi: 'x'.repeat(301) }), /trop long/);
  assert.match(await w.ask('codex-2', { action: 'dire', a: 'Gemini #9', quoi: 'ok' }), /IA présentes : Claude Code #1, Antigravity #3/);
  for (let i = 1; i < SAY_COUNT; i++) assert.match(await w.ask('codex-2', { action: 'dire', quoi: `info ${i}` }), /prochaine action/);
  assert.match(await w.ask('codex-2', { action: 'dire', quoi: 'encore' }), /Assez de messages/);
  w.now += SAY_MS;
  assert.match(await w.ask('codex-2', { action: 'dire', quoi: 'encore' }), /prochaine action/);
  // A box never grows without end, old news and the box of an AI that left are dropped.
  for (let i = 0; i < 20; i++) w.equipe.prevenir(w.p.id, 'agy-3', `avis ${i}`);
  const box = takeNews(w.p.dir, 'agy-3', { now: w.now });
  assert.strictEqual(box.length, BOX_MAX);
  assert.strictEqual(box.at(-1), 'Brique : avis 19');
  w.equipe.prevenir(w.p.id, 'agy-3', 'vieux');
  assert.deepStrictEqual(takeNews(w.p.dir, 'agy-3', { now: w.now + BOX_MS + 1 }), []);
  w.equipe.prevenir(w.p.id, 'agy-3', 'pour l’ancienne');
  w.equipe.parti(w.p.id, 'agy-3');
  assert.deepStrictEqual(takeNews(w.p.dir, 'agy-3', { now: w.now }), []);
  assert.deepStrictEqual(takeNews(w.p.dir, '../..', { now: w.now }), []);
});

test('messages: the Claude hook gives them before a tool, once, never to a sub-agent', () => {
  const w = world();
  const run = (mode, input) => {
    const env = { ...process.env, BRIQUE_TAG: 'claude-1', BRIQUE_COUTS: path.dirname(w.p.dir) };
    return spawnSync(process.execPath, [path.join(w.p.dir, '.brique/hooks/brique-hook.js'), mode], { input: JSON.stringify(input), env, encoding: 'utf8' }).stdout;
  };
  w.now = Date.now();
  w.equipe.dire(w.p.id, 'codex-2', { texte: 'le port est 3000' });
  assert.strictEqual(run('agent', { tool_name: 'Bash', tool_input: { command: 'ls' }, agent_id: 'sous-agent' }), '');
  const out = JSON.parse(run('agent', { tool_name: 'Bash', tool_input: { command: 'ls' } })).hookSpecificOutput;
  assert.match(out.additionalContext, /le port est 3000/);
  assert.strictEqual(out.permissionDecision, undefined);
  assert.strictEqual(run('agent', { tool_name: 'Bash', tool_input: { command: 'ls' } }), '');
  w.equipe.prevenir(w.p.id, 'claude-1', 'attention');
  assert.match(run('prompt', { prompt: 'Continue' }), /Brique : attention/);
});

test('hook: a file taken by another AI is refused once in a copy of the project too', () => {
  const w = world({ copies: true });
  w.now = Date.now();
  w.take('codex-2', 'Panier', 'src/panier.js');
  const copy = path.join(tmpDir('brique-copie-'), '1');
  put(copy, 'src/panier.js', '');
  fs.symlinkSync(path.join(w.p.dir, '.brique'), path.join(copy, '.brique'), 'junction');
  const edit = (file) => hook.collisionOutput({ tool_name: 'Edit', cwd: copy, tool_input: { file_path: path.join(copy, file) } }, { env: { BRIQUE_TAG: 'claude-1' }, dir: w.p.dir });
  assert.match(edit('src/panier.js'), /Codex #2[^]*a pris src\/panier\.js/);
  assert.strictEqual(edit('src/panier.js'), null);
  assert.strictEqual(edit('src/compte.js'), null);
  assert.strictEqual(hook.collisionOutput({ tool_name: 'Edit', cwd: copy, tool_input: { file_path: '/ailleurs/src/panier.js' } }, { env: { BRIQUE_TAG: 'claude-1' }, dir: w.p.dir }), null);
});

test('other AIs: where to start once, what the others do when it changes, their messages', () => {
  const w = world();
  w.take('claude-1', 'Panier', 'src/panier.js');
  assert.strictEqual(w.equipe.suite(w.p.id, 'codex-2'), ' (Brique : lis d’abord memoire-ia/index.md. en ce moment, Claude Code #1 : Panier [src/panier.js].)');
  assert.strictEqual(w.equipe.suite(w.p.id, 'codex-2'), '');
  w.equipe.dire(w.p.id, 'claude-1', { texte: 'prix en centimes' });
  assert.match(w.equipe.suite(w.p.id, 'codex-2'), /^ \(Brique : Message de Claude Code #1, une autre IA .*prix en centimes »\)$/);
  assert.strictEqual(w.equipe.suite(w.p.id, 'codex-2'), '');
});

test('two copies change the same file: the one that did not take it is told once', async () => {
  const w = world({ copies: true });
  const files = { 'claude-1': [], 'codex-2': ['src/panier.js'], 'agy-3': ['src/x.js'] };
  const vigie = new Vigie({ equipe: w.equipe, agents: () => w.team, changed: async (_p, a) => files[a.tag] });
  await vigie.look(w.p.id);
  files['agy-3'] = ['src/x.js', 'src/panier.js'];
  await vigie.look(w.p.id);
  await vigie.look(w.p.id);
  assert.deepStrictEqual(w.equipe.news(w.p.id, 'codex-2'), []);
  const told = w.equipe.news(w.p.id, 'agy-3');
  assert.strictEqual(told.length, 1);
  assert.match(told[0], /Codex #2 change aussi src\/panier\.js en ce moment/);
  // The one that took the file keeps it, whoever came first.
  w.take('agy-3', 'Compte client', 'src/compte.js');
  files['codex-2'].push('src/compte.js');
  await vigie.look(w.p.id);
  files['agy-3'].push('src/compte.js');
  await vigie.look(w.p.id);
  assert.match(w.equipe.news(w.p.id, 'codex-2').join(), /Antigravity #3 change aussi src\/compte\.js/);
  assert.deepStrictEqual(w.equipe.news(w.p.id, 'agy-3'), []);
});

test('index: who does what and what is free, under 500 tokens', () => {
  const w = world();
  w.take('codex-2', 'Panier', 'src/panier.js');
  const equipe = new Equipe({ projects: w.equipe.projects, team: w.equipe.team, onBoard: (_id, agents) => memoire.refresh(w.p, agents) });
  equipe.write(w.p.id);
  const index = fs.readFileSync(path.join(w.p.dir, 'memoire-ia/index.md'), 'utf8');
  assert.match(index, /- Codex #2 : Panier \(src\/panier\.js\)/);
  assert.match(index, /1 étape sur 4 faite\. Libres : 3\. Compte client ; 4\. Tests\./);
});

test('opinion: one short answer from another brand, a few times an hour', async () => {
  process.env.BRIQUE_FAKE_AGENT = path.join(__dirname, 'fake-agent.js');
  try {
    const w = world();
    const prefs = { get: () => undefined };
    const a = new Assemblage({ prefs, send() {}, limites: { limited: () => false }, secrets: { has: () => true, get: () => null } }, {});
    const meta = { kind: 'agent', agentId: 'claude', number: 1 };
    assert.deepStrictEqual(await a.avis(w.p, meta, 'SQLite ou fichier JSON ?'), { by: 'Codex', text: 'D’accord avec ton choix.' });
    await assert.rejects(a.avis(w.p, meta, ''), /question/);
    await a.avis(w.p, meta, 'b ?');
    await a.avis(w.p, meta, 'c ?');
    await assert.rejects(a.avis(w.p, meta, 'd ?'), /Déjà 3 avis/);
    prefs.get = (k) => (k === 'espacesRelecture' ? false : undefined);
    await assert.rejects(a.avis(w.p, { ...meta, number: 2 }, 'e ?'), /décide toi-même/);
  } finally { delete process.env.BRIQUE_FAKE_AGENT; }
});

test('MCP: an AI that does not give its tag is known by its folder', async () => {
  const w = world();
  w.bridge.agentIn = (p, dir) => (dir === '/copie/2' ? 'agy-3' : null);
  await w.bridge.start();
  try {
    const call = (dossier) => fetch(`http://127.0.0.1:${w.bridge.port}/outil/equipe`, { method: 'POST', headers: { 'x-brique-pont': w.bridge.token }, body: JSON.stringify({ jeu: w.p.id, dossier, args: { action: 'prendre', quoi: 'Tests' } }) }).then((r) => r.json());
    assert.match((await call('/copie/9')).content[0].text, /ne sait pas quel agent/);
    assert.match((await call('/copie/2')).content[0].text, /^Pris : Tests/);
    assert.match(w.plan(), /Tests \(en cours : Antigravity #3\)/);
  } finally { w.bridge.stop(); }
});

test('Antigravity gets Brique’s tools in the project and in a copy; the person’s own file is left alone', async () => {
  const w = world();
  const file = path.join(w.p.dir, '.agents', 'mcp_config.json');
  assert.match(JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers.Brique.args[0], /brique-mcp\.js$/);
  const named = path.join(tmpDir('brique-ouvert-'), 'Mon Site');
  put(named, 'index.html', '');
  const opened = projects.openFolder(named, tmpDir('brique-racine-'));
  const { env } = JSON.parse(fs.readFileSync(path.join(named, '.agents', 'mcp_config.json'), 'utf8')).mcpServers.Brique;
  assert.deepStrictEqual([opened.id, env.BRIQUE_PROJET], ['mon-site', 'mon-site'], 'the tools find a project named otherwise than its folder');
  const dir = tmpDir('brique-ouvert-');
  put(dir, '.agents/mcp_config.json', '{"mcpServers":{}}');
  projects.openFolder(dir, tmpDir('brique-racine-'));
  assert.strictEqual(fs.readFileSync(path.join(dir, '.agents/mcp_config.json'), 'utf8'), '{"mcpServers":{}}');
});

test('a Windows sharing violation retries without truncating the plan', (t) => {
  const file = path.join(tmpDir(), 'plan.md');
  fs.writeFileSync(file, 'original');
  const rename = fs.renameSync;
  let attempts = 0;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === file && ++attempts === 1) throw Object.assign(new Error('busy'), { code: 'EPERM' });
    return rename(from, to);
  });
  assert.ok(etapes.edit(file, (text) => text + ' suite'));
  assert.strictEqual(attempts, 2);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'original suite');
  assert.deepStrictEqual(fs.readdirSync(path.dirname(file)), ['plan.md']);
});

test('une étape qui dit quand elle est finie n’est cochée qu’avec ce qui a été essayé', () => {
  const p = projects.create({ name: 'Preuve' }, tmpDir());
  const file = path.join(p.dir, 'memoire-ia', 'plan.md');
  fs.writeFileSync(file, '# Plan\n\n- [ ] Panier\n  - Fini quand : le total est bon\n  - Fichiers : src/panier\n');
  const equipe = new Equipe({ projects: { get: () => p }, team: () => [{ tag: 'claude-1', agent: 'Claude Code #1' }] });
  const got = equipe.prendre('x', 'claude-1', 'Claude Code #1', { quoi: '1' });
  assert.deepStrictEqual([got.fini, got.part.cibles], ['le total est bon', ['src/panier']]);
  assert.strictEqual(equipe.finir('x', 'claude-1', {}).preuve, 'le total est bon');
  assert.match(fs.readFileSync(file, 'utf8'), /- \[ \] Panier/);
  equipe.finir('x', 'claude-1', { note: 'deux vélos ajoutés : 300 €, juste' });
  assert.match(fs.readFileSync(file, 'utf8'), /- \[x\] Panier[\s\S]*Note \(Claude Code #1\) : deux vélos/);
});
