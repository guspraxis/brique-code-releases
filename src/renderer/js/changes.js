// « À valider »: what each AI made in its own copy (main: assemblage.js), added to the project or refused.
import { h, icon, clear, toast, modal } from './ui.js';
import { state, update, subscribe, agentInfo, onGameLeft } from './store.js';
import { diffView } from './diff.js';

// The copies of the open project, for this tab, its number and the agents' panes.
export async function loadCopies() {
  const id = state.project?.id;
  if (!id || !window.brique.espaces) return;
  try {
    const copies = await window.brique.espaces.list(id);
    if (state.project?.id === id) update({ copies });
  } catch { /* next change */ }
}

const working = (c) => ['busy', 'starting', 'assemble'].includes(c.status) || c.asked;
export const toDecide = (c) => c.touched && !working(c);

export function copyText(c) {
  if (c.status === 'assemble') return 'Brique teste et assemble…';
  if (c.asked) return c.state === 'conflit' ? 'Règle un conflit avec le travail d’une autre IA' : c.state === 'relecture' ? `Corrige après la relecture de ${c.by}` : 'Répare les tests';
  if (c.status === 'busy') return 'Travaille dans sa copie';
  if (!c.touched) return c.state === 'ajoute' ? `Ajouté au projet${c.relu ? ` · relu par ${c.relu}` : ''}` : 'Rien à ajouter';
  if (c.state === 'conflit') return `Mêmes lignes changées ailleurs : ${(c.files || []).join(', ')}`;
  if (c.state === 'tests') return `Les tests échouent (${c.command})`;
  if (c.state === 'relecture') return `${c.by} a trouvé des problèmes`;
  if (c.state === 'a-valider') return `À valider${c.tests === 'ok' ? ' · tests réussis' : ''}${c.relu ? ` · relu par ${c.relu}` : ''}`;
  return c.why || 'Pas encore dans le projet';
}

export function renderChanges(root) {
  const api = window.brique.espaces;
  const pid = state.project.id;
  const list = h('div', { class: 'change-list' });
  const testBox = h('div', { class: 'form-card' });
  const options = h('div', { class: 'form-card' });

  async function run(button, job) {
    button.disabled = true;
    try { await job(); } catch (err) { toast(err.message, 'error', 9000); }
    button.disabled = false;
    loadCopies();
  }

  async function see(c) {
    try {
      const { patch, cut } = await api.changes(pid, c.n);
      const m = modal({ title: c.message || 'Changements', wide: true, body: diffView(patch, { cut, to: c.id ? () => c.id : null }), onClose: () => leave() });
      const leave = onGameLeft(pid, () => m.close());
    } catch (err) { toast(err.message, 'error'); }
  }

  const accept = (c) => async () => {
    const done = await api.accept(pid, c.n);
    if (done.state === 'ajoute') toast(`Ajouté au projet (${done.files.length} fichier${done.files.length > 1 ? 's' : ''}).`, 'ok');
    else if (done.state === 'conflit') toast('Les mêmes lignes ont changé dans le projet : clique « Faire finir par l’IA ».', 'error', 9000);
    else if (done.state === 'attente') toast(done.why, 'error', 9000);
  };

  function refuse(c) {
    const m = modal({
      title: 'Refuser ce travail ?',
      body: h('p', { style: { margin: 0 } }, 'Ces changements sont effacés. Ton projet ne change pas.'),
      footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler'),
        h('button', { class: 'btn danger strong change-refuse', onclick: (e) => run(e.currentTarget, async () => { await api.refuse(pid, c.n); m.close(); }) }, 'Refuser')],
      onClose: () => leave(),
    });
    const leave = onGameLeft(pid, () => m.close());
  }

  function card(c) {
    const info = c.agentId ? agentInfo(c.agentId) : null;
    const todo = toDecide(c);
    return h('div', { class: `form-card change-card${todo ? ' todo' : ''}`, 'data-n': c.n },
      h('div', { class: 'row' },
        info ? h('span', { class: 'mark', style: { '--agent': info.color } }) : null, h('b', {}, c.agent || 'Une IA fermée'),
        c.team ? h('span', { class: 'badge' }, c.team) : null,
        h('span', { class: 'muted' }, copyText(c)),
        h('span', { class: 'spacer' }),
        c.touched ? h('button', { class: 'btn subtle small change-see', onclick: () => see(c) }, icon('search'), 'Voir') : null,
        todo ? h('button', { class: 'btn subtle small', onclick: () => refuse(c) }, icon('x'), 'Refuser') : null,
        todo && c.state !== 'a-valider' ? h('button', { class: 'btn small change-resume', onclick: (e) => run(e.currentTarget, async () => { await api.resume(pid, c.n); update({ tab: 'swarm' }); }) }, icon('chat'), 'Faire finir par l’IA') : null,
        todo && c.state !== 'conflit' ? h('button', { class: 'btn primary small change-accept', onclick: (e) => run(e.currentTarget, accept(c)) }, icon('check'), c.state === 'tests' ? 'Ajouter quand même' : 'Ajouter au projet') : null),
      c.touched && c.message ? h('span', { class: 'faint' }, c.message) : null,
      todo && c.state === 'tests' && c.output ? h('pre', { class: 'test-output' }, c.output) : null,
      c.touched && c.state === 'relecture' ? h('pre', { class: 'test-output' }, c.remarks) : null);
  }

  function draw() {
    const copies = state.copies || [];
    list.replaceChildren(...(copies.length ? copies.map(card) : [h('p', { class: 'muted', style: { margin: '0 0 14px' } }, 'Aucune copie en ce moment. Tes IA travaillent directement dans le projet. Une IA lancée sur une tâche a sa copie, qui apparaît ici.')]));
  }

  function drawTests(result = null) {
    const button = h('button', { class: 'btn small run-tests', onclick: async () => {
      button.disabled = true;
      button.replaceChildren(h('span', { class: 'spinner' }), 'Tests en cours…');
      try { drawTests(await api.test(pid)); } catch (err) { toast(err.message, 'error', 9000); drawTests(); }
    } }, icon('play'), 'Lancer les tests');
    const said = !result ? 'Les tests du projet, sur ce qu’il contient maintenant.'
      : !result.ran ? 'Pas de tests trouvés. Demande à une IA d’en écrire : Brique s’en sert pour vérifier chaque travail.'
        : result.ok ? 'Tests réussis.' : result.late ? 'Arrêtés : plus de 5 minutes.' : 'Des tests échouent.';
    testBox.replaceChildren(h('div', { class: 'row' }, h('b', {}, 'Tests'),
      h('span', { class: `test-said ${result?.ran ? (result.ok ? 'accent' : '') : 'muted'}` }, said), h('span', { class: 'spacer' }), button),
    ...(result?.ran && !result.ok ? [h('pre', { class: 'test-output' }, result.output),
      h('div', {}, h('button', { class: 'btn small', onclick: async () => {
        const { askAgent } = await import('./agents.js');
        if (await askAgent(`Les tests du projet échouent (\`${result.command}\`). Trouve la cause et corrige-la. Fin de la sortie : ${result.output.slice(-1500)}`)) update({ tab: 'swarm' });
      } }, icon('chat'), 'Demander à une IA de corriger'))] : []));
  }

  async function drawOptions() {
    const now = await api.settings();
    const toggle = (key, title, text) => {
      const box = h('input', { type: 'checkbox', checked: now[key], onchange: async () => { try { await api.settings({ [key]: box.checked }); } catch (err) { toast(err.message, 'error'); box.checked = !box.checked; } } });
      box.dataset.key = key;
      return h('label', { class: 'switch' }, box, h('span', {}, title, h('small', {}, text)));
    };
    options.replaceChildren(
      toggle('actif', 'Une copie pour les tâches et les aides', 'Plusieurs IA lancées en même temps sur des tâches ne se gênent pas. Les IA que tu ouvres travaillent directement dans le projet.'),
      toggle('relecture', 'Relu par une autre IA', 'Une IA qui n’a pas suivi la conversation relit chaque travail (une fois, seulement les changements), puis l’IA corrige. De préférence une autre marque, sinon la même dans une conversation neuve.'),
      toggle('valider', 'Je valide chaque travail', 'Chaque nouvelle IA travaille dans une copie à valider. Relance les IA déjà ouvertes dans le projet pour les isoler.'));
  }

  clear(root).append(h('div', { class: 'content' }, h('div', { class: 'wrap', style: { maxWidth: '1000px' } },
    h('div', { class: 'view-head' }, h('p', {}, 'Ce que chaque IA a fait dans sa copie. Brique le teste, puis l’ajoute au projet.')),
    h('div', { class: 'change-list' }, list, testBox, options))));
  draw();
  drawTests();
  drawOptions().catch((err) => toast(err.message, 'error'));
  loadCopies();
  return subscribe((_s, changes) => { if ('copies' in changes) draw(); });
}
