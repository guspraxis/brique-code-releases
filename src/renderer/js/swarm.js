// The AIs of a project: their conversations side by side, one alone, or their real terminals; and the request bar.
import { teamLine, chiefOf } from './equipe-ui.js';
import { h, icon, clear, timeAgo, modal } from './ui.js';
import { state, subscribe, liveSessions, spare, projectSessions, agentInfo, update, onGameLeft, vue, setVue, newTalk } from './store.js';
import { mount, focusTerm, refit, scrollTerm, setBig, otherSize, onSizesChange, claimTerm } from './xterms.js';
import { startFirstAgent, stopAgent, restartAgent, askAgent, askAll, preferredAgent, pausedSession, dropPausedSession, resumeAgents } from './agents.js';
import { paneMenu, showTokens } from './pane-menu.js';
import { readable } from './chat.js';
import { regardView } from './regard.js';
import { askCompare, compareLine } from './compare.js';
import { lieuIcon, lieuText } from './lieu-ui.js';
import { askLine } from './asks-ui.js';
import { acceptDrops } from './attach.js';
import { composer } from './composer.js';
import { statusOf, drawLimit, seeCopy, drawCopy, trustBar, newConversation, talkHead, chatOf, columnsView } from './talk.js';

const ALL = '__tous';
const COMPARE = '__comparer';

export function renderSwarm(root) {
  const projectId = state.project?.id;
  const panes = h('div', { class: 'panes' });
  const emptyBox = h('div', { class: 'swarm-empty' });
  const target = h('select', { title: 'L’IA qui reçoit la demande' });
  // Picking an agent makes it the focused one: re-renders (an agent going busy or ready) keep the choice.
  target.addEventListener('change', () => {
    bar.refresh();
    drawOffer();
    if (target.value === COMPARE || state.nouvelle) { bar.input.focus(); return; }
    if (spare()) { startFirstAgent(target.value); return; }
    if (target.value !== ALL && state.sessions.has(target.value) && target.value !== state.focusedId) update({ focusedId: target.value });
  });
  // The conversation read, alone; among terminals, the one in use.
  let reading = null;
  const bar = composer({
    projectId,
    // The model and the effort, beside the AI they are for: the one that gets the request.
    of: () => (state.sessions.has(target.value) ? { session: state.sessions.get(target.value) } : { agentId: [ALL, COMPARE].includes(target.value) ? null : target.value }),
    talk: () => reading,
    target, after: () => { if (swarm.isConnected) render(); },
    send(text, how) {
      const to = target.value;
      if (how !== 'plan' && to === COMPARE) return askCompare(text);
      if (how !== 'plan' && to === ALL) return askAll(text);
      if ([COMPARE, ALL].includes(to)) return askAgent(text);
      return askAgent(text, state.sessions.has(to) ? { sessionId: to } : { agentId: to, fresh: state.nouvelle, copie: copyBox.checked });
    },
  });
  const chat = chatOf(bar);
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
  const headBox = h('div', { class: 'head-box' });
  const columns = columnsView({
    list: () => projectSessions().filter((s) => !chiefOf(s)),
    onAlone: (s) => { state.focusedId = s.id; setVue('conversation'); },
    onAdd: newTalk,
  });
  const mineBox = h('div', { class: 'composer-mine' }, team.el, copyOffer, bar.chips, bar.el);
  const swarm = h('div', { class: 'swarm' }, panes, headBox, chat.el, columns.el, emptyBox, h('div', { class: 'composer-zone' }, compared.el, asked.el, mineBox));
  acceptDrops(emptyBox, bar.add, projectId);
  const regard = regardView();
  clear(root).append(swarm, regard.el);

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
    const trust = trustBar(session.id, session.meta.agentId);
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
      menu.el, trust.el, limitBar, exitBar, body);
    el.style.setProperty('--agent', info.color);
    touchable(el, session.id);
    entry = { el, stateEl, roleEl, teamEl, copyEl, tokensEl, body, exitBar, limitBar, offTrust: trust.dispose, sizeBtn, prevBtn, nextBtn, dots, otherSizeBtn };
    paneEls.set(session.id, entry);
    return entry;
  }

  let head = null;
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
    const used = n ? sessions.find((s) => s.id === state.focusedId) || sessions[0] : null;
    const side = vue() === 'cote' && n > 0 && sessions.filter((s) => !chiefOf(s)).length > 1;
    // One conversation alone. An AI whose conversation cannot be read shows its terminal.
    const alone = !side && vue() !== 'terminal' ? used : null;
    const talking = alone && readable(alone) ? alone : null;
    reading = used?.id || null;
    chat.el.style.display = headBox.style.display = talking ? '' : 'none';
    if (talking) {
      if (head?.id !== talking.id) { head = talkHead(talking); headBox.replaceChildren(head.el); }
      head.draw(talking);
      chat.show(talking);
    } else chat.hide();
    columns.el.style.display = side ? '' : 'none';
    if (side) {
      columns.draw();
      const draft = bar.take();
      if (draft) columns.box(used.id)?.give(draft);
    } else {
      const draft = n && columns.box(used.id)?.take();
      columns.dispose();
      if (draft) bar.give(draft);
    }
    mineBox.style.display = side ? 'none' : '';
    team.show(used);
    swarm.classList.toggle('talking', Boolean(talking));
    swarm.classList.toggle('side', side);
    swarm.classList.toggle('alone', !n);
    regard.show(used?.id || null);
    const terminals = n && !talking && !side;
    const big = alone ? alone.id : state.maximizedId;
    panes.style.display = terminals ? '' : 'none';
    emptyBox.style.display = n ? 'none' : '';
    panes.classList.toggle('one-big', Boolean(big));
    root.classList.toggle('pane-big', Boolean(big) && !side);
    if (terminals) {
      panes.style.gridTemplateColumns = big ? '1fr' : `repeat(${n <= 1 ? 1 : n <= 4 ? 2 : 3}, minmax(0, 1fr))`;
      sessions.forEach((s, i) => drawPane(s, i, { sessions, big, alone }));
      // Terminals take their new size once the layout changed.
      requestAnimationFrame(() => { sessions.forEach((s) => refit(s.id)); renderSizes(); });
    }
    if (!n) renderEmpty(emptyBox, () => ({ copie: copyBox.checked }));
    renderTargets();
    drawOffer();
  }

  function drawPane(s, i, { sessions, big, alone }) {
    const n = sessions.length;
    const entry = paneFor(s);
    if (panes.children[i] !== entry.el) panes.insertBefore(entry.el, panes.children[i] || null);
    if (!entry.body.firstChild) mount(s.id, entry.body);
    const [dot, label] = statusOf(s);
    entry.stateEl.replaceChildren(h('span', { class: `dot ${dot}` }), label);
    entry.el.classList.toggle('focused', state.focusedId === s.id && n > 1);
    entry.exitBar.style.display = s.status === 'exited' ? 'flex' : 'none';
    drawLimit(s, entry.limitBar);
    entry.roleEl.style.display = s.meta.role === 'main' ? '' : 'none';
    entry.teamEl.textContent = s.meta.teamName ? `aide · ${s.meta.teamName}` : '';
    entry.teamEl.style.display = s.meta.teamName && s.meta.role !== 'main' ? '' : 'none';
    showTokens(entry.tokensEl, s.meta.tokens);
    drawCopy(entry.copyEl, s);
    const isBig = big === s.id;
    setBig(s.id, isBig);
    entry.el.style.display = big && !isBig ? 'none' : '';
    entry.sizeBtn.style.display = alone ? 'none' : '';
    entry.sizeBtn.replaceChildren(icon(isBig ? 'shrink' : 'expand'));
    entry.sizeBtn.title = isBig ? 'Réduire (Échap) : revoir toutes les IA' : 'Agrandir cette IA (double-clic sur sa barre)';
    const swipe = isBig && n > 1 && !alone;
    for (const el of [entry.prevBtn, entry.nextBtn, entry.dots]) el.style.display = swipe ? '' : 'none';
    if (swipe) entry.dots.replaceChildren(...sessions.map((x) => h('span', { class: `pane-dot${x.id === s.id ? ' on' : ''}`, style: { '--agent': agentInfo(x.meta.agentId).color } })));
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
    bar.refresh();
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
    if (changes.brouillon === projectId) bar.restore();
    // project: its agents' records changed (« Pause », « Supprimer ») — the empty screen shows the paused session.
    if (['sessions', 'focusedId', 'catalog', 'maximizedId', 'project', 'copies', 'vue', 'nouvelle'].some((k) => k in changes)) render();
  });
  const onResize = () => { if (vue() === 'terminal') projectSessions().forEach((s) => refit(s.id)); };
  window.addEventListener('resize', onResize);
  const offSizes = onSizesChange(renderSizes);
  return () => {
    off(); offSizes(); columns.dispose(); bar.dispose(); compared.dispose(); team.dispose(); asked.dispose(); chat.dispose(); regard.dispose(); window.removeEventListener('resize', onResize); document.removeEventListener('keydown', onKey);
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

