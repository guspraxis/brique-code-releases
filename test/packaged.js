// Checks the packaged app (npm run pack → dist/win-unpacked) before an installer is made from it (npm run dist): what
// only breaks once packed, never seen from the source folder.
// 1. The files: node-pty's helpers, the dictation script unpacked next to app.asar (outside programs
//    cannot use the archive), every file of src/ shipped, the dev-only files left out.
// 2. Brique.exe runs the agents' hook as plain Node (ELECTRON_RUN_AS_NODE: the person may not have Node), and the
//    tablet page gets its images and scripts from the packed app.
// 3. UI tests on Brique.exe itself (run-ui.js with BRIQUE_APP): terminals, team, dictation.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { tmpDir } = require('./tmp');

const ROOT = path.join(__dirname, '..');
const EXE = path.join(ROOT, 'dist', 'win-unpacked', 'Brique Code.exe');
const RESOURCES = path.join(ROOT, 'dist', 'win-unpacked', 'resources');
const UNPACKED = path.join(RESOURCES, 'app.asar.unpacked');
const pkg = require('../package.json');

if (!fs.existsSync(EXE)) {
  console.error(`Pas d’application à tester : ${EXE} manque. Lance d’abord « npm run pack ».`);
  process.exit(1);
}

// app.asar's own list of files ({ path: { size, offset, unpacked } }) and a reader, from its header: a 4-byte size, then
// the JSON (the format of @electron/asar).
function readAsar(file) {
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(8);
  fs.readSync(fd, head, 0, 8, 0);
  const size = head.readUInt32LE(4);
  const header = Buffer.alloc(size);
  fs.readSync(fd, header, 0, size, 8);
  const tree = JSON.parse(header.toString('utf8', 8, 8 + header.readUInt32LE(4)));
  const files = {};
  (function walk(node, prefix) {
    for (const [name, entry] of Object.entries(node.files || {})) {
      const rel = prefix ? `${prefix}/${name}` : name;
      if (entry.files) walk(entry, rel); else files[rel] = entry;
    }
  })(tree, '');
  const read = (rel) => {
    const entry = files[rel];
    if (!entry || entry.unpacked) return null;
    const out = Buffer.alloc(entry.size);
    fs.readSync(fd, out, 0, entry.size, 8 + size + Number(entry.offset));
    return out;
  };
  return { files, read, close: () => fs.closeSync(fd) };
}

const errors = [];
const check = (ok, message) => { if (!ok) errors.push(message); };
const asar = readAsar(path.join(RESOURCES, 'app.asar'));
const names = Object.keys(asar.files);
const unpacked = (rel) => fs.existsSync(path.join(UNPACKED, ...rel.split('/')));
const shipped = (rel) => (asar.files[rel] && !asar.files[rel].unpacked) || unpacked(rel);

// 1. Files.
const built = JSON.parse(asar.read('package.json') || '{}');
check(built.version === pkg.version, `dist/win-unpacked is Brique ${built.version}, not ${pkg.version}: run « npm run pack » again`);
for (const rel of ['node_modules/node-pty/prebuilds/win32-x64/conpty.node', 'node_modules/node-pty/prebuilds/win32-x64/pty.node',
  'node_modules/node-pty/prebuilds/win32-x64/conpty_console_list.node', 'node_modules/node-pty/prebuilds/win32-x64/winpty-agent.exe',
  'node_modules/node-pty/prebuilds/win32-x64/winpty.dll', 'src/main/voice/dictation.ps1']) {
  check(unpacked(rel), `${rel} must be unpacked next to app.asar`);
}
// Every file of src/ is in the app.
const missing = [];
(function walk(rel) {
  for (const e of fs.readdirSync(path.join(ROOT, ...rel.split('/')), { withFileTypes: true })) {
    const child = `${rel}/${e.name}`;
    if (e.isDirectory()) walk(child);
    else if (!child.endsWith('.map') && !shipped(child)) missing.push(child);
  }
})('src');
check(!missing.length, `${missing.length} files of src/ not in the app: ${missing.slice(0, 5).join(', ')}`);
for (const rel of ['package.json', 'build/icon.png', 'node_modules/@xterm/xterm/lib/xterm.js', 'node_modules/@xterm/xterm/css/xterm.css',
  'node_modules/@xterm/addon-fit/lib/addon-fit.js', 'node_modules/@xterm/headless/lib-headless/xterm-headless.js', 'node_modules/node-pty/lib/index.js', 'node_modules/electron-updater/out/main.js']) {
  check(shipped(rel), `${rel} missing from the app`);
}
// Never used by the app (x64 Windows only, no source maps, no sources of the packages, no dev tools).
const unused = [/\.map$/, /^node_modules\/node-pty\/(deps|third_party|src|scripts)\//, /^node_modules\/node-pty\/prebuilds\/(darwin-|win32-arm64)/,
  /^node_modules\/@xterm\/[^/]+\/src\//, /\.test\.js$/, /\.pdb$/];
const extra = names.filter((n) => unused.some((re) => re.test(n)));
check(!extra.length, `${extra.length} unused files in app.asar: ${extra.slice(0, 5).join(', ')}`);
asar.close();
// Where the installed app looks for its updates.
const source = path.join(RESOURCES, 'app-update.yml');
check(fs.existsSync(source) && fs.readFileSync(source, 'utf8').includes(`repo: ${pkg.build.publish.repo}`), 'app-update.yml missing: the app would never update');

// 2. The hook on Brique.exe as Node, in a game folder outside the person's own.
const games = tmpDir('brique-packaged-');
const game = path.join(games, 'jeu');
fs.mkdirSync(game);
const hook = spawnSync(EXE, [path.join(ROOT, 'src', 'main', 'agent-hook.js'), 'prompt'], {
  cwd: game, input: JSON.stringify({ prompt: 'bonjour' }), encoding: 'utf8', timeout: 60000,
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', BRIQUE_COUTS: games },
});
check(hook.status === 0 && !hook.stdout, `agent hook on Brique.exe: status ${hook.status}, ${(hook.stdout || hook.stderr || String(hook.error || '')).slice(0, 300)}`);
// The tablet page's files as the installed app serves them (remote.js, reading through app.asar).
const asarDir = path.join(RESOURCES, 'app.asar');
const serve = `const path = require('path'); const { RemoteServer } = require(path.join(${JSON.stringify(asarDir)}, 'src', 'main', 'remote.js'));
  const server = new RemoteServer({ appDir: ${JSON.stringify(asarDir)}, preloadFile: '', invoke: async () => ({}), fire: () => {}, store: { get: () => ({}), set: () => {} } });
  for (const route of process.argv.slice(1)) {
    const res = { statusCode: 200, headersSent: false, setHeader() {}, end(body) { this.size = body ? body.length : 0; } };
    server.serveStatic(route, res);
    console.log(route, res.statusCode, res.size);
  }`;
const routes = ['/node_modules/@xterm/xterm/lib/xterm.js', '/src/renderer/js/app.js'];
const tablet = spawnSync(EXE, ['-e', serve, ...routes], { encoding: 'utf8', timeout: 60000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
for (const route of routes) {
  const m = new RegExp(`^${route.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')} (\\d+) (\\d+)$`, 'm').exec(tablet.stdout || '');
  check(m && m[1] === '200' && Number(m[2]) > 0, `tablet page cannot get ${route}: ${(m ? m[0] : tablet.stderr || tablet.stdout || '').slice(0, 200)}`);
}

if (errors.length) {
  console.error(`Packaged app check failed:\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`Packaged app files OK (${names.length} in app.asar), agent hook OK, tablet files OK`);

// 3. UI tests on Brique.exe. CI=1: a test this PC cannot run (no French voice for the dictation test) fails the check
// instead of being skipped: the dictation script in app.asar.unpacked is what this step is for.
// GitHub's Windows has no French voice nor microphone: every other test runs there.
const onScreen = process.env.GITHUB_ACTIONS ? ['memory', 'terminals', 'tabs', 'team', 'copies', 'limits', 'steps', 'autopilot', 'graph', 'tools', 'open folder', 'delete game', 'history', 'resume', 'fresh', 'two pages', 'one brique', 'shared game', 'plan editor', 'attachments'] : ['terminals', 'team', 'voice'];
const ui = spawnSync(process.execPath, [path.join(__dirname, 'run-ui.js'), ...onScreen], {
  stdio: 'inherit', env: { ...process.env, BRIQUE_APP: EXE, CI: '1' },
});
process.exit(ui.status === 0 ? 0 : 1);
