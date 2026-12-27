// UI test for Whisper dictation: the fake microphone plays a sentence, Brique stops on silence and writes it.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const project = await window.brique.projects.create({ name: 'Whisper ' + Date.now() });
  await b.openProject(project, { tab: 'swarm' });
  await wait(400);
  const bar = document.querySelector('.send-bar textarea');
  const mic = document.querySelector('.send-bar .mic-btn');
  const t0 = Date.now();
  mic.click();
  // First use: choose Whisper in the little window (already downloaded on this PC).
  if (await until(() => [...document.querySelectorAll('.modal button')].find((x) => x.textContent.includes('Installer Whisper')), 3000)) {
    [...document.querySelectorAll('.modal button')].find((x) => x.textContent.includes('Installer Whisper')).click();
  }
  check(await until(() => mic.classList.contains('on'), 10000), 'listening');
  let sawBusy = false;
  check(await until(() => { sawBusy = sawBusy || mic.classList.contains('busy'); return sawBusy || bar.value.trim(); }, 20000), 'stopped by itself on silence');
  const stoppedAt = (Date.now() - t0) / 1000;
  check(await until(() => bar.value.trim().length > 0, 30000), 'text written');
  const seconds = (Date.now() - t0) / 1000;
  check(/analyser le script de la boutique/i.test(bar.value), `text: "${bar.value}"`);
  check(await until(() => !mic.classList.contains('busy') && !mic.classList.contains('on'), 5000), 'mic idle again');
  // "Envoyer tout de suite": a second dictation goes straight to the running agent.
  await window.brique.whisper.autoSend(true);
  document.querySelector('.agent-pick')?.click();
  const agent = () => [...b.state.sessions.values()].find((s) => s.meta.kind === 'agent');
  check(await until(() => agent()?.status === 'ready', 10000), 'agent ready for auto-send');
  const text = bar.value;
  bar.value = '';
  mic.click();
  check(await until(() => (document.querySelector('.pane .xterm-rows')?.innerText || '').includes('Reçu : Peux-tu analyser'), 40000), 'auto-sent to the agent');
  check(bar.value === '', `bar emptied after auto-send: "${bar.value}"`);
  return { ok: errors.length === 0, errors, text, seconds, stoppedAt };
})()
