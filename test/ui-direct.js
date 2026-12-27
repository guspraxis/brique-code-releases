// UI test: the answer shown while it is written, and the AI's questions answered with a click (main direct.js).
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(50); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const $ = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];
  const send = async (text) => { await until(() => b.state.sessions.get(b.state.focusedId)?.status === 'ready' && $('.send-bar textarea')); $('.send-bar textarea').value = text; $('.send-bar .btn.primary').click(); };
  const last = () => all('.turn .md').pop()?.textContent || '';
  const button = (text) => all('.chat-ask button').find((x) => x.textContent.startsWith(text));

  await b.openProject(await window.brique.projects.create({ name: 'Mon site' }), { tab: 'swarm' });
  if (await until(() => $('.agent-pick'))) $('.agent-pick').click();
  await send('DIRECT commande');
  check(await until(() => $('.chat-writing')?.textContent.includes('formulaire') && !$('.chat-writing').textContent.includes('horaires')), 'the answer while it is written');
  check(await until(() => $('.chat-ask')), 'asked');
  check(!$('.chat-writing').textContent, 'the finished answer once only');
  const ask = $('.chat-ask')?.textContent || '';
  check(ask.includes('veut lancer cette commande') && ask.includes('rm -rf anciennes-photos') && ask.includes('supprime un dossier entier'), `the command and why: ${ask}`);
  check(!button('Oui, et ne plus'), 'the guard asks each time');
  check(await until(() => $('.side-talks')?.textContent.includes('attend ta réponse')), 'said on the left');
  $('.chat-ask .input').value = 'garde les photos de 2025';
  button('Non')?.click();
  check(await until(() => last().includes('"deny"') && last().includes('garde les photos de 2025')), `no, with a word: ${last()}`);
  check(await until(() => !$('.chat-ask')), 'the question is gone');

  await send('DIRECT choix');
  check(await until(() => all('.ask-option').length === 4), 'two questions');
  button('Répondre')?.click();
  check(await until(() => all('.toast').some((x) => x.textContent.includes('chaque question'))), 'each one needs an answer');
  button('Noir')?.click();
  button('Orange')?.click();
  button('Lundi')?.click();
  button('Samedi')?.click();
  button('Répondre')?.click();
  check(await until(() => /"Quelle couleur pour le bouton \?":"Orange","Quels jours ouvrir \?":"Lundi, Samedi"/.test(last())), `choices: ${last()}`);

  await send('DIRECT plan');
  check(await until(() => $('.ask-plan h4')), 'the plan is laid out');
  button('Faire ce plan')?.click();
  check(await until(() => last().includes('acceptEdits')), `plan: ${last()}`);

  // Typed and never taken: said, and sent again with a click.
  await send('PERDRE cette demande');
  check(await until(() => $('.chat-lost')?.textContent.includes('n’a pas reçu ta demande')), 'said lost');
  $('.chat-lost .btn')?.click();
  check(await until(() => last().includes('PERDRE cette demande') || all('.turn').pop()?.textContent.includes('PERDRE cette demande')), 'sent again');
  check(await until(() => !$('.chat-lost')), 'no longer said');
  return { ok: errors.length === 0, errors };
})()
