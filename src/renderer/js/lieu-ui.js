// Where the next conversation works: a new folder, a folder of this PC, or one of the person's GitHub repositories.
import { h, icon, toast } from './ui.js';
import { pickRepo } from './git-ui.js';

export const lieuIcon = (p) => (p?.surGithub ? 'branch' : 'folder');
export const lieuText = (p) => (p?.surGithub ? p.depot : p?.dir);

export async function openFolder() {
  try { return await window.brique.projects.openFolder(); } catch (err) { toast(err.message, 'error', 8000); return null; }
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
      choice('open-folder', 'folder', chosen && !git ? chosen.name : 'Dossier du PC', Boolean(chosen) && !git, () => pick(openFolder), chosen && !git ? chosen.dir : 'Un projet que tu as déjà sur ce PC : il reste à sa place'),
      choice('open-github', 'branch', git ? chosen.depot : 'Dépôt GitHub', git, () => pick(pickRepo), git ? chosen.dir : 'Un de tes dépôts, copié sur ce PC'));
  }
  draw();
  return { el, get: () => chosen };
}
