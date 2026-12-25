// UI test: « Bien démarrer », the guided first launch (setup: BRIQUE_FAKE_SETUP, nothing installed but Git, no AI
// signed in). Codex asks for Node.js, which one click installs (fake winget); signing in waits for
// a click, and once signed in the step goes on alone. Dictation can be left for later; the end marks setup done.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 25000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const card = () => document.querySelector('.setup-card')?.textContent || '';
  const modalText = () => document.querySelector('.modal')?.textContent || '';
  const btn = (re, root = document) => [...root.querySelectorAll('button')].find((b) => re.test(b.textContent) && !b.disabled);

  check(await until(() => document.querySelector('.setup-steps')), 'the guide opens at first launch');
  check(document.querySelectorAll('.setup-step').length === 5, 'five steps');
  check(await until(() => /Étape 2 sur 5/.test(card())), `goes to « Ton IA » by itself: ${card()}`);
  check(document.querySelectorAll('.setup-step.ok').length >= 1, 'the PC step is green');
  // « Ton PC »: the fake PC has little memory (a warning, not a block) and says so in words.
  document.querySelectorAll('.setup-step')[0].click();
  check(await until(() => /Étape 1 sur 5/.test(card()) && /Mémoire/.test(card())), `the PC step: ${card()}`);
  check(/3,2 Go/.test(card()) && /Ce PC peut suffire/.test(card()), `low memory said, not blocking: ${card()}`);
  check(btn(/Copier le diagnostic/), 'copy the diagnostic');
  document.querySelectorAll('.setup-step')[1].click();
  check(await until(() => /Étape 2 sur 5/.test(card())), 'back to « Ton IA »');
  check(document.querySelectorAll('.setup-choice').length === 3, 'three AIs to choose from');
  check(/Recommandé/.test(document.querySelector('.setup-choice.best')?.textContent || ''), 'Claude is recommended');

  // Claude Code (Git is there, the fake agent is installed): its sign-in waits for a click, then shows a card. Cancelled.
  const cards = () => document.querySelector('.connects')?.textContent || '';
  [...document.querySelectorAll('.setup-choice')].find((c) => /Claude Code/.test(c.textContent))?.click();
  check(await until(() => btn(/^Se connecter$/)), `sign-in offered: ${card()}`);
  await wait(500);
  check(!cards(), 'no sign-in without a click');
  btn(/^Se connecter$/).click();
  check(await until(() => /Accepte dans ton navigateur/.test(cards()) && btn(/Rouvrir la page/)), `the page's card: ${cards()}`);
  check(!document.querySelector('.modal'), 'no window in the way');
  document.querySelector('.connect [title=Annuler]')?.click();
  check(await until(() => !cards()), 'cancelled');
  check(await until(() => /Se connecter/.test(card())), `still to sign in: ${card()}`);
  btn(/Changer d’IA/)?.click();
  check(await until(() => document.querySelectorAll('.setup-choice').length === 3), 'back to the choice');
  // Codex needs Node.js: one click installs it; once signed in the step goes on alone.
  [...document.querySelectorAll('.setup-choice')].find((c) => /Codex/.test(c.textContent))?.click();
  check(await until(() => btn(/^Installer et connecter$/)), `one button for all: ${card()}`);
  check(/Installer Node\.js/.test(card()) && !document.querySelector('.modal'), 'says what it will do, starts nothing before the click');
  btn(/^Installer et connecter$/).click();
  check(await until(() => /Installer Node\.js/.test(modalText())), 'the install window');
  // The rest follows alone, up to the next step.
  check(await until(() => /Étape 3 sur 5/.test(card())), `signed in: goes on to GitHub by itself: ${card()}`);
  btn(/Pas maintenant/)?.click();
  check(await until(() => /Étape 4 sur 5/.test(card())), `then to dictation: ${card()}`);
  btn(/Pas maintenant/)?.click();
  check(await until(() => /Étape 5 sur 5/.test(card())), 'dictation left for later');
  check(/Tout est prêt/.test(card()), `all ready: ${card()}`);
  btn(/Créer mon premier projet/)?.click();
  check(await until(() => !document.querySelector('.setup-steps')), 'the guide closes');
  check((await window.brique.setup.facts()).done, 'setup marked done');
  return { ok: errors.length === 0, errors };
})();
