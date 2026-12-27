// UI test: « Fichiers » and « Aperçu ».
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const type = (el, text) => { el.value = text; el.dispatchEvent(new Event('input', { bubbles: true })); };
  const row = (p) => document.querySelector(`.file-row[data-path="${p}"]`);

  await b.openProject(await window.brique.projects.create({ name: 'Outils' }), { tab: 'swarm' });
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
  [...document.querySelectorAll('.preview button')].find((x) => x.textContent === 'Lancer').click();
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
    if (document.querySelector('.preview-target:not([hidden]) b')?.textContent.startsWith('Titre « Salut »')) return true;
    console.log(`brique-clic ${Math.round(r.left + 30)} ${Math.round(r.top + 40)}`);
    await wait(900);
    return false;
  }), `the title: ${document.querySelector('.preview-target')?.textContent}`);
  if (errors.length) return { ok: false, errors };
  const studioSays = (text) => until(() => document.querySelector('.studio-fields') && document.querySelector('.preview-target').textContent.includes(text));
  const fontSize = document.querySelector('.studio-fields [aria-label="Taille (px)"]');
  fontSize.value = '60';
  fontSize.dispatchEvent(new Event('input'));
  check(await studioSays('Essai temporaire'), 'tried on the page');
  [...document.querySelectorAll('.preview-target button')].find((x) => x.textContent === 'Avant').click();
  check(await studioSays('Version initiale'), 'as it was before');
  document.querySelector('.preview-target input').value = 'plus gros, en bleu';
  document.querySelector('.preview-target .btn').click();
  const agent = () => [...b.state.sessions.values()].find((s) => s.meta.kind === 'agent');
  check(await until(() => agent() && b.state.tab === 'preview' && document.querySelector('.preview-target').hidden, 30000), 'asked, the page stays');
  check(await until(async () => (await window.brique.term.snapshot(agent().id)).buffer.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\s/g, '').includes('plusgros,enbleu'), 30000), 'the AI got it');
  pick().click();
  await until(() => pick().textContent.includes('Clique dans la page'));
  pick().click();
  check(await until(() => pick().textContent === 'Studio · Modifier en cliquant'), 'given up');
  // « Montrer »: a circle drawn on a picture of the page.
  document.querySelector('.preview-show').click();
  const canvas = () => document.querySelector('.draw-canvas');
  check(await until(() => canvas()?.width > 300), 'the picture of the page');
  await wait(200);
  const c = canvas().getBoundingClientRect();
  const paper = () => canvas().getContext('2d').getImageData(0, 0, canvas().width, canvas().height).data;
  const px = paper();
  let white = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i] > 250 && px[i + 1] > 250 && px[i + 2] > 250) white += 1;
  check(white > px.length / 4 * 0.8 && white < px.length / 4, `the page, with its text (${white} of ${px.length / 4})`);
  const go = (type, x, y) => canvas().dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: c.left + x, clientY: c.top + y }));
  canvas().setPointerCapture = () => {};
  go('pointerdown', 20, 20); go('pointermove', 90, 60); go('pointerup', 90, 60);
  const p2 = paper();
  let red = 0;
  for (let i = 0; i < p2.length; i += 4) if (p2[i] > 240 && p2[i + 1] < 60) red += 1;
  check(red > 50, `drawn in red (${red})`);
  document.querySelector('.modal-foot .input').value = 'coupé ici';
  document.querySelector('.draw-go').click();
  check(await until(() => !canvas(), 30000), 'sent');
  const said = async () => (await window.brique.term.snapshot(agent().id)).buffer.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\s/g, '');
  check(await until(async () => /coupéici[\s\S]*j’aientouré[\s\S]*Page\/[\s\S]*pieces-jointes\/\S*montre\.png/.test(await said()), 30000), `the AI got the picture: ${(await said()).slice(-600)}`);

  // The saved requests.
  b.update({ tab: 'swarm' });
  const box = document.querySelector('.send-bar textarea');
  type(box, 'fais la recette du jour');
  document.querySelector('.saved-btn').click();
  check(await until(() => document.querySelectorAll('.saved-row').length === 4), 'the first four');
  document.querySelector('.saved-add').click();
  check(await until(() => document.querySelectorAll('.saved-row').length === 5), 'one more');
  document.querySelectorAll('.saved-off')[4].click();
  check(await until(() => document.querySelectorAll('.saved-row').length === 4), 'one less');
  type(box, 'autre chose');
  document.querySelector('.saved-send').click();
  check(await until(async () => (await said()).includes('faislarecettedujour'), 30000), 'sent in one click');
  check(box.value === 'autre chose', 'what was being written stays');
  // An image joined to the request, drawn on.
  const dot = document.createElement('canvas');
  dot.width = dot.height = 400;
  const data = new DataTransfer();
  data.items.add(new File([await new Promise((done) => { dot.toBlob(done); })], 'photo.png'));
  document.querySelector('.send-bar').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: data }));
  check(await until(() => document.querySelector('.chip-draw')), 'joined');
  document.querySelector('.chip-draw').click();
  check(await until(() => canvas()?.width === 400), 'opened to draw');
  document.querySelector('.draw-go').click();
  check(await until(() => !canvas() && document.querySelector('.attach-chip')?.title.includes('montre')), 'the drawn one takes its place');

  b.update({ tab: 'preview' });
  await until(() => document.querySelector('.preview iframe'));
  [...document.querySelectorAll('.preview-bar button')].find((x) => x.textContent === 'Arrêter').click();
  check(await until(() => !document.querySelector('.preview iframe')), 'stopped');

  return { ok: errors.length === 0, errors };
})()
