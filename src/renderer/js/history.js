// "Historique": what each AI did in this game, how long it took, and what it cost on the plan.
import { h, clear, timeAgo, whileShown } from './ui.js';
import { state, agentInfo } from './store.js';
import { clearHistoryButton } from './delete-game.js';
import { copiesBox } from './copies-ui.js';
import { versionsBox } from './versions-ui.js';

const fmt = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n));

function duration(sec) {
  if (sec == null) return '';
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60);
  return `${m} min ${String(sec % 60).padStart(2, '0')}`;
}

function cost(e) {
  if (e.status === 'running') return h('span', { class: 'muted' }, 'en cours…');
  const u = e.usage;
  if (!u) return h('span', { class: 'faint', title: 'Cet agent ne donne pas sa consommation.' }, '—');
  const parts = [h('span', { title: `${u.input} tokens envoyés, ${u.cached} relus du cache, ${u.output} écrits` }, `${fmt(u.input + u.output)} tokens`)];
  if (u.limit5hUsed != null) parts.push(h('span', { class: 'badge', title: `Limite de 5 h de ton abonnement ChatGPT : ${u.limit5h} % utilisés, semaine : ${u.limitWeek ?? '?'} %` }, `+${u.limit5hUsed} % limite 5 h`));
  return h('span', { class: 'row', style: { gap: '6px' } }, parts);
}

const big = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(2).replace('.', ',')} milliards` : n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} millions` : n.toLocaleString('fr-FR'));
const dollars = (n) => `${n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
const euros = (n) => `≈ ${(n * 0.86).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

let detailsOpen = false;
// Since the game began: tasks, tokens and cost per model, from the agents' own transcripts.
function renderTotals(box, t) {
  const stat = (value, label, sub) => h('div', { class: 'total-card' }, h('b', {}, value), h('span', {}, label), sub ? h('span', { class: 'faint' }, sub) : null);
  const since = t.since ? `depuis le ${new Date(t.since).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}` : '';
  box.replaceChildren(
    h('div', { class: 'totals' },
      stat(String(t.tasks), `tâche${t.tasks > 1 ? 's' : ''} faite${t.tasks > 1 ? 's' : ''}`, [since, t.stopped ? `${t.stopped} arrêtée${t.stopped > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')),
      stat(big(t.tokens), 'tokens au total', 'lus et écrits par les IA'),
      stat(dollars(t.cost), 'au prix API', euros(t.cost))),
    t.rows.length ? h('details', { class: 'totals-more', open: detailsOpen, ontoggle: (e) => { detailsOpen = e.currentTarget.open; } }, h('summary', {}, 'Détail par modèle'), h('table', { class: 'totals-table' },
      h('thead', {}, h('tr', {}, ...['Modèle', 'Réponses', 'Envoyés', 'Relus du cache', 'Écrits', 'Total', 'Prix API'].map((x) => h('th', {}, x)))),
      h('tbody', {}, ...t.rows.map((r) => h('tr', {},
        h('td', {}, h('b', {}, r.model), h('span', { class: 'faint' }, r.agent === 'codex' ? ' · Codex' : ' · Claude')),
        h('td', {}, r.answers.toLocaleString('fr-FR')),
        h('td', {}, fmt(r.input + r.cacheWrite)),
        h('td', {}, fmt(r.cacheRead)),
        h('td', {}, fmt(r.output)),
        h('td', {}, h('b', {}, fmt(r.tokens))),
        h('td', {}, r.cost == null ? h('span', { class: 'faint', title: 'Codex ne donne pas de prix : il passe par ton abonnement ChatGPT.' }, 'abonnement') : h('b', {}, dollars(r.cost))))))),
    h('p', { class: 'hint' },
      'Prix API : ce que ces tokens coûteraient sans abonnement. Avec un abonnement, rien n’est facturé en plus. ',
      '« Relus du cache » : à chaque réponse, l’IA relit la conversation. Une nouvelle conversation fait baisser ça.')) : '');
}

// What each AI and model gave: read when opened.
function resultsBox() {
  const scope = h('select', { class: 'input', 'aria-label': 'Projets comptés', style: { width: 'auto' }, onchange: () => load() },
    h('option', { value: '' }, 'Ce projet'), h('option', { value: 'tous' }, 'Tous mes projets'));
  const box = h('div', {});
  async function load() {
    try {
      const rows = await window.brique.history.resultats(scope.value ? null : state.project.id);
      const none = (why) => h('span', { class: 'faint', title: why }, '—');
      box.replaceChildren(rows.length ? h('table', { class: 'totals-table' },
        h('thead', {}, h('tr', {}, ...['IA', 'Demandes', 'Finies', 'Ajoutées du premier coup', 'Tokens par demande', 'Durée'].map((x) => h('th', {}, x)))),
        h('tbody', {}, ...rows.map((r) => h('tr', {},
          h('td', {}, h('b', {}, agentInfo(r.agentId).name), h('span', { class: 'faint' }, ` · ${r.modele || 'modèle non noté'}`)),
          h('td', {}, String(r.demandes)),
          h('td', {}, String(r.finies)),
          h('td', {}, r.essais ? h('b', {}, `${r.reussis} sur ${r.essais}`) : none('Aucun travail fait dans une copie')),
          h('td', {}, r.tokens == null ? none('Cette IA ne donne pas sa consommation.') : fmt(r.tokens)),
          h('td', {}, r.secondes == null ? '—' : duration(r.secondes)))))) : h('p', { class: 'faint' }, 'Aucune demande finie.'));
    } catch (err) { box.replaceChildren(h('span', { class: 'faint' }, `Résultats indisponibles : ${err.message}`)); }
  }
  return h('details', { class: 'totals-more results-more', ontoggle: (e) => { if (e.currentTarget.open) load(); } }, h('summary', {}, 'Résultats par IA'),
    h('div', { style: { margin: '10px 0' } }, scope), box,
    h('p', { class: 'hint' }, 'Tokens et durée : la demande du milieu, sans les tokens relus du cache. « Du premier coup » : le travail fait dans une copie, entré dans le projet sans correction. Avec peu de demandes, les écarts ne prouvent rien.'));
}

// The same request given to two AIs, kept once decided.
function comparisonsBox() {
  if (window.brique.web) return null;
  const box = h('div', { class: 'compares' });
  const tests = { ok: 'Tests réussis', non: 'Tests échoués' };
  async function load() {
    const pid = state.project.id;
    try {
      const [rows, active] = await Promise.all([window.brique.comparer.history(pid), window.brique.comparer.state(pid)]);
      box.replaceChildren(...(rows.length ? rows.map((x) => h('details', {},
        h('summary', {}, `${timeAgo(x.at)} · ${x.outcome || (active?.at === x.at ? 'En cours' : 'Interrompue')} · ${x.text.slice(0, 90)}`),
        ...x.sides.map((s) => h('p', {}, h('b', {}, s.name), ' · ', [s.files == null ? null : `${s.files} fichiers`, s.ms == null ? null : duration(Math.round(s.ms / 1000)), tests[s.tests] || 'Tests non confirmés'].filter(Boolean).join(' · '),
          h('br'), h('span', { class: 'faint' }, s.answer || 'Aucune réponse enregistrée'))))) : [h('p', { class: 'faint' }, 'Aucune. Choisis « Comparer deux IA… » à la place de l’IA, sous ta demande.')]));
    } catch (err) { box.replaceChildren(h('span', { class: 'faint' }, `Comparaisons indisponibles : ${err.message}`)); }
  }
  return h('details', { class: 'totals-more compares-more', ontoggle: (e) => { if (e.target === e.currentTarget && e.currentTarget.open) load(); } }, h('summary', {}, 'Comparaisons'), box);
}

// The rows drawn at first, then « Voir plus » (a game keeps up to 5000 tasks).
const PAGE = 200;
export function renderHistory(root) {
  const list = h('div', { class: 'history' });
  const totalsBox = h('div', { class: 'totals-box' }, h('span', { class: 'faint' }, 'Calcul des totaux… (la première fois peut prendre quelques secondes)'));
  let totalsTimer = null;
  let loadTimer = null;
  let limit = PAGE;
  async function loadTotals() {
    try { renderTotals(totalsBox, await window.brique.history.totals(state.project.id)); } catch (err) { totalsBox.replaceChildren(h('span', { class: 'faint' }, `Totaux indisponibles : ${err.message}`)); }
  }
  const summary = h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', marginBottom: '14px' } });
  async function load() {
    let entries = [];
    // One more than shown: says whether « Voir plus » has anything to show.
    try { entries = await window.brique.history.list(state.project.id, limit + 1); } catch { /* none yet */ }
    const more = entries.length > limit;
    if (more) entries = entries.slice(0, limit);
    const today = new Date().toDateString();
    const todays = entries.filter((e) => new Date(e.at).toDateString() === today);
    const tokens = todays.reduce((a, e) => a + (e.usage ? e.usage.input + e.usage.output : 0), 0);
    const lastCodex = entries.find((e) => e.usage && e.usage.limit5h != null);
    summary.replaceChildren(...[
      h('span', { class: 'chip' }, h('b', {}, String(todays.length)), ` tâche${todays.length > 1 ? 's' : ''} aujourd’hui`),
      h('span', { class: 'chip' }, h('b', {}, fmt(tokens)), ' tokens aujourd’hui'),
      lastCodex ? h('span', { class: 'chip', title: 'D’après Codex' }, 'Limite ChatGPT : ', h('b', {}, `${lastCodex.usage.limit5h} %`), ' (5 h) · ', h('b', {}, `${lastCodex.usage.limitWeek ?? '?'} %`), ' (semaine)') : null,
      h('span', { class: 'spacer' }),
      entries.length ? clearHistoryButton(state.project, load) : null,
    ].filter(Boolean));
    list.replaceChildren(...(entries.length ? entries.map((e) => {
      const info = agentInfo(e.agentId);
      const dot = e.status === 'running' ? 'orange pulse' : e.status === 'done' ? 'green' : 'red';
      return h('div', { class: 'history-row' },
        h('span', { class: `dot ${dot}` }),
        h('div', { class: 'history-main' },
          h('div', { class: 'row', style: { gap: '8px' } },
            h('span', { class: 'mark', style: { '--agent': info.color } }), h('b', {}, e.agent),
            h('span', { class: 'faint' }, timeAgo(e.at)),
            e.status === 'stopped' ? h('span', { class: 'badge warn' }, 'arrêté') : null),
          h('span', { class: 'history-request' }, e.request)),
        h('div', { class: 'history-side' }, h('span', {}, duration(e.seconds)), cost(e)));
    }) : [h('div', { class: 'empty-state' }, 'Aucune tâche pour l’instant. Chaque demande faite à une IA apparaîtra ici.')]),
    ...(more ? [h('button', { class: 'btn subtle small history-more', onclick: () => { limit += PAGE; load(); } }, `Voir plus (les ${PAGE} tâches d’avant)`)] : []));
  }
  // Each task writes its line several times (start, end, tokens), on every page: one reload a moment later.
  function loadSoon() {
    clearTimeout(loadTimer);
    loadTimer = setTimeout(load, 1500);
  }

  // « Versions du code » (versions-ui.js): every version, going back, « Corriger la version en ligne ».
  const versions = versionsBox();
  clear(root).append(h('div', { class: 'content' }, h('div', { class: 'wrap wide' },
    summary,
    totalsBox,
    resultsBox(),
    comparisonsBox(),
    versions,
    copiesBox(),
    h('h3', { style: { margin: '20px 0 10px' } }, 'Demandes faites'),
    list,
    h('p', { class: 'hint', style: { marginTop: '14px' } },
      'Tokens : le texte lu et écrit par l’IA. ',
      'Antigravity et Gemini ne donnent pas encore leur consommation.'))));
  load();
  loadTotals();
  const off = window.brique.history.onUpdate(({ projectId }) => {
    if (projectId !== state.project?.id) return;
    loadSoon();
    clearTimeout(totalsTimer);
    totalsTimer = setTimeout(loadTotals, 3000);
  });
  // « il y a 2 min » stays right.
  const stop = whileShown(list, load, 30000);
  return () => { off(); stop(); clearTimeout(totalsTimer); clearTimeout(loadTimer); versions.dispose?.(); };
}
