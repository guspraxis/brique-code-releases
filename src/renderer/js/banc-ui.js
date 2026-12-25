// « Avec ou sans Brique » (main: banc.js): the same requests to the same AI, in Brique and alone, and what was checked.
import { h, icon, toast, timeAgo, modal } from './ui.js';
import { state } from './store.js';

const time = (ms) => (ms < 60000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60000)} min ${String(Math.round((ms % 60000) / 1000)).padStart(2, '0')}`);
const good = (r) => r.checks.filter((c) => c.ok).length;
const use = ({ cout, jetons }) => (cout ? `${cout.toFixed(2).replace('.', ',')} $` : jetons ? `${Math.round(jetons / 1000)} k jetons` : '');

export function bancBox() {
  const api = window.brique.banc;
  let now = { on: false, lignes: [] };
  const who = h('select', { class: 'select banc-ia' });
  const run = h('button', { class: 'btn small banc-run', onclick: () => (now.on ? api.stop() : ask()) });
  const when = h('span', { class: 'faint' });
  const result = h('div', { class: 'banc-result' });

  function ask() {
    const name = who.selectedOptions[0]?.textContent;
    const go = () => { m.close(); api.start(who.value).catch((err) => toast(err.message, 'error')); };
    const m = modal({
      title: `Comparer ${name} avec et sans Brique ?`,
      body: [h('p', { style: { margin: 0 } }, `${name} reçoit cinq petites demandes, deux fois : dans Brique, puis seul. Il garde ton modèle et ton effort. Compte 10 à 20 minutes, et une vraie part de ton abonnement : l’équivalent de dix demandes.`),
        h('p', { class: 'faint', style: { margin: '8px 0 0' } }, 'Tout se passe dans des dossiers à part, effacés à la fin. Tes projets ne sont pas touchés.')],
      footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler'), h('button', { class: 'btn primary banc-yes', onclick: go }, 'Lancer')],
    });
  }

  function side(r) {
    if (r.etat === 'cours') return h('td', {}, h('span', { class: 'dot orange pulse' }), ' En cours');
    if (!r.checks) return h('td', { class: 'faint', title: r.note || '' }, r.etat === 'attente' ? '…' : r.note || 'Pas fait');
    const all = good(r) === r.checks.length;
    return h('td', {}, h('b', { class: all ? 'plus' : '' }, `${good(r)}/${r.checks.length}`), h('span', { class: 'faint' }, ` ${time(r.ms)}`));
  }

  function missed(l) {
    const list = ['avec', 'sans'].flatMap((s) => (l[s].checks || []).filter((c) => !c.ok).map((c) => h('li', {}, h('b', {}, s === 'avec' ? 'Avec Brique : ' : 'Seul : '), c.name)));
    return list.length ? h('details', {}, h('summary', {}, 'Ce qui manque'), h('ul', {}, ...list)) : null;
  }

  // Said as it is, also when Brique does no better.
  function verdict({ total, ia }) {
    if (!total) return null;
    const { avec, sans } = total;
    const gap = avec.ok - sans.ok;
    const says = Math.abs(gap) <= 1 ? 'Pas de vraie différence de qualité sur cet essai.' : gap > 0 ? `Mieux avec Brique : ${gap} points de plus.` : `Moins bien avec Brique : ${-gap} points de moins.`;
    return h('div', { class: 'banc-total' }, h('b', {}, says),
      h('span', {}, `Avec Brique : ${avec.ok}/${avec.sur}, ${time(avec.ms)}${use(avec) && `, ${use(avec)}`}. ${ia} seul : ${sans.ok}/${sans.sur}, ${time(sans.ms)}${use(sans) && `, ${use(sans)}`}.`),
      h('span', { class: 'faint' }, 'Une seule fois chaque demande : un petit écart peut venir du hasard.'));
  }

  function draw() {
    const had = who.value || now.agentId;
    who.replaceChildren(...state.catalog.filter((a) => a.installed).map((a) => h('option', { value: a.id }, a.name)));
    if (had) who.value = had;
    if (!who.value) who.selectedIndex = 0;
    who.disabled = now.on;
    run.disabled = !now.on && !who.value;
    run.replaceChildren(icon(now.on ? 'stop' : 'play'), now.on ? 'Arrêter' : 'Comparer');
    when.textContent = now.at && !now.on ? `${now.ia}${now.modele ? ` (${now.modele})` : ''}, ${timeAgo(now.at)}` : '';
    result.replaceChildren(...[
      !now.on && verdict(now),
      now.note && h('p', { class: 'essai-care' }, now.note),
      now.lignes.length && h('table', { class: 'banc-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Demande'), h('th', {}, 'Avec Brique'), h('th', {}, 'Seul'))),
        h('tbody', {}, ...now.lignes.map((l) => h('tr', { 'data-id': l.id }, h('td', { title: l.texte }, l.nom, missed(l)), side(l.avec), side(l.sans))))),
    ].filter(Boolean));
  }

  const el = h('div', { class: 'form-card banc', style: { marginTop: '18px' } },
    h('b', {}, 'Avec ou sans Brique'),
    h('p', { class: 'faint', style: { margin: 0 } }, 'La même IA fait les mêmes demandes dans Brique et toute seule, puis Brique vérifie les deux de la même façon : est-ce que l’appli t’apporte vraiment quelque chose ?'),
    h('div', { class: 'row' }, who, run, when),
    result);
  draw();
  const show = (s) => { now = s; draw(); };
  api.state().then(show, () => {});
  el.dispose = api.onChanged(show);
  return el;
}
