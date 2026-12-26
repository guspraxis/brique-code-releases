// UI test: the same request to two AIs, side by side; one is kept, the other goes. Then a comparison given up.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');
  const files = async () => (await window.brique.files.list(b.state.project.id)).map?.((f) => f.name) || JSON.stringify(await window.brique.files.list(b.state.project.id));
  const columns = () => [...document.querySelectorAll('.compare-column')];
  const states = () => columns().map((c) => c.querySelector('.compare-state').textContent.split(' · ')[0]);
  const compare = async (text) => {
    b.update({ tab: 'swarm' });
    const select = document.querySelector('.send-tools select');
    check(await until(() => [...select.options].some((o) => o.value === '__comparer')), 'the choice is there');
    select.value = '__comparer';
    select.dispatchEvent(new Event('change'));
    const input = document.querySelector('.send-bar textarea');
    input.value = text;
    document.querySelector('.send-btn').click();
    check(await until(() => document.querySelector('.compare-go')), 'asked which AIs');
    document.querySelector('.compare-go').click();
    check(await until(() => columns().length === 2), 'two columns');
  };

  await b.openProject(await window.brique.projects.create({ name: 'Comparer' }));
  await compare('FICHIER index.html <h1>Bonjour</h1>');
  check(await until(() => states().every((s) => s === 'Fini')), `both done: ${states()}`);
  check(agents().length === 2 && agents().every((s) => s.meta.espace && s.meta.role !== 'main'), 'each in its copy, no chief');
  check(!JSON.stringify(await files()).includes('index.html'), 'nothing in the project before the choice');
  check(!b.state.copies.length, 'not in « À valider »');
  check(columns().every((c) => c.querySelector('.compare-files').textContent.includes('index.html')), 'the files of each');
  document.querySelector('.compare-see').click();
  check(await until(() => document.querySelector('.diff-file summary b')?.textContent === 'index.html'), 'its changes');
  document.querySelector('.modal .icon-btn').click();
  columns().forEach((c) => c.querySelector('.compare-site').click());
  check(await until(() => columns().every((c) => c.querySelector('iframe'))), 'both sites shown');
  check(new Set(columns().map((c) => c.querySelector('iframe')?.src)).size === 2, 'two different sites');
  await wait(700);

  b.update({ tab: 'swarm' });
  check(await until(() => document.querySelector('.compare-line')?.hidden === false), 'the line above the request');
  document.querySelector('.compare-line').click();
  check(await until(() => document.querySelectorAll('.compare-keep').length === 2), 'back on the results');
  const kept = columns()[1].dataset.agent;
  columns()[1].querySelector('.compare-keep').click();
  check(await until(async () => JSON.stringify(await files()).includes('index.html')), 'the kept one is in the project');
  check(await until(() => agents().length === 1 && agents()[0].meta.agentId === kept), 'the other AI is gone');
  check(await until(() => document.querySelector('.compare-line')?.hidden === true), 'the comparison is over');
  check(!agents()[0].meta.teamName, 'the kept AI is like any other');
  await until(() => agents()[0].status === 'ready');
  await window.brique.term.send(agents()[0].id, 'FICHIER suite.txt encore');
  check(await until(async () => JSON.stringify(await files()).includes('suite.txt')), 'and goes on with the project');

  // Tests that fail: kept only by a second button.
  await compare('FICHIER gradlew rien');
  check(await until(() => states().every((s) => s === 'Fini')), `failing ones done: ${states()}`);
  const bad = () => columns()[0].querySelector('.badge.bad');
  if (!bad()) columns()[0].querySelector('.compare-keep').click();
  check(await until(() => bad() && columns()[0].querySelector('.compare-anyway')), 'said, with the other button');
  check(!JSON.stringify(await files()).includes('gradlew'), 'not in the project yet');
  columns()[0].querySelector('.compare-anyway')?.click();
  check(await until(async () => JSON.stringify(await files()).includes('gradlew')), `kept anyway: ${[...document.querySelectorAll('.toast')].map((x) => x.textContent)}`);
  check(await until(() => !columns().length), 'over');

  await compare('FICHIER non.txt non');
  check(await until(() => states().every((s) => s === 'Fini')), `second one done: ${states()}`);
  [...document.querySelectorAll('.compare-top button')].pop().click();
  document.querySelector('.compare-drop').click();
  check(await until(() => !columns().length), 'given up');
  check(await until(() => agents().length === 2), 'both AIs gone');
  await wait(1000);
  check(!JSON.stringify(await files()).includes('non.txt'), 'nothing of it in the project');
  check(!(await window.brique.espaces.list(b.state.project.id)).some((c) => c.touched), 'no copy left');
  return { ok: errors.length === 0, errors };
})()
