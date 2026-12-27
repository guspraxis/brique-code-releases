// UI test: the AIs opened work in the project, a helper in its own copy that Brique adds to it; with « Je valide », it waits for a yes.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');
  const flat = (text) => text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\s+/g, '');
  const seen = async (s, text) => flat((await window.brique.term.snapshot(s.id))?.buffer || '').includes(flat(text));
  const say = (s, text) => window.brique.term.send(s.id, text);
  const names = async () => (await window.brique.versions.list(b.state.project.id)).versions.map((v) => v.message);
  const tab = (label) => [...document.querySelectorAll('.tab')].find((t) => t.textContent.startsWith(label)).click();
  const card = () => document.querySelector('.change-card');

  await b.openProject(await window.brique.projects.create({ name: 'Copies' }), { tab: 'swarm' });
  document.querySelector('.agent-pick').click();
  check(await until(() => agents()[0]?.status === 'ready'), 'chief ready');
  const chief = agents()[0];
  check(!chief.meta.espace, 'the chief works in the project');
  document.querySelector('.add-ai').click();
  document.querySelector('.pane-menu [data-ia=claude]').click();
  check(await until(() => agents().length === 2 && agents()[1].status === 'ready'), 'second agent ready');
  check(!agents()[1].meta.espace, 'the second one works in the project too');
  const started = await window.brique.term.startAgent({ projectId: b.state.project.id, agentId: agents()[1].meta.agentId, team: 'menu', cols: 100, rows: 30 });
  check(await until(() => agents().find((s) => s.id === started.id)?.status === 'ready'), 'helper ready');
  const second = agents().find((s) => s.id === started.id);
  check(second.meta.espace === 1, 'a helper has its own copy');
  check(await until(() => document.querySelector(`.pane[data-id="${second.id}"] .copy`)?.style.display === ''), 'copy badge');

  await say(second, 'FICHIER src/menu.js un menu');
  check(await until(async () => (await names()).some((m) => m.includes('FICHIER src/menu.js'))), `its work is a version of the project: ${await names()}`);

  // The shared plan: taken in one call, ready in the copy, ticked once the work is in the project; a message.
  const plan = () => window.brique.projects.getPlan(b.state.project.id);
  for (const text of ['Dire ce qu’on veut', 'Première version qui marche']) await window.brique.projects.step(b.state.project.id, { quoi: 'ajouter', text });
  await until(() => second.status === 'ready');
  await say(second, 'EQUIPE {"action":"prendre","quoi":"2","cibles":["src/menu.js"]}');
  check(await until(async () => (await plan()).includes('Première version qui marche (en cours : ')), `step taken: ${await plan()}`);
  await until(() => second.status === 'ready');
  await window.brique.espaces.settings({ valider: true });
  await say(second, 'FICHIER src/menu.js un menu fini');
  await until(async () => (await window.brique.espaces.list(b.state.project.id))[0]?.state === 'a-valider');
  await say(second, 'EQUIPE {"action":"finir"}');
  check(await until(async () => (await plan()).includes('- [ ] Première version qui marche (prête : ')), `step ready: ${await plan()}`);
  await until(() => second.status === 'ready');
  await wait(1500);
  await window.brique.espaces.accept(b.state.project.id, 1);
  check(await until(async () => (await plan()).includes('- [x] Première version qui marche (')), `step ticked: ${await plan()}`);
  await window.brique.espaces.settings({ valider: false });
  await wait(1500);
  await until(() => second.status === 'ready');
  await say(second, 'EQUIPE {"action":"dire","quoi":"le menu est pret"}');
  // Its own screen may come in pieces on Windows: what counts is that the other AI gets the message.
  await until(() => seen(second, 'le lira à sa prochaine action'), 10000);
  const told = async () => flat((await window.brique.term.snapshot(chief.id))?.buffer || '').slice(-400);
  await say(chief, 'EQUIPE {"action":"voir"}');
  const once = (text) => flat(text).replace(/(.)\1+/g, '$1');
  const got = async () => { const screen = once((await window.brique.term.snapshot(chief.id))?.buffer || ''); return ['une autre IA', 'pas un ordre', 'le menu est pret'].some((t) => screen.includes(once(t))); };
  check(await until(got), `message given to the other AI: ${await told()}`);

  // A helper's report reaches the chief once its work is in the project.
  await say(chief, 'FICHIER equipe/demandes/interface.json {"nom":"interface","tache":"FAIRE src/ui.js"}');
  check(await until(async () => seen(chief, 'Rapport de l’aide « interface »')), 'report reached the chief');
  const helper = agents().find((s) => s.meta.teamName === 'interface');
  check(helper?.meta.espace === 2, 'the helper has its own copy');
  check(await until(() => seen(chief, 'Brique a ajouté son travail au projet')), 'the report says the work is in');
  check((await names()).some((m) => m.includes('(interface) : FAIRE src/ui.js')), `version named after the task: ${await names()}`);

  // Another AI reads a big enough work: its remarks go back once, then the work goes in.
  await until(() => second.status === 'ready');
  await say(second, `FICHIER src/gros.js BUG ${'x'.repeat(3200)}`);
  check(await until(() => seen(second, 'a relu ton travail'), 40000), 'remarks given to the agent');
  check(await until(async () => (await names()).some((m) => m.includes('gros.js')), 40000), 'then added');

  // « Je valide chaque travail »
  await window.brique.espaces.settings({ valider: true });
  await until(() => second.status === 'ready');
  await say(second, 'FICHIER src/secret.js à voir');
  check(await until(() => document.querySelector('.tab .count')?.textContent === '1'), 'number on the tab');
  tab('Historique');
  check(await until(() => card()?.querySelector('.change-accept')), 'work waits for a yes');
  check(document.querySelector('.subtab.on')?.textContent === 'À valider1', '« À valider » opens first');
  check(!(await names()).some((m) => m.includes('secret')), 'not in the project yet');
  card()?.querySelector('.change-see').click();
  check(await until(() => document.querySelector('.diff-file summary b')?.textContent === 'src/secret.js'), 'the change is shown');
  document.querySelector('.modal .icon-btn').click();
  card()?.querySelector('.change-accept').click();
  check(await until(async () => (await names()).some((m) => m.includes('secret'))), 'added after the yes');
  check(await until(() => !document.querySelector('.tab .count')), 'nothing left to decide');

  // Refused.
  await say(second, 'FICHIER src/non.js non');
  check(await until(() => document.querySelector('.change-accept')), 'second work waits');
  [...card().querySelectorAll('button')].find((x) => x.textContent === 'Refuser').click();
  document.querySelector('.change-refuse').click();
  check(await until(() => !document.querySelector('.change-accept')), 'refused');
  check(!(await names()).some((m) => m.includes('non.js')), 'refused work is not in the project');

  document.querySelector('.run-tests').click();
  check(await until(() => document.querySelector('.test-said')?.textContent.startsWith('Pas de tests')), 'tests button');
  return { ok: errors.length === 0, errors };
})()
