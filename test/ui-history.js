// UI test: two requests make two tasks in the history (fake agent).
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const project = await window.brique.projects.create({ name: 'Securite ' + Date.now() });
  await b.openProject(project, { tab: 'swarm' });
  document.querySelector('.agent-pick').click();
  const agent = () => [...b.state.sessions.values()].find((s) => s.meta.kind === 'agent');
  check(await until(() => agent()?.status === 'ready'), 'agent ready');

  // Two requests through the bar -> two finished tasks.
  const bar = document.querySelector('.send-bar textarea');
  for (const text of ['construis une tour rouge', 'ajoute un HUD']) {
    bar.value = text;
    document.querySelector('.send-bar .btn').click();
    check(await until(() => agent().status === 'busy', 8000), `busy for ${text}`);
    check(await until(() => agent().status === 'ready', 12000), `done for ${text}`);
  }
  // History saved with the request text, duration, status.
  check(await until(async () => (await window.brique.history.list(project.id)).filter((e) => e.status === 'done').length === 2, 8000), 'two done tasks in history');
  const hist = await window.brique.history.list(project.id);
  check(hist[0].request === 'ajoute un HUD' && hist[1].request === 'construis une tour rouge', `history order/text: ${hist.map((e) => e.request)}`);
  check(hist.every((e) => typeof e.seconds === 'number'), 'durations');

  // History tab lists the tasks.
  b.update({ tab: 'history' });
  check(await until(() => document.querySelectorAll('.history-row').length === 2), 'history tab rows');
  check(document.querySelector('.history-request')?.textContent === 'ajoute un HUD', 'history tab text');
  return { ok: errors.length === 0, errors };
})()
