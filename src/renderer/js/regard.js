// « Ce que voit l'IA »: beside its conversation, the photos of the site or the app it is testing (main yeux.js), as they come.
import { h, icon, modal, toast } from './ui.js';
import { state, update } from './store.js';

const KEEP = 30;
const seen = new Map(); // terminal id -> { list: [{ photo, text, errors }], at, now, closed }
const photos = new Map(); // name -> its picture, asked once
let draw = () => {};

export function photo(name) {
  if (!photos.has(name)) {
    if (photos.size > 60) photos.delete(photos.keys().next().value);
    photos.set(name, window.brique.apercu.photo(name).catch(() => null));
  }
  return photos.get(name);
}

export function enlarge(name, text) {
  photo(name).then((src) => src && modal({ title: text || 'Ce que l’IA a vu', wide: true, body: h('img', { class: 'seen-big', src, alt: text || '' }) }));
}

window.brique.apercu.onSeen(({ who, text, photo: name, errors }) => {
  if (!who) return;
  if (!seen.has(who)) seen.set(who, { list: [], at: 0, now: '', closed: false });
  const s = seen.get(who);
  s.now = text;
  if (name) {
    const last = s.at === s.list.length - 1 || !s.list.length;
    s.list.push({ photo: name, text, errors: errors || [] });
    if (s.list.length > KEEP) { s.list.shift(); s.at = Math.max(0, s.at - 1); }
    if (last) s.at = s.list.length - 1;
    s.now = '';
  }
  draw(who);
});

export function regardView() {
  const img = h('img', { alt: 'Ce que l’IA voit' });
  const says = h('p', { class: 'seen-says' });
  const errors = h('ul', { class: 'seen-errors' });
  const where = h('span', { class: 'faint' });
  const step = (d) => () => { const s = seen.get(id); s.at = Math.min(s.list.length - 1, Math.max(0, s.at + d)); show(id); };
  const before = h('button', { class: 'icon-btn', title: 'Photo d’avant', onclick: step(-1) }, '‹');
  const after = h('button', { class: 'icon-btn', title: 'Photo d’après', onclick: step(1) }, '›');
  const el = h('aside', { class: 'seen', hidden: true },
    h('div', { class: 'seen-head' }, h('b', {}, 'Ce que voit l’IA'), h('span', { class: 'spacer' }), before, where, after,
      h('button', { class: 'icon-btn', title: 'Cacher (revient au prochain test)', onclick: () => { seen.get(id).closed = seen.get(id).list.length; show(id); } }, icon('x'))),
    h('button', { class: 'seen-photo', title: 'Agrandir', onclick: () => { const x = seen.get(id)?.list[seen.get(id).at]; if (x) enlarge(x.photo, x.text); } }, img),
    says, errors,
    h('button', { class: 'btn small', onclick: () => update({ tab: 'preview' }) }, icon('play'), 'Ouvrir l’aperçu'));
  let id = null;

  function show(terminal) {
    id = terminal;
    const s = seen.get(id);
    const x = s?.list[s.at];
    el.hidden = !s || (s.closed !== false && s.closed === s.list.length);
    if (el.hidden) return;
    says.textContent = s.now || x?.text || '';
    says.classList.toggle('live', Boolean(s.now));
    img.parentElement.hidden = !x;
    if (x) photo(x.photo).then((src) => { if (src && seen.get(id)?.list[seen.get(id).at] === x) img.src = src; });
    errors.replaceChildren(...(x?.errors || []).map((e) => h('li', {}, e)));
    where.textContent = s.list.length > 1 ? `${s.at + 1}/${s.list.length}` : '';
    before.hidden = after.hidden = s.list.length < 2;
    before.disabled = !s.at;
    after.disabled = s.at >= s.list.length - 1;
  }
  draw = (who) => { if (who === id) show(id); };
  for (const old of seen.keys()) if (!state.sessions.has(old)) seen.delete(old);
  return { el, show, dispose: () => { draw = () => {}; } };
}

// « La main partout »: out of the project too, for the person's own projects.
export async function everywhere() {
  const on = await window.brique.apercu.everywhere();
  const m = modal({
    title: 'La main partout',
    body: h('div', { class: 'everywhere-says' },
      h('p', {}, on ? 'C’est activé : tes IA travaillent dans tous tes dossiers, sans te demander.' : 'Aujourd’hui, tes IA sont libres dans leur projet et te demandent pour le reste du PC.'),
      h('p', {}, `${on ? 'Elles peuvent' : 'Activé, elles pourront'} aussi lire et écrire dans ton Bureau, tes Documents, tes Téléchargements et tes autres dossiers, et installer des programmes.`),
      h('p', {}, 'Claude et Codex te demandent toujours avant de supprimer hors du projet, de mettre en ligne, ou de toucher aux réglages du PC. Pour Codex, il faut avoir accepté son garde-fou à son premier démarrage.'),
      h('p', { class: 'faint' }, 'Le bouton « Annuler » ne marche que dans le projet : garde une copie de ce qui compte. Pour Claude et Codex. Jamais pour un projet reçu de quelqu’un.'),
    ),
    footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Fermer'),
      h('button', { class: `btn ${on ? '' : 'primary'} everywhere-set`, onclick: async () => {
        try { await window.brique.apercu.everywhere(!on); m.close(); toast(on ? 'Désactivé. Relance les IA ouvertes pour l’appliquer.' : 'Activé. Relance les IA ouvertes pour l’appliquer (« … » puis « Relancer »).', 'ok', 6000); } catch (err) { toast(err.message, 'error'); }
      } }, on ? 'Désactiver' : 'Activer')],
  });
}
