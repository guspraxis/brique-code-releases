// UI test: one Brique at a time. A few seconds after this one starts, the test runner starts a second Brique on the same
// settings folder (run-ui.js `second`): it must quit at once without opening anything (the runner checks it), and this
// one hears of it (its log says so, as « Copier le journal » shows it) and keeps working.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(200); } return false; };
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  check(await until(async () => /deuxieme-brique/.test(await window.brique.journal.text()), 45000), 'the second Brique handed over to this one');
  // Still the same Brique, still answering.
  const project = await window.brique.projects.create({ name: `Une seule ${Date.now()}` });
  check(Boolean(project?.id), 'this Brique still works');
  return { ok: errors.length === 0, errors };
})();
