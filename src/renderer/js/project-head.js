// « Essayer » the project's site or app, at the right of the top bar. The folder and GitHub are in the line at the bottom (hud.js).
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
  const seen = (s) => { running = Boolean(s.on); run.replaceChildren(icon(running ? 'monitor' : 'play'), h('span', {}, running ? 'Voir' : 'Essayer')); };
  seen({});
  api.state(p.id).then(seen, () => {});
  const off = api.onChanged((s) => { if (s.projectId === p.id) seen(s); });
  return {
    els: [run],
    dispose: off,
  };
}
