// Home: describe a game to create it, or reopen an existing one.
import { h, icon, toast, timeAgo, gradientFor, clear } from './ui.js';
import { micButton, settleDictation } from './voice-ui.js';
import { gameMenu } from './delete-game.js';
import { trustButton } from './shared-game.js';
import { openFromGitHub } from './git-ui.js';

export function renderHome(root, { openProject }) {
  const describe = h('textarea', {
    placeholder: 'Décris ton projet… Ex. : un site pour réserver des cours de guitare, avec un calendrier et un paiement en ligne.',
    rows: 3,
  });
  const name = h('input', { class: 'input', placeholder: 'Nom du projet', maxlength: 60 });
  const createBtn = h('button', { class: 'btn primary', onclick: create }, icon('sparkles'), 'Créer le projet');
  describe.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) create();
  });

  async function create() {
    // One game per click: Ctrl+Entrée held down, or « Créer » clicked again while the game opens, never makes two.
    if (createBtn.disabled) return;
    createBtn.disabled = true;
    // A dictation still writing the description: its end lands first.
    await settleDictation(describe);
    const description = describe.value.trim();
    const title = name.value.trim() || guessName(description);
    if (!title) { createBtn.disabled = false; toast('Donne un nom ou décris ton projet.', 'error'); name.focus(); return; }
    try {
      const project = await window.brique.projects.create({ name: title, description });
      await openProject(project, { firstPrompt: firstRequest(description) });
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      createBtn.disabled = false;
    }
  }

  const list = h('div', { class: 'projects' }, h('div', { class: 'center' }, h('div', { class: 'spinner' })));

  const page = h('div', { class: 'page' }, h('div', { class: 'wrap' },
    h('section', { class: 'hero' },
      h('h1', {}, 'Une idée. ', h('span', { class: 'accent' }, 'Plusieurs IA.')),
      h('p', {}, 'Décris ton projet. Tes IA le codent ensemble, avec tes abonnements.'),
      h('div', { class: 'composer' },
        describe,
        h('div', { class: 'composer-bottom' }, name, h('span', { class: 'faint' }, 'Ctrl + Entrée · F8 pour parler'), h('div', { class: 'spacer' }), micButton(describe), createBtn))),
    h('div', { class: 'steps-strip' },
      step(1, 'Décris', 'Explique ton idée avec tes mots, comme à un ami.'),
      step(2, 'Tes IA codent', 'Claude, Codex, Antigravity… chacune sa partie, sans se marcher dessus.'),
      step(3, 'Tu gardes la main', 'Tu vois tout, et tu peux revenir à n’importe quelle version.')),
    h('div', { class: 'section-title' },
      h('h2', {}, 'Mes projets'),
      h('div', { class: 'row' },
        h('button', { class: 'btn subtle small', onclick: () => window.__brique.update({ view: 'setup' }) }, icon('check'), 'Vérifier mon installation'),
        window.brique.web ? null : h('button', { class: 'btn subtle small open-folder', onclick: (e) => openFolder(openProject, e.currentTarget), title: 'Un projet que tu as déjà sur ce PC : il reste à sa place et tes fichiers ne changent pas' }, icon('folder'), 'Ouvrir un dossier'),
        window.brique.web ? null : h('button', { class: 'btn subtle small open-github', onclick: () => openFromGitHub(openProject, () => window.__brique.update({ view: 'accounts' })).catch((err) => toast(err.message, 'error')) }, icon('download'), 'Ouvrir depuis GitHub'),
        h('button', { class: 'btn subtle small', onclick: (e) => importShared(openProject, e.currentTarget) }, icon('download'), 'Ouvrir un projet partagé'),
        window.brique.web ? null : h('button', { class: 'btn subtle small export-all', onclick: (e) => exportAll(e.currentTarget), title: 'Pour changer d’ordinateur : un fichier par projet, à ouvrir sur l’autre PC avec « Ouvrir un projet partagé »' }, icon('send'), 'Exporter tous mes projets'),
        h('button', { class: 'btn subtle small', onclick: () => describe.focus() }, icon('plus'), 'Nouveau projet'))),
    list));

  clear(root).append(page);
  loadProjects(list, openProject);
  setTimeout(() => describe.focus(), 50);
  // A game deleted (« … » › Supprimer ce projet, here or in another window): its card goes.
  return window.brique.deleteGame.onRemoved(() => loadProjects(list, openProject));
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

async function openFolder(openProject, button) {
  if (button.disabled) return;
  button.disabled = true;
  try {
    const project = await window.brique.projects.openFolder();
    if (project) await openProject(project);
  } catch (err) { toast(err.message, 'error', 8000); } finally { button.disabled = false; }
}

async function importShared(openProject, button = null) {
  if (button?.disabled) return;
  if (button) button.disabled = true;
  try {
    const project = await window.brique.projects.importGame();
    if (!project) return;
    toast(h('span', { class: 'shared-toast' },
      `« ${project.name} » est ajouté à tes projets, avec sa mémoire. Il vient d’une autre personne : tant que tu ne l’as pas regardé, tes agents te demandent avant d’agir.`,
      trustButton(project.id)), 'ok', 12000);
    openProject(project);
  } catch (err) { toast(err.message, 'error'); } finally {
    if (button) button.disabled = false;
  }
}

function step(n, title, text) {
  return h('div', { class: 'step-card' }, h('div', { class: 'num' }, n), h('b', {}, title), h('p', {}, text));
}

async function loadProjects(list, openProject) {
  let projects = [];
  try { projects = await window.brique.projects.list(); } catch (err) { toast(err.message, 'error'); }
  clear(list);
  if (!projects.length) {
    list.style.display = 'block';
    list.append(h('div', { class: 'empty-state' }, 'Aucun projet pour l’instant. Décris ton premier projet juste au-dessus !'));
    return;
  }
  list.style.display = '';
  for (const p of projects) {
    list.append(h('div', { class: 'project-card-wrap', 'data-id': p.id },
      h('button', { class: 'project-card', onclick: () => openProject(p) },
        h('div', { class: 'project-thumb', style: { background: gradientFor(p.name) } },
          h('div', { class: 'blocks' }), p.name.slice(0, 1).toUpperCase()),
        h('div', { class: 'project-info' },
          h('b', {}, p.name),
          p.linked ? h('span', { class: 'project-folder', title: p.dir }, p.dir) : null,
          h('span', {}, `Ouvert ${timeAgo(p.openedAt || p.createdAt)}`))),
      gameMenu(p)));
  }
}

function guessName(description) {
  const SKIP = new Set(['projet', 'site', 'application', 'type', 'qui', 'dans', 'avec', 'pour', 'plus', 'une', 'des', 'les']);
  const words = description.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).filter((w) => w.length > 2 && !SKIP.has(w.toLowerCase())).slice(0, 4);
  const text = words.join(' ');
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

function firstRequest(description) {
  if (!description) return null;
  return `Voici mon projet. ${description} Commence par compléter memoire-ia/plan.md avec un plan court en étapes, puis fais la première étape.`;
}
