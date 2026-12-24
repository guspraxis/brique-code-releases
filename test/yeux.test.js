// The tool « apercu »: which place an AI tests, what it is answered, and what the conversation keeps of it.
const { test } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { McpBridge } = require('../src/main/mcp-bridge');
const { Yeux, Page } = require('../src/main/yeux');
const { tmpDir } = require('./tmp');

const project = { id: 'site', name: 'Site', dir: '/p/site' };

test('an AI in its own copy tests its copy, the others the project', async () => {
  const asked = [];
  const bridge = new McpBridge({
    projects: { get: () => project, untrustedImport: (p) => p.shared }, file: path.join(tmpDir('brique-yeux-'), 'pont.json'),
    agentDir: (_p, tag) => (tag === 'codex-2' ? '/copies/1' : null), terminalOf: (_p, tag) => `t-${tag}`,
    yeux: { use: async (place, args, who) => { asked.push([place, who]); return { text: 'Page /', jpeg: Buffer.from('x'), failed: Boolean(args.bad) }; } },
  });
  const answer = await bridge.call('apercu', { jeu: 'site', agent: 'codex-2', args: {} });
  await bridge.call('apercu', { jeu: 'site', agent: 'claude-1', args: { bad: 1 } });
  assert.deepStrictEqual(asked, [[{ id: 'site/codex-2', dir: '/copies/1', projectId: 'site' }, 't-codex-2'], [{ id: 'site', dir: '/p/site', projectId: 'site' }, 't-claude-1']]);
  assert.deepStrictEqual(answer.content[1], { type: 'image', data: 'eA==', mimeType: 'image/jpeg' });
  project.shared = true;
  await assert.rejects(bridge.call('apercu', { jeu: 'site', args: {} }), /autre personne/);
  project.shared = false;
});

test('a program without a page: what it says, and nothing left when its AI goes', async () => {
  const stopped = [];
  let on = false;
  const apercu = {
    state: () => (on ? { on: false, code: 1, command: 'npm run dev', output: 'Error: panne' } : { on: false, output: '' }),
    start: async () => { on = true; }, stop: (id) => stopped.push(id),
  };
  const yeux = new Yeux({ apercu, dir: tmpDir('brique-photos-') });
  const res = await yeux.use({ id: 'site/claude-1', dir: '/x', projectId: 'site' }, {}, 't');
  assert.ok(res.failed);
  assert.match(res.text, /code 1[\s\S]*Error: panne/);
  yeux.leave('site/claude-1');
  assert.deepStrictEqual(stopped, ['site/claude-1']);
  await assert.rejects(yeux.use({ id: 'a', projectId: 'a' }, { etapes: Array(30).fill({ action: 'attendre' }) }), /20 au plus/);
});

test('photos: the last ones only, by their name only', () => {
  const dir = tmpDir('brique-photos-');
  const yeux = new Yeux({ apercu: {}, dir });
  let name;
  for (let i = 0; i < 90; i++) name = yeux.keep(Buffer.from('x'));
  assert.strictEqual(fs.readdirSync(dir).length, 80);
  assert.match(yeux.photo(name), /^data:image\/jpeg;base64,/);
  assert.strictEqual(yeux.photo('../../secret'), null);
});

test('steps: another site refused, an unknown key said', async () => {
  const page = new Page(async () => ({ result: {} }));
  const went = [];
  const at = { own: 'http://localhost:3000/', go: async (u) => went.push(u) };
  await page.step({ action: 'aller', quoi: '/panier' }, at);
  assert.deepStrictEqual(went, ['http://localhost:3000/panier']);
  await assert.rejects(page.step({ action: 'aller', quoi: 'https://autre.fr/' }, at), /ce site/);
  await assert.rejects(page.step({ action: 'touche', quoi: 'Bidule' }, at), /inconnue/);
  await page.step({ action: 'touche', quoi: 'Entrée' }, at);
});
