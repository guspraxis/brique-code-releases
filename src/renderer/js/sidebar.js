// The left of a project: the person's projects, and the conversations of this one.
import { h, icon, timeAgo } from './ui.js';
import { state, update, subscribe, projectSessions, agentInfo } from './store.js';
import { startAgent } from './agents.js';

const short = { claude: 'Claude' };
const MAX = 12;

export function sidebar({ openProject }) {
  const projects = h('div', { class: 'side-list side-projects' });
  const talks = h('div', { class: 'side-list side-talks' });
  const picks = h('div', { class: 'side-picks', hidden: true });
  const plus = h('button', { class: 'side-new', onclick: () => { picks.hidden = !picks.hidden; } }, icon('plus'), 'Nouvelle conversation');
  const el = h('aside', { class: 'sidebar' },
    h('div', { class: 'side-title' }, 'Conversations'), plus, picks, talks,
    h('div', { class: 'side-title' }, 'Projets'), projects);
  let past = [];
  let all = false;
  let starting = false;

  function drawPicks() {
    picks.replaceChildren(...state.catalog.map((a) => h('button', {
      class: `agent-add${a.installed ? '' : ' missing'}`, style: { '--agent': a.color },
      title: a.installed ? `Nouvelle conversation avec ${a.name}` : `${a.name} n’est pas installé`,
      onclick: () => { picks.hidden = true; update({ tab: 'swarm' }); startAgent(a.id); },
    }, h('span', { class: 'plus' }, '●'), a.name)));
  }

  const row = ({ on, color, dot, title, note, run, name }) => h('button', { class: `side-row${on ? ' on' : ''}`, title: name || title, style: { '--agent': color }, onclick: run },
    h('span', { class: `dot ${dot || 'talk'}` }), h('span', { class: 'side-text' }, h('b', {}, title), h('small', {}, note)));

  function drawTalks() {
    const live = projectSessions();
    const rows = live.map((s) => {
      const mine = past.find((c) => c.terminal === s.id);
      const [dot, says] = s.status === 'exited' ? ['red', 'arrêté'] : s.asking ? ['yellow pulse', 'attend ta réponse'] : s.meta.limite && s.status === 'ready' ? ['yellow', 'limite atteinte'] : s.status === 'busy' ? ['orange pulse', 'travaille'] : s.status === 'starting' ? ['yellow pulse', 'démarre'] : ['green', 'prêt'];
      const who = `${short[s.meta.agentId] || s.meta.name}${live.filter((x) => x.meta.agentId === s.meta.agentId).length > 1 ? ` #${s.meta.number}` : ''}`;
      return row({
        on: state.tab === 'swarm' && s.id === (state.focusedId || live[0].id), color: agentInfo(s.meta.agentId).color, dot, title: mine?.title || s.meta.teamName || 'Nouvelle conversation', note: `${who} · ${says}`,
        run: () => update({ tab: 'swarm', focusedId: s.id, maximizedId: state.maximizedId ? s.id : null }),
      });
    });
    // Closed since the list was read: it is an earlier one now.
    const old = past.filter((c) => !live.some((s) => s.id === c.terminal));
    const shown = all ? old : old.slice(0, Math.max(0, MAX - live.length));
    if (shown.length && live.length) rows.push(h('div', { class: 'side-sep' }, 'Avant'));
    rows.push(...shown.map((c) => row({
      color: agentInfo(c.agentId).color, title: c.title, note: `${short[c.agentId] || agentInfo(c.agentId).name} · ${timeAgo(c.at)}`, name: `Rouvrir : ${c.title}`,
      run: async () => {
        if (starting) return;
        starting = true;
        update({ tab: 'swarm' });
        try { await startAgent(c.agentId, { conversation: c.id }); } finally { starting = false; }
      },
    })));
    if (old.length > shown.length) rows.push(h('button', { class: 'side-more', onclick: () => { all = true; drawTalks(); } }, `Voir les ${old.length - shown.length} autres`));
    if (!rows.length) rows.push(h('p', { class: 'faint side-empty' }, 'Aucune pour l’instant.'));
    talks.replaceChildren(...rows);
  }

  let last = 0;
  let later = null;
  async function loadTalks() {
    const pid = state.project?.id;
    clearTimeout(later);
    if (Date.now() - last < 1500) { later = setTimeout(loadTalks, 1500); return; }
    last = Date.now();
    const list = await window.brique.fil.list(pid).catch(() => []);
    if (state.project?.id !== pid) return;
    past = list;
    drawTalks();
  }

  async function loadProjects() {
    const list = await window.brique.projects.list().catch(() => []);
    projects.replaceChildren(
      ...list.slice(0, 7).map((p) => row({ on: p.id === state.project?.id, color: 'var(--accent)', dot: 'square', title: p.name, note: p.dir, name: p.dir, run: () => { if (p.id !== state.project?.id) openProject(p); } })),
      h('button', { class: 'side-more', onclick: () => update({ view: 'home' }) }, list.length > 7 ? `Tous mes projets (${list.length})` : 'Tous mes projets'));
  }

  drawPicks();
  drawTalks();
  loadTalks();
  loadProjects();
  const off = subscribe((_s, changes) => {
    if ('catalog' in changes) drawPicks();
    if ('sessions' in changes) loadTalks();
    if ('sessions' in changes || 'focusedId' in changes || 'tab' in changes || 'catalog' in changes) drawTalks();
  });
  return { el, dispose: () => { off(); clearTimeout(later); } };
}

