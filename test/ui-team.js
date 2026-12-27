// UI test: the chief asks for a helper with a file, the helper reports, is used again, then closed (fake agents).
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
  const b = window.__brique;
  // The requests waiting for each agent (the PC types them): shown if the test fails.
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');
  // Everything the agent printed (raw terminal stream, wrapped by the console), compared without spaces.
  const flat = (text) => text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\s+/g, '');
  const seen = async (s, text) => flat((await window.brique.term.snapshot(s.id))?.buffer || '').includes(flat(text));
  const say = (s, text) => window.brique.term.send(s.id, text);

  const project = await window.brique.projects.create({ name: 'Equipe ' + Date.now() });
  await b.openProject(project, { tab: 'swarm' });
  document.querySelector('.agent-pick').click();
  check(await until(() => agents()[0]?.status === 'ready'), 'chief ready');
  const chief = agents()[0];
  check(chief.meta.role === 'main', 'first agent is the chief');

  // 1. The chief asks for a helper, like a real agent would (a file in equipe/demandes).
  await say(chief, 'FICHIER equipe/demandes/interface.json {"nom":"interface","agent":"auto","zone":"src/ui","tache":"Construis le menu avec les boutons."}');
  check(await until(() => agents().some((s) => s.meta.teamName === 'interface')), 'helper started');
  const helper = agents().find((s) => s.meta.teamName === 'interface');
  check(helper && helper.meta.role === 'helper', 'helper role');
  check(await until(() => document.querySelector(`.pane[data-id="${helper?.id}"] .team`)?.textContent.includes('interface')), 'helper badge');
  check(await until(async () => await seen(helper, 'Ta tâche : Construis le menu'), 20000), 'helper got its brief');
  check(await until(async () => await seen(chief, 'Rapport de l’aide « interface »'), 20000), 'report reached the chief');

  // Same name again: the same helper gets the new task (no new pane).
  await until(() => chief.status === 'ready' && helper.status === 'ready', 20000);
  await say(chief, 'FICHIER equipe/demandes/interface-2.json {"nom":"interface","tache":"Ajoute un bouton Boutique."}');
  check(await until(async () => await seen(helper, 'Nouvelle tâche du chef'), 20000), 'helper reused');
  check(agents().length === 2, `two agents only (${agents().length})`);
  await until(() => helper.status === 'ready', 20000);
  await say(chief, 'FICHIER equipe/demandes/fin.json {"nom":"interface","fermer":true}');
  check(await until(() => !agents().some((s) => s.meta.teamName === 'interface'), 20000), 'helper closed');

  if (errors.length) errors.push('STATUS renderer=' + chief.status + ' main=' + (await window.brique.term.snapshot(chief.id))?.status, 'CHIEF: ' + flat((await window.brique.term.snapshot(chief.id))?.buffer || '').slice(-1200));
  return { ok: errors.length === 0, errors };
})()
