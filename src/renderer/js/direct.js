// « En direct »: the conversations of every project, side by side.
import { h, icon, clear } from './ui.js';
import { state, update, subscribe } from './store.js';
import { adoptRunning } from './agents.js';
import { chiefOf } from './equipe-ui.js';
import { columnsView } from './talk.js';
import { liveAll, onLive } from './live.js';

export function renderDirect(root, { top, openTalk }) {
  const order = []; // the projects, the ones that wait for the person first; they keep their place while the page is open
  const names = () => new Map(liveAll().map((s) => [s.projectId, s.project]));
  const list = () => {
    for (const s of [...liveAll()].sort((a, b) => Number(b.asking) - Number(a.asking) || a.project.localeCompare(b.project))) if (!order.includes(s.projectId)) order.push(s.projectId);
    return liveAll().map((s) => state.sessions.get(s.id)).filter((s) => s && !chiefOf(s))
      .sort((a, b) => order.indexOf(a.meta.projectId) - order.indexOf(b.meta.projectId) || a.meta.number - b.meta.number);
  };
  const says = h('span', { class: 'muted' });
  const columns = columnsView({ list, project: (s) => names().get(s.meta.projectId) || '', onAlone: (s) => openTalk(s.meta.projectId, s.id, 'conversation'), from: state.focusedId });
  const none = h('div', { class: 'empty direct-empty' }, h('h2', {}, 'Aucune IA ouverte'),
    h('p', { class: 'muted' }, 'Lance une conversation dans un projet : elle s’affiche ici, à côté des autres.'),
    h('button', { class: 'btn primary', onclick: () => update({ view: 'home' }) }, icon('home'), 'Mes projets'));
  top.append(h('b', { class: 'head-name' }, 'En direct'), says);
  clear(root).append(h('div', { class: 'direct' }, columns.el, none));

  // Only the open project's AIs are known to this page: the others come in.
  let adopting = false;
  async function draw() {
    const missing = [...new Set(liveAll().filter((s) => !state.sessions.has(s.id)).map((s) => s.projectId))];
    if (missing.length && !adopting) {
      adopting = true;
      try { for (const pid of missing) await adoptRunning(pid); } finally { adopting = false; }
    }
    if (!root.contains(columns.el)) return;
    const shown = list();
    const projects = new Set(shown.map((s) => s.meta.projectId)).size;
    const asking = shown.filter((s) => s.asking).length;
    says.textContent = shown.length ? `${shown.length} conversation${shown.length > 1 ? 's' : ''} dans ${projects} projet${projects > 1 ? 's' : ''}${asking ? ` · ${asking} attend${asking > 1 ? 'ent' : ''} ta réponse` : ''}` : '';
    none.hidden = shown.length > 0;
    columns.el.hidden = !shown.length;
    columns.draw();
  }
  draw();
  const offs = [onLive(draw), subscribe((_s, changes) => { if (['sessions', 'focusedId', 'copies', 'catalog'].some((k) => k in changes)) draw(); })];
  return () => { offs.forEach((f) => f()); columns.dispose(); };
}
