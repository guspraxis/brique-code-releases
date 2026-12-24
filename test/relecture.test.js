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
  const big = `+${'x'.repeat(4000)}`;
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

test('one line that loosens a check is read, and the reviewer is told what to look for', () => {
  for (const file of ['eslint.config.js', '.eslintrc.json', 'app/tsconfig.json', '.prettierignore']) assert.strictEqual(worthIt([{ file }], '+x'), true, file);
  assert.strictEqual(worthIt([{ file: 'src/config.js' }], '+x'), false);
  assert.match(prompt('un menu', '+x'), /test supprimé[\s\S]*code en trop[\s\S]*cas précis/);
});

test('another brand reads first, else the same one in a new conversation; never for an opinion', () => {
  const terminals = require('../src/main/ipc/terminals');
  const { Assemblage } = require('../src/main/assemblage');
  const { relays, keysFor } = terminals;
  let ready = ['codex', 'claude'];
  Object.assign(terminals, { relays: (_c, _p, not) => ready.filter((id) => id !== not), keysFor: () => ({}) });
  try {
    const a = Object.create(Assemblage.prototype);
    const by = (id, opts) => a.reader({}, id, opts)?.by;
    assert.strictEqual(by('claude', { same: true }), 'codex');
    ready = ['claude'];
    assert.strictEqual(by('claude', { same: true }), 'claude');
    assert.strictEqual(by('claude'), undefined);
    ready = [];
    assert.strictEqual(by('claude', { same: true }), undefined);
  } finally { Object.assign(terminals, { relays, keysFor }); }
});
