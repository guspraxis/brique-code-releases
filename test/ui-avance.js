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
  await b.openProject(un);
  check(await until(() => all().length === 1 && all()[0].status === 'ready'), 'ready without a click');
  const first = all()[0];
  check(first.meta.agentId === 'claude' && first.meta.prete && (await saved(un.id)).length === 0, 'in no list yet');

  // Another project: the unused one leaves.
  await b.openProject(deux);
  check(await until(() => all().length === 1 && all()[0].meta.projectId === deux.id && all()[0].status === 'ready'), `one, in the project that is open: ${all().map((s) => s.meta.projectId)}`);

  // Another AI picked under the box: in its place.
  const pick = $('.send-tools select');
  check([...pick.options].some((o) => o.value === 'codex'), 'the AIs can be picked');
  pick.value = 'codex';
  pick.dispatchEvent(new Event('change'));
  check(await until(() => all().length === 1 && all()[0].meta.agentId === 'codex' && all()[0].status === 'ready'), 'Codex instead');
  check(!all()[0]?.meta.prete && (await saved(deux.id)).length === 1, 'picked by the person: kept');

  // Used: it stays when another project opens, and it is the one ready next time.
  await b.openProject(un);
  check(await until(() => all().some((s) => s.meta.projectId === un.id && s.status === 'ready')), 'ready again');
  check(all().some((s) => s.meta.projectId === deux.id), 'the chosen one stays');
  $('.send-bar textarea').value = 'bonjour';
  $('.send-btn').click();
  check(await until(async () => (await saved(un.id)).length === 1), 'its first request puts it in the list');
  check(all().filter((s) => s.meta.projectId === un.id).length === 1, 'the same AI, not a second one');

  await window.brique.term.ahead(false);
  const trois = await window.brique.projects.create({ name: 'Trois' });
  await b.openProject(trois);
  await new Promise((r) => setTimeout(r, 1200));
  check(!all().some((s) => s.meta.projectId === trois.id), 'turned off');
  await window.brique.term.ahead(true);
  return { ok: errors.length === 0, errors };
})()
