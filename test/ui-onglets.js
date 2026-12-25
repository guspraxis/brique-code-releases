// UI test: five tabs, their pages, the last page kept per project, and Ctrl+K.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(50); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const names = (kind) => [...document.querySelectorAll(kind)].map((x) => x.textContent).join(', ');
  const press = (kind, label) => [...document.querySelectorAll(kind)].find((t) => t.textContent === label).click();
  const on = () => names('.tab.on, .subtab.on');

  const one = await window.brique.projects.create({ name: 'Un' });
  const two = await window.brique.projects.create({ name: 'Deux' });
  const more = (label) => [...document.querySelectorAll('.pane-menu [role=menuitem]')].find((t) => t.textContent === label).click();
  await b.openProject(one);
  check(names('.tab') === 'Conversation, Plan, Fichiers, Aperçu, Historique', `tabs: ${names('.tab')}`);
  check(names('.subtab') === '' && on() === 'Conversation', 'no page under « Conversation »');
  press('.tab', 'Plan');
  check(on() === 'Plan' && document.querySelector('.plan-editor') && document.querySelector('.task-columns'), `the plan and its tasks: ${on()}`);
  for (const [label, el] of [['Fichiers', '.files'], ['Aperçu', '.preview']]) {
    press('.tab', label);
    check(document.querySelector(el) && on() === label && !names('.subtab'), `${label}: ${on()}`);
  }
  for (const [label, el] of [['Mémoire', '.memory'], ['Carte', '.graph-page']]) {
    more(label);
    check(document.querySelector(el) && on() === '', `${label}: ${on()}`);
  }
  press('.tab', 'Historique');
  check(names('.subtab') === 'Versions et tâches, À valider, GitHub', `pages: ${names('.subtab')}`);
  check(on() === 'Historique, Versions et tâches', `nothing to decide: ${on()}`);
  press('.subtab', 'GitHub');
  check(await until(() => document.querySelector('.view .git-box')), 'the GitHub box');
  await b.openProject(two);
  press('.tab', 'Historique');
  check(on() === 'Historique, Versions et tâches', `another project, its own last page: ${on()}`);
  await b.openProject(one);
  press('.tab', 'Plan');
  press('.tab', 'Historique');
  check(on() === 'Historique, GitHub', `kept for the first: ${on()}`);
  b.update({ tab: 'files' });
  check(on() === 'Fichiers', `a page opens its tab: ${on()}`);

  // Nothing wider than the window, on every page.
  for (const tab of ['swarm', 'game', 'tasks', 'files', 'preview', 'graph', 'changes', 'history', 'github']) {
    b.update({ tab });
    await wait(150);
    const wide = [...document.querySelectorAll('.topbar, .hud, .subtabs, .content, .view')].filter((x) => x.scrollWidth > x.clientWidth + 1);
    check(!wide.length, `${tab} too wide: ${wide.map((x) => x.className)}`);
  }

  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
  check(await until(() => document.querySelector('.palette-item')), 'Ctrl+K');
  const items = [...document.querySelectorAll('.palette-item b')].map((x) => x.textContent);
  for (const label of ['Conversation', 'Plan', 'Tâches', 'Fichiers', 'Aperçu', 'Mémoire', 'Carte', 'À valider', 'Versions et tâches', 'GitHub', 'Connexions', 'Clés API', 'Réglages', 'Aide']) check(items.includes(label), `Ctrl+K without ${label}`);
  const input = document.querySelector('.palette-input');
  input.value = 'carte';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  check(document.querySelector('.graph-page'), 'gone there');
  // A word of a file: found from anywhere, opened at its line.
  await window.brique.files.write(one.id, 'panier.js', 'const a = 1;\nconst panierPlein = 2;\n');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
  await until(() => document.querySelector('.palette-item'));
  const again = document.querySelector('.palette-input');
  again.value = 'panierplein';
  again.dispatchEvent(new Event('input', { bubbles: true }));
  const hit = () => [...document.querySelectorAll('.palette-item')].find((x) => x.textContent.includes('panier.js:2'));
  check(await until(hit), 'a word of a file');
  hit()?.click();
  check(await until(() => document.querySelector('.file-name')?.textContent === 'panier.js'), 'its file is open');

  // « Réglages avancés »: folded, the daily limit only with an API key.
  b.update({ view: 'settings' });
  check(await until(() => document.querySelector('.advanced .fresh-toggle')), 'long conversations');
  check(!document.querySelector('.advanced').open && !document.querySelector('.day-limit'), 'folded, no daily limit');
  return { ok: errors.length === 0, errors };
})()
