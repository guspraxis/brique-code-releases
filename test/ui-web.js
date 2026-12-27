// UI test: an AI reads a site of the Internet, finds in it, clicks and writes; nothing of this PC, no password.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(80); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const $ = (s) => document.querySelector(s);
  const agent = () => b.state.sessions.get(b.state.focusedId);

  await b.openProject(await window.brique.projects.create({ name: 'Mon site' }));
  if (!await until(() => $('.agent-pick'))) return { ok: false, errors: ['no AI'] };
  $('.agent-pick').click();
  check(await until(() => agent()?.status === 'ready'), 'ready');
  const lines = () => [...document.querySelectorAll('.act')].filter((x) => x.textContent.includes('A regardé sur Internet'));
  const web = async (args) => {
    if (errors.length) return '';
    const says = args.trouver || args.etapes?.at(-1).quoi || (args.etapes ? 'page d’avant' : args.page);
    const here = () => lines().at(-1)?.querySelector('summary')?.textContent.includes(says);
    $('.send-bar textarea').value = `WEB ${JSON.stringify(args)}`;
    $('.send-bar .btn.primary').click();
    if (!await until(here, 15000)) { errors.push(`no line for ${JSON.stringify(args)}: ${$('.chat')?.textContent.slice(-300)}`); return ''; }
    const line = lines().at(-1);
    line.querySelector('summary').click();
    await until(() => line.textContent.length > 120, 5000);
    await until(() => agent()?.status === 'ready');
    return line.textContent;
  };

  let said = await web({ page: SITE });
  check(/Coupé à 4000/.test(said) && /Menu : Accueil \| Tarifs/.test(said), `read: ${said.slice(0, 200)} … ${said.slice(-300)}`);
  check(said.length < 4700 && !said.includes('pied'), `short: ${said.length}`);
  said = await web({ trouver: 'livraison offerte' });
  check(said.includes('dès 80 euros') && !said.includes('Modèle') && said.length < 400, `found: ${said}`);
  said = await web({ etapes: [{ action: 'cliquer', quoi: 'Tarifs' }] });
  check(said.includes('210 euros') && said.includes('Un modèle'), `clicked: ${said}`);
  said = await web({ etapes: [{ action: 'ecrire', quoi: 'Un modèle', texte: 'Folk' }, { action: 'cliquer', quoi: 'Chercher' }] });
  check(said.includes('Trouvé : Folk') && !said.includes('210 euros'), `only what is new: ${said}`);
  said = await web({ etapes: [{ action: 'ecrire', quoi: 'Code', texte: 'secret' }] });
  check(said.includes('mot de passe'), `password: ${said}`);
  said = await web({ etapes: [{ action: 'cliquer', quoi: 'Ma box' }] });
  check(said.includes('refusée'), `the network of this PC: ${said}`);
  said = await web({ etapes: [{ action: 'retour' }] });
  check(said.includes('210 euros'), `back: ${said.slice(0, 300)}`);
  said = await web({ page: 'http://127.0.0.1:9/' });
  check(said.includes('pas sur Internet'), `this PC: ${said}`);
  check($('.seen').hidden, 'no photo by itself');
  await web({ page: `${SITE}/tarifs`, photo: true });
  check(await until(() => !$('.seen').hidden && $('.seen-photo img').src.startsWith('data:image/jpeg')), 'a photo when asked');
  return { ok: errors.length === 0, errors };
})()
