// « Ça marche pas ? » (diagnostic.js): each check, and what Brique repairs by itself.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { run } = require('../src/main/diagnostic');
const { tmpDir } = require('./tmp');

const agents = (signed) => ({ catalog: () => [{ id: 'claude', name: 'Claude Code', installed: true }], loginStatus: async () => signed });
const setup = (dir, more) => ({
  agents: agents(true), projects: { get: (id) => (id === 'p1' ? { id, name: 'Mon projet', dir } : null) }, projectsRoot: dir,
  statfs: async () => ({ bavail: 50 * 1024 ** 2, bsize: 4096 }), isOnline: () => true, ...more,
});
const states = (r) => Object.fromEntries(r.checks.map((c) => [c.id, c.state]));

test('diagnostic: all fine, nothing repaired', async () => {
  const dir = tmpDir();
  for (const f of ['guides/equipe.md', 'hooks/brique-hook.js', 'hooks/package.json', 'mcp/brique-mcp.js', 'mcp/package.json']) {
    fs.mkdirSync(path.dirname(path.join(dir, '.brique', f)), { recursive: true });
    fs.writeFileSync(path.join(dir, '.brique', f), 'x');
  }
  const r = await run('p1', setup(dir, { writeOwnFiles: () => assert.fail('nothing to write') }));
  assert.equal(r.summary, 'Tout marche.');
  assert.deepStrictEqual(states(r), { agents: 'ok', internet: 'ok', disque: 'ok', dossier: 'ok' });
  assert.deepStrictEqual(r.repaired, []);
});

test('diagnostic: signed out, offline, disk full; the missing files are written again', async () => {
  const dir = tmpDir();
  let written = null;
  const r = await run('p1', setup(dir, {
    agents: agents(false), isOnline: () => false, statfs: async () => ({ bavail: 100, bsize: 4096 }), writeOwnFiles: (d) => { written = d; },
  }));
  assert.ok(written, 'files written again');
  assert.equal(r.repaired.length, 1);
  const s = states(r);
  assert.deepStrictEqual([s.agents, s.internet, s.disque], ['bad', 'bad', 'bad']);
  assert.match(r.checks.find((c) => c.id === 'agents').detail, /pas connecté/);
});
