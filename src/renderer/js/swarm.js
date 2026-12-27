// The AIs of a project: their conversations side by side, one alone, or their real terminals; and the request bar.
import { teamLine, chiefOf } from './equipe-ui.js';
import { h, icon, clear, timeAgo, modal, moreMenu } from './ui.js';
import { state, subscribe, liveSessions, spare, projectSessions, agentInfo, update, onGameLeft, vue, setVue } from './store.js';
import { mount, focusTerm, refit, scrollTerm, setBig, otherSize, onSizesChange, claimTerm } from './xterms.js';
import { startFirstAgent, stopAgent, restartAgent, askAgent, askAll, preferredAgent, pausedSession, dropPausedSession, resumeAgents } from './agents.js';
import { paneMenu, showTokens } from './pane-menu.js';
import { readable } from './chat.js';
import { askCompare, compareLine } from './compare.js';
import { askLine } from './asks-ui.js';
import { acceptDrops } from './attach.js';
import { composer } from './composer.js';
import { badge, agentPick, addAgent } from './crew.js';
import { titleOf, onLive } from './live.js';
import { statusOf, drawLimit, seeCopy, drawCopy, trustBar, newConversation, talkHead, chatOf, columnsView } from './talk.js';

export function renderSwarm(root) {
  const projectId = state.project?.id;
  const panes = h('div', { class: 'panes' });
  const emptyBox = h('div', { class: 'swarm-empty' });
  // « Écrire à tous les agents » or « Comparer deux IA », from the menu of the strip.
  let mode = null; // null | 'tous' | 'comparer'
  const setMode = (value) => { mode = value; render(); if (mode) bar.input.focus(); };
  const pick = agentPick({ onChange(id) {
    // The AI started ahead makes room for the one picked.
    if (spare() && spare().meta.agentId !== id) { startFirstAgent(id); return; }
    bar.refresh();
    bar.input.focus();
  } });
  const empty = () => !liveSessions().length || Boolean(spare());
  const toBtn = h('button', { class: 'pick-btn to-btn', title: 'Annuler', onclick: () => setMode(null) });
  // The conversation read, alone; among terminals, the one in use.
  let reading = null;
  const bar = composer({
    projectId,
    of: () => (empty() ? { agentId: pick.id() } : mode || !state.sessions.has(reading) ? { agentId: null } : { session: state.sessions.get(reading) }),
    talk: () => reading,
    target: h('span', { class: 'bar-to' }, pick.el, toBtn), after: () => { if (swarm.isConnected) render(); },
    async send(text, how) {
      if (empty()) return askAgent(text, { agentId: pick.id() });
      if (how !== 'plan' && mode) {
        const ok = await (mode === 'tous' ? askAll(text) : askCompare(text));
        if (ok) mode = null;
        return ok;
      }
      return askAgent(text, state.sessions.has(reading) ? { sessionId: reading } : {});
    },
  });
  const chat = chatOf(bar);
  const compared = compareLine();
  const team = teamLine();
  const asked = askLine(projectId);
  let always = false; // « Je valide chaque travail »: each one has its copy already
  window.brique.espaces?.settings({}).then((x) => { always = x.valider; }, () => {});
  const headBox = h('div', { class: 'head-box' });
  const columns = columnsView({
    list: () => projectSessions().filter((s) => !chiefOf(s)),
    onAlone: (s) => { state.focusedId = s.id; setVue('conversation'); },
  });
  // The agents open here, one more, and how they are shown.
  const openList = h('div', { class: 'crew-open-list' });
  const adding = addAgent({ copies: () => !always && Boolean(window.brique.espaces) });
  const more = moreMenu([
    ['Écrire à tous les agents', 'send', 'Le même message à tous : ils se partagent le travail', 'to-all', () => setMode('tous')],
    ['Comparer deux IA', 'columns', 'Chacune fait la demande dans sa copie, tu gardes le meilleur résultat', 'to-compare', () => setMode('comparer')],
  ], 'Plus : écrire à tous, comparer');
  const looks = [['cote', 'columns', 'Côte à côte : tous les agents du projet'], ['conversation', 'chat', 'Un seul agent, en grand'], ['terminal', 'terminal', 'Les vrais terminaux de tes IA']]
    .map(([id, name, title]) => h('button', { class: 'look-btn', 'data-vue': id, title, 'aria-label': title, onclick: () => setVue(id) }, icon(name)));
  const strip = h('div', { class: 'crew-bar' }, openList, adding.el, h('span', { class: 'spacer' }), h('div', { class: 'looks', role: 'group', 'aria-label': 'Affichage des agents' }, ...looks), more.el);
  const mineBox = h('div', { class: 'composer-mine' }, team.el, bar.chips, bar.el);
  const swarm = h('div', { class: 'swarm' }, strip, panes, headBox, chat.el, columns.el, emptyBox, h('div', { class: 'composer-zone' }, compared.el, asked.el, mineBox));
  acceptDrops(emptyBox, bar.add, projectId);
  clear(root).append(swarm);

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
    if (e.key === 'Escape' && mode && mineBox.contains(e.target)) setMode(null);
    else if (e.key === 'Escape' && state.maximizedId && !e.target.closest?.('.xterm')) maximize(null);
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
    const n = sessions.length;
    if (state.maximizedId && !sessions.some((s) => s.id === state.maximizedId)) state.maximizedId = null;
    // Tablet or phone: several terminals side by side are unreadable; start with one big, swipe for the others.
    if (vue() === 'terminal' && window.brique.web && window.innerWidth < 1100 && n > 1 && !state.maximizedId && !autoBig) {
      autoBig = true;
      state.maximizedId = sessions.some((s) => s.id === state.focusedId) ? state.focusedId : sessions[0].id;
    }
    const used = n ? sessions.find((s) => s.id === state.focusedId) || sessions[0] : null;
    if (empty() || (mode === 'tous' && liveSessions().length < 2)) mode = null;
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
    drawStrip(sessions, used);
    if (side && mode) columns.draw();
    else if (side) {
      columns.draw();
      const draft = bar.take();
      if (draft) columns.box(used.id)?.give(draft);
    } else {
      const draft = n && columns.box(used.id)?.take();
      columns.dispose();
      if (draft) bar.give(draft);
    }
    mineBox.style.display = side && !mode ? 'none' : '';
    team.show(used);
    swarm.classList.toggle('talking', Boolean(talking));
    swarm.classList.toggle('side', side);
    swarm.classList.toggle('to-them', side && Boolean(mode));
    swarm.classList.toggle('alone', !n);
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
    if (!n) renderEmpty(emptyBox);
    drawBar();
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

  let stripKey = '';
  function drawStrip(sessions, used) {
    strip.hidden = !used || Boolean(spare());
    if (strip.hidden) return;
    const mine = sessions.filter((s) => !chiefOf(s));
    const live = liveSessions();
    more.menu.querySelector('.to-all').hidden = live.length < 2;
    more.menu.querySelector('.to-compare').hidden = state.catalog.filter((a) => a.installed).length < 2;
    for (const b of looks) { b.classList.toggle('on', b.dataset.vue === vue()); b.setAttribute('aria-pressed', String(b.dataset.vue === vue())); }
    const on = (chiefOf(used) || used).id;
    const rows = mine.map((s) => ({ s, says: statusOf(s), title: titleOf(s), name: `${agentInfo(s.meta.agentId).name}${mine.length > 1 ? ` #${s.meta.number}` : ''}` }));
    const key = JSON.stringify([on, rows.map((r) => [r.s.id, r.says, r.title, r.name])]);
    if (key === stripKey) return;
    stripKey = key;
    openList.replaceChildren(...rows.map(({ s, says, title, name }) => h('button', {
      class: `crew-open-one${s.id === on ? ' on' : ''}`, 'data-id': s.id, title: title || name, 'aria-pressed': String(s.id === on),
      onclick: () => update({ focusedId: s.id, ...(state.maximizedId ? { maximizedId: s.id } : {}) }),
    }, badge(s.meta.agentId, says[0]), h('span', {}, h('b', {}, name), h('small', {}, says[1])))));
  }

  function drawBar() {
    const open = empty();
    if (open) { if (spare()) pick.set(spare().meta.agentId); else pick.keep(preferredAgent()); }
    pick.el.hidden = !open || !pick.id();
    toBtn.hidden = !mode;
    if (mode) toBtn.replaceChildren(icon(mode === 'tous' ? 'swarm' : 'columns'), h('span', {}, mode === 'tous' ? `À tous les agents (${liveSessions().length})` : 'Comparer deux IA'), icon('x'));
    bar.refresh();
  }

  render();
  const off = subscribe((_s, changes) => {
    // project: its agents' records changed (« Pause », « Supprimer ») — the empty screen shows the paused session.
    if (['sessions', 'focusedId', 'catalog', 'maximizedId', 'project', 'copies', 'vue'].some((k) => k in changes)) render();
  });
  const onResize = () => { if (vue() === 'terminal') projectSessions().forEach((s) => refit(s.id)); };
  window.addEventListener('resize', onResize);
  const offSizes = onSizesChange(renderSizes);
  const offLive = onLive(() => { const all = projectSessions(); drawStrip(all, all.find((s) => s.id === state.focusedId) || all[0]); });
  return () => {
    off(); offSizes(); offLive(); columns.dispose(); bar.dispose(); compared.dispose(); team.dispose(); asked.dispose(); chat.dispose(); window.removeEventListener('resize', onResize); document.removeEventListener('keydown', onKey);
    for (const entry of paneEls.values()) entry.offTrust();
  };
}

function renderEmpty(box) {
  const installed = state.catalog.filter((a) => a.installed);
  // « Pause » of last time: the whole team comes back with its conversations.
  const paused = pausedSession();
  if (paused) { clear(box).append(pausedBox(paused)); return; }
  clear(box).append(h('div', { class: 'box' },
    h('h2', {}, 'Aucun agent au travail'),
    h('p', { class: 'muted' }, 'Écris en dessous ce que ton agent doit faire, ou ouvre une IA pour lui parler.'),
    installed.length
      ? h('div', { class: 'agent-picks' }, installed.map((a) => h('button', {
        class: 'agent-pick', title: `Ouvrir ${a.name} tout de suite (${a.plan})`, onclick: () => startFirstAgent(a.id),
      }, badge(a.id), a.name)))
      : h('div', { style: { marginTop: '20px' } },
        h('p', { class: 'muted' }, 'Aucune IA n’est installée sur ce PC.'),
        h('button', { class: 'btn primary', onclick: () => update({ view: 'accounts', branche: 'ia' }) }, icon('plug'), 'Connecter mon IA')),
    state.project?.agents?.length
      ? h('div', { style: { marginTop: '16px' } }, h('button', { class: 'btn subtle', onclick: () => resumeAgents() }, icon('history'), 'Reprendre là où j’en étais'))
      : null));
}

export function pausedBox(paused) {
  return h('div', { class: 'box paused-session' },
    h('h2', {}, 'Session en pause trouvée'),
    h('p', { class: 'muted' }, `${paused.count} agent${paused.count > 1 ? 's' : ''} en pause ${timeAgo(paused.at)}. Chacun reprend sa conversation là où il s’était arrêté.`),
    h('div', { class: 'row', style: { gap: '8px', justifyContent: 'center', marginTop: '14px' } },
      h('button', { class: 'btn primary', onclick: () => resumeAgents() }, icon('play'), 'Reprendre la session'),
      h('button', { class: 'btn subtle', onclick: () => confirmDrop(paused) }, 'Supprimer')));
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

