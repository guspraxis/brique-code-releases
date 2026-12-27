// UI test: a skill is written, another taken from a folder, a rule added; a project opened then has them all.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const $ = (s) => document.querySelector(s);
  const rows = () => [...document.querySelectorAll('.skills-mine .account')].map((r) => r.dataset.id);

  $('#open-skills').click();
  check(await until(() => $('.skill-write')), 'the page');
  check(await until(() => document.querySelectorAll('.skills-given .account').length === 8), 'those of Brique');
  $('.skills-given .btn').click();
  check(await until(() => /But : construire/.test($('.skill-read')?.textContent)), 'read');
  $('.modal .icon-btn').click();
  $('.skill-write').click();
  await until(() => $('.skill-save'));
  const [name, when, text] = document.querySelectorAll('.modal .input');
  name.value = 'Mes tests';
  when.value = 'Quand je demande : des tests';
  $('.skill-save').click();
  check(await until(() => [...document.querySelectorAll('.toast')].some((t) => /ce que tes IA doivent faire/.test(t.textContent))), 'says what is missing');
  text.value = 'Un test par cas.';
  $('.skill-save').click();
  check(await until(() => rows().includes('mes-tests') && !$('.modal')), 'written');
  $('.skill-folder').click();
  check(await until(() => rows().includes('vendre')), 'from a folder');
  $('[data-id="vendre"] .btn').click();
  check(await until(() => $('.skill-text')?.value === 'Commence par le prix.'), 'opened');
  check(/aide\/prix\.txt/.test($('.modal')?.textContent), 'its files');
  $('.modal .icon-btn').click();
  $('.memory-add').value = 'Jamais de tableau';
  $('.memory-save').click();
  check(await until(() => $('.memory-rule')?.textContent.includes('Jamais de tableau')), 'the rule');
  check(document.querySelectorAll('.skills-ideas .account').length === 7, 'the ones to add');
  $('.skill-verify').click();
  check(await until(() => /dans son dossier/.test($('.skill-seen[data-id="agy"]')?.textContent)), `every AI has them: ${$('.skills-seen')?.textContent}`);
  await b.openProject(await window.brique.projects.create({ name: 'Mon site' }), { tab: 'swarm' });
  await wait(1500);
  $('#open-skills').click();
  await until(() => rows().length === 2);
  return { ok: errors.length === 0, errors };
})()
