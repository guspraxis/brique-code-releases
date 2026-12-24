// The top of a project: its name, where its folder is, and the three things done with it: open, run, put on GitHub.
import { h, icon, toast } from './ui.js';
import { state, update } from './store.js';

export function projectHead({ onMenu }) {
  const p = state.project;
  const api = window.brique.apercu;
  const pc = !window.brique.web;
  let running = false;
  const open = () => window.brique.projects.reveal(p.id).catch((err) => toast(err.message, 'error'));
  const run = h('button', { class: 'btn small head-run', title: 'Lance le site ou l’app de ce projet et le montre ici', onclick: async () => {
    update({ tab: 'preview' });
    if (running) return;
    try { await api.start(p.id); } catch (err) { toast(err.message, 'error', 10000); }
  } });
  const drawRun = () => run.replaceChildren(icon(running ? 'monitor' : 'play'), running ? 'Voir' : 'Lancer');
  drawRun();
  const el = h('div', { class: 'project-head' },
    h('button', { class: 'icon-btn head-menu', title: 'Projets et conversations', onclick: onMenu }, icon('plan')),
    h('div', { class: 'head-name' },
      h('b', {}, p.name),
      h('span', { class: 'head-path', title: p.dir }, p.dir),
      h('button', { class: 'icon-btn', title: 'Copier le chemin du dossier', onclick: () => navigator.clipboard.writeText(p.dir).then(() => toast('Chemin copié.', 'ok', 1500), () => {}) }, icon('copy'))),
    pc ? h('button', { class: 'btn small head-folder', title: `Ouvre ${p.dir}`, onclick: open }, icon('folder'), 'Dossier') : null,
    pc ? run : null,
    pc ? h('button', { class: 'btn small head-github', title: 'Mettre ce projet sur GitHub, et voir ce qui n’est pas encore envoyé', onclick: () => update({ tab: 'github' }) }, icon('send'), 'GitHub') : null);
  const seen = (s) => { running = Boolean(s.on); drawRun(); };
  if (pc) api.state(p.id).then(seen, () => {});
  const off = pc ? api.onChanged((s) => { if (s.projectId === p.id) seen(s); }) : null;
  return { el, dispose: () => off?.() };
}
