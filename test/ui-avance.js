// UI test: « IA prête d'avance »: an AI waits when a project opens, leaves no trace when it is not used.
(async () => {
  const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 80)); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const $ = (s) => document.querySelector(s);
  const all = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent');
  const saved = async (id) => (await window.brique.projects.list()).find((p) => p.id === id).agents || [];

  const un = await window.brique.projects.create({ name: 'Un' });
  const deux = await window.brique.projects.create({ name: 'Deux' });
  await b.openProject(un, { tab: 'swarm' });
  check(await until(() => all().length === 1 && all()[0].status === 'ready'), 'ready without a click');
  const first = all()[0];
  check(first.meta.agentId === 'claude' && first.meta.prete && (await saved(un.id)).length === 0, 'in no list yet');

  // Another project: the unused one leaves.
  await b.openProject(deux, { tab: 'swarm' });
  check(await until(() => all().length === 1 && all()[0].meta.projectId === deux.id && all()[0].status === 'ready'), `one, in the project that is open: ${all().map((s) => s.meta.projectId)}`);

  // Another AI picked under the box: in its place.
  $('.composer-mine .ai-pick').click();
  $('.pane-menu [data-ia=codex]').click();
  check(await until(() => all().length === 1 && all()[0].meta.agentId === 'codex' && all()[0].status === 'ready'), 'Codex instead');
  check(!all()[0]?.meta.prete && (await saved(deux.id)).length === 1, 'picked by the person: kept');

  // Used: it stays when another project opens, and it is the one ready next time.
  await b.openProject(un, { tab: 'swarm' });
  check(await until(() => all().some((s) => s.meta.projectId === un.id && s.status === 'ready')), 'ready again');
  check(all().some((s) => s.meta.projectId === deux.id), 'the chosen one stays');
  $('.send-bar textarea').value = 'bonjour';
  $('.send-btn').click();
  check(await until(async () => (await saved(un.id)).length === 1), 'its first request puts it in the list');
  check(all().filter((s) => s.meta.projectId === un.id).length === 1, 'the same AI, not a second one');

  // From the page of the project: the one ready is not shown, and does the first request.
  const quatre = await window.brique.projects.create({ name: 'Quatre' });
  await b.openProject(quatre);
  const here = () => all().filter((s) => s.meta.projectId === quatre.id);
  check(await until(() => here().length === 1 && here()[0].status === 'ready'), 'ready there too');
  const mine = here()[0];
  check($('.agents-none') && !$('.agent-card'), 'not shown as an agent');
  $('.launch textarea').value = 'à toi';
  $('.launch .send-btn').click();
  check(await until(() => $('.agent-card')?.dataset.id === mine.id), 'the one ready was used');

  await window.brique.term.ahead(false);
  const trois = await window.brique.projects.create({ name: 'Trois' });
  await b.openProject(trois, { tab: 'swarm' });
  await new Promise((r) => setTimeout(r, 1200));
  check(!all().some((s) => s.meta.projectId === trois.id), 'turned off');
  await window.brique.term.ahead(true);
  return { ok: errors.length === 0, errors };
})()
