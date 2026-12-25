// The small terminal window of an install (« Bien démarrer », Connexions), and the
// box that catches an agent started before it is signed in.
import { h, icon, toast, modal } from './ui.js';
import { state, update } from './store.js';
import { ensureTerm, mount, disposeTerm } from './xterms.js';
import { connect } from './connect.js';

// Exit callbacks of the helper terminals (app.js calls them on term:onExit).
export const helpers = new Map();

// A terminal in a window. Resolves with the exit code (null when closed before the end).
// kind: 'install' or 'prereq' (Node.js, Git). onBusy(true/false) lets the page grey its buttons meanwhile.
export function helperWindow({ kind, id, title, hint, onBusy = () => {} }) {
  return new Promise((resolve) => {
    let termId = null;
    let code = null;
    // Closed before its terminal started (a double click lands on the backdrop): the install it started is
    // stopped as soon as it exists, never left running unseen.
    let closed = false;
    const host = h('div', { class: 'modal-term' });
    const line = h('span', { class: 'muted helper-line' }, 'Installation…');
    onBusy(true);
    const m = modal({
      title,
      body: [h('p', { class: 'hint', style: { margin: 0 } }, hint), host],
      footer: [line, h('div', { class: 'spacer' }), h('button', { class: 'btn', onclick: () => m.close() }, 'Fermer')],
      wide: true,
      onClose: () => {
        closed = true;
        onBusy(false);
        if (termId) { helpers.delete(termId); window.brique.term.kill(termId).catch(() => {}).finally(() => disposeTerm(termId)); }
        resolve(code);
      },
    });
    window.brique.term.startHelper({ kind, agentId: id, cols: 100, rows: 20 }).then((session) => {
      if (closed) { window.brique.term.kill(session.id).catch(() => {}); return; }
      termId = session.id;
      helpers.set(termId, (c) => {
        // winget: « already installed » / « no newer version » (0x8A15002B, 0x8A150061) is no failure for Node.js or Git.
        if (kind === 'prereq' && (c === -1978335189 || c === -1978335135)) {
          code = 0;
          line.textContent = 'Déjà installé sur ce PC.';
          setTimeout(() => m.close(), 1200);
          return;
        }
        code = c;
        line.textContent = c === 0 ? 'Terminé !' : `Arrêté (code ${c}). Lis le message ci-dessus, puis réessaie.`;
        if (c === 0) setTimeout(() => m.close(), 1200);
      });
      ensureTerm(termId);
      mount(termId, host);
    }).catch((err) => { line.textContent = err.message; toast(err.message, 'error', 10000); });
  });
}

// An agent said, while it worked, that its sign-in expired or was refused (« Please run /login », a 401…: main
// agents.js watchSignIns). One box per kind of agent at a time: sign in again (or change the key), then « Relancer » on
// its terminal, which keeps its conversation. On a tablet, only a note: sign-ins happen on the PC.
const lostShown = new Set();
export function signInLost(info = {}) {
  const agent = state.catalog.find((a) => a.id === info.agentId);
  const name = agent?.name || info.agentId || 'Ton IA';
  const who = info.name ? `${info.name}${info.number ? ` #${info.number}` : ''}` : name;
  // The next start of an agent of this kind asks first again (« Connecte ton IA »).
  checked.delete(info.agentId);
  if (window.brique.web || !agent) {
    toast(`${who} n’est plus connecté : reconnecte ${name} sur le PC (Connexions).`, 'error', 10000);
    return;
  }
  if (lostShown.has(info.agentId)) return;
  lostShown.add(info.agentId);
  const key = Boolean(info.parCle);
  const again = async () => {
    m.close();
    if (await connect(agent.id)) toast(`${name} est reconnecté. Si ${who} affiche encore l’erreur, clique sur « Relancer » sur son terminal : sa conversation est gardée.`, 'ok', 10000);
  };
  const m = modal({
    title: key ? `Clé de ${name} refusée` : `Reconnecte ${name}`,
    body: [
      h('p', { style: { margin: 0 } }, key
        ? `${who} dit que ta clé API est refusée (expirée, supprimée ou sans crédit). Sans clé qui marche, il ne peut plus rien faire.`
        : `${who} dit que sa connexion à ton compte a expiré ou a été refusée. Sans connexion, il ne peut plus rien faire.`),
      h('p', { class: 'faint', style: { margin: 0 } }, key
        ? 'Mets une clé qui marche dans Connexions, puis clique sur « Relancer » sur le terminal de l’IA : sa conversation est gardée.'
        : 'Ton navigateur s’ouvre, tu te reconnectes, puis tu cliques sur « Relancer » sur le terminal de l’IA : sa conversation est gardée.'),
    ],
    footer: [
      h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Plus tard'),
      h('div', { class: 'spacer' }),
      key
        ? h('button', { class: 'btn primary', onclick: () => { m.close(); update({ view: 'accounts', branche: 'ia' }); } }, icon('key'), 'Changer la clé')
        : h('button', { class: 'btn primary signin-again', onclick: again }, icon('key'), 'Me reconnecter'),
    ],
    onClose: () => lostShown.delete(info.agentId),
  });
}
window.brique?.agents?.onSignInLost?.(signInLost);

// « Connecte ton IA »: an agent started while not signed in. Its terminal would only show an error or a sign-in menu
// that a beginner does not understand: Brique asks first, once per agent and per launch of Brique. Resolves true when
// the agent can start (signed in now, or « Lancer quand même »), false when the person closed the box.
const checked = new Set();
const asking = new Map(); // agentId -> the answer on its way (« Reprendre » starts several agents at once)
export function readyToStart(agentId) {
  if (checked.has(agentId)) return Promise.resolve(true);
  if (!asking.has(agentId)) asking.set(agentId, ask(agentId).finally(() => asking.delete(agentId)));
  return asking.get(agentId);
}

async function ask(agentId) {
  const agent = state.catalog.find((a) => a.id === agentId);
  if (!agent?.installed) return true;
  const signed = await window.brique.agents.loginStatus(agentId).catch(() => null);
  // Unknown (slow CLI, no status command): starts, its terminal says the rest.
  if (signed !== false) { if (signed) checked.add(agentId); return true; }
  return new Promise((resolve) => {
    let handled = false; // a button took over: closing the box is not « no »
    const take = async (fn) => { handled = true; m.close(); resolve(await fn()); };
    const signIn = async () => {
      const done = await connect(agentId);
      if (done) checked.add(agentId);
      return done;
    };
    const m = modal({
      title: `Connecte ${agent.name}`,
      body: [
        h('p', { style: { margin: 0 } }, `${agent.name} n’est pas encore connecté à ton compte (${agent.plan}). Sans connexion, il ne peut rien faire.`),
        h('p', { class: 'faint', style: { margin: 0 } }, 'Ton navigateur s’ouvre sur la page d’autorisation. Une fois accepté, ton IA démarre toute seule. Brique ne voit jamais ton mot de passe.'),
      ],
      footer: [
        h('button', { class: 'btn subtle start-anyway', onclick: () => take(async () => { checked.add(agentId); return true; }) }, 'Lancer quand même'),
        h('div', { class: 'spacer' }),
        h('button', { class: 'btn primary connect-now', onclick: () => take(signIn) }, icon('key'), 'Se connecter'),
      ],
      // Closed with the cross or Échap: nothing starts.
      onClose: () => { if (!handled) resolve(false); },
    });
  });
}
