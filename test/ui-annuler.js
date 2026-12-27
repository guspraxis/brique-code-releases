// UI test: « Annuler son dernier travail » on an agent's head, put back again, the same lines changed since; its tokens.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');
  const names = async () => (await window.brique.versions.list(b.state.project.id)).versions.map((v) => v.message);
  const files = async () => (await window.brique.files.list(b.state.project.id, 'src').catch(() => [])).map((f) => f.name);
  const pane = (s) => document.querySelector(`.pane[data-id="${s.id}"]`);
  const undo = (s) => pane(s).querySelector('.pane-undo');
  const say = async (s, text, name) => {
    await until(() => s.status === 'ready');
    await window.brique.term.send(s.id, text);
    check(await until(async () => (await names())[0]?.includes(name)), `${name} is a version: ${await names()}`);
  };
  // The menu says what can be done once the agent is quiet.
  const open = async (s, label) => until(async () => {
    if (!pane(s).querySelector('.pane-menu').hidden) pane(s).querySelector('.pane-more').click();
    pane(s).querySelector('.pane-more').click();
    await wait(400);
    return undo(s).textContent === label && undo(s).disabled === (label === 'Rien à annuler');
  }, 30000);

  await b.openProject(await window.brique.projects.create({ name: 'Annuler' }), { tab: 'swarm' });
  document.querySelector('.agent-pick').click();
  check(await until(() => agents()[0]?.status === 'ready'), 'chief ready');
  document.querySelector('.add-ai').click();
  document.querySelector('.pane-menu [data-ia=claude]').click();
  check(await until(() => agents().length === 2 && agents()[1].status === 'ready'), 'second ready');
  const [chief, second] = agents();
  check(await open(chief, 'Rien à annuler'), 'nothing to undo yet');

  await say(second, 'FICHIER src/menu.js menu', 'menu.js');
  await say(chief, 'FICHIER src/chef.js chef', 'chef.js');
  check(await open(second, 'Annuler son dernier travail'), `undo offered: ${undo(second).textContent}`);
  undo(second).click();
  check(document.querySelector('.undo-files')?.textContent === 'src/menu.js est supprimé', `files said: ${document.querySelector('.undo-files')?.textContent}`);
  document.querySelector('.undo-yes')?.click();
  check(await until(async () => !(await files()).includes('menu.js')), 'its file is gone');
  check((await files()).includes('chef.js'), 'the other work stays');
  check((await names())[0].startsWith('Annulé : '), `a version says it: ${await names()}`);

  check(await open(second, 'Remettre son travail'), `put back offered: ${undo(second).textContent}`);
  undo(second).click();
  document.querySelector('.undo-yes')?.click();
  check(await until(async () => (await files()).includes('menu.js')), 'its file is back');

  // Same lines changed since: said, nothing moves.
  await say(chief, 'FICHIER src/menu.js autre', 'src/menu.js autre');
  check(await open(second, 'Annuler son dernier travail'), 'undo offered again');
  undo(second).click();
  check(document.querySelector('.undo-conflict')?.textContent === 'src/menu.js', 'conflict said');
  [...document.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'Ouvrir l’historique')?.click();
  check(b.state.tab === 'history', 'history opened');
  b.update({ tab: 'swarm' });

  // Tokens: shown when known only.
  check(pane(chief).querySelector('.tokens').style.display === 'none', 'no tokens invented');
  chief.meta.tokens = { input: 40000, output: 5200, cached: 1200000, cost: 0.42, tasks: 3 };
  b.update({ sessions: b.state.sessions });
  check(pane(chief).querySelector('.tokens').textContent === '45 k tokens', 'tokens shown');
  check(/0,42 \$/.test(pane(chief).querySelector('.tokens').title), 'price in the tooltip');
  return { ok: errors.length === 0, errors };
})()
