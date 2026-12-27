// The AIs of a project: the conversation of one, or their real terminals side by side, and the request bar.
import { teamLine } from './equipe-ui.js';
import { h, icon, clear, toast, timeAgo, modal, whenIs } from './ui.js';
import { state, subscribe, liveSessions, spare, projectSessions, agentInfo, update, onGameLeft, vue, setVue } from './store.js';
import { mount, focusTerm, onTrustChange, answerTrust, hasTrustPrompt, refit, scrollTerm, setBig, otherSize, onSizesChange, claimTerm } from './xterms.js';
import { startFirstAgent, stopAgent, restartAgent, askAgent, askAll, preferredAgent, pendingCount, pausedSession, dropPausedSession, resumeAgents } from './agents.js';
import { micButton, settleDictation } from './voice-ui.js';
import { copyText, toDecide } from './changes.js';
import { droitsMenu } from './droits-ui.js';
import { modeleMenu } from './modele-ui.js';
import { paneMenu, showTokens } from './pane-menu.js';
import { chatView, readable, requestsOf } from './chat.js';
import { filePicker, recall } from './input-help.js';
import { regardView } from './regard.js';
import { planAsk } from './plan-list.js';
import { askCompare, compareLine } from './compare.js';
import { savedRequests } from './saved-requests.js';
import { lieuIcon, lieuText } from './lieu-ui.js';
import { askLine } from './asks-ui.js';
import { drawOn } from './draw-on.js';
import { ACCEPT, mention, saveFiles, fromClipboard, acceptDrops } from './attach.js';

const STATUS_TEXT = {
  starting: ['yellow pulse', 'Démarre…'],
  busy: ['orange pulse', 'Travaille…'],
  ready: ['green', 'Prêt'],
  exited: ['red', 'Arrêté'],
};
// The agent's CLI asks the person something (a permission) in its pane: it waits for their answer (main terminals.js).
const ASKING_TEXT = ['yellow pulse', 'Attend ta réponse'];

// The request being written for each game, with its attachments (already saved in the game folder): going to another
// tab and back keeps it.
const drafts = new Map(); // project id -> { text, attached }
// A request that did not leave: back in the box.
export function keepDraft(projectId, text) {
  drafts.set(projectId, { text, attached: [] });
  update({ nouvelle: state.nouvelle, tab: state.tab, brouillon: projectId });
}

const ALL = '__tous';
const COMPARE = '__comparer';

export function renderSwarm(root) {
  const projectId = state.project?.id;
  const panes = h('div', { class: 'panes' });
  const emptyBox = h('div', { class: 'swarm-empty' });
  const target = h('select', { title: 'L’IA qui reçoit la demande' });
  const input = h('textarea', { rows: 1, placeholder: 'Écris ta demande' });
  const sendBtn = h('button', { class: 'btn primary send-btn', title: 'Envoyer (Entrée)', 'aria-label': 'Envoyer', onclick: () => submit() }, icon('up'));
  // Images and documents for the request: pasted (Ctrl+V), dropped, or picked with the paperclip.
  let attached = [];
  const saveDraft = () => {
    if (input.value || attached.length) drafts.set(projectId, { text: input.value, attached: [...attached] });
    else drafts.delete(projectId);
  };
  // Picking an agent makes it the focused one: re-renders (an agent going busy or ready) keep the choice.
  target.addEventListener('change', () => {
    modele.refresh();
    drawOffer();
    if (target.value === COMPARE) { input.focus(); return; }
    if (state.nouvelle) { input.focus(); return; }
    if (spare()) { startFirstAgent(target.value); return; }
    if (target.value !== ALL && state.sessions.has(target.value) && target.value !== state.focusedId) update({ focusedId: target.value });
  });
  const chips = h('div', { class: 'attach-chips' });
  const picker = h('input', { type: 'file', multiple: true, accept: ACCEPT, style: { display: 'none' } });
  const clipBtn = h('button', { class: 'icon-btn', title: 'Joindre une image ou un document (ou colle-le / glisse-le ici)', onclick: () => picker.click() }, icon('clip'));
  picker.addEventListener('change', async () => { add(await saveFiles(picker.files)); picker.value = ''; });
  const saved = savedRequests({
    text: () => input.value,
    onSend: (text) => submit(text),
    onEdit: (text) => { input.value = input.value.trim() ? `${input.value.trim()}\n${text}` : text; saveDraft(); autosize(); input.focus(); },
  });
  // The model and the effort, beside the AI they are for: the one that gets the request.
  const modele = modeleMenu({ of: () => (state.sessions.has(target.value) ? { session: state.sessions.get(target.value) } : { agentId: [ALL, COMPARE].includes(target.value) ? null : target.value }) });
  // What it may do alone: at once for the conversation being read, else for the next one.
  let droitsOf = null;
  const droits = droitsMenu({ onPick: (value) => setDroits(droitsOf, value) });
  let nextDroits = 'auto';
  window.brique.agents.nextDroits().then((value) => { nextDroits = value; if (!droitsOf) droits.show(value); }, () => {});
  async function setDroits(id, value) {
    try {
      if (id) await window.brique.agents.changeDroits(id, value); else { nextDroits = await window.brique.agents.nextDroits(value); droits.show(value); }
    } catch (err) { toast(err.message, 'error'); }
  }
  const files = filePicker(input, projectId, (file) => {
    // Its name stays in the text: past ten files, that is enough.
    if (attached.length < 10 && !attached.some((f) => f.file === file)) add([{ kind: 'reference', name: file, file }]);
  });
  const before = recall(input, () => requestsOf(state.nouvelle ? null : state.focusedId), () => { autosize(); saveDraft(); });
  const planBtn = h('button', { class: 'icon-btn plan-ask', title: 'En faire un plan : l’IA écrit les étapes dans « Plan », sans rien coder', onclick: () => submit(null, true) }, icon('plan'));
  const sendBar = h('div', { class: 'send-bar' }, files.el, input, h('div', { class: 'send-tools' }, clipBtn, saved.el, target, modele.el, droits.el, h('span', { class: 'spacer' }), planBtn, micButton(input, { onSend: () => submit() }), sendBtn), picker);
  const chat = chatView({
    onPlan: async () => { const s = state.sessions.get(droitsOf); if (!s) return; await setDroits(s.id, 'auto'); await askAgent('Fais ce plan.', { sessionId: s.id }); },
    onKeepPlan: async () => { const s = state.sessions.get(droitsOf); if (!s) return; await setDroits(s.id, 'auto'); await askAgent(planAsk('le plan que tu viens de proposer'), { sessionId: s.id }); },
    onTerminal: () => setVue('terminal'),
    onAgain: (text) => { input.value = text; saveDraft(); input.focus(); autosize(); },
    onTakenBack: (text) => { input.value = input.value.trim() ? `${text}\n${input.value}` : text; saveDraft(); input.focus(); autosize(); },
    onFix: () => { if (!input.value.trim()) input.value = 'À corriger : '; input.focus(); autosize(); },
  });
  const compared = compareLine();
  const team = teamLine();
  const asked = askLine(projectId);
  // Another AI already works in the project: the new one can have its own copy.
  const copyBox = h('input', { type: 'checkbox' });
  const copySays = h('small', {});
  const copyOffer = h('label', { class: 'switch copy-offer', hidden: true }, copyBox, h('span', {}, 'La faire travailler dans sa copie ?', copySays));
  let always = false; // « Je valide chaque travail »: each one has its copy already
  window.brique.espaces?.settings({}).then((s) => { always = s.valider; }, () => {});
  function drawOffer() {
    const others = state.nouvelle && !always && window.brique.espaces ? liveSessions().filter((s) => !s.meta.prete && !s.meta.espace && !s.meta.teamName) : [];
    copyOffer.hidden = !others.length || target.value === COMPARE;
    if (copyOffer.hidden) { copyBox.checked = false; return; }
    copySays.textContent = `${agentInfo(others[0].meta.agentId).name} est déjà dans ce projet. Dans sa copie, la nouvelle ne le gêne pas : Brique teste son travail, puis l’ajoute.`;
  }
  const chatHead = h('div', { class: 'chat-head', style: { display: 'none' } });
  const swarm = h('div', { class: 'swarm' }, panes, chatHead, chat.el, emptyBox, h('div', { class: 'composer-zone' }, compared.el, team.el, asked.el, copyOffer, chips, sendBar));
  acceptDrops(sendBar, add);
  acceptDrops(emptyBox, add);

  function add(files) {
    attached = [...attached, ...files].slice(-10);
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
      drawOn(await window.brique.attach.image(projectId, f.file), { action: 'C’est bon', onDone: (file) => { attached = attached.map((x) => (x === f ? file : x)); drawChips(); saveDraft(); } });
    } catch (err) { toast(err.message, 'error'); }
  }
  const autosize = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(200, input.scrollHeight)}px`;
  };
  const draft = drafts.get(projectId);
  if (draft) { input.value = draft.text; attached = [...draft.attached]; }
  drawChips();

  input.addEventListener('paste', async (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.length) {
      e.preventDefault();
      add(await saveFiles(files));
      return;
    }
    // A screenshot or Explorer files that the page cannot see: ask the system clipboard.
    if (!e.clipboardData?.getData('text')) {
      e.preventDefault();
      const saved = await fromClipboard();
      if (saved.length) add(saved);
    }
  });
  const regard = regardView();
  clear(root).append(swarm, regard.el);

  input.addEventListener('keydown', (e) => {
    if (e.isComposing || files.key(e) || before(e)) return;
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
  });
  input.addEventListener('input', () => { autosize(); saveDraft(); });
  if (draft) requestAnimationFrame(autosize);

  // One request per Enter: typing it into the agent takes a moment, a second Enter meanwhile would send it twice.
  let sending = false;
  // ready: a saved request, sent as it is; what is written in the box stays there.
  async function submit(ready = null, asPlan = false) {
    if (sending) return;
    sending = true;
    sendBtn.disabled = true;
    let ok = false;
    let text = '';
    let sent = attached;
    try {
      // A dictation still writing in the box: its end lands first, then the whole request goes (it was cut before).
      if (!ready) await settleDictation(input);
      text = ready || input.value.trim();
      sent = attached;
      if (!text && !attached.length) { if (asPlan) { toast('Écris d’abord ce que tu veux construire.'); input.focus(); } return; }
      const said = [text || 'Regarde ce que je t’envoie et dis-moi ce que tu en fais pour le projet.', mention(sent)].filter(Boolean).join(' ');
      // In « Plan », the AI changes no file: it answers with its plan, kept with one click (chat.js).
      const request = asPlan && (state.sessions.get(target.value)?.meta.droits || nextDroits) !== 'plan' ? planAsk(said) : said;
      ok = asPlan && [COMPARE, ALL].includes(target.value) ? await askAgent(request) : target.value === COMPARE ? await askCompare(request) : target.value === ALL ? await askAll(request) : await askAgent(request, state.sessions.has(target.value) ? { sessionId: target.value } : { agentId: target.value, fresh: state.nouvelle, copie: copyBox.checked });
    } finally {
      sending = false;
      sendBtn.disabled = false;
    }
    if (!ok) return;
    // What was typed after Enter (while it was being sent) stays in the box.
    if (!ready && input.value.trim() === text) { input.value = ''; input.style.height = ''; drafts.delete(projectId); }
    // The files sent leave the box and the saved draft (one added meanwhile stays): else they would go again with the
    // next request.
    const left = attached.filter((f) => !sent.includes(f));
    if (left.length !== attached.length) { attached = left; drawChips(); saveDraft(); }
  }

  const paneEls = new Map();
  let autoBig = false;

  // One agent big (button on its head, double-click on the head, Échap to come back). With several agents, the
  // arrows, the dots and a finger swipe go from one to the next.
  function maximize(id) {
    update({ maximizedId: id, focusedId: id || state.focusedId });
    if (id) setTimeout(() => focusTerm(id), 60);
  }
  function step(delta) {
    const list = projectSessions();
    if (list.length < 2) return;
    const i = Math.max(0, list.findIndex((x) => x.id === (state.maximizedId || state.focusedId)));
    const next = list[(i + delta + list.length) % list.length];
    if (state.maximizedId) maximize(next.id);
    else update({ focusedId: next.id });
  }
  const onKey = (e) => {
    if (e.key === 'Escape' && state.maximizedId && !e.target.closest?.('.xterm')) maximize(null);
  };
  document.addEventListener('keydown', onKey);

  // Finger on a pane: sideways = next / previous agent, up and down = scroll the terminal.
  function touchable(el, id) {
    let start = null;
    let lastY = 0;
    el.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) { start = null; return; }
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), axis: null };
      lastY = start.y;
    }, { passive: true });
    el.addEventListener('touchmove', (e) => {
      if (!start) return;
      const t = e.touches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      if (!start.axis && Math.hypot(dx, dy) > 12) start.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (start.axis === 'y' && e.target.closest('.pane-body')) {
        const lines = Math.trunc((lastY - t.clientY) / 18);
        if (lines) { scrollTerm(id, lines); lastY -= lines * 18; }
        e.preventDefault();
      }
    }, { passive: false });
    el.addEventListener('touchend', (e) => {
      if (!start) return;
      const dx = e.changedTouches[0].clientX - start.x;
      if (start.axis === 'x' && Math.abs(dx) > 70 && Date.now() - start.t < 800) step(dx < 0 ? 1 : -1);
      start = null;
    });
  }

  // Each CLI's own command for a fresh conversation (same terminal, same game files).
  const NEW_CHAT = { claude: '/clear', codex: '/new', gemini: '/clear', agy: '/clear', opencode: '/new' };
  async function newConversation(session) {
    const command = NEW_CHAT[session.meta.agentId];
    if (!command) return;
    if (session.status === 'busy') { toast('Attends que l’IA ait fini ta demande.', 'error'); return; }
    try {
      await window.brique.term.send(session.id, command);
      toast('Nouvelle conversation : l’IA repart légère (le projet, le plan et la mémoire restent).', 'ok');
    } catch (err) { toast(err.message, 'error'); }
  }

  // An agent at its subscription's limit: it goes on by itself, or another AI takes its task now.
  async function renderLimit(session, bar) {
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

  function paneFor(session) {
    let entry = paneEls.get(session.id);
    if (entry) return entry;
    const info = agentInfo(session.meta.agentId);
    const stateEl = h('span', { class: 'state' });
    const roleEl = h('span', { class: 'role' }, 'IA générale');
    // Helper started by the chief for a team request: its team name ("interface", "map"...).
    const teamEl = h('span', { class: 'team', title: 'Aide lancée par l’IA générale' });
    const copyEl = h('button', { class: 'copy', style: { display: 'none' }, onclick: () => seeCopy(session) });
    const tokensEl = h('span', { class: 'tokens', style: { display: 'none' } });
    const menu = paneMenu(session, { newConversation, restart: restartAgent });
    const body = h('div', { class: 'pane-body' });
    const trustBar = h('div', { class: 'pane-exit trust-bar', style: { display: 'none' } },
      h('span', {}, 'L’IA demande si elle peut travailler dans le dossier de ton projet.'),
      h('button', { class: 'btn primary small', onclick: () => { answerTrust(session.id, session.meta.agentId); focusTerm(session.id); } }, icon('check'), 'Oui, je fais confiance'));
    const limitBar = h('div', { class: 'pane-exit limit-bar', style: { display: 'none' } });
    const exitBar = h('div', { class: 'pane-exit exit-bar', style: { display: 'none' } },
      h('span', {}, 'Cette IA s’est arrêtée.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn small', onclick: () => restartAgent(session.id) }, icon('restart'), 'Relancer'),
        h('button', { class: 'btn subtle small', onclick: () => stopAgent(session.id) }, 'Fermer')));
    const sizeBtn = h('button', { class: 'icon-btn pane-size', onclick: () => maximize(state.maximizedId === session.id ? null : session.id) });
    // The agent has the size of another screen (PC window or tablet) where the person used it last: its text may be
    // cut badly here; one tap gives it this screen's size.
    const otherSizeBtn = h('button', {
      class: 'btn subtle small pane-other-size', style: { display: 'none' },
      title: 'L’IA est à la taille de l’autre écran (PC ou tablette) : son texte peut être mal coupé ici. Un clic l’adapte à cet écran.',
      // No keyboard popping up on a tablet: the person wanted to read, maybe not to type.
      onclick: () => { claimTerm(session.id); if (!window.brique.web) focusTerm(session.id); },
    }, '↔ Adapter à cet écran');
    const prevBtn = h('button', { class: 'icon-btn pane-nav', title: 'Agent précédent (ou glisse vers la droite)', onclick: () => step(-1) }, '‹');
    const nextBtn = h('button', { class: 'icon-btn pane-nav', title: 'Agent suivant (ou glisse vers la gauche)', onclick: () => step(1) }, '›');
    const dots = h('span', { class: 'pane-dots' });
    const el = h('section', {
      class: 'pane',
      'data-id': session.id,
      style: { '--agent': info.color },
      onmousedown: () => { if (state.focusedId !== session.id) update({ focusedId: session.id }); },
    },
      h('div', { class: 'pane-head', ondblclick: (e) => { if (!e.target.closest('button')) maximize(state.maximizedId === session.id ? null : session.id); } },
        prevBtn,
        h('span', { class: 'mark' }), h('span', { class: 'name' }, info.name, h('small', {}, `#${session.meta.number}`)),
        roleEl,
        teamEl,
        copyEl,
        tokensEl,
        stateEl,
        otherSizeBtn,
        dots,
        nextBtn,
        sizeBtn,
        menu.button,
        h('button', { class: 'icon-btn', title: 'Arrêter cette IA', onclick: () => stopAgent(session.id) }, icon('x'))),
      menu.el, trustBar, limitBar, exitBar, body);
    el.style.setProperty('--agent', info.color);
    const offTrust = onTrustChange(session.id, (on) => { trustBar.style.display = on ? 'flex' : 'none'; });
    trustBar.style.display = hasTrustPrompt(session.id) ? 'flex' : 'none';
    touchable(el, session.id);
    entry = { el, stateEl, roleEl, teamEl, copyEl, tokensEl, body, exitBar, limitBar, mounted: false, offTrust, sizeBtn, prevBtn, nextBtn, dots, otherSizeBtn };
    paneEls.set(session.id, entry);
    return entry;
  }

  function render() {
    const sessions = projectSessions();
    for (const [id, entry] of paneEls) {
      if (!state.sessions.has(id)) { entry.offTrust(); entry.el.remove(); paneEls.delete(id); }
    }
    // The page of a new conversation covers the open ones, which go on.
    const n = state.nouvelle ? 0 : sessions.length;
    if (state.maximizedId && !sessions.some((s) => s.id === state.maximizedId)) state.maximizedId = null;
    // Tablet or phone: several terminals side by side are unreadable; start with one big, swipe for the others.
    if (vue() === 'terminal' && window.brique.web && window.innerWidth < 1100 && n > 1 && !state.maximizedId && !autoBig) {
      autoBig = true;
      state.maximizedId = sessions.some((s) => s.id === state.focusedId) ? state.focusedId : sessions[0].id;
    }
    // « Conversation »: the AI being looked at, alone. One whose conversation cannot be read shows its terminal.
    const talking = vue() === 'conversation' && n ? sessions.find((s) => s.id === state.focusedId) || sessions[0] : null;
    const reading = talking && readable(talking);
    chat.el.style.display = chatHead.style.display = reading ? '' : 'none';
    if (reading) renderHead(talking);
    // Terminals side by side: the one in use.
    const mine = n ? talking || sessions.find((s) => s.id === state.focusedId) || sessions[0] : null;
    droitsOf = mine && !mine.meta.prete ? mine.id : null;
    team.show(mine);
    droits.show(droitsOf ? mine.meta.droits : nextDroits);
    swarm.classList.toggle('talking', Boolean(reading));
    swarm.classList.toggle('alone', !n);
    if (reading) chat.show(talking); else chat.hide();
    regard.show(n ? (talking || sessions.find((s) => s.id === state.focusedId) || sessions[0]).id : null);
    const big = talking ? talking.id : state.maximizedId;
    panes.style.display = n && !reading ? '' : 'none';
    emptyBox.style.display = n ? 'none' : '';
    panes.classList.toggle('one-big', Boolean(big));
    root.classList.toggle('pane-big', Boolean(big));
    panes.style.gridTemplateColumns = big ? '1fr' : `repeat(${n <= 1 ? 1 : n <= 4 ? 2 : 3}, minmax(0, 1fr))`;
    sessions.forEach((s, i) => {
      const entry = paneFor(s);
      if (panes.children[i] !== entry.el) panes.insertBefore(entry.el, panes.children[i] || null);
      if (!entry.mounted && !reading && n) { mount(s.id, entry.body); entry.mounted = true; }
      const [dot, label] = statusOf(s);
      entry.stateEl.replaceChildren(h('span', { class: `dot ${dot}` }), label);
      entry.el.classList.toggle('focused', state.focusedId === s.id && n > 1);
      entry.exitBar.style.display = s.status === 'exited' ? 'flex' : 'none';
      renderLimit(s, entry.limitBar);
      entry.roleEl.style.display = s.meta.role === 'main' ? '' : 'none';
      entry.teamEl.textContent = s.meta.teamName ? `aide · ${s.meta.teamName}` : '';
      entry.teamEl.style.display = s.meta.teamName && s.meta.role !== 'main' ? '' : 'none';
      showTokens(entry.tokensEl, s.meta.tokens);
      showCopy(entry.copyEl, s);
      const isBig = big === s.id;
      setBig(s.id, isBig);
      entry.el.style.display = big && !isBig ? 'none' : '';
      entry.sizeBtn.style.display = talking ? 'none' : '';
      entry.sizeBtn.replaceChildren(icon(isBig ? 'shrink' : 'expand'));
      entry.sizeBtn.title = isBig ? 'Réduire (Échap) : revoir toutes les IA' : 'Agrandir cette IA (double-clic sur sa barre)';
      for (const b of [entry.prevBtn, entry.nextBtn]) b.style.display = isBig && n > 1 && !talking ? '' : 'none';
      entry.dots.style.display = isBig && n > 1 && !talking ? '' : 'none';
      if (isBig && n > 1) entry.dots.replaceChildren(...sessions.map((x) => h('span', { class: `pane-dot${x.id === s.id ? ' on' : ''}`, style: { '--agent': agentInfo(x.meta.agentId).color } })));
    });
    // Terminals take their new size once the layout changed.
    if (!reading && n) requestAnimationFrame(() => { sessions.forEach((s) => refit(s.id)); renderSizes(); });
    if (!n) renderEmpty(emptyBox, () => ({ copie: copyBox.checked }));
    renderTargets();
    drawOffer();
  }

  // Above a conversation: which AI, its state, and what can be done with it.
  let head = null;
  function renderHead(s) {
    if (head?.id !== s.id) {
      const info = agentInfo(s.meta.agentId);
      const menu = paneMenu(s, { newConversation, restart: restartAgent });
      head = {
        id: s.id, dot: h('span'), says: h('span', { class: 'muted' }), tokens: h('span', { class: 'tokens faint', style: { display: 'none' } }), copy: h('button', { class: 'copy', onclick: () => seeCopy(s) }), limit: h('div', { class: 'limit-bar chat-limit', style: { display: 'none' } }),
        again: h('button', { class: 'btn small', onclick: () => restartAgent(s.id) }, icon('restart'), 'Relancer'),
      };
      chatHead.style.setProperty('--agent', info.color);
      chatHead.replaceChildren(h('div', { class: 'chat-head-line' }, head.dot, h('b', {}, info.name), head.says, head.again, head.copy, h('span', { class: 'spacer' }), head.tokens, menu.button,
        h('button', { class: 'icon-btn', title: 'Fermer cette conversation (elle reste dans la liste à gauche)', onclick: () => stopAgent(s.id) }, icon('x')), menu.el), head.limit);
    }
    const [dot, says] = statusOf(s);
    head.dot.className = `dot ${dot}`;
    head.says.textContent = says;
    head.again.style.display = s.status === 'exited' ? '' : 'none';
    showTokens(head.tokens, s.meta.tokens);
    showCopy(head.copy, s);
    renderLimit(s, head.limit);
  }

  function statusOf(s) {
    const [dot, label] = s.meta.limite && s.status === 'ready' ? ['yellow', 'En pause (limite)'] : s.asking && s.status !== 'exited' ? ASKING_TEXT : STATUS_TEXT[s.status] || STATUS_TEXT.ready;
    const waiting = pendingCount(s.id);
    return [dot, waiting ? `${label} · ${waiting} en attente` : label];
  }

  const inCompare = (s) => s.meta.teamName === 'comparaison';
  const seeCopy = (s) => update({ tab: inCompare(s) ? 'compare' : 'changes' });
  function showCopy(el, s) {
    if (inCompare(s)) { el.style.display = ''; el.textContent = 'Comparaison'; el.title = 'Voir les résultats côte à côte'; return; }
    const copy = state.copies.find((c) => c.id === s.id);
    el.style.display = s.meta.espace ? '' : 'none';
    el.textContent = copy?.status === 'assemble' ? 'Assemble…' : copy && toDecide(copy) ? 'À voir' : 'Sa copie';
    el.classList.toggle('todo', Boolean(copy && toDecide(copy)));
    el.title = copy ? copyText(copy) : 'Travaille dans sa copie du projet';
  }

  function renderSizes() {
    for (const [id, entry] of paneEls) entry.otherSizeBtn.style.display = state.sessions.get(id)?.status !== 'exited' && otherSize(id) ? '' : 'none';
  }

  let targetsKey = '';
  function renderTargets() {
    const live = state.nouvelle ? [] : liveSessions();
    const fresh = live.length ? spare() : null;
    const options = live.length && !fresh ? live.map((s) => [s.id, live.length > 1 ? `${s.meta.name} #${s.meta.number}` : s.meta.name]) : state.catalog.filter((a) => a.installed).map((a) => [a.id, a.name]);
    // « Envoyer à tous »: the same request to every agent of the game (a rule for all, « arrêtez », « relisez le plan »).
    if (live.length > 1) options.push([ALL, `Toutes les IA (${live.length})`]);
    if (state.catalog.filter((a) => a.installed).length > 1) options.push([COMPARE, 'Comparer deux IA…']);
    const key = JSON.stringify(options);
    // Rebuilt only when the agents change: an open list must not close under the finger at each status change.
    if (key !== targetsKey) {
      targetsKey = key;
      const previous = target.value;
      target.replaceChildren(...options.map(([value, label]) => h('option', { value }, label)));
      target.value = previous;
    }
    pickTarget(live, fresh);
    modele.refresh();
  }
  function pickTarget(live, fresh) {
    if (target.value === COMPARE) return;
    if (fresh) { target.value = fresh.meta.agentId; return; }
    if (!live.length) { if (!target.value) target.value = preferredAgent() || ''; return; }
    const wanted = target.value === ALL && live.length > 1 ? ALL : live.some((s) => s.id === state.focusedId) ? state.focusedId : target.value;
    if (target.value !== wanted) target.value = wanted;
    if (!target.value && live[0]) target.value = live[0].id;
  }

  render();
  const off = subscribe((_s, changes) => {
    if (changes.brouillon === projectId && !input.value) { input.value = drafts.get(projectId)?.text || ''; autosize(); }
    // project: its agents' records changed (« Pause », « Supprimer ») — the empty screen shows the paused session.
    if ('sessions' in changes || 'focusedId' in changes || 'catalog' in changes || 'maximizedId' in changes || 'project' in changes || 'copies' in changes || 'vue' in changes || 'nouvelle' in changes) render();
  });
  const onResize = () => projectSessions().forEach((s) => refit(s.id));
  window.addEventListener('resize', onResize);
  const offSizes = onSizesChange(renderSizes);
  return () => {
    off(); offSizes(); modele.dispose(); compared.dispose(); team.dispose(); asked.dispose(); saved.dispose(); chat.dispose(); regard.dispose(); window.removeEventListener('resize', onResize); document.removeEventListener('keydown', onKey);
    for (const entry of paneEls.values()) entry.offTrust();
  };
}

function renderEmpty(box, options) {
  const installed = state.catalog.filter((a) => a.installed);
  // « Pause » of last time: the whole team comes back with its conversations.
  const paused = !state.nouvelle && pausedSession();
  if (paused) {
    clear(box).append(h('div', { class: 'box paused-session' },
      h('h2', {}, 'Session en pause trouvée'),
      h('p', { class: 'muted' }, `${paused.count} IA en pause ${timeAgo(paused.at)}. Chacune reprend sa conversation là où elle s’était arrêtée.`),
      h('div', { class: 'row', style: { gap: '8px', justifyContent: 'center', marginTop: '14px' } },
        h('button', { class: 'btn primary', onclick: () => resumeAgents() }, icon('play'), 'Reprendre la session'),
        h('button', { class: 'btn subtle', onclick: () => confirmDrop(paused) }, 'Supprimer'))));
    return;
  }
  clear(box).append(h('div', { class: 'box' },
    h('h2', {}, 'Que veux-tu faire ?'),
    h('p', { class: 'muted swarm-place' }, icon(lieuIcon(state.project)), h('span', {}, lieuText(state.project)), h('button', { class: 'btn subtle small', title: 'Un nouveau dossier, un dossier du PC ou un dépôt GitHub', onclick: () => update({ view: 'home' }) }, 'Changer')),
    installed.length
      ? h('div', { class: 'agent-picks' }, installed.map((a) => h('button', {
        class: 'agent-pick', style: { '--agent': a.color }, onclick: () => startFirstAgent(a.id, options()),
      }, h('span', { class: 'mark' }), h('span', {}, h('b', {}, a.name), h('small', {}, a.plan)))))
      : h('div', { style: { marginTop: '20px' } },
        h('p', { class: 'muted' }, 'Aucune IA n’est installée sur ce PC.'),
        h('button', { class: 'btn primary', onclick: () => update({ view: 'accounts', branche: 'ia' }) }, icon('plug'), 'Connecter mon IA')),
    !state.nouvelle && state.project?.agents?.length
      ? h('div', { style: { marginTop: '16px' } }, h('button', { class: 'btn subtle', onclick: () => resumeAgents() }, icon('history'), 'Reprendre là où j’en étais'))
      : null));
}

// « Supprimer », right next to « Reprendre la session »: asked first, the paused team cannot come back after.
function confirmDrop(paused) {
  const pid = state.project?.id;
  if (!pid) return;
  let leave = () => {};
  const many = paused.count > 1;
  const m = modal({
    title: 'Supprimer la session en pause ?',
    body: [
      h('p', { style: { margin: 0 } }, many
        ? `Les ${paused.count} IA en pause ne reprendront plus leur conversation : tes prochaines IA commencent une conversation neuve.`
        : 'L’IA en pause ne reprendra plus sa conversation : ta prochaine IA commence une conversation neuve.'),
      h('p', { class: 'faint', style: { margin: '8px 0 0' } }, 'Ton projet, son plan et sa mémoire ne changent pas.'),
    ],
    footer: [
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Annuler'),
      h('button', { class: 'btn danger strong', onclick: () => { m.close(); dropPausedSession(); } }, icon('trash'), 'Supprimer la session'),
    ],
    onClose: () => leave(),
  });
  // Another game opened meanwhile: the window goes, it never drops that game's session.
  leave = onGameLeft(pid, () => m.close());
}

export function focusAfterRender() {
  if (state.focusedId) setTimeout(() => focusTerm(state.focusedId), 50);
}

export { toast };
