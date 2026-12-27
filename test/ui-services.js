// UI test: a service is connected on the page « Services », an AI uses it, deleting asks the person, then it is unplugged.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const rows = (where) => [...document.querySelectorAll(`${where} .account`)];
  const toastSays = (re) => [...document.querySelectorAll('.toast')].some((t) => re.test(t.textContent));

  await b.openProject(await window.brique.projects.create({ name: 'Mon site' }), { tab: 'swarm' });
  document.getElementById('open-accounts').click();
  document.querySelector('.plugs-tabs [data-tab=services]').click();
  check(await until(() => rows('.services-more').some((r) => r.textContent.includes('Supabase'))), 'the known services');
  check(!rows('.services-mine').length, 'none connected');

  const other = async (name, where) => {
    document.querySelector('.service-other').click();
    await until(() => document.querySelector('.service-go'));
    const [a, u] = document.querySelectorAll('.modal .input');
    a.value = name; u.value = where;
    document.querySelector('.service-go').click();
  };
  await other('Rien', 'http://127.0.0.1:9/mcp');
  check(await until(() => toastSays(/ne répond pas/)), 'a wrong address is said');
  check(document.querySelector('.modal'), 'the window stays to correct it');
  document.querySelector('.modal .icon-btn').click();
  await other('Notes', SERVICE);
  check(await until(() => rows('.services-mine').length === 1 && !document.querySelector('.service-go')), 'connected');
  check(rows('.services-mine')[0].textContent.includes('Branché'), 'said so');
  // From here the fake AI sees the service (run-ui.js) and asks to delete a note.
  check(await until(() => document.querySelector('.modal h2, .modal h3')?.textContent.includes('Ton accord pour Notes')), 'deleting asks first');
  check(document.querySelector('.modal')?.textContent.includes('delete_note'), 'and says what');
  [...document.querySelectorAll('.modal .btn')].find((x) => x.classList.contains('primary')).click();
  check(await until(() => !document.querySelector('.modal')), 'answered');
  await wait(1500);

  [...rows('.services-mine')[0].querySelectorAll('button')].pop().click();
  await until(() => document.querySelector('.service-off'));
  document.querySelector('.service-off').click();
  check(await until(() => !rows('.services-mine').length), 'unplugged');
  return { ok: errors.length === 0, errors };
})()
