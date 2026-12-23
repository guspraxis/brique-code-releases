const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const projects = require('../src/main/projects');

test('Brique’s scripts run in a project whose package.json says "type": "module"', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brique-esm-'));
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), '{ "type": "module" }');
    projects.rewriteOwnFiles(dir);
    for (const file of ['hooks/brique-hook.js', 'mcp/brique-mcp.js']) {
      const run = spawnSync(process.execPath, [path.join(dir, '.brique', file)], { cwd: dir, input: '{}\n', encoding: 'utf8', timeout: 20000 });
      assert.doesNotMatch(run.stderr, /Error/, file);
      assert.strictEqual(run.status, 0, file);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
