// UI test: a conversation started from the home page (its folder is made at the first message), the four modes, a mock-up
// done again then accepted, and the conversation deleted.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(80); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const $ = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];
  const click = async (s) => { if (await until(() => $(s) && !$(s).disabled)) $(s).click(); else errors.push(`no ${s}`); };
  const agent = () => b.state.sessions.get(b.state.focusedId);
  const mode = async (id) => { await click('.pick-btn.droits-btn'); await click(`.droits-${id}`); };
  const shows = (text) => $('.pick-btn.droits-btn')?.textContent === text;

  // Nothing written: nothing made.
  await click('.home-send');
  check($('.lieu-new.on') && $('.open-folder') && $('.open-github'), 'where to work');
  check((await window.brique.projects.list()).length === 0, 'no folder yet');
  await mode('plan');
  check(await until(() => shows('Plan')), 'Plan');
  $('.composer textarea').value = 'Un site de cours de guitare avec calendrier';
  await click('.home-send');
  check(await until(() => b.state.project), 'a folder is made');
  const project = b.state.project;
  check(project?.id === 'cours-guitare-calendrier', `its name: ${project?.id}`);
  check(await until(() => $('.me')?.textContent.includes('cours de guitare') && !$('.me').textContent.includes('Brique :')), 'the request is shown');
  check(agent()?.meta.droits === 'plan' && shows('Plan'), `started in Plan: ${agent()?.meta.droits}`);

  // The plan is accepted: the same AI goes on in Auto.
  await click('.plan-go');
  check(await until(() => all('.me').some((x) => x.textContent.includes('Fais ce plan.')) && agent()?.meta.droits === 'auto' && shows('Auto')), 'the plan is done in Auto');
  // Another plan, kept as steps this time; then a request made into steps right away.
  const asked = (text) => until(() => all('.me').at(-1)?.textContent.includes(text));
  await until(() => agent()?.status === 'ready');
  await mode('plan');
  await until(() => agent()?.meta.droits === 'plan');
  $('.send-bar textarea').value = 'et des avis';
  $('.send-bar .btn.primary').click();
  await until(() => agent()?.status === 'busy');
  await until(() => agent()?.status === 'ready');
  await click('.plan-keep');
  check(await asked('memoire-ia/plan.md') && agent()?.meta.droits === 'auto', 'its steps are written in the plan');
  await until(() => agent()?.status === 'ready');
  $('.send-bar textarea').value = 'un forum';
  await click('.plan-ask');
  check(await asked('Ce que je veux : un forum'), `a request made into steps: ${all('.me').at(-1)?.textContent}`);
  await mode('bypass');
  check(agent()?.meta.droits === 'auto' && $('.bypass-yes'), 'Bypass asks first');
  await click('.bypass-yes');
  check(await until(() => agent()?.meta.droits === 'bypass' && $('.pick-btn.risky')), 'Bypass');
  await mode('demander');
  check(await until(() => agent()?.meta.droits === 'demander' && shows('Demander')), 'Demander');
  check(await window.brique.agents.nextDroits() === 'plan', 'the next conversations keep their own choice');

  // A mock-up: done again with a picture, then accepted.
  await window.brique.files.write(project.id, 'montre-1.txt', 'x', null);
  check(await until(() => $('.ask-visual iframe')), 'the mock-up opens by itself');
  check(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{48}$/.test($('.ask-visual iframe')?.src) && $('.ask-visual iframe').getAttribute('sandbox') === 'allow-scripts', 'kept apart from Brique');
  $('.modal [title="Fermer"]').click();
  check(await until(() => $('.ask-line')?.textContent.includes('Cette page te va ?')), 'closed: it can be opened again');
  await click('.ask-line .btn');
  await click('.ask-again');
  const data = new DataTransfer();
  data.items.add(new File([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))], 'modele.png', { type: 'image/png' }));
  $('.ask-note').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  check(await until(() => $('.ask-redo .attach-chip')), 'a picture is pasted');
  $('.ask-note').value = 'Plus coloré';
  await click('.ask-send');
  const answer = async (n) => { let t = ''; await until(async () => { t = (await window.brique.files.read(project.id, `reponse-${n}.txt`).catch(() => null))?.text || ''; return t; }); return t; };
  const first = await answer(1);
  check(first.includes('REFASSES') && first.includes('Plus coloré') && first.includes('pieces-jointes/'), `the AI is told: ${first}`);
  await window.brique.files.write(project.id, 'montre-2.txt', 'x', null);
  check(await until(() => $('.ask-visual iframe')), 'the next one');
  await click('.ask-yes');
  check((await answer(2)).includes('VALID'), 'accepted');
  check(await until(() => $('.ask-line')?.style.display === 'none'), 'nothing waits any more');

  // Deleted: its AI stops, the project stays.
  await until(() => agent()?.status === 'ready', 20000);
  check(await until(() => all('.side-talks .side-line').length === 1 && $('.side-project, .side-line .game-menu-btn')), 'on the left, with its project');
  await click('.side-talks .side-act:not(.side-edit)');
  await click('.forget-yes');
  check(await until(() => !$('.modal') && !all('.side-talks .side-row').length), `gone: ${all('.side-talks .side-row').map((x) => x.textContent)} ${all('.toast').map((x) => x.textContent)}`);
  check((await window.brique.fil.list(project.id)).length === 0 && ![...b.state.sessions.values()].some((s) => s.status !== 'exited'), 'its AI is stopped');
  check((await window.brique.projects.list()).length === 1, 'the project stays');
  let refused = false;
  try { await window.brique.fil.remove(project.id, '../../x'); } catch { refused = true; }
  check(refused, 'only a conversation of the project');
  return { ok: errors.length === 0, errors };
})()
