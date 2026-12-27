// UI test: a game opened from a friend's .zip (Accueil › Ouvrir un projet partagé; the test gives the file, no file
// window). Until the person says they looked at it, its agents ask before acting: the import toast and the
// bar under the tabs say so, with « J’ai regardé ce projet, mes IA peuvent agir seules ». Antigravity and OpenCode do
// not start meanwhile. An agent asking the person shows « Attend ta réponse », and Brique types nothing into its
// question: its note goes once the person answered. The files written after the yes are checked by run-ui.js.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await wait(100); } return null; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const TRUST = 'J’ai regardé ce projet, mes IA peuvent agir seules';
  const flat = (text) => text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\s+/g, '');
  const seen = async (id, text) => flat((await window.brique.term.snapshot(id))?.buffer || '').includes(flat(text));
  const toastWith = (text) => [...document.querySelectorAll('.toast')].find((t) => t.textContent.includes(text));
  const bar = () => document.querySelector('.shared-notice');
  const barShown = () => bar() && bar().style.display !== 'none';
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');

  // 1. Accueil › Ouvrir un projet partagé: the toast says why the agents ask, with the button; the game opens with the bar.
  b.update({ view: 'home' });
  const importBtn = await until(() => [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Ouvrir un projet partagé')));
  importBtn?.click();
  const toast = await until(() => toastWith('tes IA te demandent avant d’agir'));
  check(toast, 'import toast');
  check(toast?.querySelector('button')?.textContent.includes(TRUST), 'button in the import toast');
  check(await until(() => b.state.view === 'workspace' && b.state.project?.untrustedImport === true), 'shared game opened, not looked at yet');
  check(await until(() => barShown() && bar().textContent.includes(TRUST)), 'bar under the tabs');
  const projectId = b.state.project?.id;

  // 2. Antigravity and OpenCode would act without asking: they wait.
  for (const agentId of ['agy', 'opencode']) {
    let message = '';
    try {
      const s = await window.brique.term.startAgent({ projectId, agentId, cols: 80, rows: 24 });
      await window.brique.term.kill(s.id);
    } catch (err) { message = err.message; }
    check(/sans te demander/.test(message) && message.includes("J’ai regardé ce projet"), `${agentId} refused: ${message}`);
  }

  // 3. A Claude agent asks the person: « Attend ta réponse », and Brique's note waits for the answer.
  b.update({ tab: 'swarm' });
  document.querySelector('.add-ai').click();
  document.querySelector('.pane-menu [data-ia=claude]').click();
  check(await until(() => agents()[0]?.status === 'ready'), 'agent ready');
  const agent = agents()[0];
  const label = () => document.querySelector(`.pane[data-id="${agent?.id}"] .state`)?.textContent || '';
  await window.brique.term.send(agent.id, 'DEMANDER');
  check(await until(() => label().includes('Attend ta réponse')), `asking label: ${label()}`);
  const chip = () => document.getElementById('titlebar-status')?.textContent || '';
  check(chip().includes('1 agent attend ta réponse'), `top bar: ${chip()}`);
  await window.brique.term.tell(projectId, agent.meta.tag, 'NOTE pendant la question');
  check(await until(() => label().includes('1 en attente')), `note waiting: ${label()}`);
  await wait(2500);
  check(label().includes('Attend ta réponse'), `still asking: ${label()}`);
  window.brique.term.write(agent.id, '1');
  check(await until(() => seen(agent.id, 'Réponse : oui')), 'answered');
  check(await until(() => seen(agent.id, 'Reçu : NOTE pendant la question')), 'the note goes once the person answered');
  check(!(await seen(agent.id, 'Tapé pendant la question')), 'nothing typed into the question');

  // 4. « J’ai regardé ce projet… »: the bar goes; an open agent may ask until restarted (said in the toast).
  bar()?.querySelector('button')?.click();
  check(await until(() => !barShown()), 'bar gone');
  const done = await until(() => toastWith('C’est noté'));
  check(done?.textContent.includes('Celles déjà ouvertes peuvent encore te demander'), `trust toast: ${done?.textContent}`);
  check(b.state.project?.untrustedImport === false, 'game no longer marked');
  try {
    const s = await window.brique.term.startAgent({ projectId, agentId: 'agy', cols: 80, rows: 24 });
    await window.brique.term.kill(s.id);
  } catch (err) { errors.push(`Antigravity after the yes: ${err.message}`); }
  // Opened again: no bar.
  await b.openProject({ id: projectId }, { tab: 'swarm' });
  await wait(300);
  check(b.state.project?.untrustedImport === false && !barShown(), 'no bar once looked at');
  return { ok: errors.length === 0, errors, projectId };
})()
