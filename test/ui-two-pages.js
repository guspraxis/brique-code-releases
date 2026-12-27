// UI test with two pages on the same game: the PC window (this script) and a tablet page (ui-two-pages-tablet.js, in
// test/tablet-browser.js). The main process owns what is typed into the agents and the chief's team: Brique's notes,
// a team request and a request typed on the tablet must each reach their agent once, with one helper; and the agent's
// size is the page's the person uses (the tablet once touched there, the PC again once clicked here), never the size
// of whichever page re-rendered last.
// The pages talk through the game: the PC writes PLAN.md, the tablet answers in the description (one file each).
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.status !== 'exited');
  const flat = (text) => text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\s+/g, '');
  // How many times the fake agent got a text ("Reçu : <text>", a note may be one of several in one message).
  const delivered = async (id, text) => flat((await window.brique.term.snapshot(id))?.buffer || '').split('Reçu:').slice(1)
    .filter((part) => part.split('>')[0].includes(flat(text))).length;
  const size = async (id) => { const s = await window.brique.term.snapshot(id); return s ? `${s.cols}x${s.rows}` : null; };
  const mine = (id) => { const s = b.termSize(id); return s ? `${s.cols}x${s.rows}` : null; };

  const project = await window.brique.projects.create({ name: `Deux pages ${Date.now()}` });
  const tell = (text) => window.brique.projects.getPlan(project.id).then((now) => window.brique.projects.savePlan(project.id, text, now));
  const tablet = async () => (await window.brique.projects.list()).find((p) => p.id === project.id)?.description || '';
  const tabletSays = (step, ms = 60000) => until(async () => (await tablet()).startsWith(`${step} `), ms);

  await b.openProject(project, { tab: 'swarm' });
  document.querySelector('.agent-pick').click();
  check(await until(() => agents()[0]?.status === 'ready', 20000), 'chief ready');
  const chief = agents()[0];
  check(await until(async () => (await size(chief.id)) === mine(chief.id)), `the PC sizes its agent (${await size(chief.id)} vs ${mine(chief.id)})`);
  await tell(`1 ${project.id} ${chief.id}`);

  // 1. The tablet shows the same game: its own re-renders do not resize the agent.
  check(await tabletSays(2, 90000), 'tablet opened the game');
  await wait(1500);
  check(await size(chief.id) === mine(chief.id), `the tablet showing it does not resize it (${await size(chief.id)} vs PC ${mine(chief.id)})`);
  // 2. The person touches the agent on the tablet: the tablet's size (it checks it on its side).
  await tell('3 touche');
  check(await tabletSays(4), 'tablet took the size');
  const tabletSize = (await tablet()).split(' ')[1];
  check(await size(chief.id) === tabletSize, `the tablet's size ${tabletSize} applied (${await size(chief.id)})`);
  // 2b. The chief asks its terminal what CLIs ask: ConPTY answers the cursor's place, the terminal kind and its status
  // itself, and passes two palette colours on to the pages (both answer). The agent never reads two answers to one
  // question, and answers take nothing: the tablet keeps the size.
  await window.brique.term.send(chief.id, 'QUESTIONS');
  const replies = async () => /Réponses:([a-z0-9,]+)/.exec(flat((await window.brique.term.snapshot(chief.id))?.buffer || ''))?.[1];
  check(await until(async () => (await replies()) !== undefined, 15000), 'the agent asked its terminal');
  const got = ((await replies()) || '').split(',');
  check(['etat', 'position', 'terminal'].every((k) => got.includes(k)) && got.every((k, i) => got.indexOf(k) === i), `one answer per question at most (${got.join(', ')})`);
  check(await size(chief.id) === tabletSize, `the answers did not take the size (${await size(chief.id)})`);

  // 3. The chief asks for a helper: one helper, seen on both pages, one brief, one report.
  await window.brique.term.send(chief.id, 'FICHIER equipe/demandes/interface.json {"nom":"interface","agent":"auto","tache":"Construis le HUD."}');
  check(await until(() => agents().some((s) => s.meta.teamName === 'interface'), 60000), 'helper started');
  const helper = agents().find((s) => s.meta.teamName === 'interface');
  check(await until(async () => (await delivered(helper?.id, 'Tu es une aide de l’équipe Brique')) >= 1, 25000), 'helper got its brief');
  check(await until(async () => (await delivered(chief.id, 'Rapport de l’aide « interface »')) >= 1, 25000), 'report reached the chief');

  // 4. A note of Brique for the chief, and a request typed in the tablet's send bar.
  await window.brique.term.tell(project.id, null, 'NOTE-UNIQUE-42 pour le chef');
  await tell('5 demande');
  check(await tabletSays(6), 'tablet sent its request');
  check(await until(async () => (await delivered(chief.id, 'NOTE-UNIQUE-42')) >= 1, 25000), 'note delivered');
  check(await until(async () => (await delivered(chief.id, 'DEMANDE-TABLETTE-7')) >= 1, 25000), 'tablet request delivered');
  // A second page delivering again would show by now.
  await wait(7000);
  check(agents().length === 2, `one helper only (${agents().map((s) => s.meta.teamName || s.meta.role).join(', ')})`);
  for (const [id, text] of [[helper?.id, 'Tu es une aide de l’équipe Brique'], [chief.id, 'Rapport de l’aide « interface »'], [chief.id, 'NOTE-UNIQUE-42'], [chief.id, 'DEMANDE-TABLETTE-7']]) {
    const n = await delivered(id, text);
    check(n === 1, `« ${text} » typed ${n} times into the agent, its screen: ${n === 1 ? '' : flat((await window.brique.term.snapshot(id))?.buffer || '').slice(-900)}`);
  }

  // 5. The tablet still has the size: this window's re-renders (a second pane here) did not take it back, and the
  // pane says so.
  check(await size(chief.id) !== mine(chief.id), `the PC waits while the tablet has the size (${await size(chief.id)})`);
  const hint = (id) => { const el = document.querySelector(`.pane[data-id="${id}"] .pane-other-size`); return el && el.style.display !== 'none' ? el : null; };
  check(await until(() => hint(chief.id), 5000), 'the PC pane offers « Adapter à cet écran »');
  // 6. The person takes it back on the PC: the PC's size again.
  hint(chief.id)?.click();
  check(await until(async () => (await size(chief.id)) === mine(chief.id), 5000), `the PC takes the size back (${await size(chief.id)} vs ${mine(chief.id)})`);
  check(await until(() => !hint(chief.id), 5000), 'the offer goes once the PC has the size');
  // Clicking into the terminal does it too: give it to the tablet, then click here.
  await tell('6b rends');
  check(await tabletSays('6b'), 'tablet took it again');
  check(await until(async () => (await size(chief.id)) !== mine(chief.id), 5000), 'the tablet has it again');
  document.querySelector(`.pane[data-id="${chief.id}"] .xterm-host`)?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  check(await until(async () => (await size(chief.id)) === mine(chief.id), 5000), 'a click in the PC terminal takes the size back');
  await tell('7 fin');
  check(await tabletSays(8, 30000), 'tablet done');
  return { ok: errors.length === 0, errors };
})()
