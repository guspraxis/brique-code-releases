// UI test: « Fichiers » and « Aperçu ».
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const type = (el, text) => { el.value = text; el.dispatchEvent(new Event('input', { bubbles: true })); };
  const row = (p) => document.querySelector(`.file-row[data-path="${p}"]`);

  await b.openProject(await window.brique.projects.create({ name: 'Outils' }));
  const pid = b.state.project.id;
  await window.brique.files.write(pid, 'index.html', '<h1>Bonjour</h1>\n<p>Le panier</p>', null);

  b.update({ tab: 'files' });
  check(await until(() => row('index.html')), 'the files are listed');
  check(!row('.brique'), 'not Brique’s own');
  row('index.html').click();
  const text = () => document.querySelector('.file-text');
  check(await until(() => text().value.includes('Bonjour')), 'the file is open');
  type(text(), '<h1>Salut</h1>\n<p>Le panier</p>');
  b.update({ tab: 'swarm' });
  b.update({ tab: 'files' });
  check(await until(() => text()?.value.includes('Salut')), 'what was typed is kept');
  document.querySelector('.file-save').click();
  check(await until(async () => (await window.brique.files.read(pid, 'index.html')).text.includes('Salut')), 'saved');
  type(document.querySelector('.file-search'), 'panier');
  check(await until(() => [...document.querySelectorAll('.found')].some((f) => f.textContent.includes('index.html:2'))), 'found in the files');

  b.update({ tab: 'preview' });
  [...document.querySelectorAll('.preview-bar button')].find((x) => x.textContent === 'Lancer').click();
  check(await until(() => /^http:\/\/127\.0\.0\.1:\d+\/$/.test(document.querySelector('.preview iframe')?.src)), 'the site is shown');
  let loaded = false;
  document.querySelector('.preview iframe')?.addEventListener('load', () => { loaded = true; });
  [...document.querySelectorAll('.preview-bar button')].find((x) => x.textContent === 'Recharger')?.click();
  check(await until(() => loaded), 'the page loads');
  // « Modifier en cliquant »: the click is a real one (main.js screenshotMode).
  const pick = () => document.querySelector('.preview-pick');
  pick().click();
  check(await until(() => pick().textContent.includes('Clique dans la page')), 'waits for a click');
  await wait(600);
  const r = document.querySelector('.preview iframe').getBoundingClientRect();
  check(await until(async () => {
    if (document.querySelector('.preview-target:not([hidden]) b')?.textContent === 'Titre « Salut »') return true;
    console.log(`brique-clic ${Math.round(r.left + 30)} ${Math.round(r.top + 40)}`);
    await wait(900);
    return false;
  }), `the title: ${document.querySelector('.preview-target')?.textContent}`);
  if (errors.length) return { ok: false, errors };
  document.querySelector('.preview-target input').value = 'plus gros, en bleu';
  document.querySelector('.preview-target .btn').click();
  const agent = () => [...b.state.sessions.values()].find((s) => s.meta.kind === 'agent');
  check(await until(() => agent() && b.state.tab === 'preview' && document.querySelector('.preview-target').hidden, 30000), 'asked, the page stays');
  check(await until(async () => (await window.brique.term.snapshot(agent().id)).buffer.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\s/g, '').includes('plusgros,enbleu'), 30000), 'the AI got it');
  pick().click();
  await until(() => pick().textContent.includes('Clique dans la page'));
  pick().click();
  check(await until(() => pick().textContent === 'Modifier en cliquant'), 'given up');
  [...document.querySelectorAll('.preview-bar button')].find((x) => x.textContent === 'Arrêter').click();
  check(await until(() => !document.querySelector('.preview iframe')), 'stopped');

  return { ok: errors.length === 0, errors };
})()
