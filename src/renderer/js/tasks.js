// « Tâches »: what is to do, being done, to look at, done (main: taches.js).
import { missionPanel } from './pilot.js';
import { h, icon, clear, toast, modal } from './ui.js';
import { state, update, agentInfo } from './store.js';

const COLUMNS = [['a-faire', 'À faire'], ['en-cours', 'En cours'], ['a-relire', 'À relire'], ['fini', 'Fini']];

export function renderTasks(root, opened = false) {
  const api = window.brique.taches;
  const pid = state.project.id;
  let board = { auto: false, list: [] };
  const ok = (job) => job.catch((err) => toast(err.message, 'error', 8000));

  const input = h('textarea', { rows: 2, class: 'input task-text', placeholder: 'Une tâche par ligne. 50 tâches maximum, 4 000 caractères chacune.' });
  const who = h('select', { class: 'input task-who', title: 'L’IA qui fera ces tâches' },
    h('option', { value: '' }, 'IA choisie par Brique'),
    ...state.catalog.filter((a) => a.installed).map((a) => h('option', { value: a.id }, a.name)));
  async function add() {
    if (!input.value.trim()) return;
    try { await api.add(pid, input.value, who.value || null); input.value = ''; } catch (err) { toast(err.message, 'error'); }
  }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); add(); } });
  const auto = h('button', { class: 'btn small task-auto', onclick: () => ok(api.auto(pid, !board.auto)) });
  const columns = h('div', { class: 'task-columns' });

  function edit(el, t) {
    const box = h('textarea', { class: 'input', rows: 3 });
    box.value = t.text;
    box.addEventListener('input', () => box.setCustomValidity(''));
    box.addEventListener('blur', async () => {
      try { await api.change(pid, t.id, { text: box.value }); }
      catch (err) { box.setCustomValidity(err.message); box.reportValidity(); }
    });
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); box.blur(); } });
    el.replaceWith(box);
    box.focus();
  }

  const progress = h('span', { class: 'muted', role: 'status' });
  const priorities = ['Basse', 'Normale', 'Haute'];
  function configure(t) {
    const priority = h('select', { class: 'input' }, priorities.map((name, i) => h('option', { value: String(i) }, name)));
    priority.value = String(t.priority ?? 1);
    const agent = who.cloneNode(true);
    agent.value = t.agentId || '';
    const choices = board.list.filter((x) => x.id !== t.id && x.mission === t.mission).map((x) => {
      const check = h('input', { type: 'checkbox', checked: !!t.after?.includes(x.id) });
      return { id: x.id, check, row: h('label', { class: 'row' }, check, h('span', {}, x.text.slice(0, 120))) };
    });
    const critere = t.mission ? h('input', { class: 'input', maxlength: 1000, value: t.critere || '', placeholder: 'Ex. : ajouter deux articles affiche le bon total' }) : null;
    const m = modal({ title: 'Organiser la tâche', body: [
      h('p', {}, t.text), critere ? h('label', {}, 'Fini quand…', critere) : null, h('label', {}, 'Priorité', priority), h('label', { class: 'task-choice' }, 'IA', agent),
      h('h4', {}, 'Attendre la fin de…'), ...choices.map((x) => x.row),
    ], footer: h('button', { class: 'btn primary', onclick: async () => {
      try {
        await api.change(pid, t.id, { priority: Number(priority.value), agentId: agent.value || null,
          ...(critere ? { critere: critere.value } : {}),
          after: choices.filter((x) => x.check.checked).map((x) => x.id) });
        m.close();
      } catch (err) { toast(err.message, 'error'); }
    } }, 'Enregistrer') });
  }

  function card(t) {
    const waiting = (t.after || []).filter((id) => !board.list.some((x) => x.id === id && x.state === 'fini'));
    const by = t.state !== 'a-faire' && t.by ? agentInfo(t.by) : t.agentId ? agentInfo(t.agentId) : null;
    const button = (name, label, fn) => h('button', { class: 'btn subtle small', title: label, 'aria-label': label, onclick: fn }, icon(name));
    return h('div', { class: 'task', 'data-id': t.id },
      h('div', { class: 'task-said', title: t.state === 'a-faire' ? 'Double-clic pour modifier' : '', ondblclick: (e) => t.state === 'a-faire' && edit(e.currentTarget, t) }, t.text),
      t.state === 'a-faire' ? h('button', { class: 'task-order', onclick: () => configure(t) },
        'Priorité ' + priorities[t.priority ?? 1].toLowerCase() + (waiting.length ? ' · ' + waiting.length + ' en attente' : ' · Régler')) : null,
      t.mission ? h('small', {}, board.mission?.id === t.mission ? 'Autopilot' : 'Ancienne mission') : null,
      t.critere ? h('div', { class: 'faint' }, 'Fini quand : ' + t.critere) : null,
      t.note ? h('div', { class: 'faint' }, t.note) : null,
      h('div', { class: 'row' },
        by ? h('span', { class: 'task-by', style: { '--agent': by.color } }, h('span', { class: 'mark' }), t.state === 'a-faire' ? by.name : t.agent || by.name) : null,
        h('span', { class: 'spacer' }),
        t.state === 'a-faire' && !waiting.length && !t.mission ? button('play', 'Lancer', () => ok(api.launch(pid, t.id))) : null,
        t.state !== 'fini' && t.term ? button('swarm', 'Voir l’IA', () => update({ tab: 'swarm', focusedId: t.term })) : null,
        t.state === 'a-relire' && !t.pending ? button('check', 'C’est bon', () => ok(api.change(pid, t.id, { state: 'fini' }))) : null,
        t.state === 'a-relire' ? button('search', 'Voir les changements', () => update({ tab: 'changes' })) : null,
        !t.pending && (t.state === 'a-relire' || t.state === 'fini') ? button('restart', 'Remettre à faire', () => ok(api.change(pid, t.id, { state: 'a-faire' }))) : null,
        !t.pending && t.state !== 'en-cours' ? button('trash', 'Supprimer', () => ok(api.remove(pid, t.id))) : null));
  }

  const mission = h('div');
  function draw() {
    if (!window.brique.web) mission.replaceChildren(missionPanel(pid, board));
    auto.hidden = !!board.mission && !['done', 'stopped'].includes(board.mission.status);
    const total = board.list.length;
    const finished = board.list.filter((x) => x.state === 'fini').length;
    progress.textContent = total ? finished + ' / ' + total + ' terminées · ' + Math.round(100 * finished / total) + ' %' : '';
    auto.replaceChildren(icon(board.auto ? 'pause' : 'play'), board.auto ? 'Ne plus enchaîner' : 'Tout lancer');
    columns.replaceChildren(...COLUMNS.map(([id, label]) => {
      const list = board.list.filter((t) => t.state === id);
      if (id === 'a-faire') list.sort((a, b) => (b.priority ?? 1) - (a.priority ?? 1));
      if (id === 'fini') list.reverse();
      return h('section', { class: 'task-column', 'data-state': id }, h('h3', {}, label, h('small', {}, String(list.length))), ...list.map(card));
    }));
  }

  const fold = h('details', { class: 'tasks-fold', open: opened },
    h('summary', {}, h('h2', {}, 'Tâches en parallèle'), h('p', {}, 'Pour plusieurs petites demandes à la fois : chaque ligne part à une IA, trois en même temps au plus.')),
    h('div', { class: 'row tasks-auto' }, progress, h('span', { class: 'spacer' }), auto),
    h('div', { class: 'task-new' }, input, who, h('button', { class: 'btn task-add', onclick: add }, icon('plus'), 'Ajouter')),
    columns);
  clear(root).append(h('div', { class: 'content' }, h('div', { class: 'wrap', style: { maxWidth: '980px' } }, mission, fold)));
  draw();
  let told = false; // a change that came before the first list is newer than it
  const show = (b) => { if (b.list.length && !board.list.length) fold.open = true; board = b; draw(); };
  api.list(pid).then((b) => { if (!told) show(b); }, (err) => toast(err.message, 'error'));
  return api.onChanged((b) => { if (b.projectId === pid) { told = true; show(b); } });
}
