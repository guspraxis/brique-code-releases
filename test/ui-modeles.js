// UI test: the model and the effort, for the next conversation and for one that is open (fake agents).
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');
  const button = () => document.querySelector('.send-bar .modele-btn');
  const menu = () => document.querySelector('.send-bar .modele-menu .pick-menu');
  const press = (el) => el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  const choose = async (...sel) => { button().click(); for (const s of sel) { menu().querySelector(s).click(); await wait(50); } press(document.body); };
  const has = (s, modele, effort) => s.meta.reglage?.modele === modele && s.meta.reglage?.effort === effort;
  const ready = (test) => until(() => agents().some((s) => s.status === 'ready' && test(s)));

  const project = await window.brique.projects.create({ name: `Modeles ${Date.now()}` });
  await b.openProject(project, { tab: 'swarm' });
  check(await until(() => button()?.textContent === 'Opus 9'), `the account's model is said (${button()?.textContent})`);
  button().click();
  check(menu().querySelectorAll('[data-modele]').length === 3, 'its models, and the account’s');
  menu().querySelector('[data-effort="high"]').click();
  menu().querySelector('[data-modele="haiku"]').click();
  check(!menu().querySelector('.efforts'), 'no effort for a model without');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check(menu().hidden && button().textContent === 'Opus 9', 'Échap changes nothing');
  await choose('[data-modele="opus"]', '[data-effort="medium"]');
  check(button().textContent === 'Opus 9 · Moyen', button().textContent);
  check(await until(async () => (await window.brique.agents.modeles('claude')).choix.effort === 'medium'), 'kept');

  document.querySelector('.add-ai').click();
  document.querySelector('.pane-menu [data-ia=claude]').click();
  check(await ready((s) => has(s, 'opus', 'medium')), 'started with it');
  const first = agents()[0];

  // One that is open: the same AI, in its own conversation.
  await window.brique.term.send(first.id, 'bonjour');
  await until(() => agents()[0].status === 'busy', 5000);
  await choose('[data-effort="max"]');
  check(await until(() => /Attends la fin/.test(document.body.textContent)), 'refused while it works');
  check(await until(() => button().textContent === 'Opus 9 · Moyen'), 'the button goes back');
  await ready(() => true);
  await choose('[data-effort="max"]');
  check(await ready((s) => s.id !== first.id && has(s, 'opus', 'max')), 'started again with it');
  const second = agents()[0];
  check(agents().length === 1 && second.meta.slot === first.meta.slot && second.meta.role === 'main', 'the same agent');
  check(await until(() => button().textContent === 'Opus 9 · Maximum'), 'said');

  // « Relancer » and a saved team keep it, a helper works one step below.
  await b.state.sessions.get(second.id) && document.querySelector(`.pane[data-id="${second.id}"] [title^="Relancer"]`).click();
  check(await ready((s) => s.id !== second.id && has(s, 'opus', 'max')), 'kept by « Relancer »');
  const teams = await window.brique.agents.saveTeam({ nom: 'Modèles', agents: agents().map((s) => ({ agentId: s.meta.agentId, reglage: s.meta.reglage })) });
  check(teams.at(-1).agents[0].reglage.effort === 'max', 'kept in a team');
  await window.brique.term.send(agents()[0].id, 'FICHIER equipe/demandes/ui.json {"nom":"ui","agent":"claude","tache":"Fais le menu."}');
  check(await until(() => agents().some((s) => s.meta.teamName === 'ui' && has(s, 'opus', 'xhigh'))), 'helper one step below');

  // « Pause » then « Reprendre ».
  const find = (re) => [...document.querySelectorAll('button')].find((x) => re.test(x.textContent) && x.offsetParent);
  document.querySelector('[title^="Plus : "]').click();
  find(/^Pause/).click();
  find(/^Mettre en pause/)?.click();
  check(await until(() => find(/Reprendre la session/)), 'paused');
  find(/Reprendre la session/)?.click();
  check(await ready((s) => s.meta.role === 'main' && has(s, 'opus', 'max')), 'kept by « Reprendre »');
  await choose('[data-modele=""]', '[data-effort=""]');
  return { ok: errors.length === 0, errors };
})()
