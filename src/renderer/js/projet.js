// The page of a project: launch an agent, see them all at work, what is left to do, GitHub, and the earlier conversations.
import { h, icon, clear, toast, modal, timeAgo, whileShown } from './ui.js';
import { state, update, subscribe, projectSessions, spare, agentInfo } from './store.js';
import { launchAgent, stopAgent, reopenTalk, preferredAgent, pausedSession } from './agents.js';
import { composer, newKey, keepDraft } from './composer.js';
import { agentPick, badge } from './crew.js';
import { tile } from './tile.js';
import { lieuIcon, lieuText } from './lieu-ui.js';
import { gameMenu } from './delete-game.js';
import { titleOf, onLive } from './live.js';
import { helpersOf, chiefOf, helperSays } from './equipe-ui.js';
import { statusOf, seeCopy, drawCopy } from './talk.js';
import { glance } from './chat.js';
import { hasTrustPrompt, answerTrust } from './xterms.js';
import { shot } from './regard.js';
import { askCompare, compareLine } from './compare.js';
import { askLine } from './asks-ui.js';
import { gitCard } from './git-ui.js';
import { pausedBox } from './swarm.js';
import { stepRequest } from './plan-list.js';

const SUBS = 4;
const TODO = 5;
const TALKS = 6;
const launching = []; // { pid, text, agentId }, asked and not open yet

const open = (id) => update({ tab: 'swarm', focusedId: id, maximizedId: null });
const spent = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`; };

// One agent: what it was asked, what it does now, what it last looked at, and its sub-agents.
function agentCard(first) {
  const { id, meta } = first;
  const title = h('b');
  const says = h('small');
  const mark = h('span');
  const now = h('p', { class: 'agent-now' });
  const pics = h('div', { class: 'agent-shot' });
  const subs = h('div', { class: 'agent-subs' });
  const copy = h('button', { class: 'copy', onclick: () => seeCopy(state.sessions.get(id)) });
  const trust = h('button', { class: 'btn small primary', hidden: true, title: 'Il demande s’il peut travailler dans le dossier de ton projet', onclick: () => { answerTrust(id, meta.agentId); trust.hidden = true; } }, icon('check'), 'Oui, je fais confiance');
  const el = h('article', { class: 'agent-card', 'data-id': id },
    h('div', { class: 'agent-top' }, mark, h('button', { class: 'agent-open', title: 'Ouvrir sa conversation', onclick: () => open(id) }, title, says), copy,
      h('button', { class: 'icon-btn agent-close', title: 'Fermer cet agent (sa conversation reste dans la liste)', 'aria-label': 'Fermer cet agent', onclick: () => stopAgent(id) }, icon('x'))),
    now, trust, pics, subs);
  let seen = {};
  let picture = null;
  let key = '';
  function draw(s) {
    const [dot, words] = statusOf(s);
    const busy = s.status === 'busy' && !s.asking;
    title.textContent = titleOf(s) || seen.asked || 'Prêt : écris-lui';
    says.textContent = [agentInfo(meta.agentId).name + ` #${meta.number}`, words.replace('…', ''), seen.since && (busy ? spent(Date.now() - seen.since) : seen.at && timeAgo(seen.at))].filter(Boolean).join(' · ');
    drawCopy(copy, s);
    trust.hidden = !hasTrustPrompt(id);
    el.classList.toggle('due', Boolean(s.asking || hasTrustPrompt(id)));
    el.classList.toggle('busy', busy);
    if (seen.picture?.key !== picture) { picture = seen.picture?.key; pics.replaceChildren(...(seen.picture ? [shot(seen.picture)] : [])); }
    const line = s.asking ? seen.question || 'Attend ta réponse' : seen.now || (busy ? 'Réfléchit…' : '');
    const helpers = [...helpersOf(s).map((x) => { const [d, t] = helperSays(x); return { id: x.id, name: x.meta.teamName, dot: d, says: t }; }),
      ...(seen.subs || []).map((x) => ({ name: x.name, dot: x.done ? 'green' : 'orange pulse', says: x.done ? 'a fini' : 'travaille' }))];
    const sign = JSON.stringify([dot, helpers, s.asking, seen.icon, typeof line === 'string' ? line : line.map((x) => x.textContent ?? x)]);
    if (sign === key) return;
    key = sign;
    mark.replaceChildren(badge(meta.agentId, dot));
    now.hidden = !line;
    now.replaceChildren(icon(s.asking ? 'help' : seen.now ? seen.icon : 'chat'), h('span', {}, line));
    const last = helpers.slice(-SUBS);
    subs.replaceChildren(...last.map((x) => h(x.id ? 'button' : 'div', { class: 'agent-sub', title: x.id ? 'Voir ce sous-agent' : null, onclick: x.id ? () => open(x.id) : null }, h('span', { class: `dot ${x.dot}` }), h('span', {}, x.name), h('small', {}, x.says))),
      ...(helpers.length > SUBS ? [h('small', { class: 'faint' }, `et ${helpers.length - SUBS} autre${helpers.length > SUBS + 1 ? 's' : ''} sous-agent${helpers.length > SUBS + 1 ? 's' : ''}`)] : []));
  }
  let reading = false;
  async function read() {
    const s = state.sessions.get(id);
    if (!s || reading) return;
    reading = true;
    try { seen = await glance(s); if (state.sessions.has(id)) draw(s); } finally { reading = false; }
  }
  draw(first);
  read();
  return { el, draw, read, waits: () => Boolean(seen.subs?.some((x) => !x.done)) };
}

function describe() {
  const p = state.project;
  const text = h('textarea', { class: 'textarea', rows: 6, maxlength: 4000, placeholder: 'Ce que fait le projet, pour qui, et ce qu’il faut éviter.', value: p.description || '' });
  const m = modal({ title: 'Description du projet', body: [h('p', { class: 'muted', style: { margin: 0 } }, 'Chaque nouvel agent la lit en premier.'), text],
    footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler'), h('button', { class: 'btn primary describe-save', onclick: async () => {
      try {
        const { description } = await window.brique.projects.update(p.id, { description: text.value });
        if (state.project?.id === p.id) update({ project: { ...state.project, description } });
        m.close();
      } catch (err) { toast(err.message, 'error'); }
    } }, 'Enregistrer')] });
  text.focus();
}

export function renderProjet(root) {
  const pid = state.project.id;
  const web = window.brique.web;
  const pick = agentPick({ onChange: () => { bar.refresh(); bar.input.focus(); } });

  // Agents already at work: this one can have its own copy.
  const copyBox = h('input', { type: 'checkbox' });
  const copyOffer = h('label', { class: 'switch copy-offer', hidden: true }, copyBox, h('span', {}, 'Dans sa copie du projet', h('small', {}, 'Il ne gêne pas les autres. Brique teste son travail, puis l’ajoute.')));
  let always = false; // « Je valide chaque travail »: each one has its copy already
  window.brique.espaces?.settings({}).then((x) => { always = x.valider; }, () => {});

  async function launch(text, agentId, more = {}) {
    const mine = { pid, text, agentId };
    launching.push(mine);
    update({ sessions: state.sessions });
    const id = await launchAgent(text, { agentId, ...more });
    launching.splice(launching.indexOf(mine), 1);
    if (!id && !more.step) keepDraft(pid, text);
    update({ sessions: state.sessions });
  }
  const compare = h('button', { class: 'link-btn to-compare', title: 'Chacune fait la demande dans sa copie du projet, tu gardes le meilleur résultat', onclick: () => bar.submit(null, 'comparer') }, 'Comparer deux IA');
  const bar = composer({
    projectId: pid, key: newKey(pid), go: 'Lancer', placeholder: 'Que doit faire ce nouvel agent ?',
    of: () => ({ agentId: pick.id() }), talk: () => null, target: pick.el,
    // The box is free for the next one at once.
    async send(text, how) {
      if (how === 'comparer') return askCompare(text);
      launch(text, pick.id(), { copie: copyBox.checked });
      return true;
    },
  });
  const hello = h('div', { class: 'launch' }, bar.chips, bar.el, h('div', { class: 'launch-more' }, copyOffer, h('span', { class: 'spacer' }), compare));

  const about = h('button', { class: 'projet-about', title: 'Modifier la description', onclick: describe });
  const head = h('header', { class: 'projet-head' });
  function drawHead() {
    const p = state.project;
    head.replaceChildren(tile(p), h('div', {}, h('h1', {}, p.name), h('p', { class: 'muted' }, icon(lieuIcon(p)), h('span', { class: 'hud-path' }, h('bdi', {}, lieuText(p))))), h('span', { class: 'spacer' }), web ? '' : gameMenu(p));
    about.replaceChildren(p.description?.trim().split('\n')[0] || 'Décrire ce projet à tes agents');
    about.classList.toggle('empty', !p.description?.trim());
  }

  const paused = h('div');
  const compared = compareLine();
  const asked = askLine(pid);
  const count = h('h2');
  const seeAll = h('button', { class: 'link-btn', onclick: () => update({ tab: 'swarm', maximizedId: null }) }, 'Voir leurs conversations');
  const grid = h('div', { class: 'agent-cards' });
  const cards = new Map();
  function draw() {
    if (!root.contains(grid)) return;
    const quiet = spare();
    const all = projectSessions();
    const mine = all.filter((s) => s !== quiet && !chiefOf(s));
    const rank = (s) => (s.asking || hasTrustPrompt(s.id) ? 0 : ['busy', 'starting'].includes(s.status) ? 1 : 2);
    const sorted = [...mine].sort((a, b) => rank(a) - rank(b) || b.meta.number - a.meta.number);
    for (const [id, c] of cards) if (!mine.some((s) => s.id === id)) { c.el.remove(); cards.delete(id); }
    const soon = launching.filter((x) => x.pid === pid).map((x) => h('article', { class: 'agent-card soon' }, h('div', { class: 'agent-top' }, badge(x.agentId, 'yellow pulse'), h('div', { class: 'agent-open' }, h('b', {}, x.text), h('small', {}, `${agentInfo(x.agentId).name} · Démarre`)))));
    grid.querySelectorAll('.soon, .agents-none').forEach((x) => x.remove());
    grid.prepend(...soon);
    sorted.forEach((s, i) => {
      if (!cards.has(s.id)) cards.set(s.id, agentCard(s));
      const { el } = cards.get(s.id);
      if (grid.children[soon.length + i] !== el) grid.insertBefore(el, grid.children[soon.length + i] || null);
      cards.get(s.id).draw(s);
    });
    const busy = mine.filter((s) => s.status === 'busy').length;
    count.replaceChildren('Agents', h('small', {}, mine.length ? busy ? `${busy} au travail sur ${mine.length}` : `${mine.length} ouvert${mine.length > 1 ? 's' : ''}` : ''));
    seeAll.hidden = !mine.length;
    const back = !all.length && !soon.length && pausedSession();
    paused.replaceChildren(...(back ? [pausedBox(back)] : []));
    if (!mine.length && !soon.length) grid.append(h('p', { class: 'agents-none muted' }, 'Aucun agent pour l’instant. Écris au-dessus ce que tu veux : chaque demande lance un agent, et tu peux en lancer plusieurs.'));
    copyOffer.hidden = always || !window.brique.espaces || !mine.some((s) => s.status !== 'exited' && !s.meta.espace);
    if (copyOffer.hidden) copyBox.checked = false;
    compare.hidden = state.catalog.filter((a) => a.installed).length < 2;
    if (quiet) pick.set(pick.id() && agentInfo(pick.id()).installed ? pick.id() : quiet.meta.agentId); else pick.keep(preferredAgent());
    bar.refresh();
  }

  // What is left to do.
  const todo = h('div', { class: 'todo-list' });
  const todoCount = h('small');
  async function drawTodo() {
    const steps = await window.brique.projects.steps(pid).catch(() => []);
    const done = steps.filter((s) => s.state === 'faite').length;
    const left = steps.filter((s) => s.state !== 'faite').sort((a, b) => Number(a.state === 'libre') - Number(b.state === 'libre'));
    todoCount.textContent = steps.length ? `${done} sur ${steps.length}` : '';
    const sign = JSON.stringify(left);
    if (todo.dataset.sign === sign) return;
    todo.dataset.sign = sign;
    todo.replaceChildren(...(left.length ? left.slice(0, TODO).map((s) => h('div', { class: `todo ${s.state}` }, h('span', { class: 'todo-box' }), h('span', { title: s.text }, s.text), s.state === 'libre'
      ? h('button', { class: 'icon-btn todo-go', title: 'Lancer un agent sur cette tâche', 'aria-label': 'Lancer un agent sur cette tâche', onclick: (e) => { e.currentTarget.disabled = true; const { text, ...how } = stepRequest(s); launch(text, how.agentId || pick.id(), { step: how.step }); } }, icon('play'))
      : h('small', {}, s.by || ''))) : [h('p', { class: 'faint' }, steps.length ? 'Tout est fait.' : 'Rien de noté. Garde ici tes idées pour plus tard.')]));
  }
  const tasks = h('section', { class: 'side-card' }, h('div', { class: 'side-card-head' }, h('h2', {}, 'À faire', todoCount), h('button', { class: 'link-btn todo-all', onclick: () => update({ tab: 'game' }) }, 'Voir tout')), todo);

  const talks = h('div', { class: 'last-talks' });
  const talksBox = h('section', { class: 'projet-talks', hidden: true }, h('div', { class: 'projet-title' }, h('h2', {}, 'Dernières conversations')), talks);
  async function drawTalks() {
    const past = (await window.brique.fil.list(pid).catch(() => [])).filter((c) => !state.sessions.has(c.terminal)).slice(0, TALKS);
    talksBox.hidden = !past.length;
    talks.replaceChildren(...past.map((c) => h('button', { class: 'last-talk', title: `Rouvrir : ${c.title}`, onclick: () => reopenTalk(c) }, badge(c.agentId), h('span', {}, c.title), h('small', {}, timeAgo(c.at)))));
  }

  const github = web ? null : gitCard(pid);
  clear(root).append(h('div', { class: 'content projet' }, h('div', { class: 'projet-in' },
    head, about, paused, hello, compared.el, asked.el,
    h('div', { class: 'projet-cols' },
      h('div', {}, h('div', { class: 'projet-title' }, count, seeAll), grid, talksBox),
      h('aside', {}, tasks, github?.el)))));
  drawHead();
  draw();
  drawTodo();
  drawTalks();
  const readAll = () => { for (const [id, c] of cards) { const s = state.sessions.get(id); if (['busy', 'starting'].includes(s?.status) || s?.asking || c.waits()) c.read(); } };
  const stops = [
    whileShown(grid, readAll, 1500), whileShown(todo, drawTodo, 4000), onLive(draw),
    window.brique.term.onFinished(({ id }) => { cards.get(id)?.read(); drawTodo(); github?.draw(); }),
    subscribe((_s, changes) => {
      if (changes.brouillon === pid) bar.restore();
      if ('project' in changes && state.project?.id === pid) drawHead();
      if (['sessions', 'catalog', 'project', 'copies'].some((k) => k in changes) && state.project?.id === pid) { draw(); if ('sessions' in changes) drawTalks(); }
    }),
  ];
  return () => { stops.forEach((f) => f?.()); bar.dispose(); compared.dispose(); asked.dispose(); };
}
