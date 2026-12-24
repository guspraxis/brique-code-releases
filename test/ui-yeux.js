// UI test: an AI opens the site, clicks and types in it; the person sees what it sees, and « La main partout ».
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(80); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const $ = (s) => document.querySelector(s);
  const agent = () => b.state.sessions.get(b.state.focusedId);
  const send = (text) => { $('.send-bar textarea').value = text; $('.send-bar .btn.primary').click(); };

  await b.openProject(await window.brique.projects.create({ name: 'Mon site' }));
  const pid = b.state.project.id;
  await window.brique.files.write(pid, 'index.html', '<!doctype html><meta name="viewport" content="width=device-width"><title>Cours</title><body style="font-family:sans-serif;padding:30px;background:#f4efe6"><h1>Cours de guitare</h1><input placeholder="Ton nom" style="font-size:18px;padding:8px"> <button style="font-size:18px;padding:8px 14px" onclick="document.querySelector(\'p\').textContent=\'Bonjour \'+document.querySelector(\'input\').value;panne()">Réserver</button><p></p>', null);
  if (!await until(() => $('.agent-pick'))) return { ok: false, errors: ['no AI'] };
  $('.agent-pick').click();
  check(await until(() => agent()?.status === 'ready'), 'ready');
  check($('.seen').hidden, 'nothing seen yet');
  send('APERCU {"etapes":[{"action":"ecrire","quoi":"Ton nom","texte":"Lea"},{"action":"cliquer","quoi":"Réserver"}]}');
  check(await until(() => !$('.seen').hidden && $('.seen-photo img').src.startsWith('data:image/jpeg'), 40000), 'the photo is beside the conversation');
  check($('.seen-says').textContent.includes('clic sur « Réserver »'), `said: ${$('.seen-says').textContent}`);
  check($('.seen-errors').textContent.includes('panne is not defined'), `errors: ${$('.seen-errors').textContent}`);
  const line = () => [...document.querySelectorAll('.act')].find((x) => x.textContent.includes('A testé'));
  check(await until(() => line()), 'a line in the conversation');
  line()?.querySelector('summary').click();
  check(await until(() => line()?.querySelector('.act-photo img')), 'its photo in the line');
  check(line()?.textContent.includes('Bonjour Lea'), `the AI reads the page: ${line()?.textContent.slice(0, 600)}`);
  check((await window.brique.apercu.state(pid)).on, 'the same site as « Aperçu »');
  $('.seen-photo').click();
  check(await until(() => $('.seen-big')), 'enlarged');
  $('.modal-head .icon-btn').click();
  $('.seen-head .icon-btn:last-child').click();
  check($('.seen').hidden, 'hidden');
  check(await until(() => agent()?.status === 'ready'), 'ready again');
  send('APERCU {"etapes":[{"action":"taille","quoi":"telephone"}]}');
  check(await until(() => !$('.seen').hidden && $('.seen-head .faint').textContent === '2/2'), 'back with the next test');

  check(await window.brique.apercu.everywhere() === false, 'not everywhere by itself');
  $('.everywhere').click();
  if (await until(() => $('.everywhere-set'))) $('.everywhere-set').click(); else errors.push('no « La main partout »');
  check(await until(async () => await window.brique.apercu.everywhere() === true), 'turned on');
  return { ok: errors.length === 0, errors };
})()
