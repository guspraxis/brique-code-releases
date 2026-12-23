// A game opened from someone else's .zip: until the person says they looked at it, its agents ask before acting
// (main projects.js untrustedImport). One button lifts that, in the import toast and in the bar under the tabs.
import { h, icon, toast } from './ui.js';
import { state, update, liveSessions } from './store.js';

export const TRUST_LABEL = 'J’ai regardé ce projet, mes agents peuvent agir seuls';

// Agents already open may keep asking: a CLI reads its permissions when it starts (Codex always does).
export async function trustImport(projectId) {
  try {
    const project = await window.brique.projects.update(projectId, { importTrusted: true });
    if (state.project?.id === projectId) update({ project: { ...state.project, importTrusted: true, untrustedImport: project.untrustedImport } });
    const open = state.project?.id === projectId && liveSessions().length;
    toast(open
      ? 'C’est noté : tes agents agiront seuls dans ce projet. Ceux déjà ouverts peuvent encore te demander, jusqu’à ce que tu les relances.'
      : 'C’est noté : tes agents agiront seuls dans ce projet, comme dans tes autres projets.', 'ok', 7000);
    return true;
  } catch (err) {
    toast(err.message, 'error');
    return false;
  }
}

export function trustButton(projectId) {
  const button = h('button', {
    class: 'btn small',
    onclick: async () => {
      if (button.disabled) return;
      button.disabled = true;
      if (!(await trustImport(projectId))) button.disabled = false;
    },
  }, icon('check'), TRUST_LABEL);
  return button;
}

// The bar of the game's workspace (workspace.js), shown while the game is a shared one not looked at yet.
export function sharedNotice() {
  const bar = h('div', { class: 'shared-notice' });
  const draw = () => {
    const project = state.project;
    bar.style.display = project?.untrustedImport ? '' : 'none';
    if (!project?.untrustedImport) { bar.replaceChildren(); return; }
    bar.replaceChildren(
      h('span', {}, h('b', {}, 'Projet partagé par une autre personne. '),
        'Tant que tu ne l’as pas regardé, tes agents te demandent avant d’agir : lis leur question et réponds dans leur fenêtre.'),
      trustButton(project.id));
  };
  draw();
  return { el: bar, draw };
}
