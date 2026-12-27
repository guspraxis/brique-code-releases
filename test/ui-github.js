// UI test: the « GitHub » box, from the sign-in to a public repository (test/fake-gh.js), and an AI's request.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const box = () => document.querySelector('.git-box');
  const button = (label, root = box()) => [...(root?.querySelectorAll('button') || [])].find((x) => x.textContent === label);

  await b.openProject(await window.brique.projects.create({ name: 'Mon site' }), { tab: 'swarm' });
  const pid = b.state.project.id;
  await window.brique.files.write(pid, 'index.html', '<h1>Bonjour</h1>', null);
  await window.brique.files.write(pid, 'cle.pem', 'x', null);
  const { gitBox } = await import('./js/git-ui.js');
  document.body.append(gitBox(pid));

  check(await until(() => button('Se connecter à GitHub')), 'signed out at first');
  button('Se connecter à GitHub').click();
  check(await until(() => box().querySelector('.connect-code')?.textContent === 'AB12-CD34'), 'the code is shown');
  check(await until(() => button('Envoyer sur GitHub')), 'signed in by itself');
  check(await until(() => box().querySelector('.git-text')?.value === 'Première version'), 'a message is proposed');
  button('Envoyer sur GitHub').click();
  check(await until(() => box().querySelector('.badge')?.textContent === 'Privé'), 'a private repository is made');
  check((await window.brique.depot.info(pid)).ahead === 0, 'sent');

  await window.brique.files.write(pid, 'page.html', '<p>Titre</p>', null);
  await window.brique.depot.signIn();
  check(await until(() => box().querySelector('.git-text')), 'something new to send');
  const text = box().querySelector('.git-text');
  text.value = 'Titre';
  text.dispatchEvent(new Event('input', { bubbles: true }));
  await wait(3500); // drawn again when the sign-in ends
  check(box().querySelector('.git-text').value === 'Titre', 'the message being written is kept');
  button('Envoyer sur GitHub').click();
  check(await until(async () => (await window.brique.depot.info(pid)).files.length === 1), 'only the key stays here');

  check(await until(() => button('Rendre public')), 'may be made public');
  button('Rendre public').click();
  check(await until(() => document.querySelector('.git-public')), 'asked first');
  button('Le garder privé', document.querySelector('.modal')).click();
  check(await until(() => button('Rendre public') && !button('Rendre public').disabled) && (await window.brique.depot.online(pid)).private, 'still private');
  button('Rendre public').click();
  await until(() => document.querySelector('.git-public'));
  await window.brique.files.write(pid, 'ia.html', '<p>IA</p>', null);
  document.querySelector('.git-public').click();
  check(await until(() => box().querySelector('.badge')?.textContent === 'Public'), 'public after the yes');

  check(await until(() => document.querySelector('.git-yes')), 'an AI asks before it sends');
  const asked = document.querySelector('.modal').textContent;
  check(asked.includes('PUBLIC') && asked.includes('moi/mon-site'), `what it wants: ${asked}`);
  await wait(500);
  check((await window.brique.depot.info(pid)).files.some((f) => f.file === 'ia.html'), 'nothing leaves before the yes');
  document.querySelector('.git-yes').click();
  check(await until(async () => { const g = await window.brique.depot.info(pid); return !g.ahead && !g.files.some((f) => f.file === 'ia.html'); }), 'sent after the yes');

  // « Mettre en ligne »: asked first, then its address; taken off again.
  b.update({ tab: 'preview' });
  const click = async (s) => { if (await until(() => document.querySelector(s))) document.querySelector(s).click(); else errors.push(`no ${s}`); };
  await click('.site-put');
  check(await until(() => document.querySelector('.site-yes')), 'asked before the site is public');
  check(document.querySelector('.modal')?.textContent.includes('Tout le monde pourra le voir'), 'who will see it');
  await click('.site-yes');
  check(await until(() => document.querySelector('.site-open')), `online: ${[...document.querySelectorAll('.toast')].map((x) => x.textContent)}`);
  check(document.querySelector('.site-open')?.title === 'https://moi.github.io/mon-site-site/', `address: ${document.querySelector('.site-open')?.title}`);
  await click('.site-remove');
  await click('.modal .btn.danger');
  check(await until(() => document.querySelector('.site-put')), 'off the web');

  // « Connexions » and the home page.
  b.update({ view: 'accounts', branche: 'github' });
  const account = () => document.querySelector('.git-account');
  check(await until(() => account()?.querySelector('.badge')?.textContent === 'moi'), 'the account is shown');
  account().querySelector('input').click();
  check(await until(async () => (await window.brique.depot.account()).libre === true), 'the AIs may write alone');
  button('Se déconnecter', account()).click();
  check(await until(() => button('Se connecter à GitHub', account())), 'signed out');
  button('Se connecter à GitHub', account()).click();
  check(await until(() => button('Se déconnecter', account())), 'signed in from there');
  b.update({ view: 'home' });
  check(await until(() => document.querySelector('.open-github')), 'open from GitHub');
  document.querySelector('.open-github').click();
  check(await until(() => document.querySelector('.git-repo')), 'the repositories are listed');
  document.querySelector('.git-repo').click();
  check(await until(() => document.querySelector('.open-github.on')?.textContent === 'moi/mon-site'), 'copied and chosen');
  document.querySelector('.composer textarea').value = 'bonjour';
  document.querySelector('.home-send').click();
  check(await until(() => b.state.view === 'workspace' && b.state.project?.id !== pid), 'opened with its first request');
  check(b.state.project.surGithub && await until(() => document.querySelector('.head-github').textContent === 'moi/mon-site · à jour'), `works on GitHub: ${document.querySelector('.head-github').textContent}`);
  await window.brique.files.write(b.state.project.id, 'neuf.html', 'x', null);
  b.update({ tab: 'projet' });
  const card = () => document.querySelector('.git-card')?.textContent || '';
  check(await until(() => /1 fichier à envoyer.*Connecté en tant que moi.*moi\/mon-site/.test(card())), `what is left to send: ${card()}`);
  document.querySelector('.git-card .git-push').click();
  check(await until(() => /À jour/.test(card()) && !document.querySelector('.git-card .git-push')), `sent with one click: ${card()}`);
  const copy = await window.brique.depot.clone('moi/mon-site');
  check(copy.id === b.state.project.id, 'the same copy again');
  const files = JSON.stringify(await window.brique.files.list(b.state.project.id, ''));
  check(files.includes('page.html'), `its files are here: ${files.slice(0, 200)}`);
  return { ok: errors.length === 0, errors };
})()
