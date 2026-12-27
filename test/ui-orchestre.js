// UI test: « Orchestrateur », from the menu to the helpers of each size and back to one conversation (fake agents).
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');
  const button = () => document.querySelector('.send-bar .modele-btn');
  const menu = () => document.querySelector('.send-bar .modele-menu .pick-menu');
  const press = (el) => el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  const flat = (text) => text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\s+/g, '');
  const seen = async (s, text) => flat((await window.brique.term.snapshot(s.id))?.buffer || '').includes(flat(text));
  const tab = (name) => [...menu().querySelectorAll('.modes button')].find((x) => x.textContent === name);
  const who = (name) => menu().querySelector(`[data-taille="${name}"]`);

  const project = await window.brique.projects.create({ name: `Orchestre ${Date.now()}` });
  await b.openProject(project, { tab: 'swarm' });
  await until(() => button()?.textContent === 'Opus 9');
  button().click();
  tab('Orchestrateur').click();
  check(await until(() => /Auto : Haiku 9/.test(who('Petite')?.textContent)), `small ones: ${who('Petite')?.textContent}`);
  check(/Auto : Opus 9/.test(who('Moyenne').textContent) && /Auto : Opus 9/.test(who('Chef').textContent), 'medium and chief');
  check(who('Grosse').querySelector('option[value="codex|gpt-a"]'), 'the models of the other AIs');
  who('Grosse').value = 'claude|opus';
  who('Grosse').dispatchEvent(new Event('change'));
  check(await until(async () => (await window.brique.agents.orchestre()).tailles[2].choix?.modele === 'opus'), 'one fixed');
  press(document.body);
  check(await until(() => button().textContent === 'Orchestrateur'), 'said on the button');

  document.querySelector('.add-ai').click();
  document.querySelector('.pane-menu [data-ia=claude]').click();
  check(await until(() => agents()[0]?.status === 'ready'), 'chief ready');
  const chief = agents()[0];
  check(chief.meta.reglage.orchestre === true, 'it leads');

  // Two tasks: the right models, under their chief, and one message with both reports.
  const tasks = [{ nom: 'menu', taille: 'petite', quoi: 'FAIRE menu.txt' }, { nom: 'panier', taille: 'grosse', quoi: 'FAIRE panier.txt' }];
  await window.brique.term.send(chief.id, `EQUIPE ${JSON.stringify(tasks.map((t) => ({ action: 'confier', ...t })))}`);
  check(await until(() => agents().some((s) => s.meta.teamName === 'menu')), 'first helper');
  check(await until(() => agents().some((s) => s.meta.teamName === 'panier')), 'second helper');
  const [menuAi, panier] = ['menu', 'panier'].map((n) => agents().find((s) => s.meta.teamName === n));
  check(menuAi?.meta.reglage.modele === 'haiku' && panier?.meta.reglage.modele === 'opus' && panier?.meta.reglage.effort === 'high', `models: ${JSON.stringify([menuAi?.meta.reglage, panier?.meta.reglage])}`);
  check(await until(() => document.querySelectorAll('.side-row.helper').length === 2), 'under their chief');
  check(await until(() => /panier.*Grosse · Opus 9/.test(document.querySelector('.team-line').textContent)), `team line: ${document.querySelector('.team-line').textContent}`);
  // The Windows console writes a letter twice where a line wraps.
  const reports = async () => flat((await window.brique.term.snapshot(chief.id))?.buffer || '').replace(/(.)\1+/g, '$1');
  check(await until(async () => /Raportdel’aide«(menu|panier)»((?!Toutestesaides).)*Raportdel’aide«(menu|panier)»((?!Toutestesaides).)*Toutestesaidesontfini/.test(await reports()), 40000), `reports given together: ${(await reports()).slice(-1500)}`);

  // Nothing left to do: only the conversation of the person stays.
  check(await until(() => agents().length === 1), `helpers closed (${agents().length})`);
  check(document.querySelector('.team-line').hidden && !document.querySelector('.side-row.helper'), 'nothing left of them');

  // Back to one model: no helper from there.
  await until(() => agents()[0].status === 'ready');
  button().click();
  tab('Un modèle').click();
  press(document.body);
  check(await until(() => agents()[0]?.status === 'ready' && !agents()[0].meta.reglage.orchestre), 'one model again');
  await window.brique.term.send(agents()[0].id, 'EQUIPE {"action":"confier","nom":"x","taille":"petite","quoi":"rien"}');
  check(await until(() => seen(agents()[0], 'n’a pas choisi « Orchestrateur »')), 'refused without it');
  await window.brique.agents.orchestreChoix('grosse', null);
  await window.brique.agents.choose('claude', { modele: null, effort: null }, {});
  if (errors.length) errors.push(`CHIEF ${flat((await window.brique.term.snapshot(agents()[0].id))?.buffer || '').slice(-900)}`);
  return { ok: errors.length === 0, errors };
})()
