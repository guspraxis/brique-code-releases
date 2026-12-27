// The pictures of the AIs' work: the site or the app they test (main yeux.js), the images they look at.
import { h, modal, toast } from './ui.js';

const pictures = new Map(); // key -> its picture, asked once
function picture(key, get) {
  if (!pictures.has(key)) {
    if (pictures.size > 80) pictures.delete(pictures.keys().next().value);
    pictures.set(key, get().catch(() => null));
  }
  return pictures.get(key);
}

const IMAGE = /\.(png|jpe?g|webp|gif|bmp)$/i;
// { same, key, text, load } of what an action of a conversation shows, or null.
export function pictureOf(id, a) {
  const name = ['apercu', 'web'].includes(a.kind) && /Photo (?:de sa fenêtre : )?(ia-[a-z0-9]+)/.exec(a.out || '')?.[1];
  if (name) return { same: name, key: name, text: a.what || 'Ce que l’agent a vu', load: () => picture(name, () => window.brique.apercu.photo(name)) };
  if (a.kind !== 'lire' || a.ok !== true || !IMAGE.test(a.what)) return null;
  const key = `${id} ${a.i}`;
  return { same: a.what, key, text: a.what, load: () => picture(key, () => window.brique.fil.image(id, a.what)) };
}

export function shot(p) {
  const el = h('button', { class: 'shot', title: `Agrandir : ${p.text}`, hidden: true, onclick: () => p.load().then((src) => modal({ title: p.text, wide: true, body: h('img', { class: 'seen-big', src, alt: p.text }) })) });
  p.load().then((src) => { if (src) { el.append(h('img', { src, alt: p.text })); el.hidden = false; } });
  return el;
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
