// Automatic updates (main: updater.js): a message when a new version is downloaded, with « Redémarrer », and a card
// in Comptes IA that says which version is installed and looks for a new one on request.
import { h, icon, toast, modal } from './ui.js';
import { state } from './store.js';

let shownReady = null;

function readyToast(s) {
  if (shownReady === s.nouvelle) return;
  shownReady = s.nouvelle;
  toast(h('span', {}, `Brique ${s.nouvelle} est prête. `,
    h('button', { class: 'btn small primary update-restart', style: { marginLeft: '8px' }, onclick: restart }, 'Redémarrer')), 'ok', 60000);
}

async function restart() {
  // Agents at work lose what they are doing: said first.
  const busy = [...(state.sessions?.values?.() || [])].filter((s) => s.meta?.kind === 'agent' && (s.status === 'busy' || s.status === 'starting'));
  if (busy.length) {
    const go = h('button', { class: 'btn primary update-restart-now' }, 'Redémarrer quand même');
    const { close } = modal({
      title: 'Redémarrer Brique maintenant ?',
      body: h('p', {}, `${busy.length} agent${busy.length > 1 ? 's travaillent' : ' travaille'} encore (${busy.map((s) => s.meta?.name || 'agent').join(', ')}) : ${busy.length > 1 ? 'ils seront arrêtés' : 'il sera arrêté'}. Tu peux attendre la fin et redémarrer après (la mise à jour reste prête).`),
      footer: [go],
    });
    go.onclick = () => { close(); install(); };
    return;
  }
  install();
}

async function install() {
  try { await window.brique.update.install(); } catch (err) { toast(err.message, 'error'); }
}

export function initUpdates() {
  if (!window.brique.update) return;
  window.brique.update.onState((s) => { if (s?.etat === 'ready') readyToast(s); });
  window.brique.update.state().then((s) => { if (s?.etat === 'ready') readyToast(s); }).catch(() => {});
}

function describe(s) {
  switch (s.etat) {
    case 'off': return 'Mises à jour automatiques désactivées (version de développement).';
    case 'checking': return 'Recherche d’une nouvelle version…';
    case 'downloading': return `Téléchargement de Brique ${s.nouvelle || ''} : ${s.progres || 0} %`;
    case 'ready': return `Brique ${s.nouvelle} est téléchargée. Redémarre pour l’installer (tes projets et réglages sont gardés).`;
    case 'uptodate': return s.source === 'dossier' ? 'Tu as la dernière version (Brique regarde le dossier où ses nouvelles versions sont construites sur ce PC).' : 'Tu as la dernière version.';
    case 'error': return s.erreur || 'La recherche de mise à jour a échoué.';
    default: return s.source === 'dossier' ? 'Brique cherche ses nouvelles versions dans le dossier où elles sont construites sur ce PC, toutes les 30 minutes.' : 'Brique cherche les nouvelles versions tout seul, toutes les 6 heures.';
  }
}

export function updateBox() {
  const line = h('span', { class: 'update-line' }, '…');
  const version = h('b', {}, 'Version');
  const restartBtn = h('button', { class: 'btn small primary update-restart', onclick: restart, style: { display: 'none' } }, 'Redémarrer');
  const checkBtn = h('button', { class: 'btn small update-check', onclick: checkNow }, icon('refresh'), 'Chercher une mise à jour');
  function show(s) {
    if (!s) return;
    version.textContent = `Version ${s.version}`;
    line.textContent = describe(s);
    restartBtn.style.display = s.etat === 'ready' ? '' : 'none';
    checkBtn.disabled = s.etat === 'off' || s.etat === 'checking' || s.etat === 'downloading' || s.etat === 'ready';
  }
  async function checkNow() {
    checkBtn.disabled = true;
    try { show(await window.brique.update.check()); } catch (err) { toast(err.message, 'error'); checkBtn.disabled = false; }
  }
  const box = h('div', { class: 'form-card update-box', style: { marginTop: '18px' } },
    version,
    h('p', { class: 'faint', style: { margin: 0 } }, line),
    h('div', { class: 'row', style: { gap: '8px' } }, checkBtn, restartBtn));
  window.brique.update?.state().then(show).catch(() => {});
  const off = window.brique.update?.onState((s) => { if (!box.isConnected && off) { off(); return; } show(s); });
  // Called when the page is left (accounts.js): the listener goes at once, not at the next update news.
  box.dispose = () => off?.();
  return box;
}
