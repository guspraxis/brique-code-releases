// UI test: « Vider l’historique » and « Supprimer ce projet » (home page « … » menu, confirm window, the game's agent
// stopped first, the folder moved to a test Recycle Bin; a game another program keeps open is refused), with fake
// agents. run-ui.js made that game and checks the files afterwards.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const button = (re, root = document) => [...(root?.querySelectorAll('button') || [])].find((x) => re.test(x.textContent) && !x.disabled);
  const toasts = () => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ');
  const agents = (projectId) => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.meta.projectId === projectId);
  const modal = () => document.querySelector('.modal');

  const keep = await window.brique.projects.create({ name: 'Jeu garde' });
  const gone = await window.brique.projects.create({ name: 'Jeu a supprimer' });

  // An agent in each game; the one in the game to delete does a task, for the history.
  for (const p of [keep, gone]) {
    await b.openProject(p, { tab: 'swarm' });
    check(await until(() => document.querySelector('.agent-pick')), `agent choice (${p.id})`);
    document.querySelector('.agent-pick')?.click();
    check(await until(() => agents(p.id)[0]?.status === 'ready'), `agent ready (${p.id})`);
  }
  document.querySelector('.send-bar textarea').value = 'construis une tour rouge';
  document.querySelector('.send-bar .btn').click();
  check(await until(async () => (await window.brique.history.list(gone.id)).some((e) => e.status === 'done'), 15000), 'a finished task in the history');

  // « Vider l’historique »: confirm window, then nothing left.
  b.update({ tab: 'history' });
  check(await until(() => document.querySelectorAll('.history-row').length === 1), 'history row');
  check(await until(() => button(/Vider l’historique/)), 'clear button');
  button(/Vider l’historique/)?.click();
  check(await until(() => /Corbeille de Windows/.test(modal()?.textContent || '')), 'clear confirm window');
  button(/Vider l’historique/, modal())?.click();
  check(await until(() => /Historique vidé/.test(toasts())), `history cleared toast: ${toasts()}`);
  check(await until(() => !document.querySelector('.history-row') && document.querySelector('.history .empty-state')), 'history empty');
  check((await window.brique.history.list(gone.id)).length === 0, 'history file gone');
  check(!button(/Vider l’historique/), 'no clear button once empty');

  // Home: a « … » on every card; a click elsewhere closes its menu.
  b.update({ view: 'home' });
  const card = (id) => document.querySelector(`.project-card-wrap[data-id="${id}"]`);
  const openMenu = async (id = gone.id) => {
    card(id)?.querySelector('.game-menu-btn')?.click();
    return until(() => document.querySelector('.game-menu'));
  };
  check(await until(() => card(gone.id) && card(keep.id) && card('jeu-occupe')), 'all three cards');
  check(document.querySelectorAll('.project-card-wrap .game-menu-btn').length === 3, 'a « … » button on every card');
  check(await openMenu(), 'menu opens');
  document.querySelector('.hero').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  check(await until(() => !document.querySelector('.game-menu')), 'menu closes on a click elsewhere');
  await openMenu();
  check(document.activeElement?.closest('.game-menu'), 'keyboard lands on the menu choice');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check(await until(() => !document.querySelector('.game-menu')), 'Échap closes the menu');
  check(document.activeElement === card(gone.id)?.querySelector('.game-menu-btn'), 'focus back on « … »');

  // « Annuler » changes nothing.
  await openMenu();
  button(/Supprimer ce projet/, document.querySelector('.game-menu'))?.click();
  check(await until(() => modal()), 'confirm window');
  const said = modal()?.textContent || '';
  for (const part of ['Supprimer « Jeu a supprimer » ?', 'Corbeille de Windows', 'le dossier du projet', 'les conversations de Claude', 'L’IA ouverte dans ce projet sera arrêtée avant.',
    'Les conversations de Codex, Gemini, Antigravity et OpenCode restent sur l’ordinateur.']) {
    check(said.includes(part), `confirm window says « ${part} »`);
  }
  button(/Annuler/, modal())?.click();
  check(await until(() => !modal()), 'cancel closes it');
  check((await window.brique.projects.list()).some((p) => p.id === gone.id), 'still there after cancel');

  // « Mettre à la Corbeille »: its agent is stopped first, the folder leaves the games, the other game stays.
  await openMenu();
  button(/Supprimer ce projet/, document.querySelector('.game-menu'))?.click();
  await until(() => modal());
  button(/Mettre à la Corbeille/, modal())?.click();
  check(await until(() => /« Jeu a supprimer » est dans la Corbeille/.test(toasts()), 20000), `removed: ${toasts()} ${modal()?.textContent || ''}`);
  check(/dossier « jeu-a-supprimer »\)\. Pour le récupérer/.test(toasts()), `toast names the folder to restore: ${toasts()}`);
  check(!modal(), 'confirm window closed');
  check(await until(() => !card(gone.id)), 'its card is gone');
  check(await until(() => card(keep.id)), 'the other card stays');
  const games = await window.brique.projects.list();
  check(!games.some((p) => p.id === gone.id) && games.some((p) => p.id === keep.id), `games now: ${games.map((p) => p.id)}`);
  check((await window.brique.term.list(gone.id)).length === 0, 'its agent was stopped');
  check((await window.brique.term.list(keep.id)).filter((s) => s.status !== 'exited').length === 1, 'the other game\'s agent still runs');
  check(agents(gone.id).length === 0 && agents(keep.id).length === 1, 'the window forgot only that agent');
  check(b.state.project === null, 'no game open any more');

  // Only Windows refuses to move a folder in use.
  if (/Windows/.test(navigator.userAgent)) {
    // A game another program works in: its agent is stopped, then a clear refusal; nothing moves, the game stays.
    const busy = (await window.brique.projects.list()).find((p) => p.id === 'jeu-occupe');
    await b.openProject(busy, { tab: 'swarm' });
    check(await until(() => document.querySelector('.agent-pick')), 'agent choice (busy game)');
    document.querySelector('.agent-pick')?.click();
    check(await until(() => agents('jeu-occupe')[0]?.status === 'ready'), 'agent ready (busy game)');
    b.update({ view: 'home' });
    check(await until(() => card('jeu-occupe')), 'busy game card');
    await openMenu('jeu-occupe');
    button(/Supprimer ce projet/, document.querySelector('.game-menu'))?.click();
    await until(() => modal());
    button(/Mettre à la Corbeille/, modal())?.click();
    check(await until(() => /Un programme utilise encore le dossier du projet.*rien n’a été supprimé/.test(modal()?.querySelector('.remove-error')?.textContent || ''), 20000),
      `refusal shown: ${modal()?.textContent || ''} ${toasts()}`);
    check(button(/Mettre à la Corbeille/, modal()), 'can try again');
    check(agents('jeu-occupe')[0]?.status === 'exited', 'its agent shows as stopped');
    check((await window.brique.projects.list()).some((p) => p.id === 'jeu-occupe') && card('jeu-occupe'), 'the busy game stays');
    button(/Annuler/, modal())?.click();
  }

  // Refused: the same game again, ids outside the games; a new game with that name gets another folder.
  for (const id of [gone.id, '../jeu-garde', '..', null]) {
    let refused = false;
    try { await window.brique.deleteGame.remove(id); } catch { refused = true; }
    check(refused, `refused ${id}`);
  }
  const again = await window.brique.projects.create({ name: 'Jeu a supprimer' });
  check(again.id === `${gone.id}-2`, `new game folder: ${again.id}`);
  return { ok: errors.length === 0, errors };
})();
