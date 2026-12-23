// UI test: three tabs, their pages, the last page kept per project, and Ctrl+K.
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
  await b.openProject(one);
  check(names('.tab') === 'Essaim, Projet, Historique', `tabs: ${names('.tab')}`);
  check(names('.subtab') === '' && on() === 'Essaim', 'no page under « Essaim »');
  press('.tab', 'Projet');
  check(names('.subtab') === 'Plan, Tâches, Fichiers, Aperçu, Mémoire, Carte', `pages: ${names('.subtab')}`);
  check(on() === 'Projet, Plan' && document.querySelector('.plan-editor'), `the plan first: ${on()}`);
  for (const [label, el] of [['Tâches', '.task-columns'], ['Fichiers', '.files'], ['Aperçu', '.preview'], ['Mémoire', '.memory'], ['Carte', '.graph']]) {
    press('.subtab', label);
    check(document.querySelector(el) && on() === `Projet, ${label}`, `${label}: ${on()}`);
  }
  press('.tab', 'Historique');
  check(names('.subtab') === 'À valider, Tâches faites et versions, GitHub', `pages: ${names('.subtab')}`);
  check(on() === 'Historique, Tâches faites et versions', `nothing to decide: ${on()}`);
  press('.subtab', 'GitHub');
  check(await until(() => document.querySelector('.view .git-box')), 'the GitHub box');
  press('.tab', 'Projet');
  check(on() === 'Projet, Carte', `last page: ${on()}`);

  await b.openProject(two);
  press('.tab', 'Projet');
  check(on() === 'Projet, Plan', `another project, its own last page: ${on()}`);
  await b.openProject(one);
  press('.tab', 'Historique');
  check(on() === 'Historique, GitHub', `kept for the first: ${on()}`);
  b.update({ tab: 'files' });
  check(on() === 'Projet, Fichiers', `a page opens its tab: ${on()}`);

  // Nothing wider than the window, on every page.
  for (const tab of ['swarm', 'game', 'tasks', 'files', 'preview', 'graph', 'changes', 'history', 'github']) {
    b.update({ tab });
    await wait(150);
    const wide = [...document.querySelectorAll('.tabsbar, .subtabs, .content, .view')].filter((x) => x.scrollWidth > x.clientWidth + 1);
    check(!wide.length, `${tab} too wide: ${wide.map((x) => x.className)}`);
  }

  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
  check(await until(() => document.querySelector('.palette-item')), 'Ctrl+K');
  const items = [...document.querySelectorAll('.palette-item b')].map((x) => x.textContent);
  for (const label of ['Essaim', 'Plan', 'Tâches', 'Fichiers', 'Aperçu', 'Mémoire', 'Carte', 'À valider', 'Tâches faites et versions', 'GitHub', 'Comptes IA', 'Aide']) check(items.includes(label), `Ctrl+K without ${label}`);
  const input = document.querySelector('.palette-input');
  input.value = 'carte';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  check(on() === 'Projet, Carte', `gone there: ${on()}`);

  // « Réglages avancés »: folded, the daily limit only with an API key.
  b.update({ view: 'accounts' });
  check(await until(() => document.querySelector('.advanced .fresh-toggle')), 'long conversations');
  check(!document.querySelector('.advanced').open && !document.querySelector('.day-limit'), 'folded, no daily limit');
  return { ok: errors.length === 0, errors };
})()
