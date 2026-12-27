// UI test: several agents launched one after the other from the page of a project, their cards, and one request to all of
// them; then the projects: their colour, put away, sorted.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(80); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const $ = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];
  const click = async (s) => { check(await until(() => $(s)), `no ${s}`); $(s)?.click(); };
  const agents = () => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.meta.projectId === b.state.project?.id && s.status !== 'exited');
  const kinds = () => agents().map((s) => s.meta.agentId).sort().join();
  const asked = (col) => [...col.querySelectorAll('.me')].pop()?.textContent || '';
  const write = (s, value) => { const box = $(s); box.value = value; box.dispatchEvent(new Event('input', { bubbles: true })); };
  const wide = () => all('.topbar, .hud, .crew-bar, .column, .composer, .send-bar, .page, .content').filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.className);
  const cards = () => all('.agent-card').map((x) => x.querySelector('b').textContent);

  // A project opens on its page, from the left too.
  for (const name of ['Un', 'Deux', 'Trois']) await window.brique.projects.create({ name });
  b.update({ view: 'home', projets: true });
  await until(() => all('.side-projects .project').length === 3);
  all('.side-projects .project').find((x) => /Deux/.test(x.textContent)).click();
  check(await until(() => $('.projet h1')?.textContent === 'Deux' && $('.agents-none')), 'the page of the project');
  check(!wide().length, `too wide: ${wide()}`);

  // Two agents, as fast as they are typed: the page stays, the box is free at once.
  write('.launch textarea', 'une vitrine pour mes photos');
  $('.launch .send-btn').click();
  check(await until(() => !$('.launch textarea').value, 1000), 'the box is free for the next one');
  await click('.launch .ai-pick');
  await click('.pane-menu [data-ia=codex]');
  write('.launch textarea', 'corrige les prix');
  $('.launch .send-btn').click();
  check(await until(() => cards().length === 2 && cards().includes('corrige les prix') && cards().includes('une vitrine pour mes photos'), 1500), `a card each, at once: ${cards()}`);
  check(await until(() => agents().length === 2 && agents().every((s) => s.status === 'ready') && !$('.agent-card.soon')) && kinds() === 'claude,codex', `the two are there: ${kinds()}`);
  check(b.state.tab === 'projet' && /2 ouverts/.test($('.projet-title h2').textContent), `still on the page: ${b.state.tab} ${$('.projet-title h2').textContent}`);
  const card = (text) => all('.agent-card').find((x) => x.querySelector('b').textContent.includes(text));
  check(await until(() => card('vitrine')?.querySelector('.agent-now').textContent), 'what it says');

  // One that works, then its sub-agent.
  write('.launch textarea', 'ATTENDRE 6 la page contact');
  $('.launch .send-btn').click();
  check(await until(() => card('contact')?.classList.contains('busy') && /1 au travail sur 3/.test($('.projet-title h2').textContent)), `at work: ${$('.projet-title h2').textContent}`);
  check(all('.agent-card')[0] === card('contact'), 'the ones at work come first');
  check(await until(() => card('contact') && !card('contact').classList.contains('busy')), 'done');

  await window.brique.term.send(card('vitrine').dataset.id, 'SOUS-AGENT 3 Relire les textes');
  check(await until(() => card('vitrine')?.querySelector('.agent-sub')?.textContent === 'Relire les textestravaille'), `its sub-agent: ${card('vitrine')?.textContent}`);
  check(await until(() => card('vitrine')?.querySelector('.agent-sub')?.textContent.includes('a fini')), 'its sub-agent has finished');

  // Its conversation, then back by the name of the project.
  card('prix').querySelector('.agent-open').click();
  check(await until(() => b.state.tab === 'swarm' && all('.column').length === 3 && /corrige les prix/.test(asked($('.column.on')))), 'its conversation');
  all('.crew-open-one')[0].click();
  check(await until(() => $('.column.on')?.dataset.id === all('.crew-open-one')[0].dataset.id), 'a click goes to it');
  check(!$('.composer-mine').checkVisibility(), 'one box each, no more');

  // All at once, from the menu.
  $('.to-all').click();
  check(await until(() => $('.composer-mine').checkVisibility() && /À tous les agents \(3\)/.test($('.to-btn').textContent)), 'the box for all');
  check(!wide().length, `too wide: ${wide()}`);
  write('.composer-mine textarea', 'relisez le plan');
  $('.composer-mine .send-btn').click();
  check(await until(() => all('.column').every((c) => /relisez le plan/.test(asked(c)))), 'all of them have it');
  check(await until(() => !$('.composer-mine').checkVisibility()), 'the box goes');
  $('.head-project').click();
  check(await until(() => $('.projet h1') && cards().length === 3), 'back on the page');
  card('vitrine').querySelector('.agent-close').click();
  check(await until(() => cards().length === 2 && !card('vitrine')), 'closed from its card');
  check(await until(() => all('.last-talk').some((x) => /vitrine/.test(x.textContent))), 'found in the last conversations');

  // What the project is.
  await click('.projet-about');
  await until(() => $('.describe-save'));
  $('.modal textarea').value = 'Un site de photos.\nPour des clients.';
  $('.describe-save').click();
  check(await until(() => $('.projet-about')?.textContent === 'Un site de photos.'), 'its description');

  // The projects.
  await click('#open-home');
  const project = (name) => all('.project-card-wrap').find((x) => x.querySelector('b').textContent === name);
  check(await until(() => project('Trois')), 'the cards');
  const menu = async (name) => { project(name).querySelector('.game-menu-btn').click(); await until(() => $('.game-menu')); };
  await menu('Trois');
  $('.game-menu [data-color=rose]').click();
  check(await until(() => project('Trois')?.querySelector('.tile').style.getPropertyValue('--c') === '#df6da6'), 'its colour');
  check((await window.brique.projects.list()).find((p) => p.name === 'Trois').couleur === 'rose', 'kept in the project');
  await menu('Trois');
  [...$('.game-menu').querySelectorAll('button')].find((x) => x.textContent === 'Ranger').click();
  check(await until(() => !project('Trois') && !/Trois/.test($('.side-projects').textContent)), 'put away');
  await click('[data-which=ranges]');
  check(await until(() => project('Trois') && all('.project-card-wrap').length === 1), 'found there');
  await menu('Trois');
  [...$('.game-menu').querySelectorAll('button')].find((x) => x.textContent === 'Sortir du rangement').click();
  check(await until(() => project('Trois') && project('Un')), 'back with the others');
  await click('[data-which=ouverts]');
  check(await until(() => all('.project-card-wrap').length === 1), 'only the ones with agents');
  await click('[data-which=tous]');
  check(!wide().length, `cards too wide: ${wide()}`);
  project('Un').querySelector('.project-new').click();
  check(await until(() => b.state.project?.name === 'Un' && document.activeElement === $('.launch textarea')), 'an agent in that project, at once');

  // A project with agents that sleep: the one before can be taken up again, from its page.
  project && (await b.openProject((await window.brique.projects.list()).find((p) => p.name === 'Deux')));
  check(await until(() => $('.projet h1')?.textContent === 'Deux' && cards().length === 2), `its agents, still there: ${cards()}`);
  return { ok: errors.length === 0, errors };
})()
