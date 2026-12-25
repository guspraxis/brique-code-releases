// Where the next conversation works: a new folder, a folder of this PC, or one of the person's GitHub repositories.
import { h, icon, toast, modal, timeAgo } from './ui.js';
import { pickRepo } from './git-ui.js';

export const lieuIcon = (p) => (p?.surGithub ? 'branch' : 'folder');
export const lieuText = (p) => (p?.surGithub ? p.depot : p?.dir);

const fold = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const readFolders = (again = false) => window.brique.dossiers.list({ again }).then((r) => r.folders);

// The code folders Brique found on this PC, the last used first. Resolves with the project, or null.
export function folderWindow() {
  return new Promise((resolve) => {
    let got = null;
    let folders = null;
    let busy = false;
    const search = h('input', { class: 'input folder-search', placeholder: 'Nom du dossier', autocomplete: 'off' });
    const list = h('div', { class: 'git-repos folder-list' });
    const open = async (dir) => {
      if (busy) return;
      busy = true;
      try { got = await window.brique.projects.openFolder(dir); if (got) m.close(); } catch (err) { toast(err.message, 'error', 8000); } finally { busy = false; }
    };
    const shown = () => { const words = fold(search.value).split(/\s+/).filter(Boolean); return (folders || []).filter((f) => words.every((w) => fold(f.dir).includes(w))); };
    function draw() {
      const all = shown();
      list.replaceChildren(...(!folders ? [h('div', { class: 'setup-wait' }, h('span', { class: 'spinner' }), 'Brique cherche tes projets sur ce PC…')]
        : all.length ? all.slice(0, 100).map((f) => h('button', { class: 'account git-repo folder-row', title: f.dir, onclick: () => open(f.dir) }, icon('folder'),
          h('div', { class: 'meta' }, h('b', {}, f.name), h('span', {}, f.dir)), h('div', { class: 'spacer' }), h('span', { class: 'faint' }, timeAgo(f.at))))
          : [h('p', { class: 'muted' }, folders.length ? 'Aucun dossier de ce nom.' : 'Aucun projet de code trouvé.', ' Il est peut-être ailleurs : « Parcourir ».')]));
    }
    const look = (again) => { folders = null; draw(); readFolders(again).then((all) => { folders = all; draw(); }, (err) => { folders = []; draw(); toast(err.message, 'error'); }); };
    search.addEventListener('input', draw);
    search.addEventListener('keydown', (e) => { if (e.key === 'Enter' && shown().length) open(shown()[0].dir); });
    const m = modal({
      title: 'Dossier du PC', wide: true, body: [search, list],
      footer: [h('button', { class: 'btn subtle', onclick: () => look(true) }, icon('refresh'), 'Rechercher à nouveau'), h('div', { class: 'spacer' }),
        h('button', { class: 'btn folder-browse', onclick: () => open() }, icon('folder'), 'Parcourir…')],
      onClose: () => resolve(got),
    });
    look(false);
    setTimeout(() => search.focus(), 50);
  });
}

// Three choices kept in view. onPick(project), null for a new folder.
export function lieuPicker({ onPick }) {
  let chosen = null;
  let busy = false;
  const el = h('div', { class: 'lieu', role: 'group', 'aria-label': 'Où travailler' });
  const pick = async (get) => {
    if (busy) return;
    busy = true;
    try { const p = await get(); if (p) { chosen = p; onPick(p); } } catch (err) { toast(err.message, 'error', 9000); } finally { busy = false; draw(); }
  };
  const choice = (cls, name, label, on, run, title = '') => h('button', { class: `lieu-btn ${cls}${on ? ' on' : ''}`, title, 'aria-pressed': String(on), onclick: run }, icon(name), h('span', {}, label));
  function draw() {
    const git = Boolean(chosen?.surGithub);
    el.replaceChildren(
      choice('lieu-new', 'plus', 'Nouveau dossier', !chosen, () => { chosen = null; draw(); onPick(null); }, 'Créé à ton premier message'),
      choice('open-folder', 'folder', chosen && !git ? chosen.name : 'Dossier du PC', Boolean(chosen) && !git, () => pick(folderWindow), chosen && !git ? chosen.dir : 'Un projet que tu as déjà sur ce PC : il reste à sa place'),
      choice('open-github', 'branch', git ? chosen.depot : 'Dépôt GitHub', git, () => pick(pickRepo), git ? chosen.dir : 'Un de tes dépôts, copié sur ce PC'));
  }
  draw();
  return { el, get: () => chosen, set: (get) => pick(get) };
}
