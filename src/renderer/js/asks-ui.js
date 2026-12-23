// An agent's question with pictures (MCP Brique « presenter », main asks.js): « Est-ce que ça te va ? » answered with
// Accepter or Refaire (with what to change), or « Lequel tu préfères ? » answered with Choisir (or « Aucun ne va »
// with what the person wants). A toast when one arrives for the game on screen; the Créations tab lists them.
import { h, icon, toast, modal, timeAgo } from './ui.js';
import { state, subscribe } from './store.js';

let open = null; // { id, close }

export function initAsks() {
  // « Garde-fou mémoire »: a new agent waits while the PC is short of memory (main ipc/terminals.js roomForAgent).
  window.brique.term?.onMemory?.(({ waiting, freeMb, late }) => {
    if (waiting) toast(`Mémoire presque pleine (${freeMb} Mo libres) : le nouvel agent attend qu’il y ait de la place. Ferme un programme ou un agent pour l’aider.`, 'error', 12000);
    else if (late) toast('Toujours peu de mémoire : le nouvel agent démarre quand même, le PC peut ralentir.', 'error', 9000);
    else toast('Assez de mémoire : le nouvel agent démarre.', 'ok');
  });
  const api = window.brique.asks;
  if (!api) return;
  const seen = new Set();
  const known = new Set(); // games already looked at: what waited there before is not news
  async function check(projectId) {
    if (!state.project || (projectId && projectId !== state.project.id)) return;
    // The game asked about: another game opened during the read never takes its requests (nor its « seen »).
    const pid = state.project.id;
    let list = [];
    try { list = await api.list(pid, { sansImages: true }); } catch { return; }
    if (state.project?.id !== pid) return;
    for (const ask of list.filter((a) => a.state === 'attente')) {
      if (seen.has(ask.id)) continue;
      seen.add(ask.id);
      if (!known.has(pid)) continue; // already there when the game opened: the Créations tab shows them
      toast(h('span', {}, `${ask.agent ? `${ask.agent} : ` : ''}${ask.question} `,
        h('button', { class: 'btn primary small', style: { marginLeft: '8px' }, onclick: () => showAsk(pid, ask.id) }, 'Répondre')), 'ok', 15000);
    }
    known.add(pid);
    // The request open here was answered elsewhere (the tablet, the PC): its window shows it.
    if (open && list.some((a) => a.id === open.id && a.state === 'repondu') && !open.sending) { const id = open.id; open.close(); showAsk(pid, id); }
  }
  api.onUpdate(({ projectId }) => check(projectId));
  api.onOpen(({ projectId, id }) => showAsk(projectId || state.project?.id, id));
  subscribe((_s, changes) => { if ('project' in changes) check(null); });
  check(null);
}

// The request in a window, with its pictures large and the answers.
export async function showAsk(projectId, id) {
  if (!projectId) return;
  let ask;
  try { ask = (await window.brique.asks.list(projectId, { id })).find((a) => a.id === id); } catch (err) { toast(err.message, 'error'); return; }
  if (!ask) { toast('Cette demande n’existe plus.', 'error'); return; }
  open?.close();
  const note = h('textarea', { class: 'input ask-note', rows: 3, placeholder: ask.kind === 'choisir' ? 'Aucune ne va ? Dis ce que tu veux…' : 'Ce qu’il faut changer…' });
  const answered = ask.state === 'repondu';
  // One answer per click: the buttons wait while it goes (a double click gave « déjà répondu » after the success).
  const send = async (answer) => {
    if (open?.sending) return;
    if (open) open.sending = true;
    const buttons = [...(m?.box?.querySelectorAll('button') || [])];
    for (const b of buttons) b.disabled = true;
    try {
      const r = await window.brique.asks.answer(projectId, id, { ...answer, remarque: note.value });
      m.close();
      toast(r?.delivered || r?.told ? 'Réponse envoyée à l’agent.' : 'Réponse gardée : ton agent la lira à sa prochaine question.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
      for (const b of buttons) b.disabled = false;
    } finally { if (open) open.sending = false; }
  };
  const items = ask.items.map((it, i) => h('div', { class: `ask-item${answered && ask.reponse?.choix === i ? ' chosen' : ''}` },
    it.picture ? h('img', { src: it.picture, alt: it.titre }) : h('div', { class: 'ask-noimg' }, icon('image')),
    h('div', { class: 'ask-item-meta' },
      h('b', {}, ask.kind === 'choisir' ? `${i + 1}. ${it.titre}` : it.titre),
      it.detail ? h('span', { class: 'faint' }, it.detail) : null,
      ask.kind === 'choisir' && !answered ? h('button', { class: 'btn primary small', onclick: () => send({ choix: i }) }, 'Choisir') : null)));
  const answerLine = answered ? h('p', { class: 'ask-answered' }, icon('check'), ' ', answeredText(ask)) : null;
  const m = modal({
    title: ask.kind === 'choisir' ? 'Choisis pour ton agent' : 'Ton agent te demande',
    wide: ask.items.length > 1,
    body: [
      h('p', { class: 'ask-question' }, h('b', {}, ask.question)),
      h('p', { class: 'faint', style: { margin: '0 0 10px' } }, [ask.agent, timeAgo(ask.createdAt)].filter(Boolean).join(' · ')),
      h('div', { class: `ask-items${ask.items.length > 1 ? ' many' : ''}` }, items),
      answered ? answerLine : note,
    ],
    footer: answered ? [h('div', { class: 'spacer' }), h('button', { class: 'btn', onclick: () => m.close() }, 'Fermer')] : ask.kind === 'choisir'
      ? [h('div', { class: 'spacer' }), h('button', { class: 'btn', onclick: () => send({ choix: null }) }, 'Aucune ne va')]
      : [
        h('button', { class: 'btn', onclick: () => { if (!note.value.trim()) { note.focus(); toast('Dis à l’agent ce qu’il faut changer.', 'error'); return; } send({ accepte: false }); } }, icon('refresh'), 'Refaire'),
        h('div', { class: 'spacer' }),
        h('button', { class: 'btn primary', onclick: () => send({ accepte: true }) }, icon('check'), 'Accepter'),
      ],
    onClose: () => { if (open?.id === id) open = null; },
  });
  open = { id, close: m.close };
}

function answeredText(ask) {
  const r = ask.reponse || {};
  if (ask.kind === 'choisir') return r.choix === null || r.choix === undefined ? `Aucune ne va${r.remarque ? ` : « ${r.remarque} »` : ''}` : `Tu as choisi « ${ask.items[r.choix]?.titre} »${r.remarque ? ` (« ${r.remarque} »)` : ''}`;
  return r.accepte ? `Tu as accepté${r.remarque ? ` (« ${r.remarque} »)` : ''}` : `Tu as demandé de refaire : « ${r.remarque || ''} »`;
}
