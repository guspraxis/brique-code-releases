// UI test: a conversation with a fake Claude: the request, what it does, its answer, the changed files, a question,
// an old conversation opened again, and the terminals one click away.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(80); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const $ = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];
  const agent = () => b.state.sessions.get(b.state.focusedId);
  const click = async (s) => { if (await until(() => $(s))) $(s).click(); else errors.push(`no ${s}`); };
  const send = (text) => { $('.send-bar textarea').value = text; $('.send-bar .btn.primary').click(); };

  const project = await window.brique.projects.create({ name: 'Mon site de guitare' });
  await window.brique.projects.create({ name: 'Autre' });
  await b.openProject(project);
  check($('.head-path').textContent === project.dir, 'the folder is shown');
  check($('.hud .head-path') && $('.head-run').textContent === 'Lancer' && $('.head-github'), 'open, run, GitHub');
  check(await until(() => all('.side-row.project').length === 2), 'the projects on the left');

  await click('.agent-pick');
  check(await until(() => $('.chat-welcome')), 'an empty conversation');
  check(await until(() => agent()?.status === 'ready'), 'ready');
  send('ATTENDRE 3 ajoute un calendrier');
  check(await until(() => $('.me')?.textContent.includes('ajoute un calendrier')), 'the request is shown');
  check(await until(() => $('.chat-now .chat-stop')), 'working, with a way to stop');
  check(await until(() => $('.review')), 'the changed files');
  const acts = () => all('.turn:last-child .act-line').map((x) => x.textContent);
  check(acts()[0]?.startsWith('A lu 1 fichier, a fait 1 recherche'), `readings together: ${acts()}`);
  check(acts().some((x) => x.includes('calendrier.js+3−1')) && acts().some((x) => x.includes('12 tests réussis')), `actions: ${acts()}`);
  check($('.md table td')?.textContent === 'Lundi' && $('.md li code')?.textContent === 'calendrier.js' && $('.md-code pre')?.textContent.includes("reserver('lundi')"), 'the answer is laid out');
  await click('.review-see');
  check(await until(() => $('.review-diff .diff-file .plus')), 'the lines of the changes');
  check($('.review-head b').textContent === '1 fichier modifié', `review: ${$('.review')?.textContent}`);
  check(all('.chat-now, .me.sending').length === 0, 'nothing left waiting');
  check($('.chat-proof.ok')?.textContent === 'Testé : 12 tests réussis', `proof: ${$('.chat-proof')?.textContent}`);

  // Where the time went, and another AI's look at it, in « … ».
  $('.chat-times summary').click();
  check($('.chat-times').textContent.includes('L’IA réfléchit et écrit') && $('.chat-times').textContent.includes('Démarrage'), `times: ${$('.chat-times')?.textContent}`);
  const ask = () => all('.chat-head .pane-menu [role=menuitem]').find((x) => x.textContent === 'Faire relire par une autre IA');
  check(ask(), 'the second look is in the menu');
  ask()?.click();
  check(await until(() => all('.toast').some((x) => x.textContent.includes('a relu : rien à corriger')), 20000), `second look: ${all('.toast').map((x) => x.textContent)}`);

  send('encore un jour');
  check(await until(() => all('.me').length === 2 && all('.review').length === 2, 20000), 'a second request below the first');
  check($('.turn .chat-way summary')?.textContent.includes('1 fichier modifié'), 'the first one folded, not lost');
  check(all('.review-undo').length === 1, 'only the last work can be taken back');
  await click('.review-undo');
  check(await until(() => $('.undo-yes')), 'asked first');
  await click('.undo-yes');
  check(await until(async () => (await window.brique.files.read(project.id, 'calendrier.js')).text.includes('// 1')), 'taken back');

  send('DEMANDER');
  check(await until(() => $('.chat-choices .btn')), 'its question is here');
  check($('.chat-ask pre').textContent.includes('Do you want to proceed?') && $('.chat-choices').textContent === 'OuiNon', `question: ${$('.chat-ask')?.textContent}`);
  await click('.chat-choices .btn');
  check(await until(() => !$('.chat-ask')), 'answered');

  // Closed: it stays on the left, and opens again with everything.
  check(await until(() => $('.side-talks .side-row b')?.textContent.includes('ajoute un calendrier')), 'named after its request');
  await click('.chat-head [title^="Fermer"]');
  check(await until(() => $('.agent-pick')), 'closed');
  check(await until(() => $('.side-talks .side-row[title^="Rouvrir"]')), 'kept on the left');
  await click('.side-talks .side-row[title^="Rouvrir"]');
  check(await until(() => all('.me').length === 2), 'the whole conversation is back');
  check(b.state.sessions.size === 1, 'one agent');

  // « Revenir ici »: the second request again, the first one and its files kept.
  await window.brique.files.write(project.id, 'a-moi.txt', 'note', null);
  all('.me-back')[1].click();
  check(await until(() => $('.back-yes')), 'asked first');
  check($('.modal .undo-files')?.textContent.includes('a-moi.txt'), `what changes: ${$('.modal')?.textContent}`);
  await click('.back-yes');
  check(await until(() => all('.me').length === 1 && agent()?.status === 'ready'), `cut before that message (${all('.me').length})`);
  check($('.send-bar textarea').value === 'encore un jour', 'the message to write again');
  check(!(await window.brique.files.list(project.id, '')).some((f) => f.name === 'a-moi.txt'), 'the files went back too');
  check((await window.brique.files.read(project.id, 'calendrier.js')).text.includes('// 1'), 'the first request’s work stays');
  check(await until(() => all('.side-talks .side-row').length === 2), 'the first conversation is kept');
  $('.send-bar textarea').value = '';

  // Ctrl+K: a phrase said in a conversation of another project.
  await b.openProject((await window.brique.projects.list()).find((p) => p.name === 'Autre'));
  await click('.side-find');
  await until(() => $('.palette-input'));
  $('.palette-input').value = 'AJOUTE UN CALENDRIER';
  $('.palette-input').dispatchEvent(new Event('input'));
  const hit = () => all('.palette-item').find((x) => x.textContent.includes('Mon site de guitare ·'));
  check(await until(hit), 'the phrase is found');
  hit()?.click();
  check(await until(() => b.state.project?.id === project.id && all('.me').length), 'its conversation opens');

  await click('.look-btn[data-vue=terminal]');
  check(await until(() => $('.pane .xterm-rows')) && $('.chat').style.display === 'none', 'its terminal');
  await click('.look-btn[data-vue=conversation]');
  check(await until(() => $('.chat').style.display !== 'none' && all('.me').length), 'and back');

  // An AI Brique cannot read keeps its terminal, alone.
  $('.side-new').click();
  check(all('.agent-pick').length > 1 && $('.chat').style.display === 'none' && document.activeElement === $('.send-bar textarea'), 'the page of a new conversation');
  all('.agent-pick').find((x) => x.textContent.includes('Antigravity')).click();
  check(await until(() => $('.pane .xterm-rows') && $('.chat').style.display === 'none', 40000), `Antigravity in its terminal: ${[...b.state.sessions.values()].map((s) => `${s.meta.agentId} ${s.status}`)} ${all('.toast').map((x) => x.textContent)}`);
  all('.side-talks .side-row')[0].click();
  check(await until(() => $('.chat').style.display !== 'none'), 'back to Claude');
  const wide = all('.topbar, .hud, .chat-scroll, .sidebar').filter((x) => x.scrollWidth > x.clientWidth + 1);
  check(!wide.length, `too wide: ${wide.map((x) => x.className)}`);
  return { ok: errors.length === 0, errors };
})()
