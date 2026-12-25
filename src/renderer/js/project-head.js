// What is done with a project, at the right of the top bar: open its folder, run it, put it on GitHub.
import { h, icon, toast } from './ui.js';
import { state, update } from './store.js';

export function projectActions() {
  if (window.brique.web) return { els: [], dispose() {} };
  const p = state.project;
  const api = window.brique.apercu;
  let running = false;
  const run = h('button', { class: 'top-btn head-run', title: 'Lance le site ou l’app de ce projet et le montre ici', onclick: async () => {
    update({ tab: 'preview' });
    if (running) return;
    try { await api.start(p.id); } catch (err) { toast(err.message, 'error', 10000); }
  } });
  const seen = (s) => { running = Boolean(s.on); run.replaceChildren(icon(running ? 'monitor' : 'play'), h('span', {}, running ? 'Voir' : 'Lancer')); };
  seen({});
  api.state(p.id).then(seen, () => {});
  const off = api.onChanged((s) => { if (s.projectId === p.id) seen(s); });
  return {
    els: [
      h('button', { class: 'top-btn head-folder', title: `Ouvre ${p.dir}`, onclick: () => window.brique.projects.reveal(p.id).catch((err) => toast(err.message, 'error')) }, icon('folder'), h('span', {}, 'Dossier')),
      run,
      h('button', { class: 'top-btn head-github', title: p.depot ? `Dépôt ${p.depot} : ce qui n’est pas encore envoyé` : 'Mettre ce projet sur GitHub', onclick: () => update({ tab: 'github' }) }, icon('branch'), h('span', {}, p.depot || 'GitHub')),
    ],
    dispose: off,
  };
}
