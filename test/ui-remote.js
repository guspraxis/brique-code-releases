// UI test: « Accès depuis la tablette » in Comptes IA: turn on, one-time code, turn off.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const button = (re, root = document) => [...root.querySelectorAll('button')].find((x) => re.test(x.textContent) && !x.disabled);
  const press = async (re) => { if (await until(() => button(re))) button(re).click(); else errors.push(`no button ${re}`); };

  b.update({ view: 'accounts' });
  check(await until(() => /Accès depuis la tablette/.test(document.body.textContent)), 'remote section');
  await press(/Allumer l’accès/);
  check(await until(() => document.querySelector('.remote-code b')), 'code shown after turning on');
  check(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(document.querySelector('.remote-code b')?.textContent || ''), `code format ${document.querySelector('.remote-code b')?.textContent}`);
  const status = await window.brique.remote.status();
  check(status.on && status.code, 'server on with a code');
  await press(/Couper l’accès/);
  check(await until(() => button(/Allumer l’accès/)), 'turned off');
  check(!(await window.brique.remote.status()).on, 'server off');

  return { ok: errors.length === 0, errors };
})();
