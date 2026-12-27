// UI test: remarks on the lines of a change, « @ » and ↑ in the request box, a waiting request changed or dropped, a
// second AI in its own copy, and the AIs of every project on the left.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(60); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const $ = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];
  const click = async (s) => { if (await until(() => $(s))) $(s).click(); else errors.push(`no ${s}`); };
  const agent = () => b.state.sessions.get(b.state.focusedId);
  const ready = () => until(() => agent()?.status === 'ready');
  const input = () => $('.send-bar textarea');
  const type = (text) => { input().value = text; input().setSelectionRange(text.length, text.length); input().dispatchEvent(new Event('input')); };
  const key = (el, k) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const send = (text) => { type(text); key(input(), 'Enter'); };

  const project = await window.brique.projects.create({ name: 'Mon site de guitare' });
  const other = await window.brique.projects.create({ name: 'Autre' });
  await b.openProject(project, { tab: 'swarm' });
  await click('.agent-pick');
  check(await ready(), 'ready');

  // Remarks on lines.
  send('ajoute un calendrier');
  await click('.review-see');
  check(await until(() => $('.review-diff .can.plus')), 'lines to click');
  const first = $('.review-diff .can.plus');
  const said = first.textContent.slice(1).trim();
  first.click();
  check(await until(() => document.activeElement === $('.diff-note textarea')), 'a box under the line');
  $('.diff-note textarea').value = 'pas ce nom';
  $('.diff-note textarea').dispatchEvent(new Event('input'));
  key($('.diff-note textarea'), 'Enter');
  check($('.diff-said')?.textContent === 'pas ce nom' && $('.diff-bar b').textContent === '1 remarque', `bar: ${$('.diff-bar')?.textContent}`);
  all('.review-diff .can.plus')[1].click();
  await until(() => $('.diff-note textarea'));
  $('.diff-note textarea').value = 'garde cette ligne';
  $('.diff-note textarea').dispatchEvent(new Event('input'));
  check($('.diff-bar b').textContent === '2 remarques', 'two remarks');
  await click('.diff-send');
  const last = () => all('.me').at(-1)?.textContent || '';
  check(await until(() => last().includes('pas ce nom') && last().includes('garde cette ligne')), `sent: ${last()}`);
  check(/calendrier\.js, ligne \d+ : /.test(last()) && last().includes(said), `where: ${last()}`);
  check(await until(() => !$('.diff-note')), 'the remarks leave');
  await until(() => agent()?.status === 'busy', 3000);
  await ready();

  check(!/null|undefined/.test($('.side-new').parentElement.textContent), `left: ${$('.side-new').parentElement.textContent}`);

  // GitHub: a file unticked stays on the PC, also once the box is drawn again.
  await window.brique.depot.init(project.id);
  b.update({ tab: 'github' });
  check(await until(() => all('.git-files input').length > 1), 'the files to choose');
  const count = all('.git-files input').length;
  const box = () => all('.git-files label').find((x) => x.textContent.includes('calendrier.js'));
  box().querySelector('input').click();
  check($('.git-files').parentElement.querySelector('summary').textContent === `Choisir les fichiers (${count - 1} sur ${count})`, 'counted');
  $('.git-text').value = 'le reste';
  $('.git-text').dispatchEvent(new Event('input'));
  const mine = () => all('.git-box button').find((x) => x.textContent === 'Commit local');
  const who = all('.git-box .input').filter((x) => /^Ton /.test(x.placeholder));
  if (who.length) { who[0].value = 'Test'; who[1].value = 'test@example.org'; }
  mine().click();
  check(await until(() => all('.git-files input').length === 1), `left out: ${$('.git-files')?.textContent} ${all('.toast').map((x) => x.textContent)}`);
  check(box() && !box().querySelector('input').checked, 'still unticked');
  box().querySelector('input').click();
  check(await until(() => $('.git-text').value), 'a message proposed');
  mine().click();
  check(await until(() => !$('.git-files')), `then everything: ${$('.git-files')?.textContent} ${all('.toast').map((x) => x.textContent)}`);
  b.update({ tab: 'swarm' });
  await until(() => input());

  // « @ » and ↑.
  type('regarde @calen');
  check(await until(() => $('.file-pick button.on b')?.textContent === 'calendrier.js'), `files: ${$('.file-pick')?.textContent}`);
  key(input(), 'Enter');
  check(input().value === 'regarde calendrier.js ' && $('.file-pick').hidden && $('.attach-chip')?.title === 'calendrier.js', 'reference attached');
  $('.attach-chip button').click();
  check(!$('.attach-chip'), 'reference removed');
  check(all('.me').length === 2, 'not sent by that Enter');
  type('');
  key(input(), 'ArrowUp');
  check(input().value.includes('pas ce nom'), 'the last request is back');
  key(input(), 'ArrowUp');
  check(input().value === 'ajoute un calendrier', `the one before: ${input().value}`);
  key(input(), 'ArrowDown');
  key(input(), 'ArrowDown');
  check(input().value === '', 'and down again');

  // Waiting requests.
  send('ATTENDRE 9 une longue tâche');
  check(await until(() => agent()?.status === 'busy'), 'working');
  for (const text of ['à changer', 'à jeter', 'à garder']) { send(text); await until(() => all('.waits').some((x) => x.textContent === text)); }
  check(all('.waits').length === 3, `waiting: ${all('.waits').map((x) => x.textContent)}`);
  all('.waits')[1].querySelector('.wait-drop').click();
  check(await until(() => all('.waits').length === 2), 'dropped');
  all('.waits')[0].querySelector('.wait-edit').click();
  check(await until(() => input().value === 'à changer' && all('.waits').length === 1), `back in the box: ${input().value} / ${all('.waits').map((x) => x.textContent)} / ${agent()?.status}`);
  type('');
  check(await until(() => agent()?.status === 'busy'), 'still working');

  // Another project meanwhile.
  await b.openProject(other, { tab: 'swarm' });
  const now = (words) => all('.side-now .side-row').find((x) => x.textContent.endsWith(words))?.textContent || '';
  check(await until(() => now('travaille').includes('Mon site de guitare')), `on the left: ${$('.side-now').textContent}`);
  check(await until(() => now('a fini').includes('Mon site de guitare'), 30000), `done: ${$('.side-now').textContent}`);
  $('.side-now .side-row').click();
  check(await until(() => b.state.project?.id === project.id && $('.chat-list .me')), 'its conversation opens');
  check(await until(() => !$('.side-now').textContent), 'read: gone from the list');
  await ready();
  const texts = all('.me').map((x) => x.textContent);
  check(texts.includes('à garder') && !texts.includes('à jeter') && !texts.includes('à changer'), `sent: ${texts}`);
  send('DEMANDER');
  check(await until(() => agent()?.asking), 'it asks');
  await b.openProject(other, { tab: 'swarm' });
  check(await until(() => now('attend ta réponse').includes('Mon site de guitare')), `asks on the left: ${$('.side-now').textContent}`);
  $('.side-now .side-row').click();
  await click('.chat-choices .btn');
  await ready();

  // A second AI, in its own copy.
  b.update({ tab: 'projet' });
  const launch = (text) => { $('.launch textarea').value = text; $('.launch .send-btn').click(); };
  const named = (text) => [...b.state.sessions.values()].find((s) => all('.agent-card').some((c) => c.dataset.id === s.id && c.textContent.includes(text)));
  check(await until(() => $('.copy-offer') && !$('.copy-offer').hidden), 'a copy is offered');
  $('.copy-offer input').click();
  launch('la page contact');
  check(await until(() => b.state.sessions.size === 2 && named('la page contact')?.status === 'ready'), 'a second AI');
  check(named('la page contact')?.meta.espace > 0, `in its copy: ${named('la page contact')?.meta.espace}`);
  $('.copy-offer input').click();
  launch('sans copie');
  check(await until(() => b.state.sessions.size === 3 && named('sans copie')), 'a third one');
  check(!named('sans copie')?.meta.espace, 'not ticked: in the project');
  return { ok: errors.length === 0, errors };
})()
