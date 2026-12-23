// « Copies du jour » (Historique tab): one copy of the game folder a day, made by Brique alone (main daily-copies.js),
// the 7 newest kept. « Restaurer » puts one back; a copy of now is made first, so it can always be undone.
import { h, icon, toast, modal, timeAgo } from './ui.js';
import { state } from './store.js';

const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(n / 1024))} Ko`);
const date = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

export function copiesBox() {
  const projectId = state.project.id;
  const list = h('div', { class: 'copies-list' });
  const makeBtn = h('button', { class: 'btn subtle small copies-make', onclick: make }, icon('download'), 'Faire une copie maintenant');

  async function load() {
    let items = [];
    try { items = await window.brique.copies.list(projectId); } catch { /* none */ }
    list.replaceChildren(...(items.length ? items.map((c) => h('div', { class: 'copies-row' },
      h('span', { class: 'dot green' }),
      h('b', {}, c.before ? 'Avant une restauration' : date(c.day)),
      h('span', { class: 'faint' }, `${timeAgo(c.at)} · ${size(c.size)}`),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn subtle small copies-restore', onclick: () => restore(c) }, icon('history'), 'Restaurer')))
      : [h('p', { class: 'faint', style: { margin: 0 } }, 'Pas encore de copie : Brique en fait une par jour toute seule (2 minutes après l’ouverture, puis chaque heure si le projet a changé).')]));
  }

  async function make() {
    makeBtn.disabled = true;
    try { const c = await window.brique.copies.make(projectId); toast(c ? 'Copie faite.' : 'Copie déjà en cours.', 'ok'); } catch (err) { toast(err.message, 'error'); }
    makeBtn.disabled = false;
    load();
  }

  function restore(c) {
    const m = modal({
      title: 'Revenir à cette copie ?',
      body: [
        h('p', { style: { margin: 0 } }, `Les fichiers du projet (mémoire, plan, scripts écrits par les agents, place .rbxl enregistrée) reviennent comme ${c.before ? 'avant la dernière restauration' : `le ${date(c.day)}`}.`),
        h('p', { class: 'faint', style: { margin: '8px 0 0' } }, 'Brique fait d’abord une copie de maintenant : tu pourras revenir en arrière. Rien n’est supprimé (les fichiers créés depuis restent).'),
      ],
      footer: [
        h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler'),
        h('button', { class: 'btn primary copies-confirm', onclick: async () => {
          m.close();
          try {
            const r = await window.brique.copies.restore(projectId, c.id);
            toast(`${r.files} fichiers remis. Dis à tes agents de relire memoire-ia/index.md.`, 'ok', 8000);
          } catch (err) { toast(err.message, 'error', 9000); }
          load();
        } }, icon('history'), 'Restaurer'),
      ],
    });
  }

  load();
  return h('div', { class: 'form-card copies-box' },
    h('div', { class: 'row', style: { justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' } },
      h('div', {}, h('b', {}, 'Copies du jour'), h('p', { class: 'faint', style: { margin: '2px 0 0' } }, 'Une copie du dossier par jour (les 7 dernières), puis une par semaine. Sans tes clés ni tes comptes.')),
      makeBtn),
    list);
}
