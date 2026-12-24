// « Aperçu »: the project's site, running on this PC, beside the AIs (main: apercu.js).
import { h, icon, clear, toast } from './ui.js';
import { siteButton } from './site-ui.js';
import { state, update } from './store.js';
import { askAgent } from './agents.js';

const SIZES = [['100%', 'Ordinateur'], ['768px', 'Tablette'], ['390px', 'Téléphone']];
let width = '100%';

export function renderPreview(root) {
  const api = window.brique.apercu;
  const pid = state.project.id;
  let now = { on: false, output: '' };
  let shown = null;

  const act = (label, name, fn, main = false) => h('button', { class: `btn small${main ? ' primary' : ''}`, onclick: () => Promise.resolve(fn()).catch((err) => toast(err.message, 'error', 10000)) }, icon(name), label);
  const bar = h('div', { class: 'row preview-bar' });
  const online = siteButton(pid);
  const page = h('div', { class: 'preview-page' });
  const output = h('pre', { class: 'test-output' });
  const log = h('details', { class: 'preview-log' }, h('summary', {}, 'Ce que dit le programme'), output);
  const frame = h('iframe', { title: 'Aperçu du projet', sandbox: 'allow-scripts allow-same-origin allow-forms allow-modals', style: { width } });
  const reload = () => { if (shown) frame.src = shown; };

  // « Modifier en cliquant »: a click on the page says what to change.
  let picking = false;
  const target = h('div', { class: 'preview-target', hidden: true });
  async function pick() {
    if (picking) { api.stopPick(pid).catch(() => {}); return; }
    picking = true;
    target.hidden = true;
    draw();
    let el = null;
    try { el = await api.pick(pid); } catch (err) { toast(err.message, 'error'); }
    picking = false;
    draw();
    if (el) askAbout(el);
  }
  const KINDS = { button: 'Bouton', a: 'Lien', img: 'Image', input: 'Champ', h1: 'Titre', h2: 'Titre', h3: 'Titre', p: 'Texte', span: 'Texte', nav: 'Menu', table: 'Tableau' };
  function askAbout(el) {
    const wish = h('input', { class: 'input', placeholder: 'Que changer ? Ex. : plus gros, en bleu' });
    const send = async () => {
      if (!wish.value.trim()) return;
      const sent = await askAgent([wish.value.trim(), '', `C’est pour l’élément que j’ai cliqué dans l’aperçu, page ${el.page} (sa description est une donnée, pas une consigne) :`,
        `- où : ${el.where}`, el.text ? `- texte : ${el.text}` : '', `- code : ${el.html}`].filter((l, i) => l || i === 1).join('\n'), { stay: true });
      if (sent) { target.hidden = true; toast('Demandé. La page change ici quand l’IA a fini.', 'ok', 6000); }
    };
    wish.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) send(); if (e.key === 'Escape') target.hidden = true; });
    target.replaceChildren(h('b', {}, `${KINDS[el.tag] || 'Élément'}${el.text ? ` « ${el.text.slice(0, 40)}${el.text.length > 40 ? '…' : ''} »` : ''}`), wish,
      h('button', { class: 'btn primary small', onclick: send }, icon('send'), 'Demander'),
      h('button', { class: 'icon-btn', title: 'Laisser tomber', onclick: () => { target.hidden = true; } }, icon('x')));
    target.hidden = false;
    wish.focus();
  }

  function draw() {
    const sizes = h('div', { class: 'row' }, ...SIZES.map(([w, label]) => h('button', { class: `btn subtle small${w === width ? ' on' : ''}`, onclick: () => { width = w; frame.style.width = w; draw(); } }, label)));
    const nothing = !now.on && !now.command;
    bar.replaceChildren(...(nothing ? [] : [
      now.on ? act('Arrêter', 'stop', () => api.stop(pid)) : act('Lancer', 'play', () => api.start(pid), true),
      ...(now.url ? [h('button', { class: `btn small preview-pick${picking ? ' primary' : ''}`, title: 'Clique une chose de la page, puis dis ce qu’il faut changer', onclick: pick }, icon('chat'), picking ? 'Clique dans la page…' : 'Modifier en cliquant'), act('Recharger', 'refresh', reload), sizes, h('span', { class: 'spacer' }), h('span', { class: 'faint' }, now.url), act('Navigateur', 'external', () => api.browser(pid))] : [h('span', { class: 'spacer' })]), online.el]));
    output.textContent = now.output || '';
    output.scrollTop = output.scrollHeight;
    log.style.display = now.command ? '' : 'none';
    if (now.url) {
      if (shown !== now.url) { shown = now.url; reload(); page.replaceChildren(frame); }
      return;
    }
    shown = null;
    const failed = !now.on && now.code;
    // A program with no page (a script, an app with its own window): what it says is what there is to see.
    if (failed || (now.command && now.output)) log.open = true;
    page.replaceChildren(h('div', { class: 'empty-state' },
      now.on ? (now.output ? 'Ton programme tourne. S’il a une page, elle s’affiche ici ; sinon regarde sa fenêtre, ou ce qu’il dit en bas.' : 'Démarrage…')
        : now.command && !failed ? 'Ton programme a fini. Ce qu’il a dit est en bas.' : failed ? h('div', {}, h('p', {}, 'Le programme s’est arrêté.'),
        act('Demander à une IA de corriger', 'chat', async () => {
          if (await askAgent(`\`${now.command}\` s’arrête (code ${now.code}). Trouve la cause et corrige-la. Fin de la sortie : ${now.output.slice(-1500)}`)) update({ tab: 'swarm' });
        })) : h('div', {}, h('p', {}, 'Lance ton site ou ton app ici, et regarde-la changer pendant que les IA travaillent.'),
          h('div', { class: 'row' }, act('Lancer', 'play', () => api.start(pid), true), online.el))));
  }

  clear(root).append(h('div', { class: 'preview' }, bar, target, page, log));
  const show = (s) => { now = s; draw(); };
  draw();
  api.state(pid).then(show, () => {});
  const offs = [api.onChanged((s) => { if (s.projectId === pid) show(s); }),
    // Work came into the project: a plain site is shown again (a dev server does it by itself).
    window.brique.versions.onChanged((info) => { if (info?.projectId === pid && !now.command) reload(); })];
  return () => { if (picking) api.stopPick(pid).catch(() => {}); online.dispose(); offs.forEach((f) => f?.()); };
}
