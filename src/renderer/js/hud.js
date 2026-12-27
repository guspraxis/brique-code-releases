// The line at the bottom: what the AIs are doing, Autopilot, what waits for a yes, the project's folder and GitHub, how
// much of each subscription is left, and what happened (« Activité »).
import { h, icon, toast, modal, whenIs, whileShown } from './ui.js';
import { state, update, subscribe, agentInfo } from './store.js';
import { liveAll, onLive, titleOf } from './live.js';
import { toDecide } from './changes.js';
import { progress, isOver } from './pilot.js';
import { gitNews } from './git-ui.js';

export function initHud(el, { openTalk, openMission }) {
  const go = (tab) => () => state.project && update({ view: 'workspace', tab });
  const item = (props, ...what) => h('button', { ...props, class: `hud-item ${props.class || ''}` }, ...what);
  const status = item({ id: 'titlebar-status', title: 'Voir les agents', onclick: go('swarm') });
  const pilot = item({ class: 'hud-pilot', title: 'Voir les tâches', onclick: go('game') });
  const review = item({ class: 'hud-review due', title: 'Voir ce que les IA ont fait, puis l’ajouter ou le refuser', onclick: go('changes') });
  const place = h('span', { class: 'hud-place' });
  const usages = item({ class: 'hud-usages', onclick: () => update({ view: 'accounts', branche: 'ia' }) });
  const big = h('button', { class: 'icon-btn', id: 'big-screen', title: 'Grand écran : rien que le travail (pratique sur tablette)' }, icon('expand'));
  el.replaceChildren(status, pilot, review, h('span', { class: 'spacer' }), place, usages, window.brique.web ? '' : activityButton({ openTalk, openMission }), big);

  function drawStatus() {
    const all = [...state.sessions.values()].filter((x) => x.meta.kind === 'agent' && x.meta.projectId === state.project?.id && x.status !== 'exited');
    // An AI that asks the person something waits for them: said first, from any page.
    const asking = all.filter((x) => x.asking).length;
    const busy = all.filter((x) => x.status === 'busy' && !x.asking).length;
    status.hidden = !state.project;
    status.classList.toggle('due', asking > 0);
    const [dot, text] = asking ? ['yellow pulse', `${asking} agent${asking > 1 ? 's attendent' : ' attend'} ta réponse`] : busy ? ['orange pulse', `${busy} agent${busy > 1 ? 's' : ''} au travail`]
      : all.length ? ['green', all.length > 1 ? `${all.length} agents prêts` : 'Agent prêt'] : ['', 'Aucun agent ouvert'];
    status.replaceChildren(h('span', { class: `dot ${dot}` }), text);
  }

  const boards = new Map(); // project id -> its plan as Autopilot does it
  function drawPilot() {
    const b = boards.get(state.project?.id);
    const n = state.view === 'workspace' ? state.copies.filter(toDecide).length : 0;
    review.hidden = !n;
    review.replaceChildren(icon('check'), n > 1 ? `${n} travaux à valider` : 'Un travail à valider');
    pilot.hidden = !b?.mission || isOver(b.mission);
    if (pilot.hidden) return;
    const { done, all } = progress(b);
    pilot.classList.toggle('due', Boolean(b.mission.waiting) || b.mission.status === 'paused');
    pilot.replaceChildren(icon('rocket'), `Autopilot ${done}/${all}${b.mission.waiting ? ' · t’attend' : b.mission.status === 'paused' ? ' · en pause' : ''}`);
  }
  window.brique.taches.onChanged((b) => { boards.set(b.projectId, b); drawPilot(); });

  const cloud = h('span');
  async function drawCloud() {
    const p = state.view === 'workspace' && !window.brique.web && state.project;
    if (!p) return;
    const now = await gitNews(p.id).catch(() => null);
    if (state.project?.id === p.id) cloud.textContent = !now ? 'GitHub' : `${p.depot || 'GitHub'} · ${now.text.charAt(0).toLowerCase()}${now.text.slice(1)}`;
  }

  function drawPlace() {
    const p = state.view === 'workspace' ? state.project : null;
    const web = window.brique.web;
    place.replaceChildren(...(p ? [
      web ? h('span', { class: 'hud-item head-path' }, p.dir)
        : item({ class: 'head-path', title: `Ouvrir le dossier ${p.dir}`, onclick: () => window.brique.projects.reveal(p.id).catch((err) => toast(err.message, 'error')) }, icon('folder'), h('span', { class: 'hud-path' }, h('bdi', {}, p.dir))),
      h('button', { class: 'icon-btn', title: 'Copier le chemin du dossier', onclick: () => navigator.clipboard.writeText(p.dir).then(() => toast('Chemin copié.', 'ok', 1500), () => {}) }, icon('copy')),
      ...(web ? [] : [item({ class: 'head-github', title: p.depot ? `Dépôt ${p.depot} : ce qui n’est pas encore envoyé` : 'Mettre ce projet sur GitHub', onclick: go('github') }, icon('branch'), cloud)]),
    ] : []));
    drawCloud();
  }

  async function drawUsages() {
    const { usage } = await window.brique.agents.limits().catch(() => ({ usage: {} }));
    const names = { claude: 'Claude', codex: 'Codex' };
    const rows = Object.entries(usage || {}).filter(([, u]) => u.five || u.week);
    usages.hidden = !rows.length;
    usages.title = rows.map(([id, u]) => [names[id], u.five && `5 h : ${u.five.used} % utilisés${u.five.until ? `, remis à zéro ${whenIs(u.five.until)}` : ''}`,
      u.week && `semaine : ${u.week.used} % utilisés${u.week.until ? `, remis à zéro ${whenIs(u.week.until)}` : ''}`].filter(Boolean).join('\n')).join('\n\n');
    // The limit that will be reached first.
    usages.replaceChildren(...rows.map(([id, u]) => {
      const used = Math.min(100, Math.max(u.five?.used || 0, u.week?.used || 0));
      return h('span', { class: 'usage' }, names[id], h('span', { class: 'usage-bar' }, h('i', { class: used >= 80 ? 'high' : '', style: { width: `${used}%` } })), `reste ${100 - used} %`);
    }));
  }

  drawStatus();
  drawPilot();
  drawPlace();
  drawUsages();
  whileShown(el, drawUsages, 60000);
  whileShown(el, drawCloud, 60000);
  window.brique.depot?.onAccount(drawCloud);
  window.brique.term.onFinished(() => setTimeout(() => { drawUsages(); drawCloud(); }, 1500));
  subscribe((_s, changes) => {
    if ('sessions' in changes || 'project' in changes) drawStatus();
    if ('project' in changes || 'view' in changes) drawPlace();
    if ('project' in changes || 'view' in changes || 'copies' in changes) drawPilot();
    const pid = state.project?.id;
    if ('project' in changes && pid && !boards.has(pid)) {
      window.brique.taches.list(pid).then((b) => { if (!boards.has(pid)) { boards.set(pid, b); drawPilot(); } }, () => {});
    }
  });
  bigScreen(big);
}

// The notifications of this session, and the AIs that wait for the person.
function activityButton({ openTalk, openMission }) {
  const records = [];
  let unread = 0;
  let panel = null;
  const waiting = () => liveAll().filter((s) => s.asking);
  const button = h('button', { class: 'hud-item hud-activity', title: 'Ce qui s’est passé depuis l’ouverture de Brique', onclick: () => {
    unread = 0;
    const body = h('div', { class: 'activity' });
    const m = modal({ title: 'Activité', body, onClose: () => { panel = null; } });
    panel = { body, close: m.close };
    draw();
  } });
  function draw() {
    button.replaceChildren(icon('bell'), `Activité${unread ? ` · ${unread}` : ''}`);
    if (!panel) return;
    const go = (pid, id) => { panel.close(); openTalk(pid, id); };
    const rows = [
      ...waiting().map((s) => h('div', { class: 'activity-row' }, h('span', { class: 'dot yellow pulse' }), h('span', {}, h('b', {}, s.project), ` · ${titleOf(s) || `${agentInfo(s.agentId).name} #${s.number}`}`), h('button', { class: 'btn small', onclick: () => go(s.projectId, s.id) }, 'Répondre'))),
      ...records.map(({ body, at, channel, payload }) => h('div', { class: 'activity-row' }, h('small', { class: 'faint' }, new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })), h('span', {}, body),
        channel === 'agent:open' && payload?.projectId ? h('button', { class: 'btn subtle small', onclick: () => go(payload.projectId, payload.id) }, 'Voir l’IA') : null,
        channel === 'taches:open' && payload?.projectId ? h('button', { class: 'btn subtle small', onclick: () => { panel.close(); openMission(payload.projectId); } }, 'Voir la mission') : null)),
    ];
    panel.body.replaceChildren(...(rows.length ? rows : [h('p', { class: 'muted' }, 'Aucune notification pour le moment.')]));
  }
  window.brique.term.onActivity?.((item) => {
    records.unshift(item);
    records.length = Math.min(60, records.length);
    if (!panel) unread++;
    draw();
  });
  onLive(draw);
  draw();
  return button;
}

// « Grand écran »: only the work shows, and the browser goes full screen when it can. A floating button brings
// everything back. Remembered on this device.
function bigScreen(button) {
  const html = document.documentElement;
  const exit = h('button', { class: 'btn small big-exit', onclick: () => set(false) }, icon('shrink'), 'Quitter le grand écran');
  document.body.append(exit);
  const refit = () => setTimeout(() => window.dispatchEvent(new Event('resize')), 80);
  function set(on) {
    html.classList.toggle('grand-ecran', on);
    try { localStorage.setItem('brique-grand-ecran', on ? '1' : ''); } catch { /* private mode */ }
    if (on && !document.fullscreenElement) (html.requestFullscreen || html.webkitRequestFullscreen)?.call(html)?.catch?.(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    refit();
  }
  button.addEventListener('click', () => set(!html.classList.contains('grand-ecran')));
  document.addEventListener('keydown', (e) => { if (e.key === 'F11') { e.preventDefault(); set(!html.classList.contains('grand-ecran')); } });
  // Leaving the browser's full screen (Échap, swipe) leaves Brique's too.
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && html.classList.contains('grand-ecran')) set(false); });
  let saved = '';
  try { saved = localStorage.getItem('brique-grand-ecran') || ''; } catch { /* private mode */ }
  if (saved) { html.classList.add('grand-ecran'); refit(); }
}
