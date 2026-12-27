// « Tâches »: the steps of the plan in three columns, and an agent for any of them (main: plan-etapes.js).
// board: what Autopilot does with them (main: taches.js).
import { h, icon, toast, whileShown, moreMenu } from './ui.js';
import { state, update, agentInfo } from './store.js';
import { launchAgent, preferredAgent } from './agents.js';
import { badge } from './crew.js';
import { count, isOver } from './pilot.js';

const DONE_SHOWN = 8;

const FORMAT = [
  'Chaque étape s’écrit « - [ ] un résultat précis », puis en dessous, décalé de deux espaces :',
  '« - Fini quand : ce qu’on peut voir ou essayer ». Si une commande du projet suffit à le vérifier, mets-la seule entre accents graves (`npm test`) : Brique la lancera ;',
  '« - Fichiers : ceux à changer, séparés par des virgules » ;',
  '« - Attend : rien » si elle peut se faire en même temps que les autres, ou le texte exact des étapes qu’elle attend, séparées par « ; ». Sans cette ligne, elle attend toutes les étapes au-dessus.',
].join('\n');
export const planAsk = (goal = '') => `Lis la description et le projet, puis écris dans memoire-ia/plan.md un plan en étapes, dans l’ordre où les faire, sans rien coder pour l’instant.${goal ? `\nCe que je veux : ${goal}` : ''}
${FORMAT}
Chaque étape peut être faite par une nouvelle IA qui relit le projet : regroupe les petits changements liés, vise 3 à 6 étapes, plus seulement si l’objectif l’exige. Garde celles déjà cochées. S’il te manque un choix important, demande-le-moi avant d’écrire.`;
export const PRECISE_ASK = `Dans memoire-ia/plan.md, complète les étapes à faire qui n’ont pas de « Fini quand », sans changer les autres et sans rien coder.\n${FORMAT}`;

// What launchAgent needs for a step: { text, step, agentId }.
export function stepRequest(s) {
  const agentId = state.catalog.find((a) => a.installed && s.ia && same(a.name, s.ia))?.id || preferredAgent();
  return {
    agentId, step: s.text,
    text: [`Fais cette tâche du plan : « ${s.text} ».`, s.fini && `Fini quand : ${s.fini}`, s.fichiers && `Fichiers : ${s.fichiers}`,
      'Elle est déjà à ton nom. Une fois vérifiée pour de vrai, dis-le avec l’outil equipe, action "finir".'].filter(Boolean).join('\n'),
  };
}
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

export function planList(pid, { onSteps }) {
  let steps = [];
  let board = { list: [] };
  let last = '';
  let editing = null; // the text of the step being changed
  const columns = [['a-faire', 'À faire'], ['en-cours', 'En cours'], ['fini', 'Fini']].map(([id, label]) => {
    const number = h('small');
    const box = h('div', { class: 'task-list' });
    return { id, number, box, el: h('section', { class: 'task-col', 'data-col': id }, h('h2', {}, label, number), id === 'a-faire' ? form(null) : null, box) };
  });
  const list = h('div', { class: 'tasks' }, columns.map((c) => c.el));
  const launching = new Set(); // the steps an agent is being opened for
  let allDone = false;

  async function change(what) {
    try { show(await window.brique.projects.step(pid, what)); return true; } catch (err) { toast(err.message, 'error'); read(); return false; }
  }

  function form(s, done) {
    const text = h('textarea', { class: 'input step-text', rows: 1, maxlength: '4000', placeholder: s ? 'La tâche' : '+ Ajouter une tâche', value: s?.text || '' });
    const fini = h('input', { class: 'input step-fini', maxlength: '1000', placeholder: 'Fini quand… Exemple : ajouter deux vélos affiche le bon total', value: s?.fini || '' });
    const files = s ? h('input', { class: 'input step-files', maxlength: '1000', placeholder: 'Fichiers. Exemple : src/panier', value: s.fichiers || '' }) : null;
    const above = s ? steps.slice(0, steps.indexOf(s)).filter((x) => x.state !== 'faite') : [];
    const order = h('select', { class: 'input step-order', title: 'Quand Autopilot la commence' }, h('option', { value: '' }, 'Après celles au-dessus'), h('option', { value: 'rien' }, 'En même temps que les autres'),
      ...above.map((x) => h('option', { value: x.text }, `Après « ${x.text.slice(0, 60)} »`)));
    if (s?.attend && ![...order.options].some((o) => same(o.value, s.attend))) order.append(h('option', { value: s.attend }, `Après « ${s.attend.slice(0, 60)} »`));
    if (s?.attend) order.value = [...order.options].find((o) => same(o.value, s.attend)).value;
    const who = h('select', { class: 'input step-ia', title: 'L’IA qui la fera avec Autopilot' }, h('option', { value: '' }, 'IA choisie par Brique'), ...state.catalog.filter((a) => a.installed).map((a) => h('option', {}, a.name)));
    if (s?.ia) { if (![...who.options].some((o) => same(o.value, s.ia))) who.append(h('option', {}, s.ia)); who.value = [...who.options].find((o) => same(o.value, s.ia)).value; }
    const save = async () => {
      if (!text.value.trim()) { text.focus(); return; }
      const what = { text: text.value, fini: fini.value, fichiers: files?.value || '', attend: order.value, ia: who.value };
      if (!s) { if (await change({ quoi: 'ajouter', ...what })) { text.value = ''; fini.value = ''; size(); text.focus(); } return; }
      editing = null;
      if (!await change({ quoi: 'modifier', was: s.text, ...what })) { editing = s.text; }
      done?.();
    };
    const size = () => { text.style.height = 'auto'; text.style.height = `${text.scrollHeight + 2}px`; };
    text.addEventListener('input', size);
    if (s) requestAnimationFrame(size);
    return h('div', { class: s ? 'step-form' : 'step-form step-new', onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.matches('input, textarea')) { e.preventDefault(); save(); } if (e.key === 'Escape' && s) { editing = null; draw(); } } },
      text, h('div', { class: 'step-more' }, fini, files,
        h('div', { class: 'row' }, order, who, h('span', { class: 'spacer' }),
          s ? h('button', { class: 'btn small subtle', onclick: () => { editing = null; draw(); } }, 'Annuler') : null,
          h('button', { class: `btn small step-save${s ? ' primary' : ''}`, onclick: save }, icon(s ? 'check' : 'plus'), s ? 'Enregistrer' : 'Ajouter'))));
  }

  // What Autopilot says of a step: the mission now, or a work of before still to accept.
  const taskOf = (s) => { const its = board.list.filter((t) => t.etape && same(t.etape, s.text)); return its.find((t) => t.state !== 'fini') || its[0]; };
  function row(s) {
    if (editing === s.text) return form(s, draw);
    const done = s.state === 'faite';
    const t = taskOf(s);
    const pilot = t && t.mission === board.mission?.id && !isOver(board.mission);
    const review = t?.state === 'a-relire';
    const mine = steps.filter((x) => x.titre === s.titre && column(x) === column(s));
    const decide = (to) => window.brique.taches.change(pid, t.id, { state: to }).then(read, (err) => toast(err.message, 'error', 8000));
    const line = (name, value) => (value ? h('div', { class: 'step-line' }, name ? h('span', {}, name) : null, value) : null);
    const facts = t && done ? [t.files?.length && plural(t.files.length, 'fichier', 'fichiers'), t.tokens && `${count(t.tokens)} tokens`, t.repairs && plural(t.repairs, 'correction', 'corrections')].filter(Boolean).join(' · ') : '';
    const who = done ? [s.by, facts].filter(Boolean).join(' · ') : review ? 'À relire' : s.by ? `${s.by} ${s.state === 'prete' ? 'a fini, à ajouter' : 's’en occupe'}` : pilot && t.state === 'a-faire' ? 'En attente' : s.ia;
    const command = /^`[^`]+`\.?$/.test(s.fini);
    const go = async () => {
      const { text, ...how } = stepRequest(s);
      launching.add(s.text);
      draw();
      const id = await launchAgent(text, how);
      launching.delete(s.text);
      if (id) toast(h('span', {}, 'Un agent s’occupe de cette tâche. ', h('button', { class: 'btn small', onclick: () => see(id) }, 'Le voir')), 'ok', 6000);
      last = '';
      read();
    };
    const holder = t?.term || (s.by && [...state.sessions.values()].find((x) => x.meta.projectId === pid && x.status !== 'exited' && `${x.meta.name} #${x.meta.number}` === s.by)?.id);
    const ai = stepRequest(s).agentId;
    const starting = launching.has(s.text);
    const actions = [
      s.state === 'libre' && !pilot && ai ? h('button', { class: 'btn small step-go', disabled: starting, title: `Un nouvel agent ${agentInfo(ai).name} fait cette tâche`, onclick: go }, starting ? h('span', { class: 'spinner' }) : icon('play'), starting ? 'Démarre…' : 'Lancer un agent') : null,
      who ? h('span', { class: `step-who${s.state === 'en-cours' ? ' on' : ''}` }, holder && !done ? badge(state.sessions.get(holder)?.meta.agentId || ai, 'orange pulse') : null, who) : null,
      holder && !done ? h('button', { class: 'btn small subtle step-see', title: 'Ouvrir sa conversation', onclick: () => see(holder) }, icon('chat'), 'Voir l’agent') : null,
    ].filter(Boolean);
    return h('div', { class: `step ${review ? 'a-relire' : s.state}`, 'data-n': s.n },
      h('button', { class: 'step-box', role: 'checkbox', 'aria-checked': String(done), title: done ? 'Remettre à faire' : 'Marquer comme finie', onclick: () => change({ quoi: 'cocher', was: s.text, faite: !done }) }, done ? icon('check') : null),
      h('div', { class: 'step-body' },
        h('div', { class: 'step-title' }, s.text),
        line('Fini quand', s.fini && (command ? [h('code', {}, s.fini.replace(/[`.]+$|^`/g, '')), ' réussit'] : s.fini)),
        done ? null : [line('Fichiers', s.fichiers.replace(/`/g, '')), s.attend === 'rien' ? null : line('Attend', s.attend), ...s.plus.map((l) => line('', l))],
        line('Note', s.note), done ? null : line('', t?.note),
        review ? h('div', { class: 'row step-review' },
          t.pending ? null : h('button', { class: 'btn small', onclick: () => decide('fini') }, icon('check'), 'C’est bon'),
          t.pending ? null : h('button', { class: 'btn small subtle', onclick: () => decide('a-faire') }, icon('restart'), 'Refaire'),
          h('button', { class: 'btn small subtle', onclick: () => update({ tab: 'changes' }) }, icon('search'), 'Voir les changements')) : null,
        actions.length ? h('div', { class: 'step-foot' }, actions) : null),
      moreMenu([
        ['Modifier', 'pencil', '', 'step-edit', () => { editing = s.text; draw(); list.querySelector('.step-form:not(.step-new) .step-text')?.focus(); }],
        mine[0] !== s && ['Monter', 'up', '', '', () => change({ quoi: 'deplacer', was: s.text, vers: -1 })],
        mine.at(-1) !== s && ['Descendre', 'down', '', '', () => change({ quoi: 'deplacer', was: s.text, vers: 1 })],
        ['Enlever', 'trash', '', 'step-remove', () => change({ quoi: 'enlever', was: s.text })],
      ]).el);
  }

  // « À relire » is for the person: with what is going on.
  const column = (s) => (s.state === 'faite' ? 'fini' : s.state !== 'libre' || taskOf(s)?.state === 'a-relire' ? 'en-cours' : 'a-faire');
  const see = (id) => update({ tab: 'swarm', focusedId: id, maximizedId: null });

  function draw() {
    for (const { id, number, box } of columns) {
      const its = steps.filter((s) => column(s) === id);
      if (id === 'fini') its.reverse();
      number.textContent = its.length || '';
      const shown = id === 'fini' && !allDone ? its.slice(0, DONE_SHOWN) : its;
      const titles = [...new Set(shown.map((s) => s.titre))];
      const parts = id === 'a-faire' && titles.length > 1 ? titles.flatMap((t) => [t ? h('h3', {}, t) : null, ...shown.filter((s) => s.titre === t).map(row)]) : shown.map(row);
      box.replaceChildren(...parts.filter(Boolean),
        ...(its.length > shown.length ? [h('button', { class: 'link-btn', onclick: () => { allDone = true; draw(); } }, `Voir les ${its.length - shown.length} autres`)] : []),
        ...(its.length ? [] : [h('p', { class: 'faint' }, { 'a-faire': 'Rien à faire. Écris une tâche, ou demande des idées à l’IA.', 'en-cours': 'Lance un agent sur une tâche : elle arrive ici toute seule.', fini: 'Rien de fini pour l’instant.' }[id])]));
    }
    onSteps(steps);
  }

  function show(now) {
    const key = JSON.stringify([now, board.mission?.status, board.list]);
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
  const el = h('div', { class: 'step-list' }, list);
  return { el, read, board: (b) => { board = b; read(); }, stop: whileShown(el, read, 3000) };
}
