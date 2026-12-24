// UI test: « Tester mes IA »: each (fake) AI started, writes its file, closed again; GitHub not signed in.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const line = (id) => document.querySelector(`.essai-line[data-id="${id}"]`);
  const installed = b.state.catalog.filter((a) => a.installed).map((a) => a.id);

  b.update({ view: 'accounts' });
  check(await until(() => document.querySelector('.essai-run')), 'the button');
  document.querySelector('.essai-run').click();
  check(await until(() => document.querySelector('.essai-run').textContent === 'Arrêter le test'), 'running');
  check(await until(() => document.querySelector('.essai-run').textContent === 'Tester mes IA', 150000), 'finished');
  const text = (id) => line(id)?.textContent || '';
  const signedIn = installed.filter((id) => !/Pas connecté/.test(text(id)));
  check(signedIn.includes('claude'), `Claude: ${text('claude')}`);
  for (const id of signedIn) {
    check(/Démarre en [\d,]+ s\./.test(text(id)) && /écrit un fichier en [\d,]+ s\./.test(text(id)), `${id}: ${text(id)}`);
  }
  check(/Pas connecté/.test(line('github')?.textContent), `GitHub: ${line('github')?.textContent}`);
  check(!document.querySelector('.essai-copy').hidden, 'the result can be copied');
  check(!(await window.brique.projects.list()).length, 'its project is not shown');
  return { ok: errors.length === 0, errors };
})()
