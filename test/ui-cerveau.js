// UI test: the brain in points: turned, entered, a point and a part of the project clicked, an agent launched on it.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(80); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const $ = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];

  const project = await window.brique.projects.create({ name: 'Boutique' });
  const write = (f, t) => window.brique.files.write(project.id, f, t, null);
  await write('panier.js', "import './prix.js';\n");
  await write('prix.js', '');
  await write('compte.js', '');
  await write('client.js', "import './compte.js';\n");
  await write('memoire-ia/achat.md', '# Achat\nLe panier et les prix.\nFichiers : panier.js, prix.js\n');
  await write('memoire-ia/compte.md', '# Compte\nLes clients.\nFichiers : compte.js, client.js\n');
  await b.openProject(project, { tab: 'brain' });
  check(await until(() => all('.brain-area').length === 2), `the parts of the project: ${$('.brain-side')?.textContent}`);

  check(/Un agent y travaille.*Modifié depuis 24 h/.test($('.brain-key').textContent), 'what the colours say');
  const canvas = $('.brain-stage canvas:not(.brain-volume)');
  const zoom = () => parseInt($('.brain-tools small:not(.brain-how)').textContent, 10);
  const image = () => canvas.toDataURL();
  if ($('.brain-tools .icon-btn').title !== 'Animer') $('.brain-tools .icon-btn').click(); // still
  await wait(100);
  const before = image();
  const box = canvas.getBoundingClientRect();
  const mouse = (type, x, y, more = {}) => canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: box.x + x, clientY: box.y + y, ...more }));
  canvas.setPointerCapture = () => {};
  mouse('pointerdown', 300, 200); mouse('pointermove', 420, 240); mouse('pointerup', 420, 240);
  check(await until(() => image() !== before), 'it turns');
  const turned = image();
  mouse('pointerdown', 300, 200, { button: 2 }); mouse('pointermove', 340, 220); mouse('pointerup', 340, 220);
  check(await until(() => image() !== turned), 'it moves');
  for (let i = 0; i < 12; i++) canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, cancelable: true }));
  check(zoom() > 500, `inside: ${zoom()}`);
  canvas.dispatchEvent(new KeyboardEvent('keydown', { code: 'Home', cancelable: true }));
  check(await until(() => zoom() === 100), `back outside: ${zoom()}`);

  // A file, then what it is part of.
  const search = $('.brain-search input');
  search.value = 'panier';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  all('.brain-results button').find((x) => x.querySelector('b').textContent === 'panier.js').click();
  check(await until(() => $('.brain-focus h2')?.textContent === 'panier.js' && !$('.brain-tip').hidden), 'a file, shown on the brain');
  check(await until(() => /utilise prix\.js/.test($('.brain-side').textContent)), 'its links');
  await wait(1200);
  const tip = $('.brain-tip').getBoundingClientRect();
  check(tip.x > box.x && tip.right < box.right && tip.y > box.y && tip.bottom < box.bottom, 'turned to face the person');
  $('.brain-focus .icon-btn').click();
  all('.brain-area').find((x) => /Achat/.test(x.textContent)).click();
  check(await until(() => $('.brain-focus h2')?.textContent === 'Achat' && all('.brain-side .brain-row').length === 2), 'a part and its files');
  $('.brain-ask').click();
  check(await until(() => /Sur la partie « Achat » \(.*panier\.js/.test($('.launch textarea')?.value)), `an agent for it: ${$('.launch textarea')?.value}`);
  return { ok: errors.length === 0, errors };
})()
