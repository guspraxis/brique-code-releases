// UI stress test for agent terminals. Run with:
//   BRIQUE_FAKE_AGENT=test/fake-agent.js BRIQUE_PROJECTS_ROOT=<tmp>
//   BRIQUE_SCREENSHOT=<png> BRIQUE_SCRIPT=test/ui-terminals.js BRIQUE_DELAY=300 electron .
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const sessions = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent');
  const paneText = (id) => {
    const pane = [...document.querySelectorAll('.pane')].find((p) => p.dataset.id === id);
    return pane ? pane.querySelector('.xterm-rows')?.innerText || '' : null;
  };
  const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await wait(100); } return false; };

  const project = await window.brique.projects.create({ name: 'Stress ' + Date.now() });
  await b.openProject(project, { tab: 'swarm' });
  await wait(300);
  const add = (i = 0) => { document.querySelector('.add-ai').click(); document.querySelectorAll('.pane-menu [data-ia]')[i].click(); };

  // 1. Start five agents.
  for (let i = 0; i < 5; i++) { add(i % 4); await wait(250); }
  check(await until(() => sessions().length === 5 && sessions().every((s) => s.status === 'ready'), 30000), 'five agents ready');
  check(document.querySelectorAll('.pane').length === 5, 'five panes');
  const numbers = sessions().map((s) => s.meta.number);
  check(new Set(numbers).size === 5, `unique numbers ${numbers}`);
  check(sessions().filter((s) => s.meta.role === 'main').length === 1, 'one chief');

  // 2. Each agent gets its own request and answers only in its own pane.
  for (const s of sessions()) window.brique.term.send(s.id, `bonjour-${s.meta.number}`);
  check(await until(() => sessions().every((s) => (paneText(s.id) || '').includes(`Reçu : bonjour-${s.meta.number}`))), 'each pane answered');
  for (const s of sessions()) {
    const others = sessions().filter((o) => o.id !== s.id).map((o) => `bonjour-${o.meta.number}`);
    check(!others.some((t) => (paneText(s.id) || '').includes(t)), `no cross-talk in #${s.meta.number}`);
  }

  // 3. Remove the chief and one helper while another one works.
  const [chief, second, third] = sessions();
  window.brique.term.send(third.id, 'pendant-suppression');
  const stop = (id) => document.querySelector(`.pane[data-id="${id}"] [title="Arrêter cette IA"]`).click();
  stop(chief.id);
  stop(second.id);
  await wait(400);
  check(sessions().length === 3, 'three left');
  check(document.querySelectorAll('.pane').length === 3, 'three panes');
  check(document.querySelectorAll('.xterm').length === 3, `xterm count ${document.querySelectorAll('.xterm').length}`);
  check(sessions().filter((s) => s.meta.role === 'main').length === 1, 'chief promoted');
  check(await until(() => (paneText(third.id) || '').includes('Reçu : pendant-suppression')), 'work continued during removal');

  // 4. A new agent gets a fresh number.
  add(0);
  check(await until(() => sessions().length === 4), 'fourth started');
  const newest = sessions().at(-1);
  check(newest.meta.number === 6, `new number ${newest.meta.number}`);

  // 5. A crashing agent shows the exit bar, others keep going, restart works.
  window.brique.term.send(third.id, 'crash');
  check(await until(() => b.state.sessions.get(third.id)?.status === 'exited'), 'crash detected');
  const before = sessions().length;
  document.querySelector(`.pane[data-id="${third.id}"] .exit-bar button`)?.click();
  check(await until(() => !b.state.sessions.has(third.id) && sessions().length === before), 'restart replaces crashed agent');
  const survivor = sessions()[0];
  window.brique.term.send(survivor.id, 'apres-crash');
  check(await until(() => (paneText(survivor.id) || '').includes('Reçu : apres-crash')), 'survivor still answers');

  // 6. Tabs and home round trip keep terminals and their content.
  b.update({ tab: 'game' }); await wait(200);
  b.update({ tab: 'swarm' }); await wait(300);
  b.update({ view: 'home' }); await wait(300);
  await b.openProject(project, { tab: 'swarm' }); await wait(500);
  check(document.querySelectorAll('.pane').length === sessions().length, 'panes after round trip');
  check((paneText(survivor.id) || '').includes('Reçu : apres-crash'), 'content kept after round trip');
  window.brique.term.send(survivor.id, 'retour');
  check(await until(() => (paneText(survivor.id) || '').includes('Reçu : retour')), 'input works after round trip');

  // 7. Close everything.
  for (const s of sessions()) stop(s.id);
  await wait(400);
  check(sessions().length === 0 && document.querySelectorAll('.xterm').length === 0, 'all closed');
  check(!!document.querySelector('.swarm-empty .agent-pick'), 'empty state shown');
  const alive = await window.brique.term.list(project.id);
  check(alive.length === 0, `main still has ${alive.length} terminals`);
  return { ok: errors.length === 0, errors };
})()
