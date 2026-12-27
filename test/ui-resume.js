// UI test: « Reprendre » and « Relancer » bring each agent back in its OWN conversation, with its role, team name and
// number (run-ui.js resumeGames made the games; RESUME_IDS are their conversations). Before, every agent continued the
// game folder's latest conversation. The fake agent prints the conversation it was asked for (agents.js sessionArgs).
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.meta.projectId === b.state.project?.id);
  const flat = (text) => text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\s+/g, '');
  const seen = async (id, text) => flat((await window.brique.term.snapshot(id))?.buffer || '').includes(flat(text));
  const saved = async (id) => (await window.brique.projects.list()).find((p) => p.id === id)?.agents || [];
  const resumeButton = () => [...document.querySelectorAll('button')].find((x) => x.textContent === 'Reprendre là où j’en étais');

  // The agents the main process runs for a game (what the window shows could hide a second copy).
  const running = async (id) => (await window.brique.term.list(id)).filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');

  // 1. The game with a chief and two helpers: « Reprendre » brings back the chief and the helper with unfinished work.
  // Pressed twice, and by the tablet at the same time (its call reaches the same main process): each agent once.
  const donjon = (await window.brique.projects.list()).find((p) => p.id === 'donjon');
  check(Boolean(donjon), 'test game found');
  await b.openProject(donjon, { tab: 'swarm' });
  check(await until(() => resumeButton() && resumeButton().style.display !== 'none'), '« Reprendre » shown');
  resumeButton()?.click();
  resumeButton()?.click();
  const tablet = window.brique.term.resumePlan('donjon');
  check(await until(() => agents().length === 2 && agents().every((s) => s.status === 'ready')), `two agents back (${agents().length})`);
  check(await tablet === null, 'the other screen waits for this one, then has nothing to start');
  await wait(800);
  check(agents().length === 2, `the helper without a task stays closed (${agents().length})`);
  check((await running('donjon')).length === 2, `no agent started twice (${(await running('donjon')).length})`);
  const chief = agents().find((s) => s.meta.role === 'main');
  const helper = agents().find((s) => s.meta.role === 'helper');
  check(chief?.meta.number === 1 && chief?.meta.slot === 'chef1', `chief keeps its number and record: ${chief?.meta.number} ${chief?.meta.slot}`);
  check(helper?.meta.number === 2 && helper?.meta.teamName === 'interface', `helper keeps its number and team: ${helper?.meta.number} ${helper?.meta.teamName}`);
  check(await until(() => seen(chief?.id, `session reprise ${RESUME_IDS.chief}`)), 'the chief continues its conversation after /clear, not the old one');
  check(!(await seen(chief?.id, RESUME_IDS.old)), 'the chief never reopens the conversation it cleared');
  check(await until(() => seen(helper?.id, `session reprise ${RESUME_IDS.ui}`)), 'the helper continues its own conversation');
  check(await seen(helper?.id, 'case aide1'), 'BRIQUE_SLOT passed to the agent');
  let list = await saved('donjon');
  check(list.length === 2 && list.map((r) => r.slot).sort().join() === 'aide1,chef1', `game list: ${list.map((r) => r.slot)}`);
  // The window (and the tablet) cannot set the game's agents: their slots name files « Reprendre » writes or deletes.
  await window.brique.projects.update('donjon', { description: 'Un donjon', agents: [{ slot: '..\\..\\..\\x', agentId: 'claude', legacy: true, role: 'main' }] });
  list = await saved('donjon');
  check(list.map((r) => r.slot).sort().join() === 'aide1,chef1', `agents not taken from the window: ${list.map((r) => r.slot)}`);

  // 2. « Relancer » the helper: same conversation, same role, team name and number; the chief stays the chief.
  document.querySelector(`.pane[data-id="${helper?.id}"] [title="Relancer (reprend la conversation)"]`)?.click();
  check(await until(() => !b.state.sessions.has(helper?.id) && agents().length === 2 && agents().every((s) => s.status === 'ready')), 'helper relaunched');
  const again = agents().find((s) => s.id !== chief?.id);
  check(again?.meta.role === 'helper' && again?.meta.teamName === 'interface' && again?.meta.number === 2, `relaunched helper: ${again?.meta.role} ${again?.meta.teamName} #${again?.meta.number}`);
  check(await until(() => seen(again?.id, `session reprise ${RESUME_IDS.ui}`)), 'relaunched in its own conversation');
  check(agents().filter((s) => s.meta.role === 'main').length === 1, 'one chief');

  // 3. A new agent gets a new conversation of its own; closed, it leaves the game's list.
  document.querySelector('.add-ai').click();
  document.querySelector('.pane-menu [data-ia=claude]').click();
  check(await until(() => agents().length === 3 && agents().every((s) => s.status === 'ready')), 'third agent ready');
  const third = agents().find((s) => s.id !== chief?.id && s.id !== again?.id);
  check(third?.meta.role === 'helper', `new agent is a helper: ${third?.meta.role}`);
  check(await until(() => seen(third?.id, 'session nouvelle ')), 'new agent starts its own conversation (--session-id)');
  list = await saved('donjon');
  check(list.length === 3 && list.find((r) => r.slot === third?.meta.slot)?.sessionId, `new record with its id: ${JSON.stringify(list.map((r) => r.slot))}`);
  document.querySelector(`.pane[data-id="${third?.id}"] [title="Arrêter cette IA"]`)?.click();
  check(await until(async () => (await saved('donjon')).length === 2), 'closed agent left the list');

  // 4. Closing the chief while the helper runs: the helper becomes the chief, in the window and in the game's list.
  document.querySelector(`.pane[data-id="${chief?.id}"] [title="Arrêter cette IA"]`)?.click();
  check(await until(() => agents().length === 1 && agents()[0].meta.role === 'main'), 'helper promoted in the window');
  check(await until(async () => { const l = await saved('donjon'); return l.length === 1 && l[0].slot === 'aide1' && l[0].role === 'main'; }), `helper promoted in the list: ${JSON.stringify(await saved('donjon'))}`);
  for (const s of agents()) document.querySelector(`.pane[data-id="${s.id}"] [title="Arrêter cette IA"]`)?.click();
  check(await until(() => agents().length === 0), 'all closed');

  // 5. A game saved by an older Brique (names only): one chief continues the latest conversation, as before; not three.
  b.update({ view: 'home' });
  await wait(300);
  const ancien = (await window.brique.projects.list()).find((p) => p.id === 'ancien');
  await b.openProject(ancien, { tab: 'swarm' });
  check(await until(() => resumeButton() && resumeButton().style.display !== 'none'), '« Reprendre » shown for the old game');
  resumeButton()?.click();
  resumeButton()?.click();
  check(await until(() => agents().length === 1 && agents()[0].status === 'ready'), `one agent for the old game (${agents().length})`);
  await wait(800);
  check(agents().length === 1, `still one (${agents().length})`);
  check((await running('ancien')).length === 1, `one program continues the latest conversation (${(await running('ancien')).length})`);
  check(agents()[0]?.meta.role === 'main', 'it is the chief');
  check(await until(() => seen(agents()[0]?.id, 'session reprise de la dernière')), 'it continues the latest conversation (--continue)');
  list = await saved('ancien');
  check(list.length === 1 && typeof list[0] === 'object' && list[0].slot, `old list now a record: ${JSON.stringify(list)}`);
  for (const s of agents()) document.querySelector(`.pane[data-id="${s.id}"] [title="Arrêter cette IA"]`)?.click();
  return { ok: errors.length === 0, errors };
})()
