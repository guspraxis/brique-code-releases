const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { ask, prompt, verdict, worthIt } = require('../src/main/relecture');

test('what a reviewer says', () => {
  assert.strictEqual(verdict('OK.\n'), '');
  assert.strictEqual(verdict('**OK**'), '');
  assert.strictEqual(verdict(''), null);
  assert.match(verdict('src/a.js : bug'), /bug/);
});

test('small changes and lock files are not worth a review', () => {
  const big = `+${'x'.repeat(500)}`;
  assert.strictEqual(worthIt([{ file: 'src/a.js' }], big), true);
  assert.strictEqual(worthIt([{ file: 'src/a.js' }], '+petit'), false);
  assert.strictEqual(worthIt([{ file: 'package-lock.json' }, { file: 'README.md' }], big), false);
});

test('the review runs with the changes, and a failure says nothing', async () => {
  process.env.BRIQUE_FAKE_AGENT = path.join(__dirname, 'fake-agent.js');
  assert.match(await ask('codex', __dirname, prompt('un menu', '+BUG')), /BUG/);
  assert.strictEqual(await ask('codex', __dirname, prompt('un menu', '+bien')), '');
  process.env.BRIQUE_FAKE_AGENT = path.join(__dirname, 'absent.js');
  assert.strictEqual(await ask('codex', __dirname, 'x'), null);
  delete process.env.BRIQUE_FAKE_AGENT;
});
