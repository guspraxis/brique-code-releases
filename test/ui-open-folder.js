// UI test: « Ouvrir un dossier » (home page), an agent working there, then « Retirer de Brique ». run-ui.js makes the
// folder and checks afterwards that its files did not change.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const button = (re, root = document) => [...(root?.querySelectorAll('button') || [])].find((x) => re.test(x.textContent) && !x.disabled);
  const toasts = () => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ');
  const modal = () => document.querySelector('.modal');

  check(await until(() => document.querySelector('.open-folder')), 'open button');
  document.querySelector('.open-folder')?.click();
  // The folders Brique found, searched by name; « Parcourir » for another one.
  check(await until(() => document.querySelector('.folder-row')), 'the folders of this PC');
  const find = document.querySelector('.folder-search');
  find.value = 'zzz';
  find.dispatchEvent(new Event('input', { bubbles: true }));
  check(!document.querySelector('.folder-row'), 'searched');
  document.querySelector('.folder-browse').click();
  // Chosen, not opened: the request goes there.
  check(await until(() => document.querySelector('.open-folder.on')), `folder chosen: ${toasts()}`);
  check(b.state.view === 'home', 'still on the home page');
  document.querySelector('.composer textarea').value = 'bonjour';
  document.querySelector('.home-send').click();
  check(await until(() => b.state.view === 'workspace' && b.state.project?.linked), `folder opened: ${toasts()}`);
  const id = b.state.project?.id;
  const agent = () => [...b.state.sessions.values()].find((s) => s.meta.kind === 'agent' && s.meta.projectId === id);
  check(await until(() => agent()?.status === 'ready'), 'agent ready');
  document.querySelector('.send-bar textarea').value = 'ajoute une page';
  document.querySelector('.send-bar .btn').click();
  const done = await until(async () => (await window.brique.history.list(id)).some((e) => e.status === 'done'), 40000);
  check(done, `task done: ${agent()?.status} ${JSON.stringify(await window.brique.history.list(id))} ${toasts()}`);

  b.update({ view: 'home' });
  const card = () => document.querySelector(`.project-card-wrap[data-id="${id}"]`);
  check(await until(() => card()?.querySelector('.project-folder')?.textContent.includes('Mon site')), 'card with its folder');
  card()?.querySelector('.game-menu-btn')?.click();
  check(await until(() => button(/Retirer de Brique/, document.querySelector('.game-menu'))), 'menu says « Retirer »');
  button(/Retirer de Brique/, document.querySelector('.game-menu'))?.click();
  check(await until(() => modal()), 'confirm window');
  check(/tous ses fichiers restent à leur place/.test(modal()?.textContent || ''), `confirm text: ${modal()?.textContent}`);
  button(/Retirer de Brique/, modal())?.click();
  check(await until(() => /n’est plus dans Brique/.test(toasts())), `toast: ${toasts()}`);
  check(await until(() => !card()), 'card gone');
  return { ok: errors.length === 0, errors };
})();
