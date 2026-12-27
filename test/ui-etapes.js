// UI test: steps that wait for nothing go to several AIs at once, each in its copy, and end in the project.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');
  const steps = (state) => [...document.querySelectorAll(`.step.${state} .step-title`)].map((x) => x.textContent);
  const names = async () => (await window.brique.versions.list(b.state.project.id)).versions.map((v) => v.message);

  await b.openProject(await window.brique.projects.create({ name: 'Etapes' }), { tab: 'swarm' });
  b.update({ tab: 'game' });
  const form = document.querySelector('.step-new');
  form.querySelector('.step-text').value = '- FICHIER src/a.js un\n- FICHIER src/b.js deux\n- réponds seulement';
  form.querySelector('.step-order').value = 'rien';
  form.querySelector('.step-save').click();
  check(await until(() => steps('libre').length === 3), `three steps: ${steps('libre')}`);
  document.querySelector('.pilot-launch').click();
  await until(() => document.querySelector('.pilot-go'));
  document.querySelector('.pilot-go').click();
  check(await until(() => steps('en-cours').length === 3), `three at once: ${steps('en-cours')}`);
  check(document.querySelector('.pilot-launch').hidden, 'one launch at a time');
  check(await until(() => steps('faite').length === 2), `two done: ${steps('faite')}`);
  check(await until(() => steps('a-relire').length === 1), 'nothing changed: to look at');
  check(agents().every((s) => s.meta.role !== 'main'), 'no chief taken');
  check((await names()).filter((m) => /src\/[ab]\.js/.test(m)).length === 2, `both in the project: ${await names()}`);
  check(await until(() => agents().length === 1), 'the agents of finished steps are gone');
  [...document.querySelectorAll('.step.a-relire button')].find((x) => x.textContent === 'C’est bon').click();
  check(await until(() => steps('faite').length === 3), 'said good');
  check(await until(() => agents().length === 0), 'its agent too');
  return { ok: errors.length === 0, errors };
})()
