const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { modeArgs, helperMode, chosenMode, MODES } = require('../src/main/modes');

const yes = { takesEffort: () => true };

test('each mode in the real options of each AI, and no version of a model', () => {
  assert.deepStrictEqual(modeArgs('claude', 'normal'), []);
  assert.match(modeArgs('claude', 'fond').join(' '), /--model opus --effort/);
  assert.match(modeArgs('codex', 'eco').join(' '), /model_reasoning_effort="low"/);
  assert.match(modeArgs('codex', 'normal').join(' '), /model_reasoning_effort="medium"/);
  assert.deepStrictEqual(modeArgs('agy', 'fond', yes), ['--effort', 'high']);
  assert.deepStrictEqual(modeArgs('opencode', 'fond'), []);
  assert.deepStrictEqual(modeArgs('codex', 'n’importe quoi'), modeArgs('codex', 'normal'));
  for (const id of ['claude', 'codex', 'agy', 'gemini']) for (const m of MODES) assert.doesNotMatch(modeArgs(id, m, yes).join(' '), /\d/);
});

test('back to Normal, Claude leaves the model its conversation had', () => {
  assert.deepStrictEqual(modeArgs('claude', 'normal', { changed: true }), ['--model', 'default']);
  assert.strictEqual(modeArgs('claude', 'fond', { changed: true }).filter((a) => a === '--model').length, 1);
});

test('an Antigravity without --effort still starts', () => {
  assert.deepStrictEqual(modeArgs('agy', 'eco', { takesEffort: () => false }), []);
  assert.deepStrictEqual(modeArgs('agy', 'normal', { takesEffort: () => { throw new Error('asked for nothing'); } }), []);
});

test('the older model and thinking settings are not read any more', () => {
  const prefs = new Map([['claudeModel', 'opus'], ['claudeEffort', 'high'], ['codexEffort', 'high']]);
  assert.strictEqual(chosenMode(prefs), 'normal');
  assert.strictEqual(chosenMode(prefs.set('mode', 'eco')), 'eco');
  assert.deepStrictEqual(MODES.map(helperMode), ['eco', 'eco', 'normal']);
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
