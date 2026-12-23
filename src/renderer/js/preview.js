// « Aperçu »: the project's site, running on this PC, beside the AIs (main: apercu.js).
import { h, icon, clear, toast } from './ui.js';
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
  const page = h('div', { class: 'preview-page' });
  const output = h('pre', { class: 'test-output' });
  const log = h('details', { class: 'preview-log' }, h('summary', {}, 'Ce que dit le programme'), output);
  const frame = h('iframe', { title: 'Aperçu du projet', sandbox: 'allow-scripts allow-same-origin allow-forms allow-modals', style: { width } });
  const reload = () => { if (shown) frame.src = shown; };

  function draw() {
    const sizes = h('div', { class: 'row' }, ...SIZES.map(([w, label]) => h('button', { class: `btn subtle small${w === width ? ' on' : ''}`, onclick: () => { width = w; frame.style.width = w; draw(); } }, label)));
    bar.replaceChildren(
      now.on ? act('Arrêter', 'stop', () => api.stop(pid)) : act('Lancer', 'play', () => api.start(pid), true),
      ...(now.url ? [act('Recharger', 'refresh', reload), sizes, h('span', { class: 'spacer' }), h('span', { class: 'faint' }, now.url), act('Navigateur', 'external', () => api.browser(pid))] : []));
    output.textContent = now.output || '';
    output.scrollTop = output.scrollHeight;
    log.style.display = now.command ? '' : 'none';
    if (now.url) {
      if (shown !== now.url) { shown = now.url; reload(); page.replaceChildren(frame); }
      return;
    }
    shown = null;
    const failed = !now.on && now.code;
    if (failed) log.open = true;
    page.replaceChildren(h('div', { class: 'empty-state' },
      now.on ? 'Démarrage…' : failed ? h('div', {}, h('p', {}, 'Le programme s’est arrêté.'),
        act('Demander à une IA de corriger', 'sparkles', async () => {
          if (await askAgent(`\`${now.command}\` s’arrête (code ${now.code}). Trouve la cause et corrige-la. Fin de la sortie : ${now.output.slice(-1500)}`)) update({ tab: 'swarm' });
        })) : 'Lance ton site ou ton app ici, et regarde-la changer pendant que les IA travaillent.'));
  }

  clear(root).append(h('div', { class: 'preview' }, bar, page, log));
  const show = (s) => { now = s; draw(); };
  draw();
  api.state(pid).then(show, () => {});
  const offs = [api.onChanged((s) => { if (s.projectId === pid) show(s); }),
    // Work came into the project: a plain site is shown again (a dev server does it by itself).
    window.brique.versions.onChanged((info) => { if (info?.projectId === pid && !now.command) reload(); })];
  return () => offs.forEach((f) => f?.());
}
