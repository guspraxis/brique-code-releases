// The steps of the plan, one under the other: who does what, and when each one is finished (main: plan-etapes.js).
import { h, icon, toast, whileShown, moreMenu } from './ui.js';
import { state } from './store.js';
import { askAgent } from './agents.js';

const FORMAT = 'Chaque étape s’écrit « - [ ] un résultat précis », puis en dessous, décalé de deux espaces, « - Fini quand : ce qu’on peut voir ou essayer » et « - Fichiers : ceux à changer, séparés par des virgules ».';
export const PLAN_ASK = `Lis la description et le projet, puis écris dans memoire-ia/plan.md un plan en étapes, dans l’ordre où les faire, sans rien coder pour l’instant. ${FORMAT} Une étape tient en une demande. Garde celles déjà cochées. S’il te manque un choix important, demande-le-moi avant d’écrire.`;
const PRECISE_ASK = `Dans memoire-ia/plan.md, complète les étapes à faire qui n’ont pas de « Fini quand », sans changer les autres et sans rien coder. ${FORMAT}`;

export function planList(pid, { onSteps }) {
  let steps = [];
  let last = '';
  let editing = null; // the text of the step being changed
  const list = h('div', { class: 'plan-steps' });

  async function change(what) {
    try { show(await window.brique.projects.step(pid, what)); return true; } catch (err) { toast(err.message, 'error'); read(); return false; }
  }

  function form(s, done) {
    const text = h('input', { class: 'input step-text', maxlength: '200', placeholder: 'Une étape. Exemple : panier avec le total', value: s?.text || '' });
    const fini = h('input', { class: 'input step-fini', maxlength: '300', placeholder: 'Fini quand… Exemple : ajouter deux vélos affiche le bon total', value: s?.fini || '' });
    const files = s ? h('input', { class: 'input', maxlength: '300', placeholder: 'Fichiers. Exemple : src/panier', value: s.fichiers || '' }) : null;
    const save = async () => {
      if (!text.value.trim()) { text.focus(); return; }
      const what = { text: text.value, fini: fini.value, fichiers: files?.value || '' };
      if (!s) { if (await change({ quoi: 'ajouter', ...what })) { text.value = ''; fini.value = ''; text.focus(); } return; }
      editing = null;
      if (!await change({ quoi: 'modifier', was: s.text, ...what })) { editing = s.text; }
      done?.();
    };
    return h('div', { class: s ? 'step-form' : 'step-form step-new', onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) save(); if (e.key === 'Escape' && s) { editing = null; draw(); } } },
      text, fini, files,
      h('div', { class: 'row' }, h('button', { class: `btn small step-save${s ? ' primary' : ''}`, onclick: save }, icon(s ? 'check' : 'plus'), s ? 'Enregistrer' : 'Ajouter'),
        s ? h('button', { class: 'btn small subtle', onclick: () => { editing = null; draw(); } }, 'Annuler') : null));
  }

  function row(s) {
    if (editing === s.text) return form(s, draw);
    const done = s.state === 'faite';
    const mine = steps.filter((x) => x.titre === s.titre);
    const doIt = () => askAgent(`Prends l’étape ${s.n} du plan (« ${s.text} »), fais-la et vérifie qu’elle est vraiment finie.`);
    return h('div', { class: `step ${s.state}`, 'data-n': s.n },
      h('button', { class: 'step-box', role: 'checkbox', 'aria-checked': String(done), title: done ? 'Remettre à faire' : 'Marquer comme faite', onclick: () => change({ quoi: 'cocher', was: s.text, faite: !done }) }, done ? icon('check') : null),
      h('div', { class: 'step-body' },
        h('div', { class: 'step-title' }, s.text),
        s.fini ? h('div', { class: 'step-line' }, h('span', {}, 'Fini quand'), s.fini) : null,
        s.fichiers ? h('div', { class: 'step-line' }, h('span', {}, 'Fichiers'), s.fichiers.replace(/`/g, '')) : null,
        ...s.plus.map((l) => h('div', { class: 'step-line' }, l)),
        s.note ? h('div', { class: 'step-line' }, h('span', {}, 'Note'), s.note) : null),
      s.by ? h('span', { class: `step-who${s.state === 'en-cours' ? ' on' : ''}` }, done ? s.by : `${s.by} ${s.state === 'prete' ? 'a fini, à ajouter' : 's’en occupe'}`) : null,
      s.state === 'libre' ? h('button', { class: 'btn small step-go', title: 'Donner cette étape à une IA', onclick: doIt }, icon('play'), 'Faire') : null,
      moreMenu([
        ['Modifier', 'pencil', '', 'step-edit', () => { editing = s.text; draw(); list.querySelector('.step-form .step-text')?.focus(); }],
        mine[0] !== s && ['Monter', 'up', '', '', () => change({ quoi: 'deplacer', was: s.text, vers: -1 })],
        mine.at(-1) !== s && ['Descendre', 'down', '', '', () => change({ quoi: 'deplacer', was: s.text, vers: 1 })],
        ['Enlever', 'trash', '', 'step-remove', () => change({ quoi: 'enlever', was: s.text })],
      ]).el);
  }

  function draw() {
    const vague = steps.filter((s) => s.state === 'libre' && !s.fini).length;
    const titles = [...new Set(steps.map((s) => s.titre))];
    const open = list.querySelector('.steps-done')?.open;
    const some = steps.filter((s) => s.state !== 'faite');
    const done = steps.filter((s) => s.state === 'faite');
    const parts = titles.flatMap((t) => { const its = some.filter((s) => s.titre === t); return its.length ? [titles.length > 1 && t ? h('h3', {}, t) : null, ...its.map(row)] : []; }).filter(Boolean);
    list.replaceChildren(
      ...(steps.length ? [] : [h('p', { class: 'faint steps-none' }, 'Pas encore de plan. Écris une étape, ou demande-le à une IA : elle lit ton projet et n’écrit que le plan.')]),
      ...(vague ? [h('div', { class: 'row steps-vague' }, h('span', {}, vague > 1 ? `${vague} étapes ne disent pas quand elles sont finies : une IA peut s’arrêter trop tôt.` : 'Une étape ne dit pas quand elle est finie : une IA peut s’arrêter trop tôt.'),
        h('button', { class: 'btn small', onclick: () => askAgent(PRECISE_ASK) }, vague > 1 ? 'Les faire préciser' : 'La faire préciser'))] : []),
      ...parts,
      ...(done.length ? [h('details', { class: 'steps-done', open: open ?? !some.length }, h('summary', {}, done.length > 1 ? `${done.length} étapes faites` : 'Une étape faite'), ...done.map(row))] : []));
    onSteps(steps);
  }

  function show(now) {
    const key = JSON.stringify(now);
    if (key === last) return;
    last = key;
    steps = now;
    if (editing && steps.some((s) => s.text === editing)) return;
    editing = null;
    draw();
  }
  const read = () => window.brique.projects.steps(pid).then((s) => { if (state.project?.id === pid) show(s); }).catch(() => {});
  onSteps([]);
  read();
  const el = h('div', { class: 'step-list' }, list, form(null));
  return { el, read, stop: whileShown(el, read, 3000) };
}
