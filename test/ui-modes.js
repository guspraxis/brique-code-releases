// UI test: Éco / Normal / À fond, for the next agents and for one that runs (fake agents).
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');
  const pick = (el, value) => { el.value = value; el.dispatchEvent(new Event('change')); };
  const head = (s) => document.querySelector(`.pane[data-id="${s.id}"] .mode-menu`);
  const ready = (test) => until(() => agents().some((s) => s.status === 'ready' && test(s)));

  const project = await window.brique.projects.create({ name: `Modes ${Date.now()}` });
  await b.openProject(project);
  const next = document.querySelector('.mode-slot .mode-menu');
  check(next?.value === 'normal', 'Normal by default');
  pick(next, 'eco');
  check(await until(async () => (await window.brique.agents.nextMode()) === 'eco'), 'the choice is kept');
  document.querySelector('.side-new').click();
  document.querySelector('.agent-pick').click();
  check(await ready((s) => s.meta.mode === 'eco'), 'started in Éco');
  const first = agents()[0];
  check(await until(() => head(first)?.value === 'eco'), 'its head says Éco');

  // Another mode: the same agent, in its own conversation; the choice for the next ones stays.
  await window.brique.term.send(first.id, 'bonjour');
  await until(() => agents()[0].status === 'busy', 5000);
  pick(head(first), 'fond');
  check(await until(() => /Attends la fin/.test(document.body.textContent)), 'refused while it works');
  check(await until(() => head(first)?.value === 'eco'), 'the menu goes back');
  await ready(() => true);
  pick(head(first), 'fond');
  check(await ready((s) => s.id !== first.id && s.meta.mode === 'fond'), 'started again in À fond');
  const second = agents()[0];
  check(agents().length === 1 && second.meta.slot === first.meta.slot && second.meta.role === 'main', 'the same agent');
  check(await until(async () => head(second)?.value === 'fond' && (await window.brique.agents.nextMode()) === 'eco', 3000), `each menu says its own mode (${head(second)?.value}, ${next.value})`);

  // « Relancer » and a saved team keep it.
  document.querySelector(`.pane[data-id="${second.id}"] [title^="Relancer"]`).click();
  check(await ready((s) => s.id !== second.id && s.meta.mode === 'fond'), 'kept by « Relancer »');
  const teams = await window.brique.agents.saveTeam({ nom: 'Modes', agents: agents().map((s) => ({ agentId: s.meta.agentId, mode: s.meta.mode })) });
  check(teams.at(-1).agents[0].mode === 'fond', 'kept in a team');
  // The chief's helper works one step below.
  await window.brique.term.send(agents()[0].id, 'FICHIER equipe/demandes/ui.json {"nom":"ui","agent":"auto","tache":"Fais le menu."}');
  check(await until(() => agents().some((s) => s.meta.teamName === 'ui' && s.meta.mode === 'normal')), 'helper one step below');

  // « Pause » then « Reprendre ».
  const button = (re) => [...document.querySelectorAll('button')].find((x) => re.test(x.textContent) && x.offsetParent);
  document.querySelector('[title^="Plus : "]').click();
  button(/^Pause/).click();
  button(/^Mettre en pause/)?.click();
  check(await until(() => button(/Reprendre la session/)), 'paused');
  button(/Reprendre la session/)?.click();
  check(await ready((s) => s.meta.role === 'main' && s.meta.mode === 'fond'), 'kept by « Reprendre »');
  await window.brique.agents.nextMode('normal');
  return { ok: errors.length === 0, errors };
})()
