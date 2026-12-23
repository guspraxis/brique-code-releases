// UI test: tasks written on the board go to AIs, each in its copy, and end in the project.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');
  const column = (id) => [...document.querySelectorAll(`.task-column[data-state="${id}"] .task-said`)].map((x) => x.textContent);
  const names = async () => (await window.brique.versions.list(b.state.project.id)).versions.map((v) => v.message);

  await b.openProject(await window.brique.projects.create({ name: 'Taches' }));
  b.update({ tab: 'tasks' });
  document.querySelector('.task-text').value = 'FICHIER src/a.js un\nFICHIER src/b.js deux\nréponds seulement';
  document.querySelector('.task-add').click();
  check(await until(() => column('a-faire').length === 3), 'three tasks to do');
  document.querySelector('.task-auto').click();
  check(await until(() => column('en-cours').length === 3), `three at once: ${column('en-cours')}`);
  check(await until(() => column('fini').length === 2), `two done: ${column('fini')}`);
  check(await until(() => column('a-relire').length === 1), 'nothing changed: to look at');
  check(agents().every((s) => s.meta.role !== 'main'), 'no chief taken');
  check((await names()).filter((m) => /src\/[ab]\.js/.test(m)).length === 2, `both in the project: ${await names()}`);
  check(await until(() => agents().length === 1), 'the agents of finished tasks are gone');
  document.querySelector('.task-column[data-state="a-relire"] [title="C’est bon"]').click();
  check(await until(() => column('fini').length === 3), 'said good');
  check(await until(() => agents().length === 0), 'its agent too');
  return { ok: errors.length === 0, errors };
})()
