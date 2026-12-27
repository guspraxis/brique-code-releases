// « Aide » (title bar): the words to know in plain French, the shortcuts,
// and « Signaler un problème », a ready report (version, PC, what happened, Brique's log) to paste to whoever helps.
// Also « Ctrl+K »: type a few letters to go to a game, a tab or a page.
import { h, icon, toast, modal } from './ui.js';
import { state, update, newAgent } from './store.js';
import { reopenTalk } from './agents.js';
import { openInFiles } from './files.js';
import { keyWindow } from './cles-ui.js';
import { folderWindow, readFolders } from './lieu-ui.js';

const GLOSSARY = [
  ['Agent', 'Une conversation avec une IA (Claude Code, Codex, Antigravity…), qui travaille dans ton projet avec ton abonnement. Tu peux en lancer plusieurs, et chacun peut lancer des sous-agents.'],
  ['Projets', 'L’accueil : tous tes projets, leurs agents, où en sont leurs tâches. Le menu « … » épingle, renomme ou supprime.'],
  ['Projet', 'La page d’un projet. Écris une demande, « Lancer », et l’agent démarre : la zone est libre pour le suivant. En dessous : ce que fait chaque agent, ce qui reste à faire, GitHub.'],
  ['Tâches', 'Ce qu’il reste à faire. « Lancer un agent » sur une tâche : elle passe dans « En cours », puis dans « Fini » quand il l’a vérifiée.'],
  ['En direct', 'Les conversations de tous tes projets, côte à côte. Tu lis et tu réponds sans changer de page.'],
  ['Agents', 'L’onglet où tu parles à tes agents : ta demande, ce qu’ils font, leurs captures d’écran, leur réponse, les fichiers changés. En haut à droite : tous côte à côte, un seul, ou les vrais terminaux.'],
  ['Cerveau', 'Tout ce que Brique sait du projet : ses fichiers, tes règles, ce que les IA ont appris et ce qui a été fait. En onglet, ou à côté de ton travail avec Ctrl + B.'],
  ['Version', 'Une photo de tes fichiers, prise après chaque tâche. Tu peux y revenir depuis l’onglet Historique.'],
  ['Clé API', 'Le mot de passe d’un service (ElevenLabs, OpenAI…) pour ton projet. Rangée dans Connexions › Clés : ton projet s’en sert, tes IA ne la voient pas.'],
  ['MCP', 'Le « câble » qui laisse tes IA parler à Brique : savoir qui fait quoi, te poser une question.'],
  ['Tokens', 'Les morceaux de texte que l’IA lit et écrit. Plus une conversation est longue, plus chaque action en use.'],
];

const SHORTCUTS = [
  ['Ctrl + N', 'Nouvel agent'],
  ['Ctrl + B', 'Ouvrir ou fermer le cerveau à côté'],
  ['Ctrl + K', 'Tout retrouver : projet, page, fichier, dossier du PC, phrase dite à une IA'],
  ['F8', 'Parler au lieu d’écrire (dictée)'],
  ['Entrée / Maj + Entrée', 'Envoyer / aller à la ligne'],
  ['Échap', 'Fermer une fenêtre, sortir du plein écran d’une IA'],
];

export function showHelp() {
  const what = h('textarea', { class: 'textarea', rows: 2, placeholder: 'Ce que tu faisais (ex. : j’ai cliqué sur Reprendre)' });
  const happened = h('textarea', { class: 'textarea', rows: 2, placeholder: 'Ce qui s’est passé (le message d’erreur, ce qui bloque)' });
  async function report() {
    try {
      const facts = await window.brique.setup.facts().catch(() => ({}));
      const journal = await window.brique.journal.text(state.project?.id || null).catch(() => '');
      const text = [
        '## Problème avec Brique',
        `Ce que je faisais : ${what.value.trim() || '(pas dit)'}`,
        `Ce qui s’est passé : ${happened.value.trim() || '(pas dit)'}`,
        '',
        `Brique ${facts.version || '?'}`,
        ...(facts.pc?.lines || []).map((l) => `${l.label} : ${l.detail}`),
        state.project ? `Projet ouvert : ${state.project.name}` : 'Aucun projet ouvert',
        '',
        '## Journal',
        journal,
      ].join('\n');
      if (window.brique.web && navigator.clipboard) await navigator.clipboard.writeText(text);
      else await window.brique.clipboard.write(text);
      toast('Rapport copié : colle-le (Ctrl+V) dans ton message à la personne qui t’aide. Tes clés et mots de passe n’y sont jamais.', 'ok', 8000);
    } catch (err) { toast(`Rapport pas copié : ${err.message}`, 'error'); }
  }
  const section = (title, ...children) => h('div', { class: 'help-section' }, h('h4', {}, title), ...children);
  const m = modal({
    title: 'Aide',
    wide: true,
    body: h('div', { class: 'help' },
      section('Signaler un problème',
        h('p', { class: 'faint' }, 'Brique prépare un rapport complet (version, PC, journal) à coller dans ton message. Tes clés et tes mots de passe n’y sont jamais.'),
        what, happened,
        h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
          h('button', { class: 'btn primary small help-report', onclick: report }, icon('copy'), 'Copier le rapport'),
          window.brique.web ? null : h('button', { class: 'btn subtle small', onclick: () => { m.close(); update({ view: 'settings' }); } }, icon('check'), 'Vérifier ce qui marche (Réglages › Ça marche pas ?)'))),
      section('Les mots à connaître', h('dl', { class: 'help-glossary' }, ...GLOSSARY.flatMap(([w, d]) => [h('dt', {}, w), h('dd', {}, d)]))),
      section('Raccourcis', h('div', { class: 'help-keys' }, ...SHORTCUTS.flatMap(([k, d]) => [h('kbd', {}, k), h('span', {}, d)]))),
      window.brique.web ? null : h('button', { class: 'btn subtle small', onclick: () => { m.close(); update({ view: 'setup' }); } }, icon('play'), 'Rejouer « Bien démarrer »'),
      h('p', { class: 'faint legal' }, 'Brique est une application indépendante, ni affiliée ni approuvée par Anthropic, OpenAI ou Google.')),
  });
}

// ---- Ctrl+K ----
const fold = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

let pages = [];
export function initPalette(list) {
  pages = list;
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openPalette();
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n' && !document.querySelector('.modal')) { e.preventDefault(); newAgent(); }
  });
}

// The conversation found: its project, then itself.
async function reopen(c, games) {
  if (state.project?.id !== c.projectId) await window.__brique.openProject(games.find((g) => g.id === c.projectId), { ready: false, tab: 'swarm' });
  if (state.project?.id !== c.projectId) return;
  await reopenTalk(c);
}

export async function openPalette() {
  if (document.querySelector('.palette')) return;
  let games = [];
  try { games = await window.brique.projects.list(); } catch { /* none */ }
  const go = (changes) => () => update(changes);
  const items = [
    ...(state.project ? pages.map((p) => ({ label: p.label, hint: `${{ cerveau: 'Cerveau · ', historique: 'Historique · ' }[p.in] || ''}${state.project.name}`, icon: p.icon, run: go({ view: 'workspace', tab: p.id }) })) : []),
    ...games.map((g) => ({ label: g.name, hint: 'Ouvrir ce projet', icon: 'folder', run: () => window.__brique.openProject(g) })),
    { label: 'Projets', hint: 'L’accueil', icon: 'home', run: go({ view: 'home' }) },
    { label: 'En direct', hint: 'Toutes tes conversations côte à côte', icon: 'live', run: go({ view: 'direct' }) },
    { label: 'Connexions', hint: 'Tes IA, GitHub, tes services, tes clés', icon: 'plug', run: go({ view: 'accounts' }) },
    ...(window.brique.web ? [] : [
      { label: 'GitHub', hint: 'Connexions · ton compte', icon: 'branch', run: go({ view: 'accounts', branche: 'github' }) },
      { label: 'Services', hint: 'Connexions · Supabase, Notion, ElevenLabs, Obsidian…', icon: 'box', run: go({ view: 'accounts', branche: 'services' }) },
      { label: 'Clés API', hint: 'Connexions · pour tes projets, jamais montrées aux IA', icon: 'key', run: go({ view: 'accounts', branche: 'cles' }) },
      { label: 'Ajouter une clé', hint: 'API, token', icon: 'plus', run: () => keyWindow() },
      { label: 'Ouvrir un dossier du PC', hint: 'Un projet que tu as déjà', icon: 'folder', run: async () => { const p = await folderWindow(); if (p) window.__brique.openProject(p); } },
    ]),
    { label: 'Nouvel agent', hint: 'Ctrl N', icon: 'plus', run: newAgent },
    { label: 'Réglages', hint: 'La tablette, les mises à jour, le journal', icon: 'gear', run: go({ view: 'settings' }) },
    ...(window.brique.web ? [] : [{ label: 'Skills', hint: 'Des façons de faire et des règles, pour toutes tes IA', icon: 'bolt', run: go({ view: 'skills' }) }]),
    { label: 'Bien démarrer', hint: 'Vérifier l’installation', icon: 'check', run: go({ view: 'setup' }) },
    { label: 'Aide', hint: 'Glossaire, signaler un problème', icon: 'help', run: showHelp },
  ];
  const input = h('input', { class: 'input palette-input', placeholder: 'Un projet, un fichier, un dossier du PC, une phrase dite à une IA', autocomplete: 'off' });
  const list = h('div', { class: 'palette-list' });
  const MAX = 60;
  let shown = items;
  let said = []; // the conversations where the phrase was said, the project's files, the PC's folders
  let timer = null;
  let at = 0;
  const box = h('div', { class: 'palette' }, input, list);
  const backdrop = h('div', { class: 'modal-backdrop palette-backdrop', onmousedown: (e) => { if (e.target === backdrop) close(); } }, box);
  function close() { backdrop.remove(); }
  function draw() {
    const q = fold(input.value.trim());
    const pagesFound = q ? items.filter((i) => fold(`${i.label} ${i.hint}`).includes(q)) : items;
    shown = [...pagesFound.slice(0, said.length ? 6 : MAX), ...said];
    at = Math.min(at, Math.max(0, shown.length - 1));
    list.replaceChildren(...(shown.length ? shown.slice(0, MAX).map((i, n) => h('button', {
      class: `palette-item${n === at ? ' on' : ''}`, onmouseenter: () => { if (at !== n) { at = n; draw(); } }, onclick: () => pick(i),
    }, icon(i.icon), h('b', {}, i.label), h('span', { class: 'faint' }, i.hint))) : timer ? [] : [h('p', { class: 'faint', style: { padding: '10px 14px', margin: 0 } }, 'Rien trouvé.')]));
  }
  const inSight = () => list.children[at]?.scrollIntoView({ block: 'nearest' });
  function pick(i) { close(); i?.run(); }
  function look() {
    clearTimeout(timer);
    timer = null;
    said = [];
    const words = input.value.trim();
    if (words.length < 3) return;
    timer = setTimeout(async () => {
      const pc = !window.brique.web;
      const got = [[], [], []];
      const show = (n) => (list) => {
        if (input.value.trim() !== words || !backdrop.isConnected) return;
        got[n] = list;
        said = got.flat();
        draw();
      };
      await Promise.all([
        pc && state.project ? window.brique.files.search(state.project.id, words).then((all) => all.slice(0, 14).map((f) => ({
          label: f.line ? `${f.path.split('/').pop()}:${f.line}` : f.path.split('/').pop(), hint: f.text || f.path, icon: 'file', run: () => { update({ view: 'workspace' }); openInFiles(f.path, f.line); },
        }))).then(show(0), () => {}) : null,
        window.brique.fil.search(words).then((all) => all.map((c) => ({ label: c.title, hint: `${c.project} · ${c.text}`, icon: 'chat', run: () => reopen(c, games) }))).then(show(1), () => {}),
        pc ? readFolders().then((all) => all.filter((f) => fold(f.name).includes(fold(words)) && !games.some((g) => g.dir === f.dir)).slice(0, 8).map((f) => ({
          label: f.name, hint: f.dir, icon: 'folder', run: () => window.brique.projects.openFolder(f.dir).then((p) => window.__brique.openProject(p)).catch((err) => toast(err.message, 'error', 8000)),
        }))).then(show(2), () => {}) : null,
      ]);
      if (input.value.trim() === words) { timer = null; draw(); }
    }, 200);
  }
  input.addEventListener('input', () => { at = 0; look(); draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); at = Math.min(at + 1, Math.min(shown.length, MAX) - 1); draw(); inSight(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, at - 1); draw(); inSight(); }
    if (e.key === 'Enter') { e.preventDefault(); pick(shown[at]); }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  document.getElementById('modal-root').append(backdrop);
  draw();
  setTimeout(() => input.focus(), 20);
}
