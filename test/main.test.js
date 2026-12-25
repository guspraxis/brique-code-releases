const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const projects = require('../src/main/projects');
const { Terminals } = require('../src/main/terminals');
const { resolveCommand } = require('../src/main/paths');
const { agentGuide } = require('../src/main/guide');
const { tmpDir } = require('./tmp');

test('slugify keeps names readable and safe', () => {
  assert.strictEqual(projects.slugify('Île des Slimes !'), 'ile-des-slimes');
  assert.strictEqual(projects.slugify('***'), 'mon-projet');
});

test('create writes the agent files and lists projects', () => {
  const root = tmpDir();
  const a = projects.create({ name: 'Mon Obby', description: 'Un obby de lave' }, root);
  const b = projects.create({ name: 'Mon Obby' }, root);
  assert.strictEqual(a.id, 'mon-obby');
  assert.strictEqual(b.id, 'mon-obby-2');
  for (const file of ['memoire-ia/plan.md', 'memoire-ia/decisions.md', 'memoire-ia/index.md', '.brique/consignes.md', '.brique/mcp.json', '.brique/claude-settings.json', '.brique/gemini.json', '.brique/opencode.json']) {
    assert.ok(fs.existsSync(path.join(a.dir, file)), file);
  }
  assert.deepStrictEqual(fs.readdirSync(a.dir).filter((f) => !f.endsWith('.bak')).sort(), ['.agents', '.brique', 'brique.json', 'equipe', 'memoire-ia']);
  assert.match(fs.readFileSync(path.join(a.dir, '.brique', 'consignes.md'), 'utf8'), /Un obby de lave/);
  const settings = JSON.parse(fs.readFileSync(path.join(a.dir, '.brique', 'claude-settings.json'), 'utf8'));
  assert.deepStrictEqual(settings.permissions.allow, ['mcp__Brique', 'Bash', 'PowerShell', 'WebFetch', 'WebSearch']);
  assert.strictEqual(projects.list(root).length, 2);
  assert.throws(() => projects.create({ name: '  ' }, root), /nom/);
});

test('update only accepts known fields and refuses odd ids', () => {
  const root = tmpDir();
  const p = projects.create({ name: 'Tycoon' }, root);
  const updated = projects.update(p.id, { description: 'Neuf', dir: 'C:/evil', agents: ['claude'] }, root);
  assert.strictEqual(updated.description, 'Neuf');
  assert.strictEqual(updated.dir, p.dir);
  assert.deepStrictEqual(projects.get(p.id, root).agents, ['claude']);
  assert.strictEqual(projects.get('../etc', root), null);
});

test('guide is French and tells the agents how to share the work', () => {
  const text = agentGuide({ name: 'X', description: '' });
  assert.match(text, /Parle français/);
  for (const word of ['voir', 'prendre', 'rendre']) assert.ok(text.includes(`\`${word}\``), word);
});

function fakePtyFactory() {
  const ptys = [];
  const spawn = (file, args, opts) => {
    const pty = new EventEmitter();
    pty.file = file; pty.args = args; pty.opts = opts; pty.written = [];
    pty.onData = (fn) => pty.on('data', fn);
    pty.onExit = (fn) => pty.on('exit', fn);
    pty.write = (d) => pty.written.push(d);
    pty.resize = (c, r) => { pty.size = [c, r]; };
    pty.kill = () => { pty.killed = true; };
    ptys.push(pty);
    return pty;
  };
  return { spawn, ptys };
}

test('terminals batch output, detect work and flatten requests', async () => {
  const { spawn, ptys } = fakePtyFactory();
  const t = new Terminals(spawn);
  const data = [];
  const statuses = [];
  t.on('data', (d) => data.push(d));
  t.on('status', (s) => statuses.push(s.status));
  const { id } = t.start({ command: { file: 'x', args: [] }, cwd: os.tmpdir(), meta: { kind: 'agent' } });
  assert.strictEqual(ptys[0].opts.env.CLAUDECODE, undefined);
  ptys[0].emit('data', 'hello ');
  ptys[0].emit('data', 'world');
  await new Promise((r) => setTimeout(r, 40));
  assert.deepStrictEqual(data.map((d) => d.data), ['hello world']);

  const s = t.sessions.get(id);
  s.startedAt = 0;
  s.lastOutput = 0;
  t.tick();
  assert.strictEqual(s.status, 'ready');
  ptys[0].emit('data', '\r\n\x1b[2m✻ Thinking… (3s · esc\x1b[1Cto\x1b[1Cinterrupt)\x1b[0m');
  await new Promise((r) => setTimeout(r, 50));
  t.tick();
  assert.strictEqual(s.status, 'busy');
  // The working line is replaced by the "done" line: ready once the grace time is over.
  ptys[0].emit('data', '\r\x1b[2K✻ Cooked for 3s');
  await new Promise((r) => setTimeout(r, 50));
  t.tick();
  assert.strictEqual(s.status, 'busy');
  s.lastWorking = Date.now() - 10000;
  t.tick();
  assert.strictEqual(s.status, 'ready');

  t.send(id, 'ligne 1\nligne 2');
  await new Promise((r) => setTimeout(r, 200));
  assert.deepStrictEqual(ptys[0].written, ['ligne 1 ligne 2', '\r']);
  ptys[0].emit('exit', { exitCode: 0 });
  assert.strictEqual(s.status, 'exited');
  t.killAll();
});

test('terminals: an agent asking the person counts as working, so Brique types nothing into the question', async () => {
  const { ASKING } = require('../src/main/terminals');
  const { spawn, ptys } = fakePtyFactory();
  const t = new Terminals(spawn);
  const events = [];
  t.on('status', (e) => events.push(`${e.status}:${e.asking}`));
  t.on('asking', (e) => events.push(`asking ${e.status}:${e.asking}`));
  const { id } = t.start({ command: { file: 'x', args: [] }, cwd: os.tmpdir(), meta: { kind: 'agent' } });
  const s = t.sessions.get(id);
  s.startedAt = 0;
  s.lastOutput = 0;
  const show = async (text) => { ptys[0].emit('data', `\x1b[2J\x1b[H${text}`); await new Promise((r) => setTimeout(r, 50)); t.tick(); };
  await show('> ');
  assert.strictEqual(s.status, 'ready');
  events.length = 0;
  // Claude Code asks whether it may run a Studio tool (a shared game not looked at yet).
  await show(' Tool use\r\n   Roblox_Studio - execute_luau(code: "print(1)") (MCP)\r\n\r\n Do you want to proceed?\r\n ❯ 1. Yes\r\n'
    + '   2. Yes, and don\'t ask again for Roblox_Studio - execute_luau commands\r\n   3. No\r\n\r\n Tab to amend');
  assert.strictEqual(s.status, 'busy');
  assert.strictEqual(t.snapshot(id, { buffer: false }).asking, true);
  assert.strictEqual(t.list()[0].asking, true);
  // The person answers with « 1 »: no draft of a request left behind once the question goes.
  t.write(id, '1');
  await show('⏺ Roblox_Studio - execute_luau (MCP)\r\n  ⎿  1\r\n');
  assert.strictEqual(s.status, 'busy', 'still within the grace time');
  assert.strictEqual(t.snapshot(id, { buffer: false }).asking, false);
  assert.strictEqual(t.typing(id), false);
  s.lastWorking = Date.now() - 10000;
  t.tick();
  assert.strictEqual(s.status, 'ready');
  assert.deepStrictEqual(events, ['busy:true', 'asking busy:false', 'ready:false']);
  t.killAll();

  // Each CLI's own question (whitespace removed, as on a narrow pane), and what is not one.
  const flat = (text) => text.replace(/\s+/g, '');
  for (const question of [
    'Do you want to proceed?\n❯ 1. Yes\n  2. Yes, and don\'t ask again\n  3. No',
    'Do you want to make this edit to MEMOIRE.md?\n> Yes\n  No',
    'Detected a custom API key in your environment\nDo you want to use this API key?\n❯ 1. Yes\n  2. No (recommended)',
    '› 1. Allow                         Run the tool and continue.\n  2. Allow for this session\n  3. Allow and don\'t ask me again\n  4. Cancel',
    'Would you like to run the following command?\n  1. Yes, proceed (y)\n  2. No, and tell Codex what to do differently (esc)',
    'Allow execution of MCP tool "execute_luau" from server "Roblox_Studio"?\n● 1. Yes, allow once\n  2. Yes, allow always',
    'Allow calling this tool?',
  ]) assert.ok(ASKING.test(flat(question)), question);
  for (const text of [
    'Do you trust the files in this folder?\n❯ 1. Yes, proceed\n  2. No, exit',
    'Veux-tu que j’ajoute une boutique ? 1. Oui 2. Non',
    '✻ Working (12s · esc to interrupt)',
  ]) assert.ok(!ASKING.test(flat(text)), text);
});

test('resolveCommand runs npm shims through node', { skip: process.platform !== 'win32' }, () => {
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, 'node_modules', 'tool', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'node_modules', 'tool', 'bin', 'tool.js'), '');
  fs.writeFileSync(path.join(dir, 'faketool.cmd'), '@ECHO off\r\n"%_prog%"  "%dp0%\\node_modules\\tool\\bin\\tool.js" %*\r\n');
  const oldPath = process.env.PATH;
  process.env.PATH = `${dir}${path.delimiter}${oldPath}`;
  try {
    const cmd = resolveCommand('faketool', ['--x']);
    assert.match(cmd.file, /node(\.exe)?$/i);
    assert.strictEqual(cmd.args[0], path.join(dir, 'node_modules', 'tool', 'bin', 'tool.js'));
    assert.strictEqual(cmd.args[1], '--x');
    assert.strictEqual(resolveCommand('surely-not-installed-xyz', []), null);
  } finally {
    process.env.PATH = oldPath;
  }
});

test('Codex game agents switch off the person’s other MCP servers', () => {
  const { userCodexServers } = require('../src/main/agents');
  const file = path.join(tmpDir(), 'config.toml');
  fs.writeFileSync(file, '[mcp_servers.blender]\ncommand = "uvx"\n[mcp_servers.blender.env]\nA = "1"\n[mcp_servers."my-tool"]\n[mcp_servers.Brique]\n[projects.\'C:/x\']\n');
  assert.deepStrictEqual(userCodexServers(file).sort(), ['blender', 'my-tool']);
});

test('voice script is read from app.asar.unpacked in the installed app', () => {
  const voice = require('../src/main/voice');
  assert.match(voice.scriptPath(), /voice[\\/]dictation\.ps1$/);
  const packed = path.join('C:', 'Brique', 'resources', 'app.asar', 'src', 'main', 'voice', 'dictation.ps1');
  assert.strictEqual(voice.scriptPath(packed), path.join('C:', 'Brique', 'resources', 'app.asar.unpacked', 'src', 'main', 'voice', 'dictation.ps1'));
});

// Glob of package.json "files" (**, *, {a,b}) as a RegExp, for the packaging test below. "**/" is zero or more folders.
function globRe(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (glob.startsWith('**/', i)) { re += '(?:.*/)?'; i += 2; }
    else if (c === '*' && glob[i + 1] === '*') { re += '.*'; i++; }
    else if (c === '*') re += '[^/]*';
    else if (c === '{') re += '(?:';
    else if (c === '}') re += ')';
    else if (c === ',') re += '|';
    else re += c.replace(/[.+?^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

test('packaging: what outside programs and hard links need is unpacked from app.asar, dev-only files stay out', () => {
  const pkg = require('../package.json');
  // node-pty's helpers (conpty, winpty-agent), the PowerShell dictation script must be real files next to app.asar: a green test suite must not ship without them.
  for (const p of ['node_modules/node-pty/**', 'src/main/voice/**']) assert.ok(pkg.build.asarUnpack.includes(p), p);
  assert.ok(pkg.build.files.includes('src/**/*') && pkg.build.files.includes('package.json'));
  const out = pkg.build.files.filter((f) => f.startsWith('!')).map((f) => globRe(f.slice(1)));
  const excluded = (file) => out.some((re) => re.test(file));
  for (const kept of ['src/main/main.js', 'node_modules/node-pty/lib/index.js',
    'node_modules/node-pty/prebuilds/win32-x64/conpty.node', 'node_modules/node-pty/prebuilds/win32-x64/winpty-agent.exe',
    'node_modules/@xterm/xterm/lib/xterm.js', 'node_modules/@xterm/xterm/css/xterm.css', 'node_modules/@xterm/headless/lib-headless/xterm-headless.js']) {
    assert.ok(!excluded(kept), `${kept} must ship`);
  }
  for (const gone of ['node_modules/node-pty/lib/index.js.map', 'node_modules/node-pty/third_party/conpty/1/win10-x64/conpty.dll',
    'node_modules/node-pty/prebuilds/win32-arm64/pty.node', 'node_modules/node-pty/prebuilds/darwin-x64/pty.node',
    'node_modules/node-pty/lib/terminal.test.js', 'node_modules/@xterm/xterm/src/browser/Terminal.ts']) {
    assert.ok(excluded(gone), `${gone} stays out`);
  }
  // No installer from a red test suite or an untested packaged app.
  assert.match(pkg.scripts.dist, /^npm test && npm run pack && npm run test:packaged && electron-builder --win nsis --prepackaged dist\/win-unpacked --publish never$/);
});

test('Whisper: audio window follows the sentence length, loops and noise are cleaned', () => {
  const { audioContext, cleanText, defaultModel, MODELS } = require('../src/main/whisper');
  const wav = (seconds) => Buffer.alloc(44 + Math.round(seconds * 16000 * 2));
  assert.strictEqual(audioContext(wav(2)), 640);
  assert.strictEqual(audioContext(wav(13)), 750);
  assert.strictEqual(audioContext(wav(60)), 1500);
  assert.strictEqual(cleanText('Peux-tu analyser ? Peux-tu analyser ?'), 'Peux-tu analyser ?');
  assert.strictEqual(cleanText(' [Musique] Ajoute un obby. '), 'Ajoute un obby.');
  assert.strictEqual(cleanText('Sous-titrage ST 501'), '');
  assert.ok(MODELS[defaultModel()]);
});

test('task history: busy -> ready makes one entry with the request and Claude / Codex usage', async () => {
  const { TaskLog, claudeFolder } = require('../src/main/task-log');
  const root = tmpDir();
  const until = async (ok) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 100)); };
  const home = tmpDir();
  const p = projects.create({ name: 'Histo' }, root);
  const log = new TaskLog((id) => projects.get(id, root), { home });
  const meta = { kind: 'agent', projectId: p.id, agentId: 'claude', name: 'Claude Code', number: 1 };
  log.noteRequest('t1', 'construis  une\ntour');
  log.onStatus('t1', 'busy', meta);
  await log.running.get('t1').marks; // a real AI writes seconds later
  // Claude transcript: two lines of the same API call (same requestId) + one other call.
  const folder = path.join(home, '.claude', 'projects', claudeFolder(p.dir));
  fs.mkdirSync(folder, { recursive: true });
  const now = new Date().toISOString();
  const line = (rid, out) => JSON.stringify({ requestId: rid, timestamp: now, message: { usage: { input_tokens: 10, cache_creation_input_tokens: 5, cache_read_input_tokens: 100, output_tokens: out } } });
  fs.writeFileSync(path.join(folder, 's.jsonl'), [line('a', 7), line('a', 7), line('b', 3)].join('\n'));
  log.onStatus('t1', 'ready', meta);
  await until(() => log.list(p.id)[0]?.usage);
  const [entry] = log.list(p.id);
  assert.strictEqual(entry.request, 'construis une tour');
  assert.strictEqual(entry.status, 'done');
  const { cost, ...usage } = entry.usage;
  assert.deepStrictEqual(usage, { input: 30, output: 10, cached: 200 });
  assert.ok(cost > 0);

  // Codex: session in this folder, limit share from token_count events.
  const day = new Date();
  const dayDir = path.join(home, '.codex', 'sessions', String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0'));
  fs.mkdirSync(dayDir, { recursive: true });
  const cmeta = { ...meta, agentId: 'codex', name: 'Codex' };
  log.noteTyped('t2');
  log.onStatus('t2', 'busy', cmeta);
  await log.running.get('t2').marks;
  const ev = (inp, cached, out, five) => JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { input_tokens: inp, cached_input_tokens: cached, output_tokens: out } }, rate_limits: { primary: { used_percent: five }, secondary: { used_percent: 30 } } } });
  fs.writeFileSync(path.join(dayDir, 'rollout.jsonl'), [JSON.stringify({ type: 'session_meta', payload: { cwd: p.dir } }), ev(100, 40, 5, 20), ev(50, 10, 2, 23)].join('\n'));
  log.onStatus('t2', 'ready', cmeta);
  await until(() => log.list(p.id)[0]?.usage);
  const codex = log.list(p.id)[0];
  assert.strictEqual(codex.request, 'Demande tapée dans le terminal');
  assert.deepStrictEqual(codex.usage, { input: 100, output: 7, cached: 50, limit5h: 23, limitWeek: 30, limit5hUsed: 3 });

  // Stopping a working agent closes its task as "stopped".
  log.noteRequest('t3', 'longue tâche');
  log.onStatus('t3', 'busy', meta);
  log.finish('t3', 'stopped');
  await until(() => log.list(p.id)[0].status === 'stopped');
  assert.strictEqual(log.list(p.id)[0].status, 'stopped');
});

test('task history ignores an agent loading at start-up (busy with no request)', () => {
  const { TaskLog } = require('../src/main/task-log');
  const root = tmpDir();
  const p = projects.create({ name: 'Boot' }, root);
  const log = new TaskLog((id) => projects.get(id, root), { home: tmpDir() });
  const meta = { kind: 'agent', projectId: p.id, agentId: 'agy', name: 'Antigravity', number: 1 };
  log.onStatus('t1', 'busy', meta);
  log.onStatus('t1', 'ready', meta);
  assert.strictEqual(log.list(p.id).length, 0);
  log.noteTyped('t1');
  log.onStatus('t1', 'busy', meta);
  assert.strictEqual(log.list(p.id)[0].request, 'Demande tapée dans le terminal');
});

test('team: requests are normalized, the helper brief names its zone and its report file', () => {
  const { normalize, helperBrief } = require('../src/main/team');
  const r = normalize({ nom: 'Interface Principale', agent: 'CODEX', tache: 'Fais le HUD', zone: 'StarterGui.HUD' });
  assert.deepStrictEqual([r.nom, r.agent], ['interface-principale', 'codex']);
  assert.strictEqual(normalize({ nom: 'x', agent: 'skynet', tache: 'a' }).agent, 'auto');
  assert.throws(() => normalize({ nom: 'x' }), /tache/);
  assert.ok(normalize({ nom: 'x', fermer: true }).fermer);
  const brief = helperBrief(r, { tag: 'codex-2', chief: 'Claude Code #1' });
  assert.match(brief, /StarterGui\.HUD/);
  assert.match(brief, /equipe\/rapports\/interface-principale\.md/);
  assert.match(brief, /codex-2/);
});

test('inbox: hands each JSON once, retries a half-written file, archives reports', async () => {
  const { Inbox } = require('../src/main/inbox');
  const dir = tmpDir();
  const got = [];
  const box = new Inbox(path.join(dir, 'demandes'), { onItem: (name, data) => got.push([name, data]) }).start();
  fs.writeFileSync(path.join(dir, 'demandes', 'a.json'), '{"x":1}');
  fs.writeFileSync(path.join(dir, 'demandes', 'b.json'), '{"x":');
  box.scan();
  assert.deepStrictEqual(got, [['a', { x: 1 }]]);
  assert.ok(!fs.existsSync(path.join(dir, 'demandes', 'a.json')));
  fs.writeFileSync(path.join(dir, 'demandes', 'b.json'), '{"x":2}');
  await new Promise((r) => setTimeout(r, 1500));
  assert.deepStrictEqual(got[1], ['b', { x: 2 }]);
  box.stop();
  const reports = [];
  const rbox = new Inbox(path.join(dir, 'rapports'), { ext: '.md', archive: path.join(dir, 'rapports', 'lus'), onItem: (n, t) => reports.push([n, t]) }).start();
  fs.writeFileSync(path.join(dir, 'rapports', 'ui.md'), 'Fait : HUD');
  rbox.scan();
  rbox.stop();
  assert.deepStrictEqual(reports, [['ui', 'Fait : HUD']]);
  assert.ok(fs.existsSync(path.join(dir, 'rapports', 'lus', 'ui.md')), 'report kept for later reading');
});

test('Gemini keys: new "AQ." keys accepted, Google asked before saving, game folder forces API-key auth', async () => {
  const agents = require('../src/main/agents');
  assert.ok(agents.looksLikeGeminiKey('AQ.Ab8RN6Lk_example-key.part2xyzw'), 'AI Studio auth key (with a dot)');
  assert.ok(agents.looksLikeGeminiKey(' AIzaSyD-1234567890abcdefghijklmnopqrstu '), 'old key, spaces trimmed');
  assert.ok(!agents.looksLikeGeminiKey('mon mot de passe'));
  const answer = (status, body) => async (url, opts) => {
    assert.strictEqual(opts.headers['x-goog-api-key'], 'AQ.cle');
    return { ok: status === 200, status, json: async () => body };
  };
  assert.deepStrictEqual(await agents.checkGeminiKey('AQ.cle', answer(200, {})), { ok: true });
  assert.deepStrictEqual(await agents.checkGeminiKey('AQ.cle', answer(429, {})), { ok: true }, 'quota reached = key is valid');
  const bad = await agents.checkGeminiKey('AQ.cle', answer(401, { error: { message: 'API key not valid.' } }));
  assert.strictEqual(bad.ok, false);
  assert.match(bad.error, /401 : API key not valid/);
  assert.deepStrictEqual(await agents.checkGeminiKey('AQ.cle', async () => { throw new Error('offline'); }), { ok: null });
  const dir = tmpDir();
  const p = projects.create({ name: 'Gem' }, dir);
  const settings = JSON.parse(fs.readFileSync(path.join(p.dir, '.brique', 'gemini.json'), 'utf8'));
  assert.strictEqual(settings.security.auth.selectedType, 'gemini-api-key');
});

test('agent start: Brique’s own files written once per session, settings and the budget only when they change', () => {
  const root = tmpDir();
  const p = projects.create({ name: 'Une fois' }, root);
  const guide = path.join(p.dir, '.brique', 'guides', 'equipe.md');
  fs.writeFileSync(guide, 'changé');
  const old = new Date(2020, 0, 1);
  const settings = ['.brique/claude-settings.json', '.brique/mcp.json', '.brique/gemini.json', '.brique/opencode.json'].map((f) => path.join(p.dir, ...f.split('/')));
  for (const f of settings) fs.utimesSync(f, old, old);
  // A helper starting in the same session (term:startAgent): the guides are not written again, the settings untouched.
  projects.writeAgentFiles(p);
  assert.strictEqual(fs.readFileSync(guide, 'utf8'), 'changé');
  for (const f of settings) assert.strictEqual(fs.statSync(f).mtimeMs, old.getTime(), `${path.basename(f)} rewritten for nothing`);
  // The folder emptied meanwhile (hook gone): everything written again.
  fs.rmSync(path.join(p.dir, '.brique', 'hooks'), { recursive: true });
  projects.writeAgentFiles(p);
  assert.notStrictEqual(fs.readFileSync(guide, 'utf8'), 'changé');
  assert.ok(fs.existsSync(path.join(p.dir, '.brique', 'hooks', 'brique-hook.js')));

  const { writeBudget } = require('../src/main/app-helpers');
  const ctx = { prefs: { get: (k) => ({ limiteJour: 2 })[k] }, secrets: { has: () => false } };
  const saved = process.env.BRIQUE_PROJECTS_ROOT;
  process.env.BRIQUE_PROJECTS_ROOT = root;
  try {
    writeBudget(ctx);
    const file = path.join(root, '.brique-budget.json');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { limiteJour: 2, fresh: false });
    fs.utimesSync(file, old, old);
    writeBudget(ctx);
    assert.strictEqual(fs.statSync(file).mtimeMs, old.getTime(), 'budget rewritten at each Claude start');
  } finally {
    if (saved === undefined) delete process.env.BRIQUE_PROJECTS_ROOT; else process.env.BRIQUE_PROJECTS_ROOT = saved;
  }
});

