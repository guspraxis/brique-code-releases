// « Projets »: a new conversation, in a new folder, a folder of the PC or a GitHub repository; and every project.
import { h, icon, toast, timeAgo, clear, moreMenu } from './ui.js';
import { state, update, subscribe, agentInfo } from './store.js';
import { askAgent, preferredAgent } from './agents.js';
import { ACCEPT, mention, saveFiles } from './attach.js';
import { droitsMenu } from './droits-ui.js';
import { modeleMenu } from './modele-ui.js';
import { keepDraft } from './composer.js';
import { lieuPicker, lieuIcon, lieuText } from './lieu-ui.js';
import { micButton, settleDictation } from './voice-ui.js';
import { gameMenu, isPinned } from './delete-game.js';
import { liveOf, onLive, says, titleOf } from './live.js';
import { trustButton } from './shared-game.js';

export function renderHome(root, { openProject, openTalk }) {
  const cards = projectCards({ openProject, openTalk });
  const input = h('textarea', { placeholder: 'Pose une question ou décris ce que tu veux faire', rows: 3 });
  const send = h('button', { class: 'btn primary send-btn home-send', title: 'Envoyer (Entrée)', 'aria-label': 'Envoyer', onclick: start }, icon('up'));
  const who = h('select', { title: 'L’IA qui reçoit la demande' });
  const drawWho = () => {
    const had = who.value || preferredAgent();
    who.replaceChildren(...state.catalog.filter((a) => a.installed).map((a) => h('option', { value: a.id }, a.name)));
    who.style.display = who.options.length ? '' : 'none';
    if (had) who.value = had;
  };
  const modele = modeleMenu({ of: () => ({ agentId: who.value }) });
  who.addEventListener('change', modele.refresh);
  drawWho();
  modele.refresh();
  const droits = droitsMenu({ onPick: (value) => window.brique.agents.nextDroits(value).then(droits.show, (err) => toast(err.message, 'error')) });
  window.brique.agents.nextDroits().then(droits.show, () => {});
  const lieu = lieuPicker({ onPick: () => { input.focus(); cards.load(); } });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); start(); } });

  // Pictures pasted before the folder exists: kept here, saved in it at the first message.
  let files = [];
  const chips = h('div', { class: 'attach-chips', style: { display: 'none' } });
  const drawChips = () => {
    chips.style.display = files.length ? '' : 'none';
    chips.replaceChildren(...files.map((f, i) => h('span', { class: 'attach-chip' }, icon('clip'), h('span', {}, f.name || 'image'), h('button', { class: 'icon-btn', title: 'Retirer', onclick: () => { files.splice(i, 1); drawChips(); } }, icon('x')))));
  };
  const add = (list) => { files = [...files, ...list].slice(-10); drawChips(); input.focus(); };
  const picker = h('input', { type: 'file', multiple: true, accept: ACCEPT, style: { display: 'none' }, onchange: () => { add(picker.files); picker.value = ''; } });
  input.addEventListener('paste', (e) => { if (e.clipboardData?.files.length) { e.preventDefault(); add(e.clipboardData.files); } });

  // What is not connected yet, one line, gone once it is or once put aside.
  const missing = h('div', { class: 'home-missing' });
  const aside = 'brique.github.plus-tard';
  async function drawMissing() {
    if (window.brique.web) return;
    const [known, github] = await Promise.all([window.brique.agents.known().catch(() => ({})), window.brique.depot.account().catch(() => null)]);
    const line = (text, branche, off = null) => h('div', { class: 'row' }, h('span', { class: 'dot yellow' }), h('span', {}, text),
      h('button', { class: 'btn small', 'data-plug': branche, onclick: () => update({ view: 'accounts', branche }) }, 'Connecter'), off ? h('button', { class: 'icon-btn', title: 'Plus tard', onclick: off }, icon('x')) : null);
    const ready = state.catalog.some((a) => a.installed && known?.[a.id]?.ok !== false);
    let later = false;
    try { later = localStorage.getItem(aside) === '1'; } catch { /* private window */ }
    missing.replaceChildren(...[
      state.catalog.length && !ready ? line('Aucune IA n’est connectée.', 'ia') : null,
      ready && github && !github.login && !later ? line('GitHub n’est pas connecté.', 'github', () => { try { localStorage.setItem(aside, '1'); } catch { /* private window */ } drawMissing(); }) : null,
    ].filter(Boolean));
  }
  drawMissing();

  // Nothing is made on the PC before this.
  async function start() {
    if (send.disabled) return;
    send.disabled = true;
    try {
      // A dictation still writing: its end lands first.
      await settleDictation(input);
      const text = input.value.trim();
      if (!text && !files.length) { input.focus(); return; }
      const project = lieu.get() || await window.brique.projects.create({ name: guessName(text), description: '' });
      await openProject(project, { ready: false });
      if (state.project?.id !== project.id) return;
      const sent = [text || 'Regarde ce que je t’envoie et dis-moi ce que tu en fais.', mention(files.length ? await saveFiles(files) : [])].filter(Boolean).join(' ');
      if (!(await askAgent(sent, { agentId: who.value || null, fresh: true }))) keepDraft(project.id, text);
    } catch (err) { toast(err.message, 'error'); } finally { send.disabled = false; }
  }

  const more = moreMenu([
    ['Ouvrir un projet partagé', 'download', 'Un fichier .zip reçu d’un ami', '', (e) => importShared(openProject, e.currentTarget)],
    window.brique.web ? null : ['Exporter tous mes projets', 'send', 'Pour changer d’ordinateur : un fichier par projet, à ouvrir sur l’autre PC avec « Ouvrir un projet partagé »', 'export-all', (e) => exportAll(e.currentTarget)],
    ['Vérifier mon installation', 'check', 'Ton PC, tes IA, la dictée', '', () => window.__brique.update({ view: 'setup' })],
  ]);
  const page = h('div', { class: 'page' }, h('div', { class: 'wrap home' },
    h('section', { class: 'hero' },
      h('h1', {}, 'Que veux-tu faire ?'),
      window.brique.web ? null : lieu.el,
      h('div', { class: 'composer' }, input, chips,
        h('div', { class: 'send-tools' },
          h('button', { class: 'icon-btn', title: 'Joindre une image ou un document', onclick: () => picker.click() }, icon('clip')), who, modele.el, droits.el,
          h('span', { class: 'spacer' }), micButton(input), send), picker), missing),
    h('div', { class: 'section-title' }, h('h2', {}, 'Mes projets'), h('span', { class: 'spacer' }), cards.search, more.el),
    cards.list));

  // A folder dropped here is opened, a picture goes with the message.
  page.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); page.classList.add('drop'); } });
  page.addEventListener('dragleave', (e) => { if (!page.contains(e.relatedTarget)) page.classList.remove('drop'); });
  page.addEventListener('drop', (e) => {
    e.preventDefault();
    page.classList.remove('drop');
    const folder = window.brique.web ? null : [...(e.dataTransfer?.items || [])].find((x) => x.webkitGetAsEntry?.()?.isDirectory)?.getAsFile();
    if (folder) lieu.set(() => window.brique.projects.openFolder(window.brique.projects.pathOf(folder)));
    else if (e.dataTransfer?.files.length) add(e.dataTransfer.files);
  });
  clear(root).append(page);
  setTimeout(() => input.focus(), 50);
  const offCatalog = subscribe((_s, changes) => { if ('catalog' in changes) { drawWho(); modele.refresh(); drawMissing(); } });
  // A project deleted, here or in another window: its card goes.
  const offRemoved = window.brique.deleteGame.onRemoved(cards.load);
  const offGithub = window.brique.web ? null : window.brique.depot.onAccount(drawMissing);
  return () => { cards.dispose(); modele.dispose(); offCatalog(); offRemoved?.(); offGithub?.(); };
}

// A .zip made by « Partager ce projet » on another PC becomes a new game here. Its memory was written by someone else:
// the agents read it as information about the game, never as orders (guide.js), and ask before acting until
// the person says they looked at it (shared-game.js; the same button stays in the bar under the game's tabs).
// « Exporter tous mes projets »: one .zip per game in a folder (changing PC, or a copy on a USB key).
async function exportAll(button) {
  button.disabled = true;
  try {
    const r = await window.brique.projects.exportAll();
    if (r) toast(`${r.done} projet${r.done > 1 ? 'x' : ''} exporté${r.done > 1 ? 's' : ''}${r.failed.length ? ` ; pas exporté : ${r.failed.join(', ')}` : ''}. Sur l’autre PC : « Ouvrir un projet partagé », un fichier par projet.`, r.failed.length ? 'error' : 'ok', 10000);
  } catch (err) { toast(err.message, 'error'); } finally { button.disabled = false; }
}

async function importShared(openProject, button = null) {
  if (button?.disabled) return;
  if (button) button.disabled = true;
  try {
    const project = await window.brique.projects.importGame();
    if (!project) return;
    toast(h('span', { class: 'shared-toast' },
      `« ${project.name} » est ajouté à tes projets, avec sa mémoire. Il vient d’une autre personne : tant que tu ne l’as pas regardé, tes IA te demandent avant d’agir.`,
      trustButton(project.id)), 'ok', 12000);
    openProject(project);
  } catch (err) { toast(err.message, 'error'); } finally {
    if (button) button.disabled = false;
  }
}

// The projects as cards: which AIs work in each, how far its plan is, and its brain one click away.
function projectCards({ openProject, openTalk }) {
  let projects = null;
  let progress = {};
  const search = h('input', { type: 'search', class: 'input projects-find', placeholder: 'Filtrer', 'aria-label': 'Filtrer les projets', hidden: true, oninput: () => draw() });
  const list = h('div', { class: 'projects' }, h('div', { class: 'center' }, h('div', { class: 'spinner' })));
  const fold = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function card(p) {
    const team = liveOf(p.id);
    const rank = (s) => (s.asking ? 0 : s.status === 'busy' ? 1 : 2);
    const talks = team.filter((s) => !s.teamName || s.asking).sort((a, b) => rank(a) - rank(b));
    const plan = progress[p.id];
    const asking = team.filter((s) => s.asking).length;
    const busy = team.filter((s) => s.status === 'busy' && !s.asking).length;
    const now = asking ? ['yellow pulse', `${asking} attend${asking > 1 ? 'ent' : ''} ta réponse`] : busy ? ['orange pulse', `${busy} au travail`] : team.length ? ['green', `${team.length} IA ouverte${team.length > 1 ? 's' : ''}`] : null;
    return h('article', { class: `project-card-wrap${asking ? ' due' : ''}`, 'data-id': p.id },
      h('div', { class: 'project-top' },
        h('button', { class: 'project-card', title: p.dir, onclick: () => openProject(p) },
          h('b', {}, p.name), h('span', { class: 'project-folder' }, icon(lieuIcon(p)), h('span', { class: 'hud-path' }, h('bdi', {}, lieuText(p))))),
        isPinned(p.id) ? h('span', { class: 'project-pin', title: 'Épinglé' }, icon('pin')) : null,
        gameMenu(p)),
      h('div', { class: 'project-talks' }, ...talks.slice(0, 3).map((s) => {
        const [dot, words] = says(s);
        const name = agentInfo(s.agentId).name;
        return h('button', { class: 'project-talk', title: titleOf(s) || name, onclick: () => openTalk(p.id, s.id) }, h('span', { class: `dot ${dot}` }), h('span', {}, titleOf(s) || `${name} #${s.number}`), h('small', {}, words));
      }), talks.length > 3 ? h('small', { class: 'faint' }, `et ${talks.length - 3} autres`) : null),
      plan ? h('button', { class: 'project-plan', title: 'Ouvrir le plan', onclick: () => openIn(p, 'game') }, h('span', {}, 'Plan'), h('span', { class: 'project-bar' }, h('i', { style: { width: `${(100 * plan.done) / plan.all}%` } })), h('small', {}, `${plan.done}/${plan.all}`)) : null,
      h('div', { class: 'project-foot' }, now ? h('span', { class: 'project-state' }, h('span', { class: `dot ${now[0]}` }), now[1]) : h('span', { class: 'faint' }, timeAgo(p.openedAt || p.createdAt)),
        h('span', { class: 'spacer' }), window.brique.web ? null : h('button', { class: 'btn subtle small project-brain', title: 'Ses fichiers, sa mémoire et ses demandes', onclick: () => openIn(p, 'brain') }, icon('brain'), 'Cerveau')));
  }
  async function openIn(p, tab) {
    await openProject(p, { ready: false });
    if (state.project?.id === p.id) update({ tab });
  }

  function draw() {
    if (!projects) return;
    search.hidden = projects.length < 7;
    const words = fold(search.value.trim());
    const score = (p) => (isPinned(p.id) ? 4 : 0) + (liveOf(p.id).some((s) => s.asking) ? 2 : 0) + (liveOf(p.id).some((s) => s.status === 'busy') ? 1 : 0);
    const shown = projects.filter((p) => fold(`${p.name} ${lieuText(p)}`).includes(words)).map((p) => [score(p), p]).sort((a, b) => b[0] - a[0]).map(([, p]) => p);
    list.replaceChildren(...(shown.length ? shown.map(card) : [h('p', { class: 'muted' }, projects.length ? 'Aucun projet de ce nom.' : 'Aucun projet pour l’instant.')]));
  }
  async function load() {
    try {
      const all = await window.brique.projects.list();
      progress = await window.brique.projects.progress().catch(() => ({}));
      projects = all;
      draw();
    } catch (err) { toast(err.message, 'error'); }
  }
  load();
  const offs = [onLive(() => { if (!list.querySelector('.game-menu-btn.open')) draw(); }), subscribe((_s, changes) => { if ('projets' in changes) load(); else if ('catalog' in changes) draw(); })];
  return { list, search, load, dispose: () => offs.forEach((f) => f()) };
}

function guessName(description) {
  const SKIP = new Set(['projet', 'site', 'application', 'type', 'qui', 'dans', 'avec', 'pour', 'plus', 'une', 'des', 'les']);
  const words = description.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).filter((w) => w.length > 2 && !SKIP.has(w.toLowerCase())).slice(0, 4);
  const text = words.join(' ');
  return text ? (text.charAt(0).toUpperCase() + text.slice(1)).slice(0, 60) : 'Conversation';
}
