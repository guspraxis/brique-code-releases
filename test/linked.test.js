const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const projects = require('../src/main/projects');
const agents = require('../src/main/agents');
const { Versions } = require('../src/main/versions');
const { DailyCopies } = require('../src/main/daily-copies');
const { rotateMemory } = require('../src/main/agent-hook');
const { projectCommands } = require('../src/main/commands');
const { removeGame, clearHistory } = require('../src/main/delete-game');
const { pcOnly } = require('../src/main/remote');

const tmpDir = (p) => fs.realpathSync(require('./tmp').tmpDir(p));
const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' });

const MINE = {
  'CLAUDE.md': 'mes règles', 'AGENTS.md': 'mes agents', 'GEMINI.md': 'mon gemini', 'MEMOIRE.md': `# Perso\n${'x'.repeat(9000)}\n`, 'PLAN.md': 'mon plan',
  'opencode.json': '{"instructions":["perso.md"]}', '.claude/settings.json': '{"a":1}', '.claude/agents/testeur.md': 'à moi',
  '.gemini/settings.json': '{"b":2}', '.ignore': 'rien', 'equipe/index.html': '<h1>Équipe</h1>', '.gitattributes': '* text=auto\n',
  'src/app.js': 'un\r\ndeux\r\n', 'package.json': '{"scripts":{"test":"node --test","dev":"vite"}}',
};
function folder(files = MINE) {
  const dir = path.join(tmpDir('brique-dossier-'), 'Mon Site');
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}
const untouched = (dir) => { for (const [name, text] of Object.entries(MINE)) assert.strictEqual(fs.readFileSync(path.join(dir, name), 'utf8'), text, name); };

test('ouvrir un dossier ne change aucun fichier et reste caché de Git', () => {
  const root = tmpDir('brique-racine-');
  const dir = folder();
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'début');
  const p = projects.openFolder(dir, root);
  assert.strictEqual(p.id, 'mon-site');
  assert.strictEqual(p.dir, dir);
  projects.open(p.id, root);
  projects.update(p.id, { description: 'Un site' }, root);
  rotateMemory(dir);
  untouched(dir);
  assert.strictEqual(git(dir, 'status', '--porcelain'), '');
  assert.match(fs.readFileSync(path.join(dir, '.brique', 'consignes.md'), 'utf8'), /Un site[\s\S]*npm run test/);
  assert.deepStrictEqual(projects.list(root).map((x) => [x.id, x.dir, x.linked]), [['mon-site', dir, true]]);
  assert.strictEqual(projects.openFolder(dir, root).id, 'mon-site');
  assert.strictEqual(projects.list(root).length, 1);
  assert.strictEqual(projects.create({ name: 'Mon site' }, root).id, 'mon-site-2');
});

test('un dossier vide reçoit le plan et la mémoire, cachés de Git, même dans un sous-dossier', () => {
  const root = tmpDir('brique-racine-');
  const repo = tmpDir('brique-depot-');
  git(repo, 'init', '-q');
  for (const n of ['a', 'b']) fs.mkdirSync(path.join(repo, 'apps', n), { recursive: true });
  for (const n of ['a', 'b', 'a']) projects.openFolder(path.join(repo, 'apps', n), root);
  assert.ok(fs.existsSync(path.join(repo, 'apps', 'a', 'memoire-ia', 'plan.md')));
  assert.strictEqual(git(repo, 'status', '--porcelain'), '');
  assert.strictEqual(fs.readFileSync(path.join(repo, '.git', 'info', 'exclude'), 'utf8').match(/# Brique Code \/apps\/a/g).length, 1);
});

test('dossiers refusés : trop larges, déjà dans Brique, ou d’une autre app', () => {
  const home = tmpDir('brique-maison-');
  const root = path.join(home, 'Documents', 'Brique Code');
  fs.mkdirSync(path.join(root, 'x'), { recursive: true });
  for (const d of [home, path.dirname(home), path.parse(home).root, path.join(home, 'Documents')]) assert.throws(() => projects.openFolder(d, root, home), /trop large/, d);
  for (const d of [path.join(root, 'x')]) assert.throws(() => projects.openFolder(d, root, home), /déjà dans/);
  assert.throws(() => projects.openFolder(path.join(home, 'absent'), root, home), /introuvable/);
  const other = path.join(home, 'jeu');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'brique.json'), '{"name":"Jeu"}');
  assert.throws(() => projects.openFolder(other, root, home), /je n’y touche pas/);
  assert.deepStrictEqual(fs.readdirSync(other), ['brique.json']);
  assert.ok(pcOnly('projects:openFolder'));
});

test('retirer de Brique ne supprime rien', async () => {
  const root = tmpDir('brique-racine-');
  const dir = folder();
  const p = projects.openFolder(dir, root);
  fs.writeFileSync(path.join(dir, '.brique', 'historique.json'), '[]');
  const trashed = [];
  const trash = async (t) => { trashed.push(t); fs.rmSync(t); };
  assert.strictEqual(await clearHistory(p.id, { root, trash }), true);
  assert.deepStrictEqual(trashed, [path.join(dir, '.brique', 'historique.json')]);
  const done = await removeGame(p.id, { root, home: root, trash: async () => { throw new Error('jamais'); } });
  assert.strictEqual(done.linked, true);
  untouched(dir);
  assert.deepStrictEqual(projects.list(root), []);
  assert.strictEqual(projects.openFolder(dir, root).id, 'mon-site');
  // Its folder too, when the person ticked it; never one too wide.
  const bin = [];
  const toBin = async (t) => { bin.push(t); fs.rmSync(t, { recursive: true }); };
  await assert.rejects(removeGame('mon-site', { root, home: path.join(dir, 'sous'), dossier: true, trash: toBin }), /trop large/);
  assert.ok(fs.existsSync(dir) && projects.list(root).length === 1);
  assert.strictEqual((await removeGame('mon-site', { root, home: root, dossier: true, trash: toBin })).corbeille, true);
  assert.deepStrictEqual([bin.length, fs.existsSync(dir), projects.list(root)], [1, false, []]);
});

test('la fiche d’un projet partagé ne peut pas se faire passer pour un dossier ouvert', () => {
  const root = tmpDir('brique-racine-');
  const p = projects.create({ name: 'Partage' }, root);
  const file = path.join(p.dir, 'brique.json');
  fs.writeFileSync(file, JSON.stringify({ name: 'Partage', importedAt: 1, linked: true }));
  assert.strictEqual(projects.untrustedImport(projects.get(p.id, root)), true);
  assert.strictEqual(projects.untrustedImport(projects.list(root)[0]), true);
});

test('versions d’un dossier ouvert : octets gardés, dépôt de la personne intact', async () => {
  const root = tmpDir('brique-racine-');
  const dir = folder();
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'début');
  const head = git(dir, 'rev-parse', 'HEAD');
  const p = projects.openFolder(dir, root);
  const v = new Versions();
  const first = await v.save(p, 'Avant');
  fs.writeFileSync(path.join(dir, 'src/app.js'), 'trois\r\n');
  fs.writeFileSync(path.join(dir, 'equipe/index.html'), 'cassé');
  await v.save(p, 'Après');
  await v.restore(p, first.hash);
  untouched(dir);
  assert.strictEqual(git(dir, 'rev-parse', 'HEAD'), head);
  assert.strictEqual(git(dir, 'status', '--porcelain'), '');
  const made = [];
  const copies = new DailyCopies({ root: tmpDir('brique-copies-'), projects: { list: () => projects.list(root) } });
  copies.make = async (id) => made.push(id);
  await copies.round();
  assert.deepStrictEqual(made, []);
});

test('chaque IA reçoit les consignes au lancement', () => {
  const root = tmpDir('brique-racine-');
  const p = projects.openFolder(folder(), root);
  const own = projects.create({ name: 'À moi' }, root);
  const paths = require('../src/main/paths');
  const bin = tmpDir('brique-bin-');
  const ext = process.platform === 'win32' ? '.cmd' : '';
  for (const n of ['claude', 'codex', 'gemini', 'opencode']) fs.writeFileSync(path.join(bin, n + ext), '#!/bin/sh\n', { mode: 0o755 });
  // On Windows Brique wants the real OpenCode program, not npm's .cmd.
  if (ext) fs.writeFileSync(path.join(bin, 'opencode.exe'), Buffer.concat([Buffer.from('MZ'), Buffer.alloc(8 * 1024 * 1024)]));
  const before = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${before}`;
  paths.clearPathCache();
  try {
    const start = (id, project = p) => { const c = agents.launchCommand(id, project); return { args: JSON.stringify(c.args), env: c.env || {} }; };
    assert.match(start('claude').args, /--append-system-prompt-file.*consignes\.md/);
    assert.match(start('codex').args, /developer_instructions=.*consignes\.md/);
    const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.deepStrictEqual(read(start('gemini').env.GEMINI_CLI_SYSTEM_SETTINGS_PATH).context.fileName, ['GEMINI.md', '.brique/consignes.md']);
    assert.deepStrictEqual(read(start('opencode').env.OPENCODE_CONFIG).instructions, ['.brique/consignes.md']);
    assert.ok(read(path.join(p.dir, '.brique', 'claude-settings.json')).hooks.PreToolUse);
    assert.match(start('claude', own).args, /consignes[\s\S]*--plugin-dir.*\.brique\/claude/);
    assert.match(start('codex', own).args, /agents\.explorateur\.config_file=.*explorateur\.toml/);
  } finally { process.env.PATH = before; paths.clearPathCache(); }
});

test('commandes trouvées dans les fichiers du projet', () => {
  const of = (files) => projectCommands(folder(files)).map((c) => c.command);
  assert.deepStrictEqual(of({ 'package.json': '{"scripts":{"test":"echo \\"Error: no test specified\\" && exit 1","build":"tsc"}}', 'pnpm-lock.yaml': '' }), ['pnpm run build']);
  assert.deepStrictEqual(of({ 'pyproject.toml': '[tool.pytest.ini_options]' }), ['python -m pytest']);
  assert.deepStrictEqual(of({ 'Cargo.toml': '' }), ['cargo test', 'cargo run']);
  assert.deepStrictEqual(of({ 'main.py': '' }), ['python main.py']);
  assert.deepStrictEqual(of({ 'App.sln': '' }), ['dotnet test']);
  assert.deepStrictEqual(of({ Makefile: 'all:\n\ntest: all\n\tx' }), ['make test']);
  assert.deepStrictEqual(of({ 'package.json': '{cassé', 'a.txt': '' }), []);
});

test('tes consignes restent, celles des anciennes versions de Brique s’en vont', () => {
  const root = tmpDir('brique-racine-');
  const p = projects.create({ name: 'Ancien' }, root);
  const at = (...f) => path.join(p.dir, ...f);
  const put = (rel, text) => { fs.mkdirSync(path.dirname(at(rel)), { recursive: true }); fs.writeFileSync(at(rel), text); };
  const guide = fs.readFileSync(at('.brique', 'consignes.md'), 'utf8');
  put('CLAUDE.md', `${guide}\n## Chez moi\n\nToujours en TypeScript.\n`);
  put('AGENTS.md', guide);
  put('GEMINI.md', 'à moi');
  put('.claude/settings.json', '{"hooks":"x/brique-hook.js"}');
  put('.claude/agents/testeur.md', 'ancien');
  put('.claude/agents/perso.md', 'à moi');
  put('.codex/agents/testeur.toml', 'ancien');
  put('.gemini/settings.json', '{"mcpServers":{"Brique":{"args":["brique-mcp.js"]}}}');
  put('opencode.json', '{"mcp":["brique-mcp.js"]}');
  projects.open(p.id, root);
  assert.strictEqual(fs.readFileSync(at('CLAUDE.md'), 'utf8'), '## Chez moi\n\nToujours en TypeScript.\n');
  assert.strictEqual(fs.readFileSync(at('.brique', 'anciennes-consignes', 'AGENTS.md'), 'utf8'), guide);
  assert.strictEqual(fs.readFileSync(at('GEMINI.md'), 'utf8'), 'à moi');
  assert.deepStrictEqual(fs.readdirSync(at('.claude', 'agents')), ['perso.md']);
  for (const gone of ['AGENTS.md', '.claude/settings.json', '.codex', '.gemini', 'opencode.json']) assert.ok(!fs.existsSync(at(gone)), gone);
  fs.appendFileSync(at('CLAUDE.md'), 'Une règle de plus.\n');
  projects.open(p.id, root);
  assert.match(fs.readFileSync(at('CLAUDE.md'), 'utf8'), /Une règle de plus/);
});
