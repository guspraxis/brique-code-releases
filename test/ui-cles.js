// UI test: an AI asks for a key (run-ui.js), the person pastes it, the project gets it and nobody else sees it; the page
// « Clés », a key pasted in the conversation, a .env put away, a key written in the code that stops the sending.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const modal = () => document.querySelector('.modal')?.textContent || '';
  const toasts = () => [...document.querySelectorAll('.toast')].map((x) => x.textContent).join(' | ');
  const row = () => document.querySelector('.keys .account');
  const KEY = 'cle-de-test-0123456789';

  await b.openProject(await window.brique.projects.create({ name: 'Mon site' }), { tab: 'swarm' });
  const pid = b.state.project.id;
  const write = async (file, text) => window.brique.files.write(pid, file, text, (await window.brique.files.read(pid, file)).at);
  check(await until(() => modal().includes('Il faut ta clé Truc')), 'the AI asks');
  check(modal().includes('Lire les voix') && modal().includes('api.truc.example'), `why, and where it goes: ${modal()}`);
  document.querySelector('.modal .key-value').value = KEY;
  document.querySelector('.key-save').click();
  check(await until(() => !modal() && toasts().includes('Clé Truc enregistrée')), `kept: ${toasts()}`);
  check(!document.body.textContent.includes(KEY), 'not shown');

  // The program Brique starts has it; what it prints is masked.
  await window.brique.apercu.start(pid).catch((err) => errors.push(err.message));
  const state = () => window.brique.apercu.state(pid);
  check(await until(async () => JSON.stringify(await state()).includes('‹TRUC_API_KEY›')), `given to the program, masked: ${JSON.stringify(await state())}`);
  check(!JSON.stringify(await state()).includes(KEY), 'never printed');
  await window.brique.apercu.stop(pid);

  // The page.
  document.getElementById('open-accounts').click();
  document.querySelector('.plugs-tabs [data-tab=cles]').click();
  check(await until(() => row()?.textContent.includes('TRUC_API_KEY') && row().textContent.includes('Mon site')), `the key and its project: ${row()?.textContent}`);

  // A key already in a .env.
  await write('.env', 'OPENAI_API_KEY=sk-essai-0123456789\nPORT=3000\n');
  b.update({ view: 'home' });
  b.update({ view: 'accounts' });
  check(await until(() => document.querySelector('.key-shelter')), 'the .env is seen');
  document.querySelector('.key-shelter').click();
  check(await until(() => document.querySelectorAll('.keys .account').length === 2 && !document.querySelector('.key-shelter')), 'put away');
  const env = (await window.brique.files.read(pid, '.env')).text;
  check(!env.includes('sk-essai') && env.includes('PORT=3000'), `the rest stays: ${env}`);

  // A key pasted in the request.
  b.update({ view: 'home' });
  const box = document.querySelector('.composer textarea');
  box.focus();
  const data = new DataTransfer();
  data.setData('text/plain', 'utilise sk-proj-abcdefghijklmnopqrstuvwxyz0123456789 stp');
  box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  check(await until(() => document.querySelector('.key-hide')), 'a pasted key is noticed');
  document.querySelector('.key-hide').click();
  check(await until(() => box.value === 'utilise OPENAI_API_KEY stp'), `only its name is written: ${box.value}`);

  // Written in the code: nothing leaves.
  await write('a.js', `const k = '${KEY}';`);
  const said = await window.brique.depot.send(pid, 'essai').then(() => 'parti', (err) => err.message);
  check(/Rien n’est parti : ta clé Truc est écrite dans a\.js/.test(said), `sending: ${said}`);

  b.update({ view: 'accounts' });
  const menu = async (label) => { [...row().querySelectorAll('[role=menuitem]')].find((x) => x.textContent === label).click(); };
  await until(() => row());
  const n = document.querySelectorAll('.keys .account').length;
  await menu('Supprimer');
  await until(() => document.querySelector('.key-off'));
  document.querySelector('.key-off').click();
  check(await until(() => document.querySelectorAll('.keys .account').length === n - 1), 'deleted');
  return { ok: errors.length === 0, errors };
})()
