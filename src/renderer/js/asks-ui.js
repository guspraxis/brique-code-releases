// What an AI proposes (MCP Brique « presenter », main asks.js): mock-ups to click in, or pictures. Answered with Valider or
// Refaire (what to change, with pictures), or with Choisir between several. Its window opens by itself for the project on
// screen.
import { h, icon, toast, modal, timeAgo } from './ui.js';
import { mention, saveFiles, fromClipboard, acceptDrops } from './attach.js';
import { state, subscribe } from './store.js';

let open = null; // { id, close }

export function initAsks() {
  // « Garde-fou mémoire »: a new agent waits while the PC is short of memory (main ipc/terminals.js roomForAgent).
  window.brique.term?.onMemory?.(({ waiting, freeMb, late }) => {
    if (waiting) toast(`Mémoire presque pleine (${freeMb} Mo libres) : la nouvelle IA attend qu’il y ait de la place. Ferme un programme ou une IA pour l’aider.`, 'error', 12000);
    else if (late) toast('Toujours peu de mémoire : la nouvelle IA démarre quand même, le PC peut ralentir.', 'error', 9000);
    else toast('Assez de mémoire : la nouvelle IA démarre.', 'ok');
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
      // Never over another window, nor over what the person is writing in one; waiting since before: offered only.
      if (known.has(pid) && ask.items.some((it) => it.page || it.image) && !document.querySelector('#modal-root > *')) { showAsk(pid, ask.id); continue; }
      if (!known.has(pid)) continue; // the line above the request bar says it (askLine)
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

// Above the request bar: what still waits for the person's answer, closed by mistake or from another day.
export function askLine(projectId) {
  const el = h('div', { class: 'ask-line', style: { display: 'none' } });
  const draw = async () => {
    const [ask] = (await window.brique.asks.list(projectId, { sansImages: true }).catch(() => [])).filter((a) => a.state === 'attente');
    el.style.display = ask ? '' : 'none';
    el.replaceChildren(...(ask ? [icon('image'), h('span', {}, ask.question), h('button', { class: 'btn small primary', onclick: () => showAsk(projectId, ask.id) }, 'Répondre')] : []));
  };
  const off = window.brique.asks.onUpdate((x) => { if (x.projectId === projectId) draw(); });
  draw();
  return { el, dispose: () => off?.() };
}

// The request in a window, with its pictures large and the answers.
export async function showAsk(projectId, id) {
  if (!projectId) return;
  let ask;
  try { ask = (await window.brique.asks.list(projectId, { id })).find((a) => a.id === id); } catch (err) { toast(err.message, 'error'); return; }
  if (!ask) { toast('Cette demande n’existe plus.', 'error'); return; }
  open?.close();
  const answered = ask.state === 'repondu';
  const choosing = ask.kind === 'choisir';
  const visual = ask.items.some((it) => it.page || it.picture);

  // What to change, in words and with pictures.
  let files = [];
  const note = h('textarea', { class: 'input ask-note', rows: 3, placeholder: 'Dis ce que tu veux. Tu peux coller des images.' });
  const chips = h('div', { class: 'attach-chips' });
  const add = (more) => {
    files = [...files, ...more].slice(-10);
    chips.replaceChildren(...files.map((f) => h('span', { class: 'attach-chip', title: f.file }, icon(f.kind === 'image' ? 'image' : 'plan'), h('span', {}, f.name),
      h('button', { class: 'icon-btn', title: 'Retirer', onclick: () => { files = files.filter((x) => x !== f); add([]); } }, icon('x')))));
  };
  note.addEventListener('paste', async (e) => {
    const pasted = [...(e.clipboardData?.files || [])];
    if (!pasted.length && e.clipboardData?.getData('text')) return;
    e.preventDefault();
    add(pasted.length ? await saveFiles(pasted) : await fromClipboard());
  });
  const picker = h('input', { type: 'file', multiple: true, accept: 'image/*', style: { display: 'none' }, onchange: async () => { add(await saveFiles(picker.files)); picker.value = ''; } });
  const redo = h('div', { class: 'ask-redo', hidden: true }, note, chips, h('div', { class: 'row' },
    h('button', { class: 'btn subtle small', onclick: () => picker.click() }, icon('image'), 'Ajouter une image'), picker, h('div', { class: 'spacer' }),
    h('button', { class: 'btn primary ask-send', onclick: () => { if (!note.value.trim() && !files.length) { note.focus(); return; } send(choosing ? { choix: null } : { accepte: false }); } }, icon('send'), 'Envoyer')));
  acceptDrops(redo, add);
  const askRedo = () => { redo.hidden = !redo.hidden; choose.hidden = !redo.hidden; if (!redo.hidden) { redo.scrollIntoView({ block: 'nearest' }); note.focus(); } };

  // One answer per click: the buttons wait while it goes.
  const send = async (answer) => {
    if (open?.sending) return;
    if (open) open.sending = true;
    const buttons = [...m.box.querySelectorAll('button')];
    for (const b of buttons) b.disabled = true;
    try {
      const remarque = redo.hidden ? '' : [note.value.trim(), mention(files)].filter(Boolean).join(' ');
      const r = await window.brique.asks.answer(projectId, id, { ...answer, remarque });
      m.close();
      toast(r?.delivered || r?.told ? 'Réponse envoyée à l’IA.' : 'Réponse gardée : ton IA la lira à sa prochaine question.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
      for (const b of buttons) b.disabled = false;
    } finally { if (open) open.sending = false; }
  };

  // One proposal at a time, as large as the window allows.
  let shown = Math.max(0, answered ? ask.reponse?.choix ?? 0 : 0);
  let phone = false;
  const stage = h('div', { class: 'ask-stage' });
  const tabs = h('div', { class: 'ask-tabs', role: 'tablist' });
  const choose = h('button', { class: 'btn primary ask-yes', onclick: () => send(choosing ? { choix: shown } : { accepte: true }) });
  const pictureOf = (it) => {
    if (it.url && !window.brique.web) return h('iframe', { class: phone ? 'phone' : '', title: it.titre, src: it.url, sandbox: 'allow-scripts' });
    if (it.picture) return h('img', { src: it.picture, alt: it.titre });
    return h('p', { class: 'muted' }, it.page ? 'Ouvre Brique sur le PC pour essayer cette maquette.' : it.detail || '');
  };
  function draw() {
    const it = ask.items[shown];
    if (!it) return;
    stage.replaceChildren(pictureOf(it), it.detail && (it.url || it.picture) ? h('p', { class: 'faint' }, it.detail) : '');
    tabs.replaceChildren(...(ask.items.length > 1 ? ask.items.map((x, i) => h('button', { class: `subtab${i === shown ? ' on' : ''}`, role: 'tab', 'aria-selected': String(i === shown), onclick: () => { shown = i; draw(); } }, x.titre)) : []),
      h('span', { class: 'spacer' }),
      ...(it.url && !window.brique.web ? [['monitor', 'Ordinateur', false], ['phone', 'Téléphone', true]].map(([name, label, on]) => h('button', { class: `subtab${phone === on ? ' on' : ''}`, onclick: () => { phone = on; draw(); } }, icon(name), label)) : []));
    choose.replaceChildren(icon('check'), choosing ? `Choisir « ${it.titre} »` : 'Valider');
  }
  draw();
  if (!ask.items.length) choose.replaceChildren(icon('check'), 'Valider');
  const m = modal({
    title: ask.question,
    body: [
      h('p', { class: 'faint', style: { margin: 0 } }, [ask.agent, timeAgo(ask.createdAt), visual && !answered ? 'rien n’est encore changé dans ton projet' : ''].filter(Boolean).join(' · ')),
      ...(ask.items.length ? [tabs, stage] : []),
      answered ? h('p', { class: 'ask-answered' }, icon('check'), ' ', answeredText(ask)) : redo,
    ],
    footer: answered ? [h('div', { class: 'spacer' }), h('button', { class: 'btn', onclick: () => m.close() }, 'Fermer')]
      : [h('button', { class: 'btn ask-again', onclick: askRedo }, icon('refresh'), choosing ? 'Aucune ne va' : 'Refaire'), h('div', { class: 'spacer' }), choose],
    onClose: () => { if (open?.id === id) open = null; },
  });
  if (visual) m.box.classList.add('ask-visual');
  open = { id, close: m.close };
}

function answeredText(ask) {
  const r = ask.reponse || {};
  if (ask.kind === 'choisir') return r.choix === null || r.choix === undefined ? `Aucune ne va${r.remarque ? ` : « ${r.remarque} »` : ''}` : `Tu as choisi « ${ask.items[r.choix]?.titre} »${r.remarque ? ` (« ${r.remarque} »)` : ''}`;
  return r.accepte ? `Tu as validé${r.remarque ? ` (« ${r.remarque} »)` : ''}` : `Tu as demandé de refaire : « ${r.remarque || ''} »`;
}
