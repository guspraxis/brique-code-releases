// UI test: a mission of Autopilot goes to its end, and says when it waits for the person. Then the project's brain.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const button = (text, root = document) => [...root.querySelectorAll('button')].find((x) => x.textContent.trim() === text);
  const panel = () => document.querySelector('section.form-card')?.textContent || '';
  const column = (id) => [...document.querySelectorAll(`.task-column[data-state="${id}"] .task-said`)].map((x) => x.textContent);

  const project = await window.brique.projects.create({ name: 'Mission' });
  await b.openProject(project);
  b.update({ tab: 'tasks' });
  check(await until(() => button('Nouvelle mission Autopilot')), 'the button');
  button('Nouvelle mission Autopilot').click();
  await until(() => button('Préparer sans lancer'));
  const [goal, plan] = document.querySelectorAll('.modal textarea');
  goal.value = 'Un site';
  plan.value = 'FICHIER src/a.js un\n[1] VERIFIER la page\n[2] REGARDER le style';
  button('Préparer sans lancer').click();
  check(await until(() => panel().includes('Plan à valider') && column('a-faire').length === 3), `ready, not started: ${panel()}`);
  check(![...b.state.sessions.values()].some((s) => s.meta.kind === 'agent'), 'no AI before the click');
  button('Valider et démarrer').click();
  check(await until(() => [...b.state.sessions.values()].some((s) => s.meta.kind === 'agent' && s.meta.espace && s.meta.droits === 'auto')), 'in its copy, in Auto');
  check(await until(() => column('fini').length === 2, 60000), `the check ends by itself: ${column('fini')}`);
  check(await until(() => panel().includes('T’attend') && panel().includes('C’est bon')), `says that it waits: ${panel()}`);
  document.querySelector('.task-column[data-state="a-relire"] [title="C’est bon"]')?.click();
  check(await until(() => panel().includes('Terminée · 3/3')), `over: ${panel()}`);

  // A criterion: the AI is asked once more, and its work waits for the person when it is still not met. A step whose AI
  // stopped half-way goes on in its copy.
  button('Nouvelle mission').click();
  await until(() => button('Préparer sans lancer'));
  const [goal2, plan2] = document.querySelectorAll('.modal textarea');
  goal2.value = 'La suite';
  plan2.value = 'FICHIER src/b.js deux | fini quand : b existe\n[1] TOMBER\n[2] FICHIER src/c.js trois | fini quand : impossible';
  button('Préparer sans lancer').click();
  check(await until(() => panel().includes('Plan à valider')), 'the second mission');
  button('Valider et démarrer').click();
  check(await until(() => panel().includes('En pause · 1/3'), 60000), `paused when its AI stops: ${panel()}`);
  button('Reprendre')?.click();
  check(await until(() => panel().includes('2/3'), 60000), `the step goes on: ${panel()}`);
  const written = (await window.brique.history.list(project.id)).find((e) => /interrompue/.test(e.request));
  check(written, 'told that it was interrupted');
  check(await until(() => panel().includes('à valider dans Historique'), 60000), `not met: ${panel()}`);
  check(document.querySelector('.task-column[data-state="a-relire"]').textContent.includes('pas confirmé le critère'), 'says why');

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
  check(await until(() => b.state.tab === 'tasks' && !document.querySelector('.modal')), 'opens the mission');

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
