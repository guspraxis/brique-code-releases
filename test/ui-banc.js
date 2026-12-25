// UI test: « Avec ou sans Brique »: the five requests on both sides (fake Claude), really checked, then nothing left behind.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const $ = (s) => document.querySelector(s);
  const cells = (id) => [...document.querySelectorAll(`.banc-table tr[data-id="${id}"] td`)].slice(1).map((td) => td.textContent.split(' ')[0]);

  b.update({ view: 'accounts' });
  check(await until(() => $('.banc-run')), 'the button');
  $('.banc-ia').value = 'claude';
  $('.banc-run').click();
  check($('.modal')?.textContent.includes('part de ton abonnement'), 'its cost is said first');
  $('.banc-yes').click();
  check(await until(() => $('.banc-run').textContent === 'Arrêter'), 'running');
  check(await until(() => $('.banc-run').textContent === 'Comparer', 100000), 'finished');
  check(cells('page').join() === '6/6,6/6', `the page is really opened: ${cells('page')}`);
  check(cells('bug').join() === '1/4,1/4', `an unfinished bug: ${cells('bug')}`);
  check($('.banc-total')?.textContent.startsWith('Pas de vraie différence'), $('.banc-total')?.textContent);
  check($('.banc-table details li')?.textContent.startsWith('Avec Brique : '), 'what is missing');
  check(!(await window.brique.projects.list()).length && !b.state.sessions.size, 'nothing left');
  return { ok: errors.length === 0, errors };
})()
