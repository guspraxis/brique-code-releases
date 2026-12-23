const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const paths = require('../src/main/paths');

function withApps(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brique-detection-'));
  const before = { ...process.env };
  process.env.LOCALAPPDATA = path.join(root, 'Local');
  process.env.APPDATA = path.join(root, 'Roaming');
  const program = (size, ...parts) => {
    const file = path.join(root, ...parts);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.alloc(size));
    return file;
  };
  try { fn(program); } finally {
    for (const k of ['LOCALAPPDATA', 'APPDATA']) if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k];
    fs.rmSync(root, { recursive: true, force: true });
  }
}
const BIG = 1024 * 1024 + 1;

test('Claude: the program inside the desktop app is found, newest version first, whatever the layout', () => withApps((program) => {
  assert.deepStrictEqual(paths.bundledCli('claude'), []);
  const old = program(BIG, 'Roaming', 'Claude', 'claude-code', '2.1.99', 'claude.exe');
  const build = program(BIG, 'Roaming', 'Claude', 'claude-code', '2.1.286', '635c1867224a', 'claude.exe');
  const store = program(BIG, 'Local', 'Packages', 'Claude_abc', 'LocalCache', 'Roaming', 'Claude', 'claude-code', '2.1.290', 'claude.exe');
  const data = program(BIG, 'Local', 'Claude-Data', 'claude_abc', 'claude-code', '2.2.0', 'aa', 'claude.exe');
  program(10, 'Roaming', 'Claude', 'claude-code', '9.0.0', 'claude.exe');
  program(BIG, 'Roaming', 'Claude', 'claude-code', 'autre', 'claude.exe');
  assert.deepStrictEqual(paths.bundledCli('claude'), [data, store, build, old]);
}));

test('Codex: the copy its app wrote last is used, never an unfinished one', () => withApps((program) => {
  const a = program(BIG, 'Local', 'OpenAI', 'Codex', 'bin', 'aaaa', 'codex.exe');
  const b = program(BIG, 'Local', 'OpenAI', 'Codex', 'bin', 'bbbb', 'codex.exe');
  program(BIG, 'Local', 'OpenAI', 'Codex', 'bin', '.staging-cccc-1', 'codex.exe');
  program(10, 'Local', 'OpenAI', 'Codex', 'bin', 'dddd', 'codex.exe');
  fs.utimesSync(b, new Date(1e12), new Date(1e12));
  assert.deepStrictEqual(paths.bundledCli('codex'), [a, b]);
}));

test('the window of a desktop app is never taken for the command-line program', () => {
  for (const f of ['C:\\Users\\x\\AppData\\Local\\Microsoft\\WindowsApps\\claude.exe', 'C:\\Users\\x\\AppData\\Local\\AnthropicClaude\\claude.exe', 'C:\\Users\\x\\AppData\\Local\\AnthropicClaude\\app-1.2\\claude.exe']) assert.ok(paths.isDesktopApp('claude', f), f);
  assert.ok(paths.isDesktopApp('codex', 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1\\app\\Codex.exe'));
  for (const f of ['C:\\Users\\x\\.local\\bin\\claude.exe', 'C:\\Users\\x\\AppData\\Roaming\\npm\\claude.cmd', 'C:\\Users\\x\\AppData\\Roaming\\Claude\\claude-code\\2.1.286\\claude.exe']) assert.ok(!paths.isDesktopApp('claude', f), f);
  assert.ok(!paths.isDesktopApp('codex', 'C:\\Users\\x\\AppData\\Local\\OpenAI\\Codex\\bin\\aaaa\\codex.exe'));
});
