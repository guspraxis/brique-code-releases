// UI test: voice dictation into the request bar (recorded sentence) and copy / paste between two terminals.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const key = (target, k, opts = {}) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts }));

  const project = await window.brique.projects.create({ name: 'Voix ' + Date.now() });
  await b.openProject(project, { tab: 'swarm' });
  await wait(300);
  const add = (i = 0) => { document.querySelector('.add-ai').click(); document.querySelectorAll('.pane-menu [data-ia]')[i].click(); };
  add(0); await wait(400); add(0);
  const sessions = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent');
  check(await until(() => sessions().length === 2 && sessions().every((s) => s.status === 'ready')), 'two agents ready');
  const panes = () => [...document.querySelectorAll('.pane')];
  const text = (i) => panes()[i]?.querySelector('.xterm-rows')?.innerText || '';

  // 1. Voice (Windows engine): F8 starts, the recorded sentence lands in the request bar, the mic turns off at the end.
  await window.brique.whisper.engine('windows');
  const bar = document.querySelector('.send-bar textarea');
  bar.focus();
  key(document, 'F8');
  check(await until(() => document.querySelector('.send-bar .mic-btn.on'), 8000), 'mic on');
  check(await until(() => (englishVoice ? /store/i : /boutique/i).test(bar.value), 30000), `dictated text: "${bar.value}"`);
  check(await until(() => !document.querySelector('.mic-btn.on'), 15000), 'mic off after the sentence');
  check((englishVoice ? /(?:three|3) products/i : /trois produits/i).test(bar.value), `full sentence: "${bar.value}"`);

  // 2. Copy in terminal 1 (select all + Ctrl+C), paste in terminal 2 (Ctrl+V).
  const [one, two] = sessions();
  window.brique.term.send(one.id, 'phrase-a-copier-42');
  check(await until(() => text(0).includes('Reçu : phrase-a-copier-42')), 'terminal 1 answered');
  await window.brique.clipboard.write('');
  const ta1 = panes()[0].querySelector('.xterm-helper-textarea');
  ta1.focus();
  panes()[0].querySelector('.xterm').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 }));
  check(!!document.querySelector('.term-menu'), 'right-click menu');
  [...document.querySelectorAll('.term-menu button')].find((x) => x.textContent.includes('Tout sélectionner')).click();
  key(ta1, 'c', { ctrlKey: true });
  check(await until(async () => (await window.brique.clipboard.read()).includes('phrase-a-copier-42')), 'clipboard has terminal 1 text');
  // Ctrl+C with a selection must not stop the agent.
  await wait(300);
  check(b.state.sessions.get(one.id).status !== 'exited', 'agent 1 still alive after copy');

  await window.brique.clipboard.write('colle-ici-99');
  const ta2 = panes()[1].querySelector('.xterm-helper-textarea');
  ta2.focus();
  key(ta2, 'v', { ctrlKey: true });
  check(await until(() => text(1).includes('colle-ici-99')), 'pasted into terminal 2');
  key(ta2, 'Enter');
  window.brique.term.write(two.id, '\r');
  check(await until(() => text(1).includes('Reçu : colle-ici-99')), 'terminal 2 received the pasted text');
  check(!text(0).includes('colle-ici-99'), 'nothing pasted into terminal 1');

  return { ok: errors.length === 0, errors };
})()
