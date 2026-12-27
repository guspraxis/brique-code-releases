// UI test: « Tâches »: an agent launched on a task takes it, the task moves by itself, and is done when the agent says so.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(80); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const $ = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];
  const col = (id) => all(`.task-col[data-col=${id}] .step-title`).map((x) => x.textContent).join(', ');
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');

  const project = await window.brique.projects.create({ name: 'Boutique' });
  await window.brique.projects.savePlan(project.id, '# Plan\n- [x] Catalogue\n- [ ] Paiement\n  - Fini quand : un achat passe\n- [ ] Contact\n- [ ] Avis\n', await window.brique.projects.getPlan(project.id));
  await b.openProject(project);
  check(await until(() => all('.todo').length === 3 && /1 sur 4/.test($('.projet aside').textContent)), `on the page of the project: ${$('.projet aside')?.textContent}`);
  $('.todo-all').click();
  check(await until(() => col('a-faire') === 'Paiement, Contact, Avis' && col('fini') === 'Catalogue' && !col('en-cours')), `the columns: ${col('a-faire')} / ${col('en-cours')} / ${col('fini')}`);
  check($('.plan-count').textContent === '1 sur 4 finie', $('.plan-count').textContent);

  $('.step[data-n] .step-go').click();
  check(await until(() => col('en-cours') === 'Paiement' && agents().length === 1), `taken: ${col('en-cours')}`);
  check(await until(async () => (await window.brique.history.list(project.id)).some((e) => /Fais cette tâche du plan : « Paiement »[\s\S]*un achat passe[\s\S]*action "finir"/.test(e.request))), 'told what to do, and to say when it is done');
  check(await until(() => /Claude Code #1/.test($('.task-col[data-col=en-cours]').textContent)), 'who does it');

  // A second one, from the page of the project.
  b.update({ tab: 'projet' });
  await until(() => all('.todo-go').length === 2);
  $('.todo-go').click();
  check(await until(() => agents().length === 2 && all('.todo:not(.libre)').length === 2), 'another agent on the next one');
  check(await until(() => all('.agent-card b').some((x) => x.textContent === 'Contact')), `named by its task: ${all('.agent-card b').map((x) => x.textContent)}`);

  // Ticked by its agent, in the plan.
  const plan = await window.brique.projects.getPlan(project.id);
  await window.brique.projects.savePlan(project.id, plan.replace('- [ ] Paiement', '- [x] Paiement'), plan);
  b.update({ tab: 'game' });
  check(await until(() => /Paiement/.test(col('fini'))), `done by itself: ${col('fini')}`);
  $('.step-see').click();
  check(await until(() => b.state.tab === 'swarm' && b.state.focusedId === agents()[1].id), 'its conversation');
  b.update({ tab: 'game' });
  await until(() => $('.plan-make'));
  $('.plan-make').click();
  check(await until(() => agents().length === 3), 'an agent looks for ideas');
  return { ok: errors.length === 0, errors };
})()
