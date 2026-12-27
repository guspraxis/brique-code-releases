// The request box: the text, its images and documents, the saved requests, the model, what the AI may do alone, the plan,
// the microphone. One under the conversation being read, or one per conversation side by side.
import { h, icon, toast } from './ui.js';
import { state, update } from './store.js';
import { micButton, settleDictation } from './voice-ui.js';
import { droitsMenu } from './droits-ui.js';
import { modeleMenu } from './modele-ui.js';
import { filePicker, recall } from './input-help.js';
import { requestsOf } from './chat.js';
import { drawOn } from './draw-on.js';
import { savedRequests } from './saved-requests.js';
import { planAsk } from './plan-list.js';
import { ACCEPT, mention, saveFiles, fromClipboard, acceptDrops } from './attach.js';

// The request being written, with its attachments (already saved in the project's folder): going to another page and back
// keeps it. Key: the project, or the project and the conversation.
const drafts = new Map(); // key -> { text, attached }
const shown = new Set();

// The box of a new agent has a draft of its own.
export const newKey = (projectId) => `${projectId} nouveau`;
// A request that did not leave: back in that box.
export function keepDraft(projectId, text) {
  const had = drafts.get(newKey(projectId));
  drafts.set(newKey(projectId), { text: [text, had?.text].filter(Boolean).join('\n'), attached: had?.attached || [] });
  update({ brouillon: projectId });
}

// From another page (the brain): written in the box of the conversation being read, for the person to finish and send.
export function writeTo(projectId, text) {
  const find = () => {
    const here = [...shown].filter((b) => b.projectId === projectId && b.el.checkVisibility());
    return here.find((b) => b.talk() === state.focusedId) || here[0];
  };
  if (!find()) update({ view: 'workspace', tab: 'swarm' });
  find()?.addText(text);
}

// of(): what modeleMenu asks. talk(): the open conversation it writes to, or null. send(text, how): true once it left;
// how is 'plan' when the steps are asked for, 'comparer' to compare. go: the word on the button. after(): the sending is over, whether it left or not.
// target: under the text.
export function composer({ projectId, key = projectId, of, talk, send, target = null, after = null, go = '', placeholder = 'Écris ta demande' }) {
  const input = h('textarea', { rows: 1, placeholder });
  const sendBtn = h('button', { class: 'btn primary send-btn', title: `${go || 'Envoyer'} (Entrée)`, 'aria-label': go || 'Envoyer', onclick: () => submit() }, icon(go ? 'play' : 'up'), go || null);
  let attached = [];
  const saveDraft = () => {
    if (input.value || attached.length) drafts.set(key, { text: input.value, attached: [...attached] });
    else drafts.delete(key);
  };
  const chips = h('div', { class: 'attach-chips' });
  const picker = h('input', { type: 'file', multiple: true, accept: ACCEPT, style: { display: 'none' } });
  const clipBtn = h('button', { class: 'icon-btn', title: 'Joindre une image ou un document (ou colle-le / glisse-le ici)', onclick: () => picker.click() }, icon('clip'));
  picker.addEventListener('change', async () => { add(await saveFiles(picker.files, projectId)); picker.value = ''; });
  const modele = modeleMenu({ of });
  const saved = savedRequests({ text: () => input.value, onSend: (text) => submit(text), onEdit: addText });
  const planBtn = h('button', { class: 'icon-btn plan-ask', title: 'En faire un plan : l’IA écrit les tâches dans « Tâches », sans rien coder', onclick: () => submit(null, 'plan') }, icon('plan'));

  // What it may do alone: at once for an open conversation, else for the next one.
  let next = 'auto';
  const mine = () => { const s = state.sessions.get(talk()); return s && !s.meta.prete ? s : null; };
  const droits = droitsMenu({ onPick: setDroits });
  const droitsNow = () => mine()?.meta.droits || next;
  const drawDroits = () => droits.show(droitsNow());
  window.brique.agents.nextDroits().then((value) => { next = value; drawDroits(); }, () => {});
  async function setDroits(value) {
    try {
      if (mine()) await window.brique.agents.changeDroits(mine().id, value); else { next = await window.brique.agents.nextDroits(value); drawDroits(); }
    } catch (err) { toast(err.message, 'error'); }
  }

  const files = filePicker(input, projectId, (file) => {
    // Its name stays in the text: past ten files, that is enough.
    if (attached.length < 10 && !attached.some((f) => f.file === file)) add([{ kind: 'reference', name: file, file }]);
  });
  const before = recall(input, () => requestsOf(talk()), () => { autosize(); saveDraft(); });
  const el = h('div', { class: 'send-bar' }, files.el, input, h('div', { class: 'send-tools' }, clipBtn, saved.el, target, modele.el, droits.el, h('span', { class: 'spacer' }), planBtn, micButton(input, { onSend: () => submit() }), sendBtn), picker);
  acceptDrops(el, add, projectId);

  function add(more) {
    attached = [...attached, ...more].slice(-10);
    drawChips();
    saveDraft();
    input.focus();
  }
  function drawChips() {
    chips.style.display = attached.length ? '' : 'none';
    chips.replaceChildren(...attached.map((f, i) => h('span', { class: 'attach-chip', title: f.file },
      icon(f.kind === 'image' ? 'image' : 'plan'), h('span', {}, f.name),
      f.kind === 'image' ? h('button', { class: 'icon-btn chip-draw', title: 'Entourer quelque chose dessus', onclick: () => drawChip(f) }, icon('pencil')) : null,
      h('button', { class: 'icon-btn', title: 'Retirer', onclick: () => { attached = attached.filter((_, n) => n !== i); drawChips(); saveDraft(); } }, icon('x')))));
  }
  async function drawChip(f) {
    try {
      drawOn(await window.brique.attach.image(projectId, f.file), { projectId, action: 'C’est bon', onDone: (file) => { attached = attached.map((x) => (x === f ? file : x)); drawChips(); saveDraft(); } });
    } catch (err) { toast(err.message, 'error'); }
  }
  function autosize() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(200, input.scrollHeight)}px`;
  }
  function put(text) { input.value = text; saveDraft(); input.focus(); autosize(); }
  function addText(text) { put(input.value.trim() ? `${input.value.trim()}\n${text}` : text); }

  input.addEventListener('paste', async (e) => {
    const list = [...(e.clipboardData?.files || [])];
    if (list.length) {
      e.preventDefault();
      add(await saveFiles(list, projectId));
      return;
    }
    // A screenshot or Explorer files that the page cannot see: ask the system clipboard.
    if (!e.clipboardData?.getData('text')) {
      e.preventDefault();
      const saved = await fromClipboard(projectId);
      if (saved.length) add(saved);
    }
  });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || files.key(e) || before(e)) return;
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
  });
  input.addEventListener('input', () => { autosize(); saveDraft(); });

  // One request per Enter: typing it into the agent takes a moment, a second Enter meanwhile would send it twice.
  let sending = false;
  // ready: a saved request, sent as it is; what is written in the box stays there.
  async function submit(ready = null, how = null) {
    if (sending) return;
    sending = true;
    sendBtn.disabled = true;
    let ok = false;
    let text = '';
    let sent = attached;
    try {
      // A dictation still writing in the box: its end lands first, then the whole request goes.
      if (!ready) await settleDictation(input);
      text = ready || input.value.trim();
      sent = attached;
      if (!text && !attached.length) { if (how) toast('Écris d’abord ce que tu veux construire.'); input.focus(); return; }
      const said = [text || 'Regarde ce que je t’envoie et dis-moi ce que tu en fais pour le projet.', mention(sent)].filter(Boolean).join(' ');
      // In « Plan », the AI changes no file: it answers with its plan, kept with one click (chat.js).
      ok = await send(how === 'plan' && droitsNow() !== 'plan' ? planAsk(said) : said, how);
    } finally {
      sending = false;
      sendBtn.disabled = false;
    }
    if (!ok) { after?.(); return; }
    // What was typed after Enter (while it was being sent) stays in the box.
    if (!ready && input.value.trim() === text) { input.value = ''; input.style.height = ''; drafts.delete(key); }
    // The files sent leave the box and the saved draft (one added meanwhile stays): else they would go again with the
    // next request.
    const rest = attached.filter((f) => !sent.includes(f));
    if (rest.length !== attached.length) { attached = rest; drawChips(); saveDraft(); }
    after?.();
  }

  // What is written goes to the box that takes this one's place, but not a request on its way.
  function take() {
    if (sending) return null;
    const draft = input.value || attached.length ? { text: input.value, attached } : null;
    input.value = '';
    attached = [];
    drawChips();
    saveDraft();
    return draft;
  }
  function give(draft) {
    if (draft.text) input.value = [input.value.trim(), draft.text].filter(Boolean).join('\n');
    attached = [...attached, ...draft.attached].slice(-10);
    drawChips();
    saveDraft();
    autosize();
  }
  const restore = () => {
    const draft = drafts.get(key);
    if (draft && input.value !== draft.text) { input.value = draft.text; attached = [...draft.attached]; requestAnimationFrame(autosize); }
    drawChips();
  };
  restore();
  drawDroits();
  const box = {
    projectId, el, chips, input, talk, add, put, addText, submit, autosize, restore, take, give, setDroits,
    refresh() { modele.refresh(); drawDroits(); },
    dispose() { shown.delete(box); modele.dispose(); saved.dispose(); },
  };
  shown.add(box);
  return box;
}
