// The left of the window: new conversation, search, the projects with the open one's conversations under it, the settings.
import { chiefOf, helpersOf, helperSays } from './equipe-ui.js';
import { h, icon, timeAgo, modal, toast } from './ui.js';
import { state, update, subscribe, projectSessions, agentInfo, newTalk } from './store.js';
import { startAgent } from './agents.js';
import { openPalette, showHelp } from './help.js';
import { gameMenu, confirmForget } from './delete-game.js';
import { lieuIcon, lieuText } from './lieu-ui.js';
import { onAsks } from './cles-ui.js';

const short = { claude: 'Claude' };
const MAX = 12;
const PROJECTS = 8;
const FILTER_FROM = 6;

export function initSidebar(el, { openProject, openTalk, openMission }) {
  const projects = h('div', { class: 'side-list side-projects' });
  const busy = h('div', { class: 'side-list side-now' });
  const talks = h('div', { class: 'side-list side-talks' });
  const plus = h('button', { class: 'side-item side-new', onclick: newTalk });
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
  const records = [];
  let unread = 0;
  let panel = null;
  const activity = h('button', { class: 'side-item', onclick: () => {
    unread = 0;
    const body = h('div');
    const m = modal({ title: 'Activité de cette session', body, onClose: () => { panel = null; } });
    panel = { body, close: m.close };
    drawActivity();
  } });
  function drawActivity() {
    const waiting = everywhere.filter((s) => s.asking);
    activity.replaceChildren(icon('plan'), h('span', {}, 'Activité' + (unread ? ' · ' + unread : '')),
      waiting.length ? h('small', {}, waiting.length + ' en attente') : '');
    if (!panel) return;
    const go = (pid, id) => { panel.close(); openTalk(pid, id); };
    const rows = waiting.map((x) => h('button', { class: 'btn small', onclick: () => go(x.projectId, x.id) }, x.project + ' · Répondre à ' + agentInfo(x.agentId).name));
    for (const { body, at, channel, payload } of records) {
      const target = channel === 'agent:open' && payload?.projectId;
      const mission = channel === 'taches:open' && payload?.projectId;
      rows.push(h('p', {}, h('small', { class: 'faint' }, new Date(at).toLocaleTimeString() + ' · '), body,
        target ? h('button', { class: 'btn subtle small', onclick: () => go(target, payload.id) }, 'Voir l’IA') : null,
        mission ? h('button', { class: 'btn subtle small', onclick: () => { panel.close(); openMission(mission); } }, 'Voir la mission') : null));
    }
    panel.body.replaceChildren(...(rows.length ? rows : ['Aucune notification pour le moment.']));
  }
  window.brique.term.onActivity?.((item) => {
    records.unshift(item);
    records.length = Math.min(60, records.length);
    if (!panel) unread++;
    drawActivity();
  });
  el.append(
    h('button', { class: 'brand', id: 'go-home', title: 'Accueil', onclick: () => update({ view: 'home' }) }, h('span', { class: 'brand-mark' }), 'Brique Code'),
    plus,
    window.brique.web ? null : activity,
    h('button', { class: 'side-item side-find', onclick: openPalette }, icon('search'), h('span', {}, 'Rechercher'), h('kbd', {}, 'Ctrl K')),
    h('div', { class: 'side-scroll' }, busy, h('div', { class: 'side-title' }, 'Projets', h('button', { class: 'icon-btn', title: 'Nouveau dossier, dossier du PC ou dépôt GitHub', onclick: () => update({ view: 'home' }) }, icon('plus'))), projects),
    h('div', { class: 'side-foot' }, accounts, skills, settings, item('open-help', 'help', 'Aide', showHelp)));
  // A narrow window: the column opens over the page, and leaves once something is picked in it.
  el.addEventListener('click', (e) => { if (e.target.closest('.side-row, .side-new, .side-foot button, .side-find, .brand')) el.classList.remove('open'); });
  document.addEventListener('pointerdown', (e) => { if (!el.contains(e.target)) el.classList.remove('open'); });

  let past = [];
  let all = false;
  let starting = false;
  let games = [];
  let order = [];

  function says(s) {
    if (s.status === 'exited') return ['red', 'arrêté'];
    if (s.asking) return ['yellow pulse', 'attend ta réponse'];
    if (s.meta.limite && s.status === 'ready') return ['yellow', 'limite atteinte'];
    return { busy: ['orange pulse', 'travaille'], starting: ['yellow pulse', 'démarre'] }[s.status] || ['green', 'prêt'];
  }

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
    const here = state.view === 'workspace' && state.tab === 'swarm' && !state.nouvelle;
    const rows = [...live].sort((a, b) => Number(!!byTerm.get(b.id)?.pin) - Number(!!byTerm.get(a.id)?.pin)).flatMap((s) => {
      const mine = byTerm.get(s.id);
      const [dot, note] = says(s);
      const who = `${short[s.meta.agentId] || s.meta.name}${live.filter((x) => x.meta.agentId === s.meta.agentId).length > 1 ? ` #${s.meta.number}` : ''}`;
      const title = mine?.label || (/^tache-/.test(s.meta.teamName) ? 'Étape du plan' : s.meta.teamName) || 'Nouvelle conversation';
      if (!matches(title, who)) return [];
      const helpers = helpersOf(s).map((x) => h('button', {
        class: `side-row helper${here && x.id === state.focusedId ? ' on' : ''}`, title: `Aide lancée par ${who}`,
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
      onclick: async () => {
        if (starting) return;
        starting = true;
        update({ view: 'workspace', tab: 'swarm' });
        try { await startAgent(c.agentId, { conversation: c.id }); } finally { starting = false; }
      },
    }, h('span', { class: 'side-text' }, h('b', {}, c.label)), h('small', { title: agentInfo(c.agentId).name }, timeAgo(c.at, true))), forget(c.id, c.title), c)));
    if (old.length > shown.length) rows.push(h('button', { class: 'side-more', onclick: () => { all = true; drawTalks(); } }, `Voir les ${old.length - shown.length} autres`));
    if (!rows.length) rows.push(h('p', { class: 'faint side-empty' }, query ? 'Aucun résultat' : 'Pas encore de conversation'));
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

  // The AIs of every project but the one being read: the ones that wait for the person, that work, that are done.
  let everywhere = [];
  const done = new Set();
  const reading = () => (state.view === 'workspace' && state.tab === 'swarm' && !state.nouvelle && state.sessions.get(state.focusedId)?.meta.projectId === state.project?.id ? state.focusedId : null);
  function drawNow() {
    drawActivity();
    done.delete(reading());
    const group = (title, dot, list) => (list.length ? [h('div', { class: 'side-title' }, title), ...list.map((s) => h('button', { class: 'side-row now', onclick: () => openTalk(s.projectId, s.id) },
      h('span', { class: `dot ${dot}` }), h('span', { class: 'side-text' }, h('b', {}, s.project)), h('small', {}, `${short[s.agentId] || agentInfo(s.agentId).name} #${s.number}`)))] : []);
    const rest = everywhere.filter((s) => s.id !== reading() && (s.asking || !s.teamName));
    busy.replaceChildren(...group('Attend ta réponse', 'yellow pulse', rest.filter((s) => s.asking)),
      ...group('Travaille', 'orange pulse', rest.filter((s) => !s.asking && s.status === 'busy')),
      ...group('Terminé', 'green', rest.filter((s) => !s.asking && s.status === 'ready' && done.has(s.id))));
  }
  let soon = null;
  function loadNow() {
    soon ||= setTimeout(async () => { soon = null; everywhere = await window.brique.term.everywhere().catch(() => []); drawNow(); }, 100);
  }
  for (const on of ['onStatus', 'onStarted', 'onClosed', 'onMeta', 'onExit']) window.brique.term[on](loadNow);
  window.brique.term.onFinished(({ id }) => { done.add(id); loadNow(); });

  function drawProjects() {
    const open = state.project?.id;
    const shown = order.map((id) => games.find((p) => p.id === id)).filter(Boolean);
    const list = shown.slice(0, PROJECTS);
    if (open && !list.some((p) => p.id === open)) list.unshift(...shown.filter((p) => p.id === open));
    projects.replaceChildren(...list.flatMap((p) => {
      const team = [...state.sessions.values()].filter((s) => s.meta.kind === 'agent' && s.meta.projectId === p.id && s.status !== 'exited');
      const wants = p.id === open ? null : team.find((s) => s.asking) || team.find((s) => s.status === 'busy');
      const row = line(h('button', { class: `side-row project${p.id === open ? ' open' : ''}`, title: lieuText(p), onclick: () => (p.id === open ? update({ view: 'workspace' }) : openProject(p)) },
        icon(lieuIcon(p)), h('span', { class: 'side-text' }, h('b', {}, p.name)), wants ? h('span', { class: `dot ${says(wants)[0]}` }) : null), window.brique.web ? null : gameMenu(p));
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
    plus.replaceChildren(icon('plus'), h('span', {}, 'Nouvelle conversation'), state.project ? h('kbd', {}, 'Ctrl N') : '');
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

  drawActivity();
  drawPlace();
  loadProjects();
  loadNow();
  let pid = null;
  subscribe((_s, changes) => {
    if (state.project?.id !== pid) { pid = state.project?.id; search.value = ''; past = []; all = false; last = 0; loadTalks(); }
    if ('project' in changes || 'view' in changes) { drawPlace(); loadProjects(); }
    if ('sessions' in changes) { loadTalks(); drawProjects(); }
    if (['sessions', 'focusedId', 'nouvelle', 'tab', 'catalog', 'view', 'project'].some((k) => k in changes)) { drawTalks(); drawNow(); }
  });
  window.brique.deleteGame?.onRemoved?.(loadProjects);
}
