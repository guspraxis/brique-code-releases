// The tablet's side of ui-two-pages.js, run in the tablet page (test/tablet-browser.js): shows the game the PC made,
// touches the chief's terminal (its size wins), sees the helper the chief got, and sends a request from its send bar.
// The PC writes in PLAN.md, this page answers in the description.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(`tablette : ${msg}`); };
  const size = async (id) => { const s = await window.brique.term.snapshot(id); return s ? `${s.cols}x${s.rows}` : null; };
  const mine = (id) => { const s = b.termSize(id); return s ? `${s.cols}x${s.rows}` : null; };

  check(window.brique.web === true, 'a tablet page');
  let projectId = null;
  let chiefId = null;
  check(await until(async () => {
    for (const p of await window.brique.projects.list()) {
      if (!p.name.startsWith('Deux pages')) continue;
      const [step, id, chief] = (await window.brique.projects.getPlan(p.id)).split(' ');
      if (step === '1' && id === p.id) { projectId = p.id; chiefId = chief; return true; }
    }
    return false;
  }, 90000), 'the PC made the game');
  if (!projectId) return { ok: false, errors };
  const says = (text) => window.brique.projects.update(projectId, { description: text });
  const heard = (step, ms = 90000) => until(async () => (await window.brique.projects.getPlan(projectId)).startsWith(`${step} `), ms);
  const pane = (id) => document.querySelector(`.pane[data-id="${id}"]`);

  await b.openProject((await window.brique.projects.list()).find((p) => p.id === projectId));
  check(await until(() => b.state.sessions.has(chiefId) && pane(chiefId)?.querySelector('.xterm-host')), 'the chief shown here');
  // The pages about files on the PC stay on the PC.
  const pages = (tab) => { b.update({ tab }); return [...document.querySelectorAll('.subtab')].map((x) => x.textContent).join(', '); };
  const tabs = [...document.querySelectorAll('.tab')].map((x) => x.textContent).join(', ');
  check(tabs === 'Conversation, Plan, Historique', `tabs: ${tabs}`);
  check(pages('history') === 'Versions et demandes, À valider', `« Historique »: ${pages('history')}`);
  b.update({ tab: 'swarm' });
  await until(() => pane(chiefId)?.querySelector('.xterm-host'));
  // The PC has the agent's size: this pane says so and offers to take it.
  const hint = (id) => { const el = pane(id)?.querySelector('.pane-other-size'); return el && el.style.display !== 'none' ? el : null; };
  check(await until(() => hint(chiefId), 5000), 'the pane offers « Adapter à cet écran »');
  await wait(800);
  await says('2 ouvert');

  check(await heard(3), 'PC asked to touch');
  pane(chiefId)?.querySelector('.xterm-host')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  check(await until(async () => (await size(chiefId)) === mine(chiefId), 5000), `the agent takes this page's size (${await size(chiefId)} vs ${mine(chiefId)})`);
  check(await until(() => !hint(chiefId), 5000), 'no offer once this page has the size');
  await says(`4 ${mine(chiefId)}`);

  check(await heard(5), 'PC asked for a request');
  // The helper the chief asked for shows here too (the PC started it, not this page).
  const helper = () => [...b.state.sessions.values()].find((s) => s.meta.teamName === 'interface');
  check(await until(() => helper() && pane(helper().id)), 'the helper shown here');
  check(await until(() => /aide · interface/.test(pane(helper()?.id)?.querySelector('.team')?.textContent || '')), 'its team badge');
  // Typed in the send bar, for the chief.
  const target = document.querySelector('.send-bar select');
  target.value = chiefId;
  target.dispatchEvent(new Event('change', { bubbles: true }));
  const input = document.querySelector('.send-bar textarea');
  input.value = 'DEMANDE-TABLETTE-7 ajoute un bouton rouge';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  check(await until(() => input.value === '', 8000), 'request sent from here');
  await says('6 envoyé');

  // The PC took the size back: the offer here, and taking it with it.
  check(await heard('6b'), 'PC asked to give the size back');
  check(await until(() => hint(chiefId), 5000), 'the offer is back here');
  hint(chiefId)?.click();
  check(await until(async () => (await size(chiefId)) === mine(chiefId), 5000), 'taken again with « Adapter à cet écran »');
  await says('6b repris');

  check(await heard(7), 'PC finished');
  await says(`8 ${errors.length ? 'erreurs' : 'ok'}`);
  return { ok: errors.length === 0, errors };
})()
