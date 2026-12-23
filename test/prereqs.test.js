const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const prereqs = require('../src/main/prereqs');
const agents = require('../src/main/agents');

test('first-launch guide: what each agent needs, how Claude Code is installed and checked', () => {
  const byId = Object.fromEntries(agents.catalog().map((a) => [a.id, a]));
  assert.deepEqual(byId.claude.needs, ['git']);
  for (const id of ['codex', 'gemini', 'opencode']) assert.deepEqual(byId[id].needs, ['node']);
  const claude = agents.byId('claude');
  assert.match(claude.install[1].join(' '), /claude\.ai\/install\.ps1/, 'Anthropic’s installer, no npm');
  assert.deepEqual(claude.login[1], ['auth', 'login']);
  assert.equal(claude.status[2]('{\n  "loggedIn": true,\n  "authMethod": "claude.ai"\n}').ok, true);
  assert.equal(claude.status[2]('{ "loggedIn": false }').ok, false);
});

test('first-launch guide: prerequisites through winget, fake state for UI tests', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'brique-prereqs-')), 'state.json');
  fs.writeFileSync(file, JSON.stringify({ prereqs: ['git'], logins: ['codex'] }));
  process.env.BRIQUE_FAKE_SETUP = file;
  try {
    const s = prereqs.status();
    assert.equal(s.git.installed, true);
    assert.equal(s.node.installed, false);
    assert.equal(s.winget, true);
    assert.match(prereqs.installCommand('node').args.join(' '), /fake-helper\.js prereq node/);
    assert.deepEqual(prereqs.fakeState().logins, ['codex']);
  } finally { delete process.env.BRIQUE_FAKE_SETUP; }
  const real = prereqs.installCommand('node');
  if (real) assert.deepEqual(real.args.slice(0, 4), ['install', '-e', '--id', 'OpenJS.NodeJS.LTS']);
  assert.equal(prereqs.installCommand('nope'), null);
});
