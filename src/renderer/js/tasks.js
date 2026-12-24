// « Tâches »: what is to do, being done, to look at, done (main: taches.js).
import { h, icon, clear, toast } from './ui.js';
import { state, update, agentInfo } from './store.js';

const COLUMNS = [['a-faire', 'À faire'], ['en-cours', 'En cours'], ['a-relire', 'À relire'], ['fini', 'Fini']];

export function renderTasks(root) {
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

  function card(t) {
    const by = t.state !== 'a-faire' && t.by ? agentInfo(t.by) : t.agentId ? agentInfo(t.agentId) : null;
    const button = (name, label, fn) => h('button', { class: 'btn subtle small', title: label, 'aria-label': label, onclick: fn }, icon(name));
    return h('div', { class: 'task', 'data-id': t.id },
      h('div', { class: 'task-said', title: t.state === 'a-faire' ? 'Double-clic pour modifier' : '', ondblclick: (e) => t.state === 'a-faire' && edit(e.currentTarget, t) }, t.text),
      t.note ? h('div', { class: 'faint' }, t.note) : null,
      h('div', { class: 'row' },
        by ? h('span', { class: 'task-by', style: { color: by.color } }, t.state === 'a-faire' ? by.name : t.agent || by.name) : null,
        h('span', { class: 'spacer' }),
        t.state === 'a-faire' ? button('play', 'Lancer', () => ok(api.launch(pid, t.id))) : null,
        t.state !== 'fini' && t.term ? button('swarm', 'Voir l’IA', () => update({ tab: 'swarm', focusedId: t.term })) : null,
        t.state === 'a-relire' && !t.pending ? button('check', 'C’est bon', () => ok(api.change(pid, t.id, { state: 'fini' }))) : null,
        t.state === 'a-relire' ? button('search', 'Voir les changements', () => update({ tab: 'changes' })) : null,
        !t.pending && (t.state === 'a-relire' || t.state === 'fini') ? button('restart', 'Remettre à faire', () => ok(api.change(pid, t.id, { state: 'a-faire' }))) : null,
        !t.pending && t.state !== 'en-cours' ? button('trash', 'Supprimer', () => ok(api.remove(pid, t.id))) : null));
  }

  function draw() {
    auto.replaceChildren(icon(board.auto ? 'pause' : 'play'), board.auto ? 'Ne plus enchaîner' : 'Tout lancer');
    auto.classList.toggle('primary', !board.auto);
    columns.replaceChildren(...COLUMNS.map(([id, label]) => {
      const list = board.list.filter((t) => t.state === id);
      if (id === 'fini') list.reverse();
      return h('section', { class: 'task-column', 'data-state': id }, h('h3', {}, label, h('small', {}, String(list.length))), ...list.map(card));
    }));
  }

  clear(root).append(h('div', { class: 'content' }, h('div', { class: 'wrap', style: { maxWidth: '980px' } },
    h('div', { class: 'view-head' }, h('div', {}, h('h2', {}, 'Tâches'), h('p', {}, 'Chaque tâche part à une IA. Trois en même temps au plus.')), auto),
    h('div', { class: 'task-new' }, input, who, h('button', { class: 'btn primary task-add', onclick: add }, icon('plus'), 'Ajouter')),
    columns)));
  draw();
  let told = false; // a change that came before the first list is newer than it
  const show = (b) => { board = b; draw(); };
  api.list(pid).then((b) => { if (!told) show(b); }, (err) => toast(err.message, 'error'));
  return api.onChanged((b) => { if (b.projectId === pid) { told = true; show(b); } });
}
