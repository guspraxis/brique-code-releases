// UI test for Brique's log (log.js): a failed request is written down, Comptes IA shows « Journal de Brique » with
// « Copier le journal », and the text to paste starts with who and when. The clipboard itself is not touched here.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };

  // A request that fails (a game that does not exist): the window gets the message, the log keeps where it came from.
  let message = '';
  try { await window.brique.projects.open('jeu-qui-n-existe-pas'); } catch (err) { message = err.message; }
  check(/introuvable/i.test(message), `error shown: ${message}`);
  const text = await window.brique.journal.text();
  check(/^Journal de Brique \d+\.\d+\.\d+/.test(text), `report head: ${text.slice(0, 80)}`);
  check(/\[attention\] demande : canal=projects:open/.test(text), 'failed request in the log');

  // An error of the screen itself.
  setTimeout(() => { throw new Error('panne d’essai'); }, 0);
  check(await until(async () => /ecran.*panne d’essai/.test(await window.brique.journal.text())), 'screen error in the log');
  // A page that breaks says so, and the rest still works.
  const project = b.state.project;
  b.update({ project: { id: 'casse', name: 'Cassé', get dir() { throw new Error('page cassée'); } }, view: 'workspace' });
  check(document.getElementById('app').textContent.includes('Cet écran a planté'), 'broken page');
  b.update({ project, view: 'home' });
  check(!document.getElementById('app').textContent.includes('Cet écran a planté'), 'home again');

  // Comptes IA: the card and its buttons.
  b.update({ view: 'accounts' });
  check(await until(() => [...document.querySelectorAll('.form-card b')].some((x) => x.textContent === 'Journal de Brique')), 'journal card');
  const buttons = [...document.querySelectorAll('.form-card button')].map((x) => x.textContent);
  check(buttons.some((t) => t.includes('Copier le journal')), 'copy button');
  check(buttons.some((t) => t.includes('Ouvrir le dossier')), 'open folder button on the PC');
  return { ok: errors.length === 0, errors };
})()
