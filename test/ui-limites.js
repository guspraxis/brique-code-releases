// UI test: an agent at its subscription's limit waits; it goes on when told, or another AI takes its task.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');
  const flat = (text) => text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\s+/g, '');
  const seen = async (s, text) => flat((await window.brique.term.snapshot(s.id))?.buffer || '').includes(flat(text));
  const bar = (s) => document.querySelector(`.pane[data-id="${s.id}"] .limit-bar`);
  const shown = (s) => bar(s)?.style.display === 'flex';
  const press = (s, label) => [...bar(s).querySelectorAll('button')].find((x) => x.textContent.startsWith(label))?.click();

  await b.openProject(await window.brique.projects.create({ name: 'Limites' }), { tab: 'swarm' });
  document.querySelector('.agent-pick').click();
  check(await until(() => agents()[0]?.status === 'ready'), 'chief ready');
  document.querySelector('.add-ai').click();
  document.querySelector('.pane-menu [data-ia=claude]').click();
  check(await until(() => agents().length === 2 && agents()[1].status === 'ready'), 'second agent ready');
  const second = agents()[1];

  await window.brique.term.send(second.id, 'LIMITE');
  check(await until(() => shown(second)), 'limit shown');
  check(/Reprise toute seule/.test(bar(second)?.textContent), `the bar says when: ${bar(second)?.textContent}`);
  await window.brique.term.ask(second.id, 'FICHIER src/apres.js après');
  await wait(1500);
  check(!(await seen(second, 'Reçu : FICHIER src/apres.js')), 'a request waits for the limit to be over');
  press(second, 'Reprendre');
  check(await until(() => seen(second, 'Reçu : Ta limite')), 'it goes on');
  check(await until(() => seen(second, 'Reçu : FICHIER src/apres.js')), 'then what waited');
  check(!shown(second), 'no bar any more');

  // Another AI takes over, in the same copy, with the request.
  await until(() => second.status === 'ready');
  await wait(1000);
  await window.brique.term.send(second.id, 'LIMITE');
  check(await until(() => shown(second) && bar(second).querySelectorAll('button').length > 1), `another AI is offered: ${bar(second)?.textContent}`);
  press(second, 'Passer à');
  check(await until(() => !agents().some((s) => s.id === second.id) && agents().length === 2), 'the other one replaced it');
  const next = agents().find((s) => s.meta.role !== 'main');
  check(next && next.meta.agentId !== second.meta.agentId, 'another brand');
  check(next?.meta.espace === second.meta.espace, 'same copy');
  check(await until(() => next && seen(next, 'Tu prends la suite de')), 'it reads the summary');
  check(await until(() => next && seen(next, 'Sa demande : LIMITE')), 'with the request');

  // By itself, when the person chose so.
  await window.brique.agents.setRelay(true);
  const chief = agents().find((s) => s.meta.role === 'main');
  await window.brique.term.send(chief.id, 'LIMITE');
  check(await until(() => !agents().some((s) => s.id === chief.id) && agents().length === 2), 'relay by itself');
  check(agents().some((s) => s.meta.role === 'main'), 'still a chief');
  return { ok: errors.length === 0, errors };
})()
