// UI test: « Carte »: the notes, the files, and two AIs on the same file.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 25000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');
  const press = (kind, label) => [...document.querySelectorAll(kind)].find((t) => t.textContent.startsWith(label)).click();
  const legend = () => document.querySelector('.graph-legend')?.textContent || '';
  const panel = () => document.querySelector('.graph-panel:not([hidden])')?.textContent || '';
  const find = (text) => {
    const box = document.querySelector('.graph-search');
    box.value = text;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  };

  await b.openProject(await window.brique.projects.create({ name: 'Graphe' }), { tab: 'swarm' });
  const pid = b.state.project.id;
  await window.brique.espaces.settings({ valider: true });
  const write = (name, text) => window.brique.files.write(pid, name, text, null);
  await write('app.js', "import './panier.js';\nimport './compte.js';\n");
  await write('panier.js', "import './prix.js';\n");
  await write('compte.js', '');
  await write('prix.js', '');
  await write('memoire-ia/achat.md', '# Achat\nLe panier et les prix.\nFichiers : panier.js, prix.js\n');

  press('.tab', 'Cerveau');
  press('.subtab', 'Carte');
  const part = (name) => [...document.querySelectorAll('.part')].find((x) => x.querySelector('b').textContent === name);
  check(await until(() => part('Achat') && part('À la racine')), `parts: ${document.querySelector('.parts')?.textContent}`);
  check(document.querySelectorAll('.parts-map path[marker-end]').length === 1, 'one arrow');
  part('Achat').click();
  check(/Le panier et les prix\..*Utilisé parÀ la racine.*panier\.jsprix\.js/.test(panel()), `the part: ${panel()}`);
  document.querySelector('[data-view=fichiers]').click();
  check(await until(() => legend().includes('Fichier')), 'legend');
  check(await until(() => { find('panier.js'); return /Utiliseprix\.jsUtilisé parapp\.jsFiches liéesachat/.test(panel()); }), `the file and its links: ${panel()}`);
  find('achat');
  check(panel().includes('Le panier et les prix.'), `the note: ${panel()}`);
  document.querySelector('.graph-open').click();
  check(await until(() => document.querySelector('.file-text')?.value.includes('# Achat')), 'opened in « Fichiers »');

  press('.tab', 'Agents');
  for (let i = 0; i < 3; i++) {
    document.querySelector('.add-ai').click();
    document.querySelector('.pane-menu [data-ia=claude]').click();
    check(await until(() => agents().length === i + 1 && agents()[i].status === 'ready'), `agent ${i + 1} ready`);
  }
  for (const s of agents().slice(1)) await window.brique.term.send(s.id, `FICHIER prix.js par ${s.id}`);
  b.update({ tab: 'graph' });
  check(await until(() => legend().includes('1 fichier pour deux IA')), `two AIs on one file: ${legend()}`);
  find('prix.js');
  check(/IA dessus.*#2.*#3/.test(panel()), `who: ${panel()}`);
  document.querySelector('[data-view=parties]').click();
  check(await until(() => part('Achat')?.classList.contains('clash') && /Deux IA sur prix\.js/.test(part('Achat').textContent)), `two AIs on one part: ${part('Achat')?.textContent}`);
  return { ok: errors.length === 0, errors };
})()
