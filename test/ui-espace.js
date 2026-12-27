// UI test: conversations side by side, each with its own request box; the brain beside them and as a page; the projects
// page (state, plan, pinned, renamed); « En direct », the conversations of every project.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(80); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const $ = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];
  const click = async (s) => { check(await until(() => $(s)), `no ${s}`); $(s)?.click(); };
  const text = (s) => $(s)?.textContent || '';
  const agents = (pid) => [...b.state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.meta.projectId === pid && s.status !== 'exited' && !s.meta.prete);
  const button = (label, root = document) => [...root.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(label));
  const wide = () => all('.topbar, .hud, .sidebar, .column, .column .chat-head-line, .brain-side, .page').filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.className);
  const says = (col, value) => { const box = col.querySelector('textarea'); box.value = value; box.dispatchEvent(new Event('input', { bubbles: true })); };

  const other = await window.brique.projects.create({ name: 'Mon blog' });
  const project = await window.brique.projects.create({ name: 'Ma boutique' });
  await window.brique.files.write(project.id, 'app.js', "import './panier.js';\n", null);
  await window.brique.files.write(project.id, 'panier.js', '', null);
  await window.brique.files.write(project.id, 'memoire-ia/achat.md', '# Achat\nLe panier.\nFichiers : panier.js\n', null);

  await b.openProject(other, { tab: 'swarm' });
  await click('.agent-pick');
  check(await until(() => agents(other.id)[0]?.status === 'ready'), 'the AI of the other project');

  // One conversation has the page; two stand side by side.
  await b.openProject(project, { tab: 'swarm' });
  await click('.agent-pick');
  check(await until(() => agents(project.id)[0]?.status === 'ready' && !$('.columns .column') && $('.chat').style.display !== 'none'), 'one: alone');
  b.update({ tab: 'projet' });
  const box = $('.launch textarea');
  box.value = 'fais la vitrine';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  $('.launch .send-btn').click();
  check(await until(() => agents(project.id).length === 2), 'launched');
  b.update({ tab: 'swarm' });
  check(await until(() => agents(project.id).length === 2 && agents(project.id).every((s) => s.status === 'ready') && /fais la vitrine/.test(all('.column')[1]?.querySelector('.me')?.textContent)), 'a second one, from its first request');
  await wait(400);
  check(all('.column textarea').every((x) => !x.value) && !box.value, `sent once, no text left: ${all('.column textarea').map((x) => x.value)}`);
  check(await until(() => all('.column').length === 2), `two side by side: ${all('.column').length}`);
  const [one, two] = all('.column');
  says(one, 'range la caisse');
  says(two, 'pas encore');
  one.querySelector('.send-btn').click();
  check(await until(() => /range la caisse/.test(one.querySelector('.me')?.textContent)), 'sent to the first');
  check(two.querySelector('textarea').value === 'pas encore' && two.querySelectorAll('.me').length === 1, 'the second keeps its own text');
  check(await until(() => /range la caisse/i.test(one.querySelector('.chat-about b').textContent)), `what it is about: ${one.querySelector('.chat-about').textContent}`);
  b.update({ tab: 'game' });
  b.update({ tab: 'swarm' });
  check(all('.column')[1]?.querySelector('textarea').value === 'pas encore', 'kept after another page');
  check(!wide().length, `too wide: ${wide()}`);

  // Alone, terminals, and back.
  all('.column')[1].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  await click('.look-btn[data-vue=conversation]');
  check(await until(() => !$('.column') && $('.swarm > .chat').style.display !== 'none'), 'one alone');
  check($('.send-bar textarea').value === 'pas encore', `what was being written follows: ${$('.send-bar textarea').value}`);
  await click('.look-btn[data-vue=terminal]');
  check(await until(() => all('.pane .xterm-rows').length === 2), 'the terminals');
  await click('.look-btn[data-vue=cote]');
  check(await until(() => all('.column').length === 2 && !$('.panes').checkVisibility()), 'side by side again');

  // The brain beside: what is asked from it goes in the box in use.
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true }));
  check(await until(() => $('.brain.compact') && all('.brain-kind').length), 'Ctrl+B: the brain beside');
  const find = $('.brain-search input');
  find.value = 'panier';
  find.dispatchEvent(new Event('input'));
  [...$('.brain-results').children].find((x) => x.title === 'panier.js')?.click();
  check(await until(() => text('.brain-focus h2') === 'panier.js' && /app\.js/.test(text('.brain-side'))), `the file and its links: ${text('.brain-side')}`);
  all('.column')[1].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  await click('.brain-ask');
  check(/^pas encore\nÀ propos de panier\.js : $/.test(all('.column')[1].querySelector('textarea').value), `in its box: ${all('.column').map((c) => c.querySelector('textarea').value)}`);
  b.update({ tab: 'files' });
  check($('.brain.compact') && $('.files'), 'beside the files too');
  await click('.brain-open');
  check(await until(() => /panier\.js/.test(text('.files'))), 'opens the file');

  // Its own page, in the same frame.
  all('.tab').find((x) => x.textContent === 'Cerveau').click();
  check(await until(() => $('.brain:not(.compact) .brain-totals') && !$('.brain.compact') && $('.sidebar').checkVisibility()), 'the page of the brain');
  all('.brain-kind').find((x) => x.textContent.startsWith('Mémoire'))?.click();
  check(await until(() => /^Mémoire · \d/.test(text('.brain-says'))), `only the memory: ${text('.brain-says')}`);
  check(!wide().length, `brain too wide: ${wide()}`);
  b.update({ tab: 'check' });
  check(await until(() => $('.check-run') && $('.check textarea')?.value), 'the checks');
  b.update({ tab: 'swarm' });
  check(await until(() => $('.brain.compact')), 'beside again');
  await click('.brain-head .icon-btn:last-child');
  check(!$('.brain.compact'), 'closed');

  // The projects page.
  await window.brique.projects.savePlan(project.id, '# Plan\n\n- [x] Panier\n- [ ] Paiement\n', '', 'mine');
  await window.brique.term.send(agents(other.id)[0].id, 'DEMANDER');
  await click('#open-home');
  const card = (p) => $(`.project-card-wrap[data-id="${p.id}"]`);
  check(await until(() => /1 attend/.test(card(other)?.textContent)), `it waits: ${card(other)?.textContent}`);
  check(await until(() => card(project)?.querySelectorAll('.project-talk').length === 2 && /1\/2/.test(card(project).querySelector('.project-plan')?.textContent)), `two conversations and the plan: ${card(project)?.textContent}`);
  check($('.projects').firstElementChild === card(other), 'the one that waits first');
  card(project).querySelector('.game-menu-btn').click();
  await until(() => $('.game-menu'));
  button('Épingler', $('.game-menu'))?.click();
  check(await until(() => $('.projects').firstElementChild === card(project) && card(project).querySelector('.project-pin')), 'pinned first');
  card(project).querySelector('.game-menu-btn').click();
  await until(() => $('.game-menu'));
  button('Renommer', $('.game-menu'))?.click();
  $('.modal .input').value = 'Boutique de vélos';
  await click('.rename-yes');
  check(await until(() => card(project)?.querySelector('b').textContent === 'Boutique de vélos' && /Boutique de vélos/.test(text('.side-projects'))), 'renamed');
  check(!wide().length, `projects too wide: ${wide()}`);

  // « En direct »: all of them, answered from there.
  await click('#open-direct');
  check(await until(() => all('.column').length === 3 && /3 conversations dans 2 projets/.test(text('.topbar'))), `everything live: ${text('.topbar')}`);
  const ask = all('.column')[0];
  check(/Mon blog/.test(ask.querySelector('.chat-about').textContent), 'the project that waits first');
  check(await until(() => ask.querySelector('.chat-choices .btn')), 'its question');
  ask.querySelector('.chat-choices .btn')?.click();
  check(await until(() => agents(other.id)[0]?.status === 'ready' && !agents(other.id)[0].asking), 'answered');
  says(ask, 'écris un article');
  ask.querySelector('.send-btn').click();
  check(await until(() => /écris un article/.test(ask.querySelector('.me:last-of-type')?.textContent || ask.textContent)), 'and asked again, from there');
  check(b.state.view === 'direct' && b.state.project.id === project.id, 'without leaving the page');
  check(!wide().length, `live too wide: ${wide()}`);
  await click('.column .chat-project');
  check(await until(() => b.state.view === 'workspace' && b.state.project.id === other.id), 'opens its project');
  return { ok: errors.length === 0, errors };
})()
