// « Tester mes IA » (main: essai.js): one click, each AI tried for real, the exact error to copy when one fails.
import { h, icon, toast, timeAgo } from './ui.js';
import { update } from './store.js';

const DOT = { ok: 'green', warn: 'yellow', bad: 'red', cours: 'orange pulse', attente: '' };

export function essaiBox() {
  const api = window.brique.essai;
  let now = { on: false, lines: [] };
  const button = h('button', { class: 'btn small primary essai-run', onclick: () => (now.on ? api.stop() : api.start()).catch((err) => toast(err.message, 'error')) });
  const copy = h('button', { class: 'btn small essai-copy', onclick: () => window.brique.clipboard.write(asText()).then(() => toast('Résultat copié : colle-le dans ton message.', 'ok'), (err) => toast(err.message, 'error')) }, icon('copy'), 'Copier le résultat');
  const result = h('div', { class: 'essai-lines' });
  const when = h('span', { class: 'faint' });

  const asText = () => ['Test des IA de Brique Code', ...now.lines.flatMap((l) => [`\n${l.name}`, ...l.steps.map((s) => `${{ ok: '[ok]', warn: '[attention]', bad: '[erreur]' }[s.state] || '[…]'} ${s.text}`), ...(l.shape ? ['Ses conversations :', l.shape] : []), ...(l.screen ? ['Son écran :', l.screen] : [])])].join('\n');

  function draw() {
    button.replaceChildren(icon(now.on ? 'stop' : 'play'), now.on ? 'Arrêter le test' : 'Tester mes IA');
    copy.hidden = now.on || !now.lines.length;
    when.textContent = !now.on && now.at ? `Testé ${timeAgo(now.at)}` : '';
    result.replaceChildren(...now.lines.map((l) => h('div', { class: `essai-line essai-${l.state}`, 'data-id': l.id },
      h('span', { class: `dot ${DOT[l.state]}` }),
      h('b', {}, l.name),
      h('div', {}, ...(l.steps.length ? l.steps.map((s) => h('div', { class: s.state === 'bad' ? 'essai-wrong' : s.state === 'warn' ? 'essai-care' : s.state === 'cours' ? 'faint' : '' }, s.text)) : [h('span', { class: 'faint' }, 'En attente…')]),
        l.missing ? h('button', { class: 'btn small', onclick: () => update({ view: 'setup' }) }, 'Installer ce qui manque') : null,
        l.screen ? h('details', {}, h('summary', {}, 'Ce qu’elle affiche'), h('pre', { class: 'test-output' }, l.screen)) : null))));
  }

  const el = h('div', { class: 'form-card essai', style: { marginTop: '18px' } },
    h('b', {}, 'Tester mes IA'),
    h('p', { class: 'faint', style: { margin: 0 } }, 'Brique lance chaque IA pour de vrai, lui fait écrire un petit fichier, et vérifie GitHub. Quelques minutes, et un tout petit peu de chaque abonnement.'),
    h('div', { class: 'row' }, button, copy, when),
    result);
  draw();
  const show = (s) => { now = s; draw(); };
  api.state().then(show, () => {});
  el.dispose = api.onChanged(show);
  return el;
}
