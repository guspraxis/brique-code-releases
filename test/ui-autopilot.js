// UI test: a mission of Autopilot goes to its end, and says when it waits for the person. Then the project's brain.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const button = (text, root = document) => [...root.querySelectorAll('button')].find((x) => x.textContent.trim() === text);
  const panel = () => document.querySelector('section.pilot')?.textContent || '';
  const step = (name) => [...document.querySelectorAll('.step')].find((x) => x.querySelector('.step-title').textContent.startsWith(name));
  const seen = () => [...document.querySelectorAll('.step')].map((x) => `${x.className} ${x.textContent}`).join(' | ');
  const add = (text, fini = '', attend = '') => window.brique.projects.step(project.id, { quoi: 'ajouter', text, fini, attend });
  const launch = async () => {
    await until(() => document.querySelector('.pilot-launch') && !document.querySelector('.pilot-launch').hidden);
    document.querySelector('.pilot-launch').click();
    check(await until(() => document.querySelector('.pilot-go')), 'asked before it starts');
  };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent');

  const project = await window.brique.projects.create({ name: 'Mission' });
  await add('FICHIER src/a.js un', '`node -e "require(\'fs\').accessSync(\'src/a.js\')"`');
  await add('VERIFIER la page\nREGARDER le style');
  await b.openProject(project);
  b.update({ tab: 'game' });
  await launch();
  check(document.querySelector('.modal').textContent.includes('3 étapes'), 'says how many');
  check(!agents().length, 'no AI before the click');
  document.querySelector('.pilot-go').click();
  check(await until(() => agents().some((s) => s.meta.espace && s.meta.droits === 'auto')), 'in its copy, in Auto');
  check(await until(() => /Autopilot \d\/3/.test(document.querySelector('.hud-pilot')?.textContent)), 'at the bottom too');
  check(await until(() => panel().includes('T’attend') && panel().includes('2/3'), 90000), `the check ends by itself, then it waits: ${panel()} ${seen()}`);
  check(await until(() => step('REGARDER')?.querySelector('.step-review')), `to look at: ${seen()}`);
  button('C’est bon', step('REGARDER'))?.click();
  check(await until(() => panel().includes('Terminé · 3/3')), `over: ${panel()}`);
  check((await window.brique.projects.steps(project.id)).every((x) => x.state === 'faite'), `ticked in the plan: ${await window.brique.projects.getPlan(project.id)}`);

  check((await window.brique.history.list(project.id)).some((e) => /Déjà fait avant toi[\s\S]*src\/a\.js/.test(e.request)), 'a step knows what the one before did');
  const made = (await window.brique.taches.list(project.id)).list[0].files;
  await until(() => step('FICHIER src/a.js'));
  check(made.includes('src/a.js') && step('FICHIER src/a.js').textContent.includes(`${made.length} fichier`), `its files (${made}): ${seen()}`);

  // A criterion: the AI is asked once more, and its work waits for the person when it is still not met. A step whose AI
  // stopped half-way goes on in its copy.
  for (let i = 0; i < 7; i++) await add(`Petit ${i}`);
  await add('FICHIER src/b.js deux', 'b existe');
  await add('TOMBER');
  await add('FICHIER src/c.js trois', 'impossible');
  await until(() => step('FICHIER src/c.js'));
  await launch();
  check(document.querySelector('.modal .many'), 'says when a plan is cut in too many steps');
  document.querySelector('.modal .icon-btn').click();
  for (let i = 0; i < 7; i++) await window.brique.projects.step(project.id, { quoi: 'enlever', was: `Petit ${i}` });
  await until(() => !step('Petit'));
  await launch();
  document.querySelector('.pilot-go').click();
  check(await until(() => panel().includes('En pause · 1/3'), 60000), `paused when its AI stops: ${panel()}`);
  button('Reprendre')?.click();
  check(await until(() => panel().includes('2/3'), 60000), `the step goes on: ${panel()}`);
  const written = (await window.brique.history.list(project.id)).find((e) => /interrompue/.test(e.request));
  check(written, 'told that it was interrupted');
  check(await until(() => panel().includes('à valider dans Historique'), 60000), `not met: ${panel()}`);
  check(await until(() => step('FICHIER src/c.js')?.textContent.includes('pas confirmé le critère')), `says why: ${seen()}`);
  check(await until(() => document.querySelector('.hud-review:not([hidden])')), 'and at the bottom');

  // « Résultats par IA ».
  b.update({ tab: 'history' });
  await until(() => document.querySelector('.results-more'));
  document.querySelector('.results-more').open = true;
  check(await until(() => document.querySelectorAll('.results-more tbody tr').length), 'the results of each AI');
  check(/\d sur \d/.test(document.querySelector('.results-more')?.textContent), `first tries: ${document.querySelector('.results-more')?.textContent}`);

  const scope = document.querySelector('.results-more select');
  scope.value = 'tous';
  scope.dispatchEvent(new Event('change'));
  await wait(500);
  check(/\d sur \d/.test(document.querySelector('.results-more table')?.textContent), 'all the projects');

  // What it tells, in « Activité », opens the mission.
  [...document.querySelectorAll('button')].find((x) => /^Activité/.test(x.textContent.trim())).click();
  check(await until(() => button('Voir la mission')), 'told in « Activité »');
  button('Voir la mission')?.click();
  check(await until(() => b.state.tab === 'game' && !document.querySelector('.modal')), 'opens the mission');

  b.update({ tab: 'memory' });
  // « Cerveau »: opens, explains the project, closes with Échap.
  const { openIntelligence } = await import('./js/intelligence.js');
  openIntelligence();
  check(await until(() => document.querySelector('.bc-dialog [data-action="learn"]')), 'the brain');
  document.querySelector('.bc-dialog [data-action="learn"]')?.click();
  check(await until(() => /fichier/.test(document.querySelector('.bc-focus')?.textContent)), 'what the project is made of');
  // A summary that could not go to an AI is still there the next time.
  const brain = (action) => document.querySelector(`.bc-dialog [data-action="${action}"]`);
  brain('tab-1').click();
  document.querySelector('.bc-dialog textarea').value = 'Résumé à garder';
  const who = document.querySelector('.bc-dialog textarea + select');
  who.append(new Option('Absente', 'absente'));
  who.value = 'absente';
  brain('send').click();
  check(await until(() => !document.querySelector('.bc-dialog') && document.body.textContent.includes('Ton texte est gardé')), 'says that it did not go');
  [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Cerveau').click();
  await until(() => brain('tab-1'));
  brain('tab-1')?.click();
  check(document.querySelector('.bc-dialog textarea')?.value === 'Résumé à garder', 'its text is kept');
  document.querySelector('.bc-dialog [data-action="close"]')?.click();
  check(await until(() => !document.querySelector('.bc-dialog')), 'closed');
  return { ok: errors.length === 0, errors };
})()
