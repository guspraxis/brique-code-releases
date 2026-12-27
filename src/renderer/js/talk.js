// A conversation with its head and its own request box, and several of them side by side.
import { h, icon, toast, whenIs } from './ui.js';
import { state, update, agentInfo, setVue } from './store.js';
import { stopAgent, restartAgent, askAgent, pendingCount } from './agents.js';
import { mount, onTrustChange, answerTrust, hasTrustPrompt, focusTerm, refit } from './xterms.js';
import { copyText, toDecide } from './changes.js';
import { paneMenu, showTokens } from './pane-menu.js';
import { chatView, readable, requestsOf } from './chat.js';
import { teamLine, helpersOf } from './equipe-ui.js';
import { composer } from './composer.js';
import { planAsk } from './plan-list.js';
import { titleOf } from './live.js';

const STATUS_TEXT = {
  starting: ['yellow pulse', 'Démarre…'],
  busy: ['orange pulse', 'Travaille…'],
  ready: ['green', 'Prêt'],
  exited: ['red', 'Arrêté'],
};
// The agent's CLI asks the person something (a permission): it waits for their answer (main terminals.js).
const ASKING_TEXT = ['yellow pulse', 'Attend ta réponse'];

export function statusOf(s) {
  const [dot, label] = s.meta.limite && s.status === 'ready' ? ['yellow', 'En pause (limite)'] : s.asking && s.status !== 'exited' ? ASKING_TEXT : STATUS_TEXT[s.status] || STATUS_TEXT.ready;
  const waiting = pendingCount(s.id);
  return [dot, waiting ? `${label} · ${waiting} en attente` : label];
}

// Each CLI's own command for a fresh conversation (same terminal, same project files).
const NEW_CHAT = { claude: '/clear', codex: '/new', gemini: '/clear', agy: '/clear', opencode: '/new' };
export async function newConversation(session) {
  const command = NEW_CHAT[session.meta.agentId];
  if (!command) return;
  if (session.status === 'busy') { toast('Attends que l’IA ait fini ta demande.', 'error'); return; }
  try {
    await window.brique.term.send(session.id, command);
    toast('Nouvelle conversation : l’IA repart légère (le projet, le plan et la mémoire restent).', 'ok');
  } catch (err) { toast(err.message, 'error'); }
}

// An agent at its subscription's limit: it goes on by itself, or another AI takes its task now.
export async function drawLimit(session, bar) {
  const { limite } = session.meta;
  const key = limite ? String(limite.until) : '';
  if (bar.dataset.key === key) return;
  bar.dataset.key = key;
  bar.style.display = limite ? 'flex' : 'none';
  if (!limite) return;
  const said = h('span', {}, `Limite de l’abonnement atteinte. Reprise toute seule ${whenIs(limite.until, limite.said)}.`);
  const act = (label, fn) => h('button', { class: 'btn small', onclick: () => fn().catch((err) => toast(err.message, 'error')) }, label);
  const go = act('Reprendre maintenant', () => window.brique.term.goOn(session.id));
  bar.replaceChildren(said, go);
  const others = await window.brique.term.relays(session.id).catch(() => []);
  if (bar.dataset.key === key) bar.replaceChildren(said, h('div', { class: 'row' }, go, ...others.slice(0, 2).map((id) => act(`Passer à ${agentInfo(id).name}`, () => window.brique.term.relay(session.id, id)))));
}

const inCompare = (s) => s.meta.teamName === 'comparaison';
export async function seeCopy(s) {
  await inProject(s);
  update({ tab: inCompare(s) ? 'compare' : 'changes' });
}
export function drawCopy(el, s) {
  if (inCompare(s)) { el.style.display = ''; el.textContent = 'Comparaison'; el.title = 'Voir les résultats côte à côte'; return; }
  const copy = state.copies.find((c) => c.id === s.id);
  el.style.display = s.meta.espace ? '' : 'none';
  el.textContent = copy?.status === 'assemble' ? 'Assemble…' : copy && toDecide(copy) ? 'À voir' : 'Sa copie';
  el.classList.toggle('todo', Boolean(copy && toDecide(copy)));
  el.title = copy ? copyText(copy) : 'Travaille dans sa copie du projet';
}

export function trustBar(id, agentId) {
  const el = h('div', { class: 'pane-exit trust-bar' },
    h('span', {}, 'L’IA demande si elle peut travailler dans le dossier de ton projet.'),
    h('button', { class: 'btn primary small', onclick: () => { answerTrust(id, agentId); focusTerm(id); } }, icon('check'), 'Oui, je fais confiance'));
  const show = (on) => { el.style.display = on ? 'flex' : 'none'; };
  show(hasTrustPrompt(id));
  return { el, dispose: onTrustChange(id, show) };
}

const inProject = (s) => (state.view === 'workspace' && state.project?.id === s.meta.projectId ? null : window.__brique.openTalk(s.meta.projectId, s.id));

// What a conversation's answers can do with the request box under it.
export function chatOf(box, more = {}) {
  const withPlan = (text) => async () => { const id = box.talk(); if (!id) return; await box.setDroits('auto'); await askAgent(text, { sessionId: id, stay: true }); };
  return chatView({
    onPlan: withPlan('Fais ce plan.'),
    onKeepPlan: withPlan(planAsk('le plan que tu viens de proposer')),
    onTerminal: async () => { const s = state.sessions.get(box.talk()); if (s) await inProject(s); setVue('terminal'); },
    onAgain: box.put,
    onTakenBack: (text) => box.put(box.input.value.trim() ? `${text}\n${box.input.value}` : text),
    onFix: () => { if (!box.input.value.trim()) box.put('À corriger : '); else box.input.focus(); },
    ...more,
  });
}

// Above a conversation: which AI, its state, and what can be done with it. beside: { project, onAlone } when several are
// shown: what it is about comes first, then its project's name.
export function talkHead(s, beside = null) {
  const info = agentInfo(s.meta.agentId);
  const menu = paneMenu(s, { newConversation, restart: restartAgent });
  const dot = h('span');
  const says = h('span', { class: 'muted chat-says' });
  const about = h('b');
  const tokens = h('span', { class: 'tokens faint', style: { display: 'none' } });
  const copy = h('button', { class: 'copy', onclick: () => seeCopy(s) });
  const limit = h('div', { class: 'limit-bar chat-limit', style: { display: 'none' } });
  const again = h('button', { class: 'btn small', onclick: () => restartAgent(s.id) }, icon('restart'), 'Relancer');
  const close = h('button', { class: 'icon-btn', title: 'Fermer cette conversation (elle reste dans la liste à gauche)', onclick: () => stopAgent(s.id) }, icon('x'));
  const line = beside ? [dot, h('div', { class: 'chat-about' }, about, h('small', {},
    beside.project ? [h('button', { class: 'chat-project', title: 'Ouvrir ce projet', onclick: () => inProject(s) }, beside.project), ' · '] : null, says, ` · ${info.name} #${s.meta.number}`)),
  again, copy, menu.button, h('button', { class: 'icon-btn', title: 'La voir seule, en grand', onclick: beside.onAlone }, icon('expand')), close]
    : [dot, h('b', {}, info.name), says, again, copy, h('span', { class: 'spacer' }), tokens, menu.button, close];
  const el = h('div', { class: 'chat-head' }, h('div', { class: 'chat-head-line' }, line, menu.el), limit);
  el.style.setProperty('--agent', info.color);
  function draw(now) {
    const [color, text] = statusOf(now);
    dot.className = `dot ${color}`;
    says.textContent = text;
    about.textContent = titleOf(now) || requestsOf(now.id)[0] || (now.meta.teamName && `Aide : ${now.meta.teamName}`) || 'Nouvelle conversation';
    about.title = about.textContent;
    again.style.display = now.status === 'exited' ? '' : 'none';
    showTokens(tokens, now.meta.tokens);
    drawCopy(copy, now);
    drawLimit(now, limit);
  }
  draw(s);
  return { id: s.id, el, draw };
}

// One conversation of the row.
function column(s, { project, onAlone }) {
  const id = s.id;
  const box = composer({
    projectId: s.meta.projectId, key: `${s.meta.projectId} ${s.meta.slot || id}`, placeholder: `Écris à ${agentInfo(s.meta.agentId).name}`,
    of: () => ({ session: state.sessions.get(id) || s }), talk: () => id,
    send: (text) => askAgent(text, { sessionId: id, stay: true }),
  });
  const head = talkHead(s, { project, onAlone });
  const team = teamLine();
  const chat = readable(s) ? chatOf(box, { calm: () => state.focusedId !== id }) : null;
  const trust = chat ? null : trustBar(id, s.meta.agentId);
  const body = chat ? chat.el : h('div', { class: 'pane-body' });
  const el = h('section', { class: 'column', 'data-id': id, onpointerdown: () => { if (state.focusedId !== id) update({ focusedId: id }); } },
    head.el, trust?.el, body, h('div', { class: 'composer-zone' }, team.el, box.chips, box.el));
  let first = true;
  return {
    el, box,
    draw(now, focused) {
      if (first && chat) { chat.el.style.display = ''; box.autosize(); }
      if (first && !chat) { mount(id, body); requestAnimationFrame(() => refit(id)); }
      first = false;
      chat?.show(now);
      head.draw(now);
      team.show(now);
      box.refresh();
      el.classList.toggle('on', focused);
    },
    dispose() { chat?.dispose(); trust?.dispose(); team.dispose(); box.dispose(); el.remove(); },
  };
}

// Conversations side by side. list(): the sessions, in order. project(s): the name to show, onAlone(s): « en grand ».
// from: the one in use that needs no scrolling to at first.
export function columnsView({ list, project = () => '', onAlone, onAdd = null, from = null }) {
  const cols = new Map();
  const plus = onAdd ? h('button', { class: 'column-add', title: 'Une autre conversation à côté', 'aria-label': 'Nouvelle conversation', onclick: onAdd }, icon('plus')) : null;
  const el = h('div', { class: 'columns' }, plus);
  let last = from;
  function draw() {
    // A helper being read takes the place of its chief.
    const sessions = list().map((s) => helpersOf(s).find((x) => x.id === state.focusedId) || s);
    for (const [id, c] of cols) if (!sessions.some((s) => s.id === id)) { c.dispose(); cols.delete(id); }
    const on = sessions.some((s) => s.id === state.focusedId) ? state.focusedId : sessions[0]?.id;
    sessions.forEach((s, i) => {
      if (!cols.has(s.id)) cols.set(s.id, column(s, { project: project(s), onAlone: () => onAlone(s) }));
      const c = cols.get(s.id);
      if (el.children[i] !== c.el) el.insertBefore(c.el, el.children[i] || null);
      c.draw(s, s.id === on && sessions.length > 1);
    });
    if (on && on !== last) cols.get(on).el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    last = on;
  }
  return { el, draw, box: (id) => cols.get(id)?.box, dispose() { for (const c of cols.values()) c.dispose(); cols.clear(); } };
}
