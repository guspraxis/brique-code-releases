// What a command printed, made shorter for the AI (tri.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmpDir } = require('./tmp');
const { shorter, afterCommand } = require('../src/main/tri');

const many = (n, line) => Array.from({ length: n }, (_, i) => line(i)).join('\n');

test('the tests that pass become one line, what fails stays whole', () => {
  const text = `${many(30, (i) => `# Subtest: cas ${i}\nok ${i + 1} - cas ${i}\n  ---\n  duration_ms: 1.2\n  ...`)}\n# Subtest: casse\nnot ok 31 - casse\n  error: 'attendu 2, reçu 3'\n1..31\n# fail 1`;
  assert.strictEqual(shorter('npm test', text), '[Brique : 30 tests réussis]\nnot ok 31 - casse\n  error: \'attendu 2, reçu 3\'\n1..31\n# fail 1');
  assert.strictEqual(shorter('cd app && CI=1 python3 -m pytest -v', many(40, (i) => `tests/test_a.py::test_${i} \x1b[32mPASSED\x1b[0m [ ${i}%]`)), '[Brique : 40 tests réussis]');
  assert.match(shorter('npx vitest', `${many(40, (i) => ` ✓ le cas ${i} (2 ms)`)}\n ✗ le dernier\nTests 1 failed`), /^\[Brique : 40 tests réussis\]\n ✗ le dernier\nTests 1 failed$/);
});

test('installs, progress bars, the same line again and again', () => {
  const npm = shorter('npm install', `${many(30, (i) => `npm http fetch GET 200 https://registry.npmjs.org/p${i} 20ms`)}\nadded 30 packages\n3 vulnerabilities`);
  assert.strictEqual(npm.split('\n').length, 5);
  assert.match(npm, /28 lignes d’avancement[^]*added 30 packages\n3 vulnerabilities$/);
  assert.strictEqual(shorter('node build.js', `${many(200, (i) => `${i} %`).replace(/\n/g, '\r')}\nfini`), '199 %\nfini');
  assert.match(shorter('node x.js', many(50, () => 'on attend la base')), /^on attend la base\n\[Brique : la même ligne 50 fois\]$/);
});

test('a file, a result or numbers are never touched', () => {
  const lines = many(60, (i) => `ok ${i} - une ligne`);
  for (const command of ['cat a.txt', 'cd x && git diff', 'npm test; cat rapport.txt', '/usr/bin/grep -r ok .', 'sed -n 1,60p a.js | head', '']) assert.strictEqual(shorter(command, lines), lines, command);
  const figures = many(80, (i) => `mesure ${i * 7} ms`);
  assert.strictEqual(shorter('node mesure.js', figures), figures);
  const table = many(40, (i) => `src/f${i}.js   120   ${i}   ${i}%`);
  assert.strictEqual(shorter('pytest --cov', table), table);
  assert.strictEqual(shorter('npm test', 'ok 1 - a\nok 2 - b'), 'ok 1 - a\nok 2 - b');
  const wrong = many(30, (i) => `Installing p${i} failed`);
  assert.strictEqual(shorter('pip install x', wrong), wrong);
});

test('Claude Code’s hook: same shape back, a long one given whole once short', () => {
  const run = (response, command = 'npm test') => afterCommand({ tool_input: { command }, tool_response: { stderr: '', interrupted: false, isImage: false, ...response } });
  assert.strictEqual(run({ stdout: 'rien' }), null);
  assert.strictEqual(run({ stdout: 'x', backgroundTaskId: 'b' }), null);
  const file = path.join(tmpDir('brique-tri-'), 'long.txt');
  fs.writeFileSync(file, `${many(3000, (i) => `ok ${i} - le cas ${i}`)}\n# pass 3000`);
  const long = { stdout: 'ok 0', persistedOutputPath: file, persistedOutputSize: fs.statSync(file).size };
  assert.deepStrictEqual(run(long).hookSpecificOutput.updatedToolOutput, { stdout: '[Brique : 3000 tests réussis]\n# pass 3000', stderr: '', interrupted: false, isImage: false });
  assert.strictEqual(run(long, 'cat long.txt'), null);
  assert.strictEqual(run({ ...long, persistedOutputPath: `${file}.absent` }), null);
});
