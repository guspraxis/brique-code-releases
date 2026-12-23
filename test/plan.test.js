// « Le jeu » › Plan: what the person typed and what an agent changed in PLAN.md meanwhile both go in
// (src/main/plan-merge.js, projects.savePlan); only lines both changed make the person choose.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { mergePlan } = require('../src/main/plan-merge');
const projects = require('../src/main/projects');
const { tmpDir } = require('./tmp');

const PLAN = '# Plan\n\n- [ ] Base jouable\n- [ ] Boutique\n- [ ] Cadeau du jour\n- [ ] Classement\n';
const edit = (text, from, to) => { assert.ok(text.includes(from), from); return text.replace(from, to); };

test('plan merge: the agent’s ticks and the person’s text both go in when they touch other lines', () => {
  const ticked = edit(PLAN, '- [ ] Base jouable', '- [x] Base jouable');
  // The person rewords the very next step while the agent ticks the one before it.
  const typed = edit(PLAN, '- [ ] Boutique', '- [ ] Boutique avec 3 produits');
  assert.strictEqual(mergePlan(PLAN, typed, ticked), '# Plan\n\n- [x] Base jouable\n- [ ] Boutique avec 3 produits\n- [ ] Cadeau du jour\n- [ ] Classement\n');
  // A step added at the end by the person, a sub-step added by the agent elsewhere, a line removed by the person.
  const agent = edit(ticked, '- [ ] Cadeau du jour\n', '- [ ] Cadeau du jour\n  - [ ] Coffre animé\n');
  const person = edit(`${PLAN}- [ ] Mode nuit\n`, '- [ ] Classement\n', '');
  assert.strictEqual(mergePlan(PLAN, person, agent), '# Plan\n\n- [x] Base jouable\n- [ ] Boutique\n- [ ] Cadeau du jour\n  - [ ] Coffre animé\n- [ ] Mode nuit\n');
  // Nothing changed on one side: the other side as it is.
  assert.strictEqual(mergePlan(PLAN, PLAN, ticked), ticked);
  assert.strictEqual(mergePlan(PLAN, typed, PLAN), typed);
  // The same change on both sides goes in once.
  assert.strictEqual(mergePlan(PLAN, ticked, ticked), ticked);
  const both = edit(ticked, '- [ ] Classement', '- [ ] Classement du serveur');
  assert.strictEqual(mergePlan(PLAN, both, ticked), both);
});

test('plan merge: the same lines changed on both sides, or added at the same place, are for the person to choose', () => {
  const ticked = edit(PLAN, '- [ ] Boutique', '- [x] Boutique');
  const typed = edit(PLAN, '- [ ] Boutique', '- [ ] Boutique avec 3 produits');
  assert.strictEqual(mergePlan(PLAN, typed, ticked), null);
  const removed = edit(PLAN, '- [ ] Boutique\n', '');
  assert.strictEqual(mergePlan(PLAN, removed, ticked), null);
  const mine = `${PLAN}- [ ] Mode nuit\n`;
  const theirs = `${PLAN}- [ ] Pets\n`;
  assert.strictEqual(mergePlan(PLAN, mine, theirs), null);
  // The agent rewrote the whole plan (« Faire le plan par l’IA ») while the person typed in it.
  const rewritten = '# Plan\n\n1. Carte\n2. Monstres\n3. Boss\n';
  assert.strictEqual(mergePlan(PLAN, typed, rewritten), null);

  // The person's answer counts for those lines only: the agent's other ticks stay, and so do the person's other lines.
  const agent = edit(ticked, '- [ ] Base jouable', '- [x] Base jouable');
  const person = edit(typed, '- [ ] Classement', '- [ ] Classement du serveur');
  assert.strictEqual(mergePlan(PLAN, person, agent, { prefer: 'mine' }),
    '# Plan\n\n- [x] Base jouable\n- [ ] Boutique avec 3 produits\n- [ ] Cadeau du jour\n- [ ] Classement du serveur\n');
  assert.strictEqual(mergePlan(PLAN, person, agent, { prefer: 'theirs' }),
    '# Plan\n\n- [x] Base jouable\n- [x] Boutique\n- [ ] Cadeau du jour\n- [ ] Classement du serveur\n');
});

test('plan merge: Windows line ends from an agent never make every line look changed', () => {
  const crlf = (t) => t.replace(/\n/g, '\r\n');
  const base = crlf(PLAN);
  const theirs = crlf(edit(PLAN, '- [ ] Base jouable', '- [x] Base jouable'));
  // The window's text box gives "\n" only.
  const mine = edit(PLAN, '- [ ] Classement', '- [ ] Classement des amis');
  assert.strictEqual(mergePlan(base, mine, theirs), '# Plan\n\n- [x] Base jouable\n- [ ] Boutique\n- [ ] Cadeau du jour\n- [ ] Classement des amis\n');
});

test('plan save: merged and written in one go; a conflict leaves PLAN.md as the agent wrote it', () => {
  const root = tmpDir('brique-plan-');
  const game = projects.create({ name: 'Plan Partage' }, root);
  const file = path.join(game.dir, 'memoire-ia', 'plan.md');
  fs.writeFileSync(file, PLAN);
  // Nothing changed since the window read it: the text as it is.
  const typed = edit(PLAN, '- [ ] Cadeau du jour', '- [ ] Cadeau du jour (coffre)');
  assert.deepStrictEqual(projects.savePlan(game.id, typed, PLAN, null, root), { text: typed });
  assert.strictEqual(fs.readFileSync(file, 'utf8'), typed);

  // An agent ticked a step after the window read the plan: both are in the file.
  const agent = edit(typed, '- [ ] Base jouable', '- [x] Base jouable');
  fs.writeFileSync(file, agent);
  const more = edit(typed, '- [ ] Classement', '- [ ] Classement (top 10)');
  const saved = projects.savePlan(game.id, more, typed, null, root);
  assert.strictEqual(saved.text, edit(agent, '- [ ] Classement', '- [ ] Classement (top 10)'));
  assert.strictEqual(fs.readFileSync(file, 'utf8'), saved.text);

  // Both changed the same line: nothing is written, the person gets the agent's version to choose from.
  const theirs = edit(saved.text, '- [ ] Boutique', '- [x] Boutique');
  fs.writeFileSync(file, theirs);
  const mine = edit(saved.text, '- [ ] Boutique', '- [ ] Boutique de pets');
  assert.deepStrictEqual(projects.savePlan(game.id, mine, saved.text, null, root), { conflict: theirs });
  assert.strictEqual(fs.readFileSync(file, 'utf8'), theirs);
  // « Garder mon texte »: the person's line goes in.
  assert.strictEqual(projects.savePlan(game.id, mine, saved.text, 'mine', root).text, mine);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), mine);
  assert.throws(() => projects.savePlan('pas-un-jeu', 'x', '', null, root), /Projet introuvable/);
});
