// The left of the window: new agent, search, the projects page, the AIs of the other projects, the last projects with
// the open one's conversations under it, the settings.
import { chiefOf, helpersOf, helperSays } from './equipe-ui.js';
import { h, icon, timeAgo, modal, toast } from './ui.js';
import { state, update, subscribe, projectSessions, agentInfo, newAgent } from './store.js';
import { reopenTalk } from './agents.js';
import { openPalette, showHelp } from './help.js';
import { gameMenu, confirmForget, isPinned } from './delete-game.js';
import { liveAll, liveOf, onLive, says, isDone, titleOf, markRead } from './live.js';
import { tile } from './tile.js';
import { lieuText } from './lieu-ui.js';
import { onAsks } from './cles-ui.js';

const short = { claude: 'Claude' };
const MAX = 12;
const PROJECTS = 8;
const FILTER_FROM = 6;

export function initSidebar(el, { openProject, openTalk }) {
  const projects = h('div', { class: 'side-list side-projects' });
  const busy = h('div', { class: 'side-list side-now' });
  const talks = h('div', { class: 'side-list side-talks' });
  const plus = h('button', { class: 'side-item side-new', onclick: newAgent });
  const item = (id, name, label, run, cls = '') => h('button', { class: `side-item ${cls}`, id, onclick: run }, icon(name), h('span', {}, label));
  const search = h('input', { type: 'search', class: 'side-search', placeholder: 'Titre ou IA…', 'aria-label': 'Filtrer les conversations', oninput: () => drawTalks() });
  function labelKey(c) { return JSON.stringify(['brique-talk', state.project?.id, c.id]); }
  function labels(c) {
    try { return JSON.parse(localStorage.getItem(labelKey(c))) || {}; } catch { return {}; }
  }
  function customize(c) {
    const key = labelKey(c);
    const saved = labels(c);
    const title = h('input', { value: saved.title || '', placeholder: c.title, maxlength: 100, 'aria-label': 'Titre personnalisé' });
    const pin = h('input', { type: 'checkbox', checked: !!saved.pin });
    const m = modal({ title: 'Organiser la conversation', body: [
      title, h('label', { class: 'switch' }, pin, 'Épingler dans la liste'),
      h('small', {}, 'Sur cet appareil. Vide le titre pour revenir au nom initial.'),
    ], footer: h('button', { class: 'btn primary', onclick: () => {
      try {
        if (pin.checked || title.value.trim()) localStorage.setItem(key, JSON.stringify({ title: title.value.trim(), pin: pin.checked }));
        else localStorage.removeItem(key);
      } catch { toast('Enregistrement impossible sur cet appareil.', 'error'); return; }
      m.close();
      drawTalks();
    } }, 'Enregistrer') });
    title.focus();
  }
  const tools = h('div', { class: 'side-tools' }, search);
  const accounts = item('open-accounts', 'plug', 'Connexions', () => update({ view: 'accounts' }));
  const skills = window.brique.web ? null : item('open-skills', 'bolt', 'Skills', () => update({ view: 'skills' }));
  const settings = item('open-settings', 'gear', 'Réglages', () => update({ view: 'settings' }));
  const home = item('open-home', 'home', 'Projets', () => update({ view: 'home' }));
  const direct = item('open-direct', 'live', 'En direct', () => update({ view: 'direct' }));
  direct.title = 'Les conversations de tous tes projets, côte à côte';
  const count = h('small', { class: 'side-count' });
  direct.append(count);
  el.append(
    h('button', { class: 'brand', id: 'go-home', title: 'Accueil', onclick: () => update({ view: 'home' }) }, h('span', { class: 'brand-mark' }), 'Brique Code'),
    plus,
    h('button', { class: 'side-item side-find', onclick: openPalette }, icon('search'), h('span', {}, 'Rechercher'), h('kbd', {}, 'Ctrl K')),
    home, direct, busy,
    h('div', { class: 'side-scroll' }, h('div', { class: 'side-title' }, 'Projets récents'), projects),
    h('div', { class: 'side-foot' }, accounts, skills, settings, item('open-help', 'help', 'Aide', showHelp)));
  // A narrow window: the column opens over the page, and leaves once something is picked in it.
  el.addEventListener('click', (e) => { if (e.target.closest('.side-row, .side-item, .brand')) el.classList.remove('open'); });
  document.addEventListener('pointerdown', (e) => { if (!el.contains(e.target)) el.classList.remove('open'); });

  let past = [];
  let all = false;
  let games = [];
  let order = [];

  const line = (row, more, c) => h('div', { class: 'side-line' }, row,
    c ? h('button', { class: 'side-act side-edit', title: 'Renommer ou épingler', onclick: () => customize(c) }, icon('pencil')) : null, more);
  const forget = (id, title, open) => (window.brique.web ? null : h('button', {
    class: 'side-act', title: 'Supprimer cette conversation', 'aria-label': `Supprimer « ${title} »`,
    onclick: () => confirmForget(state.project.id, { id, title, open }, () => { past = past.filter((c) => c.id !== id && c.terminal !== id); last = 0; loadTalks(); drawTalks(); }),
  }, icon('trash')));

  function drawTalks() {
    // A helper stands under the AI it works for.
    const query = search.value.trim().toLowerCase();
    const matches = (title, who) => (title + ' ' + who).toLowerCase().includes(query);
    const open = projectSessions();
    const decorated = past.map((c) => {
      const prefs = labels(c);
      return { ...c, pin: !!prefs.pin, label: (prefs.pin ? '★ ' : '') + (prefs.title || c.title) };
    });
    // A filter is of use once the list is long.
    tools.hidden = !query && open.length + past.length <= FILTER_FROM;
    const byTerm = new Map(decorated.map((c) => [c.terminal, c]));
    const live = open.filter((s) => !chiefOf(s));
    const here = state.view === 'workspace' && state.tab === 'swarm';
    const rows = [...live].sort((a, b) => Number(!!byTerm.get(b.id)?.pin) - Number(!!byTerm.get(a.id)?.pin)).flatMap((s) => {
      const mine = byTerm.get(s.id);
      const [dot, note] = says(s);
      const who = `${short[s.meta.agentId] || s.meta.name}${live.filter((x) => x.meta.agentId === s.meta.agentId).length > 1 ? ` #${s.meta.number}` : ''}`;
      const title = mine?.label || (/^tache-/.test(s.meta.teamName) ? 'Tâche du projet' : s.meta.teamName) || titleOf(s) || 'Nouvel agent';
      if (!matches(title, who)) return [];
      const helpers = helpersOf(s).map((x) => h('button', {
        class: `side-row helper${here && x.id === state.focusedId ? ' on' : ''}`, title: `Sous-agent lancé par ${who}`,
        onclick: () => update({ view: 'workspace', tab: 'swarm', focusedId: x.id, maximizedId: null }),
      }, h('span', { class: `dot ${helperSays(x)[0]}` }), h('span', { class: 'side-text' }, h('small', {}, `${x.meta.teamName} · ${x.meta.modeleNom}`))));
      return [line(h('button', {
        class: `side-row${here && s.id === (state.focusedId || live[0].id) ? ' on' : ''}`, title,
        onclick: () => update({ view: 'workspace', tab: 'swarm', focusedId: s.id, maximizedId: state.maximizedId ? s.id : null }),
      }, h('span', { class: `dot ${dot}` }), h('span', { class: 'side-text' }, h('b', {}, title), h('small', {}, `${who} · ${note}`))), forget(s.id, title, true), mine), ...helpers];
    });
    // Closed since the list was read: it is an earlier one now.
    const old = decorated.filter((c) => matches(c.label, agentInfo(c.agentId).name) && !open.some((s) => s.id === c.terminal)).sort((a, b) => Number(b.pin) - Number(a.pin));
    const shown = all || query ? old : old.slice(0, Math.max(old.filter((c) => c.pin).length, MAX - live.length));
    rows.push(...shown.map((c) => line(h('button', {
      class: 'side-row old', title: `Rouvrir : ${c.title}`,
      onclick: () => reopenTalk(c),
    }, h('span', { class: 'side-text' }, h('b', {}, c.label)), h('small', { title: agentInfo(c.agentId).name }, timeAgo(c.at, true))), forget(c.id, c.title), c)));
    if (old.length > shown.length) rows.push(h('button', { class: 'side-more', onclick: () => { all = true; drawTalks(); } }, `Voir les ${old.length - shown.length} autres`));
    if (!rows.length) rows.push(h('p', { class: 'faint side-empty' }, query ? 'Aucun résultat' : 'Pas encore d’agent'));
    talks.replaceChildren(...rows);
  }

  let last = 0;
  let later = null;
  async function loadTalks() {
    const pid = state.project?.id;
    clearTimeout(later);
    if (!pid) return;
    if (Date.now() - last < 1500) { later = setTimeout(loadTalks, 1500); return; }
    last = Date.now();
    const list = await window.brique.fil.list(pid).catch(() => []);
    if (state.project?.id !== pid) return;
    past = list;
    drawTalks();
  }

  // The AIs of the other projects that wait for the person, work or are done.
  function drawNow() {
    const all = liveAll();
    const asking = all.filter((s) => s.asking).length;
    count.textContent = asking ? `${asking} attend${asking > 1 ? 'ent' : ''}` : all.length || '';
    count.classList.toggle('due', asking > 0);
    markRead();
    const rank = (s) => (s.asking ? 0 : s.status === 'busy' ? 1 : 2);
    const rows = state.view === 'direct' ? [] : all.filter((s) => s.projectId !== state.project?.id && (s.asking || (!s.teamName && (s.status === 'busy' || isDone(s))))).sort((a, b) => rank(a) - rank(b));
    busy.replaceChildren(...rows.slice(0, 6).map((s) => {
      const [dot, words] = says(s);
      return h('button', { class: 'side-row now', title: titleOf(s), onclick: () => openTalk(s.projectId, s.id) }, h('span', { class: `dot ${dot}` }),
        h('span', { class: 'side-text' }, h('b', {}, s.project), h('small', {}, `${short[s.agentId] || agentInfo(s.agentId).name} ${words}`)));
    }));
  }
  onLive(() => { drawNow(); drawProjects(); });

  function drawProjects() {
    const open = state.project?.id;
    const shown = order.map((id) => games.find((p) => p.id === id)).filter((p) => p && (!p.range || p.id === open || liveOf(p.id).length)).sort((a, b) => Number(isPinned(b.id)) - Number(isPinned(a.id)));
    const list = shown.slice(0, PROJECTS);
    if (open && !list.some((p) => p.id === open)) list.unshift(...shown.filter((p) => p.id === open));
    projects.replaceChildren(...list.flatMap((p) => {
      const team = liveOf(p.id);
      const wants = p.id === open ? null : team.find((s) => s.asking) || team.find((s) => s.status === 'busy');
      const row = line(h('button', { class: `side-row project${p.id === open ? ' open' : ''}${p.id === open && state.view === 'workspace' && state.tab === 'projet' ? ' on' : ''}`, title: `La page du projet · ${lieuText(p)}`, onclick: () => (p.id === open ? update({ view: 'workspace', tab: 'projet' }) : openProject(p)) },
        tile(p), h('span', { class: 'side-text' }, h('b', {}, p.name)), isPinned(p.id) ? h('span', { class: 'side-pin', title: 'Épinglé' }, icon('pin')) : null, wants ? h('span', { class: `dot ${says(wants)[0]}` }) : null), [h('button', { class: 'side-act side-plus', title: 'Nouvel agent dans ce projet', 'aria-label': `Nouvel agent dans « ${p.name} »`, onclick: async () => { if (p.id !== open) await openProject(p); if (state.project?.id === p.id) newAgent(); } }, icon('plus')), window.brique.web ? null : gameMenu(p)]);
      return p.id === open ? [row, tools, talks] : [row];
    }), shown.length > PROJECTS ? h('button', { class: 'side-more', onclick: () => update({ view: 'home' }) }, `Tous mes projets (${shown.length})`) : '');
  }

  // The rows keep their place while the window is open: opening a project does not move it under the mouse.
  async function loadProjects() {
    games = await window.brique.projects.list().catch(() => []);
    order = [...games.map((p) => p.id).filter((id) => !order.includes(id)), ...order];
    drawProjects();
  }

  function drawPlace() {
    plus.replaceChildren(icon('plus'), h('span', {}, 'Nouvel agent'), state.project ? h('kbd', {}, 'Ctrl N') : '');
    home.classList.toggle('on', state.view === 'home');
    direct.classList.toggle('on', state.view === 'direct');
    accounts.classList.toggle('on', state.view === 'accounts');
    skills?.classList.toggle('on', state.view === 'skills');
    settings.classList.toggle('on', state.view === 'settings');
  }

  // A dot when something there waits for the person: a key asked for, an AI whose sign-in is gone.
  const care = h('span', { class: 'dot yellow', hidden: true });
  accounts.append(care);
  const lost = new Set();
  let keys = 0;
  const drawCare = () => { care.hidden = !lost.size && !keys; };
  window.brique.agents.onLogin?.((c) => { if (c.perdu) lost.add(c.agentId); else if (c.ok) lost.delete(c.agentId); drawCare(); });
  if (!window.brique.web) onAsks((all) => { keys = all.length; drawCare(); });

  drawPlace();
  loadProjects();
  drawNow();
  let pid = null;
  subscribe((_s, changes) => {
    if (state.project?.id !== pid) { pid = state.project?.id; search.value = ''; past = []; all = false; last = 0; loadTalks(); }
    if ('project' in changes || 'view' in changes || 'projets' in changes) { drawPlace(); loadProjects(); }
    if ('sessions' in changes) { loadTalks(); drawProjects(); }
    if ('tab' in changes) drawProjects();
    if (['sessions', 'focusedId', 'tab', 'catalog', 'view', 'project'].some((k) => k in changes)) { drawTalks(); drawNow(); }
  });
  window.brique.deleteGame?.onRemoved?.(loadProjects);
}
