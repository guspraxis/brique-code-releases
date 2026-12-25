const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmpDir } = require('./tmp');
const { rejoin } = require('../src/main/conversations');
const { claudeFolder } = require('../src/main/task-log');

const ID = '11111111-2222-4333-8444-555555555555';
function setup() {
  const home = tmpDir('brique-conversations-');
  const copies = path.join(home, 'espaces', 'oi');
  const project = { id: 'oi', name: 'oi', dir: path.join(home, 'oi') };
  const folder = (dir) => path.join(home, '.claude', 'projects', claudeFolder(dir));
  const put = (n, id, lines) => {
    const file = path.join(folder(path.join(copies, String(n))), `${id}.jsonl`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, lines.map((l) => `${JSON.stringify(l)}\n`).join(''));
    fs.utimesSync(file, new Date(1e12), new Date(1e12));
    return file;
  };
  return { home, copies, project, folder, put };
}

test('the conversations of the copies that are gone join the project’s', () => {
  const { home, copies, project, folder, put } = setup();
  const cwd = path.join(copies, '1');
  const old = put(1, ID, [{ type: 'custom-title', customTitle: 'oi', sessionId: ID }, { type: 'custom-title', customTitle: 'Le menu', sessionId: ID },
    { type: 'user', cwd, message: { content: `ouvre ${path.join(cwd, 'a.js')} \u2028 et ${path.join(copies, '12', 'b.js')}` } }]);
  const aide = path.join(path.dirname(old), ID, 'subagents', 'agent-1.jsonl');
  fs.mkdirSync(path.dirname(aide), { recursive: true });
  fs.writeFileSync(aide, `${JSON.stringify({ cwd })}\n`);
  const used = put(2, ID.replace('1', '2'), [{ type: 'user' }]);
  const others = path.join(folder(path.join(home, 'espaces', 'oi-1', '3')), 'x.jsonl');
  fs.mkdirSync(path.dirname(others), { recursive: true });
  fs.writeFileSync(others, '{}\n');

  rejoin(project, copies, { keep: [2], home });
  const now = path.join(folder(project.dir), `${ID}.jsonl`);
  const lines = fs.readFileSync(now, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepStrictEqual(lines[0].customTitle, 'Le menu');
  assert.deepStrictEqual(lines[1], { type: 'user', cwd: project.dir, message: { content: `ouvre ${path.join(project.dir, 'a.js')} \u2028 et ${path.join(copies, '12', 'b.js')}` } });
  assert.strictEqual(fs.statSync(now).mtimeMs, 1e12);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(folder(project.dir), ID, 'subagents', 'agent-1.jsonl'), 'utf8')).cwd, project.dir);
  assert.ok(!fs.existsSync(path.dirname(old)));
  assert.ok(fs.existsSync(used), 'a copy still in use');
  assert.ok(fs.existsSync(others), 'another project');
});

test('a conversation already there is never replaced', () => {
  const { home, copies, project, folder, put } = setup();
  const file = put(1, ID, [{ a: 1 }]);
  fs.mkdirSync(folder(project.dir), { recursive: true });
  fs.writeFileSync(path.join(folder(project.dir), `${ID}.jsonl`), 'la');
  rejoin(project, copies, { home });
  assert.ok(fs.existsSync(file));
  assert.strictEqual(fs.readFileSync(path.join(folder(project.dir), `${ID}.jsonl`), 'utf8'), 'la');
});
