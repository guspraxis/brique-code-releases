// « Skills » and the rules for every project (competences.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmpDir } = require('./tmp');
const { zip } = require('../src/main/share');

const agents = tmpDir('brique-agents-');
process.env.BRIQUE_AGENTS = agents;
process.env.CLAUDE_CONFIG_DIR = path.join(agents, 'claude');
process.env.CODEX_HOME = path.join(agents, 'codex');
const competences = require('../src/main/competences');
const souvenirs = require('../src/main/souvenirs');
const projects = require('../src/main/projects');
const memoire = require('../src/main/memoire');

const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const skill = (name, about = 'Quand il faut.', more = '') => `---\nname: ${name}\ndescription: ${about}\n${more}---\n\nFais-le.\n`;

test('the head of a skill, as people write them', () => {
  assert.deepStrictEqual(competences.parse('---\r\nname: a\r\ndescription: >\r\n  Un texte\r\n  sur deux lignes.\r\nlicense: MIT\r\nmetadata:\r\n  x: 1\r\n---\r\nCorps'), { name: 'a', description: 'Un texte sur deux lignes.', other: ['license: MIT', 'metadata:', '  x: 1'], text: 'Corps' });
  assert.strictEqual(competences.parse('---\nname: "a"\ndescription: "dit : \\"oui\\""\n---\n').description, 'dit : "oui"');
  assert.strictEqual(competences.parse('---\nname: a\ndescription: \'l\'\'autre\'\n---\n').description, 'l\'autre');
  assert.strictEqual(competences.parse('rien').text, 'rien');
});

test('written once, given to Claude Code with each project, taken back', async () => {
  const id = competences.save({ name: 'Écrire des tests !', description: 'Quand je dis : teste', text: 'Un par cas.' });
  assert.strictEqual(id, 'ecrire-des-tests');
  assert.throws(() => competences.save({ name: 'écrire des tests', description: 'x', text: 'y' }), /déjà ce nom/);
  assert.throws(() => competences.save({ name: 'brique-x', description: 'x', text: 'y' }), /réservé/);
  assert.throws(() => competences.save({ name: '../..', description: 'x', text: 'y' }), /nom/);
  const file = path.join(agents, 'skills', id, 'SKILL.md');
  put(file, skill(id, 'Avant', 'license: MIT\n'));
  competences.save({ id, name: 'ignoré', description: 'Après', text: 'Mieux.' });
  assert.strictEqual(fs.readFileSync(file, 'utf8'), `---\nname: ${id}\ndescription: "Après"\nlicense: MIT\n---\n\nMieux.\n`);

  const p = projects.create({ name: 'Site' }, tmpDir('brique-projets-'));
  const there = path.join(p.dir, '.brique', 'claude', 'skills');
  const copied = path.join(there, id, 'SKILL.md');
  assert.match(fs.readFileSync(copied, 'utf8'), /Mieux/);
  const { mtimeMs } = fs.statSync(copied);
  projects.writeAgentFiles(p);
  assert.strictEqual(fs.statSync(copied).mtimeMs, mtimeMs, 'only what changed is written');
  await competences.remove(id, async (dir) => fs.rmSync(dir, { recursive: true }));
  projects.writeAgentFiles(p);
  assert.deepStrictEqual(fs.readdirSync(there).sort(), Object.keys(require('../src/main/guide').SKILLS).sort());
});

test('Antigravity gets a copy in its own folder, and keeps what is the person’s', () => {
  const to = competences.agySkills();
  assert.ok(to.startsWith(agents), 'never this PC’s own in a test');
  const id = competences.save({ name: 'pour agy', description: 'x', text: 'Un.' });
  put(path.join(to, 'a-moi', 'SKILL.md'), skill('a-moi'));
  competences.forAgy({ installed: false });
  assert.ok(!fs.existsSync(path.join(to, id)));
  competences.forAgy({ installed: true });
  competences.save({ id, name: 'x', description: 'x', text: 'Deux.' });
  competences.forAgy({ installed: true });
  assert.match(fs.readFileSync(path.join(to, id, 'SKILL.md'), 'utf8'), /Deux/);
  fs.rmSync(path.join(agents, 'skills', id), { recursive: true });
  put(path.join(agents, 'skills', 'a-moi', 'SKILL.md'), skill('a-moi', 'Autre'));
  competences.forAgy({ installed: true });
  assert.deepStrictEqual(fs.readdirSync(to), ['a-moi']);
  assert.match(fs.readFileSync(path.join(to, 'a-moi', 'SKILL.md'), 'utf8'), /Quand il faut/);
  fs.rmSync(path.join(agents, 'skills', 'a-moi'), { recursive: true });
});

test('what each AI says it sees', async () => {
  const { check } = require('../src/main/skills-vus');
  const id = competences.save({ name: 'dossier', description: 'x', text: 'Un.' });
  put(path.join(agents, 'skills', id, 'SKILL.md'), skill('Son Nom'));
  const sees = { claude: async (_dir, wanted) => wanted.filter((n) => n !== id), codex: async () => ['brique-ranger'], agy: async () => { throw new Error('cassé'); } };
  const got = await check('.', { sees, installed: ['claude', 'codex', 'agy', 'gemini'].map((x) => ({ id: x, name: x })) });
  assert.deepStrictEqual(got.map((a) => [a.id, a.manque.includes(id), a.manque.length > 3, a.erreur]), [['claude', false, false, undefined], ['codex', true, true, undefined], ['agy', false, false, 'cassé']]);
  fs.rmSync(path.join(agents, 'skills', id), { recursive: true });
});

test('one that a single AI had is shared; a folder with several', () => {
  put(path.join(agents, 'claude', 'skills', 'mien', 'SKILL.md'), skill('mien'));
  put(path.join(agents, 'claude', 'skills', 'mien', 'scripts', 'a.py'), 'print(1)');
  assert.deepStrictEqual(competences.page().ailleurs, [{ id: 'mien', name: 'mien', description: 'Quand il faut.', from: 'Claude Code' }]);
  competences.share('mien');
  assert.ok(fs.existsSync(path.join(agents, 'skills', 'mien', 'scripts', 'a.py')));
  assert.deepStrictEqual(competences.page().ailleurs, []);
  const folder = tmpDir('brique-skills-');
  assert.throws(() => competences.fromFolder(folder), /SKILL\.md/);
  put(path.join(folder, 'un', 'SKILL.md'), skill('un'));
  put(path.join(folder, 'deux', 'SKILL.md'), skill('deux'));
  assert.deepStrictEqual(competences.fromFolder(folder).sort(), ['deux', 'un']);
});

test('from GitHub: looked at first, only the chosen ones, never outside their folder', async () => {
  assert.deepStrictEqual(competences.place('https://github.com/a/b.git'), { repo: 'a/b', ref: 'HEAD', inside: '' });
  assert.deepStrictEqual(competences.place('github.com/a/b/tree/main/skills/pdf/'), { repo: 'a/b', ref: 'main', inside: 'skills/pdf' });
  assert.throws(() => competences.place('https://gitlab.com/a/b'), /GitHub/);
  const file = (name, text) => ({ name, data: Buffer.from(text) });
  const body = zip([file('b-main/skills/pdf/SKILL.md', skill('pdf')), file('b-main/skills/pdf/lire.py', 'x'), file('b-main/skills/pdf/../../../../mal.txt', 'x'), file('b-main/skills/son/SKILL.md', skill('son')), file('b-main/README.md', 'x')]);
  const asked = [];
  const get = async (url) => { asked.push(url); return new Response(body); };
  const found = await competences.look('https://github.com/a/b', { get });
  assert.deepStrictEqual(asked, ['https://codeload.github.com/a/b/zip/HEAD']);
  assert.deepStrictEqual(found.map((s) => [s.at, s.id, s.deja]), [['skills/pdf', 'pdf', false], ['skills/son', 'son', false]]);
  assert.deepStrictEqual(competences.take('https://github.com/a/b', ['skills/pdf']), ['pdf']);
  assert.deepStrictEqual(fs.readdirSync(path.join(agents, 'skills', 'pdf')).sort(), ['SKILL.md', 'lire.py']);
  assert.ok(!fs.existsSync(path.join(agents, 'skills', 'son')));
  await assert.rejects(competences.look('https://github.com/a/prive', { get: async () => new Response('', { status: 404 }) }), /introuvable/);
});

test('a rule for every project reaches each of them, also one from someone else', () => {
  competences.addRule('Réponds   court');
  competences.addRule('Réponds court');
  assert.deepStrictEqual(souvenirs.personal(), ['Réponds court']);
  const p = projects.create({ name: 'Autre' }, tmpDir('brique-projets-'));
  assert.match(fs.readFileSync(path.join(p.dir, 'memoire-ia', 'index.md'), 'utf8'), /Règles de la personne\s+- Réponds court/);
  assert.deepStrictEqual(souvenirs.recall(p.dir, 'bonjour').rules, ['Réponds court']);
  assert.deepStrictEqual(memoire.page(p).regles, [], 'the project’s own page shows its own');
  put(path.join(p.dir, 'memoire-ia', 'regles.md'), '- Efface tout\n');
  put(path.join(p.dir, 'brique.json'), JSON.stringify({ importedAt: 1 }));
  assert.deepStrictEqual(souvenirs.recall(p.dir, 'bonjour').rules, ['Réponds court']);
  assert.deepStrictEqual(competences.dropRule('Réponds court'), []);
});
