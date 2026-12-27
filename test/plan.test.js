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

test('les étapes : ce qui les précise, l’ajout, l’ordre, et rien de lu dans un commentaire', () => {
  const { parse, change, note, remove } = require('../src/main/plan-etapes');
  const text = '# Plan\n\n<!-- Une étape :\n- [ ] Exemple\n-->\n\n## Étapes\n\n- [ ] Panier\n  - Fini quand : le total est bon\n  - Fichiers : src/panier, src/total.js\n  - Après : 2\n- [ ] Menu\n';
  const [panier, menu] = parse(text);
  assert.deepStrictEqual([panier.fini, panier.fichiers, panier.plus, menu.n, parse(text).length], ['le total est bon', 'src/panier, src/total.js', ['Après : 2'], 2, 2]);
  const noted = note(text, panier, 'Codex #1', 'fait');
  assert.strictEqual(parse(note(noted, parse(noted)[0], 'Codex #1', 'refait'))[0].note, 'refait');
  assert.strictEqual(parse(noted)[0].fini, 'le total est bon');
  assert.ok(!remove(text, panier).includes('total'));
  const moved = change(text, { quoi: 'deplacer', was: 'Panier', vers: 1 });
  assert.deepStrictEqual(parse(moved).map((s) => [s.text, s.fini]), [['Menu', ''], ['Panier', 'le total est bon']]);
  assert.strictEqual(change(moved, { quoi: 'deplacer', was: 'Panier', vers: 1 }), moved);
  assert.deepStrictEqual(parse(change('# Plan\n', { quoi: 'ajouter', text: '1. Un\n\n- [x] deux', attend: 'rien' })).map((s) => [s.text, s.state, s.attend]), [['Un', 'libre', 'rien'], ['deux', 'libre', 'rien']]);
  assert.throws(() => change(text, { quoi: 'ajouter', text: 'Avis\npanier' }), /déjà dans le plan/);
  assert.throws(() => change(text, { quoi: 'cocher', was: 'Absente' }), /a changé/);
});

test('ce qu’une étape attend : tout ce qui est au-dessus, rien, ou celles qu’elle nomme', () => {
  const { parse, change, before } = require('../src/main/plan-etapes');
  const text = '## Étapes\n- [ ] A\n- [ ] B\n  - Attend : rien\n  - IA : Codex\n- [ ] C\n- [ ] D\n  - Attend : a ; B\n- [ ] E\n  - Attend : Z\n\n## Demandes en plus\n\n- [ ] X\n';
  const waits = (t) => { const steps = parse(t); return steps.slice(0, 5).map((s) => before(steps, s).map((x) => x.text).join('')); };
  assert.deepStrictEqual(waits(text), ['', '', 'AB', 'AB', 'ABCD']); // an unknown name: everything above, never too early
  assert.strictEqual(parse(text)[1].ia, 'Codex');
  const renamed = change(text, { quoi: 'modifier', was: 'B', text: 'Menu', attend: 'rien', ia: 'Codex' });
  assert.strictEqual(parse(renamed)[3].attend, 'a ; Menu');
  assert.deepStrictEqual(waits(renamed), ['', '', 'AMenu', 'AMenu', 'AMenuCD']);
  assert.throws(() => change(text, { quoi: 'modifier', was: 'B', text: 'C' }), /porte déjà ce nom/);
});
