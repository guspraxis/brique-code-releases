// UI test: « Ça marche pas ? » in Réglages: one click checks everything and lists each point with its colour.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };

  const project = await window.brique.projects.create({ name: `Diagnostic ${Date.now()}` });
  await b.openProject(project, { tab: 'swarm' });
  b.update({ view: 'settings' });
  check(await until(() => document.querySelector('.diagnostic-run')), 'the « Vérifier et réparer » button');
  document.querySelector('.diagnostic-run')?.click();
  check(await until(() => document.querySelector('.diagnostic-summary'), 40000), 'a summary comes back');
  const lines = [...document.querySelectorAll('.diagnostic-line')].map((l) => l.textContent);
  check(lines.some((l) => /^Agents IA/.test(l)), 'agents line');
  check(lines.some((l) => /^Dossier du projet : Le dossier du projet est en ordre/.test(l)), `project folder line: ${lines.join(' | ')}`);
  // The version card (update-ui.js): in the test run (not installed) updates are off and say so.
  const card = document.querySelector('.update-box');
  check(card && /Version \d+\.\d+\.\d+/.test(card.textContent), `version card: ${card?.textContent}`);
  check(card && /désactivées/.test(card.textContent) && document.querySelector('.update-check')?.disabled, 'updates off outside the installed app');
  return { ok: errors.length === 0, errors };
})();
