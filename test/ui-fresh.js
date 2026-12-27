// UI test: « Remise à zéro automatique des longues conversations » with a fake Claude agent. The fake agent writes the
// flag the game hook would write (.brique/nouvelle-conversation/<terminal id>, see agent-hook.js freshStop): Brique
// must type /clear only once the note is answered ("pret"), toast it with the agent's last answer, ignore a flag
// left by an earlier run, and do nothing when the setting is off.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent');
  // Everything the agent printed (raw terminal stream, wrapped and repainted by the console), compared without spaces.
  const flat = (text) => text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\s+/g, '');
  const seen = async (id, text) => flat((await window.brique.term.snapshot(id))?.buffer || '').includes(flat(text));
  const SENTENCE = 'Conversation remise à zéro pour coûter moins cher (la mémoire du projet est gardée).';
  const toasts = () => [...document.querySelectorAll('.toast')].filter((t) => t.textContent.includes(SENTENCE));
  // Each /clear Brique types comes with one event: the count of resets.
  let resets = 0;
  window.brique.conversation.onReset(() => { resets++; });
  // One request to the fake agent (each text used once): wait for its answer, then for it to be ready again.
  const say = async (id, text) => {
    await window.brique.term.send(id, text);
    check(await until(() => seen(id, `Reçu : ${text}`)), `answer to ${text.slice(0, 60)}`);
    check(await until(() => b.state.sessions.get(id)?.status === 'ready'), `ready after ${text.slice(0, 60)}`);
  };
  const flag = (id, data) => `FICHIER .brique/nouvelle-conversation/${id} ${JSON.stringify(data)}`;
  // Longer than Brique's second look at a flag (fresh-conversation.js RETRY_MS) plus a fake /clear.
  const settle = () => wait(3800);
  // What Brique did, from its journal: a check that nothing happened comes only once Brique really looked
  // (a slow Brique would otherwise pass it without looking).
  const journal = async (re) => until(async () => re.test(await window.brique.journal.text()), 15000);
  const lookedTwice = (id, why) => journal(new RegExp(`nouvelle-conversation-attend : .*terminal=${id} · raison=${why} · regard=2`));

  // 1. The setting in Réglages, off by default.
  b.update({ view: 'settings' });
  const box = () => document.querySelector('.fresh-toggle input');
  check(await until(() => box()), 'setting shown');
  check(box()?.checked === false, 'off by default');
  box()?.click();
  await until(async () => (await window.brique.agents.claudeSettings()).fresh === true);
  check(/Remise à zéro automatique des longues conversations/.test(document.querySelector('.fresh-toggle')?.textContent || ''), 'setting label');
  const toastSays = (text) => until(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes(text)));
  box()?.click();
  check(await until(async () => (await window.brique.agents.claudeSettings()).fresh === false), 'turned off');
  // Off reaches the agents already open (their hook reads it at once): nothing to restart.
  check(await toastSays('plus aucune remise à zéro, même pour les IA déjà ouvertes'), 'off: says it applies to open agents');
  box()?.click();
  check(await until(async () => (await window.brique.agents.claudeSettings()).fresh === true), 'turned on again');
  check(await toastSays('relance tes Claude pour l’appliquer'), 'on: says to restart the agents');

  // 2. A Claude agent gets its terminal id (BRIQUE_TERM_ID).
  const project = await window.brique.projects.create({ name: 'Longue ' + Date.now() });
  await b.openProject(project, { tab: 'swarm' });
  check(await until(() => document.querySelector('.agent-pick')), 'agent picks');
  document.querySelector('.agent-pick')?.click();
  check(await until(() => agents()[0]?.status === 'ready'), 'agent ready');
  const chief = agents()[0];
  check(chief?.meta.agentId === 'claude', `claude agent: ${chief?.meta.agentId}`);
  check(await until(() => seen(chief.id, `terminal ${chief.id})`)), 'BRIQUE_TERM_ID passed to the agent');

  // 3. A flag left with the next terminal's id (an earlier Brique run) is removed when that terminal starts.
  const nextId = `t${Number(chief.id.slice(1)) + 1}`;
  await say(chief.id, flag(nextId, { etape: 'pret' }));
  document.querySelector('.add-ai').click();
  document.querySelector('.pane-menu [data-ia=claude]').click();
  check(await until(() => agents().length === 2 && agents().every((s) => s.status === 'ready')), 'second agent ready');
  const second = agents().find((s) => s.id !== chief.id);
  check(second?.id === nextId, `second terminal ${second?.id}, expected ${nextId}`);
  check(await journal(new RegExp(`nouvelle-conversation-drapeau-retire : terminal=${nextId} ·`)), 'the old flag is removed when its terminal starts');
  await wait(500);
  check(resets === 0 && !(await seen(second.id, 'Reçu : /clear')), 'old flag ignored: no /clear for a new agent');
  document.querySelector(`.pane[data-id="${second?.id}"] [title="Arrêter cette IA"]`)?.click();
  check(await until(() => agents().length === 1), 'second agent closed');

  // 4. Note asked but not answered yet: nothing, at Brique's first look nor at its second one.
  await say(chief.id, flag(chief.id, { etape: 'memoire' }));
  check(await lookedTwice(chief.id, 'note'), 'Brique looked again at the note being written');
  await wait(500);
  check(resets === 0 && !(await seen(chief.id, 'Reçu : /clear')), 'no /clear while the note is being written');

  // 5. Note answered: /clear, the toast, and the last answer one click away.
  await say(chief.id, flag(chief.id, { etape: 'pret', reponse: 'La boutique est prete : trois produits.' }));
  check(await until(() => seen(chief.id, 'Reçu : /clear')), 'the agent got /clear once the note is answered');
  check(await until(() => toasts().length === 1), 'toast shown');
  check(toasts()[0]?.textContent.includes(`${chief.meta.name} #${chief.meta.number}`), 'toast names the agent');
  toasts()[0]?.querySelector('button')?.click();
  check(await until(() => document.querySelector('.fresh-answer')), 'last answer shown');
  check(document.querySelector('.fresh-answer')?.textContent === 'La boutique est prete : trois produits.', `answer kept: ${document.querySelector('.fresh-answer')?.textContent}`);
  document.querySelector('.modal [title="Fermer"]')?.click();
  check(await until(() => b.state.sessions.get(chief.id)?.status === 'ready'), 'ready after /clear');
  await settle();
  check(resets === 1, `once only (resets ${resets})`);

  // 6. The person types the next request right in the terminal while the agent ends: /clear must not land inside
  // it. Brique waits until it is sent, then starts the new conversation.
  const answered = flag(chief.id, { etape: 'pret', reponse: 'Le PNJ parle.' });
  await window.brique.term.send(chief.id, answered);
  await wait(700);
  window.brique.term.write(chief.id, 'ajoute un pnj');
  check(await until(() => seen(chief.id, `Reçu : ${answered}`)), 'answer while the person types');
  check(await until(() => b.state.sessions.get(chief.id)?.status === 'ready'), 'ready with a draft');
  check(await lookedTwice(chief.id, 'texte'), 'Brique looked again while the text waits in the terminal');
  await wait(500);
  check(resets === 1, `no /clear over the draft (resets ${resets})`);
  window.brique.term.write(chief.id, '\r');
  check(await until(() => seen(chief.id, 'Reçu : ajoute un pnj')), 'the draft went through untouched');
  check(await until(() => resets === 2), 'new conversation once the draft is sent');

  // 7. Turned off while the agent runs: the answered note is dropped, nothing typed; on again, it stays dropped.
  check(await until(() => b.state.sessions.get(chief.id)?.status === 'ready'), 'ready before turning off');
  await settle();
  await window.brique.agents.claudeSettings({ fresh: false });
  await say(chief.id, flag(chief.id, { etape: 'pret', reponse: 'non' }));
  await settle();
  check(resets === 2, 'turned off: no /clear');
  await window.brique.agents.claudeSettings({ fresh: true });
  await say(chief.id, 'bonjour');
  await settle();
  check(resets === 2, `the dropped note never comes back (resets ${resets})`);
  return { ok: errors.length === 0, errors };
})()
