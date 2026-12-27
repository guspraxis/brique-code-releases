// UI test: a team helper that stops before writing its report. Its chief must hear it at once (main.js helperGone),
// or the team waits for nothing:
// 1. the helper's CLI crashes (the fake agent stops with code 3 on "PLANTER");
// 2. the person closes the helper's pane while it works;
// 3. the chief closes it itself ({"fermer": true}): then no such note.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');
  const helperNamed = (name) => [...b.state.sessions.values()].find((s) => s.meta.teamName === name);
  // Everything the agent printed (raw terminal stream, wrapped by the console), compared without spaces.
  const flat = (text) => text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\s+/g, '');
  const seen = async (s, text) => flat((await window.brique.term.snapshot(s.id))?.buffer || '').includes(flat(text));
  const say = (s, text) => window.brique.term.send(s.id, text);

  const project = await window.brique.projects.create({ name: 'Equipe Arrets ' + Date.now() });
  await b.openProject(project, { tab: 'swarm' });
  document.querySelector('.agent-pick').click();
  check(await until(() => agents()[0]?.status === 'ready'), 'chief ready');
  const chief = agents()[0];

  // 1. The helper's CLI stops before its report (a crash, a usage limit…).
  await say(chief, 'FICHIER equipe/demandes/casse.json {"nom":"casse","tache":"PLANTER tout de suite"}');
  check(await until(() => helperNamed('casse')?.status === 'exited', 30000), 'helper stopped');
  check(await until(async () => await seen(chief, 's’est arrêtée (code 3) avant d’écrire equipe/rapports/casse.md'), 30000), 'chief told the helper crashed');
  check(await until(() => seen(chief, 'redonne la tâche')), 'chief told what to do');

  // 2. Its pane closed by the person while it works.
  await until(() => chief.status === 'ready', 20000);
  await say(chief, 'FICHIER equipe/demandes/longue.json {"nom":"longue","tache":"ATTENDRE 90 secondes"}');
  check(await until(() => agents().some((s) => s.meta.teamName === 'longue' && s.status === 'busy'), 30000), 'long helper working');
  const longue = helperNamed('longue');
  document.querySelector(`.pane[data-id="${longue?.id}"] [title="Arrêter cette IA"]`)?.click();
  check(await until(() => !agents().some((s) => s.meta.teamName === 'longue'), 15000), 'long helper closed');
  check(await until(async () => await seen(chief, 'L’aide « longue »') && await seen(chief, 'a été fermée par la personne avant d’écrire'), 30000), 'chief told the helper was closed');

  // 3. Closed by the chief itself: it knows, so no note.
  await until(() => chief.status === 'ready', 20000);
  await say(chief, 'FICHIER equipe/demandes/lente.json {"nom":"lente","tache":"ATTENDRE 90 secondes"}');
  check(await until(() => agents().some((s) => s.meta.teamName === 'lente' && s.status === 'busy'), 30000), 'slow helper working');
  await until(() => chief.status === 'ready', 20000);
  await say(chief, 'FICHIER equipe/demandes/fin-lente.json {"nom":"lente","fermer":true}');
  check(await until(() => !agents().some((s) => s.meta.teamName === 'lente'), 20000), 'slow helper closed by the chief');
  await wait(4000);
  check(!(await seen(chief, 'L’aide « lente »')), 'no note for a helper the chief closed');
  if (errors.length) errors.push('CHIEF: ' + flat((await window.brique.term.snapshot(chief.id))?.buffer || '').slice(-1500));
  return { ok: errors.length === 0, errors };
})()
