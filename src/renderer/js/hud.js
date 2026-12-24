// The line at the bottom: what the AIs are doing, the project's folder, how much of each subscription is left.
import { h, icon, toast, whenIs, whileShown } from './ui.js';
import { state, update, subscribe } from './store.js';

export function initHud(el) {
  const status = h('button', { class: 'hud-item', id: 'titlebar-status', title: 'Voir les IA', onclick: () => state.project && update({ view: 'workspace', tab: 'swarm' }) });
  const folder = h('span', { class: 'hud-folder' });
  const usages = h('button', { class: 'hud-item hud-usages', onclick: () => update({ view: 'accounts' }) });
  const big = h('button', { class: 'icon-btn', id: 'big-screen', title: 'Grand écran : rien que le travail (pratique sur tablette)' }, icon('expand'));
  el.replaceChildren(status, folder, h('span', { class: 'spacer' }), usages, big);

  function drawStatus() {
    const all = [...state.sessions.values()].filter((x) => x.meta.kind === 'agent' && x.status !== 'exited');
    // An AI that asks the person something waits for them: said first, from any page.
    const asking = all.filter((x) => x.asking).length;
    const busy = all.filter((x) => x.status === 'busy' && !x.asking).length;
    status.hidden = !all.length;
    status.classList.toggle('waits', asking > 0);
    status.replaceChildren(h('span', { class: `dot ${asking ? 'yellow pulse' : busy ? 'orange pulse' : 'green'}` }),
      asking ? `${asking} IA attend${asking > 1 ? 'ent' : ''} ta réponse` : busy ? `${busy} IA au travail` : all.length > 1 ? `${all.length} IA prêtes` : '1 IA prête');
  }

  function drawFolder() {
    const p = state.view === 'workspace' ? state.project : null;
    folder.replaceChildren(...(p ? [
      window.brique.web ? h('span', { class: 'head-path' }, p.dir)
        : h('button', { class: 'hud-item head-path', title: 'Ouvrir ce dossier', onclick: () => window.brique.projects.reveal(p.id).catch((err) => toast(err.message, 'error')) }, p.dir),
      h('button', { class: 'icon-btn', title: 'Copier le chemin du dossier', onclick: () => navigator.clipboard.writeText(p.dir).then(() => toast('Chemin copié.', 'ok', 1500), () => {}) }, icon('copy')),
    ] : []));
  }

  async function drawUsages() {
    const { usage } = await window.brique.agents.limits().catch(() => ({ usage: {} }));
    const names = { claude: 'Claude', codex: 'Codex' };
    const rows = Object.entries(usage || {}).filter(([, u]) => u.five || u.week);
    usages.hidden = !rows.length;
    usages.title = rows.map(([id, u]) => [names[id], u.five && `5 h : ${u.five.used} % utilisés${u.five.until ? `, remis à zéro ${whenIs(u.five.until)}` : ''}`,
      u.week && `semaine : ${u.week.used} % utilisés${u.week.until ? `, remis à zéro ${whenIs(u.week.until)}` : ''}`].filter(Boolean).join('\n')).join('\n\n');
    // The limit that will be reached first.
    usages.replaceChildren(...rows.map(([id, u]) => {
      const used = Math.min(100, Math.max(u.five?.used || 0, u.week?.used || 0));
      return h('span', { class: 'usage' }, names[id], h('span', { class: 'usage-bar' }, h('i', { class: used >= 80 ? 'high' : '', style: { width: `${used}%` } })), `reste ${100 - used} %`);
    }));
  }

  drawStatus();
  drawFolder();
  drawUsages();
  whileShown(el, drawUsages, 60000);
  window.brique.term.onFinished(() => setTimeout(drawUsages, 1500));
  subscribe((_s, changes) => {
    if ('sessions' in changes || 'project' in changes) drawStatus();
    if ('project' in changes || 'view' in changes) drawFolder();
  });
  bigScreen(big);
}

// « Grand écran »: only the work shows, and the browser goes full screen when it can. A floating button brings
// everything back. Remembered on this device.
function bigScreen(button) {
  const html = document.documentElement;
  const exit = h('button', { class: 'btn small big-exit', onclick: () => set(false) }, icon('shrink'), 'Quitter le grand écran');
  document.body.append(exit);
  const refit = () => setTimeout(() => window.dispatchEvent(new Event('resize')), 80);
  function set(on) {
    html.classList.toggle('grand-ecran', on);
    try { localStorage.setItem('brique-grand-ecran', on ? '1' : ''); } catch { /* private mode */ }
    if (on && !document.fullscreenElement) (html.requestFullscreen || html.webkitRequestFullscreen)?.call(html)?.catch?.(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    refit();
  }
  button.addEventListener('click', () => set(!html.classList.contains('grand-ecran')));
  document.addEventListener('keydown', (e) => { if (e.key === 'F11') { e.preventDefault(); set(!html.classList.contains('grand-ecran')); } });
  // Leaving the browser's full screen (Échap, swipe) leaves Brique's too.
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && html.classList.contains('grand-ecran')) set(false); });
  let saved = '';
  try { saved = localStorage.getItem('brique-grand-ecran') || ''; } catch { /* private mode */ }
  if (saved) { html.classList.add('grand-ecran'); refit(); }
}
