const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const m = require('../src/main/modeles');

const none = () => ({ modele: null, effort: null });

test('the account decides until the person chooses, in the real options of each AI', () => {
  const args = (id, r, more) => m.args(id, r, { own: none, takes: () => true, ...more });
  for (const id of ['claude', 'codex', 'agy', 'gemini', 'opencode']) assert.deepStrictEqual(args(id, null), []);
  assert.deepStrictEqual(args('claude', { modele: 'opus', effort: 'high' }), ['--model', 'opus', '--effort', 'high']);
  assert.deepStrictEqual(args('codex', { modele: 'gpt-x', effort: 'xhigh' }), ['-c', 'model="gpt-x"', '-c', 'model_reasoning_effort="xhigh"']);
  assert.deepStrictEqual(args('agy', { modele: 'gemini-pro', effort: 'low' }, { takes: (o) => o === '--model' }), ['--model', 'gemini-pro']);
  assert.deepStrictEqual(args('gemini', { modele: 'pro', effort: 'high' }), ['-m', 'pro']);
  // Nothing that could be read as another option.
  assert.deepStrictEqual(m.clean({ modele: '--yolo', effort: 'high; rm' }), { modele: null, effort: null });
  assert.strictEqual(m.clean({ modele: 'sonnet[1m]' }).modele, 'sonnet[1m]');
});

test('Claude Code: the choice made in its own settings, and back to it', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'brique-modeles-'));
  const had = process.env.CLAUDE_CONFIG_DIR;
  delete process.env.CLAUDE_CONFIG_DIR;
  try {
    assert.deepStrictEqual(m.claudeOwn(home), none());
    fs.mkdirSync(path.join(home, '.claude'));
    fs.writeFileSync(path.join(home, '.claude', 'settings.json'), '{"model":"sonnet","effortLevel":"high"}');
    const own = () => m.claudeOwn(home);
    assert.deepStrictEqual(m.args('claude', null, { own }), ['--model', 'sonnet', '--effort', 'high']);
    assert.deepStrictEqual(m.args('claude', { modele: 'opus' }, { own }), ['--model', 'opus', '--effort', 'high']);
  } finally { if (had) process.env.CLAUDE_CONFIG_DIR = had; fs.rmSync(home, { recursive: true, force: true }); }
  assert.deepStrictEqual(m.args('claude', null, { own: none, changed: true }), ['--model', 'default']);
});

test('a choice is kept for each AI, and a helper works one step below', () => {
  const prefs = new Map([['mode', 'fond']]);
  assert.deepStrictEqual(m.chosen(prefs, 'claude'), none());
  m.choose(prefs, 'claude', { modele: 'opus' });
  m.choose(prefs, 'codex', { effort: 'high' });
  assert.strictEqual(m.chosen(prefs, 'claude').modele, 'opus');
  assert.deepStrictEqual([null, 'low', 'medium', 'max', 'ultra'].map((effort) => m.helper({ effort }).effort), [null, 'low', 'low', 'xhigh', 'high']);
});

test('the lists, as each program gives them', () => {
  const claude = m.fromClaude([{ value: 'default', resolvedModel: 'claude-opus-9-1' }, { value: 'opus', resolvedModel: 'claude-opus-9-1', supportedEffortLevels: ['low', 'max'] }, { value: 'haiku', resolvedModel: 'h', displayName: 'Haiku', supportsEffort: false }]);
  assert.deepStrictEqual(claude.modeles.map((x) => [x.id, x.nom, x.defaut, x.efforts]), [['opus', 'Opus 9.1', true, ['low', 'max']], ['haiku', 'Haiku', false, []]]);
  const codex = m.fromCodex([{ id: 'a', model: 'a', displayName: 'A', isDefault: true, supportedReasoningEfforts: [{ reasoningEffort: 'low' }] }, { id: 'b', hidden: true }], { model: 'a', model_reasoning_effort: 'low' });
  assert.deepStrictEqual([codex.modeles.length, codex.modeles[0].efforts, codex.compte], [1, ['low'], { modele: 'a', effort: 'low' }]);
  const acp = m.fromAcp({ configOptions: [{ category: 'model', currentValue: 'x', options: [{ name: 'Groupe', options: [{ value: 'x', name: 'X' }] }] }, { category: 'thought_level', currentValue: 'low', options: [{ value: 'low' }, { value: 'high' }] }] });
  assert.deepStrictEqual([acp.modeles[0].nom, acp.efforts, acp.modele, acp.effort], ['X', ['low', 'high'], 'x', 'low']);
  assert.strictEqual(m.fromAcp({ models: { currentModelId: 'y', availableModels: [{ modelId: 'y', name: 'Y' }] } }).modeles[0].id, 'y');
  assert.strictEqual(m.fromAcp({}), null);
  assert.deepStrictEqual(m.fromLines('Available models:\n* gemini-3-pro   Gemini 3 Pro\n\x1b[1mopencode/x-free\x1b[0m\nDone.').map((x) => x.id), ['gemini-3-pro', 'opencode/x-free']);
});

test('a list is asked once, kept, and its open channel wins over bare names', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brique-modeles-'));
  try {
    let asked = 0;
    const file = path.join(dir, 'modeles.json');
    const ask = { agy: async () => { asked += 1; return { modeles: m.fromLines('gemini-pro'), compte: none() }; }, claude: async () => { throw new Error('vieux'); } };
    const all = new m.Modeles({ file, ask });
    assert.strictEqual(all.list('agy').modeles.length, 0);
    all.list('agy');
    await all.refresh('agy');
    assert.strictEqual(asked, 1);
    assert.strictEqual(new m.Modeles({ file, ask }).list('agy').modeles[0].id, 'gemini-pro');
    all.told('agy', { modeles: [{ id: 'z', nom: 'Z' }], efforts: ['low'] });
    await all.refresh('agy');
    assert.strictEqual(all.list('agy').modeles[0].id, 'z');
    await all.refresh('claude');
    assert.ok(all.list('claude').modeles.some((x) => x.id === 'opus'), 'an old Claude Code still has its usual names');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('skills: well formed, short, where each AI reads them, and never over the person’s', () => {
  const { SKILLS, agentGuide } = require('../src/main/guide');
  const projects = require('../src/main/projects');
  for (const [name, text] of Object.entries(SKILLS)) {
    assert.match(name, /^brique-[a-z]+$/);
    assert.match(text, new RegExp(`^---\nname: ${name}\ndescription: [^:\n]{30,200}\n---\n`));
    assert.ok(agentGuide({ name: 'Essai' }).includes(name), 'Codex shows the names only: the guide says when');
    assert.ok(text.trim().split('\n').length <= 40, name);
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brique-skills-'));
  try {
    const p = projects.create({ name: 'Essai' }, root);
    const [first] = Object.keys(SKILLS);
    for (const folder of ['.brique/claude', '.agents']) assert.strictEqual(fs.readFileSync(path.join(p.dir, folder, 'skills', first, 'SKILL.md'), 'utf8'), SKILLS[first]);
    const own = path.join(root, '..', `${path.basename(root)}-perso`);
    fs.mkdirSync(path.join(own, '.agents', 'skills', first), { recursive: true });
    fs.writeFileSync(path.join(own, '.agents', 'skills', first, 'SKILL.md'), 'à moi');
    const opened = projects.openFolder(own, root);
    assert.strictEqual(fs.readFileSync(path.join(own, '.agents', 'skills', first, 'SKILL.md'), 'utf8'), 'à moi');
    assert.ok(opened.made.includes('.agents/rules/brique.md') && !opened.made.includes(`.agents/skills/${first}/SKILL.md`));
    assert.ok(!fs.existsSync(path.join(own, '.claude')));
    fs.rmSync(own, { recursive: true, force: true });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
