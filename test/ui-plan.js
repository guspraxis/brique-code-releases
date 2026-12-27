// UI test: « Le projet » › Plan while an agent writes PLAN.md too (the test writes it, as an agent ticking its steps would).
// What the person types is never thrown away: the agent's ticks go in with it, the box follows the plan while nothing is
// typed, the same line changed by both asks which one to keep (for that line only), and a text left unsaved when the
// tab is left is offered back on the next visit.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const box = () => document.querySelector('.plan-editor');
  const bar = () => { const el = document.querySelector('.plan-bar'); return el && !el.hidden ? el.textContent : ''; };
  const press = async (re) => {
    const find = () => [...document.querySelectorAll('.plan-bar button')].find((x) => re.test(x.textContent));
    if (await until(find)) find().click(); else errors.push(`no button ${re} (bar: ${bar()})`);
  };
  const saidSaved = () => document.querySelector('.plan-saved')?.textContent === 'Enregistré';
  // The person types: the whole text at once, as the box gives it.
  const type = (text) => { box().value = text; box().dispatchEvent(new Event('input')); };
  const edit = (text, from, to) => { if (!text.includes(from)) errors.push(`no « ${from} » in ${JSON.stringify(text)}`); return text.replace(from, to); };

  const project = await window.brique.projects.create({ name: `Plan Partage ${Date.now()}` });
  const file = () => window.brique.projects.getPlan(project.id);
  const agentWrites = (text) => window.brique.projects.getPlan(project.id).then((now) => window.brique.projects.savePlan(project.id, text, now));
  const PLAN = '# Plan\n\n- [ ] Base jouable\n- [ ] Boutique\n- [ ] Cadeau du jour\n- [ ] Classement\n';
  await agentWrites(PLAN);
  await b.openProject(project, { tab: 'swarm' });
  b.update({ tab: 'game' });
  check(await until(() => document.querySelectorAll('.step').length === 4), 'the four steps');
  const asText = () => document.querySelector('.plan-as-text').click();
  asText();
  check(await until(() => box() && !box().disabled && box().value === PLAN), `plan loaded: ${JSON.stringify(box()?.value)}`);

  // 1. The person rewords a step; meanwhile an agent ticks the one above it: both are kept, in the file and the box.
  const typed = edit(PLAN, '- [ ] Boutique', '- [ ] Boutique avec 3 produits');
  type(typed);
  await agentWrites(edit(PLAN, '- [ ] Base jouable', '- [x] Base jouable'));
  const merged = edit(typed, '- [ ] Base jouable', '- [x] Base jouable');
  check(await until(async () => (await file()) === merged), `merged in the file: ${JSON.stringify(await file())}`);
  check(await until(() => box().value === merged && saidSaved()), `merged in the box: ${JSON.stringify(box().value)}`);
  check(!bar(), `no question when the lines differ: ${bar()}`);

  // 2. Nothing typed: the box follows what the agent ticks.
  const ticked = edit(merged, '- [ ] Cadeau du jour', '- [x] Cadeau du jour');
  await agentWrites(ticked);
  check(await until(() => box().value === ticked, 12000), `box follows the plan: ${JSON.stringify(box().value)}`);

  // 3. The same line changed by both: the person's text stays in the box and the file keeps the agent's until the
  // person chooses. « Garder mon texte »: that line is the person's.
  const mine = edit(ticked, '- [ ] Classement', '- [ ] Classement du serveur');
  type(mine);
  const theirs = edit(ticked, '- [ ] Classement', '- [x] Classement');
  await agentWrites(theirs);
  check(await until(() => /mêmes lignes/.test(bar())), `asks which to keep: ${bar()}`);
  check(box().value === mine, 'the typed text is still in the box');
  check((await file()) === theirs, 'nothing written over the agent before the answer');
  check(!/PLAN\.md/.test(bar()), `plain words: ${bar()}`);
  await press(/Garder mon texte/);
  check(await until(async () => (await file()) === mine), `kept the person's line: ${JSON.stringify(await file())}`);
  check(await until(() => !bar() && saidSaved()), `question closed: ${bar()}`);

  // 4. « Prendre la version de l’IA » takes the agent's line, and keeps the person's other changes.
  const mine2 = edit(edit(mine, '- [ ] Boutique avec 3 produits', '- [ ] Boutique de pets'), '# Plan', '# Plan du jeu');
  type(mine2);
  const theirs2 = edit(mine, '- [ ] Boutique avec 3 produits', '- [x] Boutique avec 3 produits');
  await agentWrites(theirs2);
  check(await until(() => /mêmes lignes/.test(bar())), `asks again: ${bar()}`);
  await press(/Prendre la version de l’IA/);
  const both = edit(theirs2, '# Plan', '# Plan du jeu');
  check(await until(async () => (await file()) === both && box().value === both), `the agent's line, the person's title: ${JSON.stringify(box().value)}`);

  // 5. A conflict, then the person leaves the tab: on the next visit the text is offered back, merged again.
  const mine3 = edit(both, '- [ ] Classement du serveur', '- [ ] Classement des amis');
  type(mine3);
  const theirs3 = edit(both, '- [ ] Classement du serveur', '- [ ] Classement mondial');
  await agentWrites(theirs3);
  check(await until(() => /mêmes lignes/.test(bar())), `asks before the tab is left: ${bar()}`);
  b.update({ tab: 'history' });
  await wait(300);
  b.update({ tab: 'game' });
  check(await until(() => box() && !box().disabled && box().value === theirs3), 'the plan as the agent left it');
  check(await until(() => /n’a pas été enregistré/.test(bar())), `offers the text back: ${bar()}`);
  await press(/Remettre mon texte/);
  check(await until(() => box().value === mine3), 'the text is back in the box');
  check(await until(() => /mêmes lignes/.test(bar())), `still the same line: asks: ${bar()}`);
  await press(/Garder mon texte/);
  check(await until(async () => (await file()) === mine3), `kept after coming back: ${JSON.stringify(await file())}`);
  // Answered: nothing offered on the next visit.
  b.update({ tab: 'history' });
  await wait(300);
  b.update({ tab: 'game' });
  check(await until(() => box() && !box().disabled && box().value === mine3), 'saved plan shown');
  await wait(500);
  check(!bar(), `nothing left to offer: ${bar()}`);

  // 6. The steps: ticked, added, changed, moved, removed, without the text.
  await agentWrites('# Plan\n\n## Étapes\n\n- [x] Base (Codex #1)\n- [ ] Panier\n  - Fini quand : le total est bon\n- [ ] Menu\n');
  const step = (name) => [...document.querySelectorAll('.step')].find((x) => x.querySelector('.step-title').textContent === name);
  const menu = (name, label) => [...step(name).querySelectorAll('[role=menuitem]')].find((x) => x.textContent === label).click();
  check(await until(() => step('Menu') && document.querySelector('.plan-count').textContent === '1 sur 3 finie'), `steps: ${document.querySelector('.plan-count').textContent}`);
  check(/Fini quand.*le total est bon/.test(step('Panier').textContent) && !document.querySelector('.plan-precise').hidden, 'what makes a step clear');
  menu('Menu', 'Monter');
  check(await until(async () => (await file()).indexOf('Menu') < (await file()).indexOf('Panier')), 'moved');
  await until(() => step('Menu').nextElementSibling === step('Panier'));
  step('Menu').querySelector('.step-box').click();
  check(await until(async () => (await file()).includes('- [x] Menu')), 'ticked');
  await until(() => step('Menu').classList.contains('faite'));
  menu('Panier', 'Modifier');
  document.querySelector('.task-list .step-text').value = 'Panier et paiement';
  document.querySelector('.task-list .step-save').click();
  check(await until(async () => /- \[ \] Panier et paiement\n {2}- Fini quand : le total est bon/.test(await file())), `changed: ${await file()}`);
  document.querySelector('.step-new .step-text').value = 'Avis';
  document.querySelector('.step-new .step-fini').value = 'un avis s’affiche';
  document.querySelector('.step-new .step-save').click();
  check(await until(async () => (await file()).endsWith('- [ ] Avis\n  - Fini quand : un avis s’affiche\n')), `added: ${await file()}`);
  await until(() => step('Avis'));
  menu('Avis', 'Enlever');
  check(await until(async () => !(await file()).includes('avis')), 'removed with what is under it');
  return { ok: errors.length === 0, errors };
})();
