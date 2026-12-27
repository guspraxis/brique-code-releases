// UI test: « Règles et fiches »: a rule added and removed, what was done kept by itself, a search, and the reminder given to an AI.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 25000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');
  const press = (kind, label) => [...document.querySelectorAll(kind)].find((t) => t.textContent.startsWith(label)).click();
  const text = () => document.querySelector('.memory')?.textContent || '';
  const type = (sel, value) => { const el = document.querySelector(sel); el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); };
  const open = async () => { press('.tab', 'Cerveau'); press('.subtab', 'Règles'); await until(() => text().includes('Tes règles')); };

  await b.openProject(await window.brique.projects.create({ name: 'Souvenir' }), { tab: 'swarm' });
  const pid = b.state.project.id;
  await window.brique.espaces.settings({ valider: false });
  await window.brique.files.write(pid, 'memoire-ia/panier.md', '# Panier\n\nCe que la personne achète.\n\n- Les prix sont en centimes, contre les erreurs d’arrondi.\n', null);
  await open();
  check(await until(() => text().includes('Aucune règle') && text().includes('Ce que la personne achète.')), `first page: ${text()}`);
  type('.memory-add', 'Toujours des boutons verts');
  document.querySelector('.memory-save').click();
  check(await until(() => document.querySelector('.memory-rule')?.textContent.includes('boutons verts')), 'rule added');
  type('.memory-search', 'arrondi');
  check(await until(() => document.querySelector('.memory-found').textContent.includes('en centimes')), 'search');

  press('.tab', 'Agents');
  document.querySelector('.agent-pick').click();
  check(await until(() => agents().length === 1 && agents()[0].status === 'ready'), 'agent ready');
  await window.brique.term.send(agents()[0].id, 'Range les vis dans le tiroir');
  await open();
  check(await until(() => text().includes('Range les vis dans le tiroir')), `done, noted alone: ${text()}`);
  const index = async () => (await window.brique.files.read(pid, 'memoire-ia/index.md')).text || '';
  check(await until(async () => /boutons verts[\s\S]*Range les vis/.test(await index())), `index: ${await index()}`);
  press('.tab', 'Agents');
  await window.brique.term.send(agents()[0].id, 'Arrête de mettre des tableaux dans les pages');
  check(await until(() => document.querySelector('.idea-toast')?.textContent.includes('Arrête de mettre des tableaux')), 'rule offered');
  await open();
  check(await until(() => document.querySelector('.memory-idea')), 'rule offered in the page');
  check(document.querySelectorAll('.memory-rule').length === 1, 'nothing kept without a click');
  document.querySelector('.memory-idea .btn').click();
  check(await until(() => document.querySelectorAll('.memory-rule').length === 2 && !document.querySelector('.memory-idea')), 'offer kept');
  document.querySelector('.memory-rule .icon-btn').click();
  await until(() => document.querySelectorAll('.memory-rule').length === 1);
  document.querySelector('.memory-rule .icon-btn').click();
  check(await until(() => text().includes('Aucune règle')), 'rule removed');
  return { ok: errors.length === 0, errors };
})()
