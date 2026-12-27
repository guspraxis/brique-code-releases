// UI test: an AI opens the site, clicks and types in it; its pictures are in the conversation, and « La main partout ».
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(80); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const $ = (s) => document.querySelector(s);
  const agent = () => b.state.sessions.get(b.state.focusedId);
  const send = (text) => { $('.send-bar textarea').value = text; $('.send-bar .btn.primary').click(); };

  await b.openProject(await window.brique.projects.create({ name: 'Mon site' }), { tab: 'swarm' });
  const pid = b.state.project.id;
  await window.brique.files.write(pid, 'index.html', '<!doctype html><meta name="viewport" content="width=device-width"><title>Cours</title><body style="font-family:sans-serif;padding:30px;background:#f4efe6"><h1>Cours de guitare</h1><input placeholder="Ton nom" style="font-size:18px;padding:8px"> <button style="font-size:18px;padding:8px 14px" onclick="document.querySelector(\'p\').textContent=\'Bonjour \'+document.querySelector(\'input\').value;panne()">Réserver</button><p></p>', null);
  if (!await until(() => $('.agent-pick'))) return { ok: false, errors: ['no AI'] };
  $('.agent-pick').click();
  check(await until(() => agent()?.status === 'ready'), 'ready');
  check(!$('.shot'), 'nothing seen yet');
  send('APERCU {"etapes":[{"action":"ecrire","quoi":"Ton nom","texte":"Lea"},{"action":"cliquer","quoi":"Réserver"}]}');
  check(await until(() => $('.chat .shot:not([hidden]) img')?.src.startsWith('data:image/jpeg'), 40000), 'what it saw, in the conversation');
  const line = () => [...document.querySelectorAll('.act')].find((x) => x.textContent.includes('A testé'));
  check(await until(() => line()), 'a line in the conversation');
  line()?.querySelector('summary').click();
  check(await until(() => line()?.textContent.includes('Bonjour Lea') && line().textContent.includes('panne is not defined')), `the AI reads the page and its errors: ${line()?.textContent.slice(0, 600)}`);
  check((await window.brique.apercu.state(pid)).on, 'the same site as « Aperçu »');
  $('.chat .shot').click();
  check(await until(() => $('.seen-big')), 'enlarged');
  $('.modal-head .icon-btn').click();
  check(await until(() => agent()?.status === 'ready'), 'ready again');
  send('APERCU {"etapes":[{"action":"taille","quoi":"telephone"}]}');
  check(await until(() => new Set([...document.querySelectorAll('.chat .shot img')].map((x) => x.src)).size === 2), 'the next one too');
  await until(() => agent()?.status === 'ready');
  const seen = () => new Set([...document.querySelectorAll('.chat .shot img')].map((x) => x.src));
  const before = seen().size;
  send('IMAGE logo.png');
  check(await until(() => seen().size === before + 1), 'an image of the project it looks at');
  b.update({ tab: 'projet' });
  check(await until(() => $('.agent-card .shot img')?.src.startsWith('data:image/jpeg')), 'the last one on the card of the agent');
  b.update({ tab: 'swarm' });

  check(await window.brique.apercu.everywhere() === false, 'not everywhere by itself');
  $('.everywhere').click();
  if (await until(() => $('.everywhere-set'))) $('.everywhere-set').click(); else errors.push('no « La main partout »');
  check(await until(async () => await window.brique.apercu.everywhere() === true), 'turned on');
  return { ok: errors.length === 0, errors };
})()
