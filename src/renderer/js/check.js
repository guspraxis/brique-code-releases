// « Contrôle »: the project's tests, what is wrong in its memory, what the AIs are given, and a summary to pass on.
import { h, icon, clear, toast, timeAgo } from './ui.js';
import { state } from './store.js';
import { askAgent } from './agents.js';
import { openInFiles } from './files.js';
import { writeTo } from './composer.js';
import { understand } from './brain-data.js';

const unsent = new Map(); // project id -> a summary that did not go to an AI

export function renderCheck(root) {
  const pid = state.project.id;
  const api = window.brique;
  const page = h('div', { class: 'wrap wide check' }, h('div', { class: 'center' }, h('div', { class: 'spinner' })));
  clear(root).append(h('div', { class: 'content' }, page));
  Promise.all([api.memoire.read(pid), api.memoire.context(pid), api.memoire.resume(pid), api.history.list(pid, 200)])
    .then(([memory, context, summary, tasks]) => { if (page.isConnected) draw(memory, context, summary, tasks); }, (err) => toast(err.message, 'error'));
  const card = (title, text, ...body) => h('section', { class: 'check-card' }, h('h3', {}, title), text ? h('p', { class: 'muted' }, text) : null, ...body);

  function draw(memory, context, summary, tasks) {
    const wrong = memory.fiches.filter((n) => n.soucis?.length);
    const twice = understand([], [], memory).duplicates;
    const failed = tasks.filter((t) => /err|fail|échec|stopped/i.test(t.status)).slice(0, 15);

    const says = h('span', { class: 'muted check-says' });
    const out = h('pre', { hidden: true });
    let output = '';
    const fix = h('button', { class: 'btn small check-fix', hidden: !wrong.length, onclick: () => writeTo(pid, ['Vérifie les problèmes signalés et propose une correction ciblée.', ...wrong.map((n) => `${n.name} · ${n.soucis.join(', ')}`), output.slice(-3000)].filter(Boolean).join('\n')) }, icon('chat'), 'Préparer une demande de correction');
    const run = h('button', { class: 'btn small check-run', onclick: async () => {
      run.disabled = true;
      says.textContent = 'Les tests tournent…';
      try {
        const r = await api.espaces.test(pid);
        says.textContent = !r.ran ? 'Aucun test lancé : ce projet n’en a pas, ou ils ne sont pas prêts.' : r.ok ? 'Tests réussis.' : 'Des tests échouent.';
        output = r.ran && !r.ok ? [r.command, r.output].filter(Boolean).join('\n') : '';
        out.textContent = [r.command, r.output].filter(Boolean).join('\n');
        out.hidden = !out.textContent;
        fix.hidden = !output && !wrong.length;
      } catch (err) { says.textContent = err.message; } finally { run.disabled = false; }
    } }, icon('play'), 'Lancer les tests');

    const budget = h('select', { class: 'select check-budget', onchange: () => api.memoire.budget(pid, Number(budget.value)).then(() => toast('Enregistré.', 'ok', 1500), (err) => toast(err.message, 'error')) },
      ...[0, 240, 480, 900].map((n) => h('option', { value: n, selected: context.budget === n }, n ? `Jusqu’à ${n} lettres` : 'Aucun rappel')));

    const text = h('textarea', { class: 'textarea', rows: 8, 'aria-label': 'Résumé' });
    text.value = unsent.get(pid) || summary;
    const who = h('select', { class: 'select', 'aria-label': 'L’IA qui reçoit le résumé' }, ...state.catalog.filter((a) => a.installed).map((a) => h('option', { value: a.id }, a.name)));
    const send = h('button', { class: 'btn primary check-send', onclick: async () => {
      if (!text.value.trim()) { text.focus(); return; }
      send.disabled = true;
      unsent.set(pid, text.value);
      try {
        if (await askAgent(text.value, { fresh: true, agentId: who.value, copie: true })) unsent.delete(pid);
        else toast('Ton texte est gardé dans Cerveau › Contrôle.');
      } finally { send.disabled = false; }
    } }, 'Envoyer');

    page.replaceChildren(
      card('Tests du projet', '', h('div', { class: 'row' }, run, fix, says), out),
      card('Mémoire à vérifier', wrong.length || twice.length ? '' : 'Rien à signaler.',
        ...wrong.map((n) => h('button', { class: 'check-line', onclick: () => openInFiles(`memoire-ia/${n.name}.md`) }, h('b', {}, n.title || n.name), h('span', {}, n.soucis.join(', ')))),
        ...twice.map((pair) => h('p', {}, `Même titre deux fois : ${pair.join(' et ')}`))),
      failed.length ? card('Demandes interrompues ou en échec', '', ...failed.map((t) => h('div', { class: 'check-line' }, h('b', {}, t.request), h('span', {}, `${t.agent || ''} · ${timeAgo(t.at)}`)))) : '',
      card('Ce que les IA reçoivent au départ', `Le guide de Brique : ${context.guide.toLocaleString('fr-FR')} lettres. La liste des fiches : ${context.index.toLocaleString('fr-FR')} lettres.`,
        h('label', { class: 'check-choice' }, 'Rappels de mémoire ajoutés à une demande', budget)),
      card('Passer le relais', 'Un résumé du projet pour une nouvelle conversation. Relis-le avant de l’envoyer.', text,
        who.options.length ? h('div', { class: 'row' }, who, send) : h('p', { class: 'muted' }, 'Aucune IA installée.')));
  }
}
